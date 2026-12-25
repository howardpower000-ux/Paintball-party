// AI 봇 학습장: 진짜 server.js를 한 일꾼 안에서 여러 개 돌림. 배우는 봇은 0.1초마다 밖(train.py)에서 고른 행동을 받고, 상과 벌을 돌려줌
//   const F = new Fleet([[배우는 봇 수, 기존 봇 최대 수], …], 씨앗, 옵션);  F.observe(obs);  F.step(act, obs, rew, flag)
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'), Brain = require('../../public/snipebrain.js'), MAPS = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'maps.json'), 'utf8'));
const { NOBS, HEADS, EVERY } = Brain, DT = 33;

// ---------- server.js를 여러 벌 (코드는 하나를 같이 써서 빠름, 시계도 하나) ----------
const clock = { now: 1e12 }, navs = new Map();
let make = null, made = 0;
function boot() {
  if (!make) {
    let src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
    const cut = (a, b) => { if (src.split(a).length !== 2) throw new Error('server.js가 바뀌었음: ' + a); src = src.replace(a, () => b); };
    cut('  const msg = worldMsg(now, itemsDue(itHost, 1, now));', '  if (aiExt) return;\n  const msg = worldMsg(now, itemsDue(itHost, 1, now));'); // 보낼 화면이 없음
    if (!/const navCache = new (Weak)?Map\(\)/.test(src)) throw new Error('navCache를 못 찾음'); src = src.replace(/const navCache = new (Weak)?Map\(\)/, 'const navCache = __navs'); // 길 찾기 표는 같이 씀
    cut('let wgrid = null, wstamp = 1;', 'let wgrid = null, wstamp = __id * 30000000 + 1;');
    make = new Function('require', '__dirname', 'process', 'console', 'setTimeout', 'setInterval', 'setImmediate', 'clearTimeout', 'clearInterval', '__navs', '__id', '__hook', src + '\n;__hook((c) => eval(c));\n//# sourceURL=server.js');
    Date.now = () => clock.now;
  }
  const emitter = (o) => { o.on = () => o; o.emit = () => {}; return o; }, noFile = () => { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; }, none = () => ({ unref() {}, ref() {} });
  const mods = {
    http: { createServer: () => emitter({ listen() {} }), get: () => emitter({ setTimeout() {}, destroy() {} }) }, fs: { readFileSync: noFile, readFile() {}, writeFileSync() {}, mkdirSync() {}, renameSync() {} }, path, os: { networkInterfaces: () => ({}) }, child_process: { exec() {} },
    perf_hooks: { performance: { now: () => clock.now - 1e12 } }, ws: { WebSocketServer: class { constructor() { emitter(this); this.clients = new Set(); } } }, 'qrcode-generator': () => ({}), './public/maps.json': MAPS, './public/snipebrain.js': Brain,
  };
  let ev = null; make((n) => mods[n], ROOT, { env: {}, platform: 'test', exit() {} }, { log() {}, error: console.error, warn() {} }, none, none, none, () => {}, () => {}, navs, made++, (f) => { ev = f; });
  return ev;
}

const LV = { easy: ['normal', 'hard', 'hell', 'inferno', 'abyss'], mix: ['normal', 'hard', 'hard', 'hell', 'hell', 'inferno', 'abyss', 'god', 'god', 'beyond', 'doom'] };
const W0 = { kill: 1, die: 0.45, dieCamp: 0.4, dent: 0.35, dented: 0.3, goal: 1, way: 0.012, hunt: 0.012, face: 0.006, spin: 0.003, spinF: 0.0008, flip: 0.008, flipF: 0.003, move: 0.002, lookc: 0.0018, stuck: 0.012, idle: 0.008, sit: 0.012, peer: 0.006, blind: 0.04, miss: 0.02, early: 0.012, scope: 0.004, wall: 0.004 };
class World {
  constructor(L, S, o) {
    Object.assign(this, { L, S, o, W: Object.assign({}, W0, o.W), ev: boot(), a: [], left: 0 });
    this.set = this.ev('((md, map, ms) => { mode = md === "dm" ? "team" : md; weapon = "sniper"; mapSel[mode] = map; settings.site = md !== "dm"; settings.target = settings.killTarget = 20000; settings.ctfTarget = 20; settings.ctfSec = 1800; settings.rpg = false; settings.snipeMs = ms; settings.ffaSec = 1800; botLevel = "normal"; aiExt = true; for (const k of [...players.keys()]) players.delete(k); })');
    for (const f of ['startGame', 'addAiBot', 'tick', 'players', 'snipe', 'supports']) this[f] = this.ev(f);
    this.find = this.ev('findPlayer');
  }
  reset(first) {
    const o = this.o, pick = (l) => l[Math.floor(Math.random() * l.length)], all = this.L + this.S >= 4;
    this.mode = all && Math.random() < (o.team === undefined ? 0.35 : o.team) ? pick(['team', 'dm', 'ctf']) : 'ffa';
    const ok = Object.keys(MAPS).filter((id) => (!o.maps || o.maps.includes(id)) && this.supports(id, this.mode === 'dm' ? 'team' : this.mode)); this.map = pick(ok.concat(ok.filter((id) => !MAPS[id].floors))); // 한 층 맵을 두 배 자주
    this.ms = Math.random() < 0.7 ? 1100 : Math.round(400 * Math.exp(Math.random() * 2.2));
    this.set(this.mode, this.map, this.ms); this.team = this.mode !== 'ffa';
    const list = []; for (let k = 0; k < this.L; k++) list.push(null);
    const min = this.team ? Math.max(0, 4 - this.L) : this.L === 1 ? 1 : 0, n = this.S ? min + Math.floor(Math.random() * (this.S - min + 1)) : 0, lv = LV[o.lv || 'mix']; for (let k = 0; k < n; k++) list.push(pick(lv));
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    this.a = []; this.bots = [];
    if (this.team && list.length % 2) { if (list.length < 6) list.push(pick(lv)); }
    list.forEach((l, i) => { const p = this.addAiBot(this.team && i % 2 ? 'red' : 'blue', l || 'ai2'); if (l) this.bots.push({ p, l, d: 0 }); else this.a.push({ p, k: 0, d: 0, sh: 0, yaw: 0, still: 0, act: [0, 0, 0], shots: 0, dead: true, hx: 0, hz: 0, sx: 0 }); });
    this.startGame();
    for (const q of this.a) { q.p.sk = Brain.persona(o.skill === undefined ? Math.random() : o.skill, o.aggr === undefined ? Math.random() : o.aggr); q.yaw = q.p.yaw; this.snipe.think(q.p, clock.now, 0.033, null); }
    this.left = (first ? Math.random() : 1) * (o.secs || 150) * 1000 / DT / EVERY;
  }
}
const MODES = ['ffa', 'team', 'dm', 'ctf'], STAT = ['steps', 'alive', 'kills', 'deaths', 'shots', 'hits', 'calm', 'flip', 'spin', 'stuck', 'idle', 'speed', 'scope', 'blind', 'early', 'selfk'];
class Fleet {
  constructor(layout, seed, o = {}) {
    this.o = o; this.w = layout.map(([l, s]) => new World(l, s, o)); this.N = layout.reduce((s, q) => s + q[0], 0); this.clear();
    for (const w of this.w) w.reset(true);
  }
  clear() { this.stat = {}; for (const k of STAT) this.stat[k] = 0; this.vs = {}; }
  observe(obs) { let i = 0; for (const w of this.w) for (const q of w.a) { this.see(q, w, obs, i * NOBS); i++; } }
  see(q, w, obs, at) { if (q.p.hp > 0 && q.p.b.sn && q.p.b.sn.life === q.p.life) w.snipe.observe(q.p, clock.now, obs, at); else obs.fill(0, at, at + NOBS); }
  // flag: 0 보통, 1 이 걸음에 쓰러짐(끝), 2 쉬는 중(배우지 않음) · 판이 바뀜
  step(act, obs, rew, flag) {
    let i = 0; const S = this.stat;
    for (const w of this.w) for (const q of w.a) {
      const p = q.p; q.was = p.hp > 0 && !!p.b.sn && p.b.sn.life === p.life; q.k = p.kills; q.sc = p.score; q.d = p.deaths; q.sh = p.shield || 0; q.yaw = p.yaw; q.act0 = q.was ? p.b.sn.act : null; q.shots = q.was ? p.b.sn.shots : 0; q.early = q.was ? p.b.sn.early : 0; q.x = p.x; q.z = p.z;
      if (q.was) w.snipe.decide(p, act[i * 3], act[i * 3 + 1], act[i * 3 + 2]); i++;
    }
    const t0 = clock.now;
    for (let n = 0; n < EVERY; n++) { clock.now += DT; for (const w of this.w) w.tick(); }
    i = 0;
    for (const w of this.w) {
      w.left--; const over = w.left <= 0;
      for (const b of w.bots) if (b.p.deaths > b.d) { b.d = b.p.deaths; const by = b.p.b.hurtBy, q = w.a.find((c) => c.p.id === by); if (q) (this.vs[b.l] || (this.vs[b.l] = [0, 0]))[0]++; }
      for (const q of w.a) {
        const p = q.p; let r = 0; flag[i] = 2;
        if (q.was) {
          S.steps++; flag[i] = over ? 2 : 0; r = this.reward(w, q, t0);
          if (p.deaths > q.d) { flag[i] = 1; const bl = w.bots.find((b) => b.p.id === p.b.hurtBy); if (bl) (this.vs[bl.l] || (this.vs[bl.l] = [0, 0]))[1]++; }
        }
        rew[i] = r; i++;
      }
      if (over) w.reset(false);
    }
    this.observe(obs);
  }
  reward(w, q, t0) {
    const p = q.p, s = p.b.sn, W = w.W, K = p.sk, S = this.stat, now = clock.now; let r = 0;
    const k = p.kills - q.k; if (k > 0) { r += W.kill * k; S.kills += k; }
    if (p.deaths > q.d) { S.deaths++; return r - W.die - W.dieCamp * (1 - K.aggr); }
    for (const h of p.b.dealt.values()) if (h.t > t0 && h.sum > 0) r += h.sum < 100 ? W.dent : 0; // 보호막을 깬 것
    if ((p.shield || 0) < q.sh) r -= W.dented;
    if (w.team) r += W.goal * (p.score - q.sc - 100 * k) / 400; // 거점 · 깃발
    const e = s.slots[0], calm = !e, sp = Math.hypot(p.x - q.x, p.z - q.z) / 0.099, dyaw = Math.abs(Math.atan2(Math.sin(p.yaw - q.yaw), Math.cos(p.yaw - q.yaw))), a = s.act, b = q.act0 || a;
    S.alive++; S.speed += sp;
    // 길 따라가기 (상대를 모를 때), 상대 찾아가기 (알지만 안 보일 때, 쫓아다니는 성격일수록)
    const toward = (g) => { const x = g[0] - q.x, z = g[1] - q.z, l = Math.hypot(x, z) || 1; return ((p.x - q.x) * x + (p.z - q.z) * z) / l; };
    if ((calm || w.team) && s.way && s.way[s.wi]) { if (!s.hold) r += (calm ? 1 : 0.5) * W.way * (0.35 + 0.65 * K.aggr) * Math.max(-0.7, Math.min(0.7, toward(s.way[s.wi]))); }
    else if (e && !e.on && s.foePath) r += W.hunt * (K.aggr * 1.3 - 0.3) * Math.max(-0.7, Math.min(0.7, toward(s.foePath[0])));
    // 사람다운 몸가짐
    if (a[0] !== b[0]) { r -= W.move; if (a[0] && b[0]) { const d = Math.abs(a[0] - b[0]), g = Math.min(d, 8 - d); if (g >= 3) { r -= calm ? W.flip : W.flipF; S.flip++; } } }
    if (a[1] !== b[1]) r -= W.lookc;
    r -= dyaw * (calm ? W.spin : W.spinF); S.spin += dyaw;
    if (s.stuck > 0.2) { r -= W.stuck; S.stuck++; }
    if (calm) {
      S.calm++;
      if (sp > 3) { const c = ((p.x - q.x) * -Math.sin(p.yaw) + (p.z - q.z) * -Math.cos(p.yaw)) / (sp * 0.099); if (c < 0.5) r -= W.face * (0.5 - c); }
      if (s.pressed) { r -= W.scope; S.scope++; }
    }
    if (sp < 0.5 && !s.hold) { q.still++; if (q.still > 15 && calm) { r -= W.idle * (0.25 + K.aggr); S.idle++; } else if (q.still > 22 && !e.on) r -= W.sit * (0.25 + K.aggr); } else q.still = 0;
    if (!(e && e.on)) { // 벽에 코를 박고 보기 · 조준경을 켜고 하염없이 기다리기 · 코앞 덤불이나 벽을 조준경으로 보기
      const f = w.ev0 || (w.ev0 = w.ev('rayWorld')), g = w.ev1 || (w.ev1 = w.ev('bushBetween')), o = [p.x, 1.5 + (p.y || 0), p.z], dx = -Math.sin(p.yaw), dz = -Math.cos(p.yaw), l = f(o, [dx, 0, dz], 6, true);
      if (l < 1.4) r -= W.wall;
      if (s.pressed) { if (now - s.scopeAt > 2000) r -= W.peer * (0.4 + K.aggr); if (l < 4 || g(o, p.x + dx * 5, o[1], p.z + dz * 5)) r -= 0.01; }
    }
    if (s.shots > q.shots) { S.shots++; if (k > 0) S.hits++; else { r -= W.miss; if (!(e && now - e.at < 1500)) { r -= W.blind; S.blind++; } } }
    if (s.early > q.early) { r -= W.early; S.early++; }
    return r;
  }
}
module.exports = { Fleet, World, boot, clock, Brain, MAPS, NOBS, HEADS };
if (require.main === module) { // 빠르기 재기: node tools/ai/env.js
  const F = new Fleet(JSON.parse(process.argv[2] || '[[1,3],[2,3],[3,2],[5,0],[4,1],[2,2]]'), 1, {}), n = F.N, obs = new Float32Array(n * NOBS), rew = new Float32Array(n), flag = new Uint8Array(n), act = new Uint8Array(n * 3); F.observe(obs);
  const t = process.hrtime.bigint(); let bad = 0, T = Number(process.argv[3] || 1500);
  for (let k = 0; k < T; k++) { for (let i = 0; i < n; i++) { if (Math.random() < 0.3) act[i * 3] = Math.random() * 9; if (Math.random() < 0.3) act[i * 3 + 1] = Math.random() * 11; if (Math.random() < 0.1) act[i * 3 + 2] ^= 1; } F.step(act, obs, rew, flag); for (let i = 0; i < obs.length; i++) if (!(Math.abs(obs[i]) < 50)) { bad++; if (bad < 5) console.log('이상한 값', i % NOBS, obs[i]); } }
  const s = Number(process.hrtime.bigint() - t) / 1e9; console.log(`배우는 봇 ${n}, ${Math.round(T * n / s)}걸음/초, 이상한 값 ${bad}`); console.log(F.stat, F.vs);
}
