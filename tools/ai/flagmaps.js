// 깃발 뺏기 작전 재기: 맵마다 똑같은 판 수로 (진짜 규칙 3:3 · 3점 먼저 · 5분). 어느 맵에서 지는지 보려고 씀
//   node tools/ai/flagmaps.js human,doom 20 [작전신경망.js]      상대(human 폰 든 사람 흉내 · old 작전 없는 AI 고수 · 난이도) · 맵마다 몇 판
//   GAME=site 거점 있는 팀전(2000점 먼저)으로 · 작전 자리에 '예전'이면 작전 없는 AI 고수
//   ONLY=maze,school(맵 고르기)  SEED=1000  FW=0.6(망설임)  OPTS='{"net":"싸움신경망.js"}'(학습장 옵션)  P=다른저장소/(옛 버전 재기)
//   작전 자리에 r:일,걸음새/일,걸음새/… 를 적으면 한 명씩 정해 준 대로만 함 (flagbrain.js의 GOAL · GAIT 번호)
//   신경망1.js+신경망2.js+r:일,걸음새 처럼 +로 이으면 한 명씩 다른 작전 (사람들처럼 섞인 편을 볼 때)
'use strict';
const path = require('path'), { Worker, isMainThread, parentPort, workerData } = require('worker_threads'), P = path.resolve(process.env.P || path.join(__dirname, '..', '..')) + path.sep;
const MAPS = 'team,yard,maze,factory,ice,bridge,rooftop,blossom,highrise,school,kmla,minjok'.split(','), IN = new Set(['maze', 'highrise', 'school', 'kmla', 'minjok']);
if (!isMainThread) {
  const F = require(P + (process.env.GAME === 'site' ? 'tools/ai/siteenv.js' : 'tools/ai/flagenv.js')), Flag = F.Flag, H = 2, SITE = process.env.GAME === 'site';
  parentPort.removeAllListeners('message'); parentPort.on('message', ({ name, foe, map, games, seed }) => {
    const n = 3, E = new F.Fleet([[n, n]], seed, { even: 1, target: SITE ? 2000 : 3, secs: 300, skill: 0.95, good: 1, foes: ['human', 'old'].includes(foe) ? { [foe]: 1 } : { bot: 1 }, only: foe, maps: [map], ...JSON.parse(process.env.OPTS || '{}') }), w = E.w[0], obs = new Float32Array(n * E.X), rew = new Float32Array(n), flag = new Uint8Array(n), act = new Uint8Array(n * H), R = { foe, map, n: 0, win: 0, us: 0, them: 0, k: 0, d: 0, in: 0, al: 0, tk: 0 };
    const who = (s) => (s === '예전' ? [0, 0] : s.startsWith('r:') ? s.slice(2).split(',').map(Number) : Flag.loadNet(require(path.resolve(s)))), team = name.startsWith('r:') ? name.slice(2).split('/').map((s) => who('r:' + s)) : name.split('+').map(who), out = [0, 0]; if (name === '예전') { w.oldWay = true; w.reset(true); } E.observe(obs); let t = 0; // (예전: 작전 없는 AI 고수)
    while (R.n < games) {
      w.a.forEach((q, i) => { const p = q.p; if (!(p.hp > 0) || !p.b.sn || p.b.sn.life !== p.life) return; const f = team[i % team.length]; if (SITE) { R.al++; if (w.inSite(p)) R.in++; } if (Array.isArray(f)) { const c = w.c, r = f, has = c.flags && c.flags[p.team === 'blue' ? 'red' : 'blue'].holder === p.id; act[i * H] = has ? 0 : r[0]; act[i * H + 1] = has ? 1 : r[1]; return; } f(obs.subarray(i * E.X, i * E.X + F.NOBS), out, Number(process.env.FW) || f.fw || 0.6); act[i * H] = out[0]; act[i * H + 1] = out[1]; });
      if (++t > 3000) { w.reset(false); t = 0; E.observe(obs); continue; }
      const g0 = E.stat.games, t0 = E.stat.takes || 0, pa = w.a, sc = w.c, side = w.side; E.step(act, obs, rew, flag); if (!SITE) R.tk += E.stat.takes - t0;
      if (E.stat.games > g0) { t = 0; R.n++; R.win += E.lastWin === side ? 1 : 0; R.us += sc.score[side]; R.them += sc.score[side === 'blue' ? 'red' : 'blue']; for (const q of pa) { R.k += q.p.kills; R.d += q.p.deaths; } }
    }
    parentPort.postMessage(R);
  });
} else {
  const SITE = process.env.GAME === 'site', [, , foes, games, name = P + 'public/flagnet.js'] = process.argv, USE = (process.env.ONLY ? process.env.ONLY.split(',') : MAPS), jobs = [], T = {}, seed0 = Number(process.env.SEED || 1000); let j = 0;
  for (const foe of foes.split(',')) for (const map of USE) for (let g = Number(games); g > 0; g -= 5) jobs.push({ name, foe, map, games: Math.min(5, g), seed: seed0 + ++j * 7919 }); let left = jobs.length;
  const add = (k, r) => { const o = T[k] || (T[k] = { n: 0, win: 0, us: 0, them: 0, k: 0, d: 0, in: 0, al: 0, tk: 0 }); for (const x in o) o[x] += r[x]; };
  const done = () => { for (const foe of foes.split(',')) { const s = (k) => { const o = T[foe + k]; if (!o) return '-'; const p = o.win / o.n; return `${(100 * p).toFixed(0)}±${(100 * Math.sqrt(p * (1 - p) / o.n)).toFixed(1)}% ${(o.us / o.n).toFixed(2)}:${(o.them / o.n).toFixed(2)} ${SITE ? '' : `집음 ${(o.tk / o.n).toFixed(1)} `}킬 ${(o.k / o.n).toFixed(0)}:${(o.d / o.n).toFixed(0)}${o.al ? ` 거점 안 ${(100 * o.in / o.al).toFixed(0)}%` : ''}`; };
    console.log(`${foe.padEnd(6)} 전체 ${s('전체')} | 트인 맵 ${s('트임')} | 방 많은 맵 ${s('방')} (${T[foe + '전체'].n}판)`); console.log('    ' + USE.map((m) => { const o = T[foe + m]; return m + ' ' + (100 * o.win / o.n).toFixed(0) + (SITE ? '' : `(${(o.us / o.n).toFixed(1)}:${(o.them / o.n).toFixed(1)})`); }).join(' ')); } };
  for (let i = 0; i < 4; i++) { const w = new Worker(__filename, { workerData: { humancheck: 1 } }), give = () => { const q = jobs.shift(); if (q) w.postMessage(q); }; w.on('error', (e) => { console.error(e); process.exit(1); }); w.on('message', (r) => { if (!r.map) return; add(r.foe + r.map, r); add(r.foe + '전체', r); add(r.foe + (IN.has(r.map) ? '방' : '트임'), r); if (!--left) { done(); process.exit(); } give(); }); give(); }
}
