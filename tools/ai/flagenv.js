// 깃발 뺏기 학습장: env.js(저격전 학습장)와 같은 몸 · 같은 서버로, 진짜 규칙의 깃발 뺏기 한 판 한 판을 처음부터 끝까지 치르며 배움
//   const F = new Fleet([[배우는 봇, 상대, 함께할 다른 편], …], 씨앗, 옵션)    상대가 0이면 배우는 봇끼리 반씩 나눠 붙음
//   train.py --env flagenv.js 로 씀. 판단은 넷: 걷기(9번 = 길 따라 곧장) · 보기 · 단추 · 맡을 일 (public/flagbrain.js)
'use strict';
const fs = require('fs'), path = require('path'), E = require('./env.js'), Flag = require('../../public/flagbrain.js'), { Brain, MAPS, clock, HC, DT } = E, { EVERY } = Brain, G = Flag.GOAL;
const NOBS = Flag.NOBS, HEADS = Flag.HEADS, FOES = 3, NPRIV = E.NPRIV + FOES * (1 + Flag.GOALS); // 채점하는 신경망만 더 보는 것: 상대마다 언제 부활하는지 · 무엇을 맡았는지
// 상 (한 편이 다 같이 받는 것: cap 득점 · flag 깃발이 집에 가까워진 만큼 · win 이김. 혼자 받는 것: kill · die · dent, 그리고 사람다운 몸가짐은 env.js의 것을 작게)
const FW = { cap: 6, flag: 4, win: 3, save: 0, kill: 0.3, die: 0.3, dieCamp: 0, dent: 0.15, dented: 0.15, goal: 0, way: 0.003, hunt: 0.003, idle: 0.003, sit: 0.004, probe: 0.03, peek: 0.005 };
const rnd = Math.random, pick = (l) => l[Math.floor(Math.random() * l.length)], u = (a, b) => a + (b - a) * Math.random();
const wpick = (L) => { let s = 0; for (const [, w] of L) s += w; let r = Math.random() * s; for (const [k, w] of L) if ((r -= w) <= 0) return k; return L[0][0]; };

// ---------- 폰을 든 사람들 (humancheck의 손). 한 목숨마다 깃발 노리기 · 지키기 · 싸우기 가운데 하나를 맡음 ----------
const fights = ['rush', 'strafe', 'jig', 'corner'];
function human(h, dt) {
  const m = h.mem, c = h.S.ev('ctf'); if (!m.job) { m.job = h.job ? h.job : wpick([['flag', 5], ['guard', 3], ['fight', 2]]); m.fight = pick(fights); }
  const mine = c.flags[h.self.team], f = c.flags[h.self.team === 'blue' ? 'red' : 'blue']; if (m.job === 'flag' || f.holder === h.self.id) return HC.STYLES.flag(h, dt); if (m.job === 'fight' && mine.state === 'base') return HC.STYLES[m.fight](h, dt);
  const t = h.target(), thief = mine.state === 'carried', far = Math.hypot(mine.x - h.x, mine.z - h.z);
  if (thief || mine.state === 'dropped') h.walk(mine.x, mine.z, mine.y || 0);
  else { if (!m.post || h.now > m.postT) { m.postT = h.now + u(5000, 12000); m.post = null; for (let k = 0; k < 12 && !m.post; k++) { const q = h.fn.randomWalkPoint(mine.bx, mine.bz, 9); if (Math.abs((q[2] || 0) - (mine.by || 0)) < 1) m.post = q; } m.post = m.post || [mine.bx, mine.bz, mine.by || 0]; m.yaw = HC.yawTo(f.bx - h.x, f.bz - h.z); } h.walk(m.post[0], m.post[1], m.post[2] || 0); }
  if (t) { HC.shootAt(h, t); if (!thief && far < 14) HC.sway(h, t, 200, 600); return; }
  const s = h.sounds[h.sounds.length - 1]; if (s) h.look(HC.yawTo(s.x - h.x, s.z - h.z)); else if (h.mx || h.mz) h.look(HC.yawTo(h.mx, h.mz)); else { if (h.now > (m.scan || 0)) { m.scan = h.now + u(700, 1800); m.sy = m.yaw + u(-1, 1); } h.look(m.sy); }
}
const VS = {}, met = (k, w) => { const q = VS[k] || (VS[k] = [1, 2]); q[0] += w; q[1]++; if (q[1] > 60) { q[0] /= 2; q[1] /= 2; } }, hard = (k) => { const q = VS[k] || [1, 2]; return 0.2 + 1.2 * (1 - q[0] / q[1]); }; // 자주 지는 상대를 더 자주 만남
let pastN = 0, pastL = []; const pasts = (o) => { if (o.pastDir && pastN++ % 40 === 0) pastL = fs.readdirSync(o.pastDir).filter((f) => f.endsWith('.js')).map((f) => path.join(o.pastDir, f)).filter((f) => flagNet(f)); return pastL; };
const fnets = new Map(), flagNet = (f) => { if (!fnets.has(f)) fnets.set(f, Flag.loadNet(require(path.resolve(f)))); return fnets.get(f); };
const base = new Float32Array(NOBS), out4 = [0, 0, 0, 0], out3 = [0, 0, 0];

class World extends E.World {
  constructor([L, S, M], o) {
    super(L, S, o); this.M = M || 0; this.W = { ...E.W0, ...FW, ...o.W }; this.team = true; this.mode = 'ctf';
    this.cfg = this.ev('((map, ms, target) => { mode = "ctf"; weapon = "sniper"; mapSel.ctf = map; settings.ctfTarget = target; settings.ctfSec = 300; settings.rpg = false; settings.snipeMs = ms; botLevel = "normal"; aiExt = true; for (const k of [...players.keys()]) players.delete(k); phase = "lobby"; })');
    this.init = this.ev('((a, b, secs) => { ctf.score.blue = a; ctf.score.red = b; endsAt = Date.now() + secs * 1000; })'); this.peek = this.ev('(() => ({ phase, ctf, winner }))'); this.flagAt = this.ev('flagAt'); this.flagger = this.ev('flagger'); this.dist = this.ev('flagDist');
    this.maps = Object.keys(MAPS).filter((id) => (!o.maps || o.maps.includes(id)) && this.supports(id, 'ctf')); this.old = E.pastNet(path.join(__dirname, '..', '..', 'public', 'snipenet.js'));
  }
  foes() { // 이번 판 상대 한 편의 종류
    const o = this.o, P = pasts(o), F = o.foes || { past: 3, old: 0.8, bot: 3.4, human: 2.8 }, k = wpick(Object.entries(F).filter(([q]) => q !== 'past' || P.length));
    if (k === 'past') return ['past', pick(P)]; if (k === 'old') return ['old', '예전']; if (k === 'human') return ['human', '사람'];
    return ['bot', o.only || wpick(['hell', 'god', 'beyond', 'doom', 'doom', 'impossible'].map((l) => [l, hard(l) * (l === 'impossible' ? 0.5 : 1)]))];
  }
  reset(first) {
    const o = this.o; this.map = o.deck ? this.maps[(this.at = (this.at === undefined ? Math.floor(Math.random() * this.maps.length) : this.at + 1)) % this.maps.length] : pick(this.maps); // (옵션 deck: 맵을 차례대로, 재기용)
    this.ms = Math.random() < 0.85 ? 1100 : Math.round(400 * Math.exp(Math.random() * 2.2)); const target = o.target || pick([1, 2, 3, 3, 3, 3, 4, 5]); this.cfg(this.map, this.ms, target);
    const [kind, l] = this.S ? this.foes() : ['self', '자신'], list = [], side = Math.random() < 0.5 ? ['blue', 'red'] : ['red', 'blue']; this.kind = l === '예전' || kind === 'past' ? kind : l; this.side = side[0];
    if (!this.S) for (let k = 0; k < this.L; k++) list.push([side[k % 2], null]); else { for (let k = 0; k < this.L; k++) list.push([side[0], null]); const mk = this.M && this.foes(); for (let k = 0; k < this.M; k++) list.push([side[0], mk]); for (let k = 0; k < this.S; k++) list.push([side[1], [kind, l]]); }
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    this.a = []; this.bots = [];
    for (const [team, k] of list) {
      const p = this.addAiBot(team, k && k[0] === 'bot' ? k[1] : 'ai3'); p.flagExt = !k && !this.oldWay || !!k && k[0] === 'past';
      if (!k) this.a.push({ p, k: 0, d: 0, still: 0, teach: Math.random() < (o.teach || 0) }); else this.bots.push({ p, kind: k[0], l: '사람:달려들기', real: k[0] === 'human', d: 0, net: k[0] === 'past' ? flagNet(k[1]) : k[0] === 'old' ? this.old : null });
    }
    for (const b of this.bots) if (b.real) { E.sit(b, this); b.h.policy = human; }
    this.startGame(); for (const b of this.bots) if (b.real) { b.h.start(); b.h.self = b.p; }
    for (const q of this.a) q.p.sk = Brain.persona(o.skill !== undefined ? o.skill : Math.random() < 0.85 ? u(0.85, 1) : u(0, 0.85), Math.random()); for (const b of this.bots) if (b.net) b.p.sk = Brain.persona(u(0.85, 1), Math.random());
    const secs = o.secs || (Math.random() < 0.5 ? 300 : u(45, 300)), late = !o.even && Math.random() < 0.4; this.init(late ? Math.floor(Math.random() * target) : 0, late ? Math.floor(Math.random() * target) : 0, first ? u(20, secs) : secs);
    for (const q of [...this.a, ...this.bots]) if (!q.real) this.snipe.think(q.p, clock.now, 0.033, null);
    this.c = this.peek().ctf; this.sc = { ...this.c.score }; this.ph = { blue: this.prog('blue'), red: this.prog('red') };
  }
  prog(t) { // 그 편이 득점에 얼마나 가까운지 (0 ~ 1): 깃발로 다가감 0.25까지 → 듦 0.35 → 집에 가까워질수록 1. 어느 때고 이 값이 오르면 상, 내리면 벌 (되돌아가면 도로 빼니까 맴돌아서 벌 수는 없음)
    const o = t === 'blue' ? 'red' : 'blue', f = this.c.flags[o], g = this.c.flags[t]; if (f.state === 'carried') return 0.35 + 0.65 * this.flagAt(f, t);
    if (f.state === 'dropped') return 0.45 * (0.35 + 0.65 * this.flagAt(f, t));
    let m = 1e9; for (const p of this.players.values()) if (p.team === t && p.hp > 0) m = Math.min(m, this.dist(o, p.x, p.z, p.y)); return m > 1e8 ? 0 : 0.25 * Math.max(0, 1 - m / Math.max(1, this.dist(o, g.bx, g.bz, g.by)));
  }
  teach(q) { // 걸음마 때 보고 따라 하는 본보기: 예전 규칙(ctfGoal)과 비슷하게, 가끔은 아무거나
    const p = q.p, c = this.c, mine = c.flags[p.team], theirs = c.flags[p.team === 'blue' ? 'red' : 'blue'], D = (f) => this.dist(p.team, p.x, p.z, p.y) ; if (q.life !== p.life) { q.life = p.life; q.job = Math.random() < 0.36 ? 'def' : 'att'; }
    if (Math.random() < 0.12) return Math.floor(Math.random() * Flag.GOALS); if (theirs.holder === p.id) return Math.random() < 0.7 ? G.att : pick([G.attL, G.attR]);
    if (mine.state === 'dropped' && (q.job === 'def' || Math.hypot(mine.x - p.x, mine.z - p.z) < 30)) return G.def; if (mine.state === 'carried') return Math.random() < 0.5 ? G.def : G.cut;
    if ((p.shield || 0) <= 0 && Math.random() < 0.5 && this.c && this.items().some((i) => Math.hypot(i.x - p.x, i.z - p.z) < 9)) return G.item;
    if (q.job === 'def') return Math.random() < 0.7 ? G.def : G.cut; if (theirs.state === 'carried') return pick([G.att, G.att, G.attL, G.attR, G.camp]); return Math.random() < 0.5 ? G.att : pick([G.attL, G.attR]);
  }
  items() { return this.itf ? this.itf() : (this.itf = this.ev('(() => items)'))(); }
}

const STAT = ['steps', 'alive', 'kills', 'deaths', 'shots', 'hits', 'calm', 'flip', 'spin', 'stuck', 'idle', 'speed', 'scope', 'blind', 'early', 'halt', 'probe', 'probeHit', 'hide', 'sus', 'susHit', 'games', 'caps', 'lost', 'takes', 'taken', 'run'].concat(Array.from({ length: Flag.GOALS }, (_, k) => 'g' + k));
class Fleet extends E.Fleet {
  constructor(layout, seed, o = {}) {
    super([], seed, o); this.X = NOBS + (o.priv ? NPRIV : 0); this.w = layout.map((l) => new World(l, o)); this.N = layout.reduce((s, q) => s + q[0], 0); for (const w of this.w) w.reset(true);
  }
  clear() { this.stat = {}; for (const k of STAT) this.stat[k] = 0; this.vs = {}; }
  tally(k, a, b) { const q = this.vs[k] || (this.vs[k] = [0, 0]); q[0] += a; q[1] += b; }
  see(q, w, obs, at) {
    const p = q.p, s = p.b && p.b.sn, on = p.hp > 0 && s && s.life === p.life; if (on) w.snipe.observe(p, clock.now, obs, at); else obs.fill(0, at, at + this.X);
    w.flagger.see(p, clock.now, obs, at + Brain.NOBS); if (!this.o.priv) return; this.priv(p, w, obs, at + NOBS);
    let i = at + NOBS + E.NPRIV; const L = []; for (const t of w.players.values()) if (t !== p && w.foe(p, t)) L.push([t.hp > 0 ? Math.hypot(t.x - p.x, t.z - p.z) : 999, t]); L.sort((a, b) => a[0] - b[0]);
    for (let k = 0; k < FOES; k++) { const t = L[k] && L[k][1], z = t && t.b && t.b.sn; obs[i++] = t && t.hp <= 0 ? 0.2 + Math.max(0, t.respawnAt - clock.now) / 5000 : 0; for (let j = 0; j < Flag.GOALS; j++) obs[i++] = t && t.hp > 0 && z && z.fl && z.gl === j ? 1 : 0; }
  }
  script(b, w) { // 신경망으로 움직이는 상대 (전에 배운 깃발 머리 · 예전 AI 고수)
    const p = b.p, s = p.b && p.b.sn, now = clock.now; if (!(p.hp > 0) || !s || s.life !== p.life) return; s.old = false; w.snipe.observe(p, now, base, 0);
    if (s.fl) { w.flagger.see(p, now, base, Brain.NOBS); b.net(base, out4, 1); w.snipe.decide(p, out4[0], out4[1], out4[2], out4[3]); } else { b.net(base, out3, w.snipe.unsure(s, now)); w.snipe.decide(p, out3[0], out3[1], out3[2]); }
  }
  // flag: 0 보통  1 판이 끝남  3 쓰러져 있음(판단은 안 배우고 점수 매기기만)  4 쓰러진 채로 판이 끝남
  // q.fb: 본보기대로 시킨 칸 (비트마다 걷기 · 보기 · 단추 · 맡을 일)
  step(act, obs, rew, flag) {
    let i = 0; const S = this.stat, H = HEADS.length;
    for (const w of this.w) for (const q of w.a) {
      const p = q.p, s = p.b.sn, a = i * H; q.was = p.hp > 0 && !!s && s.life === p.life; q.k = p.kills; q.sc = p.score; q.d = p.deaths; q.sh = p.shield || 0; q.yaw = p.yaw; q.act0 = q.was ? s.act : null; q.shots = q.was ? s.shots : 0; q.early = q.was ? s.early : 0; q.x = p.x; q.z = p.z; q.on0 = q.was && !!(s.slots[0] && s.slots[0].on); q.fb = 0;
      if (q.was) {
        if (q.teach) { const got = w.c.flags[p.team === 'blue' ? 'red' : 'blue'].holder === p.id; if (s.gt) { act[a + 3] = w.teach(q); q.fb |= 8; } if (!s.hold && s.way && (got || !s.slots.some((e) => e && (e.on || (e.src && clock.now - e.seen < 1500))))) { act[a] = Flag.RUN; q.fb |= 1; } }
        if (s.gt) S['g' + act[a + 3]]++; if (act[a] === Flag.RUN) S.run++; if (!q.skip) w.snipe.decide(p, act[a], act[a + 1], act[a + 2], act[a + 3]);
      }
      i++;
    }
    for (const w of this.w) for (const b of w.bots) if (b.net) this.script(b, w);
    const t0 = clock.now, T0 = this.w.map((w) => [w.c.flags.blue.state, w.c.flags.red.state]); for (const w of this.w) w.fin = null;
    for (let n = 0; n < EVERY; n++) { clock.now += DT; for (const w of this.w) { if (w.fin) continue; for (const b of w.bots) if (b.real) E.phone(b); w.tick(); for (const b of w.bots) if (b.real) { b.flush(b.ws); b.S.t = clock.now; b.h.snap(); } const g = w.peek(); if (g.phase !== 'game') w.fin = g; } }
    i = 0;
    this.w.forEach((w, wi) => {
      const W = w.W, c = w.c, R = {}; for (const t of ['blue', 'red']) { const x = w.prog(t), n = c.score[t] - w.sc[t]; R[t] = W.flag * (x - w.ph[t]) + W.cap * n; w.ph[t] = x; w.sc[t] = c.score[t]; const own = !w.S || t === w.side, f = t === 'blue' ? 1 : 0, took = T0[wi][f] === 'base' && c.flags[t === 'blue' ? 'red' : 'blue'].state !== 'base' ? 1 : 0; if (own) { S.caps += n; S.takes += took; } if (!own || !w.S) { S.lost += n; S.taken += took; } if (w.S) this.tally('점' + w.kind, own ? n : 0, own ? 0 : n); }
      const win = w.fin ? w.fin.winner : null; if (w.fin) { this.lastWin = win; S.games++; if (w.S) { const v = win === w.side ? 1 : 0; this.tally(w.kind, v, 1); met(w.kind, v); } }
      for (const q of w.a) {
        const p = q.p, o = p.team === 'blue' ? 'red' : 'blue'; let r = R[p.team] - R[o]; if (win) r += win === p.team ? W.win : -W.win;
        if (q.was) { S.steps++; r += this.reward(w, q, t0); flag[i] = w.fin ? 1 : 0; } else flag[i] = w.fin ? 4 : 3;
        rew[i++] = r;
      }
      if (w.fin) w.reset(false);
    });
    this.observe(obs);
  }
}
module.exports = { NPRIV, NOBS, HEADS, Fleet, World, Brain, TICK: Flag.TICK, flagNet, human, VS };
if (require.main === module) { // 빠르기 · 이상한 값 재기: node tools/ai/flagenv.js [짜임] [걸음] [옵션]
  const F = new Fleet(JSON.parse(process.argv[2] || '[[6,0],[3,3],[3,3],[2,3,1],[2,2]]'), 1, { priv: 1, ...JSON.parse(process.argv[4] || '{}') }), n = F.N, H = HEADS.length, obs = new Float32Array(n * F.X), rew = new Float32Array(n), flag = new Uint8Array(n), act = new Uint8Array(n * H); F.observe(obs);
  const t = process.hrtime.bigint(), T = Number(process.argv[3] || 1500); let bad = 0, sum = 0; const fl = [0, 0, 0, 0, 0], mx = new Float32Array(F.X);
  for (let k = 0; k < T; k++) { for (let i = 0; i < n; i++) { if (Math.random() < 0.3) act[i * H] = Math.random() * 10; if (Math.random() < 0.3) act[i * H + 1] = Math.random() * 11; if (Math.random() < 0.1) act[i * H + 2] ^= 1; act[i * H + 3] = Math.random() * Flag.GOALS; } F.step(act, obs, rew, flag); for (let i = 0; i < n; i++) { fl[flag[i]]++; sum += rew[i]; } for (let i = 0; i < obs.length; i++) { const v = Math.abs(obs[i]); if (v > mx[i % F.X]) mx[i % F.X] = v; if (!(v < 50)) { bad++; if (bad < 8) console.log('이상한 값', i % F.X, obs[i]); } } }
  const s = Number(process.hrtime.bigint() - t) / 1e9; console.log(`배우는 봇 ${n}, ${Math.round(T * n / s)}걸음/초, 이상한 값 ${bad}, 상 합 ${sum.toFixed(1)}, flag ${fl}`); console.log(JSON.stringify(F.stat), JSON.stringify(F.vs)); console.log('늘 0인 칸', [...mx].map((v, k) => (v ? -1 : k)).filter((k) => k >= 0).join(' '));
}
