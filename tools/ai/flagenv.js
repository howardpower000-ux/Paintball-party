// 깃발 뺏기 학습장: 진짜 규칙의 깃발 뺏기를 처음부터 끝까지 치르며 '작전'(맡을 일 · 걸음새, public/flagbrain.js)을 배움. 싸우는 법은 이미 배운 신경망(public/flagfight.js) 그대로
//   const F = new Fleet([[배우는 봇, 상대, 함께할 다른 편], …], 씨앗, 옵션)    상대가 0이면 배우는 봇끼리 반씩 나눠 붙음. 한 걸음 = 0.5초
//   flagtrain.py가 씀
'use strict';
const fs = require('fs'), path = require('path'), E = require('./env.js'), Flag = require('../../public/flagbrain.js'), { Brain, MAPS, clock, HC, DT } = E, { EVERY } = Brain, { fast } = require('./fastnet.js'), G = Flag.GOAL, GAIT = Flag.GAIT;
const NOBS = Flag.NOBS, HEADS = Flag.HEADS, FOES = 3, NPRIV = E.NPRIV + FOES * (1 + Flag.GOALS); // 채점하는 신경망만 더 보는 것: 상대마다 언제 부활하는지 · 무엇을 맡았는지
// 상 (한 편이 다 같이 받는 것: cap 득점 · flag 깃발이 집에 가까워진 만큼 · win 이김. 그 일을 한 봇은 own만큼 더, 나머지는 그 절반씩 덜 받음 → 누가 한 일인지 알아야 빨리 배움. save · back도 같은 편끼리 나눔: save 우리 깃발 든 상대를 잡음 · back 떨어진 우리 깃발을 되찾음 · kill · die)
const FW = { cap: 4, flag: 3, win: 4, own: 0.5, save: 0.5, back: 0.3, kill: 0.25, die: 0.25 };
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
let pastN = 0, pastL = []; const pasts = (o, B = Flag) => { if (o.pastDir && pastN++ % 40 === 0) pastL = fs.readdirSync(o.pastDir).filter((f) => f.endsWith('.js')).map((f) => path.join(o.pastDir, f)).filter((f) => flagNet(f, B)); return pastL; };
const fights1 = new Map(), fightNet = (f) => { if (!fights1.has(f)) fights1.set(f, fast(require(path.resolve(f)))); return fights1.get(f); };
const fnets = new Map(), flagNet = (f, B = Flag) => { if (!fnets.has(f)) fnets.set(f, fast(require(path.resolve(f)), B.HEADS, [B.NOBS])); return fnets.get(f); };
const base = new Float32Array(NOBS), out2 = [0, 0], out3 = [0, 0, 0];

class World extends E.World {
  get B() { return Flag; } // (siteenv.js는 여기를 sitebrain.js로)
  constructor([L, S, M], o) {
    super(L, S, o); this.M = M || 0; this.W = { ...FW, ...o.W }; this.team = true; this.mode = 'ctf';
    this.cfg = this.ev('((map, ms, target) => { mode = "ctf"; weapon = "sniper"; mapSel.ctf = map; settings.ctfTarget = target; settings.ctfSec = 300; settings.rpg = false; settings.snipeMs = ms; botLevel = "normal"; aiExt = true; for (const k of [...players.keys()]) players.delete(k); phase = "lobby"; })');
    this.init = this.ev('((a, b, secs) => { ctf.score.blue = a; ctf.score.red = b; endsAt = Date.now() + secs * 1000; })'); this.peek = this.ev('(() => ({ phase, ctf, winner }))'); this.flagAt = this.ev('flagAt'); this.flagger = this.ev('flagger'); this.dist = this.ev('flagDist');
    this.late = this.ev('(() => { const k = ctf.kills; if (phase === "game" && ctf.sudden && k.blue !== k.red) endGame(k.blue > k.red ? "blue" : "red"); })'); // 연장전에서 킬이 나면 끝 (server.js는 setTimeout으로 하는데 학습장에는 그 시계가 없음)
    this.maps = Object.keys(MAPS).filter((id) => (!o.maps || o.maps.includes(id)) && this.supports(id, 'ctf')).flatMap((id) => Array((o.mapW && o.mapW[id]) || 1).fill(id)); /* 옵션 mapW: 맵마다 몇 배로 자주 할지 (지는 맵 위주로 배우기) */ this.net = fightNet(o.net || path.join(__dirname, '..', '..', 'public', 'flagfight.js')); // 싸우는 신경망
  }
  foes() { // 이번 판 상대 한 편의 종류
    const o = this.o, P = pasts(o, this.B), F = o.foes || { past: 3, old: 0.8, bot: 3.4, human: 2.8 }, k = wpick(Object.entries(F).filter(([q]) => q !== 'past' || P.length));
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
      if (!k) this.a.push({ p, k: 0, d: 0, still: 0, net: this.net }); else this.bots.push({ p, kind: k[0], l: '사람:달려들기', real: k[0] === 'human', d: 0, net: k[0] === 'past' || k[0] === 'old' ? this.net : null, fnet: k[0] === 'past' ? flagNet(k[1]) : null });
    }
    for (const b of this.bots) if (b.real) { E.sit(b, this); b.h.policy = human; }
    this.startGame(); for (const b of this.bots) if (b.real) { b.h.start(); b.h.self = b.p; }
    for (const q of this.a) q.p.sk = Brain.persona(o.skill !== undefined ? o.skill : Math.random() < 0.85 ? u(0.85, 1) : u(0, 0.85), Math.random()); for (const b of this.bots) if (b.net) b.p.sk = Brain.persona(u(0.85, 1), Math.random());
    const secs = o.secs || (Math.random() < 0.5 ? 300 : u(45, 300)), late = !o.even && Math.random() < 0.4; this.init(late ? Math.floor(Math.random() * target) : 0, late ? Math.floor(Math.random() * target) : 0, first ? u(20, secs) : secs);
    for (const q of [...this.a, ...this.bots]) if (!q.real) this.snipe.think(q.p, clock.now, 0.033, null);
    this.c = this.peek().ctf; this.sc = { ...this.c.score }; this.ph = { blue: this.prog('blue') }; this.pw = { blue: this.who }; this.ph.red = this.prog('red'); this.pw.red = this.who;
  }
  prog(t) { // 그 편이 득점에 얼마나 가까운지 (0 ~ 1): 깃발로 다가감 0.25까지 → 듦 0.35 → 집에 가까워질수록 1. 어느 때고 이 값이 오르면 상, 내리면 벌 (되돌아가면 도로 빼니까 맴돌아서 벌 수는 없음)
    const o = t === 'blue' ? 'red' : 'blue', f = this.c.flags[o], g = this.c.flags[t]; this.who = null; if (f.state === 'carried') { this.who = f.holder; return 0.35 + 0.65 * this.flagAt(f, t); }
    if (f.state === 'dropped') return 0.45 * (0.35 + 0.65 * this.flagAt(f, t));
    let m = 1e9; for (const p of this.players.values()) if (p.team === t && p.hp > 0) { const d = this.dist(o, p.x, p.z, p.y); if (d < m) { m = d; this.who = p.id; } } return m > 1e8 ? 0 : 0.25 * Math.max(0, 1 - m / Math.max(1, this.dist(o, g.bx, g.bz, g.by)));
  }
  teach(q) { // 걸음마 때 보고 따라 하는 본보기 → [맡을 일, 걸음새]. 여러 작전을 붙여 보니 '조심조심 다가가고, 깃발을 들거나 상대가 다 쓰러졌을 때만 뜀' + '한 명은 깃발 곁에 자리를 잡고 기다림'이 가장 나았음. 가끔은 아무거나
    const p = q.p, c = this.c, mine = c.flags[p.team], theirs = c.flags[p.team === 'blue' ? 'red' : 'blue']; if (q.life !== p.life) { q.life = p.life; let g = 0; for (const o of this.a) if (o !== q && o.p.team === p.team && o.p.hp > 0 && o.job === G.def) g++; q.job = !g && Math.random() < 0.7 ? G.def : Math.random() < 0.08 ? G.cut : Math.random() < 0.05 ? G.camp : pick([G.att, G.att, G.attL, G.attR]); }
    let foes = 0; for (const t of this.players.values()) if (t.team !== p.team && t.hp > 0) foes++; const slow = foes ? GAIT.slow : GAIT.rush;
    if (Math.random() < 0.1) return [Math.floor(Math.random() * Flag.GOALS), Math.floor(Math.random() * Flag.GAITS)]; if (theirs.holder === p.id) return [G.att, GAIT.rush];
    if (mine.state === 'dropped' && Math.hypot(mine.x - p.x, mine.z - p.z) < 30) return [G.def, GAIT.auto]; if (mine.state === 'carried') return [Math.random() < 0.6 ? G.def : G.cut, GAIT.auto];
    if ((p.shield || 0) <= 0 && this.items().some((i) => i.kind === 'shield' && Math.hypot(i.x - p.x, i.z - p.z) < 9)) return [G.item, slow]; return [foes ? q.job : G.att, foes && (q.job === G.def || q.job === G.camp) ? GAIT.wait : foes && Math.random() < 0.15 ? GAIT.seek : slow];
  }
  items() { return this.itf ? this.itf() : (this.itf = this.ev('(() => items)'))(); }
}

const STAT = ['steps', 'alive', 'kills', 'deaths', 'speed', 'still', 'games', 'caps', 'lost', 'takes', 'taken', 'saves', 'backs', 'pick'].concat(Array.from({ length: Flag.GOALS }, (_, k) => 'g' + k), Array.from({ length: Flag.GAITS }, (_, k) => 'w' + k));
class Fleet extends E.Fleet {
  get B() { return Flag; } get STAT() { return STAT; } make(l, o) { return new World(l, o); } // (siteenv.js가 거점 팀전 것으로 바꿔 끼움)
  constructor(layout, seed, o = {}) {
    super([], seed, o); this.NP = E.NPRIV + FOES * (1 + this.B.GOALS); this.X = this.B.NOBS + (o.priv ? this.NP : 0); this.w = layout.map((l) => this.make(l, o)); this.N = layout.reduce((s, q) => s + q[0], 0); this.T = 0; this.own = null; if (o.warm || o.dash) this.fb = new Uint8Array(this.N); /* 본보기대로 시킨 걸음 */ for (const w of this.w) w.reset(true);
  }
  clear() { this.stat = {}; for (const k of this.STAT) this.stat[k] = 0; this.vs = {}; }
  tally(k, a, b) { const q = this.vs[k] || (this.vs[k] = [0, 0]); q[0] += a; q[1] += b; }
  see(q, w, obs, at) {
    const p = q.p, s = p.b && p.b.sn, on = p.hp > 0 && s && s.life === p.life; if (on) w.snipe.observe(p, clock.now, obs, at); else obs.fill(0, at, at + this.X);
    w.flagger.see(p, clock.now, obs, at + Brain.NOBS); if (!this.o.priv) return; const { NOBS, GOALS } = this.B; this.priv(p, w, obs, at + NOBS);
    let i = at + NOBS + E.NPRIV; const L = []; for (const t of w.players.values()) if (t !== p && w.foe(p, t)) L.push([t.hp > 0 ? Math.hypot(t.x - p.x, t.z - p.z) : 999, t]); L.sort((a, b) => a[0] - b[0]);
    for (let k = 0; k < FOES; k++) { const t = L[k] && L[k][1], z = t && t.b && t.b.sn; obs[i++] = t && t.hp <= 0 ? 0.2 + Math.max(0, t.respawnAt - clock.now) / 5000 : 0; for (let j = 0; j < GOALS; j++) obs[i++] = t && t.hp > 0 && z && z.fl && z.gl === j ? 1 : 0; }
  }
  fight(b, w, n) { // 0.1초마다: 싸우는 신경망 (배우는 봇 · 예전의 나 · 예전 AI 고수가 모두 같은 것). 예전의 나는 작전도 스스로 고름
    const p = b.p, s = p.b && p.b.sn, now = clock.now; if (!(p.hp > 0) || !s || s.life !== p.life) return; s.old = !!b.net.old; s.lite = !!b.net.lite; s.bare = !!b.net.bare; w.snipe.observe(p, now, base, 0);
    if (b.fnet && (n === 0 || s.gn > 1e8)) { w.flagger.see(p, now, base, Brain.NOBS); b.fnet(base, out2, 1); w.flagger.choose(p, out2[0], out2[1]); }
    b.net(base, out3, w.snipe.unsure(s, now)); w.snipe.decide(p, out3[0], out3[1], out3[2]);
  }
  // flag: 0 보통  1 판이 끝남  3 쓰러져 있음(판단은 안 배우고 점수 매기기만)  4 쓰러진 채로 판이 끝남.
  step(act, obs, rew, flag) {
    let i = 0; const S = this.stat, H = HEADS.length, warm = this.o.warm && this.T++ < this.o.warm;
    for (const w of this.w) for (const q of w.a) {
      const p = q.p, s = p.b.sn, a = i * H; q.was = p.hp > 0 && !!s && s.life === p.life; q.k = p.kills; q.d = p.deaths; q.x = p.x; q.z = p.z; if (this.fb) this.fb[i] = 0;
      if (q.was && !q.skip) { if (warm) { [act[a], act[a + 1]] = w.teach(q); this.fb[i] = 1; } if (s.gt) { S['g' + act[a]]++; S.pick++; } S['w' + act[a + 1]]++; if (w.flagger.choose(p, act[a], act[a + 1]) && this.o.dash) this.fb[i] = 1; /* 옵션 dash: 틈이 나서 뛴 걸음(flagbrain.js dash)은 스스로 고른 것이 아니라고 적음 (flagtrain.py --bc 0이면 배움에서 뺌) */ } i++;
    }
    const t0 = clock.now, T0 = this.w.map((w) => this.before(w, t0)); for (const w of this.w) { w.fin = null; w.R = { blue: 0, red: 0 }; w.extra = new Map(); }
    for (let n = 0; n < Flag.EVERY; n++) {
      for (const w of this.w) if (!w.fin) { for (const q of w.a) this.fight(q, w, n); for (const b of w.bots) if (b.net) this.fight(b, w, n); }
      for (let m = 0; m < EVERY; m++) { clock.now += DT; for (const w of this.w) { if (w.fin) continue; for (const b of w.bots) if (b.real) E.phone(b); w.tick(); for (const b of w.bots) if (b.real) { b.flush(b.ws); b.S.t = clock.now; b.h.snap(); } w.late(); const g = w.peek(); if (g.phase !== 'game') w.fin = g; } }
      this.w.forEach((w, wi) => { if (!w.done) this.team(w, T0[wi]); w.done = !!w.fin; });
    }
    i = 0;
    for (const w of this.w) {
      const W = w.W, win = w.fin ? w.fin.winner : null; w.done = false; if (w.fin) { this.lastWin = win; S.games++; if (w.S) { const v = win === w.side ? 1 : 0; this.tally(w.kind, v, 1); met(w.kind, v); } }
      for (const q of w.a) {
        const p = q.p, o = p.team === 'blue' ? 'red' : 'blue'; let r = w.R[p.team] - w.R[o] + (w.extra.get(p) || 0) + W.kill * (p.kills - q.k) - (p.deaths > q.d ? W.die : 0); if (win) r += W.tie !== undefined && w.c.score.blue === w.c.score.red ? (win === p.team ? 0.5 : -0.5) * W.win - W.tie : win === p.team ? W.win : -W.win; // (옵션 W.tie: 깃발 점수가 같은 채 킬로 갈린 판은 양쪽 다 이만큼 벌)
        S.kills += p.kills - q.k; S.deaths += p.deaths - q.d; S.steps++; if (q.was) { S.alive++; const v = Math.hypot(p.x - q.x, p.z - q.z); if (p.deaths === q.d) { S.speed += v / 0.495; if (v < 0.1) S.still++; } }
        flag[i] = q.was ? (w.fin ? 1 : 0) : w.fin ? 4 : 3; rew[i++] = r;
      }
      if (w.fin) w.reset(false);
    }
    this.observe(obs);
  }
  before(w, t0) { return ['blue', 'red'].map((t) => { const f = w.c.flags[t], h = f.holder && w.find(f.holder); return { state: f.state, h, d: h ? h.deaths : 0, x: f.x, z: f.z, left: 10000 - (t0 - f.dropAt) }; }); }
  team(w, T0) { // 0.1초 동안 깃발에 생긴 일 → 편 상 (w.R)과 그 일을 한 봇의 몫 (w.extra)
    const W = w.W, S = this.stat, c = w.c, give = (p, v) => w.extra.set(p, (w.extra.get(p) || 0) + v), mate = (p, v) => { for (const q of w.a) if (q.p.team === p.team) give(q.p, q.p === p ? v : -v / 2); }; // mate: 그 봇에게 주는 만큼 같은 편에서 뺌 (편으로는 0. 안 그러면 일부러 깃발을 내주고 되찾는 것이 이득)
    ['blue', 'red'].forEach((t, k) => {
      const f = c.flags[t === 'blue' ? 'red' : 'blue'], was = T0[1 - k], x = w.prog(t), n = c.score[t] - w.sc[t], v = W.flag * (x - w.ph[t]) + W.cap * n; w.R[t] += v;
      // 그 일을 한 봇은 더, 나머지는 덜. 이것도 '지금 값'의 차이로만 줌: 깃발로 뛰어가 더 받은 것은 죽거나 떨어뜨리면 도로 빠짐 (안 빼면 무작정 뛰어들고 죽기를 되풀이하는 것이 이득이 됨)
      const part = (id, who, val) => (who ? val * (id === who ? W.own : -W.own / 2) : 0); for (const q of w.a) if (q.p.team === t) give(q.p, W.flag * (part(q.p.id, w.who, x) - part(q.p.id, w.pw[t], w.ph[t])) + (n ? part(q.p.id, w.pw[t], W.cap * n) : 0));
      w.ph[t] = x; w.pw[t] = w.who; w.sc[t] = c.score[t]; const took = was.state === 'base' && f.state !== 'base' ? 1 : 0, us = !w.S || t === w.side;
      if (us) { S.caps += n; S.takes += took; } if (!us || !w.S) { S.lost += n; S.taken += took; } if (w.S) this.tally('점' + w.kind, us ? n : 0, us ? 0 : n);
      if (was.h && was.h.deaths > was.d) for (const q of w.a) if (q.p.team !== t && q.p.kills > (q.k1 === undefined ? q.k : q.k1)) { mate(q.p, W.save); S.saves++; } // 우리 깃발 든 상대를 잡음
      if (was.state === 'dropped' && f.state === 'base' && was.left > 400) for (const q of w.a) if (q.p.team !== t && q.p.hp > 0 && Math.hypot(q.p.x - was.x, q.p.z - was.z) < 2.6) { mate(q.p, W.back); S.backs++; } // 되찾음
      const h = f.holder && w.find(f.holder); T0[1 - k] = { state: f.state, h, d: h ? h.deaths : 0, x: f.x, z: f.z, left: 10000 - (clock.now - f.dropAt) };
    }); for (const q of w.a) q.k1 = q.p.kills;
  }
}
module.exports = { NPRIV, NOBS, HEADS, Fleet, World, Brain, Flag, TICK: Flag.TICK, flagNet, human, VS, FW, FOES, STAT, wpick, met, hard }; // (뒤의 넷은 flagfight.js가 씀)
if (require.main === module) { // 빠르기 · 이상한 값 재기: node tools/ai/flagenv.js [짜임] [걸음] [옵션]
  const F = new Fleet(JSON.parse(process.argv[2] || '[[6,0],[3,3],[3,3],[2,3,1],[2,2]]'), 1, { priv: 1, ...JSON.parse(process.argv[4] || '{}') }), n = F.N, H = HEADS.length, obs = new Float32Array(n * F.X), rew = new Float32Array(n), flag = new Uint8Array(n), act = new Uint8Array(n * H); F.observe(obs);
  const t = process.hrtime.bigint(), T = Number(process.argv[3] || 600); let bad = 0, sum = 0; const fl = [0, 0, 0, 0, 0], mx = new Float32Array(F.X);
  for (let k = 0; k < T; k++) { for (let i = 0; i < n; i++) if (Math.random() < 0.5) for (let h = 0; h < H; h++) act[i * H + h] = Math.random() * HEADS[h]; F.step(act, obs, rew, flag); for (let i = 0; i < n; i++) { fl[flag[i]]++; sum += rew[i]; } for (let i = 0; i < obs.length; i++) { const v = Math.abs(obs[i]); if (v > mx[i % F.X]) mx[i % F.X] = v; if (!(v < 50)) { bad++; if (bad < 8) console.log('이상한 값', i % F.X, obs[i]); } } }
  const s = Number(process.hrtime.bigint() - t) / 1e9; console.log(`배우는 봇 ${n}, ${Math.round(T * n / s)}걸음/초 (한 걸음 0.5초), 이상한 값 ${bad}, 상 합 ${sum.toFixed(1)}, flag ${fl}`); console.log(JSON.stringify(F.stat), JSON.stringify(F.vs)); console.log('늘 0인 칸', [...mx].map((v, k) => (v ? -1 : k)).filter((k) => k >= 0).join(' '));
}
