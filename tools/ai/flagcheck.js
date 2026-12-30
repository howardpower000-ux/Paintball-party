// 깃발 뺏기 맞대결 재기: 두 편을 진짜 규칙(3점 먼저 · 5분 · 저격전)으로 수십 판 붙여 누가 이기는지 봄 (가짜 시계로 빨리 감기)
//   node tools/ai/flagcheck.js 우리 상대 [상대 …]        예: node tools/ai/flagcheck.js ai3 hell doom impossible
//   한 편을 적는 법: 난이도(ai3, doom …) · ai3@신경망.js (깃발 신경망을 바꿔 끼움) · ai3@없음 (깃발 신경망 없이 = 예전 방식)
//   GAMES=2(맵마다, 짝수면 진영을 바꿔 가며)  N=3(한 편 수) 또는 N=3v2  MAPS=team,yard  SECS=300  TARGET=3  SEED=1  JOBS=4  WEAPON=sniper  JSON=1  BY=map
// 표: 이김 = 이긴 판(비기면 킬로, 킬도 같으면 0.5) · 점수 = 한 판 평균 득점 우리:상대 · 집음 = 한 판에 깃발을 집은 횟수 · 킬 · 집은 뒤 = 집은 것 가운데 득점한 비율
'use strict';
const path = require('path'), { Worker, isMainThread, parentPort, workerData } = require('worker_threads'), { boot } = require('../botcheck.js'), Flag = require('../../public/flagbrain.js');
const ROOT = path.join(__dirname, '..', '..'), nets = new Map(), netOf = (f) => { if (f === '없음') return null; if (!nets.has(f)) { const n = Flag.loadNet(require(path.resolve(f))); if (!n) throw new Error('못 쓰는 신경망: ' + f); if (process.env.FW) n.fw = Number(process.env.FW); nets.set(f, n); } return nets.get(f); };
function game({ map, a, b, na, nb, secs, target, seed, swap, weapon }) {
  const S = boot(path.join(process.env.SERVER || ROOT, 'server.js'), { seed, env: { CTF_SEC: String(secs), CTF_TARGET: String(target), SNIPE_SEC: process.env.SNIPE_SEC } }), host = S.sock(), R = { map, cap: [0, 0], take: [0, 0], k: [0, 0], d: [0, 0], win: 0.5, secs: 0, still: [0, 0], n: [0, 0] };
  const mine = swap ? 'red' : 'blue', side = (t) => (t === mine ? 0 : 1);
  host.got.push = (d) => { if (d.includes('"t":"flag"')) for (const m of [].concat(JSON.parse(d))) if (m.t === 'flag') { if (m.ev === 'cap') R.cap[side(m.team)]++; if (m.ev === 'take') R.take[1 - side(m.team)]++; } return 0; };
  for (const m of [{ t: 'host' }, { t: 'mode', mode: 'ctf' }, { t: 'map', map }, { t: 'weapon', w: weapon }]) host.say(m);
  for (let i = 0; i < Math.max(na, nb); i++) for (const [s, n, l] of [[0, na, a], [1, nb, b]]) if (i < n) host.say({ t: 'bot', op: 'add', team: s === (swap ? 1 : 0) ? 'blue' : 'red', lvl: l.split('@')[0] });
  const P = [...S.ev('players').values()]; if ((a + b).includes('@') && weapon !== 'sniper') throw new Error('깃발 신경망은 저격전에서만 씀 (WEAPON=sniper)'); for (const p of P) { const l = side(p.team) ? b : a; if (l.includes('@')) p.fnet = netOf(l.slice(l.indexOf('@') + 1)); }
  host.say({ t: 'start' }); const t0 = S.now(), last = new Map();
  S.run(secs * 2000, () => { if (S.ev('phase') !== 'game') return false; for (const p of P) if (p.hp > 0) { const q = last.get(p), s = side(p.team); R.n[s]++; if (q && Math.hypot(p.x - q[0], p.z - q[1]) < 0.02) R.still[s]++; last.set(p, [p.x, p.z]); } });
  R.secs = (S.now() - t0) / 1000; for (const p of P) { R.k[side(p.team)] += p.kills; R.d[side(p.team)] += p.deaths; }
  const w = S.ev('winner'); R.win = R.cap[0] !== R.cap[1] ? +(R.cap[0] > R.cap[1]) : w ? +(w === mine) : 0.5; return R;
}
module.exports = { game };
if (!isMainThread && workerData && workerData.flagcheck) parentPort.on('message', (j) => { let r; try { r = game(j); } catch (e) { r = { err: e.stack }; } parentPort.postMessage([j, r]); });
else if (require.main === module) {
  const e = process.env, [a, ...foes] = process.argv.slice(2), M = require('../../public/maps.json'), maps = (e.MAPS || Object.keys(M).filter((k) => !M[k].br && M[k].spawns.blue && M[k].spawns.red).join(',')).split(','), [na, nb] = (e.N || '3').split('v').map(Number), jobs = [];
  for (const b of foes) for (const map of maps) for (let g = 0; g < Number(e.GAMES || 2); g++) jobs.push({ map, a, b, na, nb: nb || na, secs: Number(e.SECS || 300), target: Number(e.TARGET || 3), seed: Number(e.SEED || 1) * 1000 + g, swap: g % 2, weapon: e.WEAPON || 'sniper' });
  const T = {}, add = (k, r) => { const o = T[k] || (T[k] = { n: 0, win: 0, cap: [0, 0], take: [0, 0], k: [0, 0], d: [0, 0], secs: 0, still: [0, 0], al: [0, 0] }); o.n++; o.win += r.win; o.secs += r.secs; for (const q of ['cap', 'take', 'k', 'd', 'still']) for (const i of [0, 1]) o[q][i] += r[q][i]; for (const i of [0, 1]) o.al[i] += r.n[i]; };
  let next = 0, left = jobs.length; for (let i = 0; i < Math.min(jobs.length, Number(e.JOBS || 4)); i++) {
    const w = new Worker(__filename, { workerData: { humancheck: 1, flagcheck: 1 } }), give = () => (next < jobs.length ? w.postMessage(jobs[next++]) : w.terminate());
    w.on('message', ([j, r]) => { if (r.err) console.error(r.err); else { add(`${j.a} : ${j.b}`, r); if (e.BY === 'map') add(`${j.a} : ${j.b} ${j.map}`, r); } if (!--left) done(); give(); }); give();
  }
  const done = () => { const f = (v, n = 2) => +v.toFixed(n), O = {}; for (const [k, o] of Object.entries(T).sort()) O[k] = { 판: o.n, '이김%': f(o.win / o.n * 100, 0), 점수: f(o.cap[0] / o.n) + ' : ' + f(o.cap[1] / o.n), 집음: f(o.take[0] / o.n, 1) + ' : ' + f(o.take[1] / o.n, 1), '집은 뒤%': f(100 * o.cap[0] / Math.max(1, o.take[0]), 0) + ' : ' + f(100 * o.cap[1] / Math.max(1, o.take[1]), 0), 킬: f(o.k[0] / o.n, 1) + ' : ' + f(o.k[1] / o.n, 1), '서 있음%': f(100 * o.still[0] / o.al[0], 0) + ' : ' + f(100 * o.still[1] / o.al[1], 0), 길이: f(o.secs / o.n, 0) }; if (e.JSON) console.log(JSON.stringify(T)); else console.table(O); };
}
