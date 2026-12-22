// 민사고 맵(maps.json의 "kmla")을 만드는 스크립트. 다산관(블루, -x) 대 충무관(레드, +x) + 그 사이 소나무 쉼터.
// 맵을 고칠 때는 아래 숫자를 바꾸고 `node tools/kmla-map.js`를 돌리면 maps.json의 kmla만 새로 써요.
// (다른 맵 글자는 한 글자도 안 건드림. 배틀로얄 맵 앞에 들어감) 돌리고 나면 `node tools/floorcheck.js kmla`로 층마다 오갈 수 있는지 확인하세요.
//
// 모양 (정우가 준 캠퍼스 3D에서 잰 비율을 절반쯤으로 줄이고, 복도와 계단은 게임에 맞게 넓힘)
//  · 실제로 두 건물은 똑같이 생긴 쌍둥이고 나란히 서서 옆면을 마주 봄 → 게임에서도 좌우 거울 대칭이라 두 팀 조건이 같음
//  · 지도 아래쪽(+z) = 실제 서쪽(운동장 · 연못 · 돌다리 쪽), 위쪽(-z) = 동쪽(주차장 · 굴뚝 쪽), 왼쪽 = 북쪽(다산관)
//  · 건물마다: 1층 로비 + Y자 계단 + 소강당, 2층 계단 구멍 둘레 복도 + 앞 테라스 + 안쪽 날개채 옥상, 3층 지붕 속 큰 방(합각 창이 상대 건물 합각 창과 마주 봄)
// 오른쪽(레드, 충무관) 절반만 적고 왼쪽은 뒤집어서(x → -x) 만듦.
//
// 지킨 규칙 (school-map.js와 같음)
//  · 층 높이 3.6m = 계단 12칸 × 0.3m. 0.45m까지는 저절로 올라섬. 머리 위는 1.7m 이상
//  · 문은 1.6m 이상, 사람이 지나갈 틈은 1.0m 이상, 계단 앞은 1.4m 이상 비움
//  · 1 → 2층 길이 건물마다 넷(가운데 계단 · 날개채 옥상으로 앞뒤 하나씩 · 바깥 끝 하나), 2 → 3층은 둘
const fs = require('fs');
const path = require('path');

const FILE = process.env.OUT || path.join(__dirname, '..', 'public', 'maps.json');
const r3 = (v) => Math.round(v * 1000) / 1000;

const W = 80, D = 44;
const F = 3.6, SLAB = 0.3, CEIL = F - SLAB;
const RISE = 0.3, RUN = 0.45, N = 12, FLIGHT = (N - 1) * RUN; // 계단 하나 = 4.95m
const CX = 24;                                   // 건물 가운데 x. 아래에서 u = x - CX (u < 0 이 마당 쪽)
const X0 = 13.5, X1 = 34.5, Z0 = -6.5, Z1 = 8, ZT = 5, ZA = 3.6; // 본체: x, 뒤 · 앞 벽, 2층 앞벽(그 앞은 테라스), 3층 앞벽(지붕이 처마까지 내려오게 조금 안으로)
const WX = 8, WZ0 = -2.5, WZ1 = 6.5;             // 날개채: 안쪽은 x 8 ~ 13.5, 바깥쪽은 34.5 ~ 40
const HX = 4.5, HZ = -15.5, HTOP = 4.8;          // 뒤채(소강당): u ±4.5, z -15.5 ~ -6.5
const RX = 4.8, RZ = -2.9;                       // 로비 옆벽(u ±4.8), 뒤 복도 벽(z -2.9)
const SX = 2.9, SM = 1.1, ZS1 = 1.2, ZL = ZS1 - 5 * RUN, ZS0 = -2.85; // Y자 계단: 반폭, 가운데 단 반폭, 앞 끝, 층계참 앞 끝, 뒤 끝
const AX = 1.9, AZ0 = 3.1;                       // 로비 위 뚫린 곳(아트리움): u ±1.9, z 3.1 ~ 2층 앞벽
const WT = 0.25, SILL = 0.85, CSILL = 1.05, TRANS = 2.8, HEAD = 2.6, RAIL_H = 1.05;

const half = { boxes: [], bushes: [], deco: [], rooms: [] };
const span = (x0, x1, z0, z1, y0, h, kind, extra) => { half.boxes.push(Object.assign({ x: r3((x0 + x1) / 2), z: r3((z0 + z1) / 2), sx: r3(x1 - x0), sz: r3(z1 - z0), h: r3(h), y0: r3(y0), kind }, extra)); };
const block = (x, z, sx, sz, y0, h, kind, extra) => span(x - sx / 2, x + sx / 2, z - sz / 2, z + sz / 2, y0, h, kind, extra);
const bush = (x, z, r) => half.bushes.push({ x, z, r });
const strip = (ax, at, inward, t, a, b, y0, h, kind, extra) => { const c0 = Math.min(at, at + inward * t), c1 = Math.max(at, at + inward * t); if (ax === 'x') span(c0, c1, a, b, y0, h, kind, extra); else span(a, b, c0, c1, y0, h, kind, extra); };
// 바깥벽 한 면의 한 층. S 창문(창턱) · B 바닥까지 오는 창(난간) · D 문 · O 뛰어내리는 창 · P 기둥 · W 막힌 벽. S · D · B · O 위에는 유리띠
function facade(ax, at, inward, y, segs, top = CEIL) {
  for (const [t, a, b] of segs) {
    if (t === 'P') { strip(ax, at, inward, 0.4, a, b, y, top, 'pier'); continue; }
    if (t === 'W') { strip(ax, at, inward, WT, a, b, y, top, 'wall'); half.deco.push({ t: 'win', s: 'W', ax, at, in: inward, a, b, y }); continue; }
    if (t === 'S') strip(ax, at, inward, WT, a, b, y, SILL, 'sill');
    if (t === 'B') strip(ax, at + inward * 0.06, inward, 0.08, a, b, y, RAIL_H, 'rail', { bars: true });
    strip(ax, at, inward, WT, a, b, y + (t === 'D' ? HEAD : TRANS), top - (t === 'D' ? HEAD : TRANS), 'transom');
    half.deco.push({ t: 'win', s: t, ax, at, in: inward, a, b, y });
  }
}
// 안쪽 벽 한 줄. C 창문 · D 문 · W 막힌 벽 · P 기둥
function inner(ax, at, y, segs) {
  const T = 0.2;
  for (const [t, a, b] of segs) {
    if (t === 'P') { if (ax === 'x') span(at - 0.2, at + 0.2, a, b, y, CEIL, 'ipier'); else span(a, b, at - 0.2, at + 0.2, y, CEIL, 'ipier'); continue; }
    if (t === 'W') { strip(ax, at - T / 2, 1, T, a, b, y, CEIL, 'iwall'); continue; }
    if (t === 'C') strip(ax, at - T / 2, 1, T, a, b, y, CSILL, 'isill');
    strip(ax, at - T / 2, 1, T, a, b, y + HEAD, CEIL - HEAD, 'ihead');
    half.deco.push({ t: 'iwin', s: t, ax, at, a, b, y });
  }
}
// 난간 한 줄. W 판 난간(엄폐) · B 가는 난간(몸만 막음) · O 뛰어내리는 곳
function edge(ax, at, inward, y, segs, t = 0.14) {
  for (const [k, a, b] of segs) {
    if (k === 'O') { const c0 = r3(Math.min(at, at + inward * 0.5)), c1 = r3(Math.max(at, at + inward * 0.5)); half.deco.push(ax === 'x' ? { t: 'exit', ax, x0: c0, x1: c1, z0: a, z1: b, y, out: -inward } : { t: 'exit', ax, x0: a, x1: b, z0: c0, z1: c1, y, out: -inward }); continue; }
    strip(ax, at, inward, k === 'W' ? t : 0.08, a, b, y, RAIL_H, k === 'W' ? 'para' : 'rail', k === 'B' ? { bars: true } : undefined);
  }
}
// 계단: 아래 끝 at에서 dir(+1/-1) 쪽으로 n칸(마지막 칸 = 도착 바닥). 너비 [w0, w1]. rails: 난간을 붙일 쪽 ('a' = w0 쪽, 'b' = w1 쪽)
function stair(ax, at, dir, w0, w1, y, rails = 'ab', kind = 'step', n = N, full = false, rn = n) {
  for (let i = 1; i < n; i++) {
    const a = at + dir * (i - 1) * RUN, b = at + dir * i * RUN, lo = Math.min(a, b), hi = Math.max(a, b), top = y + i * RISE, d = (ax === 'x' ? 0 : 2) + (dir > 0 ? 0 : 1);
    const y0 = full ? 0 : top - RISE, h = top - y0;
    if (ax === 'x') span(lo, hi, w0, w1, y0, h, kind, { d }); else span(w0, w1, lo, hi, y0, h, kind, { d });
  }
  for (let i = 1; i < rn; i += 3) { // rn: 난간을 여기까지만 (층계참에서 돌아설 자리)
    const e = Math.min(rn - 1, i + 2), a = at + dir * (i - 1) * RUN, b = at + dir * e * RUN, lo = Math.min(a, b), hi = Math.max(a, b), y0 = y + i * RISE, h = RAIL_H + (e - i) * RISE;
    for (const s of rails) { const p0 = s === 'a' ? w0 : w1 - 0.08, p1 = p0 + 0.08; if (ax === 'x') span(lo, hi, p0, p1, y0, h, 'srail', { bars: true }); else span(p0, p1, lo, hi, y0, h, 'srail', { bars: true }); }
  }
  half.deco.push({ t: 'stair', ax, at: r3(at), dir, w0, w1, y, n, rn, rails, k: kind }); // rn: 난간이 있는 칸까지
}
const U = (...segs) => segs.map(([t, a, b]) => [t, r3(CX + a), r3(CX + b)]); // u로 적은 칸을 x로
const P = (c) => ['P', c - 0.2, c + 0.2];

// ---------- 바닥판 (구멍을 뺀 나머지를 네모로 쪼갬) ----------
const RSZ = [Z0 + WT, Z0 + WT + 1.5];                       // 2 → 3층 계단이 붙는 뒷벽 쪽 줄
const UP1 = CX - 8.8, UP2 = CX + 3.4;                       // 안쪽 계단 · 바깥쪽 계단의 아래 끝 (둘 다 +x로 올라감)
const HOLE2 = [[CX - SX, CX + SX, ZS0, ZS1], [CX - AX, CX + AX, AZ0, ZT - WT]];
const HOLE3 = [[UP1 + RUN, UP1 + FLIGHT, ...RSZ], [UP2 + RUN, UP2 + FLIGHT, ...RSZ]];
function slab(x0, x1, z0, z1, holes) {
  const xs = [...new Set([x0, x1, ...holes.flatMap((h) => [h[0], h[1]])].map(r3))].sort((a, b) => a - b), zs = [...new Set([z0, z1, ...holes.flatMap((h) => [h[2], h[3]])].map(r3))].sort((a, b) => a - b);
  const out = [], solid = (i, j) => { const x = (xs[i] + xs[i + 1]) / 2, z = (zs[j] + zs[j + 1]) / 2; return !holes.some((h) => x > h[0] && x < h[1] && z > h[2] && z < h[3]); };
  const used = new Set();
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) {
    if (used.has(i + ',' + j) || !solid(i, j)) continue;
    let e = i; while (e + 1 < xs.length - 1 && !used.has(e + 1 + ',' + j) && solid(e + 1, j)) e++;
    let f = j; for (;;) { let ok = f + 1 < zs.length - 1; for (let k = i; ok && k <= e; k++) if (used.has(k + ',' + (f + 1)) || !solid(k, f + 1)) ok = false; if (!ok) break; f++; }
    for (let q = j; q <= f; q++) for (let k = i; k <= e; k++) used.add(k + ',' + q);
    out.push([xs[i], xs[e + 1], zs[j], zs[f + 1]]);
  }
  return out;
}
for (const q of slab(X0, X1, Z0, Z1, HOLE2)) span(...q, F - SLAB, SLAB, 'slab');
for (const q of slab(X0, X1, Z0, ZT, HOLE3)) span(...q, 2 * F - SLAB, SLAB, 'slab');
span(X0, X1, Z0, ZA, 3 * F - SLAB + 0.2, SLAB, 'roof');                 // 큰 지붕 (그림은 기와지붕)
span(WX, X0, WZ0, WZ1, F - SLAB, SLAB, 'slab');                         // 안쪽 날개채 옥상 (걸어 다님)
span(X1, W / 2, WZ0, WZ1, F - SLAB, SLAB, 'slab');                      // 바깥쪽 날개채 지붕
const WR = [[4.2, 1.8], [5.0, 1.4], [5.8, 1.0], [WZ1, 0.6]]; span(X1 + 2.1, W / 2, WZ0, 4.2, F, 1.8, 'wroof'); for (let i = 1; i < 4; i++) span(X1, W / 2, WR[i - 1][0], WR[i][0], F, WR[i][1], 'wroof'); // 계단참 말고는 기와지붕 (못 올라감). 앞쪽은 기와 비탈을 따라 낮아짐
span(X1, X1 + 2.1, -0.6, 4.2, F, 1.8, 'wroof');
span(CX - HX, CX + HX, HZ, Z0, HTOP, 0.3, 'hroof');                     // 소강당 지붕

// ---------- 본체 바깥벽 ----------
const cor = [['P', -10.5, -10.1], ['P', 10.1, 10.5]];
// 1층
facade('z', Z1, -1, 0, U(cor[0], ['S', -10.1, -7.2], P(-7), ['S', -6.8, -3], P(-2.8), ['D', -2.6, 2.6], P(2.8), ['S', 3, 6.8], P(7), ['S', 7.2, 10.1], cor[1]));
facade('z', Z0, 1, 0, U(cor[0], ['S', -10.1, -7.2], P(-7), ['S', -6.8, -4.9], ['W', -4.9, -3.9], ['D', -3.9, -2.1], ['W', -2.1, 2.1], ['D', 2.1, 3.9], ['W', 3.9, 4.9], ['S', 4.9, 6.8], P(7), ['S', 7.2, 10.1], cor[1]));
facade('x', X0, 1, 0, [['W', Z0 + 0.4, -5.4], ['D', -5.4, -3.6], ['W', -3.6, 3.6], ['D', 3.6, 5.4], ['W', 5.4, Z1 - 0.4]]);
facade('x', X1, -1, 0, [['W', Z0 + 0.4, -5.4], ['D', -5.4, -3.6], ['W', -3.6, 0.1], ['D', 0.1, 1.9], ['W', 1.9, Z1 - 0.4]]);
// 2층
facade('z', ZT, -1, F, U(cor[0], ['S', -10.1, -7.5], ['D', -7.5, -5.7], P(-5.5), ['S', -5.3, -2.3], P(-2.1), ['S', -1.9, 1.9], P(2.1), ['S', 2.3, 5.3], P(5.5), ['D', 5.7, 7.5], ['S', 7.5, 10.1], cor[1]));
facade('z', Z0, 1, F, U(cor[0], ['W', -10.1, 10.1], cor[1]));
facade('x', X0, 1, F, [['S', Z0 + 0.4, -3], P(-2.8), ['D', -2.4, -0.6], P(-0.4), ['S', -0.2, 2.2], P(2.4), ['S', 2.6, ZT - 0.4]]);
facade('x', X1, -1, F, [['W', Z0 + 0.4, -2.4], ['D', -2.4, -0.7], ['W', -0.7, ZT - 0.4]]);
// 3층: 마당 쪽 합각 창만 트임. 나머지는 지붕 속이라 막힘
const EAVE = 1.8, GB = CEIL + 0.2; // 앞뒤 벽은 기울어 내려온 지붕에 닿는 데까지만 (더 높이면 지붕 위에 안 보이는 벽이 생김)
facade('z', ZA, -1, 2 * F, U(cor[0], ['W', -10.1, 10.1], cor[1]), EAVE);
facade('z', Z0, 1, 2 * F, U(cor[0], ['W', -10.1, 10.1], cor[1]), EAVE);
facade('x', X0, 1, 2 * F, [['W', Z0 + 0.4, -5.2]], 2.4); facade('x', X0, 1, 2 * F, [['W', -5.2, -4.4], ['S', -4.4, -1.7], ['O', -1.7, 0.1], ['S', 0.1, 1.9], ['W', 1.9, 2.4]], GB); facade('x', X0, 1, 2 * F, [['W', 2.4, ZA - 0.4]], 2.4);
facade('x', X1, -1, 2 * F, [['W', Z0 + 0.4, -5.2]], 2.4); facade('x', X1, -1, 2 * F, [['W', -5.2, 2.4]], GB); facade('x', X1, -1, 2 * F, [['W', 2.4, ZA - 0.4]], 2.4);
half.deco.push({ t: 'exit', ax: 'x', x0: X0, x1: X0 + 0.5, z0: -1.5, z1: -0.1, y: 2 * F, out: -1 });

// ---------- 날개채 ----------
facade('x', WX, 1, 0, [['P', WZ0, WZ0 + 0.4], ['S', WZ0 + 0.4, -0.9], ['D', -0.9, 0.9], ['S', 0.9, 3.6], P(3.8), ['S', 4, WZ1 - 0.4], ['P', WZ1 - 0.4, WZ1]]);
facade('z', WZ1, -1, 0, [['S', WX + 0.4, 10.4], ['D', 10.4, 12.2], ['S', 12.2, X0]]);
facade('z', WZ0, 1, 0, [['W', WX + 0.4, 10.2], ['S', 10.2, X0]]);
facade('z', WZ1, -1, 0, [['S', X1, 36.6], ['D', 36.6, 38.4], ['S', 38.4, W / 2]]);
facade('z', WZ0, 1, 0, [['W', X1, 37], ['D', 37, 38.8], ['W', 38.8, W / 2]]);
// 안쪽 날개채 옥상 난간
edge('x', WX, 1, F, [['W', WZ0, -0.8], ['B', -0.8, 1], ['O', 1, 2.6], ['B', 2.6, 4], ['W', 4, WZ1]]);
edge('z', WZ1, -1, F, [['B', 10.05, 11.6], ['O', 11.6, X0]]);
edge('z', WZ0, 1, F, [['W', 10.05, X0]]);
stair('z', WZ0 - FLIGHT, 1, 8.25, 9.95, 0, 'ab', 'ostep');              // 안쪽 바깥 비상계단: 뒤 골목 → 날개채 옥상
stair('z', WZ1 + FLIGHT, -1, 8.25, 9.95, 0, 'ab', 'ostep');             //   · 앞쪽에도 하나: 소나무 쉼터 → 날개채 옥상
stair('z', WZ0 - FLIGHT, 1, X1 + 0.15, X1 + 1.95, 0, 'ab', 'ostep');    // 바깥쪽 비상계단: 뒤 → 2층 끝문
edge('x', X1 + 2.1, -1, F, [['B', WZ0, -0.6]]);

// ---------- 1층 안 ----------
inner('x', CX - RX, 0, [['W', RZ, 1.4], ['D', 1.4, 3.2], ['C', 3.2, 6.4], ['W', 6.4, Z1 - WT]]);
inner('x', CX + RX, 0, [['W', RZ, 1.4], ['C', 1.4, 5], ['D', 5, 6.8], ['W', 6.8, Z1 - WT]]);
inner('z', RZ, 0, U(['W', -10.25, -8.4], ['D', -8.4, -6.6], ['W', -6.6, -RX], ['W', RX, 6.6], ['D', 6.6, 8.4], ['W', 8.4, 10.25]));
// Y자 계단: 가운데로 올라가 층계참에서 양쪽으로 되돌아 오름
stair('z', ZS1, -1, CX - SM, CX + SM, 0, 'ab', 'step', 6, true, 4);
span(CX - SX, CX + SX, ZS0, ZL, 0, 6 * RISE, 'landing');
for (const s of [-1, 1]) stair('z', ZL, 1, s < 0 ? CX - SX : CX + SM + 0.1, s < 0 ? CX - SM - 0.1 : CX + SX, 6 * RISE, '', 'step', 6, true);
for (const s of [-1, 1]) { // 양옆 단 밑은 막혀 있음 + 계단 옆벽 · 뒷벽
  const a = s < 0 ? CX - SX : CX + SM + 0.1, b = s < 0 ? CX - SM - 0.1 : CX + SX;
  span(a, b, ZL, ZS1, 0, 6 * RISE, 'under');
  strip('x', CX + s * SX, s, 0.2, ZS0 - 0.2, ZS1, 0, CEIL, 'swall');
}
span(CX - SX, CX + SX, ZS0 - 0.2, ZS0, 0, CEIL, 'swall');

// ---------- 2층 안 ----------
inner('x', CX - RX, F, [['W', RZ, -0.6], ['D', -0.6, 1.2], ['W', 1.2, 3.4], ['C', 3.4, ZT - WT]]);
inner('x', CX + RX, F, [['W', RZ, 1.6], ['D', 1.6, 3.4], ['W', 3.4, ZT - WT]]);
inner('z', RZ, F, U(['W', -10.25, -9.6], ['C', -9.6, -7.2], ['D', -7.2, -5.4], ['W', -5.4, -RX], ['W', RX, 7.4], ['D', 7.4, 9.2], ['W', 9.2, 10.25]));
// 계단 구멍 · 아트리움 난간
edge('x', CX - SX, -1, F, [['W', ZS0, -0.8], ['B', -0.8, ZS1]], 0.08); edge('x', CX + SX, 1, F, [['W', ZS0, -0.8], ['B', -0.8, ZS1]], 0.08); // 얇게: 네 귀에서 봇이 0.01m 걸려 멈추던 것을 막음
edge('z', ZS0, -1, F, [['W', CX - SX - 0.08, CX + SX + 0.08]]);
edge('z', ZS1, 1, F, [['B', CX - SM - 0.1, CX + SM + 0.1]]);
edge('x', CX - AX, -1, F, [['W', AZ0, ZT - WT]]); edge('x', CX + AX, 1, F, [['W', AZ0, ZT - WT]]);
edge('z', AZ0, -1, F, [['B', CX - AX, CX - 0.8], ['O', CX - 0.8, CX + 0.8], ['B', CX + 0.8, CX + AX]]);
stair('x', UP1, 1, RSZ[0], RSZ[1], F, 'b');
stair('x', UP2, 1, RSZ[0], RSZ[1], F, 'b');
// 테라스 난간 (흰 살 난간: 탄환은 지나감 / 화분 놓인 곳은 막힘)
edge('z', Z1, -1, F, U(['B', -10.5, -9.2], ['O', -9.2, -7.6], ['W', -7.6, -5.9], ['B', -5.9, -4.4], ['B', 4.4, 5.9], ['W', 5.9, 7.6], ['O', 7.6, 9.2], ['B', 9.2, 10.5]));
edge('x', X0, 1, F, [['B', WZ1, Z1]]); edge('x', X1, -1, F, [['B', ZT, Z1]]);

// ---------- 3층 안 ----------
edge('z', RSZ[1], 1, 2 * F, [['B', UP1 + RUN, UP1 + FLIGHT], ['B', UP2 + RUN, UP2 + FLIGHT]]);
edge('x', UP1 + RUN, -1, 2 * F, [['B', ...RSZ]]); edge('x', UP2 + RUN, -1, 2 * F, [['B', ...RSZ]]);
for (const u of [-6.2, 0, 6.2]) for (const z of [-3.1, 1.5]) block(CX + u, z, 0.6, 0.6, 2 * F, CEIL + 0.2, 'pillar3');

// ---------- 소강당 ----------
for (const s of [-1, 1]) facade('x', CX + s * HX, -s, 0, [['P', HZ, HZ + 0.4], ['W', HZ + 0.4, -12.3], ['D', -12.3, -10.6], ['S', -10.6, -7.4], ['W', -7.4, Z0]], HTOP);
facade('z', HZ, 1, 0, U(['W', -HX + 0.4, HX - 0.4]), HTOP);
span(CX - 2.7, CX + 2.7, HZ + WT, -13.3, 0, 0.8, 'stage'); span(CX - 1.6, CX + 1.6, -13.3, -12.6, 0, 0.4, 'stage');
block(CX - 1.6, -14.6, 0.8, 0.6, 0.8, 1.05, 'podium');
for (const z of [-10.4, -8.8]) block(CX, z, 2.8, 0.5, 0, 0.88, 'pew');

// ---------- 현관 · 돌다리 · 연못 ----------
for (const u of [-3.9, -1.9, 1.9, 3.9]) block(CX + u, 11.6, 0.5, 0.5, 0, 3.3, 'col');
for (const [u, y0, y1] of [[4.4, 3.3, 4.1], [3.4, 4.1, 4.65], [2.3, 4.65, 5.2], [1.2, 5.2, 5.75]]) span(CX - u, CX + u, Z1, 12.2, y0, y1 - y0, 'proof'); // 현관 지붕: 기와 비탈을 따라 네 단 (테라스에서 처마 너머로 쏠 수 있음)
const BU = 1.6, BZ0 = 13.2, BZ1 = 18.8;
for (const [z0, z1, h] of [[BZ0, 13.7, 0.3], [13.7, 14.2, 0.6], [14.2, 14.8, 0.9], [14.8, 17.2, 1.2], [17.2, 17.8, 0.9], [17.8, 18.3, 0.6], [18.3, BZ1, 0.3]]) {
  span(CX - BU, CX + BU, z0, z1, 0, h, 'bridge');
  for (const s of [-1, 1]) strip('x', CX + s * BU, -s, h === 1.2 ? 0.2 : 0.1, z0, z1, h, 1.0, 'brail', h === 1.2 ? undefined : { bars: true }); // 가운데 칸은 막힌 돌난간
}
for (const s of [-1, 1]) { // 연못 (못 들어감: 둘레 돌턱 0.85m)
  const a = CX + s * BU, b = CX + s * 7.6;
  strip('z', 13.5, 1, 0.4, Math.min(a, b), Math.max(a, b), 0, 0.85, 'curb'); strip('z', 18.5, -1, 0.4, Math.min(a, b), Math.max(a, b), 0, 0.85, 'curb');
  strip('x', b, -s, 0.4, 13.9, 18.1, 0, 0.85, 'curb');
  half.deco.push({ t: 'pond', x0: r3(Math.min(a, b)), x1: r3(Math.max(a, b)), z0: 13.6, z1: 18.4 });
}

// ---------- 건물 안 물건 ----------
// 1층 로비 · 갈림 홀(자판기) · 도서관
block(CX - 2.6, 4.6, 1.3, 1.3, 0, 0.75, 'table'); block(CX + 2.4, 3.75, 1.3, 1.3, 0, 0.75, 'table');
span(X0 + 0.3, X0 + 1.0, -2.6, -0.4, 0, 1.95, 'vend', { look: ['atm_drink', 'woodcab'] }); block(17.4, 0.4, 0.8, 2.2, 0, 1.1, 'sofa', { look: ['grayseat', 'roundseat'] }); block(16.4, 6.0, 1.6, 0.8, 0, 0.8, 'table');
for (const z of [-0.9, 2.9]) block(31.7, z, 2.7, 0.5, 0, 1.95, 'shelf', { look: ['bookshelf', 'curtain'] });
block(32.6, 6.2, 1.8, 0.9, 0, 0.78, 'table');
span(CX - 1.6, CX + 1.6, -3.5, -3.05, 0, 1.2, 'mailbox', { look: ['bins7', 'bins6teal'] });
block(17.0, -5.7, 2.2, 0.6, 0, 0.8, 'bench', { look: ['grayseat', 'pew'] }); block(31.2, -5.7, 2.2, 0.6, 0, 0.8, 'bench', { look: ['grayseat', 'pew'] });
// 안쪽 날개채 교실 · 바깥쪽 날개채(시작하는 방)
for (const [x, z] of [[10.0, 3.2], [12.0, 1.6], [12.0, -1.2]]) block(x, z, 1.2, 0.7, 0, 0.75, 'desk');
block(36.6, 1.0, 0.5, 2.2, 0, 1.95, 'crate', { look: ['cabinet', 'lectern'] });
// 2층: 실험실 · 교실
for (const [x, z] of [[16.4, 0.2], [16.4, 2.9]]) block(x, z, 2.2, 0.9, F, 0.85, 'labtable', { look: [z > 1 ? 'greensofa' : 'longdesk', 'lab'] });
for (const [x, z] of [[30.6, 0], [32.8, 0], [30.6, 3.4], [32.8, 3.4]]) block(x, z, 1.1, 0.9, F, 0.75, 'desk', { look: ['desk', 'lab'] });
block(X0 + 2.2, 7.2, 1.6, 0.8, F, 0.95, 'planter'); block(X1 - 2.2, 7.2, 1.6, 0.8, F, 0.95, 'planter');
// 3층: 강당
block(16.0, -1.9, 0.7, 1.7, 2 * F, 0.95, 'mat', { look: ['mat', 'desk3'] }); block(16.0, 1.2, 0.7, 1.7, 2 * F, 0.95, 'mat', { look: ['gigbag', 'bins6'] });
block(21.0, 0.6, 1.9, 0.8, 2 * F, 1.0, 'chairs', { look: ['chairs', 'desk3'] }); block(27.2, -1.0, 0.7, 1.6, 2 * F, 1.2, 'piano', { look: ['piano', 'desk3'] }); block(31.4, 1.0, 1.4, 1.4, 2 * F, 1.0, 'drum', { look: ['drum', 'desk3'] });
span(33.5, 34.2, 1.2, 3.2, 2 * F, 1.9, 'locker', { look: ['greencab', 'woodcab'] });

// ---------- 바깥 ----------
block(10.6, -12.4, 2.6, 2.6, 0, 9, 'chimney');                          // 굴뚝
span(5.2, 7.1, -18.6, -14.2, 0, 2.2, 'car', { c: 0 });                  // 주차장
span(14.6, 19.0, -20.6, -18.7, 0, 0.95, 'car', { c: 1 }); span(15.45, 18.05, -20.45, -18.85, 0.95, 0.55, 'cabin'); // 승용차: 보닛 위로는 쏠 수 있음
span(28.8, 30.7, -21.6, -17.2, 0, 0.95, 'car', { c: 2 }); span(28.95, 30.55, -20.65, -18.05, 0.95, 0.55, 'cabin');
block(16.4, -9.4, 1.0, 2.4, 0, 1.95, 'boxwood'); block(31.6, -10.0, 1.0, 2.8, 0, 1.95, 'hedge');
block(35.2, -13.8, 1.6, 1.6, 0, 1.4, 'boxwood'); block(24, -19.0, 2.4, 1.2, 0, 1.1, 'boxwood');
bush(37.6, -18.6, 1.6); bush(14.4, -14.8, 1.3);
block(36.8, 13.4, 1.9, 1.9, 0, 2.6, 'statue', { look: ['yi', 'jeong'] });                          // 동상 (다산관 = 정약용, 충무관 = 이순신)
bush(38.2, 18.6, 1.4); bush(33.4, 16.4, 1.3);
for (const x of [8.9, 17.8, 26.7, 35.6]) block(x, 20.8, 1.1, 1.1, 0, 1.95, 'pedestal'); // 노벨상 좌대
bush(12.6, 11.4, 1.3);
block(17.4, 9.3, 1.0, 2.6, 0, 1.95, 'hedge'); block(30.4, 12.0, 1.0, 3.0, 0, 1.95, 'hedge'); // 앞마당 긴 줄 끊기: 엇갈려 놓아 지그재그로 지나감
// 가운데: 소나무 쉼터 (줄기 + 탄환을 막는 잎 덩어리)
const pine = (x, z, w, y0, h) => { block(x, z, 0.6, 0.6, 0, y0 + 0.4, 'trunk'); block(x, z, w * 0.78, w * 0.78, y0, 0.94 * (y0 + h) - y0, 'canopy'); };
pine(3.4, 4.6, 3.6, 4.3, 2.2); pine(6.3, 10.6, 3.2, 4.6, 2.4); pine(2.6, 15.6, 3.6, 4.3, 2.6); pine(5.4, -5.6, 3.2, 4.4, 2.4);
block(3.0, 9.0, 1.7, 1.7, 0, 0.75, 'picnic'); block(6.4, 13.8, 1.7, 1.7, 0, 0.75, 'picnic');
span(3.2, 6.6, 1.6, 2.6, 0, 1.5, 'hedge');
span(3.6, 4.6, 10.9, 13.1, 0, 1.5, 'hedge'); span(1.0, 2.6, 13.3, 14.1, 0, 1.5, 'hedge'); // 거점 안에서 숨을 곳
block(5.0, -1.8, 1.4, 1.4, 0, 1.1, 'boxwood'); block(5.3, 3.1, 1.5, 0.6, 0, 0.88, 'obench'); block(7.2, 7.4, 0.4, 0.3, 0, 1.24, 'postbox', { look: ['postbox', 'lowlamp'] });
bush(5.6, 18.0, 1.3);
const axis = []; // 한가운데 줄(x = 0)에 놓이는 것: 뒤집지 않음
const mid = (z, sx, sz, y0, h, kind, extra) => axis.push(Object.assign({ x: 0, z, sx, sz, h, y0, kind }, extra));
mid(10.9, 1.8, 0.8, 0, 1.52, 'stele');                                  // 정초비
mid(3.6, 0.16, 3.4, 0.86, 1.1, 'board');                                // 낙서 화이트보드 (아래는 뚫림)
// 눈높이(1.6)보다 높은 것들로 맵 끝에서 끝까지 뚫리는 줄을 끊음. z -5.6 울타리는 두 건물 1층 뒤 복도를 꿰뚫던 줄을 막음
mid(-5.6, 1.2, 4.4, 0, 1.95, 'hedge'); mid(-20.2, 4.4, 1.9, 0, 2.2, 'car', { c: 3 }); mid(-13.0, 2.0, 3.0, 0, 1.95, 'boxwood');
mid(16.7, 1.0, 3.4, 0, 1.95, 'hedge');
mid(20.8, 1.1, 1.1, 0, 1.95, 'pedestal');

// ---------- 방 이름 [충무관(레드) 이름, 다산관(블루) 이름, x0, x1, z0, z1, 층] ----------
const R = (a, b, x0, x1, z0, z1, k) => half.rooms.push([a, b, x0, x1, z0, z1, k]);
R('충무관 로비', '다산관 로비', CX - RX, CX + RX, ZS1, Z1, 0); R('만경도서관', 'D113 족자방', CX + RX, X1, RZ, Z1, 0); R('현금인출기 앞', '보건실 앞', X0, CX - RX, RZ, Z1, 0);
R('우편함', '분리수거장', CX - SX, CX + SX, Z0, RZ, 0); R('충무관 뒤 복도', '보건실 앞 복도', X0, CX - SX, Z0, RZ, 0); R('충무관 뒤 복도', '다산관 뒤 복도', CX + SX, X1, Z0, RZ, 0);
R('충무관 뒤채', '소강당', CX - HX, CX + HX, HZ, Z0, 0); R('충무관 북쪽 날개채', '다산관 남쪽 날개채', WX, X0, WZ0, WZ1, 0); R('레드 시작 · 남쪽 날개채', '블루 시작 · 다산관 교실', X1, W / 2, WZ0, WZ1, 0);
R('충무관 계단', '다산관 계단', X0, X1, Z0, Z1, 0);
R('충무관 테라스', '다산관 테라스', X0, X1, ZT, Z1, 1); R('로비 위 천막', '다산관 중앙 홀', CX - RX, CX + RX, RZ, ZT, 1); R('충무관 교실', '과학 연구실', CX + RX, X1, RZ, ZT, 1); R('충무관 2층 북쪽 방', '고래 문 실험실', X0, CX - RX, RZ, ZT, 1);
R('충무관 날개채 옥상', '다산관 날개채 옥상', WX, X0, WZ0, WZ1, 1); R('충무관 2층 뒤 복도', '다산관 2층 뒤 복도', X0, X1, Z0, Z1, 1);
R('충무관 강당', '벽화 복도', X0, X1, Z0, ZA, 2);
R('세심교', '승창교', CX - 2, CX + 2, 13, 19, 0); R('충무관 연못', '다산관 연못', CX - 8, CX + 8, 12.6, 19, 0);

// ---------- 뒤집어서 합치기 (좌우 거울: x → -x) ----------
const neg = (v) => (v === 0 ? 0 : r3(-v));
const mir = (o) => { const q = Object.assign({}, o, { x: neg(o.x) }); if (q.d !== undefined && q.d < 2) q.d ^= 1; if (q.c !== undefined) q.c += 4; if (q.look) q.look = q.look[1]; return q; };
const redL = (o) => (o.look ? Object.assign({}, o, { look: o.look[0] }) : o);
const mirD = (o) => {
  if (o.t === 'stair') return o.ax === 'x' ? Object.assign({}, o, { at: neg(o.at), dir: -o.dir }) : Object.assign({}, o, { w0: neg(o.w1), w1: neg(o.w0), rails: [...o.rails].map((c) => (c === 'a' ? 'b' : 'a')).join('') });
  if (o.t === 'win' || o.t === 'iwin') return o.ax === 'x' ? Object.assign({}, o, { at: neg(o.at), ...(o.in ? { in: -o.in } : {}) }) : Object.assign({}, o, { a: neg(o.b), b: neg(o.a) });
  return Object.assign({}, o, { x0: neg(o.x1), x1: neg(o.x0), ...(o.ax === 'x' ? { out: -o.out } : {}) });
};
const boxes = [...axis, ...half.boxes.map(redL), ...half.boxes.map(mir)];
const bushes = [...half.bushes, ...half.bushes.map((b) => ({ x: -b.x, z: b.z, r: b.r }))];
const area = (c, x0, x1, z0, z1) => ({ t: 'area', c, x0, x1, z0, z1 });
const both = (c, x0, x1, z0, z1) => [area(c, x0, x1, z0, z1), area(c, -x1, -x0, z0, z1)];
const areas = [
  area('#aeaba2', -40, 40, -22, -15.5), area('#c4a983', -8, 8, 3, 19), area('#b9b4a6', -40, 40, 18.8, 22),
  ...both('#c9c1b0', CX - 4.4, CX + 4.4, 8, 13.2), ...both('#5f8f93', CX - 7.6, CX + 7.6, 13.6, 18.4),
  ...both('#f1ede2', X0, X1, Z0, Z1), ...both('#f1ede2', WX, X0, WZ0, WZ1), ...both('#f1ede2', X1, 40, WZ0, WZ1), ...both('#ead9bd', CX - HX, CX + HX, HZ, Z0),
];
const deco = [...half.deco, ...half.deco.map(mirD), ...areas];
const rooms = [
  ...half.rooms.map(([a, , x0, x1, z0, z1, k]) => [a, r3(x0), r3(x1), z0, z1, k]),
  ...half.rooms.map(([, b, x0, x1, z0, z1, k]) => [b, r3(-x1), r3(-x0), z0, z1, k]),
  ['소나무 쉼터', -8, 8, 3, 19, 0], ['날개채 사이 골목', -8, 8, -9, 3, 0], ['주차장', -40, 40, -22, -15.5, 0], ['뒤뜰', -40, 40, -22, -6.5, 0], ['노벨상 좌대길', -40, 40, 18.8, 22, 0],
];
const OUTD = new Set(['소나무 쉼터', '날개채 사이 골목', '주차장', '뒤뜰', '노벨상 좌대길', '세심교', '승창교', '충무관 연못', '다산관 연못']); for (const r of rooms) if (OUTD.has(r[0])) r.push(1); // 바깥: 층 번호 없이 이름만 띄움
const both2 = (list) => list.concat(list.map((s) => Object.assign({}, s, { x: -s.x })));

const map = {
  name: 'kmla', label: '민사고', w: W, d: D, wallH: 2.4, playerR: 0.4, eye: 1.6, theme: 'kmla', sym: 'x',
  floors: [0, F, 2 * F],
  boxes, bushes, trees: [], river: null, decks: [], holes: [],
  site: { x0: -4.6, x1: 4.6, z0: 7, z1: 14.5 }, rpgAt: { x: 0, z: 7.6 },
  flags: { blue: { x: -CX, z: 2.15, y: F }, red: { x: CX, z: 2.15, y: F } },
  spawns: {
    blue: [{ x: -38.6, z: 0.6 }, { x: -38.6, z: 2.6 }, { x: -38.6, z: 4.6 }],
    red: [{ x: 38.6, z: 0.6 }, { x: 38.6, z: 2.6 }, { x: 38.6, z: 4.6 }],
    all: both2([{ x: 34.6, z: -18.6 }, { x: 37, z: 10 }, { x: 19.8, z: 20.8 }, { x: 31.4, z: 1.6, y: F }, { x: 33, z: -2, y: 2 * F }]),
  },
  rooms, outName: '마당',
  deco,
};

let text = fs.readFileSync(FILE, 'utf8');
const KEY = '"kmla":';
const at = text.indexOf(KEY);
if (at >= 0) {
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
JSON.parse(text);
fs.writeFileSync(FILE, text);
console.log(`kmla: 상자 ${boxes.length} · 덤불 ${bushes.length} · 장식 ${deco.length} → ${FILE}`);
