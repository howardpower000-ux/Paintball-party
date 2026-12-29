// 봇이 얼마나 사람 같은지 재기 (저격전 개인전): 어떤 봇이든 자리 · 고개 · 쏜 때만 보고 잼
//   node tools/ai/look.js ai2 hell doom …        난이도마다 한 줄 (그 난이도끼리만 싸움)
//   VS=hell node tools/ai/look.js ai1 ai2 ai3    절반은 VS 봇 → 맞대결 성적도 나옴
//   MAPS=yard,maze  GAMES=2(맵마다)  SECS=120  BOTS=4  SEED=1  NET=다른신경망.js  WEAPON=normal RIFLE=일반총신경망.js  SNIPE_SEC=1.1  JSON=1
//  보고쏨  상대가 화면에 처음 들어온 때부터 첫 발까지 (초, 가운뎃값 [빠른 10% ~ 느린 10%])      0.2초보다 빠르면 사람은 못 하는 일
//  최고회전 고개를 가장 빨리 돌릴 때 (도/초, 위 1%)      기계고정 상대가 움직이는데 조준이 0.4도 안에 붙어 있던 시간(%): 사람은 거의 0
//  꺾기    1초에 걷는 방향을 90도 넘게 바꾼 횟수 (싸울 때 / 평소)      옆걸음  평소에 보는 쪽과 다른 쪽으로 걷는 시간(%)
//  빠르기  평균 걷는 속도 (m/초)      멈춤  평소에 1.5초 넘게 서 있던 시간(%)      명중  쏜 것 중 맞은 비율(%, 한 발에 잡는 저격전만)      킬/분 · 킬/데스
'use strict';
const path = require('path'), { Worker, isMainThread, parentPort, workerData } = require('worker_threads'), { boot } = require('../botcheck.js');
const yawTo = (dx, dz) => Math.atan2(-dx, -dz), wrap = (d) => Math.atan2(Math.sin(d), Math.cos(d));
const newR = () => ({ first: [], rot: [], lockN: 0, lockT: 0, flipF: 0, fT: 0, flipC: 0, cT: 0, side: 0, sideN: 0, spd: 0, n: 0, still: 0, shots: 0, k: 0, d: 0, vk: 0, vd: 0, wall: 0 });
function game({ lvl, vs, map, secs, bots, seed, trace }) {
  const S = boot(path.join(__dirname, '..', '..', 'server.js'), { seed, env: { ROUND_SEC: String(secs), SNIPE_SEC: process.env.SNIPE_SEC } }), host = S.sock(); host.got.push = () => 0;
  if ([lvl, vs].some((l) => l && (S.ev('BOT_LEVELS')[l] || {}).nn) && !S.ev(process.env.WEAPON === 'normal' ? 'RIFLE_NET' : 'SNIPE_NET') && !['mg', 'rpg'].includes(process.env.WEAPON)) throw new Error('신경망을 못 읽음 (public/snipenet.js 또는 NET=)');
  for (const m of [{ t: 'host' }, { t: 'mode', mode: 'ffa' }, { t: 'map', map }, { t: 'weapon', w: process.env.WEAPON || 'sniper' }]) host.say(m);
  for (let i = 0; i < bots; i++) host.say({ t: 'bot', op: 'add', team: 'blue', lvl: vs && i % 2 ? vs : lvl });
  host.say({ t: 'start' });
  const players = S.ev('players'), canSee = S.ev('canSee'), inBush = S.ev('inBushS'), find = S.ev('findPlayer'), R = newR(), M = new Map(), rows = [];
  S.run(secs * 1000 + 200, (now) => {
    if (S.ev('phase') !== 'game') return false;
    const L = [...players.values()];
    if (trace) rows.push(L.map((p) => [+p.x.toFixed(2), +p.z.toFixed(2), +p.yaw.toFixed(3), p.hp > 0 ? 1 : 0, p.lastShot === now ? 1 : 0, p.b && p.b.sn && p.b.sn.scoping ? 1 : 0, p.b && p.b.sn ? p.b.sn.act[1] : -1, +(p.y || 0).toFixed(1)]));
    for (const p of L) {
      const m = M.get(p) || M.set(p, { see: new Map(), yaw: p.yaw, shot: p.lastShot, dirs: [], flipAt: 0, still: 0, foe: -1e9, k: 0, d: 0 }).get(p), mine = p.lvl === lvl;
      if (p.deaths > m.d) { m.d = p.deaths; const by = find(p.b.hurtBy); if (mine) { R.d++; if (by && by.lvl !== lvl) R.vd++; } else if (by && by.lvl === lvl) R.vk++; }
      if (p.kills > m.k) { if (mine) R.k += p.kills - m.k; m.k = p.kills; }
      if (!mine) continue;
      if (p.hp <= 0) { m.see.clear(); m.x = undefined; m.dirs = []; m.still = 0; m.shot = p.lastShot; m.yaw = p.yaw; continue; }
      if (m.x === undefined) { m.x = p.x; m.z = p.z; m.yaw = p.yaw; continue; }
      const rot = Math.abs(wrap(p.yaw - m.yaw)) / 0.033, half = p.b && p.b.sn ? 0.89 - 0.745 * p.b.sn.zoom : 0.89; R.rot.push(rot); let vis = null; // (조준경을 켠 AI 봇은 동그란 구멍만 봄)
      for (const t of L) {
        if (t === p) continue; const dx = t.x - p.x, dz = t.z - p.z, ang = wrap(yawTo(dx, dz) - p.yaw), ty = t.y || 0, py = p.y || 0;
        const ok = t.hp > 0 && Math.abs(ang) < half && !(t.invisUntil > now) && !(inBush(t.x, t.z, ty) && Math.hypot(dx, dz) > 3.5) && (canSee(p.x, p.z, t.x, t.z, 1.0 + ty, py) || canSee(p.x, p.z, t.x, t.z, 1.45 + ty, py)), s = m.see.get(t.id);
        if (ok) { if (!s) m.see.set(t.id, { from: now, last: now, shot: false, ang }); else { s.last = now; const w = Math.abs(wrap(yawTo(dx, dz) - s.dir)) / 0.033; if (w > 0.1) { R.lockT++; if (Math.abs(ang) < 0.007) R.lockN++; } s.ang = ang; } m.see.get(t.id).dir = yawTo(dx, dz); m.foe = now; vis = t; }
        else if (s && now - s.last > 1500) m.see.delete(t.id);
      }
      if (p.lastShot !== m.shot) { m.shot = p.lastShot; R.shots++; let b = null; for (const s of m.see.values()) if (now - s.last < 400) { if (!b || Math.abs(s.ang) < Math.abs(b.ang)) b = s; } if (b && !b.shot && now - b.from < 6000) R.first.push((now - b.from) / 1000); for (const s of m.see.values()) s.shot = true; }
      const vx = (p.x - m.x) / 0.033, vz = (p.z - m.z) / 0.033, v = Math.hypot(vx, vz), fight = now - m.foe < 1000; if (v < 12) { R.spd += v; R.n++; }
      if (fight) R.fT++; else R.cT++;
      if (v > 2) { const d = [vx / v, vz / v]; const o = m.dirs[0]; if (m.dirs.length === 8 && o && d[0] * o[0] + d[1] * o[1] < 0 && now - m.flipAt > 250) { m.flipAt = now; if (fight) R.flipF++; else R.flipC++; } if (!fight) { R.sideN++; if (d[0] * -Math.sin(p.yaw) + d[1] * -Math.cos(p.yaw) < 0.5) R.side++; } }
      m.dirs.push(v > 2 && v < 12 ? [vx / v, vz / v] : null); if (m.dirs.length > 8) m.dirs.shift(); // 방향은 0.23초 전과 견줌 (스틱을 부드럽게 미는 봇도 똑같이 셈)
      m.still = v < 0.5 ? m.still + 1 : 0; if (!fight && m.still > 45) R.still++;
      m.x = p.x; m.z = p.z; m.yaw = p.yaw;
    }
  });
  return trace ? { rows, who: [...players.values()].map((p) => ({ n: p.name, l: p.lvl, k: p.kills, d: p.deaths, sk: p.sk && [p.sk.skill, p.sk.aggr] })) } : R;
}
const q = (a, f) => (a.length ? a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * f))] : NaN);
function row(R, vs) {
  const f = (v, n = 1) => (Number.isFinite(v) ? +v.toFixed(n) : '-');
  return { 보고쏨: `${f(q(R.first, 0.5), 2)} [${f(q(R.first, 0.1), 2)}~${f(q(R.first, 0.9), 2)}]`, 최고회전: f(q(R.rot, 0.99) * 57.3, 0), 기계고정: f(R.lockN / R.lockT * 100), 꺾기: `${f(R.flipF / R.fT * 30, 2)} / ${f(R.flipC / R.cT * 30, 2)}`, 옆걸음: f(R.side / R.sideN * 100), 빠르기: f(R.spd / R.n), 멈춤: f(R.still / R.cT * 100), 명중: (process.env.WEAPON || 'sniper') === 'sniper' ? f(R.k / R.shots * 100, 0) : '-', '킬/분': f(R.k / R.n * 1800, 1), '킬/데스': f(R.k / R.d, 2), ...(vs ? { 맞대결: `${R.vk}:${R.vd} (${f(R.vk / Math.max(1, R.vd), 2)})` } : {}) };
}
if (!isMainThread && workerData && workerData.look) { for (const j of workerData.look) parentPort.postMessage([j.lvl, game(j)]); }
else if (require.main === module) {
  const lv = process.argv.slice(2), maps = (process.env.MAPS || 'ffa,yard,maze,factory,rooftop,blossom').split(','), games = Number(process.env.GAMES) || 1, jobs = [], seed = Number(process.env.SEED) || 1;
  for (const map of maps) for (let g = 0; g < games; g++) for (const lvl of lv) jobs.push({ lvl, vs: process.env.VS || null, map, secs: Number(process.env.SECS) || 120, bots: Number(process.env.BOTS) || 4, seed: seed * 1000 + jobs.length });
  const n = Number(process.env.JOBS) || 4, all = {}; let left = jobs.length;
  for (let k = 0; k < Math.min(n, jobs.length); k++) new Worker(__filename, { workerData: { humancheck: 1, look: jobs.filter((_, i) => i % n === k) } }).on('message', ([l, R]) => {
    const A = all[l] || (all[l] = newR()); for (const c in R) if (Array.isArray(R[c])) for (const v of R[c]) A[c].push(v); else A[c] += R[c]; // (긴 목록은 하나씩)
    if (!--left) { const T = {}; for (const l2 of lv) T[l2] = row(all[l2], process.env.VS); console.log(process.env.JSON ? JSON.stringify(T) : ''); if (!process.env.JSON) console.table(T); }
  });
}
module.exports = { game };
