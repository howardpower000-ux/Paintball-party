// 고층 공사장 맵(maps.json의 "highrise")을 만드는 스크립트. 여러 층이 있는 첫 맵이에요.
// 맵을 고칠 때는 아래 숫자를 바꾸고 `node tools/highrise-map.js`를 돌리면 maps.json의 highrise만 새로 써요.
// (다른 맵 글자는 한 글자도 안 건드림. 배틀로얄 맵 앞에 들어감) 돌리고 나면 `node tools/floorcheck.js`로 층마다 오갈 수 있는지 확인하세요.
//
// 모양: 벽이 없는 3층 건물 뼈대(가운데) + 팀마다 비계 타워 하나(2층 발판 + 3층 높이 저격대) + 흙 경사로로 올라가는 컨테이너.
// 맵 전체가 가운데를 기준으로 점대칭(x,z → -x,-z)이라 두 팀 조건이 같아요. 그래서 블루 쪽 절반만 적고 나머지는 뒤집어서 만듦.
//
// 지킨 규칙 (고칠 때도 지켜 주세요)
//  · 층 높이 3.6m = 계단 12칸 × 0.3m. 0.45m까지는 저절로 올라서고(폰 STEP), 머리 위는 1.7m 이상 비어야 지나감
//  · 높은 자리마다 올라오는 길이 둘 이상이거나 뛰어내릴 곳이 있음 → 한 사람이 틀어막지 못함
//  · 난간 셋: 합판 가림벽(엄폐, 탄환 막음) · 파이프 난간(bars: 몸만 막고 탄환·시야는 통과) · 노란 빗금(뛰어내리는 곳, 막힘 없음)
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'public', 'maps.json');
const r3 = (v) => Math.round(v * 1000) / 1000;

const W = 72, D = 42;                 // 처음 설계(88 × 52)보다 마당과 다리를 줄임. 건물 크기는 그대로
const F = 3.6, SLAB = 0.3;            // 층 높이, 바닥판 두께
const RISE = 0.3, RUN = 0.45, N = 12; // 계단 한 칸 높이 · 깊이, 한 층에 칸 수 (마지막 칸 = 바닥판)
const FLIGHT = (N - 1) * RUN;         // 계단 하나의 길이 (4.95m)
const BX = 15, BZ = 10;               // 건물: x ±15, z ±10
const RAIL_H = 1.05;                  // 난간 높이 (선 사람 눈 1.6m보다 낮아서 위로 내다보고 쏨)

// ---------- 반쪽(블루, 서쪽)에 그리는 도구 ----------
const half = { boxes: [], bushes: [], deco: [] };
const span = (x0, x1, z0, z1, y0, h, kind, extra) => { half.boxes.push(Object.assign({ x: r3((x0 + x1) / 2), z: r3((z0 + z1) / 2), sx: r3(x1 - x0), sz: r3(z1 - z0), h: r3(h), y0: r3(y0), kind }, extra)); };
const block = (x, z, sx, sz, y0, h, kind, extra) => span(x - sx / 2, x + sx / 2, z - sz / 2, z + sz / 2, y0, h, kind, extra);
const bush = (x, z, r) => half.bushes.push({ x, z, r });
// 가장자리 한 줄: 축(ax 'x' = x가 고정된 남북 방향 줄), 고정 좌표 at(건물 안쪽으로 in만큼 두께), 조각들 [종류, 시작, 끝]
//  W 합판 가림벽 · B 파이프 난간 · O 뛰어내리는 곳
function edge(ax, at, inward, y, segs, wall = 'ply') {
  for (const [k, a, b] of segs) {
    if (k === 'O') { half.deco.push(ax === 'x' ? { t: 'haz', x0: r3(Math.min(at, at + inward * 0.5)), x1: r3(Math.max(at, at + inward * 0.5)), z0: a, z1: b, y } : { t: 'haz', x0: a, x1: b, z0: r3(Math.min(at, at + inward * 0.5)), z1: r3(Math.max(at, at + inward * 0.5)), y }); continue; }
    const t = k === 'W' ? 0.16 : 0.08, c0 = Math.min(at, at + inward * t), c1 = Math.max(at, at + inward * t), ex = k === 'B' ? { bars: true } : undefined;
    if (ax === 'x') span(c0, c1, a, b, y, RAIL_H, k === 'W' ? wall : 'rail', ex); else span(a, b, c0, c1, y, RAIL_H, k === 'W' ? wall : 'rail', ex);
  }
}
// 계단: 아래 끝 at에서 dir(+1/-1) 쪽으로 올라감. ax 'x'면 x 방향으로, 너비는 [w0, w1]. rails: 난간을 붙일 쪽 ('a' = w0 쪽, 'b' = w1 쪽)
function stair(ax, at, dir, w0, w1, y, rails = 'ab') {
  for (let i = 1; i < N; i++) {
    const a = at + dir * (i - 1) * RUN, b = at + dir * i * RUN, lo = Math.min(a, b), hi = Math.max(a, b), top = y + i * RISE;
    if (ax === 'x') span(lo, hi, w0, w1, top - RISE, RISE, 'step', { d: dir > 0 ? 0 : 1 }); else span(w0, w1, lo, hi, top - RISE, RISE, 'step', { d: dir > 0 ? 2 : 3 });
  }
  // 난간: 세 칸마다 한 토막 (몸만 막음)
  for (let i = 1; i < N; i += 3) {
    const e = Math.min(N - 1, i + 2), a = at + dir * (i - 1) * RUN, b = at + dir * e * RUN, lo = Math.min(a, b), hi = Math.max(a, b), y0 = y + i * RISE, h = RAIL_H + (e - i) * RISE;
    for (const s of rails) {
      const p0 = s === 'a' ? w0 : w1 - 0.08, p1 = p0 + 0.08;
      if (ax === 'x') span(lo, hi, p0, p1, y0, h, 'srail', { bars: true }); else span(p0, p1, lo, hi, y0, h, 'srail', { bars: true });
    }
  }
  half.deco.push({ t: 'stair', ax, at: r3(at), dir, w0, w1, y, rails });
}

// ---------- 건물: 바닥판 (구멍을 뺀 나머지를 네모로 쪼갬. 구멍은 양쪽 모두 적음) ----------
const mirR = (q) => [-q[1], -q[0], -q[3], -q[2]];
const both = (list) => list.concat(list.map(mirR));
const SA = { x: -12.6, z0: 6.2, z1: 8.8 };   // 1층 → 2층 계단 (블루: 남서쪽, 동쪽으로 올라감)
const SB = { x: -2.4, z0: -8.8, z1: -6.2 };  // 2층 → 3층 계단 (블루: 북서쪽, 서쪽으로 올라감)
const HOLE2 = both([[SA.x + RUN, SA.x + FLIGHT, SA.z0, SA.z1], [-11.5, -8, -2.5, 1]]);   // 2층 구멍: 계단 자리(뛰어 내려올 때 머리가 안 걸리게 첫 칸 뒤부터) + 채광구(자재 내리는 구멍)
const HOLE3 = both([[SB.x - FLIGHT, SB.x - RUN, SB.z0, SB.z1]]).concat([[-4, 4, -3, 3]]); // 3층 구멍: 계단 자리 + 거점 위 큰 구멍
function slab(x0, x1, z0, z1, holes) {
  const xs = [...new Set([x0, x1, ...holes.flatMap((h) => [h[0], h[1]])].map(r3))].sort((a, b) => a - b), zs = [...new Set([z0, z1, ...holes.flatMap((h) => [h[2], h[3]])].map(r3))].sort((a, b) => a - b);
  const out = [], solid = (i, j) => { const x = (xs[i] + xs[i + 1]) / 2, z = (zs[j] + zs[j + 1]) / 2; return !holes.some((h) => x > h[0] && x < h[1] && z > h[2] && z < h[3]); };
  const used = new Set();
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) { // 가로로 길게, 그다음 세로로 넓혀 붙임
    if (used.has(i + ',' + j) || !solid(i, j)) continue;
    let e = i; while (e + 1 < xs.length - 1 && !used.has(e + 1 + ',' + j) && solid(e + 1, j)) e++;
    let f = j; for (;;) { let ok = f + 1 < zs.length - 1; for (let k = i; ok && k <= e; k++) if (used.has(k + ',' + (f + 1)) || !solid(k, f + 1)) ok = false; if (!ok) break; f++; }
    for (let q = j; q <= f; q++) for (let k = i; k <= e; k++) used.add(k + ',' + q);
    out.push([xs[i], xs[e + 1], zs[j], zs[f + 1]]);
  }
  return out;
}
const whole = []; // 뒤집지 않고 그대로 들어가는 상자 (이미 점대칭인 것)
const put = (x0, x1, z0, z1, y0, h, kind, extra) => whole.push(Object.assign({ x: r3((x0 + x1) / 2), z: r3((z0 + z1) / 2), sx: r3(x1 - x0), sz: r3(z1 - z0), h: r3(h), y0: r3(y0), kind }, extra));
for (const [x0, x1, z0, z1] of slab(-BX, BX, -BZ, BZ, HOLE2)) put(x0, x1, z0, z1, F - SLAB, SLAB, 'slab');
for (const [x0, x1, z0, z1] of slab(-BX, BX, -BZ, BZ, HOLE3)) put(x0, x1, z0, z1, 2 * F - SLAB, SLAB, 'slab');

// 기둥 16개 (0.6m, 엄폐가 됨). 3층 위로는 짧은 그루터기 + 철근
for (const x of [-14.5, -6.2]) for (const z of [-9.5, -4.7, 4.7, 9.5]) {
  block(x, z, 0.6, 0.6, 0, F - SLAB, 'col');
  block(x, z, 0.6, 0.6, F, F - SLAB, 'col');
  block(x, z, 0.6, 0.6, 2 * F, 0.95, 'stub');
}

// ---------- 계단과 계단 구멍 둘레 난간 ----------
stair('x', SA.x, 1, SA.z0, SA.z1, 0);
stair('x', SB.x, -1, SB.z0, SB.z1, F);
{ // 2층: 계단 구멍 옆(북쪽·남쪽)과 아래쪽 끝
  const a = SA.x + RUN, b = SA.x + FLIGHT;
  edge('z', SA.z0, -1, F, [['B', a, b]]); edge('z', SA.z1, 1, F, [['B', a, b]]); edge('x', a, -1, F, [['B', SA.z0, SA.z1]]);
  const c = SB.x - FLIGHT, d = SB.x - RUN; // 3층
  edge('z', SB.z0, -1, 2 * F, [['B', c, d]]); edge('z', SB.z1, 1, 2 * F, [['B', c, d]]); edge('x', d, 1, 2 * F, [['B', SB.z0, SB.z1]]);
}
// 2층 채광구: 서쪽·북쪽은 난간, 나머지 두 쪽은 뛰어내리는 곳
edge('x', -11.5, -1, F, [['B', -2.5, 1]]); edge('z', -2.5, -1, F, [['B', -11.5, -8]]);
edge('x', -8, 1, F, [['O', -2.5, 1]]); edge('z', 1, 1, F, [['O', -11.5, -8]]);
// 3층 가운데 구멍: 거점을 내려다보는 자리. 북쪽은 가림벽 + 뛰어내리는 곳, 서쪽은 난간 반 + 뛰어내리는 곳 반 (남쪽·동쪽은 대칭)
edge('z', -3, -1, 2 * F, [['W', -4, -0.5], ['O', -0.5, 2], ['W', 2, 4]]);
edge('x', -4, -1, 2 * F, [['B', -3, 0], ['O', 0, 3]]);

// ---------- 건물 바깥 가장자리 (서쪽 · 북쪽. 동쪽 · 남쪽은 대칭) ----------
const GW = { z0: -8.4, z1: -6.6 }; // 비계 타워에서 2층으로 건너오는 다리
edge('x', -BX, 1, F, [['B', -9.2, GW.z0], ['W', GW.z1, -5], ['W', -4.4, -1.6], ['O', -1.6, 1.4], ['B', 1.4, 4.4], ['W', 5, 9.2]]);
edge('z', -BZ, 1, F, [['W', -14.2, -9.6], ['B', -9.6, -6.5], ['B', -5.9, -1.5], ['O', -1.5, 2], ['W', 2, 5.9], ['B', 6.5, 14.2]]);
edge('x', -BX, 1, 2 * F, [['W', -9.2, -5], ['O', -4.4, -1.6], ['W', -1.6, 2.2], ['B', 2.2, 4.4], ['W', 5, 9.2]]);
edge('z', -BZ, 1, 2 * F, [['B', -14.2, -9.6], ['W', -9.6, -6.5], ['W', -5.9, -3], ['O', -3, 0.4], ['W', 0.4, 5.9], ['B', 6.5, 10.5], ['W', 10.5, 14.2]]);

// ---------- 건물 안 엄폐물 ----------
// 1층: 벽돌 더미, 관, 반쯤 쌓은 벽 (가운데는 현장 사무실 컨테이너)
put(-3, 3, -1.25, 1.25, 0, 2.6, 'office');
block(-11.6, -3.4, 1.6, 1.2, 0, 1.15, 'brick');
span(-10.8, -7.4, -8.2, -6.4, 0, 1.5, 'pipes');
span(-9.4, -9.1, 1.6, 5.2, 0, 2.2, 'cmu');
block(-3.4, 6.6, 1.2, 1.6, 0, 1.15, 'bags');
block(-1.2, -5.8, 2.6, 0.9, 0, 0.75, 'rebar');
// 2층: 거점(가운데) 엄폐물, 반쯤 쌓은 벽
block(-3.3, -1.7, 1.3, 1.1, F, 1.15, 'brick');
block(-2.2, 2.6, 1.6, 0.9, F, 1.1, 'bags');
span(-12.8, -9.4, 3.4, 3.65, F, 2.1, 'cmu');
block(-9.6, -4.6, 1.2, 1.2, F, 1.15, 'spool');
// 3층: 물탱크(높은 엄폐) + 벽돌 + 낮은 철근
block(-10, 4.2, 2, 1.6, 2 * F, 1.9, 'tank');
block(-9.6, -2.6, 1.6, 1.1, 2 * F, 1.15, 'brick');
block(-2.4, 6.4, 1.1, 1.5, 2 * F, 1.15, 'bags');

// ---------- 비계 타워 (블루: 북서) ----------
const T = { x0: -30, x1: -20, z0: -14, z1: -6 }, TN = { x0: -30, x1: -26.4 }; // 2층 발판, 3층 높이 저격대
const TS = { x0: -30, x1: -27.4 };                                             // 땅 → 발판 계단 (남쪽에서 북쪽으로)
const TU = { z0: -14, z1: -11.6 };                                             // 발판 → 저격대 계단 (동쪽에서 서쪽으로. 계단 앞에 1.4m는 비어 있어야 들어서기 편함)
const PL = 0.18;                                                               // 비계 발판 두께
span(T.x0, T.x1, T.z0, T.z1, F - PL, PL, 'plank');
span(TN.x0, TN.x1, T.z0, T.z1, 2 * F - PL, PL, 'plank');
for (const x of [T.x0 + 0.06, TN.x1 + 0.05, T.x1 - 0.06]) for (const z of [T.z0 + 0.06, T.z1 - 0.06]) block(x, z, 0.12, 0.12, 0, x < T.x1 - 1 ? 2 * F - PL : F - PL, 'pole', { bars: true });
stair('z', T.z1 + FLIGHT, -1, TS.x0, TS.x1, 0);
stair('x', TN.x1 + FLIGHT, -1, TU.z0, TU.z1, F, 'b');
edge('x', T.x0, 1, F, [['B', T.z0, T.z1]]);
edge('z', T.z0, 1, F, [['B', T.x0, T.x1]]);
edge('x', T.x1, -1, F, [['W', -11.4, GW.z0], ['B', -14, -11.4]]);
edge('z', T.z1, -1, F, [['W', TS.x1, -24.6], ['O', -24.6, -22.4], ['B', -22.4, T.x1]]);
edge('x', T.x0, 1, 2 * F, [['B', T.z0, T.z1]]);
edge('z', T.z0, 1, 2 * F, [['B', T.x0, TN.x1]]);
edge('x', TN.x1, -1, 2 * F, [['W', TU.z1, -8.4], ['O', -8.4, T.z1]]);
edge('z', T.z1, -1, 2 * F, [['W', T.x0, -27.2], ['B', -27.2, TN.x1]]);
block(-21.3, -10.4, 1.2, 1, F, 1.1, 'crate');
block(-28.2, -9.2, 1.2, 1, 2 * F, 1.1, 'crate');
// 건너가는 다리 (5m): 북쪽은 난간, 남쪽 가운데는 뛰어내리는 곳
span(T.x1, -BX, GW.z0, GW.z1, F - PL, PL, 'plank');
edge('z', GW.z0, 1, F, [['B', T.x1, -BX]]);
edge('z', GW.z1, -1, F, [['B', T.x1, -18.6], ['O', -18.6, -16.4], ['B', -16.4, -BX]]);

// ---------- 바깥 마당 ----------
// 블루 시작 자리 앞 가림막 (3층에서 시작 자리가 안 보이게)
span(-32.7, -32.4, -5.5, 5.5, 0, 3.6, 'hoard');
span(-34, -30, 8, 10.6, 0, 2.6, 'container', { color: '#2f6fae' });
// 남서: 컨테이너 + 흙 경사로 (걸어서 컨테이너 위 2.6m까지)
span(-27, -21, 14.6, 17.2, 0, 2.6, 'container', { color: '#c8553d' });
for (let i = 1; i <= 6; i++) span(-21 + (6 - i) * 0.9, -21 + (7 - i) * 0.9, 14.2, 17.6, 0, i * 0.4, 'dirt', { d: 1 });
half.deco.push({ t: 'mound', x0: -21, x1: -15.6, z0: 14.2, z1: 17.6, h: 2.4 });
span(-34.6, -31, 13.6, 16.1, 0, 2.3, 'digger');
span(-12.6, -10, 13.2, 18, 0, 2.6, 'container', { color: '#d9a441' });
span(-6.4, -0.2, 16.2, 18.8, 0, 2.7, 'truck');
span(-19.4, -18.8, 2.4, 5.6, 0, 0.95, 'jersey');
span(-20.4, -17.2, 9.2, 9.8, 0, 0.95, 'jersey');
span(-19.4, -18.8, -3.4, -0.2, 0, 0.95, 'jersey');
span(-25.4, -23.2, 3.2, 7.4, 0, 1.5, 'pipes');
block(-23.4, -2.2, 1.6, 1.2, 0, 1.15, 'brick');
block(-3.5, 13.2, 2.8, 0.9, 0, 0.75, 'rebar');
block(-7.9, 14, 1.2, 1.2, 0, 1.15, 'spool');
// 북서(타워 뒤): 간이 화장실, 모래주머니, 관
span(-18.6, -17.3, -18.2, -16.9, 0, 2.3, 'toilet');
span(-17, -15.7, -18.2, -16.9, 0, 2.3, 'toilet');
span(-14.6, -11.2, -14.8, -12.8, 0, 1.5, 'pipes');
block(-25, -17.2, 3, 0.9, 0, 0.95, 'jersey');
block(-33.2, -12, 1.6, 1.2, 0, 1.15, 'brick');
bush(-33.7, -18.7, 1.7); bush(-33.8, 19, 1.6); bush(-21.4, -19.1, 1.5); bush(-14.8, 19.2, 1.5); bush(-28.4, 19.3, 1.4);

// ---------- 뒤집어서 합치기 ----------
const mir = (o) => { const q = Object.assign({}, o, { x: r3(-o.x), z: r3(-o.z) }); if (q.d !== undefined) q.d ^= 1; return q; };
const mirD = (o) => {
  if (o.t === 'stair') return Object.assign({}, o, { at: r3(-o.at), dir: -o.dir, w0: -o.w1, w1: -o.w0, rails: [...o.rails].map((c) => (c === 'a' ? 'b' : 'a')).join('') });
  return Object.assign({}, o, { x0: r3(-o.x1), x1: r3(-o.x0), z0: r3(-o.z1), z1: r3(-o.z0) }, o.t === 'mound' ? { flip: true } : {});
};
const CTM = { '#2f6fae': '#c0392b', '#c8553d': '#3f8f6b', '#d9a441': '#7d8fa3' }; // 대칭 컨테이너는 색을 다르게 (어느 쪽인지 알아보게)
const boxes = [...whole, ...half.boxes, ...half.boxes.map(mir).map((b) => (b.color ? Object.assign(b, { color: CTM[b.color] || b.color }) : b))];
const bushes = [...half.bushes, ...half.bushes.map((b) => ({ x: -b.x, z: -b.z, r: b.r }))];
const deco = [...half.deco, ...half.deco.map(mirD)];
const both2 = (list) => list.concat(list.map((s) => Object.assign({}, s, { x: -s.x, z: -s.z })));

const map = {
  name: 'highrise', label: '고층 공사장', w: W, d: D, wallH: 3.2, playerR: 0.4, eye: 1.6, theme: 'highrise',
  floors: [0, F, 2 * F], // 층마다 바닥 높이 (이 값이 있으면 봇 길 찾기 · 층 표시가 여러 층으로 움직임)
  boxes, bushes, trees: [], river: null, decks: [], holes: [],
  site: { x0: -5, x1: 5, z0: -4, z1: 4, y: F }, rpgAt: { x: 0, z: 0, y: F },
  flags: { blue: { x: -23.6, z: -8.6, y: F }, red: { x: 23.6, z: 8.6, y: F } },
  spawns: {
    blue: [{ x: -34.4, z: -4 }, { x: -34.4, z: 4 }, { x: -34.2, z: 0 }],
    red: [{ x: 34.4, z: 4 }, { x: 34.4, z: -4 }, { x: 34.2, z: 0 }],
    all: both2([{ x: -33.6, z: -15.2 }, { x: -28.4, z: 12.4 }, { x: -8.4, z: 19 }, { x: -22.4, z: -7.8, y: F }, { x: -13, z: -3.6, y: F }]),
  },
  deco,
};

// maps.json에 넣기: 글자 그대로 끼워 넣어서 다른 맵은 바뀌지 않게
let text = fs.readFileSync(FILE, 'utf8');
const KEY = '"highrise":';
const at = text.indexOf(KEY);
if (at >= 0) { // 예전 highrise 지우기 (괄호 짝 맞춰서 끝 찾기)
  let i = at + KEY.length, depth = 0, inStr = false;
  for (; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}') { depth--; if (!depth) { i++; break; } }
  }
  if (text[i] === ',') i++;
  text = text.slice(0, at) + text.slice(i);
}
const BR = '"br":{';
if (text.indexOf(BR) < 0) throw new Error('maps.json에서 배틀로얄 맵을 못 찾음');
text = text.replace(BR, KEY + JSON.stringify(map) + ',' + BR);
JSON.parse(text); // 깨지지 않았는지
fs.writeFileSync(FILE, text);
console.log(`highrise: 상자 ${boxes.length} · 덤불 ${bushes.length} · 장식 ${deco.length} → ${FILE}`);
