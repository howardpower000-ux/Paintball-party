// 민족교육관 맵의 그림을 한 파일로: node tools/minjok/bake.mjs → public/minjok.bin, out/ao.json(바닥 그림에 넣을 그늘). 바닥 · 먼 풍경 그림은 그다음에 pics.mjs
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { near, far, leaf, plaque, ground, K, THREE, KIND, PUB, OUT, UC, WC, U0, U1, W0, W1, RING, ringAt, log, area } from './source.mjs'; import './dress.mjs'; import { Bvh } from './bvh.mjs';
const lerp = K.lerp, clamp = K.clamp, srgb8 = (v) => { v = clamp(v); return Math.round((v <= .0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - .055) * 255); };

// ───────── 그늘 굽기: 꼭짓점 · 바닥에서 하늘 쪽으로 선을 쏘아 5m 안에서 막히는 만큼 어둡게 ─────────
const all = new Float32Array((near.length + far.length) * 9); [...near, ...far].forEach((t, i) => all.set(t.p, i * 9)); const bv = new Bvh(all), FAR = 5, N = +process.env.RAYS || 48;
const dirs = Array.from({ length: N }, (_, i) => { const a = i * 2.39996, r = Math.sqrt((i + .5) / N); return [Math.cos(a) * r, Math.sqrt(1 - r * r), Math.sin(a) * r]; }); // 코사인 분포
const seen = new Map(); function ao(x, y, z, nx, ny, nz) {
  const key = `${Math.round(x * 50)},${Math.round(y * 50)},${Math.round(z * 50)},${Math.round(nx * 4)},${Math.round(ny * 4)},${Math.round(nz * 4)}`; let v = seen.get(key); if (v !== undefined) return v;
  const s = Math.abs(ny) > .9 ? [1, 0, 0] : [0, 1, 0]; let tx = s[1] * nz - s[2] * ny, ty = s[2] * nx - s[0] * nz, tz = s[0] * ny - s[1] * nx; const l = Math.hypot(tx, ty, tz); tx /= l; ty /= l; tz /= l; const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx; let o = 0; const px = x + nx * .025, py = Math.max(.02, y + ny * .025), pz = z + nz * .025;
  for (const [a, b, c] of dirs) { const dx = tx * a + nx * b + bx * c, dy = ty * a + ny * b + by * c, dz = tz * a + nz * b + bz * c; let d = bv.ray(px, py, pz, dx, dy, dz, FAR); if (dy < 0 && y > -.1) d = Math.min(FAR, Math.max(d === FAR ? 0 : -1, d === FAR ? FAR : d), Math.max(0, py / -dy) * 2.4 + 1.2); o += (1 - d / FAR) ** 1.2; }
  v = 1 - o / N; seen.set(key, v); return v; }
const shade = (v) => clamp(.34 + .66 * Math.pow(v, .9)); // 안쪽도 너무 어둡지 않게
for (const t of near) { t.a = t.tag === 'back' ? [.72, .72, .72] : [0, 1, 2].map((i) => { // 삼각형 한가운데 쪽으로 조금 당겨서 잼 (벽에 묻힌 꼭짓점이 새까매지지 않게)
  const c = [0, 1, 2].map((k) => (t.p[k] + t.p[k + 3] + t.p[k + 6]) / 3), e = Math.min(.25, .06 / (Math.hypot(...c.map((v, k) => v - t.p[i * 3 + k])) || 1)); return shade(ao(...c.map((v, k) => lerp(t.p[i * 3 + k], v, e)), ...t.n.slice(i * 3, i * 3 + 3))); }); }
log('그늘(꼭짓점)', seen.size);
{ const st = .25, w = Math.round((U1 - U0) / st), h = Math.round((W1 - W0) / st), a = []; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) a.push(Math.round(255 * clamp(.3 + .7 * Math.pow(ao(U0 + (i + .5) * st, 0, W0 + (j + .5) * st, 0, 1, 0), .9)))); fs.writeFileSync(path.join(OUT, 'ao.json'), JSON.stringify({ w, h, a })); log('그늘(바닥)', w, h); }

// ───────── 묶기 ─────────
// 마당 좌표 (u, y, w) → 게임 좌표 (x, y, z) = (WC - w, y, u - UC)
const Q = 300, UQ = 512, SMALL = .0156, bufs = []; let off = 0; const put = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); while (off % 4) { bufs.push(Buffer.alloc(1)); off++; } const o = off; bufs.push(b); off += b.length; return [o, a.length]; };
const planar = (a, s) => { const n = a.length / s, r = new a.constructor(a.length); for (let k = 0; k < s; k++) { let l = 0; for (let i = 0; i < n; i++) { const v = a[i * s + k]; r[k * n + i] = v - l; l = v; } } return r; }; // 같은 것끼리 모으고 앞 것과의 차이만 → 압축이 잘 됨
function* pack(list, o = {}) {
  const ix = new Map(), P = [], Nn = [], C = [], U = [], A = [], I = [];
  const add = (t, i, flip) => { const p = [WC - t.p[i * 3 + 2], t.p[i * 3 + 1], t.p[i * 3] - UC].map((v) => Math.round(v * Q)), s = flip ? -1 : 1, n = [-t.n[i * 3 + 2], t.n[i * 3 + 1], t.n[i * 3]].map((v) => Math.round(clamp(v * s, -1, 1) * 127)), c = t.c.slice(i * 3, i * 3 + 3).map(srgb8), u = [t.uv[i * 2] - t.du, t.uv[i * 2 + 1] - t.dv].map((v) => Math.round(v * UQ)), a = [o.leaf ? 255 : t.a ? Math.round(t.a[i] * 255) : 235, o.leaf ? 0 : KIND.indexOf(t.k)]; if (p.some((v) => Math.abs(v) > 32767) || u.some((v) => Math.abs(v) > 32767)) throw new Error('너무 큼 ' + t.tag + p + ' ' + u);
    const key = [...p, ...n, ...c, ...u, ...a].join(); let k = ix.get(key); if (k === undefined) { ix.set(key, k = ix.size); P.push(...p); Nn.push(...n); C.push(...c, a[0]); U.push(...u); A.push(a[1]); } return k; };
  let thin = 0; const flat = (p) => { const L = [0, 3, 6].map((i) => { const j = (i + 3) % 9; return Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1], p[i + 2] - p[j + 2]); }); return 2 * area(p) / Math.max(...L, 1e-9) < .003; }; // 실처럼 가는 조각(뚫을 때 생김)은 점선처럼 보여서 버림
  for (const t of list) { if (flat(t.p)) { thin++; continue; } t.du = o.leaf ? 0 : Math.floor(Math.min(t.uv[0], t.uv[2], t.uv[4])); t.dv = o.leaf ? 0 : Math.floor(Math.min(t.uv[1], t.uv[3], t.uv[5])); I.push(add(t, 0), add(t, 1), add(t, 2)); if (t.k === 'raft' || t.two) I.push(add(t, 0, 1), add(t, 2, 1), add(t, 1, 1)); }
  if (thin) log('가는 조각 버림', thin);
  // 칸 나누기까지 미리 해 둠 (게임에서는 읽기만)
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(P, (v) => v / Q), 3)); if (!o.leaf) { g.setAttribute('col', new THREE.BufferAttribute(Uint8Array.from(C), 4, true)); g.setAttribute('aI', new THREE.BufferAttribute(Uint8Array.from(A.flatMap((v) => [v, 0, 0, 0])), 4)); } g.setIndex(new THREE.BufferAttribute(Uint32Array.from(I), 1)); yield* K.cells(g, o.cell || 10, o.tall || 3.4);
  const P0 = P.map((v) => v / Q), small = (p, ix, q) => { let i = q.start; for (; i < q.start + q.count; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => ord[ix[i + k]] * 3), e = [0, 1, 2].map((k) => p[b + k] - p[a + k]), f = [0, 1, 2].map((k) => p[c + k] - p[a + k]); if (Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) > SMALL * 2) break; } return i - q.start; }; // 칸마다 앞쪽의 잔 삼각형 수: 멀면 건너뜀
  // 꼭짓점을 쓰는 차례로 다시 세움
  const J = g.index.array, ren = new Int32Array(ix.size).fill(-1), ord = []; for (let i = 0; i < J.length; i++) { if (ren[J[i]] < 0) { ren[J[i]] = ord.length; ord.push(J[i]); } J[i] = ren[J[i]]; } const re = (a, s) => ord.flatMap((v) => a.slice(v * s, v * s + s)), n = ord.length;
  return { n, m: J.length, p: put(planar(Int16Array.from(re(P, 3)), 3)), nr: put(planar(Int8Array.from(re(Nn, 3)), 3)), c: put(planar(Uint8Array.from(re(C, 4)), 4)), u: put(planar(Int16Array.from(re(U, 2)), 2)), ...(o.leaf ? {} : { k: put(Uint8Array.from(re(A, 1))) }), i: put(planar(Int32Array.from(J), 1)),
    parts: g.userData.parts.flatMap((q) => [q.start, q.count, o.leaf ? 0 : small(P0, J, q), ...[q.box.min, q.box.max].flatMap((v) => v.toArray().map((x) => Math.round(x * 100) / 100))]) };
}
const run = (it) => { let r; do r = it.next(); while (!r.done); return r.value; }, head = { q: Q, uq: UQ, ring: RING };
head.near = run(pack(near)); log('가까운 것', near.length, '꼭짓점', head.near.n); head.far = run(pack(far, { cell: 30, tall: 99 })); log('먼 것', far.length, '꼭짓점', head.far.n);
for (const k in leaf) if (leaf[k].length) { head[k] = run(pack(leaf[k], { leaf: 1, cell: k === 'bush' ? 3 : 8, tall: 99 })); log(k, leaf[k].length, head[k].n); }
{ const q = plaque.map((t) => t.p); head.plaque = { p: plaque.flatMap((t) => [0, 1, 2].flatMap((i) => [WC - t.p[i * 3 + 2], t.p[i * 3 + 1], t.p[i * 3] - UC])), n: [-plaque[0].n[2], plaque[0].n[1], plaque[0].n[0]], u: plaque.flatMap((t) => t.uv) }; void q; }
// 담 밖 땅: 맵 가장자리(높이 0)에서 원본 땅 높이로 이어지는 고리
{ const G = new Float32Array(ground.length * 9); ground.forEach((p, i) => G.set(p, i * 9)); const gb = new Bvh(G), H = (u, w) => { const d = gb.ray(u, 60, w, 0, -1, 0, 200); return d < 200 ? 60 - d : -6; }, M = 96, ts = [0, .02, .06, .12, .2, .32, .46, .62, .8, 1], p = [], u = [], ix = [];
  ts.forEach((t, j) => { for (let i = 0; i < M; i++) { const a = i / M * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), hu = (U1 - U0) / 2 - .02, hw = (W1 - W0) / 2 - .02, cu = (U0 + U1) / 2, cw = (W0 + W1) / 2, r0 = Math.min(hu / Math.abs(c || 1e-9), hw / Math.abs(s || 1e-9)), r = lerp(r0, ringAt(cu + c * 60, cw + s * 60) + 1.5, t), x = cu + c * r, z = cw + s * r, k = clamp((r - r0 - 1) / 12), y = H(x, z) * k * k * (3 - 2 * k) - .03; p.push(WC - z, y, x - UC); u.push((x - (UC - 84)) / 168, (z - (WC - 84)) / 168); if (j) { const A = (j - 1) * M + i, B = (j - 1) * M + (i + 1) % M, C = j * M + i, D = j * M + (i + 1) % M; ix.push(A, B, C, B, D, C); } } });
  head.rim = { p: p.map((v) => +v.toFixed(2)), u: u.map((v) => +v.toFixed(4)), i: ix }; }
const J = Buffer.from(JSON.stringify(head)), pad = Buffer.alloc((4 - (J.length % 4)) % 4, 32), len = Buffer.alloc(4); len.writeUInt32LE(J.length + pad.length); const raw = Buffer.concat([len, J, pad, ...bufs]), gz = zlib.gzipSync(raw, { level: 9 }); fs.writeFileSync(PUB + '/minjok.bin', gz); log('public/minjok.bin', (raw.length / 1e6).toFixed(2) + 'MB →', (gz.length / 1e3).toFixed(0) + 'KB');
