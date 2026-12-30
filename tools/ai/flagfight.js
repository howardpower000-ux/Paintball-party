// 깃발 뺏기 '싸움' 학습장: 작전(public/flagnet.js)은 그대로 두고, 그 작전대로 움직이면서 싸우는 법(snipenet.js)을 진짜 3:3 깃발 뺏기에서 더 배움
//   AI_ENV=$PWD/tools/ai/flagfight.js python3 tools/ai/train.py 저장폴더 --from 싸움.npz …     (0.1초마다 고르는 것 · 상의 대부분은 env.js와 같음. 이어 배울 저장본은 pad.py로 채점 칸을 늘려서 줌)
// 옵션: macro 작전 신경망 · fw 작전의 망설임 · pastDir 예전의 나(싸우는 신경망들) · more 더 자주 나올 맵 · flagW 깃발 상의 세기 · foes 상대 섞기 · own · ex (env.js와 같음)
'use strict';
const fs = require('fs'), path = require('path'), E = require('./env.js'), F = require('./flagenv.js'), { Brain, clock, DT } = E, { EVERY } = Brain, { Flag } = F, { fast } = require('./fastnet.js');
const NPRIV = E.NPRIV + Flag.FLAG_N, X = Brain.NOBS + NPRIV, PUB = path.join(__dirname, '..', '..', 'public'), pick = (l) => l[Math.floor(Math.random() * l.length)];
const fights = new Map(), fight = (f) => { if (!fights.has(f)) fights.set(f, fast(require(path.resolve(f)))); return fights.get(f); }, buf = new Float32Array(Flag.NOBS), g2 = [0, 0];
const FOES = { past: 2.2, old: 0.4, bot: 3, human: 3.4 };

class World extends F.World {
  constructor(l, o) { if (o.gun && o.gun !== 'sniper') throw new Error('flagfight.js는 저격전만 (날아가는 탄환을 안 옮김)'); super(l, o); this.W = { ...F.FW, ...E.W0, ...o.W }; if (o.more) this.maps = this.maps.concat(this.maps.filter((m) => o.more.includes(m))); this.macro = F.flagNet(o.macro || path.join(PUB, 'flagnet.js')); }
  foes() {
    const o = this.o; if (o.pastDir && (o.pn = (o.pn || 0) + 1) % 40 === 1) o.pl = fs.readdirSync(o.pastDir).filter((f) => f.endsWith('.js')).map((f) => path.join(o.pastDir, f));
    const w = { ...FOES, ...o.foes }; let s = 0; for (const k in w) s += w[k]; let r = Math.random() * s, k = 'bot'; for (const q in w) if ((r -= w[q]) <= 0) { k = q; break; }
    if (k === 'past') { this.pf = o.pl && o.pl.length ? pick(o.pl) : path.join(PUB, 'snipenet.js'); return ['past', path.join(PUB, 'flagnet.js')]; } if (k === 'old') return ['old', '예전']; if (k === 'human') return ['human', '사람'];
    return ['bot', o.only || F.wpick(['hell', 'god', 'beyond', 'doom', 'doom', 'doom', 'impossible'].map((l) => [l, F.hard(l) * (l === 'impossible' ? 0.3 : 1)]))];
  }
  reset(first) {
    super.reset(first); const o = this.o; for (const b of this.bots) if (b.kind === 'past') { b.net = fight(this.pf); b.fnet = this.macro; }
    for (const q of this.a) { q.ex = Math.random() < (o.ex || 0) ? 1 + 3 * Math.random() : 1; Object.assign(q, { sh: 0, yaw: q.p.yaw, still: 0, act: [0, 0, 0], shots: 0 }); } // 상 매기기(env.js reward)가 쓰는 것
  }
}
class Fleet extends F.Fleet {
  constructor(layout, seed, o = {}) { super([], seed, { ...o, warm: 0 }); this.X = o.priv ? X : Brain.NOBS; this.w = layout.map((l) => new World(l, o)); this.N = layout.reduce((s, q) => s + q[0], 0); this.own = new Float32Array(this.N).fill(1); this.T = 0; this.clear(); for (const w of this.w) w.reset(true); }
  clear() { E.Fleet.prototype.clear.call(this); for (const k of ['games', 'caps', 'lost', 'takes', 'taken', 'saves', 'backs']) this.stat[k] = 0; }
  observe(obs) { let i = 0; for (const w of this.w) for (const q of w.a) { this.see(q, w, obs, i * this.X, i); i++; } }
  see(q, w, obs, at, i) {
    const p = q.p, s = p.b && p.b.sn, now = clock.now; this.own[i] = 1; if (!(p.hp > 0 && s && s.life === p.life)) { obs.fill(0, at, at + this.X); return; }
    w.snipe.observe(p, now, obs, at); if (s.gn++ >= Flag.EVERY) { for (let k = 0; k < Brain.NOBS; k++) buf[k] = obs[at + k]; w.flagger.see(p, now, buf, Brain.NOBS); w.macro(buf, g2, this.o.fw || 0.6); w.flagger.choose(p, g2[0], g2[1]); s.gn = 1; } // 작전은 배운 그대로 (게임과 같은 때에)
    if (this.o.own) this.own[i] = this.o.own / Math.min(1, q.ex * w.snipe.unsure(s, now)); if (!this.o.priv) return;
    this.priv(p, w, obs, at + Brain.NOBS); w.flagger.see(p, now, obs, at + Brain.NOBS + E.NPRIV);
  }
  // flag: 0 보통  1 이 걸음에 쓰러짐  2 쉬는 중 · 판이 바뀜
  step(act, obs, rew, flag) {
    let i = 0; const S = this.stat, k5 = this.T++ % Flag.EVERY, fw = this.o.flagW === undefined ? 0.25 : this.o.flagW;
    for (const w of this.w) for (const q of w.a) {
      const p = q.p, s = p.b.sn; q.was = p.hp > 0 && !!s && s.life === p.life; q.k = p.kills; q.sc = p.score; q.d = p.deaths; q.sh = p.shield || 0; q.yaw = p.yaw; q.act0 = q.was ? s.act : null; q.shots = q.was ? s.shots : 0; q.early = q.was ? s.early : 0; q.x = p.x; q.z = p.z; q.on0 = q.was && !!(s.slots[0] && s.slots[0].on);
      if (q.was) w.snipe.decide(p, act[i * 3], act[i * 3 + 1], act[i * 3 + 2]); i++;
    }
    for (const w of this.w) { w.fin = null; w.R = { blue: 0, red: 0 }; w.extra = new Map(); for (const b of w.bots) if (b.net) this.fight(b, w, k5); }
    const t0 = clock.now, T0 = this.w.map((w) => this.before(w, t0));
    for (let m = 0; m < EVERY; m++) { clock.now += DT; for (const w of this.w) { if (w.fin) continue; for (const b of w.bots) if (b.real) E.phone(b); w.tick(); for (const b of w.bots) if (b.real) { b.flush(b.ws); b.S.t = clock.now; b.h.snap(); } w.late(); const g = w.peek(); if (g.phase !== 'game') w.fin = g; } }
    i = 0;
    this.w.forEach((w, wi) => {
      this.team(w, T0[wi]); if (w.fin) { S.games++; if (w.S) { const v = w.fin.winner === w.side ? 1 : 0; this.tally(w.kind, v, 1); F.met(w.kind, v); } }
      for (const q of w.a) {
        const p = q.p, o = p.team === 'blue' ? 'red' : 'blue'; let r = 0; flag[i] = 2;
        if (q.was) { S.steps++; flag[i] = p.deaths > q.d ? 1 : w.fin ? 2 : 0; r = this.reward(w, q, t0) + fw * (w.R[p.team] - w.R[o] + (w.extra.get(p) || 0)); }
        rew[i++] = r;
      }
      if (w.fin) w.reset(false);
    });
    this.observe(obs);
  }
}
Fleet.prototype.reward = E.Fleet.prototype.reward;
module.exports = { NPRIV, NOBS: Brain.NOBS, HEADS: Brain.HEADS, Brain, Fleet, World };
if (require.main === module) { // 빠르기 · 이상한 값: node tools/ai/flagfight.js [짜임] [걸음] [옵션]
  const f = new Fleet(JSON.parse(process.argv[2] || '[[6,0],[3,3],[3,3],[2,3,1],[2,2]]'), 1, { priv: 1, own: 0.5, ...JSON.parse(process.argv[4] || '{}') }), n = f.N, obs = new Float32Array(n * f.X), rew = new Float32Array(n), flag = new Uint8Array(n), act = new Uint8Array(n * 3), net = fight(path.join(PUB, 'snipenet.js')), out = [0, 0, 0]; f.observe(obs);
  const t = process.hrtime.bigint(), T = Number(process.argv[3] || 3000); let bad = 0, sum = 0; const fl = [0, 0, 0];
  for (let k = 0; k < T; k++) { for (let i = 0; i < n; i++) { net(obs.subarray(i * f.X, i * f.X + Brain.NOBS), out, 0.5 / f.own[i]); for (let h = 0; h < 3; h++) act[i * 3 + h] = out[h]; } f.step(act, obs, rew, flag); for (let i = 0; i < n; i++) { fl[flag[i]]++; sum += rew[i]; } for (let i = 0; i < obs.length; i++) if (!(Math.abs(obs[i]) < 50)) { bad++; if (bad < 8) console.log('이상한 값', i % f.X, obs[i]); } }
  const s = Number(process.hrtime.bigint() - t) / 1e9; console.log(`배우는 봇 ${n}, ${Math.round(T * n / s)}걸음/초, 이상한 값 ${bad}, 상 합 ${sum.toFixed(1)}, flag ${fl}`); console.log(JSON.stringify(f.stat), JSON.stringify(f.vs));
}
