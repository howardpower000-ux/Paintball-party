// 민족교육관(한옥) 맵의 그림. 받은 캠퍼스 3D 파일(민사고-캠퍼스-3D)의 한옥 · 담장 · 정자 · 나무를 실제 크기 그대로 씀.
// 모양은 tools/minjok/bake.mjs가 원본에서 미리 구워 둔 minjok.bin 한 파일(문 뚫기 · 안 채우기 · 엄폐물 · 그늘까지)이고, 여기서는 받아서 올리기만 해요.
//  · minjok.bin          한옥과 나무 (gzip으로 묶은 숫자들. 형식은 bake.mjs의 '묶기')
//  · minjok-ground.webp  마당 바닥 · 담 밖 땅 · 대문 현판
//  · minjok-view.webp    먼 풍경 (원본 3D의 마당 가운데에 서서 둘레를 찍은 것). 지도 자료: © OpenStreetMap 기여자, 고도 SRTM
// 재질 · 빛 · 하늘은 민사고 맵과 같은 도구(kmlakit.js). 게임 규칙(충돌 · 시야 · 봇 길)은 maps.json의 상자가 정함(tools/minjok-map.js)
//
// 파일을 아직 못 받은 채로 판이 시작되면 상자를 색칠해서 먼저 보여 주고, 다 받으면 tick이 조금씩 지어서 바꿔 끼움.
import * as THREE from './vendor/three.module.min.js';
import * as K from './kmlakit.js';

export const ownWalls = true, ownBush = true, splatPull = true; // 담과 덤불을 여기서 그림 · 물감 자국을 눈 쪽으로 조금 당김
const SUN = [-0.085, 0.719, -0.689]; // 원본의 해: 두 팀에게 똑같이 옆(-z)에서 비춤
const url = (f) => new URL('./' + f, import.meta.url).href;
const BOX = [-35, 35, -1, 10, -24, 24]; // 그림자를 찍는 범위
let live = null, DATA = null, getting = null, GROUND = null, VIEW = null;

// ---------- 받기 ----------
async function unzip(r) { // (예전 사파리에는 DecompressionStream이 없음 → 아래의 작은 풀개)
  const raw = new Uint8Array(await r.arrayBuffer()); if (raw[0] !== 31 || raw[1] !== 139) return raw.buffer; // 서버가 이미 풀어서 준 것
  if (typeof DecompressionStream === 'function') return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return gunzip(raw);
}
function get() {
  if (!getting) getting = fetch(url('minjok.bin')).then((r) => { if (!r.ok) throw new Error('minjok.bin ' + r.status); return unzip(r); }).then((b) => { const n = new DataView(b).getUint32(0, true); DATA = { b, at: 4 + n, h: JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) }; }).catch((e) => { console.warn('민족교육관 모양을 못 받음 (10초 뒤 다시)', e); setTimeout(() => { getting = null; if (live) get(); }, 10000); });
  const pic = (f) => { const t = new THREE.Texture(), go = () => new THREE.ImageLoader().load(url(f), (i) => { t.image = i; t.needsUpdate = true; }, undefined, () => setTimeout(go, 10000)); go(); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }; // 못 받으면 10초 뒤 같은 자리에 다시
  if (!GROUND) GROUND = pic('minjok-ground.webp'); if (!VIEW) VIEW = pic('minjok-view.webp');
  return getting;
}
export const pending = () => !!live && (!live.done || !GROUND.image || !VIEW.image);
export function* preload(lite) { get(); if (!live) yield* K.prewarm(lite); for (let i = 0; i < 120 && !DATA; i++) yield 60; } // 대기실에서는 다 받을 때까지 기다렸다가 지음

// 카트의 campus.js와 같은 풀개
function gunzip(s) { const dv = new DataView(s.buffer, s.byteOffset), out = new Uint8Array(dv.getUint32(s.length - 4, true)); let p = 10, b = 0, n = 0, o = 0; if (s[3] & 4) p += 2 + dv.getUint16(p, true); if (s[3] & 8) while (s[p++]); if (s[3] & 16) while (s[p++]); if (s[3] & 2) p += 2;
  const bits = (k) => { while (n < k) { b |= s[p++] << n; n += 8; } const v = b & ((1 << k) - 1); b >>>= k; n -= k; return v; }, LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0], DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577], DX = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const tree = (L) => { const c = new Uint16Array(16), f = new Uint16Array(16), y = new Uint16Array(L.length); for (const l of L) c[l]++; c[0] = 0; for (let i = 1; i < 16; i++) f[i] = f[i - 1] + c[i - 1]; L.forEach((l, i) => { if (l) y[f[l]++] = i; }); return [c, y]; }, sym = ([c, y]) => { let v = 0, f = 0, i = 0; for (let l = 1; l < 16; l++) { if (!n) { b = s[p++]; n = 8; } v |= b & 1; b >>>= 1; n--; const k = c[l]; if (v - k < f) return y[i + v - f]; i += k; f = (f + k) << 1; v <<= 1; } throw new Error('압축이 깨짐'); };
  for (let last = 0; !last;) { last = bits(1); const ty = bits(2); if (!ty) { b = n = 0; const l = dv.getUint16(p, true); p += 4; out.set(s.subarray(p, p + l), o); o += l; p += l; continue; } let lt, dt; if (ty === 1) { lt = tree(Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)); dt = tree(Array(30).fill(5)); } else { const hl = bits(5) + 257, hd = bits(5) + 1, hc = bits(4) + 4, cl = Array(19).fill(0); for (let i = 0; i < hc; i++) cl[[16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15][i]] = bits(3); const ct = tree(cl), L = []; while (L.length < hl + hd) { const v = sym(ct); if (v < 16) L.push(v); else { const w = v === 16 ? L[L.length - 1] : 0; for (let k = v === 16 ? 3 + bits(2) : v === 17 ? 3 + bits(3) : 11 + bits(7); k--;) L.push(w); } } lt = tree(L.slice(0, hl)); dt = tree(L.slice(hl)); }
    for (;;) { const v = sym(lt); if (v < 256) out[o++] = v; else if (v === 256) break; else { let l = LB[v - 257] + bits(LX[v - 257]); const d = sym(dt); let q = o - DB[d] - bits(DX[d]); while (l--) out[o++] = out[q++]; } } }
  return out.buffer; }

// ---------- 묶음 풀기 ----------
const undo = function* (T, [o, n], s) { const a = new T(DATA.b, DATA.at + o, n), r = new T(n), m = n / s; for (let k = 0; k < s; k++) { let v = 0; for (let i = 0; i < m; i++) { v += a[k * m + i]; r[i * s + k] = v; v = r[i * s + k]; if (!(i & 16383)) yield; } } return r; };
function* geo(name, leaf) {
  const H = DATA.h, h = H[name], g = new THREE.BufferGeometry(), q = yield* undo(Int16Array, h.p, 3), P = new Float32Array(q.length); for (let i = 0; i < q.length; i++) { P[i] = q[i] / H.q; if (!(i & 32767)) yield; }
  const u = yield* undo(Int16Array, h.u, 2), U = new Float32Array(u.length); for (let i = 0; i < u.length; i++) U[i] = u[i] / H.uq; yield;
  const n = yield* undo(Int8Array, h.nr, 3), N = new Int8Array(h.n * 4); for (let i = 0; i < h.n; i++) { N[i * 4] = n[i * 3]; N[i * 4 + 1] = n[i * 3 + 1]; N[i * 4 + 2] = n[i * 3 + 2]; } yield;
  const c = yield* undo(Uint8Array, h.c, 4); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  if (leaf) { const C = new Float32Array(h.n * 3), lin = Float32Array.from({ length: 256 }, (_, v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); for (let i = 0; i < h.n; i++) for (let k = 0; k < 3; k++) C[i * 3 + k] = lin[c[i * 4 + k]]; g.setAttribute('color', new THREE.BufferAttribute(C, 3)); }
  else { const k = new Uint8Array(DATA.b, DATA.at + h.k[0], h.n), A = new Uint8Array(h.n * 4); for (let i = 0; i < h.n; i++) A[i * 4] = k[i]; g.setAttribute('col', new THREE.BufferAttribute(c, 4, true)); g.setAttribute('aI', new THREE.BufferAttribute(A, 4)); } yield;
  const ix = yield* undo(Int32Array, h.i, 1); g.setIndex(new THREE.BufferAttribute(h.n > 65535 ? new Uint32Array(ix) : new Uint16Array(ix), 1)); yield;
  const parts = []; for (let i = 0; i < h.parts.length; i += 9) { const v = h.parts.slice(i, i + 9); parts.push({ start: v[0], count: v[1], skip: v[2], box: new THREE.Box3(new THREE.Vector3(v[3], v[4], v[5]), new THREE.Vector3(v[6], v[7], v[8])) }); }
  g.userData.parts = parts; g.boundingBox = new THREE.Box3(); for (const p of parts) g.boundingBox.union(p.box); g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere()); return g;
}

// ---------- 짓기 ----------
export function begin(opt = {}) { K.dispose(); K.begin(!!opt.lite, { sun: SUN, ao: true }); live = { lite: !!opt.lite, map: opt.map, plain: null, it: null, done: false }; get(); }
export const active = () => !!live;
export function end() { if (live && live.it) live.it.return(); K.dispose(); if (GROUND) GROUND.dispose(); live = null; } // (바닥 그림은 그래픽 메모리에서만 내림. 다음에 오면 저절로 다시 올라감)
export const tree = () => new THREE.Group(), box = () => new THREE.Group(), bushFlowers = () => {}; // 모두 build에서 한꺼번에
export function paintGround(g, map, x0, x1, S) { g.fillStyle = '#a99d80'; g.fillRect(0, 0, (x1 - x0) * S, map.d * S); }

const keep = (m, solid = true) => { m.matrixAutoUpdate = false; m.userData.keep = true; m.userData.solid = solid; return m; };
// 받은 모양을 world에 올림
function* real(world) {
  const casters = [], out = K.outMat(), add = (m, solid) => { world.add(keep(m, solid)); return m; };
  const near = add(K.culled(new THREE.Mesh(yield* geo('near'), out)), true); casters.push(near); yield;
  for (const [k, kind] of [['needle', 'needle'], ['leaf', 'leaf'], ['small', 'small'], ['bush', 'small']]) if (DATA.h[k]) { const m = add(K.culled(new THREE.Mesh(yield* geo(k, true), K.leafMat(kind, k === 'bush'))), true); m.userData.cut = true; casters.push(m); yield; }
  if (!live.lite || DATA.h.far) add(K.culled(new THREE.Mesh(yield* geo('far'), out)), false); yield;
  const pic = (uvs, x) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(x.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); if (x.i) g.setIndex(x.i); return g; };
  // 바닥 그림(2048×2048) 안의 자리: 맵 바닥 1385줄, 그 아래 왼쪽 = 담 밖 땅 659점, 오른쪽 = 현판
  const N = 2048, GH = 1385, F = N - GH - 4, gm = K.groundMat(GROUND), rim = DATA.h.rim, U = []; for (let i = 0; i < rim.u.length; i += 2) U.push((1 + rim.u[i] * (F - 2)) / N, 1 - (GH + 5 + rim.u[i + 1] * (F - 2)) / N);
  gm.userData.last = true; const r = add(new THREE.Mesh(pic(U, rim), gm), false); r.renderOrder = 3; r.frustumCulled = false;
  { const p = DATA.h.plaque, m = add(new THREE.Mesh(pic(p.u.map((v, i) => (i % 2 ? 1 - (GH + 8 + (1 - v) * 320) / N : (F + 8 + v * 1024) / N)), p), K.flatMat(GROUND, p.n)), false); m.renderOrder = 0; }
  yield; for (const o of world.children) if (o.isMesh && o.material.userData.last && o !== r) { const uv = o.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (1 - uv.getY(i)) * GH / N); uv.needsUpdate = true; if (o.material.map && o.material.map !== GROUND) o.material.map.dispose(); o.material.dispose(); o.material = gm; o.userData.keep = true; o.renderOrder = 1; o.updateMatrix(); }
  yield; view(world); K.shadowOnce(casters, world, BOX);
}
function view(world) { // minjok-view.webp: 위 줄 = 남(+z)에서 서쪽(-x)을 지나 북(-z)까지, 아래 줄 = 나머지 반. 세로는 원통에 비춘 높이(tan). ring: 방향마다 숲이 시작되는 거리에 세움
  const G = DATA.h.ring, VLO = -0.2, VH = 0.62, EYE = 4.5, N = G.length / 2, p = [], u = [], ix = [];
  for (let r = 0; r < 2; r++) for (let i = 0; i <= N; i++) { const a = -(r * Math.PI + i / N * Math.PI), q = r * N + i, R = (G[q % (2 * N)] + G[(q + 2 * N - 1) % (2 * N)]) / 2, x = Math.sin(a) * R, z = Math.cos(a) * R; for (const v of [0.0016, 0.998]) { p.push(x, EYE + (VLO + VH * v) * R, z); u.push(i / N, (r ? 0 : 0.5) + v * 0.5); } if (i) { const k = (r * (N + 1) + i) * 2; ix.push(k - 2, k, k - 1, k - 1, k, k + 1); } }
  const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); q.setIndex(ix);
  const m = keep(new THREE.Mesh(q, new THREE.MeshBasicMaterial({ map: VIEW, alphaTest: 0.04, transparent: true, fog: false, side: THREE.DoubleSide, forceSinglePass: true })), false); m.frustumCulled = false; m.renderOrder = 4; world.add(m);
  world.add(K.sky());
}
// 파일을 받기 전: 상자를 색칠해서 보여 줌
const PLAIN = { roof: '#2c4866', mroof: '#2c4866', ridge: '#2c4866', proof: '#3a3b40', gdam: '#a9a79c', stub: '#a9a79c', perch: '#a9a79c', base: '#b9b6ab', stone: '#c9c6bb', pav: '#b9b6ab', post: '#7a4632', pcol: '#8a3b2c', wst: '#b27c4a', bed: '#b27c4a', sill: '#a8713f', screen: '#a07a58', jar: '#6e3f28', trunk: '#5b4330', hedge: '#466834', lampp: '#33363c' };
function* plain(world, map) {
  const b = new K.Builder(); for (const q of map.boxes) if (q.kind !== 'nogo') { b.box('wall', q.x - q.sx / 2, q.x + q.sx / 2, q.y0, q.y0 + q.h, q.z - q.sz / 2, q.z + q.sz / 2, PLAIN[q.kind] || '#e9e2d0', 1, { bottom: 1 }); }
  for (const q of map.bushes) b.cyl('wall', q.x, q.z, 0, 1.7, q.r, q.r * 0.6, '#4d7340', 9); yield; const had = world.children.length; yield* K.finishOut(world, [[{ b }]]); live.plain = world.children.slice(had); K.shadowOnce([...live.plain], world, BOX); live.plain = world.children.slice(had); const s = K.sky(); world.add(s); live.plain.push(s);
}
export function* build(world, map) {
  if (!live) begin({ map }); if (DATA) { yield* real(world); live.done = true; } else yield* plain(world, map); live.world = world;
}
export function tick(dt) {
  if (!live || live.done || !DATA || !live.world) return;
  if (!live.it) { live.it = real(live.world); live.made = []; }
  const n = live.world.children.length, until = performance.now() + 4; let r; do r = live.it.next(); while (!r.done && performance.now() < until);
  live.made.push(...live.world.children.slice(n)); for (const o of live.made) o.visible = r.done; // 다 되면 한꺼번에 바꿔 끼움 (경기 중에는 물감 · 로켓이 world에서 빠지므로 차례 번호로 기억하면 안 됨)
  if (r.done) { for (const o of live.plain || []) { live.world.remove(o); if (o.geometry) o.geometry.dispose(); } live.plain = null; live.done = true; live.it = null; live.world.userData.rev = (live.world.userData.rev || 0) + 1; } // (rev: 큰 화면 카메라가 가리는 것을 다시 셈)
}
