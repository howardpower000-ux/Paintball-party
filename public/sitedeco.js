// 고층 공사장 맵(여러 층)의 그림. 게임 규칙(충돌 · 시야 · 봇 길)은 maps.json의 상자가 정하고, 여기서는 보이는 모양만 만들어요.
// 상자는 보이는 그대로 막혀야 하니까, 모양을 꾸며도 크기는 상자와 같게 했어요. 가는 파이프(bars)만 탄환이 사이로 지나가요.
//
// game.js에서 부르는 곳: begin(맵 만들기 시작), paintGround(1층 바닥 그림), box(상자 모양), build(바닥판 윗면 · 계단 난간 · 비계 · 크레인 · 도시 · 하늘), tick(매 화면 움직임).
// ownWalls = 바깥벽(공사장 가림막)을 여기서 그림. 움직이지 않는 것은 game.js의 mergeStatic이 재질별로 합쳐서 그리는 횟수가 적음.
// 그림자: 게임에 실시간 그림자가 없어서, 해 방향으로 상자들을 밀어 낸 모양을 바닥 그림에 미리 구워 넣고(shade), 지붕 밑 물건은 조금 어둡게(TINT) 칠함.
// 가벼운 그래픽(lite)이면 무늬 대신 단색, 크레인 멈춤, 구름 · 철근 · 작은 부품 · 먼 건물 일부를 뺌.
import { poly } from './geocache.js';
import * as THREE from './vendor/three.module.min.js';

let cache = new Map(); // 이번 맵에서 쓰는 재질 · 무늬 (맵을 바꾸면 game.js clearWorld가 정리하고 begin에서 새로 만듦)
let anim = null, LITE = false, MAP = null, TINT = false;
export const ownWalls = true;

const SUN = new THREE.Vector3(14, 26, 12).normalize(); // game.js THEMES.highrise.sunPos와 같은 방향
const SHX = -14 / 26, SHZ = -12 / 26;                  // 높이 1m당 그림자가 밀리는 거리
const F = 3.6;                                         // 층 높이
const YEL = '#f2b61f', STEEL = '#8b939c', TEAM = (x) => (x < 0 ? '#2f6fd0' : '#d8433b');

function rnd(seed) { let s = Math.abs(Math.round(seed)) % 2147483646 + 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function mat(key, make) { let m = cache.get(key); if (!m) { m = make(); cache.set(key, m); } return m; }
const _c = new THREE.Color();
const dim = (c) => '#' + _c.set(c).multiply(new THREE.Color(0.62, 0.64, 0.71)).getHexString(); // 지붕 밑(그늘) 색
const lam = (c) => { const k = TINT ? dim(c) : c; return mat('l' + k, () => new THREE.MeshLambertMaterial({ color: k })); };
function canvasTex(w, h, draw, clamp) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}
const AVG = { conc: '#b9b6ae', ply: '#c99a5e', deck: '#c2a06c', brick: '#ad5240' };
// 무늬 재질. 그늘이면 어두운 것을 따로 씀 (무늬마다 재질 둘까지)
const texMat = (key, tex) => (LITE ? lam(AVG[key]) : mat('t' + key + (TINT ? 'd' : ''), () => new THREE.MeshLambertMaterial({ map: tex(), color: TINT ? dim('#ffffff') : '#ffffff' })));
const mesh = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x || 0, y || 0, z || 0); return o; };
const UNIT = new THREE.BoxGeometry(1, 1, 1);
const boxM = (sx, sy, sz, m, x, y, z) => { const o = mesh(UNIT, m, x, y, z); o.scale.set(sx, sy, sz); return o; };
const grp = (...list) => { const g = new THREE.Group(); for (const o of list) if (o) g.add(o); return g; };
// 두 점을 잇는 파이프
const _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
function tube(a, b, r, m, seg = 6) {
  _d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const l = _d.length();
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, seg, 1, true), m);
  o.quaternion.setFromUnitVectors(_up, _d.multiplyScalar(1 / l)); o.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return o;
}
// 무늬 크기가 실제 크기(tile m)로 나오는 상자. (cx, cy, cz)는 무늬를 이어 붙일 세계 좌표
function worldBox(sx, sy, sz, tile, cx = 0, cy = 0, cz = 0) {
  const geo = new THREE.BoxGeometry(sx, sy, sz), p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + cx, y = p.getY(i) + cy, z = p.getZ(i) + cz;
    if (Math.abs(n.getX(i)) > 0.5) uv.setXY(i, z / tile, y / tile); else if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, x / tile, z / tile); else uv.setXY(i, x / tile, y / tile);
  }
  return geo;
}
// 긴 쪽이 늘 z가 되게 돌려 주는 묶음
function longZ(b) { const g = new THREE.Group(), inner = new THREE.Group(); g.add(inner); if (b.sx > b.sz) inner.rotation.y = Math.PI / 2; return [g, inner, Math.max(b.sx, b.sz), Math.min(b.sx, b.sz)]; }

export function begin(opt = {}) { cache = new Map(); LITE = !!opt.lite; MAP = opt.map || null; TINT = false; anim = { t: 0, sky: null, jib: null, blink: null }; }
export function active() { return !!anim; }
export function tree() { return new THREE.Group(); }
export function bushFlowers() {}

// 해를 가리는 바닥판이 위에 있는지
function covered(x, y, z) {
  for (const b of MAP.boxes) {
    if (b.kind !== 'slab' && b.kind !== 'plank') continue;
    const t = b.y0 - y; if (t < 0.02) continue;
    const px = x - SHX * t, pz = z - SHZ * t;
    if (px > b.x - b.sx / 2 && px < b.x + b.sx / 2 && pz > b.z - b.sz / 2 && pz < b.z + b.sz / 2) return true;
  }
  return false;
}

// ---------- 무늬 ----------
// 노출 콘크리트 (한 장 = 2m): 거푸집 자국 + 얼룩 + 폼타이 구멍
const concTex = () => mat('xconc', () => canvasTex(256, 256, (g, W, H) => {
  g.fillStyle = '#b9b6ae'; g.fillRect(0, 0, W, H);
  const r = rnd(51);
  for (let i = 0; i < 300; i++) { g.fillStyle = r() > 0.5 ? 'rgba(80,76,70,.055)' : 'rgba(255,255,255,.06)'; g.beginPath(); g.ellipse(r() * W, r() * H, 6 + r() * 26, 4 + r() * 14, r() * 3, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = 'rgba(60,56,52,.22)'; g.fillRect(0, 0, W, 1.5); g.fillRect(0, 128, W, 1.5); g.fillRect(0, 0, 1.5, H);
  for (const y of [40, 88, 168, 216]) for (const x of [40, 104, 168, 232]) { g.fillStyle = 'rgba(55,52,48,.45)'; g.beginPath(); g.arc(x, y, 2.4, 0, Math.PI * 2); g.fill(); }
  for (let i = 0; i < 9; i++) { const x = r() * W, l = 30 + r() * 80; const gr = g.createLinearGradient(0, 0, 0, l); gr.addColorStop(0, 'rgba(110,80,55,.18)'); gr.addColorStop(1, 'rgba(110,80,55,0)'); g.fillStyle = gr; g.fillRect(x, 0, 2 + r() * 5, l); }
}));
// 거푸집 합판 (한 장 = 1.2m)
const plyTex = () => mat('xply', () => canvasTex(192, 192, (g, W, H) => {
  g.fillStyle = '#c99a5e'; g.fillRect(0, 0, W, H);
  const r = rnd(9);
  for (let i = 0; i < 90; i++) { g.strokeStyle = r() > 0.5 ? 'rgba(110,70,30,.16)' : 'rgba(255,225,170,.16)'; g.lineWidth = 0.6 + r() * 1.6; const y = r() * H; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(60, y + (r() - 0.5) * 16, 130, y + (r() - 0.5) * 16, W, y); g.stroke(); }
  for (let i = 0; i < 5; i++) { g.fillStyle = 'rgba(100,60,25,.4)'; g.beginPath(); g.ellipse(r() * W, r() * H, 3, 1.6, 0, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = 'rgba(70,42,18,.55)'; g.fillRect(0, 0, 2, H); g.fillStyle = 'rgba(40,40,40,.5)'; for (const y of [14, 96, 178]) { g.fillRect(8, y, 3, 3); g.fillRect(W - 9, y, 3, 3); }
}));
// 비계 발판 (한 장 = 1.2m, 널 4장)
const deckTex = () => mat('xdeck', () => canvasTex(192, 192, (g, W, H) => {
  const r = rnd(23), cols = ['#c7a672', '#b99660', '#cdae7c', '#bf9d69'];
  for (let k = 0; k < 4; k++) {
    g.fillStyle = cols[k]; g.fillRect(0, k * 48, W, 48);
    for (let i = 0; i < 16; i++) { g.strokeStyle = r() > 0.5 ? 'rgba(95,65,30,.2)' : 'rgba(255,235,195,.18)'; g.lineWidth = 0.7 + r(); const y = k * 48 + 3 + r() * 42; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y + (r() - 0.5) * 4); g.stroke(); }
    g.fillStyle = 'rgba(35,25,15,.8)'; g.fillRect(0, k * 48, W, 2.5);
    g.fillStyle = 'rgba(70,75,80,.75)'; g.fillRect(6, k * 48 + 8, 4, 32);
  }
}));
// 벽돌 (한 장 = 0.6m)
const brickTex = () => mat('xbrick', () => canvasTex(128, 128, (g, W, H) => {
  g.fillStyle = '#7d4437'; g.fillRect(0, 0, W, H);
  const r = rnd(3), cols = ['#b4553c', '#a94c36', '#bd6147', '#a5503d'];
  for (let y = 0; y < 8; y++) for (let x = -1; x < 4; x++) { g.fillStyle = cols[Math.floor(r() * 4)]; g.fillRect(x * 42.7 + (y % 2) * 21 + 1.5, y * 16 + 1.5, 39.7, 13); }
}));

// 표지판 모음 (한 장에 다 넣어서 그리는 횟수 하나). 자리는 [x0, y0, x1, y1] 픽셀
const SG = { f1: [0, 0, 256, 256], f2: [256, 0, 512, 256], f3: [512, 0, 768, 256], fall: [768, 0, 1024, 128], helmet: [768, 128, 1024, 256], haz: [0, 256, 512, 320], office: [512, 256, 768, 320], up2: [768, 256, 1024, 320], safe: [0, 320, 1024, 448], up3: [0, 448, 256, 512], flagB: [256, 448, 512, 512], flagR: [512, 448, 768, 512], jump: [768, 448, 1024, 512] };
const signTex = () => mat('xsign', () => canvasTex(1024, 512, (g) => {
  const font = (px, w = 900) => { g.font = `${w} ${px}px "Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",Helvetica,Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; };
  const fill = (k, c) => { const q = SG[k]; g.fillStyle = c; g.fillRect(q[0], q[1], q[2] - q[0], q[3] - q[1]); return q; };
  const text = (k, s, px, c, dx = 0, dy = 0) => { const q = SG[k]; font(px); g.fillStyle = c; g.fillText(s, (q[0] + q[2]) / 2 + dx, (q[1] + q[3]) / 2 + dy); };
  [['f1', '1F', '#2b8a57'], ['f2', '2F', '#e8731c'], ['f3', '3F', '#c2347a']].forEach(([k, s, c]) => { fill(k, c); text(k, s, 168, '#ffffff', 0, 8); });
  let q = fill('fall', '#ffd21f'); g.strokeStyle = '#1c1c1c'; g.lineWidth = 8; g.strokeRect(q[0] + 6, q[1] + 6, 244, 116); g.fillStyle = '#1c1c1c'; g.beginPath(); g.moveTo(q[0] + 56, q[1] + 24); g.lineTo(q[0] + 96, q[1] + 98); g.lineTo(q[0] + 16, q[1] + 98); g.fill(); font(48); g.fillStyle = '#ffd21f'; g.fillText('!', q[0] + 56, q[1] + 74); g.fillStyle = '#1c1c1c'; font(34); g.fillText('추락주의', q[0] + 174, q[1] + 66);
  q = fill('helmet', '#1f63c4'); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(q[0] + 58, q[1] + 72, 30, Math.PI, 0); g.fill(); g.fillRect(q[0] + 20, q[1] + 72, 78, 10); g.fillStyle = '#1f63c4'; g.fillRect(q[0] + 54, q[1] + 44, 8, 24); g.fillStyle = '#ffffff'; font(32); g.fillText('안전모', q[0] + 176, q[1] + 46); g.fillText('착용', q[0] + 176, q[1] + 88);
  q = SG.haz; g.save(); g.beginPath(); g.rect(q[0], q[1], 512, 64); g.clip(); g.fillStyle = '#ffcf1a'; g.fillRect(q[0], q[1], 512, 64); g.fillStyle = '#1d1d1f'; for (let x = -64; x < 576; x += 64) { g.beginPath(); g.moveTo(x, q[3]); g.lineTo(x + 32, q[3]); g.lineTo(x + 96, q[1]); g.lineTo(x + 64, q[1]); g.fill(); } g.restore();
  fill('office', '#1f4f8f'); text('office', '현장사무실', 42, '#ffffff', 0, 3);
  fill('up2', '#1f9d5a'); text('up2', '▲ 2층 계단', 40, '#ffffff', 0, 3); fill('up3', '#1f9d5a'); text('up3', '▲ 3층 계단', 40, '#ffffff', 0, 3);
  q = fill('safe', '#f4f6f5'); g.fillStyle = '#1b9a55'; g.fillRect(q[0], q[1], 1024, 14); g.fillRect(q[0], q[3] - 14, 1024, 14); g.fillStyle = '#1b9a55'; g.fillRect(476, 350, 24, 68); g.fillRect(454, 372, 68, 24); font(74); g.fillText('안 전', 240, 388); g.fillText('제 일', 736, 388);
  fill('flagB', '#2f6fd0'); text('flagB', 'BLUE', 46, '#ffffff', 0, 3); fill('flagR', '#d8433b'); text('flagR', 'RED', 46, '#ffffff', 0, 3);
  fill('jump', '#ffcf1a'); text('jump', '▼ 뛰어내리기', 36, '#1d1d1f', 0, 3);
}, true));
const signMat = () => mat('signs' + (TINT ? 'd' : ''), () => new THREE.MeshLambertMaterial({ map: signTex(), color: TINT ? '#b9bdc8' : '#ffffff' }));
function sign(k, w, h, x, y, z, ry = 0, flat = false) { // flat: 바닥에 눕힘
  const q = SG[k], geo = new THREE.PlaneGeometry(w, h), uv = geo.attributes.uv, e = 1.5;
  const u0 = (q[0] + e) / 1024, u1 = (q[2] - e) / 1024, v0 = 1 - (q[3] - e) / 512, v1 = 1 - (q[1] + e) / 512;
  uv.setXY(0, u0, v1); uv.setXY(1, u1, v1); uv.setXY(2, u0, v0); uv.setXY(3, u1, v0);
  if (flat) geo.rotateX(-Math.PI / 2);
  geo.rotateY(ry);
  return mesh(geo, signMat(), x, y, z);
}

// ---------- 상자 모양 ----------
// 골진 철판 면: 세로 줄을 두 색으로 번갈아 (무늬 그림 없이 → 색이 여러 가지라도 그리는 횟수가 안 늘어남)
function ribbed(sx, sy, sz, color, pitch = 0.3) {
  const g = new THREE.Group(), pos = [[], []], nor = [[], []];
  const side = (L, off, ax, s) => {
    const n = Math.max(1, Math.round(L / pitch)), w = L / n;
    for (let i = 0; i < n * 2; i++) {
      const a = -L / 2 + i * w / 2, b = a + w / 2, P = pos[i % 2], N = nor[i % 2];
      const v = (t, y) => (ax === 'x' ? [off * s, y, t] : [t, y, off * s]);
      const A = v(a, -sy / 2), B = v(b, -sy / 2), C = v(b, sy / 2), D = v(a, sy / 2), flip = (ax === 'x') === (s > 0);
      for (const q of flip ? [A, C, B, A, D, C] : [A, B, C, A, C, D]) { P.push(...q); N.push(ax === 'x' ? s : 0, 0, ax === 'x' ? 0 : s); }
    }
  };
  side(sz, sx / 2, 'x', 1); side(sz, sx / 2, 'x', -1); side(sx, sz / 2, 'z', 1); side(sx, sz / 2, 'z', -1);
  const dark = '#' + _c.set(color).multiplyScalar(0.74).getHexString();
  [color, dark].forEach((c, k) => { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos[k], 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor[k], 3)); g.add(new THREE.Mesh(geo, lam(c))); });
  const top = new THREE.PlaneGeometry(sx, sz); top.rotateX(-Math.PI / 2); g.add(mesh(top, lam(color), 0, sy / 2, 0));
  return g;
}
export function box(b) {
  TINT = b.kind !== 'slab' && covered(b.x, b.y0 + Math.min(b.h, 1.2), b.z);
  const o = shape(b);
  TINT = false;
  return o;
}
function shape(b) {
  const h = b.h, B0 = -h / 2, r = rnd(b.x * 13 + b.z * 31 + b.y0 * 7 + 5);
  switch (b.kind) {
    case 'slab': { // 바닥판: 옆면과 밑면만 (윗면은 build에서 그림자까지 구운 그림으로)
      const geo = worldBox(b.sx, h, b.sz, 2, b.x, b.y0 + h / 2, b.z), idx = Array.from(geo.index.array); idx.splice(12, 6); geo.setIndex(idx); geo.clearGroups();
      TINT = true; const under = texMat('conc', concTex); TINT = false;
      return mesh(geo, under);
    }
    case 'col': case 'stub': { // 기둥: 콘크리트 + 층 표시. 그루터기 위에는 철근
      const g = grp(mesh(worldBox(b.sx, h, b.sz, 2, b.x, b.y0, b.z), texMat('conc', concTex)));
      const fl = b.y0 < 1 ? 'f1' : b.y0 < 5 ? 'f2' : 'f3', e = b.sx / 2 + 0.006;
      const sy = b.kind === 'stub' ? 0 : B0 + 1.75, sw = b.kind === 'stub' ? 0.5 : b.sx;
      for (const [x, z, a] of [[e, 0, Math.PI / 2], [-e, 0, -Math.PI / 2], [0, e, 0], [0, -e, Math.PI]]) g.add(sign(fl, sw, sw, x, sy, z, a));
      if (b.kind === 'stub' && !LITE) for (const [x, z] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2], [0, 0.2], [0, -0.2]]) g.add(tube([x, h / 2, z], [x + (r() - 0.5) * 0.14, h / 2 + 0.55 + r() * 0.35, z + (r() - 0.5) * 0.14], 0.016, lam('#8a4a2c'), 4));
      return g;
    }
    case 'step': { // 계단 한 칸: 철판 + 노란 앞코
      const g = grp(boxM(b.sx, h, b.sz, lam('#7f8790')), boxM(b.sx - 0.02, 0.012, b.sz - 0.02, lam('#a3abb3'), 0, h / 2 + 0.002, 0)), x = b.d < 2;
      const s = b.d === 0 || b.d === 2 ? -1 : 1;
      g.add(boxM(x ? 0.07 : b.sx, 0.05, x ? b.sz : 0.07, lam(YEL), x ? s * (b.sx / 2 - 0.03) : 0, h / 2 - 0.014, x ? 0 : s * (b.sz / 2 - 0.03)));
      return g;
    }
    case 'srail': return new THREE.Group(); // 계단 난간은 build에서 비스듬히 한 줄로
    case 'rail': { // 파이프 난간: 세로 기둥 + 가로 파이프 둘 + 발끝막이판
      const [g, in_, L] = longZ(b), m = lam(YEL), n = Math.max(1, Math.round(L / 1.6));
      in_.add(tube([0, h / 2 - 0.03, -L / 2], [0, h / 2 - 0.03, L / 2], 0.03, m), tube([0, B0 + 0.55, -L / 2], [0, B0 + 0.55, L / 2], 0.024, m));
      for (let i = 0; i <= n; i++) in_.add(tube([0, B0, -L / 2 + 0.03 + i * (L - 0.06) / n], [0, h / 2, -L / 2 + 0.03 + i * (L - 0.06) / n], 0.028, m));
      in_.add(boxM(0.03, 0.12, L, lam('#c98f4e'), 0, B0 + 0.06, 0));
      return g;
    }
    case 'ply': { // 합판 가림벽: 합판 + 각목 테두리
      const [g, in_, L, Wd] = longZ(b), m = lam('#9a6b38');
      in_.add(mesh(worldBox(Wd - 0.06, h - 0.02, L, 1.2, 0, 0, b.x + b.z), texMat('ply', plyTex)));
      in_.add(boxM(Wd, 0.07, L, m, 0, h / 2 - 0.035, 0), boxM(Wd, 0.07, L, m, 0, B0 + 0.035, 0));
      const n = Math.max(1, Math.round(L / 1.3)); for (let i = 0; i <= n; i++) in_.add(boxM(Wd, h, 0.07, m, 0, 0, -L / 2 + 0.035 + i * (L - 0.07) / n));
      if (L > 1.9 && r() < 0.6) for (const s of [-1, 1]) in_.add(sign(r() < 0.5 ? 'fall' : 'helmet', 0.84, 0.42, s * (Wd / 2 + 0.012), 0.05, (r() - 0.5) * (L - 1.4), s * Math.PI / 2));
      return g;
    }
    case 'plank': { // 비계 발판: 널 + 옆 철테
      const [g, in_, L, Wd] = longZ(b), m = lam(TEAM(b.x));
      in_.add(mesh(worldBox(Wd, h, L, 1.2), texMat('deck', deckTex)));
      for (const s of [-1, 1]) { in_.add(boxM(0.05, h + 0.03, L, m, s * (Wd / 2 - 0.02), -0.012, 0)); in_.add(boxM(Wd, h + 0.02, 0.05, m, 0, -0.012, s * (L / 2 - 0.02))); }
      return g;
    }
    case 'pole': return grp(tube([0, B0, 0], [0, h / 2, 0], 0.055, lam(TEAM(b.x)), 8), boxM(0.3, 0.03, 0.3, lam('#4a4f57'), 0, B0 + 0.015, 0)); // 비계 기둥 (팀 색)
    case 'office': { // 현장사무실 컨테이너
      const g = grp(boxM(b.sx, h, b.sz, lam('#eef1f3')), boxM(b.sx + 0.04, 0.16, b.sz + 0.04, lam('#1f4f8f'), 0, h / 2 - 0.08, 0), boxM(b.sx + 0.04, 0.14, b.sz + 0.04, lam('#5a6068'), 0, B0 + 0.07, 0));
      const gl = lam('#5d7f96'), fr = lam('#c9d0d5');
      for (const s of [-1, 1]) {
        for (const x of [-1.9, 1.7]) g.add(boxM(1.3, 0.9, 0.04, fr, x * s, 0.25, s * (b.sz / 2 + 0.005)), boxM(1.16, 0.76, 0.05, gl, x * s, 0.25, s * (b.sz / 2 + 0.01)), boxM(0.05, 0.76, 0.06, fr, x * s, 0.25, s * (b.sz / 2 + 0.012)));
        g.add(boxM(0.9, 2, 0.05, lam('#2f6fae'), -0.1 * s, B0 + 1.12, s * (b.sz / 2 + 0.005)), boxM(0.05, 0.16, 0.05, lam('#e9edf0'), 0.24 * s, B0 + 1.1, s * (b.sz / 2 + 0.03)));
        g.add(sign('office', 1.5, 0.375, 2.0 * s * -1 + 0.1 * s, h / 2 - 0.42, s * (b.sz / 2 + 0.035), s > 0 ? 0 : Math.PI));
      }
      g.add(boxM(0.5, 0.6, 0.8, lam('#d5dade'), b.sx / 2 - 0.23, 0.55, 0));
      return g;
    }
    case 'brick': { // 벽돌 더미: 받침 + 벽돌 + 끈
      const ph = 0.14, g = grp(mesh(worldBox(b.sx, h - ph, b.sz, 0.6, 0, 0, 0), texMat('brick', brickTex), 0, ph / 2, 0));
      for (const s of [-1, 0, 1]) g.add(boxM(b.sx, ph, 0.16, lam('#a57a47'), 0, B0 + ph / 2, s * (b.sz / 2 - 0.1)));
      for (const s of [-1, 1]) g.add(boxM(0.06, h - ph + 0.012, b.sz + 0.012, lam('#22242a'), s * b.sx * 0.27, ph / 2, 0));
      return g;
    }
    case 'pipes': { // 콘크리트 관 두 층
      const [g, in_, L, Wd] = longZ(b), rows = 2, D = h / rows, n = Math.max(2, Math.round(Wd / D)), dw = Wd / n, m = lam('#a4a9ad'), dk = lam('#2f3338');
      for (let k = 0; k < rows; k++) for (let i = 0; i < n; i++) {
        const x = -Wd / 2 + dw * (i + 0.5), y = B0 + D * (k + 0.5), c = mesh(new THREE.CylinderGeometry(D / 2, D / 2, L, 12, 1, true), m, x, y, 0); c.rotation.x = Math.PI / 2; c.scale.x = dw / D; in_.add(c);
        for (const s of [-1, 1]) { const ring = mesh(new THREE.RingGeometry(D * 0.34, D * 0.5, 12), lam('#bfc4c7'), x, y, s * (L / 2)); ring.rotation.y = s > 0 ? 0 : Math.PI; ring.scale.x = dw / D; const hole = mesh(new THREE.CircleGeometry(D * 0.35, 12), dk, x, y, s * (L / 2 - 0.01)); hole.rotation.y = ring.rotation.y; hole.scale.x = dw / D; in_.add(ring, hole); }
      }
      in_.add(boxM(Wd * 0.86, h * 0.86, L - 0.3, dk)); // 관 사이 틈으로 뒤가 안 보이게 (탄환도 막히니까)
      return g;
    }
    case 'cmu': { // 쌓다 만 블록 벽: 줄눈
      const [g, in_, L, Wd] = longZ(b), rows = Math.round(h / 0.21), rh = h / rows, n = Math.max(1, Math.round(L / 0.42)), bw = L / n;
      in_.add(boxM(Wd - 0.03, h - 0.01, L - 0.01, lam('#6f7477')));
      for (let k = 0; k < rows; k++) { const off = k % 2 ? bw / 2 : 0, cols = ['#a3a8aa', '#989da0', '#abb0b2']; for (let i = 0; i < n + (off ? 1 : 0); i++) { const z0 = Math.max(-L / 2, -L / 2 + i * bw - off), z1 = Math.min(L / 2, -L / 2 + (i + 1) * bw - off); if (z1 - z0 > 0.05) in_.add(boxM(Wd, rh - 0.018, z1 - z0 - 0.018, lam(cols[Math.floor(r() * 3)]), 0, B0 + rh * (k + 0.5), (z0 + z1) / 2)); } }
      return g;
    }
    case 'bags': { // 시멘트 포대: 층마다 엇갈려 쌓음
      const g = new THREE.Group(), n = Math.max(3, Math.round(h / 0.2)), bh = h / n;
      for (let k = 0; k < n; k++) { const turn = k % 2, A = turn ? b.sz : b.sx, m = Math.max(2, Math.round(A / 0.55)); for (let i = 0; i < m; i++) { const w = A / m, c = lam(['#d9cdb2', '#cfc2a4', '#e0d6bf'][Math.floor(r() * 3)]); g.add(turn ? boxM(b.sx - r() * 0.05, bh - 0.02, w - 0.03, c, 0, B0 + bh * (k + 0.5), -A / 2 + w * (i + 0.5)) : boxM(w - 0.03, bh - 0.02, b.sz - r() * 0.05, c, -A / 2 + w * (i + 0.5), B0 + bh * (k + 0.5), 0)); } }
      g.add(boxM(b.sx - 0.1, h - 0.04, b.sz - 0.1, lam('#8f866f')));
      return g;
    }
    case 'rebar': { // 철근 다발: 받침 각목 + 긴 막대
      const [g, in_, L, Wd] = longZ(b), n = LITE ? 3 : 7;
      in_.add(boxM(Wd - 0.06, h - 0.16, L - 0.16, lam('#5f3a28'), 0, 0.06, 0));
      for (const z of [-L * 0.32, L * 0.32]) in_.add(boxM(Wd, 0.14, 0.14, lam('#a57a47'), 0, B0 + 0.07, z), boxM(Wd + 0.01, h - 0.13, 0.05, lam('#22242a'), 0, 0.07, z * 0.8));
      for (let i = 0; i < n; i++) in_.add(boxM(Wd / n * 0.6, 0.05, L - r() * 0.12, lam(i % 2 ? '#9a5a36' : '#87492c'), -Wd / 2 + Wd / n * (i + 0.5), h / 2 - 0.02, 0));
      return g;
    }
    case 'spool': { // 전선 드럼
      const R = Math.min(b.sx, b.sz) / 2, m = lam('#b98a4e');
      return grp(mesh(new THREE.CylinderGeometry(R, R, 0.1, 16), m, 0, h / 2 - 0.05, 0), mesh(new THREE.CylinderGeometry(R, R, 0.1, 16), m, 0, B0 + 0.05, 0), mesh(new THREE.CylinderGeometry(R * 0.86, R * 0.86, h - 0.2, 14, 1, true), lam('#4a4f5a')), mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 8), lam('#3a2a18'), 0, h / 2 + 0.005, 0));
    }
    case 'tank': { // 물탱크: 파란 판 + 흰 뼈대
      const g = grp(boxM(b.sx - 0.06, h - 0.2, b.sz - 0.06, lam('#2f86c9'), 0, 0.08, 0), boxM(b.sx, 0.16, b.sz, lam('#4a4f57'), 0, B0 + 0.08, 0)), m = lam('#e6edf1');
      for (const y of [B0 + 0.2, 0.09, h / 2 - 0.04]) g.add(boxM(b.sx, 0.07, b.sz, m, 0, y, 0));
      for (const x of [-1, 0, 1]) for (const z of [-1, 1]) g.add(boxM(0.07, h - 0.2, 0.06, m, x * (b.sx / 2 - 0.035), 0.08, z * (b.sz / 2 - 0.03)));
      for (const x of [-1, 1]) g.add(boxM(0.06, h - 0.2, 0.07, m, x * (b.sx / 2 - 0.03), 0.08, 0));
      g.add(mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.12, 12), lam('#1f5f94'), 0.3, h / 2 + 0.05, 0));
      return g;
    }
    case 'crate': { // 나무 상자
      const g = grp(boxM(b.sx - 0.06, h - 0.04, b.sz - 0.06, lam('#c79a5b'))), m = lam('#9a6b38');
      for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(boxM(0.1, h, 0.1, m, x * (b.sx / 2 - 0.05), 0, z * (b.sz / 2 - 0.05)));
      for (const y of [B0 + 0.05, h / 2 - 0.05]) g.add(boxM(b.sx, 0.1, b.sz, m, 0, y, 0));
      return g;
    }
    case 'hoard': { // 시작 자리 앞 가림막 (팀 색)
      const [g, in_, L, Wd] = longZ(b); in_.add(ribbed(Wd, h, L, '#eef1f2', 0.4), boxM(Wd + 0.04, 0.5, L + 0.02, lam(TEAM(b.x)), 0, h / 2 - 0.25, 0), boxM(Wd + 0.04, 0.12, L + 0.02, lam('#5a6068'), 0, B0 + 0.06, 0));
      for (const s of [-1, 1]) in_.add(sign('safe', 8, 1, s * (Wd / 2 + 0.02), 0.25, 0, s * Math.PI / 2));
      return g;
    }
    case 'container': { // 화물 컨테이너
      const g = ribbed(b.sx, h, b.sz, b.color), m = lam('#' + _c.set(b.color).multiplyScalar(0.6).getHexString());
      for (const y of [h / 2 - 0.1, B0 + 0.08]) g.add(boxM(b.sx + 0.03, 0.12, b.sz + 0.03, m, 0, y, 0));
      for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(boxM(0.12, h - 0.03, 0.12, m, x * (b.sx / 2 - 0.04), 0, z * (b.sz / 2 - 0.04)));
      return g;
    }
    case 'dirt': { // 흙 경사로 한 단: 흙 + 앞쪽 턱에 자갈
      const g = grp(boxM(b.sx, h, b.sz, lam('#95704c')), boxM(b.sx - 0.03, 0.02, b.sz - 0.06, lam('#a8825a'), 0, h / 2, 0)), s = b.d === 1 ? 1 : -1;
      if (!LITE) for (let i = 0; i < 6; i++) { const k = mesh(new THREE.DodecahedronGeometry(0.07 + r() * 0.07, 0), lam(i % 2 ? '#7d5c3c' : '#8d8478'), s * (b.sx / 2 - 0.02), h / 2 - 0.05 - r() * 0.3, (r() - 0.5) * (b.sz - 0.3)); g.add(k); }
      return g;
    }
    case 'digger': { // 굴착기
      const [g, in_, L, Wd] = longZ(b), y = lam('#eab020'), dk = lam('#2c2f34'), s = b.x < 0 ? 1 : -1;
      for (const x of [-1, 1]) { in_.add(boxM(0.55, 0.72, L, dk, x * (Wd / 2 - 0.28), B0 + 0.36, 0)); for (const z of [-1.2, -0.4, 0.4, 1.2]) { const w = mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.58, 10), lam('#6b7078'), x * (Wd / 2 - 0.28), B0 + 0.34, z); w.rotation.z = Math.PI / 2; in_.add(w); } }
      in_.add(boxM(Wd - 0.9, 0.5, L - 0.5, lam('#4a4f57'), 0, B0 + 0.5, 0), boxM(Wd - 0.06, 0.95, L * 0.62, y, 0, B0 + 1.2, -s * L * 0.17), boxM(Wd - 0.1, 0.5, 0.5, dk, 0, B0 + 1.1, -s * (L / 2 - 0.27)));
      in_.add(boxM(1.0, 1.25, 1.3, lam('#3f5563'), -0.68, h / 2 - 0.64, s * 0.55), boxM(1.06, 0.08, 1.36, y, -0.68, h / 2 - 0.04, s * 0.55), boxM(0.08, 1.2, 0.08, y, -0.2, h / 2 - 0.62, s * 1.18), boxM(0.08, 1.2, 0.08, y, -1.16, h / 2 - 0.62, s * 1.18));
      const arm = (a, c, w) => { const o = tube(a, c, w, y, 4); return o; };
      in_.add(arm([0.35, 0.1, s * 0.7], [0.35, h / 2 + 1.0, s * 1.6], 0.2), arm([0.35, h / 2 + 1.0, s * 1.6], [0.35, 0.2, s * 1.72], 0.15), boxM(0.7, 0.55, 0.42, dk, 0.35, B0 + 0.95, s * 1.56));
      return g;
    }
    case 'jersey': { // 플라스틱 방호벽: 주황 · 흰색 번갈아
      const [g, in_, L, Wd] = longZ(b), n = Math.max(2, Math.round(L / 1.0)), w = L / n;
      for (let i = 0; i < n; i++) { const c = lam(i % 2 ? '#f3f4f2' : '#ef6a2a'), z = -L / 2 + w * (i + 0.5); in_.add(boxM(Wd, h * 0.42, w - 0.03, c, 0, B0 + h * 0.21, z), boxM(Wd * 0.72, h * 0.58, w - 0.03, c, 0, h * 0.21, z)); }
      in_.add(boxM(Wd * 0.62, h - 0.04, L - 0.04, lam('#b8501f')));
      return g;
    }
    case 'truck': { // 덤프트럭
      const [g, in_, L, Wd] = longZ(b), dk = lam('#2c2f34'), bed = lam('#d99a1c'), bd = lam('#b57c10'), s = b.x < 0 ? 1 : -1, cz = s * (L / 2 - 0.75);
      in_.add(boxM(Wd - 0.5, 0.95, L - 0.1, dk, 0, B0 + 0.5, 0));
      for (const z of [s * (L / 2 - 1.0), -s * 0.9, -s * 2.2]) for (const x of [-1, 1]) { const w = mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.42, 14), lam('#1d1f23'), x * (Wd / 2 - 0.21), B0 + 0.5, z), hub = mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.44, 8), lam('#c9ced2'), x * (Wd / 2 - 0.21), B0 + 0.5, z); w.rotation.z = hub.rotation.z = Math.PI / 2; in_.add(w, hub); }
      in_.add(boxM(Wd - 0.04, h - 1.0, 1.42, lam('#eef0f0'), 0, B0 + 1.0 + (h - 1.0) / 2, cz), boxM(Wd - 0.3, 0.75, 0.05, lam('#3b4c5a'), 0, h / 2 - 0.62, cz + s * 0.71), boxM(Wd, 0.6, 0.7, lam('#3b4c5a'), 0, h / 2 - 0.62, cz + s * 0.12), boxM(Wd - 0.1, 0.28, 0.12, dk, 0, B0 + 0.62, s * (L / 2 - 0.06)));
      const bl = L - 1.6, bz = -s * (L / 2 - bl / 2);
      in_.add(boxM(Wd, h - 1.0, bl, bed, 0, B0 + 1.0 + (h - 1.0) / 2, bz)); for (let k = 0; k < 6; k++) in_.add(boxM(Wd + 0.03, h - 1.0, 0.1, bd, 0, B0 + 1.0 + (h - 1.0) / 2, bz - bl / 2 + 0.05 + k * (bl - 0.1) / 5));
      in_.add(boxM(Wd + 0.03, 0.1, bl, bd, 0, h / 2 - 0.05, bz), boxM(Wd - 0.24, 0.04, bl - 0.24, lam('#8a6542'), 0, h / 2 + 0.01, bz));
      return g;
    }
    case 'toilet': { // 간이 화장실
      const s = b.z < 0 ? 1 : -1;
      return grp(boxM(b.sx, h - 0.14, b.sz, lam('#2f9c95'), 0, -0.07, 0), boxM(b.sx + 0.06, 0.16, b.sz + 0.06, lam('#eef3f2'), 0, h / 2 - 0.08, 0), boxM(b.sx - 0.3, h - 0.5, 0.03, lam('#46b5ad'), 0, -0.1, s * (b.sz / 2 + 0.005)), boxM(0.08, 0.14, 0.05, lam('#eef3f2'), 0.32, 0, s * (b.sz / 2 + 0.02)), boxM(0.5, 0.12, 0.04, lam('#1d5f5a'), 0, h / 2 - 0.42, s * (b.sz / 2 + 0.01)));
    }
  }
  return null;
}

// ---------- 바닥 그림 (1층 땅, 2 · 3층 바닥판 윗면) ----------
// 상자들이 높이 y의 바닥에 드리우는 그림자를 한 장에 겹침 없이 모아서, 흐리게 한 번만 얹음
function shade(g, y, X, Z, S, alpha, blur) {
  const m = document.createElement('canvas'); m.width = g.canvas.width; m.height = g.canvas.height;
  const k = m.getContext('2d'); k.fillStyle = '#000';
  const hull = (pts) => { // 볼록 껍질
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
    for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  };
  const cast = (x0, x1, z0, z1, a, b) => {
    const pts = []; for (const q of [a, b]) for (const x of [x0, x1]) for (const z of [z0, z1]) pts.push([X(x + SHX * q), Z(z + SHZ * q)]);
    const h = hull(pts); k.beginPath(); k.moveTo(h[0][0], h[0][1]); for (const p of h.slice(1)) k.lineTo(p[0], p[1]); k.closePath(); k.fill();
  };
  for (const b of MAP.boxes) {
    const top = b.y0 + b.h - y; if (top < 0.08) continue;
    const lo = Math.max(0, b.y0 - y), x0 = b.x - b.sx / 2, x1 = b.x + b.sx / 2, z0 = b.z - b.sz / 2, z1 = b.z + b.sz / 2;
    if (b.kind === 'rail') { cast(x0, x1, z0, z1, top - 0.06, top); cast(x0, x1, z0, z1, lo + 0.5, lo + 0.56); cast(x0, x1, z0, z1, lo, lo + 0.12); } else if (b.kind !== 'srail') cast(x0 - 0.02, x1 + 0.02, z0 - 0.02, z1 + 0.02, lo, top);
  }
  if (y < 1) for (const b of MAP.bushes) { k.beginPath(); k.ellipse(X(b.x + SHX * 0.9), Z(b.z + SHZ * 0.9), b.r * S, b.r * S, 0, 0, Math.PI * 2); k.fill(); }
  const OFF = 20000;
  g.save(); g.shadowColor = `rgba(28,32,58,${alpha})`; g.shadowBlur = blur * S; g.shadowOffsetX = OFF; g.drawImage(m, -OFF, 0); g.restore();
}
export function paintGround(g, map, x0, x1, S) {
  const W = g.canvas.width, H = g.canvas.height, hd = map.d / 2, r = rnd(2024), X = (x) => (x - x0) * S, Z = (z) => (z + hd) * S;
  g.fillStyle = '#c0a57e'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 420; i++) { g.fillStyle = ['rgba(150,118,80,.20)', 'rgba(214,190,150,.22)', 'rgba(128,100,70,.14)'][i % 3]; g.beginPath(); g.ellipse(r() * W, r() * H, (0.4 + r() * 2.4) * S, (0.3 + r() * 1.3) * S, r() * 3, 0, Math.PI * 2); g.fill(); }
  // 트럭이 다니는 길: 바퀴 자국
  const track = (pts, w) => { for (const o of [-1, 1]) { g.strokeStyle = 'rgba(110,84,56,.38)'; g.lineWidth = 0.5 * S; g.beginPath(); pts.forEach(([x, z], i) => (i ? g.quadraticCurveTo(X(pts[i][2] ?? x) + o * w, Z(pts[i][3] ?? z) + o * w, X(x) + o * w, Z(z) + o * w) : g.moveTo(X(x) + o * w, Z(z) + o * w))); g.stroke(); g.setLineDash([0.16 * S, 0.16 * S]); g.strokeStyle = 'rgba(90,68,44,.4)'; g.lineWidth = 0.42 * S; g.stroke(); g.setLineDash([]); } };
  for (const s of [1, -1]) { track([[-36 * s, 12 * s], [-17 * s, 11.6 * s, -26 * s, 12.6 * s], [6 * s, 15 * s, -8 * s, 11 * s], [36 * s, 13.4 * s, 22 * s, 18 * s]], 0.85 * S); track([[-17.4 * s, -21 * s], [-17 * s, 0, -18.6 * s, -10 * s], [-17.4 * s, 21 * s, -16 * s, 10 * s]], 0.8 * S); }
  for (let i = 0; i < 3200; i++) { g.fillStyle = i % 3 ? 'rgba(120,100,76,.35)' : 'rgba(235,222,196,.4)'; const q = r() * 1.8 + 0.6; g.fillRect(r() * W, r() * H, q, q); }
  // 건물 1층 콘크리트 바닥 + 줄눈
  const bx = 15.3, bz = 10.3; g.fillStyle = '#a9a69e'; g.fillRect(X(-bx), Z(-bz), bx * 2 * S, bz * 2 * S);
  for (let i = 0; i < 260; i++) { g.fillStyle = r() > 0.5 ? 'rgba(80,76,70,.07)' : 'rgba(255,255,255,.07)'; g.beginPath(); g.ellipse(X((r() * 2 - 1) * 14), Z((r() * 2 - 1) * 9.4), (0.3 + r() * 1.4) * S, (0.2 + r() * 0.8) * S, r() * 3, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = 'rgba(60,57,52,.4)'; for (let x = -15; x <= 15; x += 5) g.fillRect(X(x), Z(-bz), 1, bz * 2 * S); for (let z = -10; z <= 10; z += 5) g.fillRect(X(-bx), Z(z), bx * 2 * S, 1);
  g.strokeStyle = 'rgba(90,78,62,.7)'; g.lineWidth = 3; g.strokeRect(X(-bx), Z(-bz), bx * 2 * S, bz * 2 * S);
  // 물웅덩이
  for (const [x, z, a, b] of [[-18.2, 13, 1.5, 0.8], [-28.6, -17.8, 1.7, 0.7], [-8.4, -16.6, 1.3, 0.7]]) for (const s of [1, -1]) { const gr = g.createRadialGradient(X(x * s), Z(z * s), 0, X(x * s), Z(z * s), a * S); gr.addColorStop(0, 'rgba(110,140,165,.85)'); gr.addColorStop(0.8, 'rgba(125,140,150,.7)'); gr.addColorStop(1, 'rgba(110,86,60,.55)'); g.fillStyle = gr; g.beginPath(); g.ellipse(X(x * s), Z(z * s), a * S, b * S, 0.2, 0, Math.PI * 2); g.fill(); }
  for (const b of map.bushes) { g.fillStyle = '#8a9a58'; g.beginPath(); g.ellipse(X(b.x), Z(b.z), (b.r + 0.5) * S, (b.r + 0.4) * S, 0, 0, Math.PI * 2); g.fill(); for (let i = 0; i < 60; i++) { const a = r() * 6.283, d = b.r + r() * 0.9; g.fillStyle = 'rgba(110,132,66,.8)'; g.fillRect(X(b.x + Math.cos(a) * d), Z(b.z + Math.sin(a) * d), 2, 3); } }
  // 시작 자리: 팀 색 바닥 표시
  for (const [t, c] of [['blue', '47,111,208'], ['red', '216,67,59']]) { const l = map.spawns[t], cx = l.reduce((a, q) => a + q.x, 0) / l.length; g.fillStyle = `rgba(${c},.22)`; g.fillRect(X(cx - 1.4), Z(-5.6), 2.8 * S, 11.2 * S); g.strokeStyle = `rgba(${c},.75)`; g.lineWidth = 3; g.strokeRect(X(cx - 1.4), Z(-5.6), 2.8 * S, 11.2 * S); }
  shade(g, 0, X, Z, S, 0.5, 0.28);
}
// 바닥판 윗면 (k = 1: 2층, 2: 3층)
function floorTex(k) {
  const S = 32, bx = 15, bz = 10;
  return canvasTex(bx * 2 * S, bz * 2 * S, (g, W, H) => {
    const r = rnd(70 + k * 9), X = (x) => (x + bx) * S, Z = (z) => (z + bz) * S;
    g.fillStyle = k === 1 ? '#bcb8b0' : '#c6c2ba'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 520; i++) { g.fillStyle = r() > 0.5 ? 'rgba(84,80,74,.05)' : 'rgba(255,255,255,.07)'; g.beginPath(); g.ellipse(r() * W, r() * H, 10 + r() * 60, 6 + r() * 30, r() * 3, 0, Math.PI * 2); g.fill(); }
    for (let i = 0; i < 2600; i++) { g.fillStyle = r() > 0.5 ? 'rgba(70,66,60,.16)' : 'rgba(255,255,255,.2)'; g.fillRect(r() * W, r() * H, 1.4, 1.4); }
    g.fillStyle = 'rgba(66,62,56,.4)'; for (let x = -10; x <= 10; x += 5) g.fillRect(X(x), 0, 1.5, H); for (let z = -5; z <= 5; z += 5) g.fillRect(0, Z(z), W, 1.5);
    g.strokeStyle = 'rgba(40,90,170,.5)'; g.lineWidth = 1.5; for (const x of [-14.5, -6.2, 6.2, 14.5]) { g.beginPath(); g.moveTo(X(x), 0); g.lineTo(X(x), H); g.stroke(); } for (const z of [-9.5, -4.7, 4.7, 9.5]) { g.beginPath(); g.moveTo(0, Z(z)); g.lineTo(W, Z(z)); g.stroke(); } // 먹줄
    const spray = (s, x, z, c, a, px) => { g.save(); g.translate(X(x), Z(z)); g.rotate(a); g.font = `900 ${px}px Helvetica,Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = c; g.fillText(s, 0, 0); g.restore(); };
    for (const s of [1, -1]) spray((k + 1) + 'F', -12 * s, (k === 1 ? -5.6 : 0.6) * s, 'rgba(226,92,30,.62)', s > 0 ? 0 : Math.PI, 62);
    for (let i = 0; i < 7; i++) { g.strokeStyle = 'rgba(60,54,48,.28)'; g.lineWidth = 1; let x = r() * W, z = r() * H; g.beginPath(); g.moveTo(x, z); for (let q = 0; q < 6; q++) { x += (r() - 0.5) * 60; z += (r() - 0.5) * 40; g.lineTo(x, z); } g.stroke(); } // 금
    shade(g, k * F, X, Z, S, 0.46, 0.22);
  }, true);
}

// ---------- 큰 장식 ----------
export function* build(world, map) {
  const dyn = anim || begin({ map }), hw = map.w / 2, hd = map.d / 2, H = map.wallH, deco = map.deco || [];

  // 2 · 3층 바닥판 윗면
  yield; for (const k of [1, 2]) {
    const pos = [], uv = [], nor = [], y = k * F;
    for (const b of map.boxes) {
      if (b.kind !== 'slab' || Math.abs(b.y0 + b.h - y) > 0.01) continue;
      const x0 = b.x - b.sx / 2, x1 = b.x + b.sx / 2, z0 = b.z - b.sz / 2, z1 = b.z + b.sz / 2;
      for (const [x, z] of [[x0, z0], [x0, z1], [x1, z1], [x0, z0], [x1, z1], [x1, z0]]) { pos.push(x, y, z); nor.push(0, 1, 0); uv.push((x + 15) / 30, 1 - (z + 10) / 20); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    world.add(new THREE.Mesh(geo, mat('floor' + k, () => new THREE.MeshLambertMaterial({ map: floorTex(k) }))));
  }

  yield; for (const d of deco) {
    if (d.t === 'haz') { // 뛰어내리는 곳: 노란 빗금 (2m 토막마다)
      const lx = d.x1 - d.x0 > d.z1 - d.z0, L = lx ? d.x1 - d.x0 : d.z1 - d.z0, W = lx ? d.z1 - d.z0 : d.x1 - d.x0, n = Math.max(1, Math.round(L / 2.2));
      TINT = covered((d.x0 + d.x1) / 2, d.y + 0.1, (d.z0 + d.z1) / 2);
      for (let i = 0; i < n; i++) { const c = (lx ? d.x0 : d.z0) + (i + 0.5) * L / n; world.add(sign('haz', L / n, W, lx ? c : (d.x0 + d.x1) / 2, d.y + 0.012, lx ? (d.z0 + d.z1) / 2 : c, lx ? 0 : Math.PI / 2, true)); }
      TINT = false;
    } else if (d.t === 'stair') { // 계단: 옆판(주황) · 비스듬한 난간 · 안내판
      const N = 12, RISE = 0.3, RUN = 0.45, len = (N - 1) * RUN, P = (u, w, y) => (d.ax === 'x' ? [d.at + d.dir * u, y, w] : [w, y, d.at + d.dir * u]);
      TINT = covered(...P(len / 2, (d.w0 + d.w1) / 2, d.y + 1.5));
      const or = lam('#e8731c'), yl = lam(YEL), ang = Math.atan2(RISE, RUN), hyp = Math.hypot(len, (N - 1) * RISE);
      for (const w of [d.w0, d.w1]) {
        const s = w === d.w0 ? -1 : 1, geo = new THREE.BoxGeometry(hyp + 0.2, 0.34, 0.07); geo.rotateZ(ang); if (d.dir < 0) geo.rotateY(Math.PI); if (d.ax === 'z') geo.rotateY(-Math.PI / 2);
        const c = P(len / 2, w + s * 0.03, d.y + (N - 1) * RISE / 2 - 0.02); world.add(mesh(geo, or, c[0], c[1], c[2]));
        if (!d.rails.includes(s < 0 ? 'a' : 'b')) continue;
        const wi = w - s * 0.04, top = (u, h) => P(u, wi, d.y + RISE + u / RUN * RISE * (N - 2) / (N - 1) + h);
        world.add(tube(top(0, 1.05), top(len, 1.05), 0.032, yl), tube(top(0, 0.55), top(len, 0.55), 0.024, yl));
        for (const u of [0.03, len / 3, len * 2 / 3, len - 0.03]) world.add(tube(top(u, -0.05), top(u, 1.05), 0.028, yl));
      }
      const up = d.y < 1 ? 'up2' : 'up3', q = P(-0.02, d.w0 - 0.02, d.y + 1.55), ry = d.ax === 'x' ? (d.dir > 0 ? -Math.PI / 2 : Math.PI / 2) : (d.dir > 0 ? Math.PI : 0); // 계단 앞에서 보이게
      const e = P(-0.02, d.w0 - 0.42, d.y); world.add(sign(up, 1.2, 0.3, q[0] + (d.ax === 'x' ? 0 : -0.44), q[1], q[2] + (d.ax === 'x' ? -0.44 : 0), ry), tube([e[0], d.y, e[2]], [e[0] + (d.ax === 'x' ? d.dir * 0.03 : 0), d.y + 1.7, e[2] + (d.ax === 'z' ? d.dir * 0.03 : 0)], 0.025, lam(STEEL)));
      TINT = false;
    }
  }

  // 비계 타워: 가로대 · 가새 (팀 색). 밑면이 뜨는 다리에는 받침 틀
  const poles = map.boxes.filter((b) => b.kind === 'pole');
  yield; for (const s of [-1, 1]) {
    const ps = poles.filter((b) => Math.sign(b.x) === s), xs = [...new Set(ps.map((b) => b.x))].sort((a, b) => a - b), zs = [...new Set(ps.map((b) => b.z))].sort((a, b) => a - b), m = lam(TEAM(s)), hi = (x) => Math.max(...ps.filter((b) => b.x === x).map((b) => b.h));
    for (const y of [2.05, F - 0.3, F * 2 - 0.3]) {
      for (const z of zs) for (let i = 0; i + 1 < xs.length; i++) if (Math.min(hi(xs[i]), hi(xs[i + 1])) > y - 0.2) world.add(tube([xs[i], y, z], [xs[i + 1], y, z], 0.03, m));
      for (const x of xs) if (hi(x) > y - 0.2) world.add(tube([x, y, zs[0]], [x, y, zs[1]], 0.03, m));
    }
    const zb = s < 0 ? zs[0] : zs[1], ox = s < 0 ? xs[0] : xs[xs.length - 1], oi = s < 0 ? xs[1] : xs[xs.length - 2]; // 바깥 두 면에 X자 가새 (마당을 내다보는 쪽은 비워 둠)
    for (const y of [0.2, F]) { world.add(tube([ox, y, zs[0]], [ox, y + F - 0.4, zs[1]], 0.026, m), tube([ox, y, zs[1]], [ox, y + F - 0.4, zs[0]], 0.026, m), tube([ox, y, zb], [oi, y + F - 0.4, zb], 0.026, m), tube([oi, y, zb], [ox, y + F - 0.4, zb], 0.026, m)); }
    world.add(sign(s < 0 ? 'flagB' : 'flagR', 3.4, 0.85, (ox + oi) / 2, F * 2 + 1.55, zb + s * -0.02 + (s < 0 ? 0.04 : -0.04), s < 0 ? 0 : Math.PI), sign(s < 0 ? 'flagB' : 'flagR', 3.4, 0.85, (ox + oi) / 2, F * 2 + 1.55, zb, s < 0 ? Math.PI : 0)); // 타워 꼭대기 팀 이름 (멀리서 어느 쪽 타워인지)
    for (const x of [ox, oi]) world.add(tube([x, F * 2, zb], [x, F * 2 + 2, zb], 0.035, m));
  }

  // 바깥 가림막 (ownWalls): 흰 골판 + 위쪽 띠 (서쪽 파랑, 동쪽 빨강)
  const wall = (x, z, L, ry) => {
    const g = ribbed(L, H, 0.14, '#e9edee', 0.55); g.position.set(x, H / 2, z); g.rotation.y = ry; world.add(g);
    const n = Math.round(L / 6); for (let i = 0; i <= n; i++) { const u = -L / 2 + i * L / n; world.add(boxM(0.1, H + 0.12, 0.1, lam('#7c848c'), x + Math.cos(ry) * u, H / 2, z - Math.sin(ry) * u + (ry ? 0 : Math.sign(z) * 0.1))); }
  };
  yield; wall(0, -hd - 0.07, map.w + 0.28, 0); wall(0, hd + 0.07, map.w + 0.28, 0); wall(-hw - 0.07, 0, map.d, Math.PI / 2); wall(hw + 0.07, 0, map.d, Math.PI / 2);
  yield; for (const s of [-1, 1]) {
    for (const z of [-hd, hd]) world.add(boxM(hw, 0.55, 0.05, lam(TEAM(s)), s * hw / 2, H - 0.36, z - Math.sign(z) * 0.02));
    world.add(boxM(0.05, 0.55, map.d, lam(TEAM(s)), s * (hw - 0.02), H - 0.36, 0));
    world.add(sign('safe', 9.6, 1.2, s * 9, 1.55, -hd + 0.02), sign('safe', 9.6, 1.2, s * 9, 1.55, hd - 0.02, Math.PI), sign('safe', 9.6, 1.2, s * (hw - 0.02), 1.55, 0, -s * Math.PI / 2));
  }

  yield* outside(world, map, dyn);
}

// 여러 색 조각을 한 덩어리로 (움직이는 크레인 팔처럼 mergeStatic이 안 합치는 것)
function oneMesh(group) {
  group.updateMatrixWorld(true);
  const pos = [], nor = [], col = [];
  group.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
    const p = g.attributes.position, n = g.attributes.normal, c = o.material.color;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); col.push(c.r, c.g, c.b); }
    g.dispose(); o.geometry.dispose();
  });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return new THREE.Mesh(geo, mat('vcOne', () => new THREE.MeshLambertMaterial({ vertexColors: true })));
}
// 각목 네 개 + 빗대로 만든 철탑 (길이 L, 폭 w). y축으로 섬
function lattice(L, w, m, step) {
  const g = new THREE.Group(), t = 0.13;
  for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(boxM(t, L, t, m, x * w / 2, L / 2, z * w / 2));
  const n = Math.round(L / step);
  for (let i = 0; i < n; i++) { const a = i * L / n, b = (i + 1) * L / n, f = i % 2 ? 1 : -1; for (const s of [-1, 1]) g.add(tube([-f * w / 2, a, s * w / 2], [f * w / 2, b, s * w / 2], 0.05, m, 3), tube([s * w / 2, a, f * w / 2], [s * w / 2, b, -f * w / 2], 0.05, m, 3)); }
  return g;
}

function* outside(world, map, dyn) {
  const hw = map.w / 2, hd = map.d / 2, r = rnd(77);
  // 담 밖 땅: 흙 마당 → 도로 → 풀밭
  yield; {
    const t = LITE ? null : canvasTex(1024, 1024, (g, W) => {
      const S = W / 420, X = (v) => (v + 210) * S;
      g.fillStyle = '#93a873'; g.fillRect(0, 0, W, W);
      for (let i = 0; i < 700; i++) { g.fillStyle = i % 2 ? 'rgba(120,145,85,.4)' : 'rgba(170,185,130,.35)'; g.beginPath(); g.ellipse(r() * W, r() * W, 4 + r() * 22, 3 + r() * 12, r() * 3, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#b79c77'; g.fillRect(X(-46), X(-34), 92 * S, 68 * S);
      g.fillStyle = '#5f646b'; for (const v of [-52, 52]) { g.fillRect(X(v - 5), 0, 10 * S, W); g.fillRect(0, X((v < 0 ? -40 : 40) - 5), W, 10 * S); }
      g.fillStyle = '#e9e4d2'; for (let q = 0; q < W; q += 14) { for (const v of [-52, 52]) g.fillRect(X(v) - 0.6, q, 1.3, 7); for (const v of [-40, 40]) g.fillRect(q, X(v) - 0.6, 7, 1.3); }
    }, true);
    const p = mesh(new THREE.PlaneGeometry(420, 420), LITE ? mat('outg', () => new THREE.MeshLambertMaterial({ color: '#a59f78' })) : mat('outg', () => new THREE.MeshLambertMaterial({ map: t })), 0, -0.06, 0);
    p.rotation.x = -Math.PI / 2; p.userData.keep = true; p.renderOrder = 3; world.add(p);
  }
  // 아파트 단지 + 짓다 만 건물
  const FW = 24, FH = 48;
  const facade = () => canvasTex(256, 512, (g, W, H) => {
    g.fillStyle = '#efece4'; g.fillRect(0, 0, W, H);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 6; x++) { const X = x * 42.7, Y = y * 32; g.fillStyle = '#d8d3c8'; g.fillRect(X, Y, 42.7, 3); g.fillStyle = ['#6f8ca3', '#7f9bb0', '#5f7d96', '#8ba6b8'][Math.floor(r() * 4)]; g.fillRect(X + 5, Y + 8, 20, 17); g.fillStyle = '#8fa9ba'; g.fillRect(X + 29, Y + 10, 8, 12); g.fillStyle = 'rgba(255,255,255,.75)'; g.fillRect(X + 14, Y + 8, 1.5, 17); }
    g.fillStyle = '#c96f4a'; g.fillRect(0, 0, 9, H); g.fillStyle = '#d9d2c4'; g.fillRect(9, 0, 4, H);
  });
  const pos = [], uv = [], nor = [];
  const tower = (cx, cz, w, d, h) => {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, ring = [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];
    for (let i = 0; i < 4; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % 4], u = Math.hypot(bx - ax, bz - az) / FW, nx = (bz - az), nz = -(bx - ax), l = Math.hypot(nx, nz); for (const [x, z, y, uu] of [[ax, az, 0, 0], [bx, bz, 0, u], [bx, bz, h, u], [ax, az, 0, 0], [bx, bz, h, u], [ax, az, h, 0]]) { pos.push(x, y, z); uv.push(uu, (y - h) / FH); nor.push(-nx / l, 0, -nz / l); } }
    const top = mesh(new THREE.PlaneGeometry(w, d), lam('#b9b4aa'), cx, h, cz); top.rotation.x = -Math.PI / 2; world.add(top, boxM(w * 0.3, 3, d * 0.5, lam('#d9d5cb'), cx, h + 1.5, cz));
  };
  yield; for (const [x, z, w, d, h] of [[-78, -66, 26, 11, 44], [-44, -76, 26, 11, 50], [2, -92, 26, 11, 40], [44, -74, 11, 24, 47], [84, -58, 26, 11, 39], [96, 8, 11, 26, 46], [82, 58, 26, 11, 51], [36, 82, 26, 11, 42], [-12, 90, 26, 11, 48], [-60, 78, 11, 24, 40], [-98, 34, 11, 26, 45], [-104, -18, 11, 26, 50]].filter((_, i) => !LITE || i % 2 === 0)) tower(x, z, w, d, h);
  const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); fg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); fg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const fm = new THREE.Mesh(fg, mat('fac', () => new THREE.MeshLambertMaterial(LITE ? { color: '#d9d8d2' } : { map: facade() }))); fm.userData.keep = true; fm.renderOrder = 2; world.add(fm);
  yield; for (const [cx, cz, n] of [[-72, 6, 6], [70, -26, 9]]) { for (let k = 0; k < n; k++) { world.add(boxM(16, 0.4, 14, lam('#b5b1a8'), cx, (k + 1) * 3.4, cz)); for (const x of [-7, 0, 7]) for (const z of [-6, 6]) world.add(boxM(0.7, 3, 0.7, lam('#a29e95'), cx + x, k * 3.4 + 1.7, cz + z)); } } // 짓는 중인 옆 건물 둘
  // 산 능선
  yield; {
    const N = 90, p = [], R = 200, y = (a) => 10 + 13 * (0.5 + 0.5 * Math.sin(a * 3 + 1.1)) + 6 * Math.sin(a * 7 + 0.6) + 2.5 * Math.sin(a * 17);
    for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2, b = (i + 1) / N * Math.PI * 2, A = [Math.cos(a) * R, Math.sin(a) * R], B = [Math.cos(b) * R, Math.sin(b) * R]; p.push(A[0], -1, A[1], A[0], y(a), A[1], B[0], -1, B[1], B[0], -1, B[1], A[0], y(a), A[1], B[0], y(b), B[1]); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    const m = new THREE.Mesh(geo, mat('ridge', () => new THREE.MeshBasicMaterial({ color: '#7fa08c', side: THREE.DoubleSide }))); m.userData.keep = true; m.frustumCulled = false; m.renderOrder = 4; world.add(m);
  }
  // 타워 크레인: 북쪽 담 밖에 서서 팔이 공사장 위를 천천히 돎
  yield; {
    const cx = 5, cz = -hd - 6.5, HT = 33, y = lam('#f0b21c');
    const mast = lattice(HT, 1.7, y, 1.9); mast.position.set(cx, 0, cz); world.add(mast, boxM(4, 0.8, 4, lam('#a29e95'), cx, 0.4, cz));
    const j = new THREE.Group(), jib = lattice(38, 1.2, y, 2.2); jib.rotation.x = Math.PI / 2; j.add(jib);
    const back = lattice(11, 1.2, y, 2.2); back.rotation.x = -Math.PI / 2; j.add(back);
    j.add(lattice(6, 1.0, y, 1.5), boxM(3, 2.2, 2.4, lam('#8d8f92'), 0, -0.9, -9.6), boxM(1.3, 1.9, 1.6, lam('#e9edef'), 1.4, -0.9, 0.8), boxM(1.34, 0.9, 1.0, lam('#4c6373'), 1.42, -0.6, 1.14));
    j.add(tube([0, 6, 0], [0, 0.6, 30], 0.05, lam('#3a3d42'), 3), tube([0, 6, 0], [0, 0.6, -10], 0.05, lam('#3a3d42'), 3));
    const tr = 25, drop = 15; // 매단 짐: 철골 다발
    for (const x of [-0.3, 0.3]) j.add(tube([x, 0, tr], [x, -drop, tr], 0.025, lam('#2a2c30'), 3));
    j.add(boxM(1.2, 0.5, 1.2, lam('#3a3d42'), 0, -0.6, tr), boxM(0.6, 0.7, 0.4, lam(YEL), 0, -drop, tr));
    for (const s of [-1, 1]) j.add(tube([0, -drop - 0.3, tr], [s * 2.2, -drop - 2.2, tr], 0.02, lam('#2a2c30'), 3));
    for (const x of [-0.35, 0, 0.35]) j.add(boxM(6, 0.28, 0.24, lam('#a8432e'), 0, -drop - 2.4, tr + x));
    const one = oneMesh(j); one.position.set(cx, HT, cz); one.rotation.y = -0.35; one.userData.keep = true; one.frustumCulled = false; world.add(one); dyn.jib = one;
  }
  // 하늘: 맑은 아침 + 뭉게구름. 가장 먼 깊이에 맨 나중에 그림 (가려진 곳은 색을 계산하지 않음)
  yield; {
    const sm = new THREE.ShaderMaterial({
      uniforms: { uTop: { value: new THREE.Color('#4f9be6') }, uMid: { value: new THREE.Color('#a5d0f2') }, uHor: { value: new THREE.Color('#e6f0f6') }, uSun: { value: SUN.clone() }, uT: { value: 0 }, uC: { value: LITE ? 0 : 1 } },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; }',
      fragmentShader: 'uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uHor; uniform vec3 uSun; uniform float uT; uniform float uC; varying vec3 vD;\n' +
        'float hs(vec2 p){ return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.55); }\n' +
        'float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hs(i), hs(i + vec2(1.0, 0.0)), f.x), mix(hs(i + vec2(0.0, 1.0)), hs(i + vec2(1.0, 1.0)), f.x), f.y); }\n' +
        'void main(){ vec3 d = normalize(vD); float h = clamp(d.y, 0.0, 1.0); vec3 c = mix(uHor, uMid, smoothstep(0.0, 0.2, h)); c = mix(c, uTop, smoothstep(0.15, 0.7, h));\n' +
        ' float s = max(dot(d, uSun), 0.0); c += vec3(1.0, 0.93, 0.8) * (pow(s, 220.0) * 0.9 + pow(s, 9.0) * 0.16);\n' +
        ' if (uC > 0.5 && d.y > 0.04) { vec2 p = d.xz / (d.y + 0.22) * 2.1 + vec2(uT * 0.006, 0.0); float n = ns(p) * 0.55 + ns(p * 2.3) * 0.28 + ns(p * 5.1) * 0.17; float k = smoothstep(0.52, 0.74, n) * smoothstep(0.04, 0.2, d.y); c = mix(c, mix(vec3(0.86, 0.9, 0.95), vec3(1.0), smoothstep(0.55, 0.8, n)), k * 0.9); }\n' +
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
  if (a.jib && !LITE) a.jib.rotation.y = -0.35 + Math.sin(a.t * 0.05) * 0.55;
}
