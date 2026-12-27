# 저격전 AI 봇 학습 (PPO). 진짜 server.js 위에서 기존 봇들 · 자기 자신과 싸우면서, 결과가 좋았던 판단을 더 자주 하게 신경망을 고침
#   python3 tools/ai/train.py 저장폴더 [--from 이어서.npz] [--steps 100e6] [--minutes 90] [--opt '{"lv":"easy"}'] ...
# 필요한 것: node, pip install jax optax numpy   (그래픽 카드 없이 CPU 4개로)
import argparse, json, os, shutil, subprocess, tempfile, time
import numpy as np
ap = argparse.ArgumentParser()
ap.add_argument('out'); ap.add_argument('--from', dest='init'); ap.add_argument('--steps', type=float, default=100e6); ap.add_argument('--minutes', type=float, default=1e9)
ap.add_argument('--workers', type=int, default=4); ap.add_argument('--layout', default='[[1,3],[1,3],[1,4],[2,3],[2,3],[2,3],[2,2],[2,4],[3,2],[3,2],[3,3],[3,1],[4,1],[4,2],[4,0],[5,0],[5,1],[6,0],[2,0],[2,0],[3,0]]'); ap.add_argument('--T', type=int, default=96)
ap.add_argument('--lr', type=float, default=4e-4); ap.add_argument('--lr1', type=float, default=5e-5); ap.add_argument('--ent', type=float, default=0.006); ap.add_argument('--ent1', type=float, default=0.002)
ap.add_argument('--gamma', type=float, default=0.99); ap.add_argument('--lam', type=float, default=0.95); ap.add_argument('--epochs', type=int, default=3); ap.add_argument('--mb', type=int, default=8192); ap.add_argument('--clip', type=float, default=0.2)
ap.add_argument('--hidden', default='192,128'); ap.add_argument('--vhidden', default='256,192'); ap.add_argument('--opt', default='{}'); ap.add_argument('--seed', type=int, default=1); ap.add_argument('--early', type=int, default=0); ap.add_argument('--freeze-norm', type=float, default=30e6)
ap.add_argument('--bc', type=float, default=1.0) # 시킨 걸음(env.js force)을 흉내 내는 세기
ap.add_argument('--idle', type=float, default=0.3) # 보이는 상대가 없을 때의 엉뚱함(ent)은 이만큼만. 한가할 때 헤매는 것보다 싸울 때 이것저것 해 보는 것이 중요함
ap.add_argument('--sure', type=float, default=3e-4) # 한 가지만 너무 굳게 믿지 않게 함 (싸울 때 다른 때 쏴 보기를 아예 안 하게 되는 것을 막음). ent와 같이 줄어듦
ap.add_argument('--since', type=float, default=0); ap.add_argument('--until', type=float, default=0); ap.add_argument('--stop', type=float, default=0) # 시계로 정한 시작 · 끝 (초). 중간에 멈췄다 다시 켜도 줄어드는 속도가 이어짐. stop은 그만둘 때만 앞당김
ap.add_argument('--ema', type=float, default=0) # 신경망을 천천히 따라가는 평균(예: 0.995)을 ema.npz로 같이 저장. 배우는 동안의 흔들림이 빠져서 대개 그때그때의 것보다 잘함
ap.add_argument('--pg', type=float, default=1.0); ap.add_argument('--keep', type=float, default=0) # 걸음마(시킨 것 흉내 내기) 동안: pg 0이면 스스로 배우기는 쉬고 점수 매기기만 익힘 · keep은 처음 신경망의 싸우는 솜씨를 잊지 않게 붙드는 세기
ap.add_argument('--ent-goal', type=float, default=4.0) # '맡을 일'의 엉뚱함 세기 (1초에 한 번만 골라서 크게)
ap.add_argument('--env', default='env.js') # 학습장: env.js 저격전 · flagenv.js 깃발 뺏기
a = ap.parse_args()
if a.until and not a.since: a.since = time.time() # 끝낼 때만 주면 지금부터 줄어듦
import jax, jax.numpy as jnp, optax
here = os.path.dirname(os.path.abspath(__file__)); os.makedirs(a.out, exist_ok=True)
NOBS, HEADS, NP, FOE, TICK = json.loads(subprocess.check_output(['node', '-e', "const B=require('" + here + "/" + a.env + "');console.log(JSON.stringify([B.NOBS,B.HEADS,B.NPRIV,B.Brain.FOE_AT,B.TICK||0]))"])); NV = NOBS + NP # 채점하는 신경망(v)만 NP칸을 더 봄
NOUT = sum(HEADS); H = len(HEADS); cuts = np.cumsum([0] + HEADS); lay = json.loads(a.layout); n = sum(q[0] for q in lay); W = a.workers; N = n * W; T = a.T
shm = tempfile.mkdtemp(prefix='snipeai', dir='/dev/shm' if os.path.isdir('/dev/shm') else None); procs = []; mo, mr, ma = [], [], []
for i in range(W):
    for nm, b in (('obs', n * NV * 4), ('rew', n * 5), ('act', n * H)): open(f'{shm}/{nm}{i}', 'wb').write(bytes(b))
    mo.append(np.memmap(f'{shm}/obs{i}', np.float32, 'r', shape=(n, NV))); mr.append(np.memmap(f'{shm}/rew{i}', np.uint8, 'r')); ma.append(np.memmap(f'{shm}/act{i}', np.uint8, 'r+', shape=(n, H)))
    procs.append(subprocess.Popen(['node', here + '/worker.js', shm, str(i), str(a.seed * 100 + i), a.layout, a.opt], stdin=subprocess.PIPE, stdout=subprocess.PIPE, bufsize=0, env={**os.environ, 'AI_ENV': './' + a.env}))
def sync():
    for p in procs:
        if p.stdout.read(1) != b'k': raise SystemExit('일꾼이 멈춤')
def mlp_init(key, sizes, last):
    out = []
    for i, (x, y) in enumerate(zip(sizes[:-1], sizes[1:])):
        key, k = jax.random.split(key); g = last if i == len(sizes) - 2 else 2 ** 0.5
        out.append({'w': jax.nn.initializers.orthogonal(g)(k, (x, y), jnp.float32), 'b': jnp.zeros(y, jnp.float32)})
    return out
def mlp(p, x):
    for i, l in enumerate(p):
        x = x @ l['w'] + l['b']
        if i < len(p) - 1: x = jax.nn.relu(x)
    return x
hid = [int(q) for q in a.hidden.split(',')]; vh = [int(q) for q in a.vhidden.split(',')]; k1, k2 = jax.random.split(jax.random.PRNGKey(a.seed))
params = {'pi': mlp_init(k1, [NOBS, *hid, NOUT], 0.01), 'v': mlp_init(k2, [NV, *vh, 1], 1.0)}
norm = {'mean': np.zeros(NV), 'var': np.ones(NV), 'n': 1e-3, 'rm': 0.0, 'rs': 1.0}; base = 0
def save(path, steps, P=None):
    d = {f'{k}{i}{q}': np.asarray(l[q]) for k in ('pi', 'v') for i, l in enumerate((P or params)[k]) for q in 'wb'}
    np.savez(path + '.tmp.npz', steps=steps + base, **{'n_' + k: v for k, v in norm.items()}, **d); os.replace(path + '.tmp.npz', path)
if a.init:
    z = np.load(a.init); base = int(z['steps'])
    if z['pi0w'].shape[0] != NOBS or z['v0w'].shape[0] not in (NOBS, NV): raise SystemExit(f"보는 것의 수가 다름: {z['pi0w'].shape[0]} → {NOBS} (tools/ai/grow.py로 먼저 늘리기)")
    for k in ('pi', 'v'): params[k] = [{'w': jnp.asarray(z[f'{k}{i}w']), 'b': jnp.asarray(z[f'{k}{i}b'])} for i in range(len(params[k]))]
    norm = {k: (z['n_' + k] if k in ('mean', 'var') else float(z['n_' + k])) for k in norm}
def widen(L, sizes, key): # 이어서 배우며 신경망을 키움: 새 칸은 아무렇게나 보기 시작하지만, 나가는 쪽을 0으로 두어서 지금 실력은 그대로
    out = []; big = mlp_init(key, sizes, 1.0)
    for i, l in enumerate(L):
        x, y = l['w'].shape; w = np.array(big[i]['w']); w[:, :y] = 0; w[:x, :y] = np.asarray(l['w']); b = np.zeros(w.shape[1], np.float32); b[:y] = np.asarray(l['b']); out.append({'w': jnp.asarray(w), 'b': jnp.asarray(b)})
    return out
for k, sz in (('pi', [NOBS, *hid, NOUT]), ('v', [NV, *vh, 1])):
    if [l['w'].shape[1] for l in params[k]] != sz[1:] or params[k][0]['w'].shape[0] != sz[0]: params[k] = widen(params[k], sz, jax.random.PRNGKey(a.seed + 99)); print('키움', k, sz, flush=True)
norm['mean'] = np.concatenate([norm['mean'], np.zeros(NV - len(norm['mean']))]); norm['var'] = np.concatenate([norm['var'], np.ones(NV - len(norm['var']))])
def nz(x, m, s): return jnp.clip((x - m) * s, -6, 6)
def stats(): return jnp.asarray(norm['mean'], jnp.float32), jnp.asarray(1 / np.sqrt(np.maximum(norm['var'], 0.01)), jnp.float32)
def split(y): return [jax.nn.log_softmax(y[:, cuts[h]:cuts[h + 1]]) for h in range(H)]
@jax.jit
def policy(p, m, s, o, key):
    x = nz(o, m, s); L = split(mlp(p['pi'], x[:, :NOBS])); ks = jax.random.split(key, H); ix = jnp.arange(o.shape[0])
    A = [jax.random.categorical(ks[h], L[h]) for h in range(H)]
    return jnp.stack(A, 1).astype(jnp.uint8), jnp.concatenate(L, 1), mlp(p['v'], x)[:, 0]
HW = jnp.asarray([1.0, 0.5, 2.0, a.ent_goal][:H]) # 엉뚱함의 세기: 걷기 · 보기 · 단추 · 맡을 일
def loss(p, o, act, lp0, adv, ret, use, own, fol, ent): # use: 판단을 배울 걸음 · own: 스스로 고른 칸(걸음 × 판단) · fol: 시킨 칸 (흉내 내기로 배움)
    y = mlp(p['pi'], o[:, :NOBS]); L = split(y); on = o[:, FOE + 2] > 0; ix = jnp.arange(o.shape[0]); la = jnp.stack([L[h][ix, act[:, h]] for h in range(H)], 1); lp = (la * own).sum(1); r = jnp.exp(lp - lp0); w = use / jnp.maximum(1, use.sum()); ES = jnp.stack([-(jnp.exp(l) * l).sum(1) for l in L], 1)
    idle = jnp.where(on, 1.0, a.idle)[:, None] * jnp.ones(3); wt = jnp.concatenate([idle, own[:, 3:] + fol[:, 3:]], 1) if H > 3 else idle; E = (ES * HW * wt).sum(1) # (맡을 일은 고르는 때만)
    gap = sum(jax.nn.relu(y[:, cuts[h]:cuts[h + 1]].max(1, keepdims=True) - y[:, cuts[h]:cuts[h + 1]] - 6).sum(1) * (wt[:, 3] if h == 3 else 1) for h in range(H)); we = w * on; he = (we[:, None] * ES).sum(0) / jnp.maximum(1e-6, we.sum())
    if H > 3: g = w * wt[:, 3]; he = he.at[3].set((g * ES[:, 3]).sum() / jnp.maximum(1e-6, g.sum()))
    pg = -(w * jnp.minimum(r * adv, jnp.clip(r, 1 - a.clip, 1 + a.clip) * adv)).sum(); v = mlp(p['v'], o)[:, 0]; wv = w if H == 3 else 1 / o.shape[0]; vl = (wv * optax.huber_loss(v, ret, delta=2.0)).sum()
    bc = -(fol * la).sum(1).mean() # 시킨 것은 흉내 내기로
    if a.keep: # 처음 신경망과 달라진 만큼 벌 (걷기는 시킨 걸음을 빼고, '길 따라 곧장'도 빼고 견줌)
        z = jax.lax.stop_gradient(mlp(ref, o[:, :NOBS])); q0 = jax.nn.log_softmax(z[:, :HEADS[0] - (H > 3)]); k = use / o.shape[0] # (맡을 일은 새것이라 견줄 것이 없음)
        kd = (jnp.exp(q0) * (q0 - L[0][:, :q0.shape[1]])).sum(1) * own[:, 0]
        for h in (1, 2): q = jax.nn.log_softmax(z[:, cuts[h]:cuts[h + 1]]); kd += (jnp.exp(q) * (q - L[h])).sum(1)
        bc = bc + a.keep * (k * kd).sum()
    return a.pg * pg + vl * 0.5 - ent * (w * E).sum() + a.sure * (ent / max(a.ent, 1e-9)) * (w * gap).sum() + a.bc * bc, jnp.stack([vl, (w * ES.sum(1)).sum(), (w * ((r - 1) - (lp - lp0))).sum(), bc / jnp.maximum(1e-6, fol.mean() * H), *he])
ref = params['pi'] # 처음 신경망
tx = optax.chain(optax.clip_by_global_norm(0.7), optax.inject_hyperparams(optax.adam)(learning_rate=a.lr, eps=1e-5)); ost = tx.init(params)
@jax.jit
def epoch(p, ost, data, perm, ent):
    def one(c, ix):
        p, ost = c; g, aux = jax.grad(loss, has_aux=True)(p, *[d[ix] for d in data], ent); u, ost = tx.update(g, ost, p); return (optax.apply_updates(p, u), ost), aux
    (p, ost), aux = jax.lax.scan(one, (p, ost), perm); return p, ost, aux.mean(0)
@jax.jit
def gae(rew, val, flag, last): # flag 1: 쓰러짐(뒤는 없음)  2: 쉬는 중이거나 판이 바뀜 → 배우지 않고, 앞 걸음은 여기까지의 어림으로 이어 줌  (깃발 뺏기는 3 쓰러져 있음 → 점수 매기기만 배움  4 쓰러진 채 판이 끝남)
    def f(c, x):
        nv, na = c; r, v, d = x; d = jnp.where(d == 4, 1, d); delta = r + jnp.where(d == 1, 0.0, a.gamma * nv) - v; ad = jnp.where(d == 2, 0.0, delta + jnp.where(d == 1, 0.0, a.gamma * a.lam * na)); return (v, ad), ad
    _, adv = jax.lax.scan(f, (last, jnp.zeros_like(last)), (rew, val, flag), reverse=True); return adv, adv + val
def mine(fo, o): # 스스로 고른 칸. '맡을 일'은 고르는 때(TICK)에만 뜻이 있음
    m = (~fo).astype(np.float32)
    if H > 3: m[..., 3] *= o[..., TICK] > 0.5
    return m
O = np.zeros((T, N, NV), np.float32); A = np.zeros((T, N, H), np.uint8); LP = np.zeros((T, N), np.float32); V = np.zeros((T, N), np.float32); R = np.zeros((T, N), np.float32); FO = np.zeros((T, N, H), bool); C = np.zeros((T, N), np.uint8)
rs = np.random.default_rng(a.seed); key = jax.random.PRNGKey(a.seed + 7); sync(); steps = 0; it = 0; t0 = time.time(); total = int(a.steps); log = open(a.out + '/log.jsonl', 'a'); print(f'배우는 봇 {N}, 한 번에 {N * T}걸음, 입력 {NOBS}', flush=True)
slow = jax.jit(lambda e, p: jax.tree_util.tree_map(lambda x, y: x * a.ema + y * (1 - a.ema), e, p)); ema = params if a.ema else None
cur = np.zeros((N, NV), np.float32); row = np.arange(N)[:, None]; off = cuts[:H][None]; tr = tl = 0.0; klv = 0.0
try:
    while steps < total and time.time() - t0 < a.minutes * 60 and not (a.until and time.time() > a.until) and not (a.stop and time.time() > a.stop):
        f = min(1, max(0, (time.time() - a.since) / (a.until - a.since))) if a.until else max(steps / total, (time.time() - t0) / (a.minutes * 60)); lr = a.lr * (a.lr1 / a.lr) ** f; ent = a.ent * (a.ent1 / a.ent) ** f if a.ent else 0.0; t1 = time.time(); m, s = stats(); rm, rsd = norm['rm'], norm['rs']
        for t in range(T):
            for i in range(W): O[t, i * n:(i + 1) * n] = mo[i]
            key, k = jax.random.split(key); x, lp, v = policy(params, m, s, O[t], k); x = np.asarray(x); lp = np.asarray(lp); V[t] = v
            for i in range(W): ma[i][:] = x[i * n:(i + 1) * n]; procs[i].stdin.write(b's')
            sync(); A[t] = np.concatenate(ma); FO[t] = A[t] >= 128; A[t] &= 127; FO[t] |= FO[t, :, 2:3] if H == 3 else False; LP[t] = (lp[row, A[t] + off] * mine(FO[t], O[t])).sum(1) # (학습장이 가끔 시켜 본 행동까지 다시 읽음. FO = 시킨 칸)
            for i in range(W): b = mr[i]; q = slice(i * n, (i + 1) * n); R[t, q] = np.frombuffer(b[:n * 4].tobytes(), np.float32); C[t, q] = b[n * 4:]
        for i in range(W): cur[i * n:(i + 1) * n] = mo[i]
        key, k = jax.random.split(key); _, _, last = policy(params, m, s, cur, k); t2 = time.time()
        adv, ret = gae(R, V * rsd + rm, C, np.asarray(last) * rsd + rm); adv, ret = np.asarray(adv).reshape(-1), np.asarray(ret).reshape(-1); ok = np.flatnonzero(C.reshape(-1) != 2)
        al = np.flatnonzero(C.reshape(-1) < 2); adv = (adv - adv[al].mean()) / (adv[al].std() + 1e-6); o = O.reshape(-1, NV); fo = FO.reshape(-1, H); live1 = (C.reshape(-1) < 2).astype(np.float32); own = mine(fo, o) * live1[:, None]; use = live1 * (~fo.all(1))
        data = [jax.jit(nz)(o, m, s), jnp.asarray(A.reshape(-1, H).astype(np.int32)), jnp.asarray(LP.reshape(-1)), jnp.asarray(np.clip(adv, -5, 5)), jnp.asarray((ret - rm) / rsd), jnp.asarray(use), jnp.asarray(own), jnp.asarray(fo * live1[:, None])]
        ost[1].hyperparams['learning_rate'] = jnp.asarray(lr, jnp.float32); M = max(1, len(ok) // a.mb)
        M = 1 << int(np.log2(M)) if M < 2 else M
        for e in range(a.epochs):
            params, ost, aux = epoch(params, ost, data, jnp.asarray(rs.permutation(ok)[:M * a.mb].reshape(M, -1)), ent); aux = np.asarray(aux)
            if aux[2] > 0.025: break
        if a.ema: ema = slow(ema, params)
        live = float((C < 2).mean()); steps += N * T; it += 1; r0 = 0.05 if it > 5 else 0.5; norm['rm'] += r0 * (float(ret[ok].mean()) - norm['rm']); norm['rs'] += r0 * (float(ret[ok].std()) + 1e-3 - norm['rs'])
        if steps < a.freeze_norm and not a.init: # 본 것의 평균 · 퍼짐
            q = o[ok]; bm, bv, bn = q.mean(0, dtype=np.float64), q.var(0, dtype=np.float64), len(ok); d = bm - norm['mean']; tot = norm['n'] + bn; norm['var'] = (norm['var'] * norm['n'] + bv * bn + d * d * norm['n'] * bn / tot) / tot; norm['mean'] = norm['mean'] + d * bn / tot; norm['n'] = min(tot, 60 * bn)
        t3 = time.time(); tr += t2 - t1; tl += t3 - t2
        if it % 20 == 0:
            S = {}; vs = {}
            for p in procs:
                p.stdin.write(b't'); l = b''
                while not l.endswith(b'\n'): l += p.stdout.read(4096)
                j = json.loads(l)
                for k, v in j.pop('vs').items(): q = vs.setdefault(k, [0, 0]); q[0] += v[0]; q[1] += v[1]
                for k, v in j.items(): S[k] = S.get(k, 0) + v
            g = max(1, S['alive']); mn = g / 600
            rec = dict(M=round((steps + base) / 1e6, 2), min=round((time.time() - t0) / 60, 1), kpm=round(S['kills'] / mn, 2), dpm=round(S['deaths'] / mn, 2), acc=round(S['hits'] / max(1, S['shots']), 3), spm=round(S['shots'] / mn, 1), calm=round(S['calm'] / g, 2), flip=round(S['flip'] / g * 10, 2), spin=round(S['spin'] / g * 10, 2), stuck=round(S['stuck'] / g, 3), idle=round(S['idle'] / g, 3), spd=round(S['speed'] / g, 2), blind=round(S['blind'] / max(1, S['shots']), 2), early=round(S['early'] / mn, 1), halt=round(S['halt'] / mn, 1), probe=round(S['probe'] / mn, 2), phit=round(S['probeHit'] / mn, 3), sus=round(S['sus'] / mn, 2), sushit=round(S['susHit'] / mn, 3), hide=round(S['hide'] / g, 3),
                vs={k: round(v[0] / max(1, v[1]), 2) for k, v in sorted(vs.items())}, r=round(float(R.mean()), 4), ev=round(float(1 - np.var(ret[ok] - (V * rsd + rm).reshape(-1)[ok]) / np.var(ret[ok])), 3), vl=round(float(aux[0]), 3), H=round(float(aux[1]), 2), Hon=[round(float(q), 3) for q in aux[4:]], kl=round(float(aux[2]), 4), bc=round(float(aux[3]), 2), fo=round(float(FO.any(2).mean()), 4), live=round(live, 2), sps=int(steps / (time.time() - t0)), roll=round(tr / 20, 2), learn=round(tl / 20, 2)); tr = tl = 0.0
            if S.get('games'): q = S['games']; gs = max(1, sum(S[f'g{k}'] for k in range(HEADS[3]))); rec.update(games=q, caps=round(S['caps'] / q, 2), lost=round(S['lost'] / q, 2), takes=round(S['takes'] / q, 2), taken=round(S['taken'] / q, 2), run=round(S['run'] / g, 2), goal=[round(S[f'g{k}'] / gs, 2) for k in range(HEADS[3])])
            log.write(json.dumps(rec) + '\n'); log.flush(); print(json.dumps(rec), flush=True)
        if a.early and it <= a.early: save(f'{a.out}/e{steps + base}.npz', steps)
        if it % 50 == 0: save(a.out + '/last.npz', steps); a.ema and save(a.out + '/ema.npz', steps, ema)
        if it % 350 == 0: save(f'{a.out}/s{(steps + base) // 1000000}.npz', steps)
finally:
    save(a.out + '/last.npz', steps); a.ema and save(a.out + '/ema.npz', steps, ema)
    for p in procs:
        try: p.stdin.write(b'q')
        except Exception: pass
    shutil.rmtree(shm, ignore_errors=True)
