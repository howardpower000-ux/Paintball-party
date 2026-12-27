// 깃발 뺏기 봇을 '폰을 든 사람 흉내'와 진짜 규칙(3점 먼저 · 5분)으로 붙여 재기. 봇끼리 재는 것은 flagcheck.js
//   node tools/ai/flaghuman.js 신경망.js [신경망2.js …]     신경망 자리에 '예전'이라고 적으면 깃발 머리 없는 예전 방식
//   N=3(한 편 수) GAMES=24 SEED=1 JOBS=4 FOE=human(human · old · doom …) FW=1(망설임)
// 사람 흉내: humancheck의 good 손 그대로. 한 목숨마다 절반은 깃발로 달리고, 나머지는 지키거나 싸우러 다님 (flagenv.js human)
'use strict';
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads'), path = require('path');
if (!isMainThread) {
  const { net, n, games, seed, foe, fw } = workerData, F = require('./flagenv.js'), Flag = require('../../public/flagbrain.js'), old = net === '예전', f = old ? null : Flag.loadNet(require(path.resolve(net)));
  const maps = Object.keys(require('../../public/maps.json')), E = new F.Fleet([[n, n]], seed, { even: 1, target: 3, secs: 300, skill: 0.95, good: 1, foes: ['human', 'old'].includes(foe) ? { [foe]: 1 } : { bot: 1 }, only: foe, deck: 1 });
  const H = F.HEADS.length, obs = new Float32Array(n * E.X), rew = new Float32Array(n), flag = new Uint8Array(n), act = new Uint8Array(n * H), out = [0, 0, 0, 0], one = new Float32Array(F.NOBS), w = E.w[0], R = { net, win: 0, n: 0, us: 0, them: 0, k: 0, d: 0, still: 0, alive: 0, maps: {} };
  if (old) { w.oldWay = true; w.reset(false); } E.observe(obs); let map = w.map, last = [0, 0];
  while (R.n < games) {
    let i = 0; for (const q of w.a) { const p = q.p, s = p.b.sn; if (p.hp > 0 && s && s.life === p.life) { if (old) E.script({ p, net: w.old }, w); else { for (let k = 0; k < F.NOBS; k++) one[k] = obs[i * E.X + k]; f(one, out, fw || f.fw); for (let h = 0; h < H; h++) act[i * H + h] = out[h]; } } i++; }
    if (old) for (const q of w.a) q.skip = true; const g0 = E.stat.games; const pa = w.a, sc = w.c, side = w.side; E.step(act, obs, rew, flag);
    if (E.stat.games > g0) { const a = sc.score[side], b = sc.score[side === 'blue' ? 'red' : 'blue'], ok = E.lastWin === side ? 1 : 0; R.n++; R.win += ok; R.us += a; R.them += b; for (const q of pa) { R.k += q.p.kills; R.d += q.p.deaths; } const m = R.maps[map] || (R.maps[map] = [0, 0]); m[0] += ok; m[1]++; map = w.map; }
  }
  R.still = 0; for (const k of ['alive', 'takes', 'taken', 'idle']) R[k] = E.stat[k]; parentPort.postMessage(R);
} else {
  const e = process.env, J = Number(e.JOBS || 4), games = Math.ceil(Number(e.GAMES || 24) / J), T = {}; let left = 0;
  const L = []; for (const net of process.argv.slice(2)) for (let j = 0; j < J; j++) L.push({ net, n: Number(e.N || 3), games, seed: Number(e.SEED || 1) * 100 + j, foe: e.FOE || 'human', fw: Number(e.FW) || 0 }); left = L.length;
  const run = () => { const d = L.shift(); if (!d) return; const w = new Worker(__filename, { workerData: { ...d, humancheck: 1 } }); w.on('error', (x) => { console.error(x); process.exit(1); }); w.on('message', (r) => { const o = T[r.net] || (T[r.net] = { ...r, win: 0, n: 0, us: 0, them: 0, k: 0, d: 0, takes: 0, taken: 0, maps: {} }); for (const k of ['win', 'n', 'us', 'them', 'k', 'd', 'takes', 'taken']) o[k] += r[k]; for (const [m, [a, b]] of Object.entries(r.maps)) { const q = o.maps[m] || (o.maps[m] = [0, 0]); q[0] += a; q[1] += b; } if (!--left) done(); run(); }); };
  for (let j = 0; j < J; j++) run();
  const done = () => { const f = (v, n = 2) => +v.toFixed(n), O = {}; for (const [k, r] of Object.entries(T)) O[path.basename(k)] = { 판: r.n, '이김%': f(100 * r.win / r.n, 0), 점수: f(r.us / r.n) + ' : ' + f(r.them / r.n), 집음: f(r.takes / r.n, 1) + ' : ' + f(r.taken / r.n, 1), 킬: f(r.k / r.n, 1) + ' : ' + f(r.d / r.n, 1) }; if (e.JSON) console.log(JSON.stringify(T)); else console.table(O); process.exit(); };
}
