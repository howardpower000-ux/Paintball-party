// 여러 층 맵 검사 (페인트볼): 층마다 걸어서 오갈 수 있는지, 시작 자리 · 거점 · 깃발 · RPG 자리가 비어 있는지, 봇이 정말 그 길로 다니는지 봄
//  node tools/floorcheck.js            모든 여러 층 맵 (floors가 있는 맵)
//  node tools/floorcheck.js highrise   고른 맵만
//  TRY=1000                            걸어 보는 횟수 (기본 150)
//  SVG=파일.svg                        저격 자리 · 뛰어내리는 곳 · 못 가는 곳을 층마다 그림으로
// 하나라도 틀리면 X로 표시하고 끝날 때 1을 돌려줌
'use strict';
const path = require('path'), fs = require('fs');
const { boot } = require('./botcheck.js');
const maps = require('../public/maps.json');
const want = process.argv.slice(2), ids = want.length ? want : Object.keys(maps).filter((k) => maps[k].floors);
let bad = 0;
const say = (ok, msg) => { if (!ok) bad++; console.log((ok ? '  O ' : '  X ') + msg); };

for (const id of ids) {
  const M = maps[id];
  console.log(`${M.label} (${id}) ${M.w} × ${M.d}, 층 ${M.floors.join(' / ')} m`);
  const S = boot(path.join(__dirname, '..', 'server.js'), { seed: 7, env: { ROUND_SEC: '36000' } });
  const host = S.sock(); host.say({ t: 'host' }); host.say({ t: 'mode', mode: 'ffa' }); host.say({ t: 'map', map: id }); host.say({ t: 'bot', op: 'add' }); host.say({ t: 'start' });
  const nav = S.ev('nav');
  const at = (y) => nav.nodes.filter((n) => Math.abs(n.y - y) < 0.05).length;
  console.log(`  자리 ${nav.nodes.length}개: ` + M.floors.map((f, k) => `${k + 1}층 ${at(f)}`).join(' · ') + ` · 저격 자리 ${nav.perches.length} · 순찰 자리 ${nav.tiles.length} · 부시 ${nav.bushes.length}/${M.bushes.length}`);
  for (let k = 0; k < M.floors.length; k++) say(at(M.floors[k]) > 20, `${k + 1}층에 걸어서 올라가고 내려올 수 있음`);

  // 상자끼리 겹쳤는지 (난간 · 기둥처럼 일부러 맞닿은 것 빼고 0.05m 넘게)
  const thin = new Set(['bld', 'base', 'post', 'mroof', 'ridge', 'gdam', 'nogo', 'pav', 'rail', 'srail', 'ply', 'pole', 'slab', 'plank', 'step', 'dirt', 'roof', 'transom', 'pier', 'ostep', 'under', 'swall', 'landing', 'curb', 'brail', 'canopy', 'proof', 'wroof', 'iwall', 'wall']);
  const E = 0.05, hit = [];
  M.boxes.forEach((a, i) => M.boxes.forEach((b, j) => {
    if (j <= i || thin.has(a.kind) || thin.has(b.kind)) return;
    if (Math.abs(a.x - b.x) < (a.sx + b.sx) / 2 - E && Math.abs(a.z - b.z) < (a.sz + b.sz) / 2 - E && a.y0 < b.y0 + b.h - E && b.y0 < a.y0 + a.h - E) hit.push(`${a.kind}(${a.x},${a.z}) ↔ ${b.kind}(${b.x},${b.z})`);
  }));
  say(!hit.length, '물건끼리 겹치지 않음' + (hit.length ? ': ' + hit.slice(0, 6).join(', ') : ''));

  // 중요한 자리에 설 수 있는지
  const spots = [];
  for (const k of ['blue', 'red', 'all']) (M.spawns[k] || []).forEach((s, i) => spots.push([`시작 ${k}${i + 1}`, s]));
  if (M.flags) for (const t of ['blue', 'red']) spots.push([`깃발 ${t}`, M.flags[t]]);
  if (M.rpgAt) spots.push(['RPG', M.rpgAt]);
  const no = spots.filter(([, s]) => S.ev(`(() => { const y = levelAt(${s.x}, ${s.z}, ${s.y || 0}); return y === null || Math.abs(y - ${s.y || 0}) > 0.05 || !canReach({ x: ${nav.nodes[0].x}, z: ${nav.nodes[0].z}, y: ${nav.nodes[0].y} }, ${s.x}, ${s.z}, 0.8, ${s.y || 0}); })()`));
  say(!no.length, `시작 자리 · 깃발 · RPG 자리 ${spots.length}곳이 비어 있음` + (no.length ? ': 막힌 곳 ' + no.map((q) => q[0]).join(', ') : ''));

  // 점대칭인지 (팀 조건이 같은지). 맵에 sym: 'x'가 있으면 좌우 거울 대칭으로 봄. 바닥판은 네모로 쪼갠 모양이 달라서 빼고, 아래 '자리' 수로 봄
  const mz = M.sym === 'x' ? 1 : -1, key = (b, s) => [b.kind, (s * b.x).toFixed(2), ((s < 0 ? mz : 1) * b.z).toFixed(2), b.sx, b.sz, b.y0, b.h].join();
  const set = new Set(M.boxes.map((b) => key(b, 1)));
  const odd = M.boxes.filter((b) => b.kind !== 'slab' && b.kind !== 'roof' && !set.has(key(b, -1).replace(/-0\.00/g, '0.00')) && !set.has(key(b, -1)));
  say(!odd.length, `두 팀 쪽이 똑같음 (${M.sym === 'x' ? '좌우 거울 대칭' : '점대칭'})` + (odd.length ? ': ' + odd.slice(0, 5).map((b) => `${b.kind}(${b.x},${b.z})`).join(', ') : ''));

  // 길을 실제로 걸어 봄: 봇 하나를 아무 자리에서 아무 자리로 보냄 (다른 봇 · 싸움 없이)
  const p = [...S.ev('players').values()][0];
  let done = 0, far = 0; const lost = [], rnd = ((s) => () => { s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9 | 0; return (s >>> 0) / 4294967296; })(12345);
  const TRY = Number(process.env.TRY || 150);
  for (let t = 0; t < TRY; t++) {
    const a = nav.nodes[Math.floor(rnd() * nav.nodes.length)], b = nav.nodes[Math.floor(rnd() * nav.nodes.length)];
    p.x = a.x; p.z = a.z; p.y = a.y; p.vy = 0; p.air = false; p.hp = 100;
    p.b = S.ev('newBrain')(p, S.now()); p.b.goal = [b.x, b.z, b.y]; p.b.planAt = Infinity; p.b.stuckAt = Infinity;
    p.b.path = S.ev('findPath')(a.x, a.z, b.x, b.z, null, 0, a.y, b.y);
    if (!p.b.path) { lost.push(`길 없음 (${a.x.toFixed(1)},${a.z.toFixed(1)},${a.y}) → (${b.x.toFixed(1)},${b.z.toFixed(1)},${b.y})`); continue; }
    let len = 0, q = [a.x, a.z]; for (const w of p.b.path) { len += Math.hypot(w[0] - q[0], w[1] - q[1]); q = w; }
    const t0 = S.now(), limit = len / 7 * 1000 * 1.6 + 2500; let ok = false;
    S.run(limit, () => { p.b.planAt = Infinity; p.hp = 100; ok = Math.hypot(p.x - b.x, p.z - b.z) < 0.7 && Math.abs(p.y - b.y) < 0.7; return !ok; });
    if (ok) { done++; far += S.now() - t0; } else lost.push(`(${a.x.toFixed(1)},${a.z.toFixed(1)},${a.y}) → (${b.x.toFixed(1)},${b.z.toFixed(1)},${b.y}) 멈춘 곳 (${p.x.toFixed(2)},${p.z.toFixed(2)},${(+p.y).toFixed(2)})`);
  }
  say(done === TRY, `아무 자리에서 아무 자리로 ${TRY}번 걸어 보기: ${done}번 도착 (평균 ${(far / Math.max(1, done) / 1000).toFixed(1)}초)` + lost.slice(0, 8).map((l) => '\n      ' + l).join(''));

  if (process.env.SVG) {
    const C = 12, W = M.w * C, H = M.d * C; let o = '';
    M.floors.forEach((f, k) => {
      const oy = k * (H + 20), X = (x) => (x + M.w / 2) * C, Z = (z) => oy + (z + M.d / 2) * C;
      o += `<rect x="0" y="${oy}" width="${W}" height="${H}" fill="#f4f1ea" stroke="#999"/>`;
      for (const b of M.boxes) if (b.y0 + b.h > f + 0.01 && b.y0 < f + 1.7) o += `<rect x="${X(b.x - b.sx / 2)}" y="${Z(b.z - b.sz / 2)}" width="${b.sx * C}" height="${b.sz * C}" fill="${b.bars ? '#d9a400' : '#8a8f99'}"/>`;
      for (const n of nav.nodes) if (Math.abs(n.y - f) < 1.8) o += `<circle cx="${X(n.x)}" cy="${Z(n.z)}" r="2.4" fill="${Math.abs(n.y - f) < 0.05 ? '#2f9e5b' : '#e07b1f'}"/>`;
      for (let a = 0; a < nav.nodes.length; a++) for (let e = nav.eS[a]; e < nav.eS[a + 1]; e++) { const A = nav.nodes[a], B = nav.nodes[nav.eT[e]]; if (Math.abs(A.y - f) < 0.05 && A.y - B.y > 0.65) o += `<line x1="${X(A.x)}" y1="${Z(A.z)}" x2="${X(B.x)}" y2="${Z(B.z)}" stroke="#d33" stroke-width="1.5"/>`; }
      for (const q of nav.perches) if (Math.abs(q.y - f) < 1.8) o += `<circle cx="${X(q.x)}" cy="${Z(q.z)}" r="6" fill="none" stroke="#3b5bdb" stroke-width="2"/><line x1="${X(q.x)}" y1="${Z(q.z)}" x2="${X(q.x - Math.sin(q.yaw) * 1.4)}" y2="${Z(q.z - Math.cos(q.yaw) * 1.4)}" stroke="#3b5bdb" stroke-width="2"/>`;
    });
    fs.writeFileSync(process.env.SVG, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${M.floors.length * (H + 20)}">${o}</svg>`);
  }
}
process.exit(bad ? 1 : 0);
