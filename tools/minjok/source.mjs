// 민족교육관 맵의 그림 굽기: 원본 3D의 한옥 · 담장 · 정자 · 나무를 그대로 가져와, 문을 뚫고 안을 채우고 엄폐물을 더한 뒤 그늘까지 구워 public/minjok.bin 한 파일로.
//   node tools/minjok/bake.mjs   (원본 자료가 있어야 함. raw.mjs 참고. 1분쯤). 이 파일 = 원본에서 고르고 뚫기, dress.mjs = 더한 것, bake.mjs = 그늘 굽고 묶기
// 모양은 원본의 삼각형 그대로. 더한 것(문틀 · 안쪽 벽 · 마루 · 천장 · 계단 · 엄폐물)은 원본을 만든 도구(kmlakit.js)와 같은 재질 · 무늬로 그림. 자리와 크기는 maps.json의 상자에서 읽음
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import * as RAW from './raw.mjs'; import { RING, ringAt } from './ring.mjs';
process.removeAllListeners('warning'); process.on('warning', () => {});
const HERE = path.dirname(fileURLToPath(import.meta.url)), PUB = path.join(HERE, '../../public'), OUT = process.env.OUT || path.join(HERE, 'out'); fs.mkdirSync(OUT, { recursive: true });
const THREE = await import(PUB + '/vendor/three.module.min.js'), K = await import(PUB + '/kmlakit.js');
const MAP = JSON.parse(fs.readFileSync(PUB + '/maps.json', 'utf8')).minjok, { Col, lerp, clamp, rnd, rr, pk } = K;
const WC = 19.6, UC = 15.4, U0 = -7.6, U1 = 38.4, W0 = -14.4, W1 = 53.6; // 맵 = 마당 좌표의 이 네모
const KIND = ['wall', 'stone', 'rub', 'brick', 'roof', 'raft', 'glass', 'lamp']; // kmlakit의 바깥 재질 차례와 같아야 함
const MT = { 1: 'stone', 2: 'wall', 3: 'glass', 4: 'roof', 5: 'raft', 6: 'brick', 10: 'lamp', 21: 'rub' };
const near = [], far = [], leaf = { needle: [], leaf: [], small: [], bush: [] }, plaque = [], t0 = Date.now();
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a);
const cen = (p, k) => (p[k] + p[k + 3] + p[k + 6]) / 3, area = (p) => { const a = [0, 1, 2].map((k) => p[3 + k] - p[k]), b = [0, 1, 2].map((k) => p[6 + k] - p[k]); return Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) / 2; };
const move = (p, du, dw, dy = 0) => p.map((v, i) => v + (i % 3 === 0 ? du : i % 3 === 2 ? dw : dy));
const about = (t, [u, w], [U, W], a, sx, sy, y0 = 0) => { const c = Math.cos(a), s = Math.sin(a), r = (x, z) => [x * c + z * s, -x * s + z * c]; const p = [], n = []; for (let i = 0; i < 9; i += 3) { const q = r((t.p[i] - u) * sx, (t.p[i + 2] - w) * sx), m = r(t.n[i], t.n[i + 2]); p.push(U + q[0], (t.p[i + 1] - y0) * sy, W + q[1]); n.push(m[0], t.n[i + 1], m[1]); } return { ...t, p, n }; };

// ───────── 원본에서 고르기 ─────────
const PINE = [[22.4, -3.4], [23.7, 5.5], [3.3, -9.4]], TRUNK = [[22.5, -3.4], [23.65, 5.45], [3.2, -9.3]], pine = PINE.map(() => []), CONE = [[26.9, 11.3], [31.65, 43.7], [28.4, 53.5]], cone = CONE.map(() => []), azal = [];
const LAMPS = [[17.65, -4.25], [21.45, -13.85], [-6.1, -13.55]]; // 마당 한가운데 서 있던 가로등 셋은 뺌
const DROP = new Set(['x58', 'x59', 'x60', 'x61', 'x62', 'x187', 'ground']); // 바닥 그림(pics.mjs)에 들어가는 것, 작은 빨간 등
const close = (L, u, w, d = 7) => { let b = -1, m = d; L.forEach(([a, c], i) => { const q = Math.hypot(a - u, c - w); if (q < m) { m = q; b = i; } }); return b; };
const ground = [];
RAW.each((tag, mt, p, n, c, uv) => {
  const u = cen(p, 0), w = cen(p, 2), M = RAW.S.mat[mt], inn = u > -12 && u < 44 && w > -20 && w < 60;
  if (tag === 'ground') { ground.push(p); return; } if (DROP.has(tag)) return; const t = { tag, p, n, c, uv };
  if (mt === 17) { plaque.push(t); return; }
  if (mt === 74 || mt === 75) { t.leaf = mt === 74 ? 'leaf' : 'needle'; t.uv = uv.map((v, i) => (i % 2 ? v : v * 2)); // 나무 (원본의 잎 그림은 두 장이 나란히, 게임의 것은 한 장)
    if (u < -16 || u > 48 || w < -16 || w > 62) return; let i;
    if (tag === 'i43') { i = close(PINE, u, w); if (i >= 0) pine[i].push(t); } else if (tag === 'i35' && (i = close(CONE, u, w)) >= 0) cone[i].push(t); else if (tag === 'i45') { if (Math.hypot(u - 5.65, w + 9.1) < 2) azal.push(t); else leaf.leaf.push(t); } else if (tag !== 'i13') leaf[t.leaf].push(t); return; }
  if (M.tr || M.type === 'MeshBasicMaterial') return; if (!M.vc && mt !== 10) t.c = c.map((v, i) => v * M.color[i % 3]);
  t.k = MT[mt] || 'wall'; if (tag === 'x203') { const i = close(TRUNK, u, w, 4); if (i >= 0) { t.pine = i; pine[i].push(t); return; } }
  if ((tag === 'i48' || tag === 'i49') && (!inn || close(LAMPS, u, w, 1) < 0)) return;
  if (inn && tag !== 'english' && tag[0] !== 'i') near.push(t); else if (inn && tag[0] === 'i') { if (tag !== 'i47') near.push(t); }
  else if (Math.hypot(u - UC, w - WC) < ringAt(u, w) - 1 && tag[0] !== 'i') { const e = [0, 3, 6].map((i) => { const j = (i + 3) % 9; return Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1], p[i + 2] - p[j + 2]); }); if (area(p) > (tag === 'english' || tag === 'minjok' || Math.hypot(u - UC, w - WC) < 46 ? .06 : .16) && Math.min(...e) > .14) far.push(t); }
}, (u, w) => Math.hypot(u - UC, w - WC) < 130);
log('원본', near.length, '먼 것', far.length, '땅', ground.length, '나무', Object.values(leaf).map((l) => l.length).join(' '), '소나무', pine.map((l) => l.length).join(' '), '침엽수', cone.map((l) => l.length).join(' '));
{ const put = (i, U, W, a = 0, s = 1) => { for (const t of pine[i]) { const q = about(t, TRUNK[i], [U, W], a, s, s); if (t.k) near.push({ ...q, two: 1 }); else leaf[t.leaf].push(q); } }; // 소나무: 원본 셋(하나는 지붕과 겹쳐 있어 옮김) + 담 밖 길의 둘은 같은 나무
  put(1, ...TRUNK[1]); put(2, ...TRUNK[2]); put(0, 25.8, -6.5); put(0, 33.4, 8.6, 2.1, .92); put(1, 33.4, 30.6, 4, .95);
  const con = (i, U, W, a, s, h) => { for (const t of cone[i]) leaf.needle.push(about(t, CONE[i], [U, W], a, s, h, -1.2)); }; // 침엽수: 안에 숨는 덤불이라 폭을 줄임
  con(0, 27.2, 11.2, 0, .42, .68); con(1, 31.8, 44.2, 0, .36, .72); con(2, 27.5, 57.6, 0, .5, .8); for (const t of azal) leaf.leaf.push({ ...t, p: move(t.p, 1.6 - 5.65, -5.5 + 9.1) }); }

// ───────── 뚫기: 상자 안에 든 삼각형 조각을 버림 ─────────
function carve(list, test, [u0, u1, y0, y1, w0, w1]) {
  const PL = [[0, u0, 1], [0, u1, -1], [1, y0, 1], [1, y1, -1], [2, w0, 1], [2, w1, -1]], out = [];
  for (const t of list) { const p = t.p, mm = (k, f) => f(p[k], p[k + 3], p[k + 6]); if (!test(t) || mm(0, Math.max) <= u0 || mm(0, Math.min) >= u1 || mm(1, Math.max) <= y0 || mm(1, Math.min) >= y1 || mm(2, Math.max) <= w0 || mm(2, Math.min) >= w1) { out.push(t); continue; }
    let poly = [0, 1, 2].map((i) => [...p.slice(i * 3, i * 3 + 3), ...t.n.slice(i * 3, i * 3 + 3), ...t.c.slice(i * 3, i * 3 + 3), ...t.uv.slice(i * 2, i * 2 + 2)]);
    const emit = (q) => { for (let i = 1; i + 1 < q.length; i++) { const v = [q[0], q[i], q[i + 1]], z = { ...t, p: v.flatMap((a) => a.slice(0, 3)), n: v.flatMap((a) => a.slice(3, 6)), c: v.flatMap((a) => a.slice(6, 9)), uv: v.flatMap((a) => a.slice(9)) }; if (area(z.p) > 1e-6) out.push(z); } };
    for (const [c, d, s] of PL) { const I = [], O = []; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], da = (a[c] - d) * s, db = (b[c] - d) * s; (da >= 0 ? I : O).push(a); if (da * db < 0) { const f = da / (da - db), x = a.map((v, z) => v + (b[z] - v) * f); I.push(x); O.push(x); } } if (O.length > 2) emit(O); poly = I; if (poly.length < 3) break; } }
  return out;
}
{ let L = near; const board = (t) => [[15.1, 16.8, 3.2, 3.8, 37.85, 38.2], [.28, .4, 2.8, 3.36, 4.9, 6.6]].some((b) => inside(t, b)), mj = (t) => t.tag === 'minjok' && !board(t), C = (b, f = mj) => { L = carve(L, f, b); }, inside = (t, [u0, u1, y0, y1, w0, w1]) => [0, 3, 6].every((i) => t.p[i] >= u0 && t.p[i] <= u1 && t.p[i + 1] >= y0 && t.p[i + 1] <= y1 && t.p[i + 2] >= w0 && t.p[i + 2] <= w1);
  // (board: 안채와 긴 채에 걸린 현판 둘은 문을 뚫어도 안 잘리게)
  // 담장: 원본은 비탈을 따라 낮아지는데 이 맵은 땅이 평평해서, 기와 꼭대기가 어디서나 1.85m가 되게 올림
  const RIDGE = [[0, 1.42], [5, 1.32], [8.5, 1.24], [12, 1.14], [15.5, 1.07], [18.6, 1.16], [18.8, 1.16], [22, 1.46], [30.6, 1.5], [33, 1.39], [36, 1.28], [38.6, 1.18], [41, 1.13], [46, 1.19], [55, 1.26], [99, 1.3]], top = (w) => { let i = 1; while (RIDGE[i][0] < w && i < RIDGE.length - 1) i++; const [a, b] = [RIDGE[i - 1], RIDGE[i]]; return lerp(a[1], b[1], clamp((w - a[0]) / (b[0] - a[0]))); };
  for (const t of L) if (/^x6[3-5]$/.test(t.tag)) { const e = cen(t.p, 0) > 20, wst = cen(t.p, 0) < -5 && cen(t.p, 2) > 30; if (e || wst) for (let i = 0; i < 9; i += 3) t.p[i + 1] += !e ? -.09 : cen(t.p, 2) > 54.4 && cen(t.p, 0) < 30.4 ? .6 * clamp((t.p[i] - 25) / 6) : 1.85 - top(t.p[i + 2]); } // (w 54.4 밖 = 안채 뒤뜰 옆 담: 모서리로 갈수록 조금씩만)
  // 치운 것: 담장에 걸친 야외 탁자, 둘째 마당 탁자(장독대 자리), 옮긴 돌계단 둘 (가운데 대청 앞뒤로 냄)
  L = L.filter((t) => !(t.tag === 'simyu' && inside(t, [27.5, 30.6, -1, .8, 11.2, 14.2])) && !(mj(t) && inside(t, [20.4, 22.6, -.1, .76, 23.4, 25.6]) && t.c[0] > .26));
  C([12, 13.4, -3, 1.2, 35.9, 37.38]); L = L.filter((t) => !(mj(t) && t.c[2] > t.c[0] && inside(t, [23.9, 25.8, -.8, 2.4, 36.8, 38.8])) && !(t.k !== 'stone' && inside(t, [13.3, 21, -.4, 3, 21.8, 23.7]))); // (그 난간 · 대청 앞을 막던 통과 물건)

  L = L.filter((t) => !(t.tag === 'simyu' && [[18.7, 19.05], [22.5, 22.85]].some(([a, b]) => inside(t, [33.6, 36, .85, 1.15, a, b])))); // 정자: 양옆 난간을 떼어 드나들게
  // 대문 옆 살문: 원본은 왼쪽에만 있어서 오른쪽에도 비춰 놓음
  for (const t of L.filter((t) => mj(t) && inside(t, [7, 7.97, .28, 3.12, -2.45, -2.1]))) { const f = (a, m) => [0, 6, 3].flatMap((i) => m(a.slice(i, i + 3))); L.push({ ...t, p: f(t.p, (v) => [18.89 - v[0], v[1], v[2]]), n: f(t.n, (v) => [-v[0], v[1], v[2]]), c: f(t.c, (v) => v), uv: [0, 4, 2].flatMap((i) => t.uv.slice(i, i + 2)) }); }
  // 작은 ㄱ자 채: 끝 벽을 1m 당겨 처마 밑에 샛길을 냄
  { const end = L.filter((t) => mj(t) && inside(t, [2.82, 3.5, -3, 3.16, 33.1, 37.2])), S = new Set(end), B = [33, 37.3]; L = L.filter((t) => !S.has(t)); C([2.38, 3.6, -3, .305, ...B]); C([2.13, 3.6, .3, .505, ...B]); C([1.93, 3.6, .5, 3.15, ...B]); for (const t of end) L.push({ ...t, p: move(t.p, -1, 0) }); }
  C([8, 10.9, .3, 3, -2.9, -1.6]); // 대문 판문
  for (const [w0, w1] of [[17.2, 17.9], [21.3, 22]]) { C([14.46, 16.65, .5, 2.85, w0, w1]); C([16.83, 17.85, .5, 2.85, w0, w1]); C([18.03, 19.02, .5, 2.85, w0, w1]); for (const [a, b] of [[2.66, 4.79], [7.39, 9.52], [19.23, 21.36]]) C([a, b, 1.35, 2.75, w0, w1]); } // 대청 트임 · 가운데 채 창
  C([.6, 25.9, .52, 3.25, 17.78, 21.42]); C([25.9, 26.6, .52, 2.7, 18.7, 20.5]); // 대청 안 · 동쪽 문
  for (const [p, q] of [[-6.9, -5.1], [5.1, 7.4], [18.5, 20.7]]) C([-.3, .45, .87, 3.05, p, q]); for (const [p, q] of [[.5, 2], [8, 9.5], [13, 14.6], [22.1, 23.5], [24.6, 26]]) C([-.3, .45, 1.75, 2.75, p, q]); // 긴 채 문 · 창
  C([-6.32, .05, .87, 3.35, -7.5, 30.62]); C([-1.95, -.15, .87, 3.05, 26.3, 26.9]); C([13.85, 16.75, 1.07, 3.42, 38.1, 45.85]); // 긴 채 안 · 남쪽 문 · 안채 대청
  const dam = (t) => /^x6[3-5]$/.test(t.tag); C([25.5, 30, -3, 2.6, 35.95, 38.65], dam); C([27, 30, -3, 2.6, .9, 2.6], dam); C([12.2, 14.2, 5.62, 6.6, 19.2, 20]); // 협문 · 용마루 디딤
  near.length = 0; for (const t of L) near.push(t); log('뚫은 뒤', near.length); }
export { near, far, leaf, plaque, ground, MAP, K, THREE, KIND, PUB, OUT, UC, WC, U0, U1, W0, W1, RING, ringAt, log, area, cen };
