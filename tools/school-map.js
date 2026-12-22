// 3층 학교 맵(maps.json의 "school")을 만드는 스크립트. 고층 공사장에 이어 여러 층이 있는 두 번째 맵이에요.
// 맵을 고칠 때는 아래 숫자를 바꾸고 `node tools/school-map.js`를 돌리면 maps.json의 school만 새로 써요.
// (다른 맵 글자는 한 글자도 안 건드림. 배틀로얄 맵 앞에 들어감) 돌리고 나면 `node tools/floorcheck.js school`로 층마다 오갈 수 있는지 확인하세요.
//
// 모양: 32 × 24m 학교 건물(3층 + 지붕) 하나와 그 둘레의 운동장.
//  · 가운데 홀(아트리움)이 1층부터 유리 지붕까지 뚫려 있고, 계단 넷과 2층 다리가 그 안을 가로지름 → 층끼리 서로 보이고 쏠 수 있음
//  · 바깥벽은 기둥과 낮은 창턱뿐이고 나머지는 모두 활짝 연 창문. 교실과 복도 사이도 창문
//  · 건물 밖: 서쪽 · 동쪽은 정문 마당(통학 버스 뒤에서 시작) + 2층 테라스, 남쪽 · 북쪽은 운동장(축구 골대 + 농구 코트)
// 맵 전체가 가운데를 기준으로 점대칭(x,z → -x,-z)이라 두 팀 조건이 같아요. 그래서 블루 쪽 절반만 적고 나머지는 뒤집어서 만듦.
//
// 지킨 규칙 (고칠 때도 지켜 주세요)
//  · 층 높이 3.6m = 계단 12칸 × 0.3m. 0.45m까지는 저절로 올라서고(폰 STEP), 머리 위는 1.7m 이상 비어야 지나감
//  · 사람이 지나갈 틈은 1.0m 이상, 계단 앞은 1.4m 이상 비움
//  · 창턱(0.85m)은 몸을 반쯤 가려 주는 엄폐물. 창 위쪽 유리띠(2.8m부터)와 벽은 막히고, 그 사이는 뚫려 있어서 쏠 수 있음
//  · 층마다 올라오는 길이 넷 이상이고, 초록 비상구 표시가 있는 창(O)으로는 뛰어내릴 수 있음
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'public', 'maps.json');
const r3 = (v) => Math.round(v * 1000) / 1000;

const W = 72, D = 46;
const F = 3.6, SLAB = 0.3, CEIL = F - SLAB; // 층 높이, 바닥판 두께, 천장 높이
const RISE = 0.3, RUN = 0.45, N = 12;       // 계단 한 칸 높이 · 깊이, 한 층에 칸 수 (마지막 칸 = 바닥판)
const FLIGHT = (N - 1) * RUN;               // 계단 하나의 길이 (4.95m)
const BX = 16, BZ = 12, WT = 0.25;          // 건물: x ±16, z ±12, 바깥벽 두께
const CZ = 6.6;                             // 복도와 교실 사이 벽 (복도는 홀 가장자리 4.2 ~ 6.6)
const BR = 1.5, VX = BR + FLIGHT, VZ = 4.2; // 홀 구멍: x ±6.45, z ±4.2. 2층에서는 가운데 다리(x ±1.5)가 건너감
const SW = 1.9;                             // 홀 계단의 안쪽 가장자리 (계단은 z 1.9 ~ 4.2)
const SILL = 0.85, CSILL = 1.05, TRANS = 2.8, HEAD = 2.6, RAIL_H = 1.05; // 창턱, 복도 창턱, 유리띠 시작, 복도 문 위 벽 시작, 난간

// ---------- 반쪽(블루, 서쪽)에 그리는 도구 ----------
const half = { boxes: [], bushes: [], deco: [], rooms: [] };
const span = (x0, x1, z0, z1, y0, h, kind, extra) => { half.boxes.push(Object.assign({ x: r3((x0 + x1) / 2), z: r3((z0 + z1) / 2), sx: r3(x1 - x0), sz: r3(z1 - z0), h: r3(h), y0: r3(y0), kind }, extra)); };
const block = (x, z, sx, sz, y0, h, kind, extra) => span(x - sx / 2, x + sx / 2, z - sz / 2, z + sz / 2, y0, h, kind, extra);
const bush = (x, z, r) => half.bushes.push({ x, z, r });
// 두께가 t인 벽 한 줄: ax 'x' = x가 고정된 남북 방향 줄, at = 바깥 면, inward = 건물 안쪽 방향(+1/-1)
const strip = (ax, at, inward, t, a, b, y0, h, kind, extra) => { const c0 = Math.min(at, at + inward * t), c1 = Math.max(at, at + inward * t); if (ax === 'x') span(c0, c1, a, b, y0, h, kind, extra); else span(a, b, c0, c1, y0, h, kind, extra); };
// 바깥벽 한 면의 한 층. segs = [종류, 시작, 끝]
//  S 창문(창턱 + 뚫린 창) · B 바닥까지 오는 창(가는 난간: 몸만 막음) · D 문(지나감) · O 뛰어내리는 비상구 창 · P 기둥
function facade(ax, at, inward, k, segs) {
  const y = k * F;
  for (const [t, a, b] of segs) {
    if (t === 'P') { strip(ax, at, inward, 0.42, a, b, y, CEIL, 'pier'); continue; }
    if (t === 'S') strip(ax, at, inward, WT, a, b, y, SILL, 'sill');
    if (t === 'B') strip(ax, at + inward * 0.06, inward, 0.08, a, b, y, RAIL_H, 'rail', { bars: true });
    half.deco.push({ t: 'win', s: t, ax, at, in: inward, a, b, y });
  }
}
// 복도 벽 한 줄. C 복도 창문 · D 문 · W 꽉 막힌 벽 · P 기둥
function inner(ax, at, k, segs) {
  const y = k * F, T = 0.2;
  for (const [t, a, b] of segs) {
    if (t === 'P') { if (ax === 'x') span(at - 0.2, at + 0.2, a, b, y, CEIL, 'ipier'); else span(a, b, at - 0.2, at + 0.2, y, CEIL, 'ipier'); continue; }
    if (t === 'W') { strip(ax, at - T / 2, 1, T, a, b, y, CEIL, 'iwall'); continue; }
    if (t === 'C') strip(ax, at - T / 2, 1, T, a, b, y, CSILL, 'isill');
    strip(ax, at - T / 2, 1, T, a, b, y + HEAD, CEIL - HEAD, 'ihead');
    half.deco.push({ t: 'iwin', s: t, ax, at, a, b, y });
  }
}
// 난간 한 줄 (홀 가장자리 · 테라스). W 흰 판 난간(엄폐, 탄환 막음) · B 가는 난간(몸만 막음) · O 뛰어내리는 곳
function edge(ax, at, inward, y, segs) {
  for (const [k, a, b] of segs) {
    if (k === 'O') { const c0 = r3(Math.min(at, at + inward * 0.5)), c1 = r3(Math.max(at, at + inward * 0.5)); half.deco.push(ax === 'x' ? { t: 'exit', ax, x0: c0, x1: c1, z0: a, z1: b, y, out: -inward } : { t: 'exit', ax, x0: a, x1: b, z0: c0, z1: c1, y, out: -inward }); continue; }
    strip(ax, at, inward, k === 'W' ? 0.14 : 0.08, a, b, y, RAIL_H, k === 'W' ? 'para' : 'rail', k === 'B' ? { bars: true } : undefined);
  }
}
// 계단: 아래 끝 at에서 dir(+1/-1) 쪽으로 올라감. ax 'x'면 x 방향으로, 너비는 [w0, w1]. rails: 난간을 붙일 쪽 ('a' = w0 쪽, 'b' = w1 쪽)
function stair(ax, at, dir, w0, w1, y, rails = 'ab', out) {
  for (let i = 1; i < N; i++) {
    const a = at + dir * (i - 1) * RUN, b = at + dir * i * RUN, lo = Math.min(a, b), hi = Math.max(a, b), top = y + i * RISE, d = (ax === 'x' ? 0 : 2) + (dir > 0 ? 0 : 1);
    if (ax === 'x') span(lo, hi, w0, w1, top - RISE, RISE, out ? 'ostep' : 'step', { d }); else span(w0, w1, lo, hi, top - RISE, RISE, out ? 'ostep' : 'step', { d });
  }
  for (let i = 1; i < N; i += 3) { // 난간: 세 칸마다 한 토막 (몸만 막음)
    const e = Math.min(N - 1, i + 2), a = at + dir * (i - 1) * RUN, b = at + dir * e * RUN, lo = Math.min(a, b), hi = Math.max(a, b), y0 = y + i * RISE, h = RAIL_H + (e - i) * RISE;
    for (const s of rails) {
      const p0 = s === 'a' ? w0 : w1 - 0.08, p1 = p0 + 0.08;
      if (ax === 'x') span(lo, hi, p0, p1, y0, h, 'srail', { bars: true }); else span(p0, p1, lo, hi, y0, h, 'srail', { bars: true });
    }
  }
  half.deco.push({ t: 'stair', ax, at: r3(at), dir, w0, w1, y, rails, out: out ? 1 : 0 });
}

// ---------- 바닥판과 지붕 (구멍을 뺀 나머지를 네모로 쪼갬. 구멍은 양쪽 모두 적음) ----------
const mirR = (q) => [-q[1], -q[0], -q[3], -q[2]];
const both = (list) => list.concat(list.map(mirR));
const LA = [-11.75, -9.55], LB = [-9.15, -6.95]; // 북서 계단실: 창가 쪽 줄(1 → 2층, 서쪽으로 올라감)과 복도 쪽 줄(2 → 3층, 동쪽으로 올라감)
const S0 = -9.4, S1 = r3(S0 - FLIGHT);           // 계단실 계단의 동쪽 끝 · 서쪽 끝
const VOID = [-VX, VX, -VZ, VZ];
const HOLE2 = both([[-VX, -BR, -VZ, VZ], [S1, S0 - RUN, LA[0], LA[1]]]); // 2층: 홀(다리 양쪽) + 계단 자리(내려올 때 머리가 안 걸리게 첫 칸 뒤부터)
const HOLE3 = both([[S1 + RUN, S0, LB[0], LB[1]]]).concat([VOID]);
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
for (const q of slab(-BX, BX, -BZ, BZ, HOLE2)) put(...q, F - SLAB, SLAB, 'slab');
for (const q of slab(-BX, BX, -BZ, BZ, HOLE3)) put(...q, 2 * F - SLAB, SLAB, 'slab');
for (const q of slab(-BX, BX, -BZ, BZ, [VOID])) put(...q, 3 * F - SLAB, SLAB, 'roof'); // 지붕: 홀 위는 유리 (탄환은 지나감, 위에는 아무도 못 감)

// ---------- 바깥벽: 서쪽 면 · 남쪽 면 (동쪽 · 북쪽은 대칭) ----------
const P = (c) => ['P', c - 0.2, c + 0.2];
const corner = ['P', -BZ, -BZ + 0.42];
const west = (mid, last) => [corner, ['S', -11.58, -6.8], P(-CZ), ['S', -6.4, -2.8], P(-2.6), ...mid, P(2.6), ['S', 2.8, 6.4], P(CZ), ...last, ['P', BZ - 0.42, BZ]];
facade('x', -BX, 1, 0, west([['D', -2.4, 2.4]], [['S', 6.8, 8.3], ['D', 8.3, 9.9], ['S', 9.9, 11.58]]));
facade('x', -BX, 1, 1, west([['D', -2.4, 2.4]], [['S', 6.8, 11.58]]));
facade('x', -BX, 1, 2, west([['B', -2.4, 0.6], ['O', 0.6, 2.4]], [['S', 6.8, 11.58]]));
const bay = (i) => [-16 + i * 4 + (i ? 0.2 : 0.42), -12 + i * 4 - (i === 7 ? 0.42 : 0.2)]; // 남쪽 면의 창 칸 0(서쪽 끝) ~ 7(동쪽 끝)
const south = (list) => list.flatMap((s, i) => { const [a, b] = bay(i), l = typeof s === 'string' ? [[s, a, b]] : s.map(([t, p, q]) => [t, p === null ? a : p, q === null ? b : q]); return i < 7 ? [...l, P(-12 + i * 4)] : l; });
facade('z', BZ, -1, 0, south(['S', 'S', 'S', 'S', 'D', 'S', 'S', [['S', null, 13.9], ['D', 13.9, null]]]));
facade('z', BZ, -1, 1, south(['S', 'S', [['S', null, -5.9], ['O', -5.9, null]], 'B', 'S', 'B', 'S', 'S']));
facade('z', BZ, -1, 2, south(['S', 'S', 'S', 'S', [['O', null, 1.7], ['B', 1.7, null]], 'S', 'S', 'S']));
// 창 위쪽 유리띠: 한 면을 통째로 한 장 (문이 있는 1층은 문 위도 지나감)
for (let k = 0; k < 3; k++) {
  strip('x', -BX + 0.08, 1, 0.08, -BZ + 0.42, BZ - 0.42, k * F + TRANS, CEIL - TRANS, 'transom');
  strip('z', BZ - 0.08, -1, 0.08, -BX + 0.42, BX - 0.42, k * F + TRANS, CEIL - TRANS, 'transom');
}

// ---------- 안쪽 벽: 남서 교실 (북동 교실은 대칭). 라운지와 계단실은 복도 쪽으로 트여 있음 ----------
const room = (k, d0, d1) => inner('z', CZ, k, [['D', -15.5, d0], ['C', d0, -12.2], P(-12), ['C', -11.8, -8.2], P(-8), ['C', -7.8, d1], ['D', d1, -4.3], P(-4)]);
for (let k = 0; k < 3; k++) {
  room(k, -14, -5.8);
  for (const c of [0, 4, 8, 12]) inner('z', CZ, k, [P(c)]); // 복도 기둥
}
inner('x', -4, 0, [['W', 6.8, 8.5], ['D', 8.5, 10.1], ['W', 10.1, 11.75]]); // 급식실 → 로비 문
inner('x', -4, 1, [['W', 6.8, 11.75]]);                                      // 교실: 칠판 벽
inner('x', -4, 2, [['W', 6.8, 9.3], ['D', 9.3, 10.9], ['W', 10.9, 11.75]]); // 도서관 → 음악실 문

// ---------- 계단과 난간 ----------
stair('x', -VX, 1, SW, VZ, 0);               // 홀: 1층 서쪽 → 2층 다리
stair('x', -BR, -1, -VZ, -SW, F);           // 홀: 2층 다리 → 3층 서쪽
stair('x', S0, -1, LA[0], LA[1], 0);         // 북서 계단실: 1 → 2층 (창가)
stair('x', S1, 1, LB[0], LB[1], F);          //              2 → 3층 (복도 쪽)
// 2층 난간
edge('x', -BR, 1, F, [['W', -SW, 0.2], ['O', 0.2, SW]]);                                // 다리 서쪽
edge('x', -VX, -1, F, [['B', -VZ, -2.4], ['W', -2.4, -0.2], ['O', -0.2, 1.4], ['B', 1.4, VZ]]); // 홀 서쪽 가장자리
edge('z', VZ, 1, F, [['W', -VX, -4.4], ['B', -4.4, -BR], ['B', BR, 4.2], ['W', 4.2, VX]]); // 홀 남쪽 가장자리
edge('z', LA[1], 1, F, [['B', S1, S0 - RUN]]); edge('x', S0 - RUN, 1, F, [['B', LA[0], LA[1]]]);
// 3층 난간
edge('x', -VX, -1, 2 * F, [['W', -SW, -0.2], ['O', -0.2, 1.3], ['B', 1.3, VZ]]);
edge('z', VZ, 1, 2 * F, [['W', -VX, -4.6], ['B', -4.6, -1.4], ['O', -1.4, 0.2], ['W', 0.2, BR], ['B', BR, 4.6], ['W', 4.6, VX]]);
edge('z', LB[0], -1, 2 * F, [['B', S1 + RUN, S0]]); edge('z', LB[1], 1, 2 * F, [['B', S1 + RUN, S0]]); edge('x', S1 + RUN, -1, 2 * F, [['B', LB[0], LB[1]]]);

// ---------- 2층 테라스 (블루: 서쪽 정문 위). 땅에서 바깥 계단으로, 안에서는 2층 복도 문으로 ----------
const T = { x0: -22, x1: -BX, z0: -4.6, z1: 4.6 }, TS = { x0: -21.9, x1: -19.5 };
span(T.x0, T.x1, T.z0, T.z1, F - 0.22, 0.22, 'plank');
for (const [x, z] of [[-21.7, -4.3], [-21.7, 0], [-21.7, 4.3]]) block(x, z, 0.32, 0.32, 0, F - 0.22, 'post');
stair('z', T.z1 + FLIGHT, -1, TS.x0, TS.x1, 0, 'ab', true);
edge('x', T.x0, 1, F, [['W', T.z0, -2.2], ['B', -2.2, 0.4], ['O', 0.4, 2], ['W', 2, T.z1]]);
edge('z', T.z0, 1, F, [['B', T.x0, -18.8], ['O', -18.8, -17], ['B', -17, T.x1]]);
edge('z', T.z1, -1, F, [['W', TS.x1, T.x1]]);
block(-18.9, 0.1, 0.8, 2.2, F, 1.05, 'oplanter');
block(-17.2, -3.5, 1.7, 0.7, F, 0.8, 'obench');

// ---------- 건물 안 물건 ----------
// 1층: 신발장 · 안내 데스크 · 트로피 진열장(거점 엄폐) · 급식실 · 로비
span(-12.9, -12.4, 3.0, 5.1, 0, 1.9, 'shoes'); span(-12.9, -12.4, -5.1, -3.0, 0, 1.9, 'shoes');
block(-9.4, -0.2, 0.9, 2.4, 0, 1.1, 'desk1');
span(-2.95, -2.25, -1.9, 0.1, 0, 2.0, 'trophy');
block(1.0, 3.0, 1.6, 0.9, 0, 1.0, 'iplanter');
block(-11.6, -7.4, 1.9, 0.6, 0, 0.8, 'ibench');
for (const x of [-11.7, -8.2]) for (const z of [8.35, 10.85]) block(x, z, 2.4, 1.1, 0, 0.78, 'mtable');
span(-6.0, -4.4, 10.95, 11.7, 0, 1.1, 'counter');
span(-3.8, -3.0, 6.95, 8.35, 0, 1.9, 'vend');
span(4.9, 7.1, 6.5, 6.7, 0, 2.0, 'notice');
block(6.1, 9.6, 1.0, 2.0, 0, 0.8, 'sofa');
block(-2.0, 10.8, 1.9, 0.7, 0, 1.0, 'iplanter');
// 2층: 사물함 홀 · 교실 · 휴게 라운지
block(-11.4, -3.2, 3.0, 0.6, F, 1.9, 'lockers'); block(-11.4, 3.2, 3.0, 0.6, F, 1.9, 'lockers');
block(-9.6, 0.2, 1.3, 1.3, F, 0.78, 'rtable');
for (const x of [-13.7, -11.6, -9.5]) for (const z of [8.5, 10.75]) block(x, z, 1.0, 1.3, F, 0.75, 'desk');
block(-6.7, 9.4, 0.6, 1.1, F, 1.1, 'podium');
block(-1.7, 9.8, 2.0, 0.9, F, 0.8, 'sofa');
block(2.2, 8.7, 2.4, 0.5, F, 1.1, 'lowshelf');
span(4.9, 7.1, 6.5, 6.7, F, 2.0, 'notice');
block(6.2, 10.1, 0.9, 1.9, F, 0.8, 'sofa');
// 3층: 동아리 홀(탁구대) · 도서관 · 음악실
block(-11.2, 0, 2.7, 1.5, 2 * F, 0.78, 'pingpong');
span(-10.4, -9.8, -5.0, -2.6, 2 * F, 1.9, 'lockers'); span(-13.5, -12.9, 2.5, 4.9, 2 * F, 1.9, 'lockers');
for (const x of [-13.6, -11.4, -9.2]) block(x, 9.2, 0.5, 2.6, 2 * F, 1.95, 'shelf');
block(-6.7, 9.4, 1.1, 2.0, 2 * F, 0.78, 'ltable');
block(-1.5, 9.4, 1.6, 2.0, 2 * F, 1.0, 'piano');
block(3.0, 8.0, 1.3, 0.6, 2 * F, 1.05, 'amp');
span(4.9, 7.1, 6.5, 6.7, 2 * F, 2.0, 'notice');
block(6.2, 10.2, 1.7, 1.1, 2 * F, 0.95, 'drum');

// ---------- 바깥 ----------
// 서쪽 정문 마당: 통학 버스가 시작 자리를 가려 줌 (3층 창문에서 시작 자리가 안 보이게)
span(-30.8, -28.3, -5.1, 5.1, 0, 2.9, 'bus');
span(-25.7, -24.7, -1.8, 1.8, 0, 0.95, 'bed');
span(-26.2, -23.6, -9.8, -8.8, 0, 0.95, 'bed');
block(-25.6, 7.2, 1.5, 1.5, 0, 2.6, 'statue');
block(-18.4, -9.2, 2.6, 1.0, 0, 1.25, 'bins');
block(-31.6, 9.4, 0.6, 0.6, 0, 3.2, 'trunk'); block(-31.6, -8.4, 0.6, 0.6, 0, 3.2, 'trunk');
span(-35.2, -33.4, -15.0, -10.8, 0, 1.45, 'car', { c: 0 }); span(-30.6, -28.8, -15.8, -11.6, 0, 1.45, 'car', { c: 1 });
bush(-34, 9.6, 1.4); bush(-21.6, -12.3, 1.3);
// 남서: 축구장 (골대는 몸만 막고 탄환은 그물 사이로 지나감)
span(-34.5, -34.42, 16, 20, 0, 2.2, 'net', { bars: true });
span(-34.5, -33, 15.92, 16, 0, 2.2, 'net', { bars: true }); span(-34.5, -33, 20, 20.08, 0, 2.2, 'net', { bars: true });
block(-27.6, 15.2, 2.4, 1.5, 0, 1.1, 'mats');
block(-22.6, 18.6, 0.8, 1.7, 0, 1.15, 'vault');
block(-27.4, 20.6, 1.6, 0.8, 0, 1.0, 'balls');
span(-15.6, -11.4, 19.9, 22.7, 0, 2.6, 'shed');
span(-19.3, -19.0, 13.2, 17.0, 0, 2.4, 'mural', { c: 0 });   // 벽화 담: 운동장 끝에서 끝까지 한 번에 보이지 않게
block(-15.6, 16.0, 2.6, 0.7, 0, 0.8, 'obench');
span(-9.6, -7.2, 15.4, 17.8, 0, 2.4, 'jungle', { bars: true });
bush(-19.4, 21.4, 1.5); bush(-33.9, 13.1, 1.2);
// 남쪽 가운데: 운동장 스탠드 (0.4m씩 세 단, 걸어서 올라감)
span(-5, 5, 20.3, 21.2, 0, 0.4, 'stand'); span(-5, 5, 21.2, 22.1, 0, 0.8, 'stand'); span(-5, 5, 22.1, 23, 0, 1.2, 'stand');
block(-3.4, 15.4, 2.4, 0.9, 0, 0.95, 'bed');
block(4.6, 17.0, 0.9, 2.4, 0, 0.95, 'bed');
// 남동: 농구 코트 (북서는 대칭)
block(29.4, 17.6, 0.36, 0.36, 0, 3.3, 'hoop');
span(27.92, 28, 16.7, 18.5, 2.75, 1.15, 'bboard');
block(23.4, 15.2, 1.2, 0.8, 0, 1.0, 'balls');
block(17.4, 19.6, 1.6, 1.6, 0, 0.8, 'ptable');
span(10.5, 10.8, 15.2, 19.4, 0, 2.4, 'mural', { c: 1 });
block(14.0, 16.4, 1.6, 1.6, 0, 0.8, 'ptable');
block(22.4, 20.4, 2.4, 1.5, 0, 1.1, 'mats');
block(8.2, 21.0, 0.6, 0.6, 0, 3.2, 'trunk');
bush(12.6, 21.4, 1.5);

// ---------- 방 이름 (폰 왼쪽 위에 층과 함께 보임. 작은 방부터 찾음) [이름, 대칭 쪽 이름, x0, x1, z0, z1, 층] ----------
const R = (a, b, x0, x1, z0, z1, k) => half.rooms.push([a, b, x0, x1, z0, z1, k]);
R('급식실', '매점', -16, -4, CZ, 12, 0); R('2-1 교실', '2-2 교실', -16, -4, CZ, 12, 1); R('도서관', '과학실', -16, -4, CZ, 12, 2);
R('남쪽 로비', '북쪽 로비', -4, 8, CZ, 12, 0); R('휴게 라운지', '자습 라운지', -4, 8, CZ, 12, 1); R('음악실', '미술실', -4, 8, CZ, 12, 2);
for (let k = 0; k < 3; k++) R('북서 계단', '남동 계단', -16, -8, -12, -CZ, k);
R('블루 현관', '레드 현관', -16, -VX, -CZ, CZ, 0); R('사물함 홀', '사물함 홀', -16, -VX, -CZ, CZ, 1); R('동아리 홀', '동아리 홀', -16, -VX, -CZ, CZ, 2);
R('블루 테라스', '레드 테라스', T.x0, T.x1, T.z0, T.z1, 1);

// ---------- 뒤집어서 합치기 ----------
const mir = (o) => { const q = Object.assign({}, o, { x: r3(-o.x), z: r3(-o.z) }); if (q.d !== undefined) q.d ^= 1; if (q.c !== undefined) q.c += 2; return q; };
const mirD = (o) => {
  if (o.t === 'stair') return Object.assign({}, o, { at: r3(-o.at), dir: -o.dir, w0: r3(-o.w1), w1: r3(-o.w0), rails: [...o.rails].map((c) => (c === 'a' ? 'b' : 'a')).join('') });
  if (o.t === 'win') return Object.assign({}, o, { at: -o.at, in: -o.in, a: r3(-o.b), b: r3(-o.a) });
  if (o.t === 'iwin') return Object.assign({}, o, { at: -o.at, a: r3(-o.b), b: r3(-o.a) });
  return Object.assign({}, o, { x0: r3(-o.x1), x1: r3(-o.x0), z0: r3(-o.z1), z1: r3(-o.z0), out: -o.out });
};
const boxes = [...whole, ...half.boxes, ...half.boxes.map(mir)];
const bushes = [...half.bushes, ...half.bushes.map((b) => ({ x: -b.x, z: -b.z, r: b.r }))];
// 큰 화면 지도의 바닥 색 (폰 바닥은 schooldeco.js가 따로 그림)
const area = (c, x0, x1, z0, z1) => ({ t: 'area', c, x0, x1, z0, z1 });
const areas = [
  area('#d6cfc3', -36, -16, -12.4, 12.4), area('#d6cfc3', 16, 36, -12.4, 12.4),
  area('#79bb62', -34.8, -10.8, 13.1, 22.9), area('#79bb62', 10.8, 34.8, -22.9, -13.1),
  area('#e58a4a', 12.9, 30.6, 13.1, 22.9), area('#e58a4a', -30.6, -12.9, -22.9, -13.1),
  area('#fbf4e4', -BX, BX, -BZ, BZ),
];
const deco = [...half.deco, ...half.deco.map(mirD), ...areas];
const rooms = [
  ...half.rooms.map(([a, , x0, x1, z0, z1, k]) => [a, r3(x0), r3(x1), r3(z0), r3(z1), k]),
  ...half.rooms.map(([, b, x0, x1, z0, z1, k]) => [b, r3(-x1), r3(-x0), r3(-z1), r3(-z0), k]),
  ['중앙 홀', -VX, VX, -VZ, VZ, 0], ['구름다리', -VX, VX, -VZ, VZ, 1], ['복도', -BX, BX, -BZ, BZ, 0], ['복도', -BX, BX, -BZ, BZ, 1], ['복도', -BX, BX, -BZ, BZ, 2],
];
const both2 = (list) => list.concat(list.map((s) => Object.assign({}, s, { x: -s.x, z: -s.z })));

const map = {
  name: 'school', label: '3층 학교', w: W, d: D, wallH: 2.4, playerR: 0.4, eye: 1.6, theme: 'school',
  floors: [0, F, 2 * F], // 층마다 바닥 높이 (이 값이 있으면 봇 길 찾기 · 층 표시가 여러 층으로 움직임)
  boxes, bushes, trees: [], river: null, decks: [], holes: [],
  site: { x0: -4.4, x1: 4.4, z0: -3.6, z1: 3.6 }, rpgAt: { x: 0, z: 0 },
  flags: { blue: { x: -20.2, z: -2.9, y: F }, red: { x: 20.2, z: 2.9, y: F } },
  spawns: {
    blue: [{ x: -34.2, z: -2.6 }, { x: -34.2, z: 2.6 }, { x: -34, z: 0 }],
    red: [{ x: 34.2, z: 2.6 }, { x: 34.2, z: -2.6 }, { x: 34, z: 0 }],
    all: both2([{ x: -32.6, z: -18.8 }, { x: -24.6, z: 21.4 }, { x: -6.2, z: 14 }, { x: -14.6, z: 0.4, y: F }, { x: -14.6, z: -5.4, y: 2 * F }]),
  },
  rooms, outName: '운동장', // 방 이름표 (없으면 층만 보임)
  deco,
};

// maps.json에 넣기: 글자 그대로 끼워 넣어서 다른 맵은 바뀌지 않게
let text = fs.readFileSync(FILE, 'utf8');
const KEY = '"school":';
const at = text.indexOf(KEY);
if (at >= 0) { // 예전 school 지우기 (괄호 짝 맞춰서 끝 찾기)
  let i = at + KEY.length, depth = 0, inStr = false;
  for (; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}') { depth--; if (!depth) { i++; break; } }
  }
  if (text[i] === ',') i++;
  text = text.slice(0, at) + text.slice(i);
}
const BRK = '"br":{';
if (text.indexOf(BRK) < 0) throw new Error('maps.json에서 배틀로얄 맵을 못 찾음');
text = text.replace(BRK, () => KEY + JSON.stringify(map) + ',' + BRK);
JSON.parse(text); // 깨지지 않았는지
fs.writeFileSync(FILE, text);
console.log(`school: 상자 ${boxes.length} · 덤불 ${bushes.length} · 장식 ${deco.length} → ${FILE}`);
