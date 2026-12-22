// 3층 학교 맵의 그림: 가을 운동회 날, 창문을 활짝 연 학교. 게임 규칙(충돌 · 시야 · 봇 길)은 maps.json의 상자가 정하고, 여기서는 보이는 모양만 만들어요.
// 상자는 보이는 그대로 막혀야 하니까, 모양을 꾸며도 크기는 상자와 같게 했어요. 뚫린 창에 있는 것(가는 창살 · 바깥으로 연 창짝)만 탄환이 지나가요.
//
// game.js에서 부르는 곳: begin(맵 만들기 시작), paintGround(운동장 바닥 그림), box(상자 모양), build(바닥 · 천장 · 창틀 · 계단 난간 · 지붕 · 담 · 동네 · 하늘), tick(매 화면 움직임).
// ownWalls = 바깥벽(학교 담)을 여기서 그림.
//
// 실내와 실외를 나누는 법: 실내 물건은 IN 덩어리, 실외 물건은 OUT 덩어리에 모음.
//  · IN  : 햇빛 계산을 안 받는 재질. 면 방향과 창문까지의 거리로 밝기를 미리 정해서 넣음(bake) → 하얗고 고른 교실 빛
//  · OUT : 햇빛을 받는 재질 → 밝은 면과 그늘진 면이 또렷한 바깥 빛
// 조각을 만드는 대로 한 덩어리에 바로 담아서(Soup) 학교 전체가 그리기 명령 몇 번이면 됨.
// 그림자: 게임에 실시간 그림자가 없어서, 해 방향으로 상자들을 밀어 낸 모양을 바닥 그림에 미리 구워 넣음(shade). 창으로 든 햇빛 자국도 여기서 나옴.
// 가벼운 그래픽(lite)이면 만국기 · 구름 · 책과 신발 같은 작은 물건 · 먼 건물 일부를 뺌.
import * as THREE from './vendor/three.module.min.js';

let cache = new Map(); // 이번 맵에서 쓰는 재질 · 무늬 (맵을 바꾸면 game.js clearWorld가 정리하고 begin에서 새로 만듦)
let anim = null, LITE = false, MAP = null, IN = null, OUT = null, BRICK = null, SIGN = null, GLASS = null;
export const ownWalls = true;

const SUN = new THREE.Vector3(9, 22, 14).normalize(); // game.js THEMES.school.sunPos와 같은 방향
const SHX = -9 / 22, SHZ = -14 / 22;                  // 높이 1m당 그림자가 밀리는 거리
const F = 3.6, CEIL = 3.3, BX = 16, BZ = 12, TRANS = 2.8, HEAD = 2.6, TOP = 3 * F; // tools/school-map.js와 같은 값
const VX = 6.45, VZ = 4.2;                            // 가운데 홀 구멍
const FC = ['#3fae7d', '#f0893a', '#d9568f'];         // 층 색 (폰 왼쪽 위 층 표시와 같은 계열: 1층 초록 · 2층 주황 · 3층 분홍)
const IVORY = '#f7f2e7', WHITE = '#ffffff', WOOD = '#d9a86a', DARK = '#3b3f46', STEEL = '#aab2b9';
const TEAM = (x) => (x < 0 ? '#2f6fd0' : '#d8433b');
const floorOf = (y) => Math.max(0, Math.min(2, Math.floor((y + 0.05) / F)));
const inside = (x, z) => Math.abs(x) < BX + 0.01 && Math.abs(z) < BZ + 0.01;

function rnd(seed) { let s = Math.abs(Math.round(seed)) % 2147483646 + 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function mat(key, make) { let m = cache.get(key); if (!m) { m = make(); cache.set(key, m); } return m; }
const cols = new Map(), _c = new THREE.Color();
const rgb = (c) => { let q = cols.get(c); if (!q) { _c.set(c); q = [_c.r, _c.g, _c.b]; cols.set(c, q); } return q; };
function canvasTex(w, h, draw, clamp) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

// ---------- 한 덩어리에 담기 ----------
// 실내 밝기: 윗면이 가장 밝고, 창 가까이와 유리 지붕 아래가 밝고, 바닥에 닿는 곳은 조금 어두움
function glow(x, z) { const d = Math.min(BX - Math.abs(x), BZ - Math.abs(z)), sky = Math.max(0, 1 - Math.hypot(Math.max(0, Math.abs(x) - VX), Math.max(0, Math.abs(z) - VZ)) / 3); return 0.87 + 0.13 * Math.max(Math.exp(-Math.max(0, d) / 3.2), sky); }
function bake(nx, ny, nz, x, y, z) {
  const k = nx * nx * 0.8 + nz * nz * 0.92 + ny * ny * (ny > 0 ? 1 : 0.88), h = y - floorOf(y) * F;
  return k * glow(x, z) * (0.88 + 0.12 * Math.min(1, h / 0.9));
}
class Soup {
  constructor(kind) { this.kind = kind; this.lit = kind === 'out' || kind === 'brick'; this.hasC = kind === 'in' || kind === 'out'; this.hasUv = !this.hasC; this.k = 0; this.m = 0; this.cap = 0; this.grow(kind === 'in' ? 65536 : kind === 'out' ? 65536 : 2048); this.ix = new Uint32Array(this.cap * 2); }
  grow(cap) { const up = (a, w) => { const n = new Float32Array(cap * w); if (a) n.set(a); return n; }; this.P = up(this.P, 3); if (this.lit) this.N = up(this.N, 3); if (this.hasC) this.C = up(this.C, 3); if (this.hasUv) this.U = up(this.U, 2); this.cap = cap; }
  // 꼭짓점 하나 (번호를 돌려줌)
  pt(x, y, z, nx, ny, nz, c, u, w) {
    const i = this.k++; if (i >= this.cap) this.grow(this.cap * 2);
    const j = i * 3, P = this.P; P[j] = x; P[j + 1] = y; P[j + 2] = z;
    if (this.lit) { const N = this.N; N[j] = nx; N[j + 1] = ny; N[j + 2] = nz; }
    if (this.hasUv) { this.U[i * 2] = u; this.U[i * 2 + 1] = w; return i; }
    const k = this.kind === 'in' ? bake(nx, ny, nz, x, y, z) : 1, C = this.C;
    C[j] = c[0] * k; C[j + 1] = c[1] * k; C[j + 2] = c[2] * k; return i;
  }
  flatPts(x, Y, z, a, c, q) { for (const [px, pz] of [[-a, -c], [a, -c], [a, c], [-a, -c], [a, c], [-a, c]]) { const i = this.k++; if (i >= this.cap) this.grow(this.cap * 2); const j = i * 3; this.P[j] = x + px; this.P[j + 1] = Y; this.P[j + 2] = z + pz; this.C[j] = q[0]; this.C[j + 1] = q[1]; this.C[j + 2] = q[2]; this.ix[this.m++] = i; } }
  tri(a, b, c) { if (this.m + 3 > this.ix.length) { const n = new Uint32Array(this.ix.length * 2); n.set(this.ix); this.ix = n; } this.ix[this.m++] = a; this.ix[this.m++] = b; this.ix[this.m++] = c; }
  v(x, y, z, nx, ny, nz, c, u, w) { const i = this.pt(x, y, z, nx, ny, nz, c, u, w); if (this.m + 1 > this.ix.length) { const n = new Uint32Array(this.ix.length * 2); n.set(this.ix); this.ix = n; } this.ix[this.m++] = i; }
  // 네 점(왼쪽 아래, 오른쪽 아래, 오른쪽 위, 왼쪽 위 — 앞에서 볼 때)으로 된 면
  quad(a, b, c, d, n, col) { const q = rgb(col || WHITE), x = n[0], y = n[1], z = n[2], i = this.pt(a[0], a[1], a[2], x, y, z, q, a[3] || 0, a[4] || 0); this.pt(b[0], b[1], b[2], x, y, z, q, b[3] || 0, b[4] || 0); this.pt(c[0], c[1], c[2], x, y, z, q, c[3] || 0, c[4] || 0); this.pt(d[0], d[1], d[2], x, y, z, q, d[3] || 0, d[4] || 0); this.tri(i, i + 1, i + 2); this.tri(i, i + 2, i + 3); return this; }
  // 상자 (가운데, 크기). 바닥에 닿은 밑면은 안 보이니 뺌. skip에 적은 면도 뺌 ('t' 'b' 'e'(+x) 'w'(-x) 's'(+z) 'n'(-z))
  box(x, y, z, sx, sy, sz, col, skip = '') {
    const x0 = x - sx / 2, x1 = x + sx / 2, y0 = y - sy / 2, y1 = y + sy / 2, z0 = z - sz / 2, z1 = z + sz / 2, fl = y0 - floorOf(y0) * F;
    if (!skip.includes('t')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], col);
    if (!skip.includes('b') && fl > 0.02) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], col);
    if (!skip.includes('e')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], col);
    if (!skip.includes('w')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], col);
    if (!skip.includes('s')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col);
    if (!skip.includes('n')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], col);
    return this;
  }
  // 앞면 한 장 (책 등 · 사물함 문처럼 붙어 있는 것). dir: 보는 쪽 'e' 'w' 's' 'n'
  flat(dir, x, y, z, w, h, col) {
    const a = w / 2, b = h / 2, [dx, dz, n] = { s: [1, 0, [0, 0, 1]], n: [-1, 0, [0, 0, -1]], e: [0, -1, [1, 0, 0]], w: [0, 1, [-1, 0, 0]] }[dir];
    return this.quad([x - dx * a, y - b, z - dz * a], [x + dx * a, y - b, z + dz * a], [x + dx * a, y + b, z + dz * a], [x - dx * a, y + b, z - dz * a], n, col);
  }
  // 두 점을 잇는 둥근 막대 (끝은 뚫림)
  tube(a, b, r, col, seg = 5, r2 = r) {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), u = new THREE.Vector3(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(), w = d.clone().cross(u), q = rgb(col);
    const k0 = this.k;
    for (let i = 0; i <= seg; i++) { const t = i / seg * 6.2832, cs = Math.cos(t), sn = Math.sin(t), mx = u.x * cs + w.x * sn, my = u.y * cs + w.y * sn, mz = u.z * cs + w.z * sn; this.pt(a[0] + mx * r, a[1] + my * r, a[2] + mz * r, mx, my, mz, q, 0, 0); this.pt(b[0] + mx * r2, b[1] + my * r2, b[2] + mz * r2, mx, my, mz, q, 0, 0); }
    for (let i = 0; i < seg; i++) { const k = k0 + i * 2; this.tri(k, k + 2, k + 3); this.tri(k, k + 3, k + 1); }
    return this;
  }
  // 세워 둔 원기둥 (윗면 있음)
  can(x, y0, z, r, h, col, seg = 10, r2 = r) { this.tube([x, y0, z], [x, y0 + h, z], r, col, seg, r2); const q = rgb(col); for (let i = 0; i < seg; i++) { const A = i / seg * 6.2832, B = (i + 1) / seg * 6.2832; for (const [px, pz] of [[0, 0], [Math.sin(A), Math.cos(A)], [Math.sin(B), Math.cos(B)]]) this.v(x + px * r2, y0 + h, z + pz * r2, 0, 1, 0, q, 0, 0); } return this; }
  // three.js 모양을 그대로 (공 · 잎 덩어리)
  geo(geo, col, x, y, z, sx = 1, sy = sx, sz = sx, ry = 0) {
    const w = weld(geo), P = w.p, N = w.n, I = w.i, q = rgb(col), cs = Math.cos(ry), sn = Math.sin(ry), k0 = this.k;
    for (let j = 0; j < P.length; j += 3) {
      const px = P[j] * sx, pz = P[j + 2] * sz, nx = N[j] / sx, ny = N[j + 1] / sy, nz = N[j + 2] / sz, l = Math.hypot(nx, ny, nz) || 1;
      this.pt(x + px * cs + pz * sn, y + P[j + 1] * sy, z - px * sn + pz * cs, (nx * cs + nz * sn) / l, ny / l, (-nx * sn + nz * cs) / l, q, 0, 0);
    }
    for (let j = 0; j < I.length; j += 3) this.tri(k0 + I[j], k0 + I[j + 1], k0 + I[j + 2]);
    return this;
  }
  mesh(m) {
    const g = new THREE.BufferGeometry(), n = this.k, at = (k, a, w) => g.setAttribute(k, new THREE.BufferAttribute(a.slice(0, n * w), w)); at('position', this.P, 3);
    if (this.lit) at('normal', this.N, 3); if (this.hasC) at('color', this.C, 3); if (this.hasUv) at('uv', this.U, 2);
    g.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(this.ix.subarray(0, this.m)) : this.ix.slice(0, this.m), 1));
    this.P = this.N = this.C = this.U = this.ix = null;
    const o = new THREE.Mesh(g, m); o.matrixAutoUpdate = false; o.userData.keep = true; o.userData.solid = this.kind !== 'glass'; // keep: mergeStatic이 다시 안 합침 · solid: 큰 화면 카메라(caster)는 가리는 것으로 봄
    return o;
  }
}
const welds = new Map(); // 모양마다 겹치는 꼭짓점을 한 번만 (위치와 방향이 같으면 한 점)
function weld(geo) { let w = welds.get(geo); if (w) return w; const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position.array, n = g.attributes.normal.array, seen = new Map(), P = [], N = [], I = []; for (let j = 0; j < p.length; j += 3) { const k = [p[j], p[j + 1], p[j + 2], n[j], n[j + 1], n[j + 2]].join(); let i = seen.get(k); if (i === undefined) { i = P.length / 3; seen.set(k, i); P.push(p[j], p[j + 1], p[j + 2]); N.push(n[j], n[j + 1], n[j + 2]); } I.push(i); } w = { p: P, n: N, i: I }; welds.set(geo, w); return w; }
const ICO0 = new THREE.IcosahedronGeometry(1, 0), ICO1 = new THREE.IcosahedronGeometry(1, 1), BALL = new THREE.SphereGeometry(1, 8, 5);

export function begin(opt = {}) {
  cache = new Map(); LITE = !!opt.lite; MAP = opt.map || null; anim = { t: 0, sky: null };
  IN = new Soup('in'); OUT = new Soup('out'); BRICK = new Soup('brick'); SIGN = new Soup('sign'); GLASS = new Soup('glass');
}
export function active() { return !!anim; }
export function tree() { return new THREE.Group(); }
export function bushFlowers() {}

// ---------- 글자 · 그림 모음 (한 장에 다 넣어서 그리는 횟수 하나). 자리는 [x, y, 너비, 높이] 픽셀 ----------
const SG = {
  name: [0, 0, 768, 96], clock: [768, 0, 128, 128], f1: [896, 0, 64, 64], f2: [960, 0, 64, 64], f3: [896, 64, 64, 64], arrow: [960, 64, 64, 64],
  banner: [0, 96, 768, 80], exit: [0, 176, 256, 64], mat: [256, 176, 256, 64], bus: [512, 176, 256, 64], up2: [768, 128, 128, 64], up3: [896, 128, 128, 64], shed: [768, 192, 256, 48],
  board0: [0, 240, 512, 176], board1: [512, 240, 512, 176],
  note0: [0, 416, 320, 256], note1: [320, 416, 320, 256], vendA: [640, 416, 128, 256], vendB: [768, 416, 128, 256], gateB: [896, 416, 128, 64], gateR: [896, 480, 128, 64], info: [896, 544, 128, 64], court: [896, 608, 128, 64],
  mural0: [0, 672, 512, 160], mural1: [512, 672, 512, 160],
  p0: [0, 832, 256, 48], p1: [256, 832, 256, 48], p2: [512, 832, 256, 48], p3: [768, 832, 256, 48], p4: [0, 880, 256, 48], p5: [256, 880, 256, 48], p6: [512, 880, 256, 48], p7: [768, 880, 256, 48],
  post0: [0, 928, 72, 96], post1: [72, 928, 72, 96], post2: [144, 928, 72, 96], post3: [216, 928, 72, 96], pic0: [288, 928, 96, 96], pic1: [384, 928, 96, 96], keys: [480, 928, 256, 32], score: [480, 960, 256, 64], start: [736, 928, 288, 96],
};
const PLATES = ['급식실', '매점', '2-1 교실', '2-2 교실', '도서관', '과학실', '음악실', '미술실'];
const signTex = () => canvasTex(1024, 1024, (g) => {
  const font = (px, w = 900) => { g.font = `${w} ${px}px "Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",Helvetica,Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; };
  const fill = (k, c) => { const q = SG[k]; g.fillStyle = c; g.fillRect(q[0], q[1], q[2], q[3]); return q; };
  const text = (k, s, px, c, dx = 0, dy = 0) => { const q = SG[k]; font(px); g.fillStyle = c; g.fillText(s, q[0] + q[2] / 2 + dx, q[1] + q[3] / 2 + dy); };
  const clip = (k, fn) => { const q = SG[k]; g.save(); g.beginPath(); g.rect(q[0], q[1], q[2], q[3]); g.clip(); g.translate(q[0], q[1]); fn(q[2], q[3]); g.restore(); };
  const r = rnd(5);
  fill('name', '#1f4a7c'); text('name', '파 티 고 등 학 교', 62, '#ffffff', 0, 4);
  clip('clock', (w) => { g.fillStyle = '#f7f2e7'; g.fillRect(0, 0, w, w); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill(); g.strokeStyle = '#1f4a7c'; g.lineWidth = 7; g.stroke(); g.fillStyle = '#26323f'; for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.beginPath(); g.arc(64 + Math.cos(a) * 45, 64 + Math.sin(a) * 45, i % 3 ? 2.5 : 4.5, 0, 7); g.fill(); } g.strokeStyle = '#26323f'; g.lineCap = 'round'; g.lineWidth = 6; g.beginPath(); g.moveTo(64, 64); g.lineTo(42, 46); g.stroke(); g.lineWidth = 4; g.beginPath(); g.moveTo(64, 64); g.lineTo(84, 28); g.stroke(); });
  [['f1', '1F', '#2b8a57'], ['f2', '2F', '#d9661a'], ['f3', '3F', '#c2347a']].forEach(([k, s, c]) => { fill(k, c); text(k, s, 40, '#ffffff', 0, 3); });
  clip('arrow', () => { g.fillStyle = '#1f9d5a'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(32, 54); g.lineTo(54, 28); g.lineTo(41, 28); g.lineTo(41, 10); g.lineTo(23, 10); g.lineTo(23, 28); g.lineTo(10, 28); g.fill(); });
  clip('banner', (w, h) => { g.fillStyle = '#fff6df'; g.fillRect(0, 0, w, h); g.fillStyle = '#2f6fd0'; g.fillRect(0, 0, 150, h); g.fillStyle = '#d8433b'; g.fillRect(w - 150, 0, 150, h); g.fillStyle = '#ffffff'; font(36); g.fillText('청군', 75, 43); g.fillText('홍군', w - 75, 43); g.fillStyle = '#d2571b'; font(46); g.fillText('가을 페인트볼 운동회', w / 2, 44); });
  const runner = (x, y, s) => { g.save(); g.translate(x, y); g.scale(s, s); g.fillStyle = '#fff'; g.beginPath(); g.arc(4, -17, 5, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 6; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(1, -9); g.lineTo(-3, 4); g.lineTo(7, 11); g.lineTo(4, 22); g.moveTo(-3, 4); g.lineTo(-9, 13); g.lineTo(-19, 13); g.moveTo(1, -8); g.lineTo(12, -2); g.moveTo(0, -8); g.lineTo(-11, -4); g.stroke(); g.restore(); };
  fill('exit', '#12924c'); runner(44, 206, 1); text('exit', '비상구', 44, '#ffffff', 28, 3);
  clip('mat', (w, h) => { g.fillStyle = '#12924c'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffe14a'; for (let x = -20; x < w; x += 32) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 14, h); g.lineTo(x + 22, h - 9); g.lineTo(x + 8, h - 9); g.fill(); } g.fillStyle = '#ffffff'; for (const x of [40, w - 40]) { g.beginPath(); g.moveTo(x, 48); g.lineTo(x + 20, 26); g.lineTo(x + 8, 26); g.lineTo(x + 8, 8); g.lineTo(x - 8, 8); g.lineTo(x - 8, 26); g.lineTo(x - 20, 26); g.fill(); } font(27); g.fillText('뛰어내리기', w / 2, 29); });
  fill('bus', '#f7bd1e'); text('bus', '통학 버스', 44, '#26323f', 0, 3);
  fill('up2', FC[1]); text('up2', '▲ 2층', 34, '#ffffff', 0, 3); fill('up3', FC[2]); text('up3', '▲ 3층', 34, '#ffffff', 0, 3);
  fill('shed', '#2c6a53'); text('shed', '체육 창고', 32, '#ffffff', 0, 3);
  const chalk = (k, title, lines) => clip(k, (w, h) => {
    g.fillStyle = '#b98a4e'; g.fillRect(0, 0, w, h); g.fillStyle = '#24584a'; g.fillRect(8, 8, w - 16, h - 16);
    for (let i = 0; i < 26; i++) { g.fillStyle = 'rgba(255,255,255,.028)'; g.beginPath(); g.ellipse(r() * w, r() * h, 30 + r() * 70, 8 + r() * 20, r() * 3, 0, 7); g.fill(); }
    font(34, 700); g.fillStyle = '#fdf7dc'; g.fillText(title, w / 2, 40); g.strokeStyle = 'rgba(255,240,170,.8)'; g.lineWidth = 2; g.beginPath(); g.moveTo(w / 2 - 130, 62); g.lineTo(w / 2 + 130, 60); g.stroke();
    g.textAlign = 'left'; g.font = '700 23px "Apple SD Gothic Neo","Noto Sans KR",sans-serif'; lines.forEach(([s, c], i) => { g.fillStyle = c; g.fillText(s, 34, 88 + i * 29); });
    g.strokeStyle = '#ffd9e4'; g.lineWidth = 3; g.beginPath(); g.arc(w - 82, 112, 34, 0, 7); g.moveTo(w - 122, 112); g.lineTo(w - 42, 112); g.moveTo(w - 82, 72); g.lineTo(w - 82, 152); g.stroke();
  });
  chalk('board0', '오늘은 운동회!', [['1교시  물감 총 안전 교육', '#ffffff'], ['2교시  거점 점령 작전 회의', '#bfe6ff'], ['주번  청군 전원', '#ffe48a']]);
  chalk('board1', '이기면 떡볶이', [['1교시  조준경 쓰는 법', '#ffffff'], ['2교시  계단에서 살아남기', '#ffc9c2'], ['주번  홍군 전원', '#ffe48a']]);
  const cork = (k, title, bg) => clip(k, (w, h) => {
    g.fillStyle = '#c79358'; g.fillRect(0, 0, w, h); for (let i = 0; i < 500; i++) { g.fillStyle = i % 2 ? 'rgba(90,55,20,.16)' : 'rgba(255,225,170,.2)'; g.fillRect(r() * w, r() * h, 2, 2); }
    g.fillStyle = bg; g.fillRect(0, 0, w, 44); font(27); g.fillStyle = '#ffffff'; g.fillText(title, w / 2, 24);
    const cs = ['#ffffff', '#ffe9a8', '#cfe9ff', '#ffd3dc', '#d6f2d8'];
    for (let j = 0; j < 2; j++) for (let i = 0; i < 4; i++) { const x = 18 + i * 74, y = 58 + j * 98; g.save(); g.translate(x + 30, y + 40); g.rotate((r() - 0.5) * 0.14); g.fillStyle = 'rgba(60,35,10,.25)'; g.fillRect(-28, -36, 62, 82); g.fillStyle = cs[Math.floor(r() * 5)]; g.fillRect(-31, -40, 62, 82); g.fillStyle = ['#2f6fd0', '#d8433b', '#f0a32c', '#3fae7d'][Math.floor(r() * 4)]; if (r() < 0.5) g.fillRect(-23, -31, 46, 30); else { g.beginPath(); g.arc(0, -14, 17, 0, 7); g.fill(); } g.fillStyle = 'rgba(50,55,65,.55)'; for (let q = 0; q < 4; q++) g.fillRect(-23, 8 + q * 8, 30 + r() * 16, 3); g.fillStyle = '#d8433b'; g.beginPath(); g.arc(0, -38, 4, 0, 7); g.fill(); g.restore(); }
  });
  cork('note0', '학교 소식', '#2c7fb8'); cork('note1', '우리들의 작품', '#c65a94');
  const vend = (k, a, b, s) => clip(k, (w, h) => {
    g.fillStyle = a; g.fillRect(0, 0, w, h); g.fillStyle = b; g.fillRect(0, 0, w, 34); font(23); g.fillStyle = '#fff'; g.fillText(s, w / 2, 19); g.fillStyle = '#16222e'; g.fillRect(10, 42, w - 20, 132);
    const cs = ['#e8473c', '#3b8fe0', '#f4b52e', '#43b26a', '#ece7df', '#9a5fd0']; for (let j = 0; j < 3; j++) { for (let i = 0; i < 6; i++) { g.fillStyle = cs[Math.floor(r() * 6)]; g.fillRect(16 + i * 17, 52 + j * 42, 12, 25); g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(18 + i * 17, 54 + j * 42, 3, 21); } g.fillStyle = '#5c6b78'; g.fillRect(12, 79 + j * 42, w - 24, 4); }
    g.fillStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.moveTo(30, 42); g.lineTo(62, 42); g.lineTo(26, 174); g.lineTo(10, 174); g.lineTo(10, 110); g.fill(); g.fillStyle = '#20262c'; g.fillRect(16, 204, w - 32, 32); g.fillStyle = '#dfe5e9'; g.fillRect(w - 34, 182, 18, 14);
  });
  vend('vendA', '#d8433b', '#a92c28', '음료수'); vend('vendB', '#2f6fd0', '#214f9c', '시원한 물');
  fill('gateB', '#2f6fd0'); text('gateB', '청군 문', 32, '#fff', 0, 3); fill('gateR', '#d8433b'); text('gateR', '홍군 문', 32, '#fff', 0, 3);
  fill('info', '#1f4a7c'); text('info', '안 내', 34, '#fff', 0, 3); fill('court', '#f0893a'); text('court', '응원석', 34, '#fff', 0, 3);
  // 벽화
  clip('mural0', (w, h) => { const s = g.createLinearGradient(0, 0, 0, h); s.addColorStop(0, '#8fd0f2'); s.addColorStop(1, '#e8f7ff'); g.fillStyle = s; g.fillRect(0, 0, w, h); g.fillStyle = '#ffcf3d'; g.beginPath(); g.arc(70, 44, 26, 0, 7); g.fill(); g.fillStyle = '#ffffff'; for (const [x, y] of [[170, 34], [330, 46], [450, 28]]) for (const d of [-20, 0, 20]) { g.beginPath(); g.arc(x + d, y - (d ? 0 : 8), 16, 0, 7); g.fill(); } g.fillStyle = '#8bcf6b'; g.beginPath(); g.ellipse(120, h + 20, 220, 80, 0, 0, 7); g.fill(); g.fillStyle = '#6dbb5c'; g.beginPath(); g.ellipse(400, h + 26, 240, 84, 0, 0, 7); g.fill(); const kid = (x, c, hd) => { g.fillStyle = '#ffd9b5'; g.beginPath(); g.arc(x, 88, 11, 0, 7); g.fill(); g.fillStyle = hd; g.beginPath(); g.arc(x, 84, 11.5, Math.PI, 0); g.fill(); g.fillStyle = c; g.fillRect(x - 9, 99, 18, 24); g.strokeStyle = c; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.moveTo(x - 8, 104); g.lineTo(x - 21, 112); g.moveTo(x + 8, 104); g.lineTo(x + 21, 112); g.stroke(); g.strokeStyle = '#4a5361'; g.beginPath(); g.moveTo(x - 4, 124); g.lineTo(x - 5, 138); g.moveTo(x + 4, 124); g.lineTo(x + 5, 138); g.stroke(); }; ['#e8473c', '#3b8fe0', '#f4b52e', '#9a5fd0', '#43b26a', '#f0893a', '#e46fa0'].forEach((c, i) => kid(120 + i * 44, c, i % 2 ? '#3c2a20' : '#23211f')); });
  clip('mural1', (w, h) => { g.fillStyle = '#22335c'; g.fillRect(0, 0, w, h); for (let i = 0; i < 70; i++) { g.fillStyle = 'rgba(255,255,255,' + (0.3 + r() * 0.7) + ')'; g.fillRect(r() * w, r() * h, 2, 2); } const pl = (x, y, q, c, c2) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, q, 0, 7); g.fill(); g.fillStyle = c2; g.beginPath(); g.ellipse(x - q * 0.2, y + q * 0.25, q * 0.6, q * 0.2, 0.3, 0, 7); g.fill(); }; pl(84, 82, 42, '#f29b50', '#ffc689'); pl(238, 46, 22, '#7fd0c2', '#b8efe5'); pl(420, 100, 50, '#d9688f', '#f7a6bf'); g.strokeStyle = '#ffe29a'; g.lineWidth = 6; g.beginPath(); g.ellipse(420, 100, 76, 16, -0.25, 0, 7); g.stroke(); g.save(); g.translate(300, 96); g.rotate(0.6); g.fillStyle = '#f5f7fa'; g.beginPath(); g.ellipse(0, 0, 15, 38, 0, 0, 7); g.fill(); g.fillStyle = '#e8473c'; g.beginPath(); g.moveTo(-14, -16); g.quadraticCurveTo(0, -56, 14, -16); g.fill(); g.fillRect(-24, 18, 10, 20); g.fillRect(14, 18, 10, 20); g.fillStyle = '#3b8fe0'; g.beginPath(); g.arc(0, -4, 7, 0, 7); g.fill(); g.fillStyle = '#ffcf3d'; g.beginPath(); g.moveTo(-9, 36); g.lineTo(0, 64); g.lineTo(9, 36); g.fill(); g.restore(); });
  PLATES.forEach((s, i) => { const k = 'p' + i, q = fill(k, '#fffdf6'); g.fillStyle = FC[i < 2 ? 0 : i < 4 ? 1 : 2]; g.fillRect(q[0], q[1], 40, 48); g.fillRect(q[0], q[1] + 43, 256, 5); text(k, s, 30, '#26323f', 18, 0); });
  [['post0', '#ffe48a', '#e8473c', '뛰지 마!'], ['post1', '#cfe9ff', '#2f6fd0', '독서왕'], ['post2', '#d6f2d8', '#2c8a57', '운동회'], ['post3', '#ffd3dc', '#c2347a', '동아리']].forEach(([k, a, b, s]) => { clip(k, (w, h) => { g.fillStyle = a; g.fillRect(0, 0, w, h); g.fillStyle = b; g.beginPath(); g.arc(w / 2, 36, 21, 0, 7); g.fill(); g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(w / 2 - 7, 24); g.lineTo(w / 2 + 13, 36); g.lineTo(w / 2 - 7, 48); g.fill(); g.fillStyle = b; font(17); g.fillText(s, w / 2, 78); }); });
  clip('pic0', (w) => { g.fillStyle = '#f3e3c3'; g.fillRect(0, 0, w, w); g.fillStyle = '#7fb8d8'; g.fillRect(6, 6, 84, 46); g.fillStyle = '#e9a23c'; g.beginPath(); g.moveTo(6, 60); g.lineTo(38, 26); g.lineTo(62, 50); g.lineTo(76, 38); g.lineTo(90, 56); g.lineTo(90, 90); g.lineTo(6, 90); g.fill(); g.fillStyle = '#d8433b'; g.beginPath(); g.arc(70, 22, 8, 0, 7); g.fill(); });
  clip('pic1', (w) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, w); for (let i = 0; i < 16; i++) { g.fillStyle = ['#2f6fd0', '#d8433b', '#f0b52e', '#3fae7d', '#9a5fd0'][i % 5]; g.beginPath(); g.arc(12 + r() * 72, 12 + r() * 72, 3 + r() * 11, 0, 7); g.fill(); } });
  clip('keys', (w, h) => { g.fillStyle = '#fdfcf8'; g.fillRect(0, 0, w, h); g.fillStyle = '#23242a'; for (let i = 0; i < 28; i++) { g.fillRect(i * 9.14, 0, 1, h); if (![2, 6].includes(i % 7)) g.fillRect(i * 9.14 + 6.4, 0, 5, 19); } });
  fill('score', '#20262e'); text('score', '청 0 : 0 홍', 40, '#ffd23a', 0, 3);
  clip('start', (w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = '#1d2a36'; for (let j = 0; j < 2; j++) for (let i = 0; i < 12; i++) if ((i + j) % 2) { g.fillRect(i * 24, j * 12, 24, 12); g.fillRect(i * 24, h - 24 + j * 12, 24, 12); } font(38); g.fillText('운 동 장', w / 2, 50); });
}, true);
// 글자판. dir: 보는 쪽 'e'(+x를 봄) 'w' 's'(+z) 'n' 'u'(바닥에 눕힘, 글자 아래쪽이 +z) · turn: 눕혔을 때 도는 방향(라디안)
function sign(k, w, h, x, y, z, dir, turn = 0) {
  const q = SG[k], e = 1, u0 = (q[0] + e) / 1024, u1 = (q[0] + q[2] - e) / 1024, v1 = 1 - (q[1] + e) / 1024, v0 = 1 - (q[1] + q[3] - e) / 1024, a = w / 2, b = h / 2;
  const P = dir === 's' ? [[-a, 0], [a, 0]].map(([u]) => [x + u, z]) : dir === 'n' ? [[x + a, z], [x - a, z]] : dir === 'e' ? [[x, z + a], [x, z - a]] : [[x, z - a], [x, z + a]];
  if (dir === 'u') {
    const c = Math.cos(turn), s = Math.sin(turn), R = (px, pz, u, v) => [x + px * c + pz * s, y, z - px * s + pz * c, u, v];
    SIGN.quad(R(-a, b, u0, v0), R(a, b, u1, v0), R(a, -b, u1, v1), R(-a, -b, u0, v1), [0, 1, 0]); return;
  }
  SIGN.quad([P[0][0], y - b, P[0][1], u0, v0], [P[1][0], y - b, P[1][1], u1, v0], [P[1][0], y + b, P[1][1], u1, v1], [P[0][0], y + b, P[0][1], u0, v1], [0, 0, 1]);
}
// 유리 한 장(흰 테두리 포함): 네 점
const pane = (a, b, c, d) => GLASS.quad([...a, 0.01, 0.01], [...b, 0.99, 0.01], [...c, 0.99, 0.99], [...d, 0.01, 0.99], [0, 0, 1]);

// ---------- 상자 모양 ----------
// 긴 쪽을 u, 짧은 쪽을 v로 보고 그리는 도구 (y는 바닥에서 잰 높이의 가운데)
function local(b, S) {
  const lx = b.sx >= b.sz, y0 = b.y0;
  const f = (u, y, v, su, sy, sv, c, skip) => (lx ? S.box(b.x + u, y0 + y, b.z + v, su, sy, sv, c, skip) : S.box(b.x + v, y0 + y, b.z + u, sv, sy, su, c, skip));
  f.L = Math.max(b.sx, b.sz); f.W = Math.min(b.sx, b.sz); f.lx = lx;
  f.at = (u, y, v) => (lx ? [b.x + u, y0 + y, b.z + v] : [b.x + v, y0 + y, b.z + u]);
  f.dir = (s) => (lx ? (s > 0 ? 's' : 'n') : s > 0 ? 'e' : 'w'); // v쪽을 보는 방향
  f.face = (u, y, v, w, h, c, s) => { const p = f.at(u, y, v); S.flat(f.dir(s), p[0], p[1], p[2], w, h, c); };
  f.sign = (k, w, h, u, y, v, s) => { const p = f.at(u, y, v); sign(k, w, h, p[0], p[1], p[2], f.dir(s)); };
  return f;
}
const hue = (list, r) => list[Math.floor(r() * list.length) % list.length];
const BOOK = ['#c8443a', '#2f6fb0', '#e2a93a', '#3f9168', '#8a5aa8', '#d9d2c2', '#d8763a', '#4b5a78'];
export function box(b) { shape(b); return new THREE.Group(); }

function shape(b) {
  const { x, z, sx, sz, h, y0 } = b, k = floorOf(y0), r = rnd(x * 13 + z * 31 + y0 * 7 + 5), orig = z > 0; // orig: 남쪽 방(급식실 · 도서관 · 음악실), 아니면 북쪽 방(매점 · 과학실 · 미술실)
  const isIn = inside(x, z), S = isIn ? IN : OUT, B = (dx, y, dz, a, c, d, col, skip) => S.box(x + dx, y0 + y, z + dz, a, c, d, col, skip), f = local(b, S);
  switch (b.kind) {
    case 'slab': case 'roof': case 'transom': return; // build에서 한꺼번에
    case 'sill': { // 바깥벽 창턱: 바깥쪽은 벽돌(1층) · 색 판(2 · 3층), 안쪽은 흰 벽
      const ax = sx < sz, o = ax ? Math.sign(x) : Math.sign(z), L = ax ? sz : sx, half = 0.125;
      const put = (T, off, t, y, hh, u, len, c, skip) => (ax ? T.box(x + o * off, y0 + y, z + u, t, hh, len, c, skip) : T.box(x + u, y0 + y, z + o * off, len, hh, t, c, skip));
      const inner = ax ? (o > 0 ? 'e' : 'w') : o > 0 ? 's' : 'n', outer = ax ? (o > 0 ? 'w' : 'e') : o > 0 ? 'n' : 's';
      put(IN, -half / 2, half, h / 2, h, 0, L, IVORY, inner); put(IN, -half - 0.012, 0.024, 0.2, 0.4, 0, L, FC[k], inner);
      if (k === 0) brickBox(ax ? x + o * half / 2 : x, y0 + h / 2, ax ? z : z + o * half / 2, ax ? half : L, h, ax ? L : half);
      else {
        const n = Math.max(1, Math.round(L / 1.2)), w = L / n, pal = ax ? (o < 0 ? ['#f4f1ea', '#5b95dd', '#f4f1ea', '#8fbcec', '#2f6fd0'] : ['#f4f1ea', '#e87a66', '#f4f1ea', '#f2a68f', '#d8433b']) : ['#f4f1ea', '#f2c14e', '#f4f1ea', '#5fbfa8', '#f4f1ea', '#f09a56'];
        for (let i = 0; i < n; i++) put(OUT, half / 2, half, h / 2, h, -L / 2 + w * (i + 0.5), w, hue(pal, r), outer + 't');
      }
      put(OUT, 0.02, 0.33, h - 0.02, 0.05, 0, L, WHITE); // 창턱 덮개
      return;
    }
    case 'pier': { // 바깥벽 기둥
      const w = Math.min(sx, sz) > 0.4;
      OUT.box(x, y0 + h / 2, z, sx, h, sz, '#f4f1ea');
      const ix = Math.sign(x), iz = Math.sign(z), e = 0.012; // 안쪽 면만 실내 빛으로 덮음
      if (Math.abs(x) > BX - 0.5) IN.box(x - ix * (0.13 / 2 + e / 2), y0 + h / 2, z, sx - 0.13 + e, h, sz + (w ? 0 : 2 * e), IVORY, ix > 0 ? 'e' : 'w');
      if (Math.abs(z) > BZ - 0.5) IN.box(x, y0 + h / 2, z - iz * (0.13 / 2 + e / 2), sx + (w ? 0 : 2 * e), h, sz - 0.13 + e, IVORY, iz > 0 ? 's' : 'n');
      return;
    }
    case 'ipier': // 안쪽 기둥: 층 번호
      B(0, h / 2, 0, sx, h, sz, IVORY); B(0, 0.2, 0, sx + 0.03, 0.4, sz + 0.03, FC[k]);
      for (const [d, dx, dz] of [['e', 1, 0], ['w', -1, 0], ['s', 0, 1], ['n', 0, -1]]) sign('f' + (k + 1), 0.34, 0.34, x + dx * (sx / 2 + 0.008), y0 + 2.2, z + dz * (sz / 2 + 0.008), d);
      return;
    case 'iwall': { // 꽉 막힌 벽: 칠판(2층 교실 쪽) · 포스터
      f(0, h / 2, 0, f.L, h, f.W, IVORY); f(0, 0.2, 0, f.L, 0.4, f.W + 0.03, FC[k]); f(0, h - 0.05, 0, f.L, 0.1, f.W + 0.03, WHITE);
      const s = x < 0 ? -1 : 1; // 교실이 있는 쪽
      if (k === 1) { f.sign(orig ? 'board0' : 'board1', 3.9, 1.34, 0, 1.65, s * (f.W / 2 + 0.02), s); f(0, 0.95, s * (f.W / 2 + 0.05), 3.9, 0.04, 0.1, WOOD); f(1.1, 0.985, s * (f.W / 2 + 0.05), 0.2, 0.05, 0.08, '#4a6fa8'); }
      if (f.L > 1.2) for (let i = 0; i < (k === 1 ? 3 : 1); i++) { const u = k === 1 ? (i - 1) * 1.5 : 0; f.sign('post' + ((i + k + (orig ? 0 : 2)) % 4), 0.66, 0.88, u, 1.6, -s * (f.W / 2 + 0.012), -s); if (k !== 1) f.sign('post' + ((k + 1 + (orig ? 0 : 2)) % 4), 0.66, 0.88, u, 1.6, s * (f.W / 2 + 0.012), s); }
      return;
    }
    case 'isill': f(0, h / 2, 0, f.L, h, f.W, IVORY); f(0, 0.2, 0, f.L, 0.4, f.W + 0.03, FC[k]); f(0, h - 0.02, 0, f.L, 0.045, f.W + 0.08, WOOD); return;
    case 'ihead': f(0, h / 2, 0, f.L, h, f.W, IVORY); f(0, 0.03, 0, f.L, 0.06, f.W + 0.04, WOOD); return;
    case 'step': { // 계단 한 칸: 밝은 돌 + 층 색 앞코
      const ax = b.d < 2, s = b.d === 0 || b.d === 2 ? -1 : 1, c = FC[Math.min(2, k + 1)];
      B(0, h / 2, 0, sx, h, sz, '#efe9dc'); B(ax ? s * (sx / 2 - 0.03) : 0, h - 0.028, ax ? 0 : s * (sz / 2 - 0.03), ax ? 0.075 : sx - 0.02, 0.066, ax ? sz - 0.02 : 0.075, c);
      return;
    }
    case 'ostep': { const s = b.d === 2 ? -1 : 1; B(0, h / 2, 0, sx, h, sz, '#cfcac0'); B(0, h - 0.028, s * (sz / 2 - 0.03), sx - 0.02, 0.066, 0.075, TEAM(x)); return; }
    case 'srail': return; // 계단 난간은 build에서 비스듬히 한 줄로
    case 'rail': { // 가는 난간: 손잡이 + 가는 살 (탄환은 지나감)
      const n = Math.max(1, Math.round(f.L / 1.3)), c = isIn ? '#eef1f2' : WHITE;
      f(0, h - 0.03, 0, f.L, 0.06, 0.07, isIn ? WOOD : '#b98a52'); for (const y of [0.12, 0.42, 0.72]) f(0, y, 0, f.L, 0.024, 0.024, c, f.lx ? 'ew' : 'ns');
      for (let i = 0; i <= n; i++) f(-f.L / 2 + 0.025 + i * (f.L - 0.05) / n, h / 2 - 0.03, 0, 0.04, h - 0.06, 0.04, c, 'tb');
      return;
    }
    case 'para': // 흰 판 난간 (엄폐)
      f(0, (h - 0.06) / 2, 0, f.L, h - 0.06, f.W, isIn ? '#f3eee2' : '#f4f1ea'); f(0, 0.62, 0, f.L, 0.16, f.W + 0.02, isIn ? FC[k] : TEAM(x)); f(0, h - 0.03, 0, f.L, 0.06, f.W + 0.05, isIn ? WOOD : '#b98a52');
      return;
    // ----- 1층 -----
    case 'shoes': { // 신발장
      f(0, h / 2, 0, f.L, h, f.W, '#c9955a'); const n = 5, m = 6;
      for (const s of [-1, 1]) for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
        const w = f.L / n, hh = (h - 0.1) / m, u = -f.L / 2 + w * (i + 0.5), y = 0.06 + hh * (j + 0.5);
        f.face(u, y, s * (f.W / 2 + 0.004), w - 0.04, hh - 0.045, '#6b4726', s);
        if (!LITE && r() < 0.62) { const c = hue(['#ffffff', '#d8433b', '#2f6fd0', '#2c2f35', '#f0b52e', '#e88fb0'], r); for (const d of [-0.07, 0.07]) f.face(u + d, y - hh / 2 + 0.075, s * (f.W / 2 + 0.01), 0.095, 0.085, c, s); }
      }
      return;
    }
    case 'desk1': f(0, h / 2, 0, f.L, h, f.W, '#e8dcc4'); f(0, h - 0.03, 0, f.L + 0.06, 0.06, f.W + 0.06, WOOD); for (const s of [-1, 1]) { f(0, 0.5, s * (f.W / 2 + 0.006), f.L - 0.2, 0.72, 0.012, FC[0]); f.sign('info', 0.9, 0.45, 0, 0.55, s * (f.W / 2 + 0.02), s); } f(0.55, h + 0.18, 0, 0.5, 0.32, 0.04, DARK); f(0.55, h + 0.02, 0, 0.2, 0.04, 0.16, DARK); return;
    case 'trophy': { // 트로피 진열장
      f(0, 0.22, 0, f.L, 0.44, f.W, '#8a5a34'); f(0, h - 0.06, 0, f.L, 0.12, f.W, '#8a5a34'); f(0, h / 2, 0, f.L - 0.02, h - 0.5, 0.2, '#27405f');
      for (const e of [-1, 1]) f(e * (f.L / 2 - 0.03), h / 2, 0, 0.06, h - 0.5, f.W, '#a8713f');
      for (const s of [-1, 1]) for (const y of [0.47, 0.98, 1.46]) { if (y > 0.5) f(0, y - 0.02, s * 0.22, f.L - 0.08, 0.03, 0.24, '#dfe9ee'); for (let i = 0; i < 4; i++) { const u = -0.7 + i * 0.46, p = f.at(u, y, s * 0.22), c = i % 3 === 1 ? '#d7dde2' : '#f2bd3a', q = 0.8 + r() * 0.35; if (!LITE) { S.can(p[0], p[1], p[2], 0.055, 0.05, '#4a3526', 5); S.can(p[0], p[1] + 0.05, p[2], 0.02, 0.09 * q, c, 4); } S.can(p[0], p[1] + 0.05 + 0.09 * q, p[2], 0.035, 0.15 * q, c, LITE ? 4 : 6, 0.085); } }
      return;
    }
    case 'iplanter': case 'oplanter': { // 화분
      const out = b.kind === 'oplanter'; f(0, 0.26, 0, f.L, 0.52, f.W, out ? '#b98a52' : '#f6f3ec'); f(0, 0.5, 0, f.L + 0.03, 0.06, f.W + 0.03, out ? '#8f6536' : '#dcd6c8'); f(0, 0.62, 0, f.L - 0.14, 0.4, f.W - 0.14, '#3f7a45');
      const n = Math.round(f.L / 0.3); for (let i = 0; i < n; i++) { const p = f.at(-f.L / 2 + 0.2 + i * (f.L - 0.4) / (n - 1), 0.76 + r() * 0.1, (r() - 0.5) * f.W * 0.4), q = 0.2 + r() * 0.1; S.geo(ICO0, hue(['#4f9a52', '#3f8748', '#67ad58', out ? '#e8b63c' : '#5aa364'], r), p[0], p[1], p[2], q, q * 1.05, q, r() * 3); }
      return;
    }
    case 'ibench': case 'obench': { const c = isIn ? FC[k] : '#c9803e'; f(0, 0.42, 0.04, f.L, 0.07, f.W - 0.1, c); f(0, 0.63, -f.W / 2 + 0.05, f.L, 0.34, 0.06, c); for (const u of [-0.42, 0, 0.42]) f(u * f.L, 0.2, 0, 0.08, 0.4, f.W - 0.06, '#59616a'); return; }
    case 'mtable': { // 급식 식탁
      f(0, h - 0.03, 0, f.L, 0.05, 0.66, '#f8f5ec'); f(0, h - 0.06, 0, f.L - 0.04, 0.03, 0.62, FC[0]); for (const u of [-0.8, 0, 0.8]) f(u, 0.36, 0, 0.08, 0.7, 0.4, STEEL); f(0, 0.12, 0, f.L - 0.3, 0.06, 0.08, STEEL);
      for (const s of [-1, 1]) for (const u of [-0.9, -0.3, 0.3, 0.9]) { const p = f.at(u, 0, s * 0.43); S.can(p[0], p[1] + 0.38, p[2], 0.12, 0.06, orig ? '#f2b43c' : '#57b8d0', LITE ? 5 : 8); S.can(p[0], p[1], p[2], 0.03, 0.38, STEEL, 4); }
      if (!LITE) for (const [u, v] of [[-0.85, 0.12], [0.3, -0.12], [0.9, 0.1]]) { f(u, h + 0.005, v, 0.34, 0.02, 0.24, '#c7ced4'); f(u - 0.08, h + 0.025, v, 0.12, 0.03, 0.12, hue(['#e8473c', '#f0b52e', '#7bb661'], r)); f(u + 0.08, h + 0.025, v, 0.1, 0.03, 0.14, '#fffaf0'); }
      return;
    }
    case 'counter': f(0, h / 2, 0, f.L, h, f.W, '#c9d0d6'); f(0, h - 0.02, 0, f.L + 0.04, 0.04, f.W + 0.04, '#eef2f4'); for (const s of [-1, 1]) f(0, 0.5, s * (f.W / 2 + 0.006), f.L - 0.14, 0.7, 0.012, orig ? '#f2b43c' : '#57b8d0'); for (const u of [-0.5, 0, 0.5]) f(u, h + 0.01, 0, 0.4, 0.03, 0.46, hue(['#b5532c', '#f0d28a', '#6fae5a'], r)); return;
    case 'vend': { const s = x < 0 === orig ? (orig ? 1 : -1) : orig ? 1 : -1, w = f.L / 2; for (const i of [0, 1]) { const u = (i - 0.5) * w, c = i ? '#2f6fd0' : '#d8433b'; f(u, h / 2, 0, w - 0.03, h, f.W, c); f.sign(i ? 'vendB' : 'vendA', w - 0.05, h - 0.1, u, h / 2, s * (f.W / 2 + 0.008), s); } return; }
    case 'notice': f(0, h / 2 + 0.1, 0, f.L, h - 0.2, 0.08, '#8a5a34'); f(0, 0.09, 0, f.L, 0.18, f.W, '#8a5a34'); for (const e of [-1, 1]) f(e * (f.L / 2 - 0.05), h / 2, 0, 0.1, h, f.W, '#a8713f'); f(0, h - 0.05, 0, f.L, 0.1, f.W, '#a8713f'); for (const s of [-1, 1]) f.sign((k + (s > 0 ? 1 : 0)) % 2 ? 'note1' : 'note0', f.L - 0.22, h - 0.36, 0, h / 2 + 0.04, s * 0.05, s); return;
    case 'sofa': { const c = ['#4fae9b', '#f0a24a', '#d97ba0'][k], d = ['#3f8f80', '#d68733', '#bd6186'][k]; f(0, 0.2, 0, f.L, 0.28, f.W, d); f(0, h / 2, -f.W / 2 + 0.11, f.L, h, 0.22, c); for (const e of [-1, 1]) f(e * (f.L / 2 - 0.08), 0.3, 0.02, 0.16, 0.6, f.W - 0.04, d); const n = Math.max(2, Math.round(f.L / 0.7)), w = (f.L - 0.36) / n; for (let i = 0; i < n; i++) f(-f.L / 2 + 0.18 + w * (i + 0.5), 0.41, 0.1, w - 0.03, 0.16, f.W - 0.26, c); return; }
    // ----- 2층 -----
    case 'lockers': { // 사물함
      f(0, h / 2, 0, f.L, h, f.W, '#dfe4e6'); f(0, 0.04, 0, f.L + 0.01, 0.08, f.W + 0.01, '#59616a'); const n = Math.round(f.L / 0.38), w = f.L / n, pal = k === 1 ? ['#f0893a', '#f6b06f', '#f3ede2'] : ['#d9568f', '#ec93b6', '#f3ede2'];
      for (const s of [-1, 1]) for (let i = 0; i < n; i++) for (const j of [0, 1]) { const u = -f.L / 2 + w * (i + 0.5), y = 0.1 + (h - 0.14) * (j + 0.5) / 2; f.face(u, y, s * (f.W / 2 + 0.006), w - 0.03, (h - 0.14) / 2 - 0.03, pal[(i * 2 + j + (s > 0 ? 1 : 0)) % 3], s); if (!LITE) { f.face(u + s * w * 0.28, y, s * (f.W / 2 + 0.012), 0.025, 0.1, '#4a5158', s); f.face(u, y + 0.28, s * (f.W / 2 + 0.012), w * 0.5, 0.07, '#fffdf6', s); } }
      return;
    }
    case 'rtable': S.can(x, y0 + h - 0.05, z, 0.46, 0.05, '#fbf7ee', 14); S.can(x, y0, z, 0.05, h - 0.05, STEEL, 6); S.can(x, y0, z, 0.26, 0.04, STEEL, 10); for (const [dx, dz] of [[0.48, 0.48], [-0.48, 0.48], [0.48, -0.48], [-0.48, -0.48]]) { S.can(x + dx, y0 + 0.4, z + dz, 0.16, 0.07, hue(['#f0893a', '#4fae9b', '#f2c14e'], r), 8); S.can(x + dx, y0, z + dz, 0.03, 0.4, STEEL, 4); } return;
    case 'desk': { // 책상 둘 + 의자 (칠판을 봄)
      const s = x < 0 ? 1 : -1;
      for (const v of [-0.33, 0.33]) {
        B(s * 0.22, h - 0.02, v, 0.5, 0.04, 0.6, '#dfb277'); B(s * 0.22, h - 0.12, v, 0.44, 0.13, 0.54, '#b9c0c6'); B(s * 0.44, 0.42, v, 0.02, 0.4, 0.5, '#c5ccd1'); for (const [a, c] of LITE ? [[0.03, -0.26], [0.03, 0.26]] : [[0.03, -0.26], [0.03, 0.26], [0.42, -0.26], [0.42, 0.26]]) B(s * a, 0.3, v + c, 0.035, 0.6, 0.035, '#7d868e');
        B(-s * 0.24, 0.43, v, 0.38, 0.03, 0.4, '#d3a164'); B(-s * 0.44, 0.63, v, 0.03, 0.22, 0.4, '#d3a164'); for (const [a, c] of LITE ? [[-0.43, -0.17], [-0.43, 0.17]] : [[-0.08, -0.17], [-0.08, 0.17], [-0.43, -0.17], [-0.43, 0.17]]) B(s * a, a < -0.4 ? 0.32 : 0.21, v + c, 0.03, a < -0.4 ? 0.64 : 0.42, 0.03, '#7d868e');
        if (!LITE && r() < 0.8) { B(s * (0.14 + r() * 0.12), h + 0.015, v + (r() - 0.5) * 0.2, 0.2, 0.03, 0.26, hue(BOOK, r)); if (r() < 0.6) B(-s * 0.3, 0.6, v, 0.18, 0.3, 0.28, hue(BOOK, r)); }
      }
      return;
    }
    case 'podium': B(0, h / 2 - 0.03, 0, sx - 0.06, h - 0.06, sz - 0.06, '#c08d50'); B(0, h - 0.03, 0, sx, 0.06, sz, '#dfb277'); for (const s of [-1, 1]) B(s * (sx / 2 - 0.028), 0.55, 0, 0.012, 0.7, sz - 0.24, '#a87439'); return;
    case 'lowshelf': case 'shelf': { // 책장. 과학실이면 약품장
      const lab = b.kind === 'shelf' && !orig, rows = b.kind === 'shelf' ? 5 : 3, rh = (h - 0.12) / rows, fr = lab ? '#e6ecef' : '#a8713f';
      f(0, h / 2, 0, f.L, h, f.W, fr); for (const s of [-1, 1]) for (let j = 0; j < rows; j++) {
        const y = 0.08 + rh * j; f.face(0, y + rh / 2, s * (f.W / 2 + 0.004), f.L - 0.08, rh - 0.05, lab ? '#3e5560' : '#5e3c1f', s);
        let u = -f.L / 2 + 0.07; while (u < f.L / 2 - 0.12) {
          if (lab) { const c = hue(['#57c2d8', '#f2b43c', '#e8607a', '#7bc96f', '#b58ae0', '#eef3f5'], r), hh = 0.12 + r() * 0.12; f.face(u + 0.05, y + 0.02 + hh / 2, s * (f.W / 2 + 0.01), 0.09, hh, c, s); if (!LITE) f.face(u + 0.05, y + 0.02 + hh + 0.025, s * (f.W / 2 + 0.01), 0.04, 0.05, '#f5f8fa', s); u += 0.15 + r() * 0.08; }
          else { const w = LITE ? 0.3 : 0.07 + r() * 0.12, hh = rh * (0.6 + r() * 0.24); f.face(u + w / 2, y + 0.02 + hh / 2, s * (f.W / 2 + 0.01), w - 0.008, hh, hue(BOOK, r), s); u += w; if (r() < 0.07) u += 0.14; }
        }
      }
      if (b.kind === 'lowshelf') f(0, h + 0.09, 0, 0.3, 0.2, 0.3, '#f2c14e');
      return;
    }
    // ----- 3층 -----
    case 'pingpong': f(0, h - 0.02, 0, f.L, 0.04, f.W, '#2b78b8'); for (const v of [-1, 0, 1]) f(0, h + 0.003, v * (f.W / 2 - 0.02), f.L, 0.006, v ? 0.03 : 0.015, WHITE); for (const u of [-1, 1]) { f(u * (f.L / 2 - 0.02), h + 0.003, 0, 0.03, 0.006, f.W, WHITE); f(u * 0.8, 0.37, 0, 0.06, 0.74, f.W - 0.3, '#3a4550'); f(u * 0.8, 0.05, 0, 0.3, 0.08, 0.1, '#3a4550'); } f(0, 0.5, 0, 1.6, 0.08, 0.08, '#3a4550'); f(0, h + 0.075, 0, 0.012, 0.13, f.W + 0.08, '#e9eef2'); f(0.7, h + 0.03, 0.3, 0.15, 0.02, 0.16, '#d8433b'); f(-0.9, h + 0.03, -0.35, 0.15, 0.02, 0.16, '#2c2f35'); return;
    case 'ltable': { const top = orig ? '#cf9c5c' : '#e9eef1'; f(0, h - 0.03, 0, f.L, 0.06, f.W, top); f(0, 0.37, 0, f.L - 0.4, 0.7, f.W - 0.5, orig ? '#a8713f' : '#8fa5b0'); for (const u of [-1, 1]) for (const v of [-1, 1]) f(u * (f.L / 2 - 0.06), 0.37, v * (f.W / 2 - 0.06), 0.07, 0.74, 0.07, orig ? '#8a5a34' : '#5f717b');
      if (orig) for (let i = 0; i < 4; i++) f(-0.7 + i * 0.45, h + 0.03, (r() - 0.5) * 0.4, 0.28, 0.05, 0.2, hue(BOOK, r)); else for (let i = 0; i < 4; i++) { const p = f.at(-0.7 + i * 0.45, h, (r() - 0.5) * 0.4); S.can(p[0], p[1], p[2], 0.09, 0.14, hue(['#57c2d8', '#f2b43c', '#e8607a', '#7bc96f'], r), 8, 0.03); S.can(p[0], p[1] + 0.14, p[2], 0.03, 0.08, '#f5f8fa', 6); }
      return; }
    case 'piano': if (orig) { // 그랜드 피아노
      const c = '#23242a'; B(0, 0.8, 0.1, sx, 0.4, sz - 0.2, c); B(0, 0.985, 0.1, sx + 0.02, 0.03, sz - 0.2, '#34363e'); B(0, 0.68, -sz / 2 + 0.12, sx, 0.14, 0.24, c); sign('keys', sx - 0.14, 0.17, x, y0 + 0.755, z - sz / 2 + 0.12, 'u', Math.PI); B(0, 0.36, 0.1, 0.5, 0.5, 1.0, '#1a1b20'); for (const [dx, dz] of [[-0.65, -0.75], [0.65, -0.75], [0, 0.85]]) S.can(x + dx, y0, z + dz, 0.06, 0.62, '#1a1b20', 6); B(0, 1.12, -0.55, 0.6, 0.26, 0.02, '#fdfcf8');
    } else { // 미술실 큰 책상: 물감 · 붓 · 석고상
      B(0, h - 0.03, 0, sx, 0.06, sz, '#e2b981'); B(0, 0.47, 0, sx - 0.3, 0.9, sz - 0.3, '#f3ede2'); for (const s of [-1, 1]) for (const t of [-1, 1]) B(s * (sx / 2 - 0.05), 0.47, t * (sz / 2 - 0.05), 0.08, 0.94, 0.08, '#8a5a34');
      S.can(x, y0 + h, z, 0.16, 0.1, '#ece7dc', 8); S.can(x, y0 + h + 0.1, z, 0.13, 0.16, '#fbf8f0', 8, 0.08); S.geo(BALL, '#fbf8f0', x, y0 + h + 0.38, z, 0.13, 0.16, 0.13); for (const [i, c] of ['#d8433b', '#2f6fd0', '#f0b52e', '#3fae7d'].entries()) S.can(x - 0.55 + (i % 2) * 1.1, y0 + h, z - 0.6 + i * 0.4, 0.07, 0.12, c, 8);
    } return;
    case 'amp': if (orig) { f(0, 0.42, 0, f.L, 0.84, f.W, '#2c2f35'); f(0, 0.94, 0, f.L, 0.2, f.W - 0.1, '#41464e'); for (const s of [-1, 1]) for (const u of [-0.33, 0.33]) f(u, 0.42, s * (f.W / 2 + 0.006), 0.52, 0.6, 0.012, '#15171a'); for (const u of [-0.4, -0.2, 0, 0.2]) f(u, 0.94, f.W / 2 - 0.045, 0.06, 0.06, 0.03, '#f2c14e'); }
    else { f(0, h / 2, 0, f.L - 0.1, h - 0.1, 0.1, '#a8713f'); for (const e of [-1, 1]) f(e * (f.L / 2 - 0.04), h / 2, 0, 0.07, h, f.W, '#8a5a34'); f(0, 0.12, 0, f.L, 0.08, f.W, '#8a5a34'); for (const s of [-1, 1]) f.sign(s > 0 ? 'pic0' : 'pic1', 0.8, 0.8, 0, 0.58, s * 0.056, s); } return;
    case 'drum': if (orig) { const c = '#c8443a'; for (const [u, v, q, hh] of [[-0.45, 0.1, 0.27, 0.78], [0.05, 0.15, 0.25, 0.8], [0.52, 0, 0.29, 0.66]]) { const p = f.at(u, 0, v); S.can(p[0], p[1] + 0.08, p[2], q, hh - 0.08, c, 12); S.can(p[0], p[1] + hh, p[2], q * 0.94, 0.02, '#fbf8f0', 12); } for (const u of [-0.7, 0.72]) { const p = f.at(u, 0, -0.35); S.can(p[0], p[1], p[2], 0.02, h, STEEL, 4); S.can(p[0], p[1] + h, p[2], 0.2, 0.02, '#f2c14e', 10); } f(0, 0.25, -0.25, 1.2, 0.5, 0.35, '#34363e'); }
    else { f(0, 0.4, 0, f.L, 0.8, f.W, '#8fa5b0'); f(0, 0.82, 0, f.L + 0.02, 0.05, f.W + 0.02, '#e2b981'); for (let i = 0; i < 6; i++) { const p = f.at(-0.68 + i * 0.27, 0.845, (i % 2 - 0.5) * 0.4); S.can(p[0], p[1], p[2], 0.1, 0.12 + r() * 0.08, hue(['#d8433b', '#2f6fd0', '#f0b52e', '#3fae7d', '#9a5fd0'], r), 8); } } return;
    // ----- 바깥 -----
    case 'plank': { // 테라스: 나무 데크 + 흰 테두리 + 밑면 등
      const n = Math.round(sz / 0.3), w = sz / n; for (let i = 0; i < n; i++) OUT.box(x, y0 + h - 0.02, z - sz / 2 + w * (i + 0.5), sx - 0.1, 0.04, w - 0.02, i % 3 ? (i % 3 === 1 ? '#c99a60' : '#bd8d54') : '#d3a56c', 'b');
      OUT.box(x, y0 + h / 2 - 0.02, z, sx, h - 0.04, sz, '#f4f1ea', 't'); for (const e of [-1, 1]) OUT.box(x + e * 0.0, y0 + h / 2, z + e * (sz / 2 - 0.03), sx, h, 0.07, WHITE); OUT.box(x + Math.sign(x) * (sx / 2 - 0.03), y0 + h / 2, z, 0.07, h, sz, WHITE);
      for (const dx of [-1.5, 1.5]) for (const dz of [-3, 0, 3]) OUT.box(x + dx, y0 - 0.01, z + dz, 0.7, 0.03, 0.7, '#fff6d8');
      const s = Math.sign(x); sign('name', 6.6, 0.82, x + s * (sx / 2 + 0.012), y0 - 0.02, z, s > 0 ? 'e' : 'w'); OUT.box(x + s * (sx / 2 - 0.03), y0 - 0.02, z, 0.07, 0.9, 6.7, '#1f4a7c');
      return;
    }
    case 'post': OUT.box(x, h / 2, z, sx, h, sz, '#f4f1ea'); OUT.box(x, 0.5, z, sx + 0.04, 1.0, sz + 0.04, TEAM(x)); return;
    case 'bus': { // 통학 버스
      const Y = '#f7bd1e', gl = '#31485a', L = f.L, W = f.W; f(0, 0.95, 0, L, 1.1, W, Y); f(0, 2.72, 0, L - 0.1, 0.36, W - 0.08, Y); f(0, 2.02, 0, L - 0.14, 1.06, W - 0.12, gl); f(0, 0.32, 0, L - 0.5, 0.3, W - 0.3, '#2b2e33'); f(0, 1.32, 0, L + 0.01, 0.1, W + 0.02, '#26323f');
      for (const s of [-1, 1]) { for (let i = 0; i <= 7; i++) f(-L / 2 + 0.12 + i * (L - 0.24) / 7, 2.02, s * (W / 2 - 0.04), 0.13, 1.08, 0.06, Y); f.sign('bus', 2.6, 0.62, s * 1.2, 0.93, s * (W / 2 + 0.012), s); for (const u of [-L / 2 + 1.9, L / 2 - 2.1]) { const q = f.at(u, 0.5, s * (W / 2 + 0.01)), a = f.at(u, 0.5, s * (W / 2 - 0.4)); OUT.tube(a, q, 0.5, '#1d1f23', 14); for (let i = 0; i < 14; i++) { const A = i / 14 * 6.283, B2 = (i + 1) / 14 * 6.283, P = (t, m) => { const o = f.at(u + Math.cos(t) * m, 0.5 + Math.sin(t) * m, s * (W / 2 + 0.011)); return o; }, n = f.lx ? [0, 0, s] : [s, 0, 0]; for (const [m, c, o] of [[0.5, '#1d1f23', 0], [0.27, '#cfd5d9', 0.006]]) { const c0 = P(0, 0), p0 = P(A, m), p1 = P(B2, m); for (const v of [c0, p0, p1]) if (f.lx) v[2] += s * o; else v[0] += s * o; const tri = (f.lx ? s > 0 : s < 0) ? [c0, p0, p1] : [c0, p1, p0]; for (const v of tri) OUT.v(v[0], v[1], v[2], n[0], n[1], n[2], rgb(c), 0, 0); } } } }
      for (const s of [-1, 1]) { f(s * (L / 2 + 0.005), 1.95, 0, 0.02, 0.95, W - 0.4, '#31485a'); for (const v of [-1, 1]) f(s * (L / 2 + 0.01), 0.72, v * (W / 2 - 0.35), 0.03, 0.22, 0.32, s > 0 ? '#fff6d8' : '#d8433b'); f(s * (L / 2 - 0.02), 0.42, 0, 0.12, 0.22, W - 0.1, '#26323f'); }
      return;
    }
    case 'car': { const c = ['#e9edf0', '#3a6ea5', '#c9493f', '#4a5058'][b.c || 0]; f(0, 0.62, 0, f.L, 0.6, f.W, c); f(-0.15, 1.15, 0, f.L * 0.52, 0.56, f.W - 0.24, '#33485a'); f(-0.15, 1.41, 0, f.L * 0.46, 0.07, f.W - 0.28, c); f(0, 0.28, 0, f.L - 0.2, 0.24, f.W - 0.2, '#24272c'); for (const u of [-f.L * 0.31, f.L * 0.31]) for (const s of [-1, 1]) OUT.tube(f.at(u, 0.33, s * (f.W / 2 - 0.22)), f.at(u, 0.33, s * (f.W / 2 + 0.005)), 0.33, '#1d1f23', 12), f(u, 0.33, s * (f.W / 2 - 0.0), 0.3, 0.3, 0.01, '#c4cad0'); for (const s of [-1, 1]) for (const v of [-1, 1]) f(s * (f.L / 2 + 0.003), 0.72, v * (f.W / 2 - 0.28), 0.02, 0.14, 0.34, s > 0 ? '#fff3cf' : '#c8302c'); return; }
    case 'bed': { // 화단
      brickBox(x, y0 + 0.22, z, sx, 0.44, sz); f(0, 0.45, 0, f.L + 0.06, 0.05, f.W + 0.06, '#efe9dc'); f(0, 0.6, 0, f.L - 0.16, 0.3, f.W - 0.16, '#5d8a45'); const n = Math.round(f.L * f.W * (LITE ? 3 : 6)); for (let i = 0; i < n; i++) { const p = f.at((r() - 0.5) * (f.L - 0.35), 0.72 + r() * 0.12, (r() - 0.5) * (f.W - 0.35)), q = 0.12 + r() * 0.08; OUT.geo(ICO0, hue(['#e8527a', '#f2c14e', '#f08a3c', '#ffffff', '#b06cc9', '#6fa552', '#6fa552'], r), p[0], p[1], p[2], q); }
      return; }
    case 'statue': { // 책 읽는 아이 동상
      const c = '#5f8f82'; B(0, 0.25, 0, sx, 0.5, sz, '#b9b5ac'); B(0, 0.75, 0, sx - 0.3, 0.6, sz - 0.3, '#d5d1c7'); B(0, 1.3, 0.05, 0.5, 0.5, 0.45, c); B(0, 1.75, 0, 0.46, 0.55, 0.34, c); B(0, 1.32, 0.38, 0.42, 0.16, 0.4, c); OUT.geo(BALL, c, x, y0 + 2.28, z + 0.02, 0.2, 0.22, 0.2); for (const s of [-1, 1]) { OUT.tube([x + s * 0.24, y0 + 1.95, z], [x + s * 0.14, y0 + 1.66, z + 0.38], 0.07, c, 6); } B(0, 1.7, 0.44, 0.4, 0.04, 0.26, '#8fb5a8'); return; }
    case 'bins': for (const [i, c] of ['#3a8fd0', '#f0b52e', '#43a86a', '#8d949b'].entries()) { const u = -f.L / 2 + f.L / 4 * (i + 0.5); f(u, 0.55, 0, f.L / 4 - 0.06, 1.1, f.W - 0.06, c); f(u, h - 0.08, 0, f.L / 4 - 0.03, 0.16, f.W, '#3b4148'); f(u, 0.75, f.W / 2 - 0.02, 0.3, 0.16, 0.02, WHITE); f(u, 0.75, -f.W / 2 + 0.02, 0.3, 0.16, 0.02, WHITE); } return;
    case 'trunk': trunkTree(x, z, r, 1); return;
    case 'net': { // 골대 그물 (가는 실: 탄환은 지나감)
      const n = Math.round(f.L / (LITE ? 0.64 : 0.32)), m = LITE ? 4 : 7; for (let i = 0; i <= n; i++) f(-f.L / 2 + i * f.L / n, h / 2, 0, 0.014, h, 0.014, WHITE, 'tb'); for (let j = 1; j <= m; j++) f(0, h * j / m, 0, f.L, 0.014, 0.014, WHITE); for (const e of [-1, 1]) OUT.tube(f.at(e * f.L / 2, 0, 0), f.at(e * f.L / 2, h, 0), 0.045, WHITE, 7); OUT.tube(f.at(-f.L / 2, h, 0), f.at(f.L / 2, h, 0), 0.045, WHITE, 7);
      if (sx < sz) { const s = -Math.sign(x), gx = x + s * 1.46; OUT.tube([gx, 0, z - f.L / 2 - 0.04], [gx, h, z - f.L / 2 - 0.04], 0.06, WHITE, 8); OUT.tube([gx, 0, z + f.L / 2 + 0.04], [gx, h, z + f.L / 2 + 0.04], 0.06, WHITE, 8); OUT.tube([gx, h, z - f.L / 2 - 0.1], [gx, h, z + f.L / 2 + 0.1], 0.06, WHITE, 8); }
      return; }
    case 'mats': { const n = 5, hh = h / n; for (let i = 0; i < n; i++) f((r() - 0.5) * 0.05, hh * (i + 0.5), (r() - 0.5) * 0.05, f.L - 0.06, hh - 0.02, f.W - 0.06, i % 2 ? '#3f8fd0' : '#2c6fb0'); for (const u of [-0.6, 0.6]) f(u, h / 2, 0, 0.06, h - 0.03, f.W, '#e9edf0'); return; }
    case 'vault': { const n = 4, hh = (h - 0.2) / n; for (let i = 0; i < n; i++) { const w = 1 - i * 0.07; f(0, hh * (i + 0.5), 0, f.L * w, hh - 0.02, f.W * (1 - i * 0.1), i % 2 ? '#e2b981' : '#d3a164'); for (const s of [-1, 1]) f(0, hh * (i + 0.5), s * f.W * (1 - i * 0.1) / 2, 0.34, 0.07, 0.02, '#5e3c1f'); } f(0, h - 0.1, 0, f.L * 0.8, 0.2, f.W * 0.72, '#f3ede2'); f(0, h / 2, 0, f.L * 0.7, h - 0.2, f.W * 0.6, '#c08d50'); return; }
    case 'balls': { for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f(u * (f.L / 2 - 0.02), h / 2, v * (f.W / 2 - 0.02), 0.04, h, 0.04, STEEL); for (const y of [0.18, 0.55, h - 0.02]) for (const v of [-1, 1]) f(0, y, v * (f.W / 2 - 0.02), f.L, 0.03, 0.03, STEEL), f(v * (f.L / 2 - 0.02), y, 0, 0.03, 0.03, f.W, STEEL); f(0, 0.45, 0, f.L - 0.12, 0.6, f.W - 0.12, '#8a949c'); const nu = Math.max(2, Math.round(f.L / 0.36)); for (let i = 0; i < nu; i++) for (const v of [-0.17, 0.17]) { const p = f.at(-f.L / 2 + 0.2 + i * (f.L - 0.4) / (nu - 1), h - 0.13, v * f.W / 0.8); OUT.geo(LITE ? ICO0 : BALL, hue(['#e8772e', '#ffffff', '#f2c14e', '#3a8fd0'], r), p[0], p[1], p[2], 0.15); } return; }
    case 'shed': { // 체육 창고
      f(0, h / 2, 0, f.L, h - 0.1, f.W, '#eee6d3'); f(0, h - 0.05, 0, f.L + 0.12, 0.12, f.W + 0.12, '#2c6a53'); f(0, 0.12, 0, f.L + 0.02, 0.24, f.W + 0.02, '#8d857a'); for (const s of [-1, 1]) { f(-0.5, 1.12, s * (f.W / 2 + 0.01), 2.4, 1.9, 0.03, '#c5ccd1'); for (let i = 0; i < 6; i++) f(-0.5, 0.3 + i * 0.32, s * (f.W / 2 + 0.03), 2.4, 0.04, 0.02, '#9aa4ab'); f.sign('shed', 1.9, 0.36, -0.5, 2.3, s * (f.W / 2 + 0.02), s); f(1.45, 1.5, s * (f.W / 2 + 0.01), 0.7, 0.6, 0.03, '#33485a'); } return; }
    case 'jungle': { // 정글짐 (가는 봉: 탄환은 지나감)
      const n = 3, w = sx / n, hh = h / n, cs = ['#e8473c', '#f2b43c', '#3a8fd0', '#43a86a']; for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { const X = x - sx / 2 + i * w, Z = z - sz / 2 + j * w, Y = hh * j; OUT.tube([X, 0, Z], [X, h, Z], 0.026, cs[0], 5); if (j) { OUT.tube([X, Y, z - sz / 2], [X, Y, z + sz / 2], 0.022, cs[1], 5); OUT.tube([x - sx / 2, Y, z - sz / 2 + i * w], [x + sx / 2, Y, z - sz / 2 + i * w], 0.022, cs[2], 5); } } return; }
    case 'stand': B(0, h / 2, 0, sx, h, sz, '#d2cdc2'); for (let i = 0; i < 5; i++) B(-sx / 2 + sx / 5 * (i + 0.5), h + 0.006, 0, sx / 5 - 0.25, 0.012, sz - 0.3, i % 2 ? '#f2c14e' : '#4f9fd8'); return;
    case 'hoop': { const s = -Math.sign(x); OUT.box(x, h / 2, z, 0.16, h, 0.16, '#e9edf0'); OUT.box(x, 0.85, z, sx, 1.7, sz, TEAM(x)); OUT.tube([x, h - 0.1, z], [x + s * 1.36, h + 0.1, z], 0.06, '#e9edf0', 6); OUT.box(x, 0.05, z, 0.8, 0.1, 0.8, '#59616a'); return; }
    case 'bboard': { const s = -Math.sign(x), X = x + s * (sx / 2 + 0.008); OUT.box(x, y0 + h / 2, z, sx, h, sz, WHITE); for (const [dy, dz, a, c] of [[0.42, 0, 0.05, 0.62], [0.88, 0, 0.05, 0.62], [0.65, -0.29, 0.5, 0.05], [0.65, 0.29, 0.5, 0.05]]) OUT.box(X, y0 + dy, z + dz, 0.012, a, c, '#e8473c'); for (const e of [0.03, h - 0.03]) OUT.box(X, y0 + e, z, 0.012, 0.06, sz, '#26323f'); for (const e of [-1, 1]) OUT.box(X, y0 + h / 2, z + e * (sz / 2 - 0.03), 0.012, h, 0.06, '#26323f');
      const cx = X + s * 0.28, cy = y0 + 0.36, N = 12; for (let i = 0; i < N; i++) { const a = i / N * 6.283, c = (i + 1) / N * 6.283, P = (t, m, y) => [cx + Math.cos(t) * m, y, z + Math.sin(t) * m]; OUT.tube(P(a, 0.23, cy), P(c, 0.23, cy), 0.02, '#e8602e', 4); if (!LITE) { OUT.tube(P(a, 0.23, cy), P(c, 0.14, cy - 0.38), 0.008, WHITE, 3); OUT.tube(P(c, 0.23, cy), P(a, 0.14, cy - 0.38), 0.008, WHITE, 3); } } return; }
    case 'ptable': B(0, h - 0.04, 0, sx, 0.08, 0.8, '#c9803e'); B(0, 0.38, 0, 0.7, 0.72, 0.5, '#9a5f2c'); for (const s of [-1, 1]) { B(0, 0.42, s * (sz / 2 - 0.16), sx, 0.07, 0.3, '#c9803e'); for (const u of [-0.55, 0.55]) B(u, 0.2, s * (sz / 2 - 0.16), 0.08, 0.4, 0.24, '#59616a'); } return;
    case 'mural': f(0, h / 2, 0, f.L, h, f.W, '#efe9dc'); f(0, h - 0.05, 0, f.L + 0.1, 0.1, f.W + 0.1, '#b5654a'); f(0, 0.14, 0, f.L + 0.02, 0.28, f.W + 0.02, '#b9b5ac'); for (const s of [-1, 1]) f.sign((b.c || 0) % 2 ? 'mural1' : 'mural0', f.L - 0.1, h - 0.5, 0, 1.24, s * (f.W / 2 + 0.008), s); return;
  }
}
// 벽돌 무늬 상자 (한 장 = 0.6m)
function brickBox(x, y, z, sx, sy, sz) {
  const x0 = x - sx / 2, x1 = x + sx / 2, y0 = y - sy / 2, y1 = y + sy / 2, z0 = z - sz / 2, z1 = z + sz / 2, T = 0.6, q = (a, b, c, d, n) => { const U = (v) => (Math.abs(n[0]) ? v[2] : v[0]) / T, W = (v) => (n[1] ? v[2] : v[1]) / T; BRICK.quad(...[a, b, c, d].map((v) => [...v, U(v), W(v)]), n); };
  q([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]); q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]); q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]); q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]); q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]);
}
const brickTex = () => canvasTex(128, 128, (g, W, H) => {
  g.fillStyle = '#c9a995'; g.fillRect(0, 0, W, H); const r = rnd(3), cs = ['#b8654a', '#ad5a42', '#c27156', '#a9563f'];
  for (let y = 0; y < 8; y++) for (let x = -1; x < 4; x++) { g.fillStyle = cs[Math.floor(r() * 4)]; g.fillRect(x * 42.7 + (y % 2) * 21 + 1.2, y * 16 + 1.2, 40.3, 13.6); }
});
// 가을 나무: 줄기 + 잎 덩어리. near: 가까운 것은 둥글게
const LEAF = [['#f2b92f', '#e9a624', '#f7cb4e'], ['#e8842f', '#d96f26', '#f09c45'], ['#d24f34', '#bd3f2a', '#e06a45'], ['#8fae4c', '#7b9c40', '#a7c063']];
function trunkTree(x, z, r, near, s = 1) {
  const g = near ? ICO1 : ICO0, L = LEAF[Math.floor(r() * 10) % 4], H = 3.1 * s; OUT.tube([x, 0, z], [x + (r() - 0.5) * 0.2, H + 0.5, z], 0.27 * s, '#7a5738', near ? 8 : 5, 0.16 * s);
  if (near) for (const a of [0.6, 2.6, 4.6]) OUT.tube([x, H - 0.4, z], [x + Math.cos(a) * 0.9 * s, H + 0.9 * s, z + Math.sin(a) * 0.9 * s], 0.08 * s, '#7a5738', 4);
  const blobs = near ? [[0, 1.5, -0.1, 1.4], [0.85, 0.95, 0.35, 1.0], [-0.75, 0.95, 0.4, 1.05]] : [[0, 1.3, 0, 1.5], [0.6, 0.6, 0.4, 1.0]];
  for (const [i, [a, y, c, q]] of blobs.entries()) OUT.geo(g, L[i % 3], x + a * s, H + y * s, z + c * s, q * s, q * 0.86 * s, q * s, r() * 3);
}

// ---------- 바닥 그림 ----------
// 상자들이 높이 y의 바닥에 드리우는 그림자를 한 장에 겹침 없이 모아서, 흐리게 한 번만 얹음
function shadowMask(y, w, h, X, Z) {
  const m = document.createElement('canvas'); m.width = w; m.height = h;
  const k = m.getContext('2d'); k.fillStyle = '#000';
  const hull = (pts) => { // 볼록 껍질
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
    for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  };
  const cast = (x0, x1, z0, z1, a, b) => {
    if (b <= 0) return; a = Math.max(0, a);
    const pts = []; for (const q of [a, b]) for (const x of [x0, x1]) for (const z of [z0, z1]) pts.push([X(x + SHX * q), Z(z + SHZ * q)]);
    const s = hull(pts); k.beginPath(); k.moveTo(s[0][0], s[0][1]); for (const p of s.slice(1)) k.lineTo(p[0], p[1]); k.closePath(); k.fill();
  };
  for (const b of MAP.boxes) {
    const top = b.y0 + b.h - y; if (top < 0.08) continue;
    const lo = Math.max(0, b.y0 - y), x0 = b.x - b.sx / 2, x1 = b.x + b.sx / 2, z0 = b.z - b.sz / 2, z1 = b.z + b.sz / 2;
    if (b.kind === 'transom' || b.kind === 'srail' || b.kind === 'net' || b.kind === 'jungle') continue; // 유리 · 가는 것
    if (b.kind === 'rail') { cast(x0, x1, z0, z1, top - 0.07, top); continue; }
    cast(x0 - 0.01, x1 + 0.01, z0 - 0.01, z1 + 0.01, lo, top);
    if (b.kind === 'trunk') { k.beginPath(); k.ellipse(X(b.x + SHX * 4.3), Z(b.z + SHZ * 4.3), Math.abs(X(1.9) - X(0)), Math.abs(X(1.75) - X(0)), 0, 0, Math.PI * 2); k.fill(); }
  }
  for (const d of MAP.deco) { // 창틀: 가로대와 세로 창살 (바닥에 창문 모양 햇빛이 생김)
    if (d.t !== 'win' || d.y + CEIL < y) continue;
    const o = d.in * 0.12, put = (a, b, c, e) => (d.ax === 'x' ? cast(d.at + o - 0.03, d.at + o + 0.03, a, b, d.y - y + c, d.y - y + e) : cast(a, b, d.at + o - 0.03, d.at + o + 0.03, d.y - y + c, d.y - y + e));
    put(d.a, d.b, TRANS - 0.03, TRANS + 0.05); if (d.s === 'S') for (const m of mullions(d)) put(m - 0.03, m + 0.03, 0.85, CEIL); else for (const m of [d.a + 0.05, d.b - 0.05]) put(m - 0.04, m + 0.04, 0, CEIL);
  }
  for (let i = 0; i <= 6; i++) { const u = -VX + i * VX / 3; cast(u - 0.05, u + 0.05, -VZ, VZ, TOP - y, TOP - y + 0.08); } for (const v of [-2.1, 0, 2.1]) cast(-VX, VX, v - 0.05, v + 0.05, TOP - y, TOP - y + 0.08); // 유리 지붕 뼈대
  if (y < 1) for (const b of MAP.bushes) { k.beginPath(); k.ellipse(X(b.x + SHX * 0.9), Z(b.z + SHZ * 0.9), Math.abs(X(b.r) - X(0)), Math.abs(X(b.r) - X(0)), 0, 0, Math.PI * 2); k.fill(); }
  return m;
}
function lay(g, m, color, blur) { const OFF = 20000; g.save(); g.shadowColor = color; g.shadowBlur = blur; g.shadowOffsetX = OFF; g.drawImage(m, -OFF, 0); g.restore(); }
const mullions = (d) => { const L = d.b - d.a, n = Math.max(1, Math.round(L / 1.8)), out = []; for (let i = 1; i < n; i++) out.push(d.a + L * i / n); return out; };

// 운동장 (건물 안 1층 바닥은 build에서 따로 더 선명하게)
export function paintGround(g, map, x0, x1, S) {
  const W = g.canvas.width, H = g.canvas.height, X = (x) => (x - x0) * S, Z = (z) => (z + map.d / 2) * S, r = rnd(17), R = (a, b, c, d) => g.fillRect(X(a), Z(c), (b - a) * S, (d - c) * S);
  g.fillStyle = '#d9b483'; g.fillRect(0, 0, W, H); // 마사토 운동장
  for (let i = 0; i < 420; i++) { g.fillStyle = r() > 0.5 ? 'rgba(176,132,84,.16)' : 'rgba(255,232,190,.17)'; g.beginPath(); g.ellipse(r() * W, r() * H, (0.5 + r() * 2.4) * S, (0.3 + r() * 1.2) * S, r() * 3, 0, 7); g.fill(); }
  for (let i = 0; i < 2600; i++) { g.fillStyle = i % 2 ? 'rgba(140,100,60,.28)' : 'rgba(255,240,208,.4)'; g.fillRect(r() * W, r() * H, 1.4, 1.4); }
  const line = (c, w, fn) => { g.strokeStyle = c; g.lineWidth = w * S; g.beginPath(); fn(); g.stroke(); };
  // 정문 마당 (서쪽 · 동쪽): 보도블록
  for (const s of [-1, 1]) {
    const a = s < 0 ? -36 : 16, b = s < 0 ? -16 : 36; g.fillStyle = '#d6cfc3'; R(a, b, -12.4, 12.4);
    for (let i = 0; i < 260; i++) { g.fillStyle = hue(['rgba(196,142,116,.5)', 'rgba(232,226,214,.6)', 'rgba(170,164,154,.45)'], r); const px = a + Math.floor(r() * 40) * 0.5, pz = -12.4 + Math.floor(r() * 49.6) * 0.5; R(px, px + 0.5, pz, pz + 0.5); }
    g.strokeStyle = 'rgba(120,112,100,.28)'; g.lineWidth = 1; for (let v = a; v <= b; v += 1) { g.beginPath(); g.moveTo(X(v), Z(-12.4)); g.lineTo(X(v), Z(12.4)); g.stroke(); } for (let v = -12; v <= 12; v += 1) { g.beginPath(); g.moveTo(X(a), Z(v)); g.lineTo(X(b), Z(v)); g.stroke(); }
    const c = s < 0 ? '47,111,208' : '216,67,59'; g.fillStyle = `rgba(${c},.34)`; R(s < 0 ? -36 : 31.4, s < 0 ? -31.4 : 36, -5.4, 5.4); g.fillStyle = `rgba(${c},.28)`; R(s < 0 ? -28 : 16, s < 0 ? -16 : 28, -2.4, 2.4);
    line('#ffffff', 0.12, () => { g.rect(X(s < 0 ? -35.8 : 31.5), Z(-5.3), 4.3 * S, 10.6 * S); });
  }
  // 축구장 (남서 · 북동): 인조 잔디
  for (const s of [1, -1]) {
    const u = (v) => X(v * s), w = (v) => Z(v * s), rect = (a, b, c, d) => g.rect(Math.min(u(a), u(b)), Math.min(w(c), w(d)), Math.abs(b - a) * S, Math.abs(d - c) * S);
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#6fb35a' : '#7cc065'; g.beginPath(); rect(-34.8 + i * 3, -31.8 + i * 3, 13.1, 22.9); g.fill(); }
    for (let i = 0; i < 900; i++) { g.fillStyle = i % 2 ? 'rgba(50,110,45,.22)' : 'rgba(200,235,150,.22)'; g.fillRect(u(-34.8 + r() * 24), w(13.1 + r() * 9.8), 1, 2.4); }
    line('#ffffff', 0.13, () => { rect(-33, -10.9, 13.4, 22.6); rect(-33, -28.4, 14.3, 21.7); rect(-33, -30.8, 16.0 - 0.7, 20.7); g.moveTo(u(-28.4), w(16.4)); g.ellipse(u(-28.4), w(18), 1.7 * S, 1.7 * S, 0, s > 0 ? -Math.PI / 2 : Math.PI / 2, s > 0 ? Math.PI / 2 : Math.PI * 1.5); g.moveTo(u(-10.9) - (s > 0 ? 2.4 * S : -2.4 * S), w(18)); });
    // 농구 코트 (남동 · 북서): 우레탄
    g.fillStyle = '#3f8fc4'; g.beginPath(); rect(12.9, 30.6, 13.1, 22.9); g.fill(); g.fillStyle = '#e58a4a'; g.beginPath(); rect(14.4, 28.4, 13.6, 22.4); g.fill(); g.fillStyle = '#3f8fc4'; g.beginPath(); rect(23.2, 28.4, 15.8, 20.2); g.fill();
    line('#ffffff', 0.12, () => { rect(14.4, 28.4, 13.6, 22.4); rect(23.2, 28.4, 15.8, 20.2); g.moveTo(u(23.2), w(20.2)); g.arc(u(23.2), w(18), 2.2 * S, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? Math.PI * 1.5 : Math.PI / 2); g.moveTo(u(14.4), w(20.2)); g.arc(u(14.4), w(18), 2.2 * S, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? -Math.PI / 2 : Math.PI / 2, true); });
    // 가운데: 달리기 줄
    for (let i = 0; i <= 4; i++) line('rgba(255,255,255,.85)', 0.1, () => { g.moveTo(u(-9), w(13.4 + i * 0.0 + i * 1.0 + 0.9)); g.lineTo(u(12), w(13.4 + i * 1.0 + 0.9)); });
  }
  // 건물 둘레 화단 띠와 낙엽
  g.fillStyle = '#b9b2a4'; R(-16.5, 16.5, -12.5, 12.5);
  for (let i = 0; i < (LITE ? 500 : 1500); i++) { const e = r() < 0.6, x = e ? (r() - 0.5) * 72 : (r() < 0.5 ? -1 : 1) * (36 - r() * r() * 6), z = e ? (r() < 0.5 ? -1 : 1) * (23 - r() * r() * 5) : (r() - 0.5) * 46; g.fillStyle = hue(['#f2b92f', '#e8842f', '#d24f34', '#f7cb4e'], r); g.save(); g.translate(X(x), Z(z)); g.rotate(r() * 6); g.fillRect(-1.6, -1, 3.2, 2); g.restore(); }
  for (const b of map.bushes) { g.fillStyle = 'rgba(96,120,58,.8)'; g.beginPath(); g.ellipse(X(b.x), Z(b.z), (b.r + 0.3) * S, (b.r + 0.3) * S, 0, 0, 7); g.fill(); }
  lay(g, shadowMask(0, W, H, X, Z), 'rgba(40,34,70,.46)', 0.24 * S);
}
// 층마다 실내 바닥
function floorTex(k) {
  const S = 32;
  return canvasTex(BX * 2 * S, BZ * 2 * S, (g, W, H) => {
    const r = rnd(70 + k * 9), X = (x) => (x + BX) * S, Z = (z) => (z + BZ) * S, zone = (x0, x1, z0, z1, fn) => { g.save(); g.beginPath(); g.rect(X(x0), Z(z0), (x1 - x0) * S, (z1 - z0) * S); g.clip(); fn(X(x0), Z(z0), (x1 - x0) * S, (z1 - z0) * S); g.restore(); };
    const stone = (c) => (x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); for (let i = 0; i < w * h / 130; i++) { g.fillStyle = hue(['rgba(170,154,128,.3)', 'rgba(255,255,255,.8)', 'rgba(206,172,128,.34)', 'rgba(140,146,150,.22)'], r); const t = 1 + r() * 1.2; g.fillRect(x + r() * w, y + r() * h, t, t); } g.fillStyle = 'rgba(150,140,122,.35)'; for (let q = 0; q < w; q += 38.4) g.fillRect(x + q, y, 1, h); for (let q = 0; q < h; q += 38.4) g.fillRect(x, y + q, w, 1); };
    const plank = (cs) => (x, y, w, h) => { const ph = 5.4; for (let j = 0; j * ph < h; j++) { let q = -r() * 60; while (q < w) { const l = 44 + r() * 60; g.fillStyle = hue(cs, r); g.fillRect(x + q, y + j * ph, l - 0.8, ph - 0.7); q += l; } } };
    const tile = (a, b, t) => (x, y, w, h) => { for (let j = 0; j * t < h; j++) for (let i = 0; i * t < w; i++) { g.fillStyle = (i + j) % 2 ? a : b; g.fillRect(x + i * t, y + j * t, t - 0.6, t - 0.6); } };
    g.fillStyle = '#8a6a44'; g.fillRect(0, 0, W, H);
    zone(-BX, BX, -6.6, 6.6, stone('#fff8ea')); // 홀 · 복도
    const wood = plank(['#dfb27a', '#d7a76c', '#e6bd88', '#d9ac73']), wood2 = plank(['#cb965c', '#c18b51', '#d3a069', '#c79158']);
    const cls = k === 0 ? tile('#fbf7ee', '#bfe3d2', 19.2) : k === 1 ? wood : wood2, lng = k === 0 ? stone('#fffaf0') : k === 1 ? wood2 : wood;
    for (const s of [1, -1]) {
      const q = (a, b, fn) => (s > 0 ? zone(a, b, 6.6, BZ, fn) : zone(-b, -a, -BZ, -6.6, fn));
      q(-16, -4, cls); q(-4, 8, lng); q(8, 16, stone('#f8f0df'));
      if (k === 1) { g.fillStyle = '#8fcab8'; g.beginPath(); g.arc(X(-0.4 * s), Z(9.4 * s), 2.1 * S, 0, 7); g.fill(); g.fillStyle = '#f6d58c'; g.beginPath(); g.arc(X(5.4 * s), Z(9.6 * s), 1.8 * S, 0, 7); g.fill(); } // 깔개
      if (k === 2) { g.fillStyle = '#c4607e'; g.beginPath(); g.ellipse(X(-1.5 * s), Z(9.4 * s), 1.9 * S, 2.0 * S, 0, 0, 7); g.fill(); g.strokeStyle = '#f2c14e'; g.lineWidth = 3; g.beginPath(); g.ellipse(X(-1.5 * s), Z(9.4 * s), 1.72 * S, 1.82 * S, 0, 0, 7); g.stroke(); }
      // 복도: 층 색 띠 + 화살표
      g.fillStyle = FC[k]; g.fillRect(0, Z(5.3 * s) - 0.1 * S, W, 0.2 * S); g.fillStyle = 'rgba(255,255,255,.9)'; for (let i = -7; i <= 7; i++) g.fillRect(X(i * 2) - 5, Z(5.3 * s) - 1, 10, 2);
      if (k === 0) { g.fillStyle = 'rgba(60,64,72,.75)'; const a = s > 0 ? -15.7 : 13.9; g.fillRect(X(a), Z(-2.3), 1.8 * S, 4.6 * S); g.fillStyle = 'rgba(255,255,255,.16)'; for (let i = 0; i < 18; i++) g.fillRect(X(a), Z(-2.3) + i * 8.2, 1.8 * S, 2.5); } // 현관 깔개
      g.save(); g.translate(X(-9.0 * s), Z((k === 2 ? 3.4 : -1.9) * 1)); g.font = '900 60px Helvetica,Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.globalAlpha = 0.5; g.fillStyle = FC[k]; g.fillText(k + 1 + 'F', 0, 0); g.restore();
    }
    if (k === 0) { // 중앙 홀 바닥 문양 (거점)
      const cx = X(0), cz = Z(0); for (const [q, c] of [[3.3, '#e9d9b4'], [3.05, '#f6efe0'], [2.2, '#a9d8c4'], [2.0, '#f6efe0']]) { g.fillStyle = c; g.beginPath(); g.arc(cx, cz, q * S, 0, 7); g.fill(); }
      g.save(); g.translate(cx, cz); for (let i = 0; i < 16; i++) { g.rotate(Math.PI / 8); g.fillStyle = i % 2 ? '#e6bd6a' : '#6fbf9f'; g.beginPath(); g.moveTo(0, 0); g.lineTo(-0.24 * S, -0.9 * S); g.lineTo(0, -1.85 * S); g.lineTo(0.24 * S, -0.9 * S); g.fill(); } g.fillStyle = '#ffffff'; g.beginPath(); g.arc(0, 0, 0.42 * S, 0, 7); g.fill(); g.restore();
    }
    // 창에서 멀수록 조금 어둡게 (glow와 같은 생각)
    const im = g.createLinearGradient(0, 0, 0, H); im.addColorStop(0, 'rgba(80,62,50,0)'); im.addColorStop(0.28, 'rgba(80,62,50,.05)'); im.addColorStop(0.36, 'rgba(80,62,50,.02)'); im.addColorStop(0.64, 'rgba(80,62,50,.02)'); im.addColorStop(0.72, 'rgba(80,62,50,.05)'); im.addColorStop(1, 'rgba(80,62,50,0)'); g.fillStyle = im; g.fillRect(0, 0, W, H);
    lay(g, shadowMask(k * F, W, H, X, Z), 'rgba(96,74,66,.2)', 0.1 * S); // 창으로 든 햇빛만 밝게 남음
    // 물건 밑: 닿은 자리 그늘
    const am = document.createElement('canvas'); am.width = W; am.height = H; const a2 = am.getContext('2d'); for (const b of MAP.boxes) if (Math.abs(b.y0 - k * F) < 0.02 && b.h > 0.3 && !['rail', 'srail', 'slab', 'sill', 'step'].includes(b.kind) && inside(b.x, b.z)) a2.fillRect(X(b.x - b.sx / 2 - 0.05), Z(b.z - b.sz / 2 - 0.05), (b.sx + 0.1) * S, (b.sz + 0.1) * S);
    lay(g, am, 'rgba(60,46,50,.36)', 0.2 * S);
  }, true);
}

// ---------- 큰 장식 ----------
export function end() { IN = OUT = BRICK = SIGN = GLASS = anim = null; } // 다른 맵으로 바꿀 때 (짓다 만 것도 비움)
export function* build(world, map) {
  yield; if (!anim) begin({ map });
  const dyn = anim;
  yield* floors(world, map); yield* windows(map); yield* stairs(map); yield* roof(map); yield* fence(map); yield* yard(map);
  yield* outside(world, map, dyn); yield;
  // 모은 덩어리를 한꺼번에 그림
  const sg = new THREE.MeshBasicMaterial({ map: signTex() });
  yield; world.add(IN.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })), OUT.mesh(new THREE.MeshLambertMaterial({ vertexColors: true })), BRICK.mesh(LITE ? new THREE.MeshLambertMaterial({ color: '#b5674d' }) : new THREE.MeshLambertMaterial({ map: brickTex() })), SIGN.mesh(sg));
  const gl = GLASS.mesh(new THREE.MeshBasicMaterial({ map: glassTex(), transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true })); gl.renderOrder = 5; world.add(gl);
  IN = OUT = BRICK = SIGN = GLASS = null;
}
// 유리: 흰 창틀 + 비치는 유리 + 비스듬한 빛
const glassTex = () => canvasTex(128, 128, (g) => { g.clearRect(0, 0, 128, 128); g.fillStyle = 'rgba(190,226,242,.17)'; g.fillRect(0, 0, 128, 128); g.fillStyle = 'rgba(255,255,255,.2)'; g.beginPath(); g.moveTo(30, 128); g.lineTo(74, 0); g.lineTo(98, 0); g.lineTo(54, 128); g.fill(); g.strokeStyle = '#ffffff'; g.lineWidth = 12; g.strokeRect(0, 0, 128, 128); }, true);

// 바닥 윗면(층마다 그림 한 장) · 바닥판 옆면 · 천장과 등
function* floors(world, map) {
  const slabs = map.boxes.filter((b) => b.kind === 'slab' || b.kind === 'roof');
  yield; for (let k = 0; k < 3; k++) {
    const pos = [], uv = [], y = k ? k * F : 0.012, list = k ? slabs.filter((b) => Math.abs(b.y0 + b.h - y) < 0.01) : [{ x: 0, z: 0, sx: BX * 2, sz: BZ * 2 }];
    for (const b of list) { const x0 = b.x - b.sx / 2, x1 = b.x + b.sx / 2, z0 = b.z - b.sz / 2, z1 = b.z + b.sz / 2; for (const [x, z] of [[x0, z0], [x0, z1], [x1, z1], [x0, z0], [x1, z1], [x1, z0]]) { pos.push(x, y, z); uv.push((x + BX) / (BX * 2), 1 - (z + BZ) / (BZ * 2)); } }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: floorTex(k) })); m.userData.keep = m.userData.solid = true; m.matrixAutoUpdate = false; m.renderOrder = 1; world.add(m);
  }
  yield; for (const b of slabs) {
    const x0 = b.x - b.sx / 2, x1 = b.x + b.sx / 2, z0 = b.z - b.sz / 2, z1 = b.z + b.sz / 2, y = b.y0, k = Math.round((y + b.h) / F) - 1; // k층 천장
    IN.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [0, -1, 0], '#fffaf0');
    if (b.kind === 'roof') OUT.quad([x0, y + b.h, z1], [x1, y + b.h, z1], [x1, y + b.h, z0], [x0, y + b.h, z0], [0, 1, 0], '#b7b9ba');
    // 옆면: 옆에 다른 바닥판이 붙은 곳은 빼고, 바깥 둘레는 흰 띠(햇빛), 구멍 쪽은 층 색 띠(실내)
    const near = slabs.filter((q) => Math.abs(q.y0 - y) < 0.01), solid = (x, z) => near.some((q) => Math.abs(q.x - x) < q.sx / 2 && Math.abs(q.z - z) < q.sz / 2);
    const cut = (a, c, key, half) => [...new Set([a, c, ...near.flatMap((q) => [q[key] - q[half] / 2, q[key] + q[half] / 2]).filter((v) => v > a && v < c)])].sort((p, q) => p - q);
    const side = (ax, at, s) => { const v = ax === 'x' ? cut(z0, z1, 'z', 'sz') : cut(x0, x1, 'x', 'sx'); for (let i = 0; i + 1 < v.length; i++) { const m = (v[i] + v[i + 1]) / 2, L = v[i + 1] - v[i], out = Math.abs(at) > (ax === 'x' ? BX : BZ) - 0.01; if (L < 0.01 || (ax === 'x' ? solid(at + s * 0.02, m) : solid(m, at + s * 0.02))) continue; const T = out ? OUT : IN, c = out ? WHITE : FC[Math.min(2, k + 1)]; if (ax === 'x') T.box(at, y + b.h / 2, m, out ? 0.1 : 0.03, b.h + (out ? 0.02 : 0), L, c, out ? '' : 't'); else T.box(m, y + b.h / 2, at, L, b.h + (out ? 0.02 : 0), out ? 0.1 : 0.03, c, out ? '' : 't'); } };
    side('x', x0, -1); side('x', x1, 1); side('z', z0, -1); side('z', z1, 1);
  }
  // 천장 등
  yield; for (let k = 0; k < 3; k++) {
    const y = k * F + CEIL - 0.02, hole = (x, z) => !slabs.some((q) => Math.abs(q.y0 - (k * F + CEIL)) < 0.01 && Math.abs(q.x - x) < q.sx / 2 - 0.3 && Math.abs(q.z - z) < q.sz / 2 - 0.1);
    for (const s of [-1, 1]) { for (let x = -14; x <= 14; x += 2.8) for (const z of [5.3, 8.2, 10.4]) if (!hole(x, s * z)) lamp(x, y, s * z, 1.5, 0.24); for (const z of [-2.6, 0, 2.6]) for (const x of [8.4, 11.2, 14]) if (!hole(s * x, z)) lamp(s * x, y, z, 1.5, 0.24); }
  }
}
function lamp(x, y, z, w, d) { const e = 0.06; IN.quad([x - w / 2 - e, y - 0.015, z - d / 2 - e], [x + w / 2 + e, y - 0.015, z - d / 2 - e], [x + w / 2 + e, y - 0.015, z + d / 2 + e], [x - w / 2 - e, y - 0.015, z + d / 2 + e], [0, -1, 0], '#cfc9bb'); const q = rgb('#ffffff'), a = w / 2, c = d / 2, Y = y - 0.027; IN.flatPts(x, Y, z, a, c, q); }

// 바닥 발판 글자: 바깥(out)을 보고 다가가는 사람이 바로 읽게
const outTurn = (ax, out) => (ax === 'x' ? (out > 0 ? -Math.PI / 2 : Math.PI / 2) : out > 0 ? Math.PI : 0);
// 창틀 · 활짝 연 창짝 · 유리띠 · 문 · 비상구
function* windows(map) {
  yield; for (const d of map.deco) {
    if (d.t !== 'win' && d.t !== 'iwin' && d.t !== 'exit') continue;
    const y = d.y, k = floorOf(y), L = d.b - d.a, mid = (d.a + d.b) / 2;
    if (d.t === 'exit') { const lx = d.x1 - d.x0 > d.z1 - d.z0, w = lx ? d.x1 - d.x0 : d.z1 - d.z0, t = outTurn(d.ax, d.out); sign('mat', w, 0.5, (d.x0 + d.x1) / 2, y + 0.016, (d.z0 + d.z1) / 2, 'u', t); continue; }
    const P = d.ax === 'x' ? (u, yy, v) => [d.at + v, yy, u] : (u, yy, v) => [u, yy, d.at + v];
    const bar = (T, u, yy, v, su, sy, sv, c) => { const p = P(u, yy, v); const up = sy > su, sk = up ? 'tb' : d.ax === 'x' ? 'ns' : 'ew'; if (d.ax === 'x') T.box(p[0], p[1], p[2], sv, sy, su, c, sk); else T.box(p[0], p[1], p[2], su, sy, sv, c, sk); };
    const face = (s) => (d.ax === 'x' ? (s > 0 ? 'e' : 'w') : s > 0 ? 's' : 'n'); // v의 부호 → 보는 쪽
    if (d.t === 'iwin') { // 복도 쪽: 나무 틀, 방 이름표
      if (d.s === 'C') { const n = Math.max(1, Math.round(L / 1.2)); for (let i = 0; i <= n; i++) bar(IN, d.a + 0.03 + i * (L - 0.06) / n, y + 1.05 + (HEAD - 1.05) / 2, 0, 0.05, HEAD - 1.05, 0.07, WOOD); }
      else {
        for (const u of [d.a + 0.04, d.b - 0.04]) bar(IN, u, y + HEAD / 2, 0, 0.09, HEAD, 0.24, FC[k]); bar(IN, mid, y + HEAD - 0.03, 0, L, 0.08, 0.24, FC[k]);
        const south = d.ax === 'z' ? d.at > 0 : mid > 0, i = k * 2 + (south ? 0 : 1), v = d.ax === 'z' ? -Math.sign(d.at) : -Math.sign(d.at); sign('p' + i, 1.25, 0.24, ...P(mid, y + HEAD + 0.27, v * 0.125), face(v)); sign('p' + (d.ax === 'x' && k === 2 ? (south ? 6 : 7) : i), 1.25, 0.24, ...P(mid, y + HEAD + 0.27, -v * 0.125), face(-v));
      }
      continue;
    }
    const o = -d.in, v = d.in * 0.12, fr = d.s === 'O' ? '#12924c' : d.s === 'D' ? (Math.abs(d.at) > 14 && Math.abs(mid) < 1 && d.ax === 'x' ? TEAM(d.at) : '#4a5560') : WHITE, y0 = d.s === 'S' ? 0.85 : 0, H = TRANS - y0; // o: 바깥 방향
    for (const u of [d.a + 0.035, d.b - 0.035]) bar(OUT, u, y + y0 + H / 2, v, 0.07, H, 0.1, fr);
    bar(OUT, mid, y + TRANS, v, L, 0.08, 0.12, fr); if (!LITE) bar(OUT, mid, y + CEIL - 0.03, v, L, 0.06, 0.1, WHITE);
    if (d.s === 'S') { if (!LITE) for (const m of mullions(d)) bar(OUT, m, y + y0 + H / 2, v, 0.05, H, 0.06, WHITE); bar(OUT, mid, y + 0.88, v, L, 0.05, 0.08, WHITE); }
    if (d.s === 'O') { sign('exit', 1.0, 0.25, ...P(mid, y + TRANS + 0.2, d.in * 0.22), face(d.in)); sign('exit', 1.0, 0.25, ...P(mid, y + TRANS + 0.2, o * 0.02), face(o)); const p = P(mid, y + 0.016, d.in * 0.3); sign('mat', Math.min(L, 1.7), 0.5, p[0], p[1], p[2], 'u', outTurn(d.ax, o)); }
    // 유리띠 (막힘)
    { const n = LITE ? 1 : Math.max(1, Math.round(L / 1.2)); for (let i = 0; i < n; i++) { const a = d.a + L * i / n, b = d.a + L * (i + 1) / n; pane(P(a, y + TRANS + 0.03, v), P(b, y + TRANS + 0.03, v), P(b, y + CEIL, v), P(a, y + CEIL, v)); } }
    // 창짝: 양 끝에 달린 것을 바깥으로 활짝 (문은 더 크게)
    const door = d.s === 'D', w = door ? Math.min(1.05, L / 3) : Math.min(0.78, L * 0.24), yb = y + (door ? 0.05 : y0 + 0.06), yt = y + TRANS - 0.06, lean = door ? 0.12 : 0.24; // 활짝 연 창짝
    if (d.s !== 'B') for (const e of [-1, 1]) { const u = e < 0 ? d.a + 0.06 : d.b - 0.06, A = P(u, yb, 0), C = P(u + e * w * lean, yb, o * w); pane([A[0], yb, A[2]], [C[0], yb, C[2]], [C[0], yt, C[2]], [A[0], yt, A[2]]); }
  }
  // 정문: 팀 이름 문 간판, 남 · 북 문 위 현수막
  yield; for (const s of [-1, 1]) {
    sign(s < 0 ? 'gateB' : 'gateR', 1.5, 0.42, s * (BX - 0.04), 3.03, 0, s < 0 ? 'w' : 'e');
    OUT.box(s * 2, 4.0, s * (BZ + 0.05), 8.7, 1.0, 0.06, '#fff6df'); sign('banner', 8.6, 0.92, s * 2, 4.0, s * (BZ + 0.085), s > 0 ? 's' : 'n');
  }
}

// 계단: 옆판 · 비스듬한 손잡이 · 안내판
function* stairs(map) {
  const N = 12, RISE = 0.3, RUN = 0.45, len = (N - 1) * RUN;
  yield; for (const d of map.deco) {
    if (d.t !== 'stair') continue;
    const T = d.out ? OUT : IN, P = (u, w, y) => (d.ax === 'x' ? [d.at + d.dir * u, y, w] : [w, y, d.at + d.dir * u]), c = d.out ? TEAM(d.w0) : FC[Math.min(2, floorOf(d.y) + 1)], hr = d.out ? '#e9edf0' : WOOD, st = d.out ? '#e9edf0' : '#f4f6f6';
    for (const w of [d.w0, d.w1]) {
      const s = w === d.w0 ? -1 : 1, wi = w - s * 0.04, wo = w + s * 0.012, q0 = P(-0.02, wo, 0), q1 = P(len, wo, 0), ny = d.ax === 'x' ? [0, 0, s] : [s, 0, 0];
      { const a = [q0[0], d.y, q0[2]], b = [q1[0], d.y + (N - 1) * RISE - 0.34, q1[2]], e = [q1[0], d.y + (N - 1) * RISE + 0.02, q1[2]], f = [q0[0], d.y + RISE + 0.02, q0[2]]; T.quad(a, b, e, f, ny, c); T.quad(f, e, b, a, ny, c); } // 옆판 (앞뒤로 보임)
      if (!d.rails.includes(s < 0 ? 'a' : 'b')) continue;
      const top = (u, h) => P(u, wi, d.y + RISE + u / RUN * RISE * (N - 2) / (N - 1) + h);
      T.tube(top(0, 1.05), top(len, 1.05), 0.036, hr, 6); T.tube(top(0, 0.4), top(len, 0.4), 0.016, st, 4); T.tube(top(0, 0.72), top(len, 0.72), 0.016, st, 4);
      for (let i = 0; i <= 5; i++) { const u = Math.min(len - 0.03, Math.max(0.03, i * len / 5)); T.tube(top(u, -0.06), top(u, 1.05), 0.022, st, 4); }
    }
    // 계단 앞 안내: 첫 칸 앞면
    const up = d.y < 1 ? 'up2' : 'up3', p = P(-0.012, (d.w0 + d.w1) / 2, d.y + 0.15); sign(up, 0.52, 0.26, p[0], p[1], p[2], d.ax === 'x' ? (d.dir > 0 ? 'w' : 'e') : d.dir > 0 ? 'n' : 's');
  }
}

// 지붕: 난간 띠 · 유리 지붕 · 시계탑 · 물탱크
function* roof(map) {
  yield; for (const s of [-1, 1]) {
    OUT.box(0, TOP + 0.3, s * (BZ - 0.1), BX * 2 + 0.1, 0.62, 0.24, '#f4f1ea'); OUT.box(0, TOP + 0.63, s * (BZ - 0.1), BX * 2 + 0.2, 0.07, 0.34, '#2c6a86');
    OUT.box(s * (BX - 0.1), TOP + 0.3, 0, 0.24, 0.62, BZ * 2 + 0.1, '#f4f1ea'); OUT.box(s * (BX - 0.1), TOP + 0.63, 0, 0.34, 0.07, BZ * 2 + 0.2, '#2c6a86');
    // 시계 간판 (남 · 북)
    OUT.box(0, TOP + 1.35, s * (BZ - 0.1), 9.4, 2.1, 0.34, '#f4f1ea'); OUT.box(0, TOP + 2.45, s * (BZ - 0.1), 9.6, 0.12, 0.5, '#2c6a86'); sign('clock', 1.75, 1.75, 0, TOP + 1.38, s * (BZ + 0.09), s > 0 ? 's' : 'n');
    for (const e of [-1, 1]) OUT.box(e * 2.9, TOP + 1.38, s * (BZ + 0.08), 3.0, 0.16, 0.05, e * s < 0 ? '#2f6fd0' : '#d8433b'), OUT.box(e * 2.9, TOP + 1.0, s * (BZ + 0.08), 2.2, 0.16, 0.05, '#f2c14e'), OUT.box(e * 2.9, TOP + 1.76, s * (BZ + 0.08), 2.2, 0.16, 0.05, '#5fbfa8');
    OUT.box(s * 11.5, TOP + 0.9, -s * 7.6, 2.4, 1.8, 2.4, '#e9b93c'); OUT.box(s * 11.5, TOP + 1.85, -s * 7.6, 2.5, 0.12, 2.5, '#c9992a'); OUT.box(s * 10.5, TOP + 0.8, s * 7.4, 3.4, 1.6, 1.6, '#d5dade');
  }
  // 유리 지붕 (박공): 가운데 용마루가 1.1m 솟음
  const RH = 1.1, n = 6, w = VX * 2 / n;
  yield; for (const s of [-1, 1]) {
    for (let i = 0; i < n; i++) { const a = -VX + i * w, b = a + w; for (const [t0, t1] of [[0, 0.5], [0.5, 1]]) pane([a, TOP + 0.05 + RH * t0, s * VZ * (1 - t0)], [b, TOP + 0.05 + RH * t0, s * VZ * (1 - t0)], [b, TOP + 0.05 + RH * t1, s * VZ * (1 - t1)], [a, TOP + 0.05 + RH * t1, s * VZ * (1 - t1)]); }
    for (let i = 0; i <= n; i++) IN.tube([-VX + i * w, TOP, s * VZ], [-VX + i * w, TOP + RH, 0], 0.045, WHITE, 5); IN.tube([-VX, TOP + 0.04, s * VZ], [VX, TOP + 0.04, s * VZ], 0.06, WHITE, 5); IN.tube([-VX, TOP + RH / 2, s * VZ / 2], [VX, TOP + RH / 2, s * VZ / 2], 0.035, WHITE, 5);
    IN.tube([s * VX, TOP + 0.04, -VZ], [s * VX, TOP + 0.04, VZ], 0.05, WHITE, 5);
  }
  IN.tube([-VX, TOP + RH, 0], [VX, TOP + RH, 0], 0.06, WHITE, 5);
  // 홀 위: 종이비행기 모빌 (아무도 안 가는 높이)
  yield; if (!LITE) { const r = rnd(44); for (let i = 0; i < 14; i++) { const x = (r() - 0.5) * 11, z = (r() - 0.5) * 6.4, y = TOP - 0.9 - r() * 0.9, a = r() * 6.28, q = 0.34, c = hue([WHITE, '#f2c14e', '#7fc4ea', '#f2a0b8', '#9fd8b8'], r), D = [Math.sin(a), Math.cos(a)], R2 = [D[1], -D[0]]; IN.tube([x, y, z], [x, TOP + 0.3, z], 0.006, '#dfe6ea', 3); const nose = [x + D[0] * q, y, z + D[1] * q], tail = [x - D[0] * q, y + 0.03, z - D[1] * q]; for (const s of [-1, 1]) { const wing = [x - D[0] * q + s * R2[0] * q * 0.8, y + 0.1, z - D[1] * q + s * R2[1] * q * 0.8]; for (const [t, ny] of [[[nose, tail, wing], 1], [[nose, wing, tail], 1], ]) for (const v of t) IN.v(v[0], v[1], v[2], 0, ny, 0, rgb(c), 0, 0); } } }
}

// 학교 담 (서 · 동쪽 가운데는 교문)
function* fence(map) {
  const hw = map.w / 2, hd = map.d / 2, H = map.wallH;
  const wall = (x, z, L, ns) => { const n = Math.round(L / 4), w = L / n; if (ns) brickBox(x, H / 2 - 0.06, z, 0.2, H - 0.12, L); else brickBox(x, H / 2 - 0.06, z, L, H - 0.12, 0.2); OUT.box(x, H - 0.05, z, ns ? 0.36 : L + 0.1, 0.12, ns ? L + 0.1 : 0.36, '#efe9dc'); for (let i = 0; i <= n; i++) { const u = -L / 2 + i * w; OUT.box(ns ? x : x + u, H / 2 + 0.03, ns ? z + u : z, 0.38, H + 0.06, 0.38, '#efe9dc'); OUT.box(ns ? x : x + u, H + 0.1, ns ? z + u : z, 0.46, 0.1, 0.46, '#b5654a'); } };
  yield; wall(0, -hd - 0.14, map.w + 0.5, false); wall(0, hd + 0.14, map.w + 0.5, false);
  yield; for (const s of [-1, 1]) {
    for (const e of [-1, 1]) wall(s * (hw + 0.14), e * (hd + 3.6) / 2, hd - 3.6, true);
    // 교문: 기둥 둘 + 닫힌 철문
    for (const e of [-1, 1]) { OUT.box(s * (hw + 0.2), 1.6, e * 3.4, 0.7, 3.2, 0.7, '#efe9dc'); OUT.box(s * (hw + 0.2), 3.26, e * 3.4, 0.86, 0.14, 0.86, TEAM(s)); }
    OUT.box(s * (hw + 0.12), 1.2, 0, 0.05, 2.3, 6.1, '#51616c'); for (let i = 0; i <= 20; i += LITE ? 5 : 1) OUT.box(s * (hw + 0.08), 1.2, -3 + i * 0.3, 0.05, 2.36, 0.07, i % 5 ? '#e9edf0' : TEAM(s)); for (const y of [0.25, 1.2, 2.3]) OUT.box(s * (hw + 0.07), y, 0, 0.06, 0.08, 6.1, '#e9edf0');
    // 담 안쪽 벽화 (남 · 북쪽 담)
    for (const e of [-1, 1]) sign(s * e > 0 ? 'mural0' : 'mural1', 5.6, 1.6, s * 14, 1.2, e * (hd + 0.03), e > 0 ? 'n' : 's');
    sign('start', 2.4, 0.8, s * 25.5, 1.5, s * (hd + 0.03), s > 0 ? 'n' : 's'); sign('start', 2.4, 0.8, -s * 9.2, 1.5, s * (hd + 0.03), s > 0 ? 'n' : 's');
  }
}

// 운동회 꾸밈: 만국기 (건물 지붕에서 담 모서리 기둥까지. 사람 머리보다 훨씬 위)
function* yard(map) {
  const hd = map.d / 2, hw = map.w / 2, cs = ['#d8433b', '#2f6fd0', '#f2c14e', '#ffffff', '#3fae7d', '#f0893a', '#b06cc9'];
  const line = (a, b, sag) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.round(L / 0.62), P = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]; for (let i = 0; i < n; i++) { const p = P(i / n), q = P((i + 1) / n), m = P((i + 0.5) / n); if (i % 2 === 0) OUT.tube(p, P(Math.min(1, (i + 2) / n)), 0.01, '#e9edf0', 3); const c = rgb(cs[i % cs.length]), d = [(q[0] - p[0]) * 0.12, 0, (q[2] - p[2]) * 0.12], A = [p[0] + d[0], p[1], p[2] + d[2]], B = [q[0] - d[0], q[1], q[2] - d[2]], C = [m[0] + 0.06, m[1] - 0.44, m[2] + 0.06]; for (const v of [A, C, B, A, B, C]) OUT.v(v[0], v[1], v[2], 0, 0.75, 0.66, c, 0, 0); } };
  yield; for (const s of [-1, 1]) for (const e of [-1, 1]) { OUT.tube([s * 20, 0, e * (hd + 0.14)], [s * 20, 7, e * (hd + 0.14)], 0.07, '#e9edf0', 6); OUT.geo(BALL, '#f2c14e', s * 20, 7.05, e * (hd + 0.14), 0.13); }
  yield; if (LITE) return;
  yield; for (const s of [-1, 1]) for (const e of [-1, 1]) { line([s * 4.6, TOP + 2.2, e * BZ], [s * 20, 6.9, e * (hd + 0.14)], 1.0); line([s * BX, TOP + 0.6, e * (BZ - 0.6)], [s * 20, 6.9, e * (hd + 0.14)], 0.7); line([s * BX, TOP + 0.6, e * (BZ - 3)], [s * hw, 3.3, e * 3.4], 1.0); }
}

// ---------- 담 밖 동네 ----------
function* outside(world, map, dyn) {
  const hw = map.w / 2, hd = map.d / 2, r = rnd(77);
  yield; { // 땅: 보도 → 도로 → 풀밭
    const t = LITE ? null : canvasTex(1024, 1024, (g, W) => {
      const S = W / 420, X = (v) => (v + 210) * S; g.fillStyle = '#a9ae69'; g.fillRect(0, 0, W, W);
      for (let i = 0; i < 700; i++) { g.fillStyle = hue(['rgba(140,150,80,.4)', 'rgba(205,180,100,.35)', 'rgba(190,140,80,.25)'], r); g.beginPath(); g.ellipse(r() * W, r() * W, 4 + r() * 22, 3 + r() * 12, r() * 3, 0, 7); g.fill(); }
      g.fillStyle = '#cfc8ba'; g.fillRect(X(-43), X(-30), 86 * S, 60 * S); g.fillStyle = '#6a6e74'; for (const v of [-48, 48]) g.fillRect(X(v - 5), 0, 10 * S, W); for (const v of [-35, 35]) g.fillRect(0, X(v - 5), W, 10 * S);
      g.fillStyle = '#f2ecd8'; for (let q = 0; q < W; q += 14) { for (const v of [-48, 48]) g.fillRect(X(v) - 0.6, q, 1.3, 7); for (const v of [-35, 35]) g.fillRect(q, X(v) - 0.6, 7, 1.3); }
      for (const v of [-48, 48]) for (let i = -4; i <= 4; i++) g.fillRect(X(v - 4.4), X(i * 1.0) - 0.6, 8.8 * S, 1.3);
    }, true);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), new THREE.MeshLambertMaterial(LITE ? { color: '#aeac74' } : { map: t })); p.rotation.x = -Math.PI / 2; p.position.y = -0.06; p.userData.keep = true; p.renderOrder = 3; world.add(p);
  }
  // 가로수: 담 바로 밖은 둥글게, 길 건너는 단순하게
  yield; for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) trunkTree(-32 + i * 8 + (r() - 0.5) * 2, s * (hd + 2.4 + r()), r, !LITE, 1.15 + r() * 0.35);
    for (let i = 0; i < 5; i++) if (i !== 2) trunkTree(s * (hw + 2.6 + r()), -18 + i * 9 + (r() - 0.5), r, !LITE, 1.15 + r() * 0.35);
    for (let i = 0; i < (LITE ? 6 : 13); i++) { trunkTree(-60 + i * 10 + r() * 4, s * (hd + 21 + r() * 5), r, 0, 1.5 + r() * 0.7); if (i < 8) trunkTree(s * (hw + 21 + r() * 5), -36 + i * 10 + r() * 3, r, 0, 1.5 + r() * 0.7); }
  }
  // 집: 박공지붕 주택
  const house = (x, z, ry, c, rf) => { const w = 8 + r() * 2, d = 7, h = 5.4 + r(), cs = Math.cos(ry), sn = Math.sin(ry), W2 = (px, y, pz) => [x + px * cs + pz * sn, y, z - px * sn + pz * cs], n = (a, b) => [a * cs + b * sn, 0, -a * sn + b * cs], a = w / 2, b = d / 2, H = h + 2.4;
    OUT.quad(W2(-a, 0, b), W2(a, 0, b), W2(a, h, b), W2(-a, h, b), n(0, 1), c).quad(W2(a, 0, -b), W2(-a, 0, -b), W2(-a, h, -b), W2(a, h, -b), n(0, -1), c).quad(W2(a, 0, b), W2(a, 0, -b), W2(a, h, -b), W2(a, h, b), n(1, 0), c).quad(W2(-a, 0, -b), W2(-a, 0, b), W2(-a, h, b), W2(-a, h, -b), n(-1, 0), c);
    for (const s of [-1, 1]) { const N = n(s, 0), p = [W2(s * a, h, s * b), W2(s * a, h, -s * b), W2(s * a, H, 0)]; for (const v of p) OUT.v(v[0], v[1], v[2], N[0], 0, N[2], rgb(c), 0, 0); const nn = [sn * s * 0.55, 0.83, cs * s * 0.55], e = 0.6; const q = [W2(-s * (a + e), h - 0.35, s * (b + e)), W2(s * (a + e), h - 0.35, s * (b + e)), W2(s * (a + e), H, 0), W2(-s * (a + e), H, 0)]; OUT.quad(...q, nn, rf); for (const u of [-0.26, 0.26]) for (const y of [1.3, 3.8]) OUT.quad(W2(s * (u * w - 0.7), y, s * (b + 0.04)), W2(s * (u * w + 0.7), y, s * (b + 0.04)), W2(s * (u * w + 0.7), y + 1.2, s * (b + 0.04)), W2(s * (u * w - 0.7), y + 1.2, s * (b + 0.04)), n(0, s), '#5f7f95'); } };
  yield; for (let i = 0; i < (LITE ? 6 : 12); i++) { const s = i % 2 ? 1 : -1; house(-66 + (i >> 1) * 26 + r() * 6, s * (52 + r() * 6), r() * 0.3, hue(['#f3e6cd', '#eedcd0', '#e6ebee', '#f5efdc'], r), hue(['#b5533c', '#6b7a88', '#9a5a3c', '#4f7a6a'], r)); }
  yield; for (const s of [-1, 1]) for (const z of [-26, 0, 26]) house(s * (64 + r() * 4), z + r() * 4, Math.PI / 2 + r() * 0.2, hue(['#f3e6cd', '#eedcd0', '#e6ebee'], r), hue(['#b5533c', '#6b7a88', '#9a5a3c'], r));
  // 아파트 단지
  yield; {
    const FW = 24, FH = 48, facade = () => canvasTex(256, 512, (g, W, H) => { g.fillStyle = '#f4efe4'; g.fillRect(0, 0, W, H); for (let y = 0; y < 16; y++) for (let x = 0; x < 6; x++) { const X = x * 42.7, Y = y * 32; g.fillStyle = '#ddd6c8'; g.fillRect(X, Y, 42.7, 3); g.fillStyle = ['#7f9db3', '#8fabbe', '#6d8ca4', '#9bb5c5'][Math.floor(r() * 4)]; g.fillRect(X + 5, Y + 8, 20, 17); g.fillRect(X + 29, Y + 10, 8, 12); g.fillStyle = 'rgba(255,255,255,.75)'; g.fillRect(X + 14, Y + 8, 1.5, 17); } g.fillStyle = '#7fae9c'; g.fillRect(0, 0, 9, H); });
    const pos = [], uv = [], nor = [];
    for (const [cx, cz, w, d, h] of [[-92, -78, 26, 11, 38], [-54, -92, 26, 11, 46], [38, -96, 26, 11, 42], [92, -70, 11, 26, 36], [108, 4, 11, 26, 44], [88, 74, 26, 11, 40], [20, 98, 26, 11, 45], [-48, 92, 26, 11, 36], [-104, 40, 11, 26, 42], [-112, -22, 11, 26, 47]].filter((_, i) => !LITE || i % 2 === 0)) {
      const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, ring = [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];
      for (let i = 0; i < 4; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % 4], u = Math.hypot(bx - ax, bz - az) / FW, nx = -(bz - az), nz = bx - ax, l = Math.hypot(nx, nz); for (const [x, z, y, q] of [[ax, az, 0, 0], [bx, bz, 0, u], [bx, bz, h, u], [ax, az, 0, 0], [bx, bz, h, u], [ax, az, h, 0]]) { pos.push(x, y, z); uv.push(q, (y - h) / FH); nor.push(nx / l, 0, nz / l); } }
      OUT.box(cx, h + 1, cz, w * 0.3, 3, d * 0.5, '#d9d5cb');
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial(LITE ? { color: '#dedbd2' } : { map: facade() })); m.userData.keep = true; m.renderOrder = 2; world.add(m);
  }
  yield; { // 단풍 든 산
    const N = 90, p = [], c = [], y = (a) => 13 + 15 * (0.5 + 0.5 * Math.sin(a * 3 + 0.4)) + 7 * Math.sin(a * 7 + 1.6) + 2.5 * Math.sin(a * 17), R = 200, lo = rgb('#c9a05e'), hi = rgb('#a5774f');
    for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2, b = (i + 1) / N * Math.PI * 2, A = [Math.cos(a) * R, Math.sin(a) * R], B = [Math.cos(b) * R, Math.sin(b) * R]; p.push(A[0], -1, A[1], A[0], y(a), A[1], B[0], -1, B[1], B[0], -1, B[1], A[0], y(a), A[1], B[0], y(b), B[1]); c.push(...lo, ...hi, ...lo, ...lo, ...hi, ...hi); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.userData.keep = true; m.frustumCulled = false; m.renderOrder = 4; world.add(m);
  }
  yield; { // 하늘: 높고 파란 가을 하늘 + 새털구름. 가장 먼 깊이에 맨 나중에 그림 (가려진 곳은 색을 계산하지 않음)
    const sm = new THREE.ShaderMaterial({
      uniforms: { uTop: { value: new THREE.Color('#2f7fdc') }, uMid: { value: new THREE.Color('#86c2f2') }, uHor: { value: new THREE.Color('#e9f2f4') }, uSun: { value: SUN.clone() }, uT: { value: 0 }, uC: { value: LITE ? 0 : 1 } },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; }',
      fragmentShader: 'uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uHor; uniform vec3 uSun; uniform float uT; uniform float uC; varying vec3 vD;\n' +
        'float hs(vec2 p){ return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.55); }\n' +
        'float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hs(i), hs(i + vec2(1.0, 0.0)), f.x), mix(hs(i + vec2(0.0, 1.0)), hs(i + vec2(1.0, 1.0)), f.x), f.y); }\n' +
        'void main(){ vec3 d = normalize(vD); float h = clamp(d.y, 0.0, 1.0); vec3 c = mix(uHor, uMid, smoothstep(0.0, 0.18, h)); c = mix(c, uTop, smoothstep(0.12, 0.62, h));\n' +
        ' float s = max(dot(d, uSun), 0.0); c += vec3(1.0, 0.92, 0.76) * (pow(s, 260.0) * 0.9 + pow(s, 10.0) * 0.15);\n' +
        ' if (uC > 0.5 && d.y > 0.05) { vec2 p = d.xz / (d.y + 0.2) * vec2(1.1, 2.6) + vec2(uT * 0.004, 0.0); float n = ns(p) * 0.5 + ns(p * vec2(2.1, 3.3)) * 0.3 + ns(p * vec2(4.6, 8.0)) * 0.2; c = mix(c, vec3(1.0), smoothstep(0.5, 0.82, n) * smoothstep(0.05, 0.24, d.y) * 0.8); }\n' +
        ' gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n}',
      side: THREE.BackSide, depthWrite: false, fog: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(230, 24, 14), sm);
    sky.userData.keep = true; sky.renderOrder = 10; sky.frustumCulled = false; world.add(sky); dyn.sky = sky;
  }
}

// ---------- 매 화면 ----------
export function tick(dt, camera) {
  const a = anim; if (!a) return;
  a.t += dt;
  if (a.sky) { a.sky.position.copy(camera.position); a.sky.material.uniforms.uT.value = a.t; }
}
