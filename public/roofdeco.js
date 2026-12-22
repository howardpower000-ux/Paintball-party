// 루프탑 라운지 맵(해 질 녘 고층 빌딩 옥상)의 그림. 게임 규칙(충돌·시야·봇 길)은 maps.json의 상자·풀(pools)이 정하고,
// 여기서는 보이는 모양만 만들어요. 움직이지 않는 것은 game.js의 mergeStatic이 재질별로 한 덩어리로 합쳐 줘서
// 조각이 많아도 폰이 그리는 횟수는 몇 번뿐이에요. 움직이는 것(물, 불꽃, 하늘, 깜빡이는 등)만 따로 둠(userData.keep).
//
// game.js에서 부르는 곳: begin(맵 만들기 시작), paintGround(바닥 그림), box(상자 모양), tree(나무), bushFlowers(그라스 잎·이삭),
// build(풀·퍼걸러·카바나·유리 난간·도시·하늘), tick(매 화면 움직임). ownWalls = 바깥벽을 game.js 대신 여기서(유리 난간) 그림.
// 가벼운 그래픽(lite)이면 줄 전구·구름·먼 거리 바닥·빌딩 옥상 소품·그라스 이삭·불꽃 움직임을 빼고 빌딩 수를 줄임.
import { poly } from './geocache.js';
import * as THREE from './vendor/three.module.min.js';

let cache = new Map(); // 이번 맵에서 쓰는 재질·무늬 (맵을 바꾸면 game.js clearWorld가 정리하고 begin에서 새로 만듦)
let anim = null;       // 움직이는 것들
let LITE = false;
let MAP = null;
export const ownWalls = true;

// 해 방향(하늘의 해, 바닥 그림자). game.js THEMES.rooftop.sunPos와 같은 쪽(남남서, 낮게)
const SUN = new THREE.Vector3(-0.38, 0.15, 0.92).normalize();
const SHX = 0.36, SHZ = -0.85; // 높이 1m당 바닥 그림자가 밀리는 거리 (북북동 쪽으로)

function rnd(seed) { let s = Math.abs(Math.round(seed)) % 2147483646 + 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function mat(key, make) { let m = cache.get(key); if (!m) { m = make(); cache.set(key, m); } return m; }
const lam = (c, flat) => mat('l' + c + (flat ? 'f' : ''), () => new THREE.MeshLambertMaterial({ color: c, flatShading: !!flat }));
const lam2 = (c) => mat('d' + c, () => new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide })); // 양면 (풀잎)
const basic = (c) => mat('b' + c, () => new THREE.MeshBasicMaterial({ color: c })); // 스스로 빛나는 것 (조명)
const LED = '#ffe4b8', BULB = '#ffe4b8'; // 빛줄·전구 색을 하나로 (재질 하나 = 그리는 횟수 하나)
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}
const AVG = { conc: '#cfcbc4', concW: '#e4e0da', slat: '#6a4a35', green: '#4a7f44', flute: '#45332a', marb: '#ece9e3', mosa: '#36a9c6', mosaF: '#2f93ad', front: '#3a4250' };
const texMat = (key, tex, color) => (LITE && AVG[key] ? lam(AVG[key]) : mat('t' + key + (color || ''), () => new THREE.MeshLambertMaterial({ map: tex(), color: color || '#ffffff' })));
const mesh = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x || 0, y || 0, z || 0); return o; };
const UNIT = new THREE.BoxGeometry(1, 1, 1);
const boxM = (sx, sy, sz, m, x, y, z) => { const o = mesh(UNIT, m, x, y, z); o.scale.set(sx, sy, sz); return o; };

export function begin(opt = {}) {
  cache = new Map(); LITE = !!opt.lite; MAP = opt.map || null;
  anim = { t: 0, water: [], fires: [], flames: null, blink: null, sky: null };
}
export function active() { return !!anim; }

// ---------- 무늬 ----------
// 노출 콘크리트: 거푸집 널 자국 + 폼타이 구멍 (한 장 = 2m)
const concreteTex = () => mat('xconc', () => canvasTex(256, 256, (g, W, H) => {
  g.fillStyle = '#cfcbc4'; g.fillRect(0, 0, W, H);
  const r = rnd(51);
  for (let i = 0; i < 260; i++) { g.fillStyle = r() > 0.5 ? 'rgba(90,85,78,.05)' : 'rgba(255,255,255,.06)'; g.beginPath(); g.ellipse(r() * W, r() * H, 6 + r() * 26, 4 + r() * 14, r() * 3, 0, Math.PI * 2); g.fill(); }
  for (let y = 0; y < H; y += 32) { g.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '80,75,70'},${0.03 + r() * 0.04})`; g.fillRect(0, y, W, 32); g.fillStyle = 'rgba(70,66,60,.16)'; g.fillRect(0, y, W, 1); }
  for (let y = 16; y < H; y += 64) for (let x = 32; x < W; x += 64) { g.fillStyle = 'rgba(60,56,52,.4)'; g.beginPath(); g.arc(x, y, 2.2, 0, Math.PI * 2); g.fill(); }
}));
// 세로 나무 루버 (한 장 = 1m, 살 8개)
const slatTex = () => mat('xslat', () => canvasTex(128, 128, (g, W, H) => {
  g.fillStyle = '#17120f'; g.fillRect(0, 0, W, H);
  const cols = ['#7a5238', '#835a3e', '#6f4a33', '#8a6143'];
  for (let i = 0; i < 8; i++) {
    const gr = g.createLinearGradient(i * 16, 0, i * 16 + 12, 0);
    gr.addColorStop(0, '#4a3324'); gr.addColorStop(0.35, cols[i % 4]); gr.addColorStop(1, '#5a3d2b');
    g.fillStyle = gr; g.fillRect(i * 16, 0, 12, H);
    g.strokeStyle = 'rgba(40,25,15,.25)'; g.lineWidth = 1;
    for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(i * 16 + 3 + k * 3, 0); g.bezierCurveTo(i * 16 + 5 + k * 3, 40, i * 16 + 2 + k * 3, 90, i * 16 + 4 + k * 3, H); g.stroke(); }
  }
}));
// 벽면 정원: 잎이 빽빽한 초록 (한 장 = 1m)
const greenTex = () => mat('xgreen', () => canvasTex(128, 128, (g, W, H) => {
  g.fillStyle = '#244a2b'; g.fillRect(0, 0, W, H);
  const r = rnd(77), cols = ['#4f8a46', '#3f7a3c', '#6aa356', '#2f6a35', '#86b866', '#5c9a4c', '#9cc56e'];
  for (let i = 0; i < 900; i++) {
    const x = r() * W, y = r() * H, rr = 2.5 + r() * 5.5;
    g.fillStyle = cols[Math.floor(r() * cols.length)];
    for (const dx of [0, W, -W]) for (const dy of [0, H, -H]) { g.beginPath(); g.ellipse(x + dx, y + dy, rr, rr * 0.55, r() * 3, 0, Math.PI * 2); g.fill(); }
  }
  for (let i = 0; i < 40; i++) { g.fillStyle = i % 3 ? '#f4efe6' : '#e9a3b8'; g.beginPath(); g.arc(r() * W, r() * H, 1.4, 0, Math.PI * 2); g.fill(); }
}));
// 세로 홈 무늬 나무 (바 카운터 앞면, 한 장 = 0.5m)
const flutedTex = () => mat('xflute', () => canvasTex(64, 64, (g, W, H) => {
  for (let i = 0; i < 8; i++) {
    const gr = g.createLinearGradient(i * 8, 0, i * 8 + 8, 0);
    gr.addColorStop(0, '#2c1f18'); gr.addColorStop(0.5, '#5b4232'); gr.addColorStop(1, '#2c1f18');
    g.fillStyle = gr; g.fillRect(i * 8, 0, 8, H);
  }
}));
// 흰 대리석 (한 장 = 1m)
const marbleTex = () => mat('xmarb', () => canvasTex(128, 128, (g, W, H) => {
  g.fillStyle = '#efece6'; g.fillRect(0, 0, W, H);
  const r = rnd(13);
  for (let i = 0; i < 7; i++) {
    g.strokeStyle = `rgba(120,118,128,${0.12 + r() * 0.2})`; g.lineWidth = 0.6 + r() * 1.4;
    const y = r() * H; g.beginPath(); g.moveTo(-10, y); g.bezierCurveTo(40, y + (r() - 0.5) * 60, 90, y + (r() - 0.5) * 60, W + 10, y + (r() - 0.5) * 30); g.stroke();
  }
}));
// 수영장 모자이크 타일 (한 장 = 1m, 5cm 칸)
const mosaicTex = () => mat('xmosa', () => canvasTex(160, 160, (g, W) => {
  g.fillStyle = '#c4ecf2'; g.fillRect(0, 0, W, W);
  const r = rnd(5), cols = ['#2aa3c2', '#35b2cf', '#1f93b4', '#41bdd6', '#2b9cc0', '#57c7db'];
  for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) { g.fillStyle = cols[Math.floor(r() * cols.length)]; g.fillRect(x * 8 + 1, y * 8 + 1, 7, 7); }
}));
// 엘리베이터 홀 유리문 앞면 (가로 4.8m × 세로 2.7m 한 장)
const frontTex = () => mat('xfront', () => {
  const t = canvasTex(256, 144, (g, W, H) => {
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#8b8fa8'); gr.addColorStop(0.35, '#3b4556'); gr.addColorStop(1, '#1f252e');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    const lg = g.createRadialGradient(W / 2, H, 10, W / 2, H, 150); // 안쪽 로비 불빛
    lg.addColorStop(0, 'rgba(255,205,150,.55)'); lg.addColorStop(1, 'rgba(255,205,150,0)');
    g.fillStyle = lg; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,240,220,.08)'; g.beginPath(); g.moveTo(30, 0); g.lineTo(80, 0); g.lineTo(20, H); g.lineTo(-30, H); g.fill();
    g.fillStyle = '#121316';
    for (let x = 0; x <= W; x += 64) g.fillRect(x - 2, 0, 4, H);
    g.fillRect(0, 0, W, 4); g.fillRect(0, 40, W, 3);
    g.fillRect(W / 2 - 2, 40, 4, H); // 문 가운데
    g.fillStyle = '#b8975a'; g.fillRect(W / 2 - 12, 92, 4, 26); g.fillRect(W / 2 + 8, 92, 4, 26); // 손잡이
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
});
// 간판: 어두운 판 + 따뜻한 흰 글씨
const signTex = () => mat('xsign', () => {
  const t = canvasTex(512, 80, (g, W, H) => {
    g.fillStyle = '#141417'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#fff1dc'; g.textBaseline = 'middle';
    g.font = '300 34px "Helvetica Neue", Helvetica, Arial, sans-serif';
    let x = 34; for (const ch of 'SKY LOUNGE') { g.fillText(ch, x, H / 2 + 2); x += ch === ' ' ? 16 : g.measureText(ch).width + 9; }
    g.fillStyle = '#c9a65a'; g.fillRect(x + 14, 22, 2, H - 44);
    g.fillStyle = '#fff1dc'; g.font = '600 40px "Helvetica Neue", Helvetica, Arial, sans-serif'; g.fillText('88F', x + 34, H / 2 + 2);
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
});
// 둥근 빛 점 (깜빡이는 항공 장애등)
const dotTex = () => mat('xdot', () => {
  const t = canvasTex(32, 32, (g) => {
    const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
});
// 빌딩 외벽 (가로 24m × 세로 48m 한 장, 층 3m). 0 유리 커튼월, 1 사무실 격자, 2 아파트, 3 검은 타워
const FAC_W = 24, FAC_H = 48;
const facadeTex = (st) => mat('xfac' + st, () => canvasTex(256, 512, (g, W, H) => {
  const r = rnd(900 + st * 37), F = 32; // 한 층 = 32px
  if (st === 0) {
    g.fillStyle = '#5a6b83'; g.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += F) {
      if (r() < 0.55) { const x0 = Math.floor(r() * 10) * 16, n = 3 + Math.floor(r() * 8); g.fillStyle = r() < 0.7 ? 'rgba(255,214,160,.8)' : 'rgba(240,244,255,.7)'; g.fillRect(x0, y + 6, 16 * n, F - 6); }
      g.fillStyle = 'rgba(255,215,200,.07)'; g.fillRect(0, y + 6, W, 8);
      g.fillStyle = '#2b3442'; g.fillRect(0, y, W, 6);
    }
    g.fillStyle = 'rgba(30,38,50,.7)'; for (let x = 0; x < W; x += 16) g.fillRect(x, 0, 1.5, H);
  } else if (st === 1) {
    g.fillStyle = '#a89f96'; g.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += F) for (let x = 0; x < W; x += 24) {
      const v = r(); g.fillStyle = v < 0.2 ? '#ffd394' : v < 0.3 ? '#f1efe4' : v < 0.65 ? '#2a3240' : '#38414f';
      g.fillRect(x + 3, y + 6, 18, 20);
      g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x + 3, y + 26, 18, 2);
    }
  } else if (st === 2) {
    g.fillStyle = '#cdbfae'; g.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += F) {
      for (let x = 0; x < W; x += 32) { const v = r(); g.fillStyle = v < 0.34 ? '#ffbf6e' : v < 0.42 ? '#ffe4bd' : '#3a4250'; g.fillRect(x + 6, y + 6, 20, 17); }
      g.fillStyle = '#ebe4da'; g.fillRect(0, y + 24, W, 3);
      g.fillStyle = 'rgba(60,55,50,.35)'; for (let x = 0; x < W; x += 4) g.fillRect(x, y + 18, 1, 6);
    }
  } else {
    g.fillStyle = '#272b35'; g.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += F) {
      for (let x = 0; x < W; x += 8) { const v = r(); if (v < 0.12) { g.fillStyle = '#e6eeff'; g.fillRect(x, y + 4, 8, F - 6); } else if (v < 0.2) { g.fillStyle = '#ffcf8f'; g.fillRect(x, y + 4, 8, F - 6); } }
      g.fillStyle = '#1c1f26'; g.fillRect(0, y, W, 4);
    }
    g.fillStyle = '#454b59'; for (let x = 0; x < W; x += 8) g.fillRect(x, 0, 2, H);
  }
}));

// 상자의 UV를 실제 크기(m)에 맞춤 → 무늬가 늘어나지 않고 tile(m)마다 반복
function worldBox(sx, sy, sz, tile, ox = 0, oy = 0, oz = 0) {
  const geo = new THREE.BoxGeometry(sx, sy, sz);
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + ox, y = p.getY(i) + oy, z = p.getZ(i) + oz;
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    if (ax > 0.5) uv.setXY(i, z / tile, y / tile); else if (ay > 0.5) uv.setXY(i, x / tile, z / tile); else uv.setXY(i, x / tile, y / tile);
  }
  return geo;
}

// 풀잎 다발: 아래가 넓고 끝이 뾰족한 세모 잎을 색별로 한 덩어리로 (cx·cz 둘레 반지름 rad 안, 높이 hMin~hMax, 밖으로 기울기 lean)
function blades(r, spots, n, hMin, hMax, lean, cols, y0 = 0, ring = 0) {
  const parts = cols.map(() => []);
  for (const [cx, cz, rad] of spots) for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, d = (ring ? ring + (1 - ring) * r() : Math.sqrt(r())) * rad, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    const h = hMin + r() * (hMax - hMin), la = lean * (0.4 + r() * 0.8), w = 0.035 + r() * 0.03, rot = a + (r() - 0.5) * 1.2;
    const px = -Math.sin(rot) * w, pz = Math.cos(rot) * w;
    parts[i % cols.length].push(x - px, y0, z - pz, x + px, y0, z + pz, x + Math.cos(a) * la, y0 + h, z + Math.sin(a) * la);
  }
  const grp = new THREE.Group();
  parts.forEach((p, k) => {
    if (!p.length) return;
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); geo.computeVertexNormals();
    grp.add(new THREE.Mesh(geo, lam2(cols[k])));
  });
  return grp;
}

// ---------- 상자 모양 ----------
// game.js가 돌려준 모양을 상자 가운데(b.x, b.y0 + b.h/2, b.z)에 놓음. 그래서 여기서는 상자 가운데가 (0,0,0), 바닥이 y = -h/2.
// 긴 쪽이 x인 상자는 안쪽 무리를 y축으로 90도 돌려서, 늘 '긴 쪽 = z'로 만들어요.
function longZ(b) { const g = new THREE.Group(), inner = new THREE.Group(); g.add(inner); if (b.sx > b.sz) inner.rotation.y = Math.PI / 2; return [g, inner, Math.max(b.sx, b.sz), Math.min(b.sx, b.sz)]; }
// 세계 좌표에서 '뒤쪽(+1/-1)'을 안쪽 무리의 x 방향으로 바꿈
function localSide(b, wx, wz) { return b.sx > b.sz ? -wz : wx; }

export function box(b) {
  const h = b.h, B0 = -h / 2;
  switch (b.kind) {
    case 'core': { // 엘리베이터 홀: 노출 콘크리트 + 유리문 + 간판 + 모서리 빛줄
      const g = new THREE.Group(), fx = b.x < 0 ? 1 : -1, fw = Math.min(b.sz - 1.4, 4.8);
      g.add(mesh(worldBox(b.sx, h, b.sz, 2, b.x, 0, b.z), texMat('conc', concreteTex)));
      g.add(boxM(b.sx + 0.08, 0.1, b.sz + 0.08, lam('#3c3d41'), 0, h / 2 + 0.05, 0));
      const front = mesh(new THREE.PlaneGeometry(fw, 2.7), texMat('front', frontTex), fx * (b.sx / 2 + 0.012), B0 + 1.35, 0);
      front.rotation.y = fx * Math.PI / 2; g.add(front);
      g.add(boxM(0.06, 0.08, fw + 0.16, lam('#1b1c1f'), fx * (b.sx / 2 + 0.03), B0 + 2.74, 0));
      for (const s of [-1, 1]) g.add(boxM(0.06, 2.78, 0.08, lam('#1b1c1f'), fx * (b.sx / 2 + 0.03), B0 + 1.39, s * (fw / 2 + 0.04)));
      const sign = mesh(new THREE.PlaneGeometry(3.4, 0.53), basic('#ffffff'), fx * (b.sx / 2 + 0.015), B0 + 3.12, 0);
      sign.material = mat('signm', () => new THREE.MeshBasicMaterial({ map: signTex() }));
      sign.rotation.y = fx * Math.PI / 2; g.add(sign);
      for (const s of [-1, 1]) g.add(boxM(0.05, h - 0.2, 0.05, basic(LED), fx * (b.sx / 2 + 0.01), 0, s * (b.sz / 2 + 0.01)));
      return g;
    }
    case 'slat': { // 나무 루버 가림막 + 위아래 검은 철 테
      const [g, in_, L, Wd] = longZ(b);
      in_.add(mesh(worldBox(Wd, h - 0.1, L, 1), texMat('slat', slatTex)));
      for (const y of [h / 2 - 0.025, B0 + 0.025]) in_.add(boxM(Wd + 0.04, 0.05, L + 0.04, lam('#1d1e21'), 0, y, 0));
      return g;
    }
    case 'cwall': { // 콘크리트 벽 + 양면 벽면 정원 + 아래 빛줄
      const [g, in_, L, Wd] = longZ(b);
      in_.add(mesh(worldBox(Wd, h, L, 2), texMat('conc', concreteTex)));
      in_.add(boxM(Wd + 0.06, 0.06, L + 0.06, lam('#8f8b85'), 0, h / 2 + 0.03, 0));
      for (const s of [-1, 1]) {
        in_.add(mesh(worldBox(0.06, h - 0.75, L - 0.7, 1), texMat('green', greenTex), s * (Wd / 2 + 0.03), -0.025, 0));
        in_.add(boxM(0.04, 0.03, L - 0.7, basic(LED), s * (Wd / 2 + 0.07), B0 + 0.33, 0));
      }
      return g;
    }
    case 'bar': { // 바 카운터: 홈 무늬 나무 몸통 + 대리석 상판 + 상판 아래 빛줄 + 잔·병
      const [g, in_, L, Wd] = longZ(b), r = rnd(b.x * 11 + b.z * 5);
      in_.add(mesh(worldBox(Wd - 0.12, h - 0.14, L - 0.12, 0.5, 0, 0, 0), texMat('flute', flutedTex), 0, 0.01, 0));
      in_.add(boxM(Wd - 0.2, 0.08, L - 0.2, lam('#18181a'), 0, B0 + 0.04, 0));
      in_.add(mesh(worldBox(Wd + 0.12, 0.06, L + 0.12, 1), texMat('marb', marbleTex), 0, h / 2 - 0.03, 0));
      for (const s of [-1, 1]) in_.add(boxM(0.02, 0.02, L - 0.2, basic(LED), s * (Wd / 2 - 0.08), h / 2 - 0.08, 0));
      for (let i = 0; i < 4; i++) {
        const z = (r() - 0.5) * (L - 0.6), x = (r() - 0.5) * (Wd - 0.3);
        in_.add(i === 3 ? mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.3, 8), lam('#2d4a3a'), x, h / 2 + 0.15, z) : mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.12, 8), lam('#dfe8ea'), x, h / 2 + 0.06, z));
      }
      return g;
    }
    case 'steel': { // 퍼걸러 기둥: 무광 검정 + 황동 받침
      const g = new THREE.Group();
      g.add(boxM(b.sx, h, b.sz, lam('#1e1f22')));
      g.add(boxM(b.sx + 0.08, 0.03, b.sz + 0.08, lam('#b8975a'), 0, B0 + 0.015, 0));
      return g;
    }
    case 'coping': { // 풀 둘레 턱: 밝은 트래버틴 + 살짝 튀어나온 윗판
      const g = new THREE.Group();
      g.add(boxM(b.sx, h - 0.05, b.sz, lam('#ddd5c7'), 0, -0.025, 0));
      g.add(boxM(b.sx + 0.05, 0.05, b.sz + 0.05, lam('#eee8dd'), 0, h / 2 - 0.025, 0));
      return g;
    }
    case 'lounger': { // 선베드: 티크 틀 + 흰 쿠션 + 머리 쪽(가운데 쪽)이 들린 등받이 + 수건
      const [g, in_, L, Wd] = longZ(b), head = b.z < 0 ? 1 : -1; // 긴 쪽이 z인 선베드만 씀
      in_.add(boxM(Wd - 0.1, 0.1, L - 0.1, lam('#1d1d1f'), 0, B0 + 0.05, 0));
      in_.add(boxM(Wd, 0.18, L, lam('#8a5d3e'), 0, B0 + 0.19, 0));
      in_.add(boxM(Wd - 0.06, 0.1, L * 0.62, lam('#f2ede4'), 0, B0 + 0.33, -head * L * 0.19));
      const back = boxM(Wd - 0.06, 0.1, L * 0.4, lam('#f2ede4'), 0, B0 + 0.5, head * L * 0.27);
      back.rotation.x = -head * 0.55; in_.add(back);
      const tw = mesh(new THREE.CylinderGeometry(0.07, 0.07, Wd - 0.12, 8), lam('#2f8f9d'), 0, B0 + 0.45, -head * L * 0.05);
      tw.rotation.z = Math.PI / 2; in_.add(tw);
      return g;
    }
    case 'daybed': { // 카바나 데이베드: 호두나무 받침 + 흰 매트 + 뒤쪽 쿠션
      const g = new THREE.Group(), back = b.z < 0 ? -1 : 1, r = rnd(b.x * 3 + b.z);
      g.add(boxM(b.sx, 0.3, b.sz, lam('#5a3d2c'), 0, B0 + 0.15, 0));
      g.add(boxM(b.sx - 0.1, 0.2, b.sz - 0.1, lam('#f3efe8'), 0, B0 + 0.4, 0));
      const acc = ['#c4704f', '#d9a441', '#3f7f7c', '#e9e2d6'];
      for (let i = 0; i < 4; i++) {
        const p = boxM(0.62, 0.36, 0.14, lam(acc[i]), -b.sx / 2 + 0.55 + i * (b.sx - 1.1) / 3, B0 + 0.66, back * (b.sz / 2 - 0.2));
        p.rotation.set(back * 0.25, (r() - 0.5) * 0.3, 0); g.add(p);
      }
      return g;
    }
    case 'sofa': { // 낮은 소파: 받침 + 방석 + 바깥쪽 등쿠션 + 장식 쿠션 (등받이는 탁자·화로 반대쪽)
      const [g, in_, L, Wd] = longZ(b);
      let t = null, best = 1e9;
      for (const o of (MAP && MAP.boxes) || []) if (o.kind === 'ctable' || o.kind === 'fire') { const d = Math.hypot(o.x - b.x, o.z - b.z); if (d < best) { best = d; t = o; } }
      const back = t ? localSide(b, -Math.sign(t.x - b.x), -Math.sign(t.z - b.z)) : 1;
      in_.add(boxM(Wd - 0.1, 0.06, L - 0.1, lam('#1d1d1f'), 0, B0 + 0.03, 0));
      in_.add(boxM(Wd, 0.36, L, lam('#c9c0b2'), 0, B0 + 0.24, 0));
      const n = Math.max(1, Math.round(L / 0.95));
      for (let i = 0; i < n; i++) in_.add(boxM(Wd - 0.26, 0.13, L / n - 0.05, lam('#d9d1c4'), -back * 0.1, B0 + 0.485, -L / 2 + (i + 0.5) * L / n));
      in_.add(boxM(0.22, h - 0.42, L, lam('#d3cabd'), back * (Wd / 2 - 0.11), B0 + 0.42 + (h - 0.42) / 2, 0));
      const acc = ['#c4704f', '#d9a441', '#3f7f7c', '#2f3e5c'];
      for (let i = 0; i < 2; i++) {
        const p = boxM(0.13, 0.36, 0.4, lam(acc[(Math.round(Math.abs(b.x + b.z)) + i) % 4]), back * (Wd / 2 - 0.3), B0 + 0.7, (i ? 1 : -1) * (L / 2 - 0.4));
        p.rotation.set(0.15 * (i ? 1 : -1), 0, -back * 0.25); in_.add(p);
      }
      return g;
    }
    case 'ctable': { // 낮은 탁자: 호두나무 상판 + 검은 받침 + 그릇
      const g = new THREE.Group();
      g.add(boxM(b.sx, 0.06, b.sz, lam('#6b4a34'), 0, h / 2 - 0.03, 0));
      g.add(boxM(b.sx - 0.3, h - 0.06, b.sz - 0.3, lam('#232326'), 0, -0.03, 0));
      g.add(mesh(new THREE.SphereGeometry(0.16, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), lam('#e9e4da'), 0.2, h / 2 + 0.16, 0));
      g.add(mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.28, 10), lam('#3f7f7c'), -0.35, h / 2 + 0.14, 0.1));
      return g;
    }
    case 'fire': { // 둥근 화로 탁자 (불꽃은 build에서 한꺼번에)
      const g = new THREE.Group(), rad = Math.min(b.sx, b.sz) / 2;
      g.add(mesh(new THREE.CylinderGeometry(rad, rad, h, 28), lam('#8e8a85'), 0, 0, 0));
      g.add(mesh(new THREE.CylinderGeometry(rad - 0.14, rad - 0.14, 0.02, 24), lam('#2b2d31'), 0, h / 2 + 0.005, 0));
      if (anim) anim.fires.push({ x: b.x, z: b.z, y: b.y0 + h + 0.01, r: rad - 0.2 });
      return g;
    }
    case 'plinth': { // 흰 받침 + 은빛 매듭 조각
      const g = new THREE.Group();
      g.add(boxM(b.sx, h, b.sz, lam('#f3f1ec')));
      const k = mesh(new THREE.TorusKnotGeometry(0.42, 0.075, LITE ? 48 : 96, 8, 2, 3), mat('chrome', () => new THREE.MeshPhongMaterial({ color: '#cfd4db', specular: '#ffffff', shininess: 90 })), 0, h / 2 + 0.72, 0);
      k.rotation.set(0.3, b.x * 0.1, 0.2); g.add(k);
      return g;
    }
    case 'rplanter': { // 긴 화단: 떠 있는 듯한 흰 콘크리트 + 아래 빛줄 + 그라스
      const [g, in_, L, Wd] = longZ(b), r = rnd(b.x * 5 + b.z * 9 + 3);
      in_.add(boxM(Wd - 0.08, 0.1, L - 0.08, lam('#2a2a2c'), 0, B0 + 0.05, 0));
      in_.add(mesh(worldBox(Wd, h - 0.1, L, 2), texMat('conc', concreteTex), 0, 0.05, 0));
      in_.add(boxM(Wd - 0.16, 0.04, L - 0.16, lam('#3a2f28'), 0, h / 2 - 0.03, 0));
      for (const s of [-1, 1]) in_.add(boxM(0.02, 0.025, L - 0.12, basic(LED), s * (Wd / 2 - 0.02), B0 + 0.09, 0));
      const spots = []; for (let i = 0; i < Math.round(L * 1.6); i++) spots.push([(r() - 0.5) * (Wd - 0.4), -L / 2 + 0.3 + r() * (L - 0.6), 0.16]);
      in_.add(blades(r, spots, LITE ? 5 : 8, 0.45, 0.95, 0.35, ['#7f9455', '#94a862', '#6d8248'], h / 2 - 0.01));
      return g;
    }
    case 'tplanter': { // 나무 화분: 숯색 콘크리트 + 흙 + 회양목 공 (나무는 tree가 그림)
      const g = new THREE.Group(), r = rnd(b.x * 13 + b.z * 7);
      g.add(boxM(b.sx - 0.08, 0.1, b.sz - 0.08, lam('#1f1f21'), 0, B0 + 0.05, 0));
      g.add(boxM(b.sx, h - 0.1, b.sz, lam('#4a4b4f'), 0, 0.05, 0));
      g.add(boxM(b.sx + 0.04, 0.04, b.sz + 0.04, lam('#5d5e63'), 0, h / 2 - 0.02, 0));
      g.add(boxM(b.sx - 0.14, 0.03, b.sz - 0.14, lam('#3a2f28'), 0, h / 2 - 0.01, 0));
      for (let i = 0; i < 3; i++) {
        const a = i * 2.1 + r(), d = b.sx * 0.32;
        g.add(mesh(poly('i', 0.2 + r() * 0.08, 1), lam(i % 2 ? '#4d7a45' : '#5b8a4f', true), Math.cos(a) * d, h / 2 + 0.12, Math.sin(a) * d));
      }
      return g;
    }
    default: return null;
  }
}

// ---------- 나무 (화분 위 0.9m에서 시작) ----------
function maple(x, z, seed) { // 단풍나무: 가는 줄기 여럿 + 층층이 붉은 잎
  const g = new THREE.Group(), r = rnd(seed), y0 = 0.9;
  g.position.set(x, 0, z);
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + r(), t = 0.22 + r() * 0.12;
    const s = mesh(new THREE.CylinderGeometry(0.045, 0.085, 1.9, 6), lam('#4a3a34'), Math.cos(a) * Math.sin(t) * 0.95, y0 + 0.9, Math.sin(a) * Math.sin(t) * 0.95);
    s.rotation.set(Math.sin(a) * t, 0, -Math.cos(a) * t); g.add(s);
  }
  const cols = ['#c2412d', '#d95b33', '#b83226', '#e0763c', '#cf4a2b'];
  const tiers = LITE ? [[2.55, 1.8, 3], [3.25, 1.2, 2]] : [[2.45, 2.0, 5], [3.05, 1.6, 4], [3.6, 1.0, 3]];
  for (const [y, rad, n] of tiers) for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r(), d = rad * (0.35 + r() * 0.3);
    const m = mesh(poly('i', 1, LITE ? 0 : 1), lam(cols[Math.floor(r() * cols.length)], true), Math.cos(a) * d, y + (r() - 0.5) * 0.2, Math.sin(a) * d);
    m.scale.set(rad * (0.55 + r() * 0.2), 0.42 + r() * 0.12, rad * (0.55 + r() * 0.2)); m.rotation.y = r() * 3; g.add(m);
  }
  return g;
}
function olive(x, z, seed) { // 올리브나무: 굽은 회갈색 줄기 + 은빛 초록 잎 덩어리
  const g = new THREE.Group(), r = rnd(seed), y0 = 0.9;
  g.position.set(x, 0, z);
  const s1 = mesh(new THREE.CylinderGeometry(0.09, 0.14, 1.0, 7), lam('#6e6458'), 0.06, y0 + 0.5, 0); s1.rotation.z = -0.12; g.add(s1);
  const s2 = mesh(new THREE.CylinderGeometry(0.06, 0.09, 1.0, 7), lam('#6e6458'), 0.02, y0 + 1.4, 0.05); s2.rotation.set(0.15, 0, 0.2); g.add(s2);
  const cols = ['#a3b08e', '#b2bd9c', '#95a47f', '#bcc6a8'];
  const n = LITE ? 4 : 8;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r(), d = 0.5 + r() * 0.7;
    const m = mesh(poly('i', 1, LITE ? 0 : 1), lam(cols[i % 4], true), Math.cos(a) * d, 2.75 + r() * 0.9, Math.sin(a) * d);
    m.scale.set(0.75 + r() * 0.3, 0.6 + r() * 0.2, 0.75 + r() * 0.3); g.add(m);
  }
  return g;
}
export function tree(t, i) { return t.k === 'olive' ? olive(t.x, t.z, t.x * 17 + t.z * 29 + i) : maple(t.x, t.z, t.x * 13 + t.z * 31 + i); }

// 덤불(억새·그라스 화단): game.js가 만든 덩어리 둘레에 잎을 꽂고, 위에 크림색 이삭
export function bushFlowers(world, b, bi) {
  const r = rnd(b.x * 31 + b.z * 17 + bi);
  const g = blades(r, [[b.x, b.z, b.r * 0.98]], Math.round((LITE ? 18 : 40) * b.r), 1.2, 2.2, 0.6, ['#8a9a55', '#9fb062', '#76884a', '#b3ad6a'], 0, 0.7);
  world.add(g);
  if (LITE) return;
  for (let i = 0, n = Math.round(18 * b.r); i < n; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * b.r * 0.8;
    const top = 1.1 + b.r * 0.95 * Math.sqrt(Math.max(0, 1 - (d / b.r) ** 2));
    const p = mesh(poly('i', 1, 0), lam(i % 2 ? '#ecdcb4' : '#e2cd9c', true), b.x + Math.cos(a) * d, top + 0.12, b.z + Math.sin(a) * d);
    p.scale.set(0.08, 0.3, 0.08); p.rotation.set((r() - 0.5) * 0.6, 0, (r() - 0.5) * 0.6); world.add(p);
  }
}

// ---------- 바닥 그림 ----------
// 큰 포세린 타일 위에 나무 데크·현무암·오크 바닥, 그라스 화단 자갈, 해 질 녘 긴 그림자, 조명이 바닥에 번진 빛
export function paintGround(g, map, x0, x1, S) {
  const W = g.canvas.width, H = g.canvas.height, hd = map.d / 2, r = rnd(2024);
  const X = (x) => (x - x0) * S, Y = (z) => (z + hd) * S;
  // 큰 타일 (1.2m)
  g.fillStyle = '#d3ccc2'; g.fillRect(0, 0, W, H);
  const T = 1.2;
  for (let x = x0; x < x1; x += T) for (let z = -hd; z < hd; z += T) { const v = r(); g.fillStyle = v > 0.5 ? `rgba(255,255,255,${((v - 0.5) * 0.16).toFixed(3)})` : `rgba(90,80,70,${((0.5 - v) * 0.12).toFixed(3)})`; g.fillRect(X(x), Y(z), T * S, T * S); }
  for (let i = 0; i < 2600; i++) { g.fillStyle = i % 2 ? 'rgba(120,110,100,.10)' : 'rgba(255,255,255,.14)'; g.fillRect(r() * W, r() * H, 1.3, 1.3); }
  g.fillStyle = 'rgba(130,118,106,.5)';
  for (let x = x0; x <= x1 + 0.01; x += T) g.fillRect(X(x) - 0.5, 0, 1, H);
  for (let z = -hd; z <= hd + 0.01; z += T) g.fillRect(0, Y(z) - 0.5, W, 1);

  for (const p of map.deco || []) if (p.t === 'floor' && p.x1 > x0 && p.x0 < x1) floorZone(g, p, X, Y, S, r);

  // 그라스 화단: 짙은 자갈 + 밝은 테두리
  for (const b of map.bushes) {
    g.fillStyle = '#5f5a54'; g.beginPath(); g.arc(X(b.x), Y(b.z), (b.r + 0.35) * S, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 160 * b.r; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * (b.r + 0.3); g.fillStyle = i % 3 ? 'rgba(200,192,180,.55)' : 'rgba(40,36,34,.5)'; g.fillRect(X(b.x + Math.cos(a) * d), Y(b.z + Math.sin(a) * d), 1.6, 1.6); }
    g.strokeStyle = '#c9c1b4'; g.lineWidth = 2; g.beginPath(); g.arc(X(b.x), Y(b.z), (b.r + 0.35) * S, 0, Math.PI * 2); g.stroke();
  }

  // 해 질 녘 그림자 (흐리게): 모양을 캔버스 밖에 그리고 흐린 그림자만 제자리에 떨어뜨림
  const OFF = 20000;
  const blurFill = (path, alpha, blur) => {
    g.save(); g.shadowColor = `rgba(45,30,60,${alpha})`; g.shadowBlur = blur * S; g.shadowOffsetX = OFF;
    g.translate(-OFF, 0); g.fillStyle = '#000'; g.beginPath(); path(); g.fill(); g.restore();
  };
  const hull = (pts) => { // 볼록 껍질 (상자 바닥 + 밀린 바닥)
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  };
  const rectSweep = (x0r, x1r, z0r, z1r, hh, yb = 0) => {
    const sx0 = SHX * yb, sz0 = SHZ * yb, sx1 = SHX * hh, sz1 = SHZ * hh;
    const pts = [];
    for (const [ox, oz] of [[sx0, sz0], [sx1, sz1]]) for (const x of [x0r, x1r]) for (const z of [z0r, z1r]) pts.push([X(x + ox), Y(z + oz)]);
    const hp = hull(pts);
    return () => { g.moveTo(hp[0][0], hp[0][1]); for (const p of hp.slice(1)) g.lineTo(p[0], p[1]); g.closePath(); };
  };
  for (const b of map.boxes) {
    if (b.h < 0.45 || b.kind === 'coping') continue;
    const hh = Math.min(b.h, 3.6) * (b.kind === 'steel' ? 0.95 : 0.75);
    if (b.kind === 'fire') { blurFill(() => g.ellipse(X(b.x + SHX * 0.2), Y(b.z + SHZ * 0.2), b.sx / 2 * S, b.sz / 2 * S, 0, 0, Math.PI * 2), 0.28, 0.3); continue; }
    blurFill(rectSweep(b.x - b.sx / 2, b.x + b.sx / 2, b.z - b.sz / 2, b.z + b.sz / 2, hh), b.kind === 'steel' ? 0.3 : 0.32, 0.25);
  }
  for (const p of map.deco || []) {
    if (p.t === 'pergola') { // 루버 줄무늬 그림자
      for (let x = p.x0 + 0.3; x < p.x1 - 0.2; x += 0.34) blurFill(rectSweep(x - 0.06, x + 0.06, p.z0 + 0.15, p.z1 - 0.15, p.h * 0.75, p.h * 0.75), 0.22, 0.08);
      for (const z of [p.z0 + 0.08, p.z1 - 0.08]) blurFill(rectSweep(p.x0, p.x1, z - 0.08, z + 0.08, p.h * 0.75, p.h * 0.72), 0.26, 0.1);
    }
    if (p.t === 'cabana' || p.t === 'canopy') blurFill(rectSweep(p.x0, p.x1, p.z0, p.z1, p.h * 0.75, p.h * 0.73), 0.3, 0.3);
  }
  for (const t of map.trees) { // 나뭇잎 그림자 (얼룩덜룩)
    const cx = t.x + SHX * 3.1 * 0.75, cz = t.z + SHZ * 3.1 * 0.75, rr = rnd(t.x * 3 + t.z);
    for (let i = 0; i < 7; i++) { const a = rr() * 6.283, d = rr() * 1.1; blurFill(() => g.arc(X(cx + Math.cos(a) * d), Y(cz + Math.sin(a) * d), (0.6 + rr() * 0.5) * S, 0, Math.PI * 2), 0.16, 0.35); }
  }
  for (const b of map.bushes) blurFill(() => g.ellipse(X(b.x + SHX * 0.8), Y(b.z + SHZ * 0.8), b.r * S, b.r * 0.9 * S, 0, 0, Math.PI * 2), 0.22, 0.4);

  // 조명이 바닥에 번진 빛 (더하기로)
  g.save(); g.globalCompositeOperation = 'lighter';
  const glowAt = (x, z, rad, col, a) => {
    const gr = g.createRadialGradient(X(x), Y(z), 0, X(x), Y(z), rad * S);
    gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr; g.fillRect(X(x - rad), Y(z - rad), rad * 2 * S, rad * 2 * S);
  };
  for (const b of map.boxes) {
    if (b.kind === 'steel') glowAt(b.x, b.z, 1.1, '255,190,120', 0.22);
    if (b.kind === 'fire') glowAt(b.x, b.z, 2.6, '255,140,60', 0.3);
    if (b.kind === 'core') glowAt(b.x + (b.x < 0 ? 1 : -1) * (b.sx / 2 + 1.2), b.z, 3.2, '255,200,140', 0.22);
    if (b.kind === 'bar' || b.kind === 'rplanter' || b.kind === 'cwall') {
      const L = Math.max(b.sx, b.sz), lx = b.sx > b.sz;
      for (let k = -L / 2 + 0.5; k <= L / 2 - 0.5; k += 1) glowAt(b.x + (lx ? k : 0), b.z + (lx ? 0 : k), Math.min(b.sx, b.sz) / 2 + 0.7, '255,200,140', 0.09);
    }
  }
  for (const p of map.deco || []) if (p.t === 'pool') { // 풀 물빛
    const zi = p.z0 <= -hd + 0.01 ? p.z1 + 0.4 : p.z0 - 0.4;
    for (let x = p.x0; x <= p.x1; x += 1.5) glowAt(x, zi, 1.4, '90,210,225', 0.1);
  }
  g.restore();
}
function floorZone(g, p, X, Y, S, r) {
  const x0 = X(p.x0), y0 = Y(p.z0), w = (p.x1 - p.x0) * S, h = (p.z1 - p.z0) * S;
  g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip();
  if (p.s === 'deck' || p.s === 'oak') { // 나무 판: 데크는 x 방향 티크, 오크는 z 방향 밝은 판
    const along = p.s === 'deck', PW = along ? 0.2 : 0.26;
    const cols = along ? ['#9a6945', '#a57350', '#8f603e', '#a06d49', '#94653f'] : ['#c4996b', '#cfa676', '#b98d60', '#c99f70'];
    const span = along ? p.z1 - p.z0 : p.x1 - p.x0, len = along ? p.x1 - p.x0 : p.z1 - p.z0;
    for (let k = 0; k * PW < span; k++) {
      const a = (along ? p.z0 : p.x0) + k * PW;
      g.fillStyle = cols[Math.floor(r() * cols.length)];
      if (along) g.fillRect(x0, Y(a), w, PW * S + 1); else g.fillRect(X(a), y0, PW * S + 1, h);
      g.fillStyle = 'rgba(40,25,15,.4)';
      if (along) g.fillRect(x0, Y(a), w, 1); else g.fillRect(X(a), y0, 1, h);
      for (let t = -r() * 2.4; t < len; t += 1.8 + r() * 1.4) { g.fillStyle = 'rgba(40,25,15,.35)'; if (along) g.fillRect(X(p.x0 + t), Y(a), 1, PW * S); else g.fillRect(X(a), Y(p.z0 + t), PW * S, 1); }
    }
  } else if (p.s === 'dark') { // 현무암 0.6m 타일
    for (let x = p.x0; x < p.x1; x += 0.6) for (let z = p.z0; z < p.z1; z += 0.6) { g.fillStyle = ['#54514e', '#5b5855', '#4f4c4a', '#585552'][Math.floor(r() * 4)]; g.fillRect(X(x), Y(z), 0.6 * S, 0.6 * S); }
    g.fillStyle = 'rgba(30,28,26,.6)';
    for (let x = p.x0; x <= p.x1; x += 0.6) g.fillRect(X(x), y0, 1, h);
    for (let z = p.z0; z <= p.z1; z += 0.6) g.fillRect(x0, Y(z), w, 1);
  }
  g.restore();
  g.strokeStyle = 'rgba(70,55,45,.55)'; g.lineWidth = 2; g.strokeRect(x0, y0, w, h);
}

// ---------- 큰 장식 ----------
export function* build(world, map, camera) {
  const deco = map.deco || [];
  const dyn = anim || (anim = { t: 0, water: [], fires: [], flames: null, blink: null, sky: null });
  const hw = map.w / 2, hd = map.d / 2;

  // 풀: 모자이크 벽·바닥 + 수중등 + 물 (두 풀의 물은 한 덩어리)
  const pools = deco.filter((p) => p.t === 'pool');
  yield; if (pools.length) {
    const depth = map.pitDepth || 1.6, WY = 0.47, wall = texMat('mosa', mosaicTex), floorM = wall;
    const wpos = [];
    for (const P of pools) {
      const pw = P.x1 - P.x0, pd = P.z1 - P.z0, cx = (P.x0 + P.x1) / 2, cz = (P.z0 + P.z1) / 2;
      const outSide = P.z0 <= -hd + 0.01 ? -1 : 1; // 유리 난간 쪽
      const zOut = outSide < 0 ? P.z0 : P.z1, zIn = outSide < 0 ? P.z1 : P.z0;
      world.add(mesh(worldBox(pw + 0.4, depth, 0.2, 1, cx, -depth / 2, zIn - outSide * 0.1), wall, cx, -depth / 2, zIn - outSide * 0.1));
      const top = WY + 0.08; // 난간 쪽 벽은 물 위로 살짝
      world.add(mesh(worldBox(pw + 0.4, depth + top, 0.25, 1, cx, (top - depth) / 2, zOut + outSide * 0.125), wall, cx, (top - depth) / 2, zOut + outSide * 0.125));
      world.add(boxM(pw + 0.8, 0.05, 0.3, lam('#eee8dd'), cx, top + 0.025, zOut + outSide * 0.15));
      for (const x of [P.x0 - 0.1, P.x1 + 0.1]) world.add(mesh(worldBox(0.2, depth, pd, 1, x, -depth / 2, cz), wall, x, -depth / 2, cz));
      const fl = mesh(new THREE.PlaneGeometry(pw, pd), floorM, cx, -depth + 0.01, cz); fl.rotation.x = -Math.PI / 2; world.add(fl);
      const lane = mesh(new THREE.PlaneGeometry(pw - 2, 0.22), lam('#1c4f7a'), cx, -depth + 0.02, cz); lane.rotation.x = -Math.PI / 2; world.add(lane);
      for (let x = P.x0 + 2.5; x < P.x1 - 1; x += 5) { // 수중등: 안쪽 벽에서 난간 쪽을 비춤
        const d = mesh(new THREE.CircleGeometry(0.17, 12), basic(BULB), x, -0.55, zIn + outSide * 0.005);
        d.rotation.y = outSide < 0 ? Math.PI : 0; world.add(d);
      }
      wpos.push(P.x0, WY, P.z0, P.x0, WY, P.z1, P.x1, WY, P.z1, P.x0, WY, P.z0, P.x1, WY, P.z1, P.x1, WY, P.z0);
    }
    const wm = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uT: { value: 0 }, uDeep: { value: new THREE.Color('#0d6f8f') }, uShal: { value: new THREE.Color('#34c3d8') }, uSky: { value: new THREE.Color('#f2b49e') }, uSun: { value: SUN.clone() } }]),
      vertexShader: '#include <fog_pars_vertex>\nvarying vec3 vW;\nvoid main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}',
      fragmentShader: '#include <fog_pars_fragment>\nuniform float uT; uniform vec3 uDeep; uniform vec3 uShal; uniform vec3 uSky; uniform vec3 uSun; varying vec3 vW;\n' +
        'void main(){ vec3 v = normalize(cameraPosition - vW); float fr = pow(1.0 - clamp(v.y, 0.0, 1.0), 3.0);\n' +
        ' float w = sin(vW.x * 2.1 + uT * 1.2) * sin(vW.z * 1.7 - uT * 0.9) + 0.5 * sin((vW.x + vW.z) * 3.7 + uT * 1.9);\n' +
        ' float c1 = abs(sin(vW.x * 3.1 + sin(vW.z * 2.3 + uT * 0.8) * 1.4 + uT * 0.6)); float c2 = abs(sin(vW.z * 2.9 + sin(vW.x * 2.7 - uT * 0.7) * 1.3 - uT * 0.5));\n' +
        ' float ca = pow(1.0 - min(c1, c2), 6.0);\n' +
        ' vec3 col = mix(uShal, uDeep, 0.42 + 0.08 * w) + vec3(0.6, 0.95, 1.0) * ca * 0.16;\n' +
        ' col = mix(col, uSky, 0.04 + 0.36 * fr);\n' +
        ' float sp = pow(max(dot(reflect(-v, normalize(vec3(w * 0.06, 1.0, w * 0.05))), uSun), 0.0), 90.0); col += vec3(1.0, 0.85, 0.6) * sp * 0.9;\n' +
        ' gl_FragColor = vec4(col, 0.8 + 0.18 * fr);\n#include <colorspace_fragment>\n#include <fog_fragment>\n}',
      transparent: true, fog: true, depthWrite: false,
    });
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
    const water = new THREE.Mesh(wg, wm); water.userData.keep = true; water.renderOrder = 2; water.frustumCulled = false;
    world.add(water); dyn.water.push(wm);
  }

  // 퍼걸러: 검은 보 + 밝은 알루미늄 루버 + 바 위 펜던트 등
  yield; for (const P of deco.filter((p) => p.t === 'pergola')) {
    const blk = lam('#1e1f22'), w = P.x1 - P.x0, d = P.z1 - P.z0, cx = (P.x0 + P.x1) / 2, cz = (P.z0 + P.z1) / 2;
    for (const z of [P.z0 + 0.08, P.z1 - 0.08]) world.add(boxM(w, 0.28, 0.16, blk, cx, P.h, z));
    for (const x of [P.x0 + 0.08, P.x1 - 0.08]) world.add(boxM(0.16, 0.28, d, blk, x, P.h, cz));
    for (let x = P.x0 + 0.3; x < P.x1 - 0.2; x += 0.34) { const l = boxM(0.05, 0.2, d - 0.3, lam('#d7d3cb'), x, P.h + 0.04, cz); l.rotation.z = 0.5; world.add(l); }
    for (const b of map.boxes.filter((o) => o.kind === 'bar')) for (const k of [-1, 0, 1]) {
      const L = Math.max(b.sx, b.sz), lx = b.sx > b.sz, px = b.x + (lx ? k * L * 0.32 : 0), pz = b.z + (lx ? 0 : k * L * 0.32);
      world.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, P.h - 2.62, 4), blk, px, (P.h + 2.62) / 2, pz));
      world.add(mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.07, 10), lam('#b8975a'), px, 2.62, pz));
      world.add(mesh(new THREE.SphereGeometry(0.15, 12, 8), basic(BULB), px, 2.45, pz));
    }
  }
  // 엘리베이터 홀 앞 캔틸레버 차양: 흰 판 + 앞 끝 빛줄 + 다운라이트
  yield; for (const P of deco.filter((p) => p.t === 'canopy')) {
    const w = P.x1 - P.x0, d = P.z1 - P.z0, cx = (P.x0 + P.x1) / 2, cz = (P.z0 + P.z1) / 2, fx = cx < 0 ? P.x1 : P.x0, s = cx < 0 ? 1 : -1;
    world.add(boxM(w, 0.2, d, lam('#efede8'), cx, P.h + 0.1, cz));
    world.add(boxM(0.03, 0.03, d - 0.2, basic(LED), fx - s * 0.06, P.h - 0.015, cz));
    for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) {
      const c = mesh(new THREE.CircleGeometry(0.09, 10), basic(BULB), fx - s * (1.2 + i * 1.6), P.h - 0.002, cz + (j - 1) * 3.2);
      c.rotation.x = Math.PI / 2; world.add(c);
    }
  }
  // 카바나: 흰 천 지붕 + 둘레 천 + 앞 기둥 둘 + 묶은 커튼
  yield; for (const P of deco.filter((p) => p.t === 'cabana')) {
    const w = P.x1 - P.x0, d = P.z1 - P.z0, cx = (P.x0 + P.x1) / 2, cz = (P.z0 + P.z1) / 2, fz = cz < 0 ? P.z1 : P.z0, s = cz < 0 ? 1 : -1;
    world.add(boxM(w + 0.1, 0.08, d + 0.1, lam('#f4f1ea'), cx, P.h + 0.04, cz));
    world.add(boxM(w + 0.12, 0.2, 0.02, lam('#ebe5d9'), cx, P.h - 0.08, fz + s * 0.06));
    for (const x of [P.x0 + 0.15, P.x1 - 0.15]) {
      world.add(boxM(0.07, P.h, 0.07, lam('#1e1f22'), x, P.h / 2, fz - s * 0.05));
      world.add(mesh(new THREE.CylinderGeometry(0.13, 0.19, P.h - 0.3, 10), lam('#f7f4ee'), x + (x < cx ? 0.12 : -0.12), (P.h - 0.3) / 2 + 0.1, fz - s * 0.18));
      world.add(mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.05, 10), lam('#b8975a'), x + (x < cx ? 0.12 : -0.12), 1.2, fz - s * 0.18));
    }
    world.add(mesh(new THREE.SphereGeometry(0.12, 10, 6), basic(BULB), cx, P.h - 0.35, cz));
  }

  // 유리 난간 (바깥벽 자리): 검은 받침 + 맑은 유리 + 유리 끝 초록빛 + 금속 손잡이, 바깥은 옥상 슬래브 끝
  yield; {
    const H = map.wallH || 1.15, glass = mat('glass', () => new THREE.MeshLambertMaterial({ color: '#d6eef2', transparent: true, opacity: 0.16, depthWrite: false }));
    const gp = [], gn = [];
    for (const [lx, lz, along] of [[0, -hd, 'x'], [0, hd, 'x'], [-hw, 0, 'z'], [hw, 0, 'z']]) {
      const s = along === 'x' ? Math.sign(lz) : Math.sign(lx), L = (along === 'x' ? map.w : map.d) + 1.2;
      const put = (o, y, sx, sy, sz, m) => {
        const o3 = boxM(along === 'x' ? L : sx, sy, along === 'x' ? sz : L, m, along === 'x' ? 0 : lx + s * o, y, along === 'x' ? lz + s * o : 0);
        if (m !== glass) return world.add(o3);
        o3.updateMatrix(); const g3 = o3.geometry.toNonIndexed().applyMatrix4(o3.matrix);
        gp.push(...g3.attributes.position.array); gn.push(...g3.attributes.normal.array);
      };
      put(0.24, 0.08, 0.26, 0.16, 0.26, lam('#1c1d20'));
      put(0.24, 0.14 + (H - 0.22) / 2, 0.024, H - 0.22, 0.024, glass);
      put(0.24, H - 0.075, 0.026, 0.012, 0.026, lam('#9ccfc4'));
      put(0.24, H - 0.045, 0.075, 0.045, 0.075, lam('#c3c6cc'));
      put(0.75, -0.2, 0.5, 0.42, 0.5, lam('#d6d0c6'));
      put(0.24, -0.2, 0.5, 0.42, 0.5, lam('#d6d0c6'));
    }
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3)); gg.setAttribute('normal', new THREE.Float32BufferAttribute(gn, 3));
    const gm = new THREE.Mesh(gg, glass); gm.userData.keep = true; gm.frustumCulled = false; world.add(gm);
  }

  // 줄 전구: 퍼걸러·벽·카바나 사이에 늘어진 전선 + 따뜻한 알전구 (가벼운 그래픽이면 뺌)
  yield; if (!LITE) {
    const bulbs = [], wire = [];
    for (const p of deco.filter((o) => o.t === 'string')) {
      const [ax, ay, az] = p.a, [bx, by, bz] = p.b, len = Math.hypot(bx - ax, by - ay, bz - az), sag = 0.12 + len * 0.02;
      const at = (t) => [ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t), az + (bz - az) * t];
      for (let i = 0; i < 20; i++) wire.push(...at(i / 20), ...at((i + 1) / 20));
      for (let n = Math.floor(len / 0.8), i = 1; i < n; i++) { const q = at(i / n); bulbs.push(q[0], q[1] - 0.07, q[2]); }
    }
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
    const lines = new THREE.LineSegments(wg, mat('wire', () => new THREE.LineBasicMaterial({ color: '#2b2522' }))); lines.userData.keep = true; world.add(lines);
    // (재질은 다른 전구 · 빛줄과 따로: 한 재질을 '여러 개 한 번에 그리기'와 보통 그리기에 같이 쓰면 three가 매 화면마다 셰이더를 다시 고름)
    const im = new THREE.InstancedMesh(poly('i', 0.05, 0), mat('bulbs', () => new THREE.MeshBasicMaterial({ color: BULB })), bulbs.length / 3), m4 = new THREE.Matrix4();
    for (let i = 0; i < bulbs.length / 3; i++) im.setMatrixAt(i, m4.makeTranslation(bulbs[i * 3], bulbs[i * 3 + 1], bulbs[i * 3 + 2]));
    im.userData.keep = true; world.add(im);
  }

  // 화로 불꽃: 바깥 주황 + 안쪽 노랑, 모든 화로를 한꺼번에 (움직임은 tick)
  yield; if (dyn.fires.length) {
    const per = 9, n = dyn.fires.length * per;
    const mk = (c, o) => new THREE.InstancedMesh(new THREE.ConeGeometry(0.09, 0.5, 6, 1, true), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }), n); // (더하는 빛이라 뒷면 · 앞면을 한 번에 그려도 같음)
    const outer = mk('#ff8a2a', 0.85), inner = mk('#ffd36b', 0.9), spots = [], r = rnd(77);
    for (const f of dyn.fires) for (let i = 0; i < per; i++) { const a = (i / per) * Math.PI * 2 + r() * 0.4, d = (i % 3 === 0 ? 0.15 : 0.45) * f.r * 1.6; spots.push({ x: f.x + Math.cos(a) * d, y: f.y, z: f.z + Math.sin(a) * d, ph: r() * 6.28, s: 0.7 + r() * 0.5 }); }
    for (const m of [outer, inner]) { m.userData.keep = true; m.frustumCulled = false; world.add(m); }
    dyn.flames = { outer, inner, spots };
    flameTick(dyn, 0);
  }

  yield* city(world, map, dyn);

  // 하늘: 위는 짙은 파랑 → 보라 → 장밋빛 → 지평선 금빛(해 쪽)·복숭아빛, 낮은 해 + 해 쪽 구름 (카메라를 따라다님)
  // 가장 먼 깊이(z = w)에 두고 다른 것을 다 그린 뒤에 그림 → 바닥 · 가구 · 빌딩에 가려진 곳은 하늘(구름 계산이 무거움)을 그리지 않음
  yield; {
    const sm = new THREE.ShaderMaterial({
      defines: LITE ? {} : { CLOUDS: 1 },
      uniforms: {
        uTop: { value: new THREE.Color('#2e3f78') }, uHigh: { value: new THREE.Color('#6c5f9e') }, uMid: { value: new THREE.Color('#d98a95') },
        uHor: { value: new THREE.Color('#f2ad94') }, uHorSun: { value: new THREE.Color('#ffc98a') }, uSun: { value: SUN.clone() },
      },
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; }',
      fragmentShader: 'uniform vec3 uTop; uniform vec3 uHigh; uniform vec3 uMid; uniform vec3 uHor; uniform vec3 uHorSun; uniform vec3 uSun; varying vec3 vD;\n' +
        'float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n' +
        'float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hs(i), hs(i + vec2(1.0, 0.0)), f.x), mix(hs(i + vec2(0.0, 1.0)), hs(i + vec2(1.0, 1.0)), f.x), f.y); }\n' +
        'void main(){ vec3 d = normalize(vD); float h = d.y; float s = max(dot(d, uSun), 0.0);\n' +
        ' float az = max(dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), normalize(vec3(uSun.x, 0.0, uSun.z))), 0.0); az = az * az;\n' +
        ' vec3 hor = mix(uHor, uHorSun, az);\n' +
        ' vec3 c = mix(hor, uMid, smoothstep(0.02, 0.16, h)); c = mix(c, uHigh, smoothstep(0.12, 0.4, h)); c = mix(c, uTop, smoothstep(0.35, 0.9, h));\n' +
        ' if (h < 0.0) c = hor * (1.0 + h * 0.6);\n' +
        '#ifdef CLOUDS\n' +
        ' if (h > 0.015) { vec2 p = d.xz / (h + 0.1) * vec2(0.9, 2.6); float n = ns(p * 0.8) * 0.62 + ns(p * 2.1 + 3.1) * 0.28 + ns(p * 5.3) * 0.1;\n' +
        '  float cl = smoothstep(0.52, 0.8, n) * smoothstep(0.015, 0.1, h) * (1.0 - smoothstep(0.3, 0.55, h));\n' +
        '  c = mix(c, mix(vec3(0.98, 0.66, 0.62), vec3(1.0, 0.82, 0.58), az), cl * 0.6); }\n' +
        '#endif\n' +
        ' c += vec3(1.0, 0.85, 0.6) * (smoothstep(0.99935, 0.99965, s) * 0.9 + pow(s, 60.0) * 0.4 + pow(s, 8.0) * 0.16);\n' +
        ' gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n}',
      side: THREE.BackSide, depthWrite: false, fog: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(235, 32, 16), sm);
    sky.userData.keep = true; sky.renderOrder = 10; sky.frustumCulled = false;
    world.add(sky); dyn.sky = sky;
  }
}

// ---------- 도시: 둘러싼 빌딩(창문 불빛), 우리 빌딩 외벽, 먼 산 능선, 아래 거리, 항공 장애등 ----------
const BOT = -170;
const FAR_ORDER = 2; // 먼 풍경을 그리는 차례: 경기장 바닥(1) 다음, 하늘(10) 앞
function* city(world, map, dyn) {
  const r = rnd(8080), styles = [0, 1, 2, 3].map(() => ({ pos: [], uv: [], col: [] })), roofs = [], lights = [];
  const sunH = [SUN.x, SUN.z], sl = Math.hypot(sunH[0], sunH[1]); sunH[0] /= sl; sunH[1] /= sl;
  const quad = (S, a, b, c, d, ua, ub, top) => { // a,b = 아래 왼·오른, c,d = 위 오른·왼 (밖에서 볼 때)
    const n = [b[2] - a[2], -(b[0] - a[0])]; // 바깥 방향 (수평)
    const nl = Math.hypot(n[0], n[1]) || 1, f = 0.62 + 0.38 * Math.max(0, (n[0] * sunH[0] + n[1] * sunH[1]) / nl);
    const cTop = top ? [1.0 * Math.min(1, f * 1.12), 0.92 * Math.min(1, f * 1.12), 0.85 * Math.min(1, f * 1.12)] : [0.78 * f, 0.76 * f, 0.86 * f];
    const cBot = top ? [0.78 * f, 0.76 * f, 0.86 * f] : [0.5 * f, 0.5 * f, 0.62 * f];
    const vs = [[a, ua, cBot], [b, ub, cBot], [c, ub, cTop], [a, ua, cBot], [c, ub, cTop], [d, ua, cTop]];
    for (const [p, u, col] of vs) { S.pos.push(p[0], p[1], p[2]); S.uv.push(u, p[3]); S.col.push(...col); }
  };
  const addB = (cx, cz, w, d, top, st, roof = true) => {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, S = styles[st], ou = r() * 4, mid = top - 55;
    const ring = [[x0, z1], [x1, z1], [x1, z0], [x0, z0]]; // 위에서 볼 때 시계 반대 방향
    for (let i = 0; i < 4; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % 4], ua = ou, ub = ou + Math.hypot(bx - ax, bz - az) / FAC_W;
      const v = (y) => (y - top) / FAC_H;
      quad(S, [ax, mid, az, v(mid)], [bx, mid, bz, v(mid)], [bx, top, bz, v(top)], [ax, top, az, v(top)], ua, ub, true);
      quad(S, [ax, BOT, az, v(BOT)], [bx, BOT, bz, v(BOT)], [bx, mid, bz, v(mid)], [ax, mid, az, v(mid)], ua, ub, false);
    }
    if (roof) roofs.push([cx, top, cz, w, d]);
  };
  const near = [];
  // 격자 블록마다 빌딩 1~2채: 가까운 곳은 우리보다 낮고(옥상이 내려다보임), 멀수록 높은 빌딩이 섞임
  yield; for (let gx = -5; gx <= 5; gx++) for (let gz = -5; gz <= 5; gz++) {
    const bx = gx * 38 + (r() - 0.5) * 8, bz = gz * 38 + (r() - 0.5) * 8, dist = Math.hypot(bx, bz);
    if (dist > 178 || (Math.abs(bx) < 70 && Math.abs(bz) < 54)) { r(); r(); continue; }
    if (LITE && (gx + gz) % 2) continue;
    const n = r() < 0.45 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const w = 12 + r() * 14, d = 12 + r() * 14, cx = bx + (n > 1 ? (k ? 8 : -8) : 0) + (r() - 0.5) * 4, cz = bz + (r() - 0.5) * 6;
      let top = dist < 110 ? -95 + r() * 65 : dist < 150 ? -70 + r() * 95 : -45 + r() * 115;
      const da = Math.acos(Math.max(-1, Math.min(1, (cx * SUN.x + cz * SUN.z) / (Math.hypot(cx, cz) * Math.hypot(SUN.x, SUN.z)))));
      if (da < 0.3) top = Math.min(top, -12 - r() * 30); // 해 쪽은 낮은 빌딩만 (지는 해가 보이게)
      addB(cx, cz, w, d, top, Math.floor(r() * 4));
      if (top > 18) lights.push(cx, top + 1.2, cz);
      if (top < -15 && dist < 140) near.push([cx, top, cz, w, d]);
    }
  }
  // 눈에 띄는 높은 타워 넷 (뾰족탑 + 장애등)
  yield; for (const [cx, cz, top, st, sp] of [[172, -38, 102, 3, 32], [-168, 34, 88, 0, 0], [88, 156, 72, 0, 18], [-58, -170, 84, 1, 0]]) {
    addB(cx, cz, 18, 18, top, st);
    if (sp) { const s = mesh(new THREE.ConeGeometry(1.4, sp, 6), lam('#c9ccd2'), cx, top + sp / 2, cz); world.add(s); lights.push(cx, top + sp + 0.5, cz); }
    else { world.add(boxM(12, 5, 12, lam('#3a3d46'), cx, top + 2.5, cz)); lights.push(cx - 6, top + 5.5, cz - 6, cx + 6, top + 5.5, cz + 6); }
  }
  // 우리 빌딩 외벽 (난간 너머로 내려다보임)
  addB(0, 0, map.w + 2.2, map.d + 2.2, -0.42, 0, false);

  yield; if (LITE) { // 무늬 대신 스타일 바탕색을 꼭짓점 색에 곱해서 한 덩어리로
    const base = [[0.36, 0.42, 0.52], [0.62, 0.58, 0.55], [0.78, 0.72, 0.64], [0.2, 0.22, 0.27]];
    const one = { pos: [], uv: [], col: [] };
    styles.forEach((S, st) => { one.pos.push(...S.pos); one.uv.push(...S.uv); for (let i = 0; i < S.col.length; i++) one.col.push(S.col[i] * base[st][i % 3]); });
    styles.length = 0; styles.push(one);
  }
  styles.forEach((S, st) => {
    if (!S.pos.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(S.pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(S.uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(S.col, 3));
    const m = new THREE.Mesh(geo, mat('fac' + st, () => new THREE.MeshBasicMaterial(LITE ? { vertexColors: true } : { map: facadeTex(st), vertexColors: true })));
    // 먼 도시는 옥상 바닥·난간에 거의 가려져요. 바닥(renderOrder 1)보다 나중에 그리면 가려진 곳은 색칠을 건너뜀 (하늘은 맨 끝 10)
    m.userData.keep = true; m.frustumCulled = false; m.renderOrder = FAR_ORDER; world.add(m);
  });
  // 옥상: 어두운 회색 판 + (가까운 낮은 빌딩) 실외기·옥상 정원·헬기장
  const rc = ['#4f4b55', '#5a5660', '#45434b', '#615b5f'];
  roofs.forEach(([cx, top, cz, w, d], i) => { const p = mesh(new THREE.PlaneGeometry(w, d), lam(rc[i % 4]), cx, top, cz); p.rotation.x = -Math.PI / 2; world.add(p); });
  yield; if (!LITE) near.forEach(([cx, top, cz, w, d], i) => {
    const kind = i % 5;
    if (kind === 0) { const p = mesh(new THREE.PlaneGeometry(w * 0.7, d * 0.6), lam('#5f7f52'), cx, top + 0.05, cz); p.rotation.x = -Math.PI / 2; world.add(p); }
    else if (kind === 3) {
      const p = mesh(new THREE.CircleGeometry(Math.min(w, d) * 0.36, 20), lam('#3d3b40'), cx, top + 0.05, cz); p.rotation.x = -Math.PI / 2; world.add(p);
      const hh = mesh(new THREE.RingGeometry(Math.min(w, d) * 0.3, Math.min(w, d) * 0.33, 20), lam('#e8d36a'), cx, top + 0.07, cz); hh.rotation.x = -Math.PI / 2; world.add(hh);
    } else for (let k = 0; k < 3; k++) world.add(boxM(2 + r() * 3, 1.2 + r() * 1.5, 2 + r() * 3, lam(k % 2 ? '#8a8790' : '#77747c'), cx + (r() - 0.5) * w * 0.6, top + 0.8, cz + (r() - 0.5) * d * 0.6));
  });
  // 먼 산 능선 (안개에 흐려진 보라)
  yield; {
    const N = 120, R = 205, pos = [];
    const ridge = (a) => -2 + 14 * (0.5 + 0.5 * Math.sin(a * 3 + 1.3)) * (0.6 + 0.4 * Math.sin(a * 7 + 0.4)) + 5 * Math.sin(a * 13 + 2) + 3 * Math.sin(a * 29);
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2, y0 = ridge(a0), y1 = ridge(a1);
      const p0 = [Math.cos(a0) * R, Math.sin(a0) * R], p1 = [Math.cos(a1) * R, Math.sin(a1) * R];
      pos.push(p0[0], BOT, p0[1], p0[0], y0, p0[1], p1[0], BOT, p1[1], p1[0], BOT, p1[1], p0[0], y0, p0[1], p1[0], y1, p1[1]);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const m = new THREE.Mesh(geo, mat('ridge', () => new THREE.MeshBasicMaterial({ color: '#7a5f86', side: THREE.DoubleSide })));
    m.userData.keep = true; m.frustumCulled = false; m.renderOrder = FAR_ORDER; world.add(m);
  }
  // 아래 거리: 어두운 땅 + 주황 가로등 줄 (가벼운 그래픽이면 뺌)
  yield; if (!LITE) {
    const t = canvasTex(512, 512, (g, W) => {
      g.fillStyle = '#2e2a38'; g.fillRect(0, 0, W, W);
      const step = (38 / 520) * W;
      for (let k = 0; k < 16; k++) {
        const p = ((k * 38 + 19 + 260) % 520) / 520 * W;
        g.fillStyle = 'rgba(255,170,80,.75)'; g.fillRect(p - 2, 0, 4, W); g.fillRect(0, p - 2, W, 4);
        g.fillStyle = 'rgba(255,210,150,.9)'; for (let q = 0; q < W; q += step / 4) { g.fillRect(p - 1, q, 2, 2); g.fillRect(q, p - 1, 2, 2); }
      }
    });
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    const st = mesh(new THREE.PlaneGeometry(520, 520), new THREE.MeshBasicMaterial({ map: t }), 0, BOT + 0.5, 0);
    st.rotation.x = -Math.PI / 2; st.userData.keep = true; st.renderOrder = FAR_ORDER; world.add(st);
  }
  // 항공 장애등 (빨간 점, 깜빡임)
  yield; if (lights.length) {
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(lights, 3));
    const pm = new THREE.PointsMaterial({ color: '#ff4a3a', size: 3.2, sizeAttenuation: true, map: dotTex(), transparent: true, depthWrite: false, fog: false });
    const pts = new THREE.Points(geo, pm); pts.userData.keep = true; pts.frustumCulled = false; world.add(pts);
    dyn.blink = pm;
  }
}

// ---------- 매 화면 ----------
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
function flameTick(a, t) {
  const F = a.flames; if (!F) return;
  F.spots.forEach((s, i) => {
    const k = LITE ? 1 : 0.75 + 0.3 * Math.sin(t * 9 + s.ph) + 0.15 * Math.sin(t * 23 + s.ph * 2);
    _q.setFromAxisAngle(_p.set(0, 1, 0), s.ph);
    _s.set(1, s.s * k, 1); _m4.compose(_p.set(s.x, s.y + 0.25 * s.s * k, s.z), _q, _s); F.outer.setMatrixAt(i, _m4);
    _s.set(0.55, s.s * k * 0.6, 0.55); _m4.compose(_p.set(s.x, s.y + 0.15 * s.s * k, s.z), _q, _s); F.inner.setMatrixAt(i, _m4);
  });
  F.outer.instanceMatrix.needsUpdate = F.inner.instanceMatrix.needsUpdate = true;
}
export function tick(dt, camera) {
  const a = anim; if (!a) return;
  a.t += dt;
  for (const m of a.water) m.uniforms.uT.value = a.t;
  if (a.sky) a.sky.position.copy(camera.position);
  if (a.flames && !LITE) flameTick(a, a.t);
  if (a.blink) a.blink.opacity = (a.t % 1.6) < 0.55 ? 1 : 0.12;
}
