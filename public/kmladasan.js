// 다산관(블루) 실내. 임시 기본값
import * as K from './kmlakit.js';
const { lerp } = K;
const W = { mat: 'pl', col: '#f3f2ee', base: [0.12, '#5b4632'], dado: [1.0, 'wd', '#8a5f3c', '#6d4a2e'] }, base = { w: W, f: ['gr', '#c9c8c4'], c: ['pl', '#efeeea'] };
export const ROOM = Object.fromEntries(['rear', 'wingA', 'wingB', 'backA', 'mail', 'backB', 'west', 'lobby', 'lib', 'back2', 'hall2', 'roomA', 'roomB', 'top'].map((k) => [k, base]));
export const STAIR = { mat: 'tz', col: '#d5d2ca', nose: '#4a4844', riser: '#c4c1b8', side: '#b9b6ad', top: '#8a5f3c', edge: '#8a5f3c', wall: W, rail: (ib, p, q) => ib.rail([p, q], { h: 1, gap: 0.3, solid: false }) };
export const rail = (ib, p, q, h) => ib.rail([p, q], { h, gap: 0.3, solid: false });
export const para = (ib, p, q, h, t) => { const x = p[0] !== q[0]; ib.box('wd', Math.min(p[0], q[0]) - (x ? 0 : t / 2), Math.max(p[0], q[0]) + (x ? 0 : t / 2), p[1], p[1] + h, Math.min(p[2], q[2]) - (x ? t / 2 : 0), Math.max(p[2], q[2]) + (x ? t / 2 : 0), '#a5764c'); };
export function opening(ib, kind, L, y0, y1) { const d = 0.1; for (const s of [-1, 1]) ib.box('wd', s * (L / 2 - 0.04) - 0.04, s * (L / 2 - 0.04) + 0.04, y0, y1, -d, d, '#7a5536'); ib.box('wd', -L / 2, L / 2, y1 - 0.06, y1, -d, d, '#7a5536'); }
export function prop(ib, o) { ib.box('wd', -o.w / 2, o.w / 2, 0, o.h, -o.d / 2, o.d / 2, '#b98a5a'); }
export function decor(ib, k) { const L = k === 'rear' ? [[0, -9], [0, -13]] : k === 2 ? [[-8, -1.4], [-4, -1.4], [0, -1.4], [4, -1.4], [8, -1.4]] : [-8, -4, 0, 4, 8].flatMap((x) => [[x, -4.7], [x, 1.5]]); for (const [x, z] of L) ib.light(x, z, 1.2, 0.3); if (k === 0) for (const x of [-13.2, 13.2]) ib.light(x, 2, 1.2, 0.3); }
export const LUM = {};
