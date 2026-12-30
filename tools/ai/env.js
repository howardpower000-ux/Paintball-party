// AI 봇 학습장: 진짜 server.js를 한 일꾼 안에서 여러 개 돌림. 배우는 봇은 0.1초마다 밖(train.py)에서 고른 행동을 받고, 상과 벌을 돌려줌
//   const F = new Fleet([[배우는 봇 수, 기존 봇 최대 수], …], 씨앗, 옵션);  F.observe(obs);  F.step(act, obs, rew, flag)
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'), Brain = require('../../public/snipebrain.js'), MAPS = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'maps.json'), 'utf8'));
const { NOBS, HEADS, EVERY } = Brain, DT = 33, fastNet = require('./fastnet.js').fast; // 상대가 쓰는 신경망은 C++로 (스무 배쯤 빠름)

// ---------- server.js를 여러 벌 (코드는 하나를 같이 써서 빠름, 시계도 하나) ----------
const clock = { now: 1e12 }, navs = new Map();
let make = null, made = 0;
function boot() {
  if (!make) {
    let src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
    const cut = (a, b) => { if (src.split(a).length !== 2) throw new Error('server.js가 바뀌었음: ' + a); src = src.replace(a, () => b); };
    cut('  const msg = worldMsg(now, itemsDue(itHost, 1, now));', '  if (aiExt) return;\n  const msg = worldMsg(now, itemsDue(itHost, 1, now));'); // 보낼 화면이 없음
    cut('    setTimeout(step, FLY_MS);\n    return true;', '    __fly(step, FLY_MS);\n    return true;'); cut('      gone = to; setTimeout(step, FLY_MS);', '      gone = to; __fly(step, FLY_MS);'); cut('  setTimeout(() => { // 탄환이', '  __fly(() => { // 탄환이'); // 날아가는 탄환 (학습장 시계로 날림)
    cut('  p.b.dealt.set(t.id, {', '  p.b.dmgSum = (p.b.dmgSum || 0) + amount; p.b.dealt.set(t.id, {'); // 지금까지 맞힌 데미지 (일반 총의 상)
    if (!/const navCache = new (Weak)?Map\(\)/.test(src)) throw new Error('navCache를 못 찾음'); src = src.replace(/const navCache = new (Weak)?Map\(\)/, 'const navCache = __navs'); // 길 찾기 표는 같이 씀
    cut('let wgrid = null, wstamp = 1;', 'let wgrid = null, wstamp = __id * 30000000 + 1;');
    make = new Function('require', '__dirname', 'process', 'console', 'setTimeout', 'setInterval', 'setImmediate', 'clearTimeout', 'clearInterval', '__navs', '__id', '__fly', '__hook', src + '\n;__hook((c) => eval(c));\n//# sourceURL=server.js');
    Date.now = () => clock.now;
  }
  const emitter = (o) => { o.on = () => o; o.emit = () => {}; return o; }, noFile = () => { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; }, none = () => ({ unref() {}, ref() {} });
  const mods = {
    http: { createServer: () => emitter({ listen() {} }), get: () => emitter({ setTimeout() {}, destroy() {} }) }, fs: { readFileSync: noFile, readFile() {}, writeFileSync() {}, mkdirSync() {}, renameSync() {} }, path, os: { networkInterfaces: () => ({}) }, child_process: { exec() {} },
    perf_hooks: { performance: { now: () => clock.now - 1e12 } }, ws: { WebSocketServer: class { constructor() { emitter(this); this.clients = new Set(); } } }, 'qrcode-generator': () => ({}), './public/maps.json': MAPS, './public/snipebrain.js': Brain, './public/flagbrain.js': require('../../public/flagbrain.js'), './public/sitebrain.js': require('../../public/sitebrain.js'), './public/snipemap.js': (() => { try { return require('../../public/snipemap.js'); } catch { return undefined; } })(),
  };
  const air = []; let ev = null; make((n) => mods[n], ROOT, { env: {}, platform: 'test', exit() {} }, { log() {}, error: console.error, warn() {} }, none, none, none, () => {}, () => {}, navs, made++, (fn, ms) => { air.push([clock.now + ms, fn]); }, (f) => { ev = f; });
  ev.air = air; return ev;
}
function flyAll(air) { // 날아가는 탄환을 지금 시계까지 나아가게 함 (먼저 닿을 것부터)
  const end = clock.now; for (;;) { let k = -1; for (let i = 0; i < air.length; i++) if (air[i][0] <= end && (k < 0 || air[i][0] < air[k][0])) k = i; if (k < 0) break; const [at, fn] = air[k]; air[k] = air[air.length - 1]; air.pop(); clock.now = Math.max(end - DT, at); fn(); } clock.now = end;
}

const LV = { duel: ['사람:달려들기', '사람:흔들기', '사람:치고빠지기', '사람:자리잡기'], easy: ['normal', 'hard', 'hell', 'inferno', 'abyss'], mix: ['normal', 'hard', 'hard', 'hell', 'hell', 'inferno', 'abyss', 'god', 'god', 'beyond', 'doom', '사람:달려들기', '사람:달려들기', '사람:흔들기', '사람:흔들기', '사람:치고빠지기', '사람:치고빠지기', '사람:자리잡기'],
  long: ['normal', 'hard', 'hell', 'hell', 'inferno', 'abyss', 'god', 'god', 'beyond', 'doom', '사람:달려들기', '사람:달려들기', '사람:흔들기', '사람:흔들기', '사람:흔들기', '사람:흔들기', '사람:잔흔들기', '사람:치고빠지기', '사람:치고빠지기', '사람:자리잡기', '사람:부시', '사람:부시', '예전', '예전', '예전', '예전', '예전'] }; // 사람:둥지 = 한 덤불에 계속 숨어 쏘고, 죽어도 그 덤불로 되돌아감 · '예전' = 전에 배운 신경망들 (옵션 past). 지금 자기 자신에게만 통하는 버릇이 안 생기게
// 사람 흉내 상대: 몸(눈 · 손)은 배우는 봇과 같고, 노는 방식만 정해져 있음. 기존 봇에게만 익숙해지지 않게 섞음 (사람은 봇보다 훨씬 많이 흔들고 달려듦)
LV.nest = LV.long.concat(Array(7).fill('사람:둥지'));
LV.league = LV.nest.concat(LV.duel, LV.duel, Array(5).fill('사람:둥지'), Array(8).fill('약점')); // '약점' = 지금 봇을 이기는 법만 배운 신경망들 (옵션 huntDir, league.sh가 만듦)
LV.focus = [...Array(4).fill(LV.duel).flat(), '사람:잔흔들기', '사람:잔흔들기', '사람:부시', '사람:부시', ...Array(4).fill('사람:둥지'), 'hell', 'inferno', 'abyss', 'god', 'beyond', 'doom', ...Array(3).fill('예전'), ...Array(5).fill('약점')]; // 사람 흉내를 셋에 둘쯤. league로 오래 배우면 자기들끼리 싸우는 판(제로섬)이 대부분이라 1:1 실력이 제자리에서 떠돎
LV.only = ['사람:둥지']; // 재기용
LV.hunt = ['예전'];                                  // 약점 찾는 봇을 키울 때: pastDir에 이길 봇 하나만 넣음
const { LOOK } = Brain, wrap = (d) => Math.atan2(Math.sin(d), Math.cos(d)), scrap = new Float32Array(NOBS);
const fast = () => ({ skill: 1, aggr: Math.random(), react: 0.45 + Math.random() * 0.35, theta: 0.03 + Math.random() * 0.03, jit: 0.0035, slow: 0.3 + Math.random() * 0.3, stick: 0.05 }); // 손이 아주 빠른 사람 (humancheck의 good쯤)
const NN = (l) => l === '예전' || l === '약점', AGGR = { camp: [0, 0.2], rush: [0.8, 1] }; // 약점 찾는 봇은 배울 때의 성격 그대로 (파일 이름 끝의 -camp · -rush)
const past = (o) => { // 전에 배운 신경망 목록: 옵션 past = [파일, …] 또는 pastDir = 폴더 (밤새 새 저장본이 들어오면 저절로 섞임)
  if (o.pastDir && (o.pastN = (o.pastN || 0) + 1) % 50 === 1) o.past = fs.readdirSync(o.pastDir).filter((f) => f.endsWith('.js')).map((f) => path.join(o.pastDir, f)).filter((f) => pastNet(f) || console.error('못 쓰는 예전 신경망(크기가 다름)', f));
  return o.past || [];
};
const hunters = (o) => { // 약점 찾은 봇들. 우리를 잘 이기는 것일수록 자주 만남
  if (o.huntDir && (o.huntN = (o.huntN || 0) + 1) % 50 === 1) o.hunt = fs.readdirSync(o.huntDir).filter((f) => f.endsWith('.js')).map((f) => path.join(o.huntDir, f)).filter(pastNet);
  return o.hunt || [];
}, hunter = (o) => { const L = hunters(o); for (;;) { const f = L[Math.floor(Math.random() * L.length)], [a, b] = LOSS[f] || [0, 0]; if (Math.random() < Math.max(0.15, 1.3 * (b + 4) / (a + b + 8))) return f; } };
const nets = new Map(), pastNet = (f) => { if (!nets.has(f)) nets.set(f, fastNet(require(path.resolve(f)))); return nets.get(f); }, out3 = [0, 0, 0];
// 눈으로 바로 따라가 겨누는 손 (humancheck의 good과 같은 숫자: 보고 0.26초 뒤부터, 0.15초 늦게 보며, 빗나감이 0.45m 안이면 쏨). 학습장에만 있음
function direct(b, w) {
  const p = b.p, s = p.b && p.b.sn, now = clock.now, dt = DT / 1000; if (!(p.hp > 0) || !s || s.life !== p.life) return;
  let e = null; for (const q of s.en.values()) if (q.on && (!e || Math.hypot(q.p.x - p.x, q.p.z - p.z) < Math.hypot(e.p.x - p.x, e.p.z - p.z))) e = q;
  const k = Math.exp(-dt / 0.13), g = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(6.283 * Math.random()), nz = 0.01 * Math.sqrt(1 - k * k), ox = b.nx || 0, oy = b.ny || 0; b.nx = ox * k + g() * nz; b.ny = oy * k + g() * nz * 0.7;
  if (e) {
    s.cmd = LOOK.hold;
    const t = e.p, tr = t.trail || [], n = tr.length; if (n < 8) return; const ago = (ms) => { const q = ms / DT, i = Math.floor(q), f = q - i, a = tr[n - i], b = tr[n - i - 1]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; }, A = ago(150), C = ago(220), T = (0.15 * 0.75 + (w.gun ? Math.hypot(t.x - p.x, t.z - p.z) / 165 * 0.75 : 0)) / 0.07, // (tr의 마지막은 한 박자 전의 자리)
      x = A[0] + (A[0] - C[0]) * T + e.sx - p.x, z = A[1] + (A[1] - C[1]) * T + e.sz - p.z, d = Math.hypot(x, z) || 1;
    const wy = Math.atan2(-x, -z), wp = Math.atan2((t.y || 0) + Math.min(1.42, e.h + 0.2) - 1.6 - (p.y || 0), d), f = 1 - Math.exp(-10 * dt), lim = 9 * dt, ey = wrap(wy - (p.yaw - ox)), ep = wp - (p.pitch - oy);
    p.yaw = wrap(p.yaw + Math.max(-lim, Math.min(lim, ey * f))); p.pitch += Math.max(-lim, Math.min(lim, ep * f));
    if (now - e.onAt >= 190 && (w.gun ? now >= (b.fireAt || 0) : now - (p.snipeAt || 0) >= w.ms) && now >= t.safeUntil && Math.tan(Math.min(1.4, Math.hypot(wrap(wy - p.yaw), wp - p.pitch))) * d < (w.gun ? 0.9 : 0.45)) { const cp = Math.cos(p.pitch); b.fireAt = now + 185; w.shoot(p, null, w.nlv, now, { o: [p.x, 1.6 + (p.y || 0), p.z], d: [-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp] }); }
  }
  p.yaw = wrap(p.yaw + b.nx - ox); p.pitch = Math.max(-1.25, Math.min(1.25, p.pitch + b.ny - oy));
}
// 폰을 든 사람 (옵션 real): humancheck의 가짜 폰을 그대로 앉힘. 화면이 늦고, 보고 나서야 쏘고, 손이 떨리고, 화면 밖은 못 봄. 위의 direct(봇의 눈 + 빠른 손)보다 진짜 사람에 가까움
// 재는 상대에게만 통하는 버릇이 안 생기게 솜씨와 늦는 정도를 판마다 다르게. (옵션 good = humancheck의 good 그대로, 재기용. humancheck의 kite · pro는 일부러 안 넣음 → 처음 보는 상대에게도 통하는지 재는 데 씀)
const HC = require('../humancheck.js'), WAY = { 달려들기: 'rush', 흔들기: 'strafe', 잔흔들기: 'jig', 치고빠지기: 'corner', 자리잡기: 'camp', 부시: 'camp', 둥지: 'nest' }, FIX = ['findPlayer', 'teamish', 'carrying', 'steepHit', 'settings', 'players'];
function sit(b, w) { // 봇 자리를 폰 든 사람으로 바꿈 (판을 시작하기 전에)
  const p = b.p, S = { t: clock.now, now: () => S.t, ev: (c) => (S[c] || (FIX.includes(c) ? (S[c] = w.ev(c)) : w.ev(c))) }, u = (lo, hi) => lo + (hi - lo) * Math.random();
  p.ai = false; p.bot = false; p.b = null; p.connected = true; p.ws = b.ws = { readyState: 1, bufferedAmount: 0, player: p, send() {}, close() {} };
  const h = b.h = new HC.Human(S, p.ws, w.o.good ? { skill: 'good', weapon: w.o.gun || 'sniper', up: 6, down: 6, interp: 40 } : Math.random() < 0.6 ? { skill: 'good', weapon: w.o.gun || 'sniper', up: u(4, 12), down: u(4, 12), interp: u(35, 50), K: { react: u(230, 290), lag: u(135, 165), lead: u(0.7, 0.8), noise: u(0.016, 0.024), turn: u(8, 10), gain: u(9, 11) } } // 잘하는 사람
    : { skill: 'good', weapon: w.o.gun || 'sniper', up: u(5, 30), down: u(5, 30), interp: u(35, 90), K: { react: u(210, 400), lag: u(110, 200), lead: u(0.55, 0.9), noise: u(0.012, 0.03), turn: u(7, 13), gain: u(8, 14) } });
  h.policy = HC.STYLES[WAY[b.l.slice(3)] || 'rush']; b.S = S; b.msg = w.ev('onPlayerMessage'); b.flush = w.ev('flushQ'); b.v = '손:' + (WAY[b.l.slice(3)] || 'rush') + (b.den ? '안' : ''); b.den = b.den && h.policy === HC.STYLES.nest;
}
function phone(b) { // 서버 한 박자(0.033초) 동안의 화면 두 장. 시계는 박자가 끝난 때로 와 있음
  const h = b.h, end = clock.now;
  for (const t of [end - DT / 2, end]) { while (h.out.length && h.out[0][0] <= t) { const [at, m] = h.out.shift(); clock.now = Math.max(end - DT, at); b.msg(b.ws, m); } clock.now = end; b.S.t = t; h.step(DT / 2000); if (b.den && h.alive && h.nest && h.bornAt !== b.born) settle(b); }
}
function settle(b) { // 옵션 den: 부활하면 이미 덤불 안. 봇의 짐작(점 24개)이 속지 않게, 처음 2.5초는 쏘지 않음
  const h = b.h, p = b.p, [x, z] = h.nest; b.born = h.bornAt; h.cd = Math.max(h.cd, Math.min(2.5, Math.hypot(x - h.x, z - h.z) / 5)); h.x = p.x = x; h.z = p.z = z; h.y = p.y = 0; h.vy = 0; h.out = h.out.filter((m) => m[1].t !== 'pos');
}
function nestGo(b, w) { // 둥지로 가는 다음 걸음 [x, z], 이미 그 안이면 null
  const p = b.p, now = clock.now, B = w.ev('MAP').bushes, find = w.path || (w.path = w.ev('findPath'));
  if (!b.nb || (b.nd !== p.deaths && Math.random() < 0.15)) for (let k = 0; k < 8; k++) { b.nb = B[Math.floor(Math.random() * B.length)]; if (find(p.x, p.z, b.nb.x, b.nb.z, null, 0, p.y || 0, 0)) break; }
  b.nd = p.deaths; if (Math.hypot(b.nb.x - p.x, b.nb.z - p.z) < b.nb.r * 0.55) return null;
  if (!b.np || now > b.npT) { b.np = find(p.x, p.z, b.nb.x, b.nb.z, null, 0, p.y || 0, 0) || []; b.npT = now + 1500; }
  while (b.np.length && Math.hypot(b.np[0][0] - p.x, b.np[0][1] - p.z) < 0.6) b.np.shift(); return b.np[0] || [b.nb.x, b.nb.z];
}
function script(b, w) {
  const p = b.p, s = p.b && p.b.sn, now = clock.now; if (!(p.hp > 0) || !s || s.life !== p.life) return;
  s.old = !!(b.net && b.net.old); s.lite = !!(b.net && b.net.lite); s.bare = !(b.net && !b.net.bare); w.snipe.observe(p, now, scrap, 0); if (b.net) { b.net(scrap, out3, w.snipe.unsure(s, now)); w.snipe.decide(p, out3[0], out3[1], out3[2]); return; }
  if (b.life !== p.life) { if (b.den && b.l === '사람:둥지') { nestGo(b, w); if (Math.random() < 0.8) { p.x = b.nb.x; p.z = b.nb.z; p.y = 0; b.np = null; } } b.life = p.life; b.swayT = 0; b.stay = now + 4000 + Math.random() * 6000; b.press = 0; }
  const e = s.slots[0], on = e && e.on, ms = w.gun ? 192 : w.ms, ready = now - (p.snipeAt || 0) >= ms - 120, style = b.l.slice(3), dir = (x, z) => 1 + ((Math.round(wrap(p.yaw - Math.atan2(-(x - p.x), -(z - p.z))) / (Math.PI / 4)) + 8) & 7);
  let mv = 0, look = on ? LOOK.foe : e ? LOOK.corner : s.snd && now - s.snd.t < 3000 ? LOOK.sound : LOOK.way, trig = 0;
  if (on) {
    const d = Math.hypot(e.x - p.x, e.z - p.z) || 1; if (now > b.swayT) { b.side = -(b.side || (Math.random() < 0.5 ? 1 : -1)); b.swayT = now + (style === '잔흔들기' ? 130 + Math.random() * 170 : style === '흔들기' ? 250 + Math.random() * 400 : 350 + Math.random() * 550); }
    if (style === '달려들기') mv = b.side > 0 ? (d > 6 ? 2 : 3) : d > 6 ? 8 : 7; else if (style === '흔들기' || style === '잔흔들기') mv = b.side > 0 ? (d < 8 ? 4 : 3) : d < 8 ? 6 : 7;
    else if (style === '치고빠지기') { if (ready) mv = b.side > 0 ? 3 : 7; else { let k0 = 0; for (let k = 0; k < 8; k++) if (scrap[Brain.HIDE_AT + Brain.HIDE + k] < 0) { k0 = k + 1; break; } mv = k0 || (b.side > 0 ? 4 : 6); } } else mv = p.hp < 60 || !ready ? (b.side > 0 ? 3 : 7) : 0;
    const l = 0.1, er = wrap(Math.atan2(-(e.x + e.vx * l - p.x), -(e.z + e.vz * l - p.z)) - p.yaw) / Math.atan2(0.56, d), held = b.press ? now - b.press : 0;
    trig = ready ? 1 : 0; if (w.gun) trig = Math.abs(er) < 2 ? 1 : 0; else if (b.press && held > (b.fast ? 60 : 150) && Math.abs(er) < (held > 900 ? 1 : 0.55)) trig = 0;
  } else if (!w.gun && b.press && now - b.press < 900) trig = 1;
  if (!on) { const g = style === '달려들기' && e && s.foePath ? s.foePath[0] : s.way && s.way[s.wi]; if (style === '치고빠지기' && e && now - (p.snipeAt || 0) < ms - 300) mv = 0; else if (g && !(style === '자리잡기' && now > b.stay)) mv = dir(g[0], g[1]); }
  if (style === '부시' && s.hold) { mv = on && p.b.hurtAt > now - 1500 ? (b.side > 0 ? 3 : 7) : 0; if (!on) { if (now > (b.scan || 0)) { b.scan = now + 700 + Math.random() * 1500; b.turn = Math.random() < 0.5 ? LOOK.l1 : LOOK.r1; } else b.turn = LOOK.hold; if (!e && !s.snd) look = b.turn; } }
  if (style === '둥지') { s.duty = false; const g = nestGo(b, w); if (g) { if (!on) mv = dir(g[0], g[1]); } else { if (b.sw && now > (b.swT || 0)) { b.swT = now + 200 + Math.random() * 300; b.swS = b.swS === 3 ? 7 : 3; } mv = on && b.sw ? b.swS : on && p.b.hurtAt > now - 1500 ? (b.side > 0 ? 3 : 7) : 0; if (!on && !(s.snd && now - s.snd.t < 2500)) { if (now > (b.scan || 0)) { b.scan = now + 700 + Math.random() * 1500; b.turn = [LOOK.l1, LOOK.r1, LOOK.l2, LOOK.r2][Math.floor(Math.random() * 4)]; } else b.turn = LOOK.hold; if (!e) look = b.turn; } } }
  if (b.direct) { trig = 0; if (on) look = LOOK.hold; }
  if (trig && !b.press) b.press = now; else if (!trig) b.press = 0;
  w.snipe.decide(p, mv, look, trig);
}
const W0 = { kill: 1, die: 0.45, dieCamp: 0.4, dent: 0.35, dented: 0.3, goal: 1, way: 0.012, hunt: 0.012, face: 0.006, spin: 0.003, spinF: 0.0008, flip: 0.008, flipF: 0.003, halt: 0.015, move: 0.002, lookc: 0.0018, stuck: 0.012, idle: 0.008, sit: 0.012, peer: 0.006, blind: 0.04, miss: 0.02, early: 0.012, scope: 0.004, wall: 0.004, probe: 0.08, peek: 0.015, hurt: 0.4, hurtMe: 0.3, missG: 0.002, blindG: 0.01 }; // hurt~: 일반 총 (맞힌 데미지 · 맞은 데미지 100마다 · 한 발마다)
const BOT = (l) => !NN(l) && !l.startsWith('사람:'); // 게임에 있는 기존 봇인지
const band = (o) => { if (!o.bands) return Math.random(); const f = (a, b) => a + (b - a) * Math.random(), u = Math.random(); if (u < (o.top || 0.5)) return f(0.85, 1); const v = Math.random(); return v < 0.46 ? f(-0.84, -0.59) : v < 0.76 ? f(-2.5, -2.2) : f(0, 1); }; // 옵션 bands: 게임에서 쓰는 솜씨(server.js의 ai1~ai3)를 더 자주 · top: 그 가운데 고수의 몫
const hand = (l, o) => { const u = Math.random(); return l.startsWith('사람:') ? o.real && Math.random() < o.real ? { real: true, den: l === '사람:둥지' && Math.random() < (o.den || 0) } : { den: Math.random() < (o.den || 0), sw: Math.random() < 0.5, direct: u < (o.direct || 0), fast: u >= (o.direct || 0) && u < (o.direct || 0) + (o.fast || 0) } : {}; };
const among = ([a, b]) => a + (b - a) * Math.random();
const LOSS = {}, met = (l, k) => { const q = LOSS[l] || (LOSS[l] = [0, 0]); q[k]++; if (q[0] + q[1] > 200) { q[0] /= 2; q[1] /= 2; } }; // 상대마다 [이긴 수, 진 수] (옵션 adapt: 자주 지는 상대를 더 자주 만남)
class World {
  constructor(L, S, o) {
    Object.assign(this, { L, S, o, W: Object.assign({}, W0, o.W), ev: boot(), a: [], left: 0 });
    this.set = this.ev('((md, map, ms) => { mode = md === "dm" ? "team" : md; weapon = __GUN__; mapSel[mode] = map; settings.site = md !== "dm"; settings.target = settings.killTarget = 20000; settings.ctfTarget = 20; settings.ctfSec = 1800; settings.rpg = false; settings.snipeMs = ms; settings.ffaSec = 1800; botLevel = "normal"; aiExt = true; for (const k of [...players.keys()]) players.delete(k); })'.replace('__GUN__', JSON.stringify(o.gun || 'sniper'))); this.gun = o.gun === 'normal'; this.air = this.ev.air;
    for (const f of ['startGame', 'addAiBot', 'tick', 'players', 'snipe', 'supports']) this[f] = this.ev(f);
    this.find = this.ev('findPlayer'); this.canSee = this.ev('canSee'); this.inBush = this.ev('inBushS'); this.foe = this.ev('isEnemy'); this.shoot = this.ev('botShoot'); this.nlv = this.ev('AI_SHOT');
  }
  reset(first) {
    const o = this.o, pick = (l) => l[Math.floor(Math.random() * l.length)], foe = (l) => { if (!o.adapt) return pick(l); for (;;) { const x = pick(l), [a, b] = LOSS[x] || [0, 0]; if (Math.random() < Math.max(0.3, Math.min(x === 'doom' || x === 'beyond' ? 0.5 : 1, 1.6 * (b + 3) / (a + b + 6)))) return x; } }, all = this.L + this.S >= 4;
    this.mode = all && Math.random() < (o.team === undefined ? 0.35 : o.team) ? pick(o.modes || ['team', 'dm', 'ctf']) : 'ffa'; // 옵션 modes: 여럿이 하는 판의 종류 (dm = 거점 없는 팀전)
    const can = () => Object.keys(MAPS).filter((id) => (!o.maps || o.maps.includes(id)) && this.supports(id, this.mode === 'dm' ? 'team' : this.mode)); let ok = can(); if (!ok.length) { this.mode = 'ffa'; ok = can(); }
    this.map = pick(ok.concat(ok.filter((id) => !MAPS[id].floors), ok.filter((id) => o.more && o.more.includes(id)))); // 한 층 맵을 두 배 자주 · 옵션 more = 더 연습할 맵
    this.ms = Math.random() < 0.7 ? 1100 : Math.round(400 * Math.exp(Math.random() * 2.2));
    this.air.length = 0; this.set(this.mode, this.map, this.ms); this.team = this.mode !== 'ffa';
    const list = []; for (let k = 0; k < this.L; k++) list.push(null);
    const min = this.team ? Math.max(0, 4 - this.L) : this.L === 1 ? 1 : 0, n = this.S ? min + Math.floor(Math.random() * (this.S - min + 1)) : 0, lv = LV[o.lv || 'mix'].filter((l) => (l !== '예전' || past(o).length) && (l !== '약점' || hunters(o).length)); for (let k = 0; k < n; k++) list.push(foe(lv));
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    this.a = []; this.bots = [];
    if (this.team && list.length % 2) { if (list.length < 6) list.push(foe(lv)); }
    if (!(MAPS[this.map].bushes || []).length) list.forEach((l, i) => { if (l === '사람:둥지') list[i] = '사람:자리잡기'; });
    list.forEach((l, i) => { const f = l === '예전' ? pick(o.past) : l === '약점' ? hunter(o) : null, p = this.addAiBot(this.team && i % 2 ? 'red' : 'blue', l && BOT(l) ? l : 'ai2'); if (l) this.bots.push({ p, l, d: 0, script: !BOT(l), ...hand(l, o), net: f && pastNet(f), f: l === '약점' ? f : null, v: l === '약점' ? '약점:' + path.basename(f, '.js') : l }); else this.a.push({ p, k: 0, d: 0, sh: 0, yaw: 0, still: 0, act: [0, 0, 0], shots: 0, dead: true, hx: 0, hz: 0, sx: 0 }); });
    for (const b of this.bots) if (b.real) sit(b, this);
    this.startGame(); for (const b of this.bots) if (b.real) { b.h.start(); b.h.self = b.p; }
    for (const q of this.a) { q.ex = Math.random() < (o.ex || 0) ? 1 + 3 * Math.random() : 1; q.p.sk = Brain.persona(o.skills ? among(o.skills) : o.skill === undefined ? band(o) : o.skill, o.aggrs ? among(o.aggrs) : o.aggr === undefined ? Math.random() : o.aggr); q.yaw = q.p.yaw; this.snipe.think(q.p, clock.now, 0.033, null); }
    for (const b of this.bots) if (b.script && !b.real) { b.p.sk = b.direct ? { ...fast(), react: 0.25 } : b.fast ? fast() : b.f ? Brain.persona(among([0.7, 1]), among(AGGR[b.f.replace(/.*-|\.js$/g, '')] || [0, 1])) : b.net && o.foeSkill ? Brain.persona(among(o.foeSkill), Math.random()) : Brain.persona((b.net ? 0.3 : 0.5) + (b.net ? 0.7 : 0.5) * Math.random(), Math.random()); if (b.l === '사람:부시') b.p.sk.hide = 0.9; else if (b.script && !b.net) b.p.sk.hide = 0.04; this.snipe.think(b.p, clock.now, 0.033, null); }
    this.left = (first ? Math.random() : 1) * (o.secs || 150) * 1000 / DT / EVERY;
  }
}
const MODES = ['ffa', 'team', 'dm', 'ctf'], STAT = ['steps', 'alive', 'kills', 'deaths', 'shots', 'hits', 'calm', 'flip', 'spin', 'stuck', 'idle', 'speed', 'scope', 'blind', 'early', 'halt', 'probe', 'probeHit', 'hide', 'sus', 'susHit', 'dmg'];
const FOES = 4, NPRIV = FOES * 14 + 2; // 채점하는 신경망만 보는 것 (상대의 진짜 자리 · 나를 봤는지). 판단하는 신경망은 못 봄 → 봇이 반칙을 배우지 않으면서 상과 벌이 덜 흔들려 빨리 배움
class Fleet {
  constructor(layout, seed, o = {}) {
    let sd = (Number(seed) || 1) >>> 0; Math.random = () => { sd = (sd + 0x6D2B79F5) | 0; let t = Math.imul(sd ^ (sd >>> 15), 1 | sd); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; // 같은 씨앗이면 같은 판
    this.o = o; this.X = NOBS + (o.priv ? NPRIV : 0); this.w = layout.map(([l, s]) => new World(l, s, o)); this.N = layout.reduce((s, q) => s + q[0], 0); this.own = new Float32Array(this.N).fill(1); this.clear();
    for (const w of this.w) w.reset(true);
  }
  clear() { this.stat = {}; for (const k of STAT) this.stat[k] = 0; this.vs = {}; }
  observe(obs) { let i = 0; for (const w of this.w) for (const q of w.a) { this.see(q, w, obs, i * this.X); if (this.o.own) { const s = q.p.b.sn; this.own[i] = q.p.hp > 0 && s && s.life === q.p.life ? this.o.own / Math.min(1, q.ex * w.snipe.unsure(s, clock.now)) : 1; } i++; } } // 옵션 own(보통 0.5): 배우는 동안에도 게임에서와 똑같은 망설임으로 고르게 함. 신경망의 답에 이 수를 곱해서 고르고, 내보낼 때는 답에 own을 곱함(export.py의 배수) · 옵션 ex = 판마다 이만큼의 봇은 망설임을 1~4배로 (게임에서처럼 뾰족하게만 고르면 싸울 때 새로운 것을 아예 안 해 봐서 실력이 제자리)
  see(q, w, obs, at) { if (q.p.hp > 0 && q.p.b.sn && q.p.b.sn.life === q.p.life) { w.snipe.observe(q.p, clock.now, obs, at); if (this.o.priv) this.priv(q.p, w, obs, at + NOBS); } else obs.fill(0, at, at + this.X); }
  priv(p, w, o, i) {
    const now = clock.now, sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), L = [], end = i + NPRIV; let n = 0;
    for (const t of w.players.values()) if (t !== p && t.hp > 0 && w.foe(p, t)) { n++; L.push([Math.hypot(t.x - p.x, t.z - p.z), t]); } L.sort((a, b) => a[0] - b[0]);
    for (let k = 0; k < FOES && k < L.length; k++) {
      const [d0, t] = L[k], d = d0 || 1, dx = t.x - p.x, dz = t.z - p.z, me = t.b && t.b.sn && t.b.sn.en.get(p.id), fx = -Math.sin(t.yaw), fz = -Math.cos(t.yaw), vx = t.vx || 0, vz = t.vz || 0;
      o[i++] = 1; o[i++] = (cy * dx - sy * dz) / d; o[i++] = (-sy * dx - cy * dz) / d; o[i++] = d / 30; o[i++] = Math.exp(-d / 7); o[i++] = (cy * vx - sy * vz) / 7; o[i++] = (-sy * vx - cy * vz) / 7;
      o[i++] = w.canSee(p.x, p.z, t.x, t.z, 1.2 + (t.y || 0), p.y || 0) ? 1 : 0; o[i++] = -(fx * dx + fz * dz) / d; o[i++] = Math.max(0, Math.min(3, ((t.snipeAt || 0) + w.ms - now) / 1000)); o[i++] = (t.hp + (t.shield || 0)) / 100; o[i++] = w.inBush(t.x, t.z, t.y) ? 1 : 0; o[i++] = me ? (me.on ? 1 : 0) : t.b && (t.b.foeId === p.id || t.b.target === p.id) ? 1 : 0; o[i++] = Math.max(-1.5, Math.min(1.5, ((t.y || 0) - (p.y || 0)) / 3));
    }
    while (i < end - 2) o[i++] = 0; o[i++] = n / 8; o[i++] = w.inBush(p.x, p.z, p.y) ? 1 : 0;
  }
  // 가끔 시켜 보기 (옵션 force = 0.1초마다의 확률): 한가할 때 안 살펴본 덤불을 겨눠 한 발. 저절로는 안 해 보는 일이라, 따라 해 보게 함(train.py가 이 걸음은 흉내 내기로 배움). 그다음 좋은지 나쁜지는 스스로 해 본 것으로 배움
  force(q, w, act, at) {
    const p = q.p, s = p.b.sn, now = clock.now, e = s.slots[0], u = s.bs[0], ready = (p.snipeAt || 0) + w.ms + 100 < now && p.safeUntil <= now;
    // 숨은 자리를 아는 상대: 보이지 않아도 그 자리를 겨눠 한 발 (안 해 보면 못 배우는 일이라 더 자주 시켜 봄)
    // (곧 보일 참이면 조준경부터 켜고 나감)
    if (!q.fo && ready && (w.snipe.lurkAim(s, e, now) || (s.open && e && Math.abs(wrap(Math.atan2(-(e.x - p.x), -(e.z - p.z)) - p.yaw)) < 0.6)) && Math.random() < this.o.force * 12) { q.fo = now; q.fs = s.shots; q.fk = -1; q.fe = e.id; }
    if (q.fo && q.fk === -1) {
      const t = now - q.fo; const lk = w.snipe.lurkAim(s, e, now); if (t > 2000 || !e || e.id !== q.fe || !(lk || s.open) || s.shots !== q.fs) { q.fo = 0; return; }
      const [ay, ap, d] = w.snipe.lurkYaw(p, e); q.fnow = 1; act[at + 1] = Brain.LOOK.foe; act[at + 2] = lk && t > 400 && s.pressed && Math.abs(wrap(ay - p.yaw)) < 0.8 * Math.atan2(0.56, d) && Math.abs(ap - p.pitch) < Math.atan2(0.5, d) ? 0 : t > 100 ? 1 : act[at + 2]; return;
    }
    if (!q.fo && ready && u && u.nest > 0.4 && !(e && e.on) && Math.abs(u.a) < 1.3 && now - (s.bc.get(u.k) || -1e9) > 5000 && Math.random() < this.o.force * 5) { q.fo = now; q.fs = s.shots; q.fk = u.k; } // 자꾸 당한 덤불도 가끔
    if (!q.fo) { if (e || !u || u.d > 35 || Math.abs(u.a) > 1.3 || now - (s.bc.get(u.k) || -1e9) < 20000 || now - (q.pr || 0) < 22000 || !ready || Math.random() > this.o.force) return; q.fo = now; q.fs = s.shots; q.fk = u.k; }
    const t = now - q.fo, v = s.bs.find((b) => b.k === q.fk); if (t > 1500 || !v || (e && e.on) || s.shots !== q.fs) { q.fo = 0; return; }
    q.fnow = 1; act[at + 1] = Brain.LOOK.bush; act[at + 2] = s.bk === q.fk && t > 300 && s.pressed && Math.abs(v.a) < 0.6 * Math.atan2(v.b.r * 0.7, v.d) ? 0 : t > 100 ? 1 : act[at + 2];
  }
  // 짐작한 쪽 보기도 저절로는 안 해 보는 일이라 가끔 시켜 봄 (옵션 guess = 0.1초마다의 확률): 아는 상대가 없고, 상대가 볼 만한 곳이 화면 밖에 있을 때 0.4~1초
  guess(q, w, act, at) {
    const p = q.p, s = p.b.sn, now = clock.now, e = s.slots[0], h = s.hz; if (e || !h || s.pressed) { q.gu = 0; return; }
    if (!(q.gu > now)) { if (q.gu && Math.random() < 0.8) { q.gu = 0; return; } q.gu = 0; if (Math.abs(wrap(Math.atan2(-(h[0] - p.x), -(h[1] - p.z)) - p.yaw)) < 0.7 || Math.random() > this.o.guess) return; q.gu = now + 400 + Math.random() * 600; }
    q.fnow = 1; act[at + 1] = Brain.LOOK.sound; act[at + 2] = 0;
  }
  // flag: 0 보통, 1 이 걸음에 쓰러짐(끝), 2 쉬는 중(배우지 않음) · 판이 바뀜
  step(act, obs, rew, flag) {
    let i = 0; const S = this.stat;
    for (const w of this.w) for (const q of w.a) {
      const p = q.p; q.was = p.hp > 0 && !!p.b.sn && p.b.sn.life === p.life; q.k = p.kills; q.sc = p.score; q.d = p.deaths; q.sh = p.shield || 0; q.hp = p.hp; q.dm = p.b && p.b.dmgSum || 0; q.yaw = p.yaw; q.act0 = q.was ? p.b.sn.act : null; q.shots = q.was ? p.b.sn.shots : 0; q.early = q.was ? p.b.sn.early : 0; q.x = p.x; q.z = p.z;
      q.on0 = q.was && !!(p.b.sn.slots[0] && p.b.sn.slots[0].on); q.fnow = 0; if (q.was && this.o.force) this.force(q, w, act, i * 3); else q.fo = 0;
      if (q.was && this.o.guess && !q.fnow) this.guess(q, w, act, i * 3);
      if (q.was) w.snipe.decide(p, act[i * 3], act[i * 3 + 1], act[i * 3 + 2]); i++;
    }
    for (const w of this.w) for (const b of w.bots) if (b.script && !b.real) script(b, w);
    const t0 = clock.now;
    for (let n = 0; n < EVERY; n++) { clock.now += DT; for (const w of this.w) { for (const b of w.bots) if (b.real) phone(b); if (w.air.length) flyAll(w.air); w.tick(); for (const b of w.bots) if (b.direct) direct(b, w); else if (b.real) { b.flush(b.ws); b.S.t = clock.now; b.h.snap(); } } }
    i = 0;
    for (const w of this.w) {
      w.left--; const over = w.left <= 0;
      for (const b of w.bots) if (b.p.deaths > b.d) { b.d = b.p.deaths; const by = b.real ? 0 : b.p.b.hurtBy, q = w.a.find((c) => (b.real ? c.p.kills > c.k : c.p.id === by)); if (q) { (this.vs[b.v] || (this.vs[b.v] = [0, 0]))[0]++; met(b.l, 0); if (b.f) met(b.f, 0); } }
      for (const q of w.a) {
        const p = q.p; let r = 0; flag[i] = 2;
        if (q.was) {
          S.steps++; flag[i] = over ? 2 : 0; r = this.reward(w, q, t0);
          if (p.deaths > q.d) { flag[i] = 1; const bl = w.bots.find((b) => b.p.id === p.b.hurtBy); if (bl) { (this.vs[bl.v] || (this.vs[bl.v] = [0, 0]))[1]++; met(bl.l, 1); if (bl.f) met(bl.f, 1); } }
        }
        rew[i] = r; i++;
      }
      if (over) w.reset(false);
    }
    this.observe(obs);
  }
  reward(w, q, t0) {
    const p = q.p, s = p.b.sn, W = w.W, S = this.stat, now = clock.now, K = { ...p.sk, aggr: p.sk.aggr + (1 - p.sk.aggr) * w.snipe.itch(s, now) }; let r = 0;
    const k = p.kills - q.k; if (k > 0) { r += W.kill * k; S.kills += k; }
    if (p.deaths > q.d) { S.deaths++; return r - W.die - W.dieCamp * (1 - K.aggr); }
    if (!w.gun) for (const h of p.b.dealt.values()) if (h.t > t0 && h.sum > 0) r += h.sum < 100 ? W.dent : 0; // 보호막을 깬 것
    if (w.gun) { r += W.hurt * ((p.b.dmgSum || 0) - q.dm) / 100 - W.hurtMe * Math.max(0, q.hp + q.sh - p.hp - (p.shield || 0)) / 100; S.dmg += (p.b.dmgSum || 0) - q.dm; } else if ((p.shield || 0) < q.sh) r -= W.dented;
    if (w.team) r += W.goal * (p.score - q.sc - 100 * k) / 400; // 거점 · 깃발
    const e = s.slots[0], calm = !e, sp = Math.hypot(p.x - q.x, p.z - q.z) / 0.099, dyaw = Math.abs(Math.atan2(Math.sin(p.yaw - q.yaw), Math.cos(p.yaw - q.yaw))), a = s.act, b = q.act0 || a, rest = calm || (!e.on && now - e.at > 1000); // rest: 상대가 1초 넘게 안 보임
    S.alive++; S.speed += sp; if (s.hold) S.hide++;
    // 길 따라가기 (상대를 모를 때), 상대 찾아가기 (알지만 안 보일 때, 쫓아다니는 성격일수록)
    const toward = (g) => { const x = g[0] - q.x, z = g[1] - q.z, l = Math.hypot(x, z) || 1; return ((p.x - q.x) * x + (p.z - q.z) * z) / l; };
    if ((calm || w.team) && s.way && s.way[s.wi]) { if (!s.hold) r += (calm ? 1 : 0.5) * W.way * (0.35 + 0.65 * K.aggr) * Math.max(-0.7, Math.min(0.7, toward(s.way[s.wi]))); }
    else if (e && !e.on && s.foePath) r += W.hunt * (K.aggr * 1.3 - 0.3) * Math.max(-0.7, Math.min(0.7, toward(s.foePath[0])));
    // 사람다운 몸가짐
    if (a[0] !== b[0]) { r -= W.move; if (a[0] && b[0]) { const d = Math.abs(a[0] - b[0]), g = Math.min(d, 8 - d); if (g >= 3) { r -= rest ? W.flip : W.flipF; S.flip++; } } }
    if (!a[0] !== !b[0]) { if (now - (q.goAt || 0) < 600 && !s.pressed && now - (p.lastShot || 0) > 500) { r -= rest ? W.halt : W.halt * 0.4; S.halt++; } q.goAt = now; } // 섰다 걸었다를 짧게 되풀이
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
      if (l < 1.4 && !s.open) r -= W.wall;
      if (s.pressed) { if (now - s.scopeAt > 2000) r -= W.peer * (0.4 + K.aggr); if (!s.open && (l < 4 || g(o, p.x + dx * 5, o[1], p.z + dz * 5))) r -= 0.01; /* 숨은 상대가 곧 보일 참이면 벽 모서리 너머를 미리 겨누는 것이 맞음 */ }
    }
    if (w.gun) { const n = s.shots - q.shots; if (n > 0) { S.shots += n; if (!(e && now - e.at < 1500) && !(s.probeSus >= t0)) { r -= W.blindG * n; S.blind++; } else r -= W.missG * n; } } else if (s.shots > q.shots) { S.shots++; if (k > 0) S.hits++; else { // 덤불 찔러보기: 오래 안 살펴본 덤불에 한 발. 가끔만 (22초에 한 번까지 조금 상을 주고, 더 잦으면 헛방으로 침)
      const pr = s.probe >= t0 && s.probeNew > 15000; if (s.probeSus >= t0) { r -= W.miss * 0.3; if (!q.on0) S.sus++; if (pr && !q.on0 && now - (q.pr || 0) > 22000) { r += W.probe * (0.5 + K.aggr * 0.5); q.pr = now; } } // 누가 숨어 있는 것을 아는 덤불이면 헛방이 아님
      else if (pr) { S.probe++; const ok = now - (q.pr || 0) > 22000; r -= W.miss * (ok ? 0.5 : 1.5); if (!(e && e.on)) { if (ok) r += W.probe * (0.5 + K.aggr * 0.5); q.pr = now; } }
      else { r -= W.miss; if (!(e && now - e.at < 1500)) { r -= W.blind; S.blind++; } }
    } if (k > 0 && s.probe >= t0 && !q.on0) { S.probeHit++; if (s.probeSus >= t0) { S.sus++; S.susHit++; } } }
    if (s.cmd === Brain.LOOK.bush && !(e && e.on) && s.bk >= 0 && s.bk !== q.pk && now - (q.pkT || 0) > 12000 && now - (s.bc.get(s.bk) || -1e9) > 15000) { const u = s.bs.find((v) => v.k === s.bk); if (u && Math.abs(u.a) < Math.atan2(u.b.r * 0.7, u.d)) { r += W.peek; q.pk = s.bk; q.pkT = now; } } // 안 살펴본 덤불을 겨눠 봄
    if (s.early > q.early) { r -= W.early; S.early++; }
    return r;
  }
}
module.exports = { flyAll, NPRIV, Fleet, World, boot, clock, Brain, MAPS, NOBS, HEADS, W0, DT, sit, phone, pastNet, HC }; // (뒤의 다섯은 깃발 뺏기 학습장 flagenv.js가 씀)
if (require.main === module) { // 빠르기 재기: node tools/ai/env.js
  const F = new Fleet(JSON.parse(process.argv[2] || '[[1,3],[2,3],[3,2],[5,0],[4,1],[2,2]]'), 1, {}), n = F.N, obs = new Float32Array(n * NOBS), rew = new Float32Array(n), flag = new Uint8Array(n), act = new Uint8Array(n * 3); F.observe(obs);
  const t = process.hrtime.bigint(); let bad = 0, T = Number(process.argv[3] || 1500);
  for (let k = 0; k < T; k++) { for (let i = 0; i < n; i++) { if (Math.random() < 0.3) act[i * 3] = Math.random() * 9; if (Math.random() < 0.3) act[i * 3 + 1] = Math.random() * 11; if (Math.random() < 0.1) act[i * 3 + 2] ^= 1; } F.step(act, obs, rew, flag); for (let i = 0; i < obs.length; i++) if (!(Math.abs(obs[i]) < 50)) { bad++; if (bad < 5) console.log('이상한 값', i % NOBS, obs[i]); } }
  const s = Number(process.hrtime.bigint() - t) / 1e9; console.log(`배우는 봇 ${n}, ${Math.round(T * n / s)}걸음/초, 이상한 값 ${bad}`); console.log(F.stat, F.vs);
}
