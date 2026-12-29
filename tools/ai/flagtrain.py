# 깃발 뺏기 작전 학습 (PPO): 싸우는 법은 저격전 신경망 그대로 두고, 0.5초마다 고르는 '맡을 일 · 걸음새'만 배움 (public/flagbrain.js · flagenv.js)
#   python3 tools/ai/flagtrain.py 저장폴더 [--from 이어서.npz] [--hours 8] [--opt '{"warm":600}']
# warm: 처음 몇 걸음(0.5초씩)은 본보기(예전 규칙)대로 시키고 따라 하게 함(걸음마). 그다음부터 스스로 배움
import argparse, json, os, shutil, subprocess, tempfile, time
import numpy as np
ap = argparse.ArgumentParser(); A = ap.add_argument
A('out'); A('--env', default='flagenv.js'); A('--from', dest='init'); A('--hours', type=float, default=8); A('--since', type=float, default=0); A('--workers', type=int, default=4); A('--T', type=int, default=48)
A('--layout', default='[[6,0],[6,0],[6,0],[6,0],[4,0],[2,0],[3,3],[3,3],[3,3],[3,3],[3,3],[3,3],[2,3,1],[2,3,1],[2,2],[1,1],[1,3,2]]'); A('--opt', default='{}'); A('--seed', type=int, default=1)
A('--lr', type=float, default=6e-4); A('--lr1', type=float, default=1e-4); A('--ent', type=float, default=0.012); A('--ent1', type=float, default=0.003); A('--gamma', type=float, default=0.985); A('--lam', type=float, default=0.95); A('--epochs', type=int, default=4); A('--mb', type=int, default=2048); A('--clip', type=float, default=0.2)
A('--hidden', default='192,128'); A('--vhidden', default='256,192'); A('--ema', type=float, default=0.99); A('--freeze', type=float, default=3e6) # freeze: 여기까지만 본 것의 평균 · 퍼짐을 고침
A('--bc', type=float, default=1) # 시킨 걸음을 얼마나 따라 할지 (0이면 시킨 걸음은 배움에서 뺌)
a = ap.parse_args(); a.since = a.since or time.time(); until = a.since + a.hours * 3600
import jax, jax.numpy as jnp, optax
here = os.path.dirname(os.path.abspath(__file__)); os.makedirs(a.out, exist_ok=True)
NOBS, HEADS, NP, TICK, SHOW = json.loads(subprocess.check_output(['node', '-e', f"const B=require('{here}/{a.env}');console.log(JSON.stringify([B.NOBS,B.HEADS,B.NPRIV,B.TICK,B.SHOW||['caps','lost','takes','taken','saves','backs']]))"])); NV = NOBS + NP
H = len(HEADS); cuts = np.cumsum([0] + HEADS); n = sum(q[0] for q in json.loads(a.layout)); W = a.workers; N = n * W; T = a.T
shm = tempfile.mkdtemp(prefix='flagai', dir='/dev/shm' if os.path.isdir('/dev/shm') else None); procs = []; mo, mr, ma = [], [], []
for i in range(W):
    for nm, b in (('obs', n * NV * 4), ('rew', n * 5), ('act', n * H)): open(f'{shm}/{nm}{i}', 'wb').write(bytes(b))
    mo.append(np.memmap(f'{shm}/obs{i}', np.float32, 'r', shape=(n, NV))); mr.append(np.memmap(f'{shm}/rew{i}', np.uint8, 'r')); ma.append(np.memmap(f'{shm}/act{i}', np.uint8, 'r+', shape=(n, H)))
    procs.append(subprocess.Popen(['node', here + '/worker.js', shm, str(i), str(a.seed * 100 + i), a.layout, a.opt], stdin=subprocess.PIPE, stdout=subprocess.PIPE, bufsize=0, env={**os.environ, 'AI_ENV': './' + a.env}))
def sync():
    for p in procs:
        if p.stdout.read(1) != b'k': raise SystemExit('일꾼이 멈춤')
def init(key, sizes, last):
    out = []
    for i, (x, y) in enumerate(zip(sizes[:-1], sizes[1:])):
        key, k = jax.random.split(key); out.append({'w': jax.nn.initializers.orthogonal(last if i == len(sizes) - 2 else 2 ** 0.5)(k, (x, y), jnp.float32), 'b': jnp.zeros(y, jnp.float32)})
    return out
def mlp(p, x):
    for i, l in enumerate(p):
        x = x @ l['w'] + l['b']
        if i < len(p) - 1: x = jax.nn.relu(x)
    return x
hid = [int(q) for q in a.hidden.split(',')]; vh = [int(q) for q in a.vhidden.split(',')]; k1, k2 = jax.random.split(jax.random.PRNGKey(a.seed))
params = {'pi': init(k1, [NOBS, *hid, sum(HEADS)], 0.01), 'v': init(k2, [NV, *vh, 1], 1.0)}; norm = {'mean': np.zeros(NV), 'var': np.ones(NV), 'n': 1e-3, 'rm': 0.0, 'rs': 1.0}; base = 0
if a.init:
    z = np.load(a.init); base = int(z['steps']); assert z['pi0w'].shape[0] == NOBS and z['v0w'].shape[0] == NV, '보는 것의 수가 다름'
    for k in ('pi', 'v'): params[k] = [{'w': jnp.asarray(z[f'{k}{i}w']), 'b': jnp.asarray(z[f'{k}{i}b'])} for i in range(len(params[k]))]
    norm = {k: (z['n_' + k] if k in ('mean', 'var') else float(z['n_' + k])) for k in norm}
def save(path, steps, P):
    d = {f'{k}{i}{q}': np.asarray(l[q]) for k in ('pi', 'v') for i, l in enumerate(P[k]) for q in 'wb'}; np.savez(path + '.tmp.npz', steps=steps, **{'n_' + k: v for k, v in norm.items()}, **d); os.replace(path + '.tmp.npz', path)
nz = jax.jit(lambda x, m, s: jnp.clip((x - m) * s, -6, 6))
def stats(): return jnp.asarray(norm['mean'], jnp.float32), jnp.asarray(1 / np.sqrt(np.maximum(norm['var'], 0.01)), jnp.float32)
def split(y): return [jax.nn.log_softmax(y[:, cuts[h]:cuts[h + 1]]) for h in range(H)]
@jax.jit
def policy(p, m, s, o, key):
    x = nz(o, m, s); L = split(mlp(p['pi'], x[:, :NOBS])); ks = jax.random.split(key, H); return jnp.stack([jax.random.categorical(ks[h], L[h]) for h in range(H)], 1).astype(jnp.uint8), jnp.concatenate(L, 1), mlp(p['v'], x)[:, 0]
def loss(p, o, act, lp0, adv, ret, own, fol, tick, ent): # tick: 맡을 일은 고르는 때만 뜻이 있음 · own: 스스로 고른 걸음 · fol: 시킨 걸음 (흉내 내기). 쓰러져 있는 걸음은 둘 다 0이고 점수 매기기만
    L = split(mlp(p['pi'], o[:, :NOBS])); ix = jnp.arange(o.shape[0]); on = jnp.stack([tick, jnp.ones_like(tick)], 1); lp = sum(L[h][ix, act[:, h]] * on[:, h] for h in range(H)); r = jnp.exp(lp - lp0); w = own / jnp.maximum(1, own.sum()); E = jnp.stack([-(jnp.exp(l) * l).sum(1) for l in L], 1)
    pg = -(w * jnp.minimum(r * adv, jnp.clip(r, 1 - a.clip, 1 + a.clip) * adv)).sum(); vl = optax.huber_loss(mlp(p['v'], o)[:, 0], ret, delta=2.0).mean(); bc = -(fol * lp).sum() / jnp.maximum(1, fol.sum())
    return pg + vl * 0.5 - ent * (w * (E * on).sum(1)).sum() + a.bc * bc, jnp.stack([vl, (w * ((r - 1) - (lp - lp0))).sum(), bc, *((w[:, None] * E * on).sum(0) / jnp.maximum(1e-6, (w[:, None] * on).sum(0)))])
tx = optax.chain(optax.clip_by_global_norm(0.7), optax.inject_hyperparams(optax.adam)(learning_rate=a.lr, eps=1e-5)); ost = tx.init(params)
@jax.jit
def epoch(p, ost, data, perm, ent):
    def one(c, ix):
        p, ost = c; g, aux = jax.grad(loss, has_aux=True)(p, *[d[ix] for d in data], ent); u, ost = tx.update(g, ost, p); return (optax.apply_updates(p, u), ost), aux
    (p, ost), aux = jax.lax.scan(one, (p, ost), perm); return p, ost, aux.mean(0)
@jax.jit
def gae(rew, val, end, last):
    def f(c, x):
        nv, na = c; r, v, e = x; d = r + (1 - e) * a.gamma * nv - v; ad = d + (1 - e) * a.gamma * a.lam * na; return (v, ad), ad
    _, adv = jax.lax.scan(f, (last, jnp.zeros_like(last)), (rew, val, end), reverse=True); return adv, adv + val
O = np.zeros((T, N, NV), np.float32); X = np.zeros((T, N, H), np.uint8); LP = np.zeros((T, N), np.float32); V = np.zeros((T, N), np.float32); R = np.zeros((T, N), np.float32); FO = np.zeros((T, N), np.float32); C = np.zeros((T, N), np.uint8); cur = np.zeros((N, NV), np.float32)
rs = np.random.default_rng(a.seed); key = jax.random.PRNGKey(a.seed + 7); steps = base; it = 0; t0 = time.time(); log = open(a.out + '/log.jsonl', 'a'); ema = params; slow = jax.jit(lambda e, p, k: jax.tree_util.tree_map(lambda x, y: x * k + y * (1 - k), e, p)); row = np.arange(N)[:, None]; tr = tl = 0.0
sync(); print(f'배우는 봇 {N}, 한 번에 {N * T}걸음, 입력 {NOBS}', flush=True)
try:
    while time.time() < until:
        f = min(1, (time.time() - a.since) / (until - a.since)); lr = a.lr * (a.lr1 / a.lr) ** f; ent = a.ent * (a.ent1 / a.ent) ** f; m, s = stats(); rm, rsd = norm['rm'], norm['rs']; t1 = time.time()
        for t in range(T):
            for i in range(W): O[t, i * n:(i + 1) * n] = mo[i]
            key, k = jax.random.split(key); x, lp, v = policy(params, m, s, O[t], k); x = np.asarray(x); lp = np.asarray(lp); V[t] = v
            for i in range(W): ma[i][:] = x[i * n:(i + 1) * n]; procs[i].stdin.write(b's')
            sync(); X[t] = np.concatenate(ma); FO[t] = X[t, :, 0] >= 128; X[t] &= 127; g = lp[row, X[t] + cuts[:H][None]]; LP[t] = g[:, 0] * (O[t, :, TICK] > 0.5) + g[:, 1]
            for i in range(W): b = mr[i]; q = slice(i * n, (i + 1) * n); R[t, q] = np.frombuffer(b[:n * 4].tobytes(), np.float32); C[t, q] = b[n * 4:]
        for i in range(W): cur[i * n:(i + 1) * n] = mo[i]
        t2 = time.time(); key, k = jax.random.split(key); last = np.asarray(policy(params, m, s, cur, k)[2]); adv, ret = gae(R, V * rsd + rm, ((C == 1) | (C == 4)).astype(np.float32), last * rsd + rm); adv, ret = np.asarray(adv).reshape(-1), np.asarray(ret).reshape(-1)
        al = (C.reshape(-1) < 2).astype(np.float32); fo = FO.reshape(-1); own = al * (1 - fo); w = own if own.any() else al; mu = (adv * w).sum() / w.sum(); adv = (adv - mu) / (np.sqrt((w * (adv - mu) ** 2).sum() / w.sum()) + 1e-6); o = O.reshape(-1, NV)
        data = [nz(o, m, s), jnp.asarray(X.reshape(-1, H).astype(np.int32)), jnp.asarray(LP.reshape(-1)), jnp.asarray(np.clip(adv, -5, 5)), jnp.asarray((ret - rm) / rsd), jnp.asarray(own), jnp.asarray(al * fo), jnp.asarray((o[:, TICK] > 0.5).astype(np.float32))]; ost[1].hyperparams['learning_rate'] = jnp.asarray(lr, jnp.float32); M = N * T // a.mb
        for e in range(a.epochs):
            params, ost, aux = epoch(params, ost, data, jnp.asarray(rs.permutation(N * T)[:M * a.mb].reshape(M, -1)), ent); aux = np.asarray(aux)
            if aux[1] > 0.02: break
        it += 1; steps += N * T; ema = slow(ema, params, min(a.ema, it / (it + 10))); r0 = 0.05 if it > 5 or a.init else 0.5; ev = 1 - np.var(ret - (V * rsd + rm).reshape(-1)) / np.var(ret); norm['rm'] += r0 * (float(ret.mean()) - norm['rm']); norm['rs'] += r0 * (float(ret.std()) + 1e-3 - norm['rs'])
        if steps < a.freeze: bm, bv, bn = o.mean(0, dtype=np.float64), o.var(0, dtype=np.float64), len(o); d = bm - norm['mean']; tot = norm['n'] + bn; norm['var'] = (norm['var'] * norm['n'] + bv * bn + d * d * norm['n'] * bn / tot) / tot; norm['mean'] = norm['mean'] + d * bn / tot; norm['n'] = min(tot, 60 * bn)
        t3 = time.time(); tr += t2 - t1; tl += t3 - t2
        if it % 10 == 0:
            S = {}; vs = {}
            for p in procs:
                p.stdin.write(b't'); l = b''
                while not l.endswith(b'\n'): l += p.stdout.read(4096)
                j = json.loads(l)
                for k, v in j.pop('vs').items(): q = vs.setdefault(k, [0, 0]); q[0] += v[0]; q[1] += v[1]
                for k, v in j.items(): S[k] = S.get(k, 0) + v
            g = max(1, S['alive']); mn = g / 120; q = max(1, S['games'])
            rec = dict(M=round(steps / 1e6, 2), min=round((time.time() - a.since) / 60, 1), kpm=round(S['kills'] / mn, 2), dpm=round(S['deaths'] / mn, 2), spd=round(S['speed'] / g, 2), still=round(S['still'] / g, 3), games=S['games'], **{k: round(S[k] / q, 2) for k in SHOW},
                goal=[round(S[f'g{k}'] / max(1, S['pick']), 2) for k in range(HEADS[0])], gait=[round(S[f'w{k}'] / g, 2) for k in range(HEADS[1])], vs=vs, r=round(float(R.mean()), 4), ev=round(float(ev), 3), vl=round(float(aux[0]), 3), kl=round(float(aux[1]), 4), bc=round(float(aux[2]), 2), H=[round(float(q), 2) for q in aux[3:]], live=round(float(al.mean()), 2), sps=int((steps - base) / (time.time() - t0)), roll=round(tr / 10, 2), learn=round(tl / 10, 2)); tr = tl = 0.0
            log.write(json.dumps(rec, ensure_ascii=False) + '\n'); log.flush(); print(json.dumps(rec, ensure_ascii=False), flush=True)
        if it % 20 == 0: save(a.out + '/last.npz', steps, params); save(a.out + '/ema.npz', steps, ema)
finally:
    save(a.out + '/last.npz', steps, params); save(a.out + '/ema.npz', steps, ema)
    for p in procs:
        try: p.stdin.write(b'q')
        except Exception: pass
    shutil.rmtree(shm, ignore_errors=True)
