// 진짜 모양과 풍경 그림이 만나는 고리: 방향마다 뒷산 숲이 시작되는 거리(가까운 건물보다는 멀게). 마당 한가운데에서 잰 m
import { S, arr, toU, each } from './raw.mjs';
const UC = 15.4, WC = 19.6, N = 96, MAX = 80, tree = Array(N).fill(MAX), bld = Array(N).fill(46);
const ix = (u, w) => { let a = Math.atan2(w - WC, u - UC) / (2 * Math.PI); a -= Math.floor(a); return a * N; };
{ const m = S.inst[13], im = arr(m.im), a = m.mw; for (let q = 0; q < m.count; q++) { const [x, y, z] = im.subarray(q * 16 + 12, q * 16 + 15), p = toU(a[0] * x + a[4] * y + a[8] * z + a[12], a[1] * x + a[5] * y + a[9] * z + a[13], a[2] * x + a[6] * y + a[10] * z + a[14]), d = Math.hypot(p[0] - UC, p[2] - WC), i = ix(p[0], p[2]); if (d < MAX) for (const k of [-1, 0, 1]) { const j = (Math.floor(i) + k + N) % N; tree[j] = Math.min(tree[j], d); } } }
each((tag, mt, p) => { if (/^(minjok|english|simyu|x6[3-5]|x7[89]|x80)$/.test(tag)) for (let i = 0; i < 9; i += 3) { const d = Math.hypot(p[i] - UC, p[i + 2] - WC), j = Math.floor(ix(p[i], p[i + 2])); if (d < MAX - 3) for (const k of [-1, 0, 1]) bld[(j + k + N) % N] = Math.max(bld[(j + k + N) % N], d + 2); } }, (u, w) => Math.hypot(u - UC, w - WC) < MAX);
export const RING = tree.map((d, i) => Math.round(Math.min(MAX, Math.max(d, bld[i])) * 10) / 10);
export const ringAt = (u, w) => { const a = ix(u, w) - .5, i = Math.floor(a), f = a - i; return RING[(i + N) % N] * (1 - f) + RING[(i + 1 + N) % N] * f; };
