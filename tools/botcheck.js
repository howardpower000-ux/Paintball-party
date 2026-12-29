// 봇 행동 재기 (페인트볼): 봇끼리 경기를 "빨리 감기"로 돌려서, 봇이 어떻게 움직이는지 숫자로 봄
//  server.js를 그대로 읽어 와서 가짜 시계로 돌림 → 3분짜리 한 판이 몇 초면 끝나고, 씨앗(SEED)이 같으면 결과도 같음
//
//  node tools/botcheck.js                     기본 묶음 (개인전 · 팀전 · 거점 없는 팀전 · 깃발 뺏기)
//  node tools/botcheck.js ffa:blossom team    고른 것만 (모드 또는 모드:맵. 모드 = ffa team dm ctf br, dm은 거점 끈 팀전)
//  LVL=normal|hard|hell|inferno|abyss|god|beyond|doom|impossible  BOTS=6  WEAPON=normal|sniper|mg|rpg  SECS=180(한 판 길이)  GAMES=6(조합마다 판 수)  SNIPE_SEC=3(저격전 쿨타임, 초)
//  CAMP=1        한구석에 가만히 서 있는 사람을 봇이 몇 초 만에 찾아내는지도 잼
//  LVLS=hard,hell 앞쪽 팀(블루) · 뒤쪽 팀(레드) 난이도를 다르게 (개인전은 번갈아)
//  SERVER=예전/server.js   다른 판의 봇을 잼 (앞뒤 비교)
//  JOBS=4        동시에 돌리는 일꾼 수
//
//  표 읽는 법 (싸우는 중 = 상대가 보이는 동안)
//   kill/m   : 1분에 나온 탈락 수                hit%   : 쏜 탄환 중 맞은 비율
//   멍%      : 싸우지도 숨지도 않으면서 1초 넘게 제자리에 서 있던 시간
//   얼음%    : 그중 고개도 안 돌린 시간 (사람이 보기에 멈춘 것처럼 보임)
//   겹침%    : 다른 봇과 몸이 겹쳐 있던 시간 (0.7m 안)
//   떨림     : 1초에 걷는 방향이 확 뒤집힌 횟수 (100도 넘게)
//   넓이%    : 걸어갈 수 있는 곳(4m 칸) 중 한 판 동안 봇이 한 번이라도 간 비율
//   길%      : 가장 많이 지나간 칸 10%에 머문 시간 비율 (높을수록 같은 길만 다님)
//   첫만남   : 판이 시작되고 처음 서로를 볼 때까지 (초)
//   깃발     : 깃발 뺏기 한 판에 깃발을 집은 횟수 / 득점 (두 팀 합)
//   부시%    : 부시에 들어가 숨어 있던 시간, 기습 = 한 판에 부시에서 쏴서 탈락시킨 수
//   블루     : 블루 팀이 이긴 비율 (팀이 있는 모드. 반반이어야 공평)
//   찾음     : CAMP=1일 때, 가만히 숨은 사람을 처음 볼 때까지 걸린 시간의 가운뎃값과 90%값 (자리를 잡자마자 보인 것은 뺌)
'use strict';
const fs = require('fs');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

const ROOT = path.join(__dirname, '..');
const TICK = 33;

const SnipeBrain = (dir) => { try { return require(path.resolve(dir, 'public', 'snipebrain.js')); } catch { return undefined; } }; // 저격전 AI 봇 (예전 server.js에는 없음)
const SnipeNet = (dir) => { try { return require(process.env.NET ? path.resolve(process.env.NET) : path.resolve(dir, 'public', 'snipenet.js')); } catch { return undefined; } }; // NET=다른신경망.js 로 바꿔 끼워 볼 수 있음
const RifleNet = (dir) => { try { return require(process.env.RIFLE ? path.resolve(process.env.RIFLE) : path.resolve(dir, 'public', 'riflenet.js')); } catch { return undefined; } }; // 일반 총 (RIFLE=다른신경망.js)
const Flag = (dir, f) => { try { return require(path.resolve(dir, 'public', f + '.js')); } catch { return undefined; } }; // 깃발 뺏기 · 거점 팀전 머리와 그 신경망 (없을 수 있음)
const SnipeMap = (dir) => { try { return require(path.resolve(dir, 'public', 'snipemap.js')); } catch { return undefined; } }; // 맵 경험
// ---------- 가짜 시계 위에서 server.js 돌리기 ----------
function boot(file, { seed = 1, env = {} } = {}) {
  let now = 1e12, seq = 0;
  const timers = []; // { at, seq, fn, every }
  const add = (fn, ms, every, args) => { const t = { at: now + Math.max(0, ms || 0), seq: ++seq, fn: () => fn(...args), every, dead: false, unref() { return t; }, ref() { return t; } }; timers.push(t); return t; };
  const T = {
    setTimeout: (fn, ms, ...a) => add(fn, ms, 0, a), setInterval: (fn, ms, ...a) => add(fn, ms, Math.max(1, ms), a),
    setImmediate: (fn, ...a) => add(fn, 0, 0, a), clear: (t) => { if (t) t.dead = true; },
  };
  let s = seed >>> 0 || 1;
  Math.random = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  Date.now = () => now;
  const emitter = (o) => { const h = {}; o.on = (e, f) => { (h[e] || (h[e] = [])).push(f); return o; }; o.emit = (e, ...a) => { for (const f of h[e] || []) f(...a); }; return o; };
  let wss = null;
  const noFile = () => { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; };
  const mods = {
    http: { createServer: () => emitter({ listen() {} }), get: () => emitter({ setTimeout() {}, destroy() {} }) },
    fs: { readFileSync: noFile, readFile() {}, writeFileSync() {}, mkdirSync() {}, renameSync() {} },
    path, os: { networkInterfaces: () => ({}) }, child_process: { exec() {} },
    perf_hooks: { performance: { now: () => now - 1e12 } },
    ws: { WebSocketServer: class { constructor() { emitter(this); this.clients = new Set(); wss = this; } } },
    'qrcode-generator': () => ({}),
    './public/snipebrain.js': SnipeBrain(path.dirname(file)), './public/snipenet.js': SnipeNet(path.dirname(file)), './public/riflenet.js': RifleNet(path.dirname(file)), './public/flagbrain.js': Flag(path.dirname(file), 'flagbrain'), './public/flagnet.js': Flag(path.dirname(file), 'flagnet'), './public/flagfight.js': Flag(path.dirname(file), 'flagfight'), './public/sitebrain.js': Flag(path.dirname(file), 'sitebrain'), './public/sitenet.js': Flag(path.dirname(file), 'sitenet'), './public/snipemap.js': SnipeMap(path.dirname(file)),
    './public/maps.json': JSON.parse(fs.readFileSync(path.join(path.dirname(file), 'public', 'maps.json'), 'utf8')),
  };
  const names = ['require', '__dirname', 'process', 'console', 'setTimeout', 'setInterval', 'setImmediate', 'clearTimeout', 'clearInterval', '__hook'];
  let ev = null;
  new Function(...names, fs.readFileSync(file, 'utf8') + '\n;__hook((c) => eval(c));\n//# sourceURL=server.js')(
    (n) => mods[n], path.dirname(file), { env, platform: 'test', exit() {} }, { log() {}, error: console.error, warn() {} },
    T.setTimeout, T.setInterval, T.setImmediate, T.clear, T.clear, (f) => { ev = f; });
  const sock = () => { const w = emitter({ readyState: 1, bufferedAmount: 0, got: [], send(d) { w.got.push(d); if (w.got.length > 50) w.got.shift(); }, ping() {}, terminate() {}, close() {} }); wss.clients.add(w); wss.emit('connection', w, { socket: { remoteAddress: '127.0.0.1' } }); w.say = (m) => w.emit('message', JSON.stringify(m)); return w; };
  function run(ms, each) { // ms만큼 시간을 보냄. each: 서버 박자마다 부름
    const end = now + ms;
    for (;;) {
      let b = null;
      for (const t of timers) if (!t.dead && t.at <= end && (!b || t.at < b.at || (t.at === b.at && t.seq < b.seq))) b = t;
      for (let i = timers.length - 1; i >= 0; i--) if (timers[i].dead) timers.splice(i, 1);
      if (!b) break;
      now = Math.max(now, b.at);
      if (b.every) b.at += b.every; else b.dead = true;
      b.fn();
      if (each && b.every === TICK && each(now) === false) return;
    }
    now = end;
  }
  return { ev, sock, run, now: () => now };
}

// ---------- 한 판 돌리고 재기 ----------
function play(job) {
  const { file, mode, map, lvl, lvls, bots, weapon, secs, seed, camp } = job;
  const md = mode === 'dm' ? 'team' : mode;
  const S = boot(file, { seed, env: { ROUND_SEC: String(secs), CTF_SEC: String(secs), PP_BR_SPEED: '1', SNIPE_SEC: process.env.SNIPE_SEC } });
  const host = S.sock(); host.say({ t: 'host' });
  host.say({ t: 'mode', mode: md });
  if (map) host.say({ t: 'map', map });
  host.say({ t: 'weapon', w: weapon });
  if (mode === 'dm') host.say({ t: 'set', k: 'site', v: false });
  for (const k of ['target', 'killTarget']) host.say({ t: 'set', k, v: 20000 });
  host.say({ t: 'set', k: 'ctfTarget', v: 20 });
  let hum = null;
  if (camp) { hum = S.sock(); hum.say({ t: 'join', key: 'botcheck-human', name: '사람' }); }
  host.say({ t: 'bot', op: 'level', level: lvl });
  for (let i = 0; i < bots; i++) host.say({ t: 'bot', op: 'add', team: teamish(md) ? (i % 2 ? 'red' : 'blue') : 'blue', lvl: lvls ? lvls[i % 2] : undefined });
  const R = { mode, map: null, ticks: 0, alive: 0, idle: 0, frozen: 0, over: 0, flips: 0, walkT: 0, shots: 0, hits: 0, kills: 0, first: null, blue: null, take: 0, cap: 0, bush: 0, amb: 0, camp: null, byLvl: {}, falls: 0, ms: 0 };
  host.got.push = (d) => { if (d.startsWith('{"t":"flag"')) { const m = JSON.parse(d); if (m.ev === 'take') R.take++; if (m.ev === 'cap') R.cap++; } return 0; };
  host.say({ t: 'start' });
  const players = S.ev('players'), MAP = S.ev('MAP'), t0 = S.now();
  R.map = S.ev('mapKey()');
  // 걸어갈 수 있는 4m 칸
  const C = 4, W = Math.ceil(MAP.w / C), nav = S.ev('nav'), cells = new Map(), visits = new Map();
  for (let j = 0; j < nav.D; j++) for (let i = 0; i < nav.W; i++) if (nav.ok[j * nav.W + i]) { const k = Math.floor((j + 0.5) * nav.CELL / C) * W + Math.floor((i + 0.5) * nav.CELL / C); cells.set(k, (cells.get(k) || 0) + 1); }
  const mem = new Map(); // 봇마다 지난 위치들
  // 숨은 사람: 걸어갈 수 있는 아무 데나 서 있고, 들키면 다른 곳으로
  let spot = null, spotAt = 0; const found = []; let lost = 0;
  const hp = camp ? [...players.values()].find((p) => !p.bot) : null;
  const newSpot = () => { spot = S.ev('randomWalkPoint(0, 0, 0)'); for (let k = 0; k < 400; k++) { const x = (Math.random() - 0.5) * MAP.w, z = (Math.random() - 0.5) * MAP.d; hp.__p = [x, z]; if (S.ev(`walkableAt(${x}, ${z})`)) { spot = [x, z]; break; } } spotAt = S.now(); };
  const wall0 = process.hrtime.bigint();
  S.run(secs * 1000 + 500, (now) => {
    if (S.ev('phase') !== 'game') return false;
    R.ticks++;
    const list = [...players.values()].filter((p) => p.ai);
    if (hp) { // 숨은 사람은 죽지 않고, 쏘지도 않음
      if (!spot) newSpot();
      hp.x = spot[0]; hp.z = spot[1]; hp.hp = 100; hp.shield = 0; hp.safeUntil = now + 1000; hp.respawnAt = 0; hp.b = null;
      const seen = list.some((p) => p.hp > 0 && p.b && p.b.target === hp.id);
      if (seen) { if (now - spotAt > 400) found.push((now - spotAt) / 1000); newSpot(); for (const p of list) if (p.b) { p.b.target = null; p.b.foeId = null; p.b.mem = null; p.b.heard = null; } }
    }
    for (const p of list) {
      const m = mem.get(p) || mem.set(p, { tr: [], dir: null, shot: 0, hpv: 100 }).get(p);
      if (p.lastShot && p.lastShot !== m.shot) { m.shot = p.lastShot; R.shots++; }
      if (p.hp <= 0 || p.out) { m.tr.length = 0; m.dir = null; continue; }
      R.alive++;
      const b = p.b || {};
      if (b.target && R.first === null) R.first = (now - t0) / 1000;
      m.tr.push([p.x, p.z, p.yaw]); if (m.tr.length > 31) m.tr.shift();
      if (b.amb && b.amb.at) R.bush++;
      if (p.kills > (m.k || 0) && b.amb && b.amb.shot) R.amb++;
      m.k = p.kills;
      if (m.tr.length > 30 && !b.target && !b.cover && !b.amb) {
        const a = m.tr[0]; let far = 0, turn = 0;
        for (const q of m.tr) { far = Math.max(far, Math.hypot(q[0] - a[0], q[1] - a[1])); turn = Math.max(turn, Math.abs(Math.atan2(Math.sin(q[2] - a[2]), Math.cos(q[2] - a[2])))); }
        if (far < 0.25) { R.idle++; if (turn < 0.1) R.frozen++; }
      }
      const pr = m.tr[m.tr.length - 2];
      if (pr) {
        const dx = p.x - pr[0], dz = p.z - pr[1], l = Math.hypot(dx, dz);
        if (l > 0.08 && l < 1) { R.walkT++; if (m.dir && (dx * m.dir[0] + dz * m.dir[1]) / l < -0.17) R.flips++; m.dir = [dx / l, dz / l]; }
      }
      for (const q of list) if (q !== p && q.hp > 0 && !q.out && Math.hypot(q.x - p.x, q.z - p.z) < 0.7) { R.over++; break; }
      const k = Math.floor((p.z + MAP.d / 2) / C) * W + Math.floor((p.x + MAP.w / 2) / C);
      visits.set(k, (visits.get(k) || 0) + 1);
    }
  });
  R.ms = Number(process.hrtime.bigint() - wall0) / 1e6;
  const all = [...players.values()].filter((p) => p.ai);
  R.kills = all.reduce((a, p) => a + p.kills, 0);
  R.secs = R.ticks * TICK / 1000;
  for (const p of all) { const k = p.lvl || lvl, o = R.byLvl[k] || (R.byLvl[k] = [0, 0, 0]); o[0] += p.kills; o[1] += p.deaths; o[2]++; }
  R.cells = cells.size; R.seen = [...visits.keys()].filter((k) => cells.has(k)).length;
  const v = [...visits.values()].sort((a, b) => b - a), top = Math.max(1, Math.round(cells.size * 0.1));
  R.top = v.slice(0, top).reduce((a, x) => a + x, 0) / Math.max(1, v.reduce((a, x) => a + x, 0));
  if (teamish(md)) {
    const ts = md === 'ctf' ? S.ev('ctf && ctf.score') : S.ev('teamScore'), k = { blue: 0, red: 0 };
    for (const p of all) k[p.team] += p.kills;
    R.score = [ts ? ts.blue : 0, ts ? ts.red : 0]; R.tk = [k.blue, k.red];
    const a = R.score[0] - R.score[1] || k.blue - k.red;
    R.blue = a > 0 ? 1 : a < 0 ? 0 : 0.5;
  }
  if (camp) { if (S.now() - spotAt > 20000) lost++; R.camp = { found, lost, left: (S.now() - spotAt) / 1000 }; }
  return R;
}
function teamish(m) { return m === 'team' || m === 'ctf'; }

// ---------- 묶어서 돌리고 표로 ----------
if (!isMainThread && !(workerData && workerData.humancheck)) { // (humancheck.js가 자기 일꾼 안에서 boot만 가져다 쓸 때는 아님)
  parentPort.on('message', (job) => { try { parentPort.postMessage({ id: job.id, r: play(job) }); } catch (e) { parentPort.postMessage({ id: job.id, err: e.stack }); } });
} else if (require.main === module) main();
else module.exports = { boot, play };

async function main() {
  const env = process.env, file = path.resolve(env.SERVER || path.join(ROOT, 'server.js'));
  const maps = JSON.parse(fs.readFileSync(path.join(path.dirname(file), 'public', 'maps.json'), 'utf8'));
  const want = process.argv.slice(2);
  const combos = [];
  for (const w of want.length ? want : ['ffa', 'team', 'dm', 'ctf']) {
    const [mode, id] = w.split(':');
    const ok = Object.keys(maps).filter((k) => (mode === 'br' ? maps[k].br : !maps[k].br && !maps[k].train && (mode === 'ffa' ? maps[k].spawns.all : mode === 'ctf' ? maps[k].spawns.blue : maps[k].site)));
    for (const k of id ? [id] : ok) combos.push({ mode, map: k });
  }
  const GAMES = Number(env.GAMES || 6), jobs = [];
  for (const c of combos) for (let g = 0; g < GAMES; g++) jobs.push({ id: jobs.length, ...c, file, lvl: env.LVL || 'hard', lvls: env.LVLS ? env.LVLS.split(',') : null, bots: Number(env.BOTS || (c.mode === 'br' ? 10 : env.CAMP ? 5 : 6)), weapon: env.WEAPON || 'normal', secs: Number(env.SECS || 180), seed: Number(env.SEED || 1) * 1000 + g + 1, camp: !!env.CAMP });
  const out = [];
  await new Promise((res) => {
    let next = 0, done = 0;
    for (let i = 0; i < Math.min(jobs.length, Number(env.JOBS || 4)); i++) {
      const w = new Worker(__filename);
      const give = () => { if (next < jobs.length) w.postMessage(jobs[next++]); else w.terminate(); };
      w.on('message', (m) => { if (m.err) console.error(m.err); else out[m.id] = m.r; if (++done === jobs.length) res(); give(); });
      give();
    }
  });
  const rows = combos.map((c, i) => sum(c.mode + ':' + c.map, out.slice(i * GAMES, (i + 1) * GAMES).filter(Boolean)));
  if (rows.length > 1) rows.push(sum('모두', out.filter(Boolean)));
  console.table(Object.fromEntries(rows));
  if (env.LVLS) {
    const by = {};
    for (const r of out) if (r) for (const [k, v] of Object.entries(r.byLvl)) { const o = by[k] || (by[k] = { 킬: 0, 데스: 0 }); o.킬 += v[0]; o.데스 += v[1]; }
    for (const o of Object.values(by)) o['킬/데스'] = +(o.킬 / Math.max(1, o.데스)).toFixed(2);
    console.table(by);
  }
}
function sum(name, rs) {
  const S = (f) => rs.reduce((a, r) => a + f(r), 0), pc = (a, b) => +(100 * a / Math.max(1, b)).toFixed(1), avg = (f) => S(f) / Math.max(1, rs.length);
  const o = {
    'kill/m': +(S((r) => r.kills) / (S((r) => r.secs) / 60)).toFixed(1),
    '멍%': pc(S((r) => r.idle), S((r) => r.alive)), '얼음%': pc(S((r) => r.frozen), S((r) => r.alive)),
    '겹침%': pc(S((r) => r.over), S((r) => r.alive)), '떨림': +(S((r) => r.flips) / (S((r) => r.walkT) * TICK / 1000)).toFixed(2),
    '넓이%': pc(S((r) => r.seen), S((r) => r.cells)), '길%': +(100 * avg((r) => r.top)).toFixed(1),
    '첫만남': +avg((r) => (r.first === null ? r.secs : r.first)).toFixed(1),
  };
  if (rs.some((r) => r.blue !== null)) { o['블루%'] = pc(S((r) => r.blue || 0), rs.filter((r) => r.blue !== null).length); o['킬 B:R'] = S((r) => (r.tk ? r.tk[0] : 0)) + ':' + S((r) => (r.tk ? r.tk[1] : 0)); o['점수 B:R'] = Math.round(avg((r) => (r.score ? r.score[0] : 0)) * 10) / 10 + ':' + Math.round(avg((r) => (r.score ? r.score[1] : 0)) * 10) / 10; }
  if (rs.some((r) => r.mode === 'ctf')) { const c = rs.filter((r) => r.mode === 'ctf'); o['깃발'] = (c.reduce((a, r) => a + r.take, 0) / c.length).toFixed(1) + ' / ' + (c.reduce((a, r) => a + r.cap, 0) / c.length).toFixed(1); }
  if (rs.some((r) => r.bush)) { o['부시%'] = pc(S((r) => r.bush), S((r) => r.alive)); o['기습'] = +avg((r) => r.amb).toFixed(1); }
  if (rs.some((r) => r.camp)) { const f = rs.flatMap((r) => r.camp.found).sort((a, b) => a - b), n = rs.filter((r) => r.camp).length; o['찾음(초)'] = f.length ? +f[f.length >> 1].toFixed(1) : '-'; o['90%(초)'] = f.length ? +f[Math.floor(f.length * 0.9)].toFixed(1) : '-'; o['찾은 수/판'] = +(f.length / n).toFixed(1); }
  o['ms/박자'] = +(S((r) => r.ms) / S((r) => r.ticks)).toFixed(3);
  return [name, o];
}
