// 꾸민 맵(벚꽃 정원)의 그림. 게임 규칙(충돌·시야·봇 길)은 maps.json의 상자·연못(pools)이 정하고,
// 여기서는 보이는 모양만 만들어요. 움직이지 않는 것은 game.js의 mergeStatic이 재질별로 한 덩어리로 합쳐 줘서
// 조각이 많아도 폰이 그리는 횟수는 몇 번뿐이에요. 움직이는 것(물결, 잉어, 꽃잎, 하늘)만 따로 둠(userData.keep).
//
// game.js에서 부르는 곳: paintGround(바닥 그림), box(상자 모양), tree(나무), bushFlowers(덤불 꽃),
// build(연못·정자·다리·문·담장·바깥 풍경·하늘·꽃잎), tick(매 화면 움직임).
import * as THREE from './vendor/three.module.min.js';

let cache = new Map(); // 이번 맵에서 쓰는 재질·무늬 (맵을 바꾸면 game.js clearWorld가 정리하고 begin에서 새로 만듦)
let anim = null;       // 움직이는 것들
let LITE = false;      // 가벼운 그래픽(서버 설정 lite): 담 너머 풍경(큰 나무 줄 · 전각 · 먼 산) · 꽃잎 · 잉어를 빼고 나무 조각을 줄임

// 같은 씨앗이면 같은 배치 (폰마다 똑같이 보이게)
function rnd(seed) { let s = Math.abs(Math.round(seed)) % 2147483646 + 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function mat(key, make) { let m = cache.get(key); if (!m) { m = make(); cache.set(key, m); } return m; }
const lam = (c, flat) => mat('l' + c + (flat ? 'f' : ''), () => new THREE.MeshLambertMaterial({ color: c, flatShading: !!flat }));
const basic = (c) => mat('b' + c, () => new THREE.MeshBasicMaterial({ color: c }));
// 꽃 색 (예전엔 스스로 빛나게 했지만 재질이 늘면 폰이 그리는 횟수가 늘어서 보통 재질로. 그늘은 game.js 테마의 따뜻한 반사광이 채움)
const glow = (c, k, flat = true) => lam(c, flat);
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}
const texMat = (key, tex, color) => mat('t' + key + (color || ''), () => new THREE.MeshLambertMaterial({ map: tex(), color: color || '#ffffff' }));
const mesh = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x || 0, y || 0, z || 0); return o; };

export function begin(opt = {}) { cache = new Map(); anim = null; LITE = !!opt.lite; }
export function active() { return !!anim; }

// ---------- 무늬 ----------
// 돌담: 막돌을 줄지어 쌓은 무늬 (한 장 = 2m × 2m)
const stoneTex = () => mat('xstone', () => canvasTex(256, 256, (g, W, H) => {
  g.fillStyle = '#cbbd9d'; g.fillRect(0, 0, W, H);
  const r = rnd(77), cols = ['#9d917e', '#a99b84', '#8e8374', '#b6a88f', '#82796c', '#a39886'];
  for (let y = 0; y < H; y += 32) {
    let x = -r() * 40;
    while (x < W) {
      const w = 26 + r() * 34, h = 26 + r() * 6;
      const c = cols[Math.floor(r() * cols.length)];
      for (const dx of [0, W, -W]) { // 가로로 이어지게
        g.fillStyle = c; g.beginPath(); g.roundRect(x + dx + 2, y + 2 + r() * 2, w - 4, h - 4, 7); g.fill();
        g.fillStyle = 'rgba(255,255,255,.13)'; g.fillRect(x + dx + 6, y + 4, w - 12, 3);
        g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(x + dx + 5, y + h - 6, w - 10, 3);
      }
      x += w;
    }
  }
}));
// 화강암: 옅은 회색 + 점박이 (한 장 = 1m)
const graniteTex = () => mat('xgran', () => canvasTex(128, 128, (g, W, H) => {
  g.fillStyle = '#d3cec3'; g.fillRect(0, 0, W, H);
  const r = rnd(31);
  for (let i = 0; i < 900; i++) { g.fillStyle = ['rgba(70,65,60,.22)', 'rgba(255,255,255,.35)', 'rgba(120,110,100,.18)'][i % 3]; g.fillRect(r() * W, r() * H, 1 + r() * 2, 1 + r() * 2); }
}));
// 나무 바닥판 (한 장 = 1m, 판자 넷)
const plankTex = () => mat('xplank', () => canvasTex(128, 128, (g, W, H) => {
  const cols = ['#b67c4a', '#a87043', '#bf8753', '#ad7747'];
  for (let i = 0; i < 4; i++) {
    g.fillStyle = cols[i]; g.fillRect(i * 32, 0, 32, H);
    g.fillStyle = 'rgba(70,40,20,.55)'; g.fillRect(i * 32, 0, 2, H);
    g.strokeStyle = 'rgba(90,55,30,.18)'; g.lineWidth = 1;
    for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(i * 32 + 6 + k * 6, 0); g.bezierCurveTo(i * 32 + 9 + k * 6, 40, i * 32 + 3 + k * 6, 90, i * 32 + 7 + k * 6, H); g.stroke(); }
  }
}));
// 기와: 골이 세로로 난 짙은 회색 (한 장 = 골 4줄)
const tileTex = () => mat('xtile', () => canvasTex(64, 64, (g, W, H) => {
  for (let i = 0; i < 4; i++) {
    const gr = g.createLinearGradient(i * 16, 0, i * 16 + 16, 0);
    gr.addColorStop(0, '#3e434b'); gr.addColorStop(0.45, '#6a717b'); gr.addColorStop(1, '#3a3f46');
    g.fillStyle = gr; g.fillRect(i * 16, 0, 16, H);
  }
  g.fillStyle = 'rgba(0,0,0,.18)'; for (let y = 0; y < H; y += 16) g.fillRect(0, y, W, 2);
}));
// 단청 서까래 (처마 밑): 초록 바탕 + 붉은 줄
const raftTex = () => mat('xraft', () => canvasTex(64, 64, (g, W, H) => {
  g.fillStyle = '#2f7363'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 4; i++) { g.fillStyle = '#3b8a76'; g.fillRect(i * 16 + 3, 0, 10, H); g.fillStyle = '#a9452f'; g.fillRect(i * 16 + 7, 0, 2, H); }
  g.fillStyle = '#2a4f86'; g.fillRect(0, 0, W, 5); g.fillStyle = '#d9b44f'; g.fillRect(0, 5, W, 2);
}));
// 정자 천장: 우물 반자 (초록 칸 + 붉은 테 + 가운데 연꽃 무늬)
const ceilTex = () => mat('xceil', () => canvasTex(64, 64, (g, W) => {
  g.fillStyle = '#a9452f'; g.fillRect(0, 0, W, W);
  g.fillStyle = '#2f7363'; g.fillRect(4, 4, W - 8, W - 8);
  g.strokeStyle = '#d9b44f'; g.lineWidth = 2; g.strokeRect(8, 8, W - 16, W - 16);
  for (const [r, c] of [[14, '#f4f0e6'], [10, '#e8799f'], [5, '#ffd84a']]) { g.fillStyle = c; g.beginPath(); g.arc(W / 2, W / 2, r, 0, Math.PI * 2); g.fill(); }
}));
// 꽃잎 한 장 (떨어지는 꽃잎 점에 씀)
const petalTex = () => mat('xpetal', () => {
  const t = canvasTex(32, 32, (g) => {
    g.translate(16, 16); g.rotate(-0.5);
    const gr = g.createRadialGradient(0, 2, 1, 0, 0, 13);
    gr.addColorStop(0, '#fff3f7'); gr.addColorStop(1, '#f6a9c2');
    g.fillStyle = gr; g.beginPath();
    g.moveTo(0, -12); g.bezierCurveTo(10, -8, 9, 8, 0, 12); g.bezierCurveTo(-9, 8, -10, -8, 0, -12); g.fill();
    g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.moveTo(-3, -13); g.lineTo(0, -8); g.lineTo(3, -13); g.fill();
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
});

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

// ---------- 지붕 ----------
// n각 모임지붕(가운데로 모이는 지붕). 처마 쪽은 완만하고 위로 갈수록 가팔라지고, 모서리 끝이 살짝 들림.
// sx·sz로 납작하게 늘이면 네모 지붕(문, 전각)이 됨. 처마 높이 y=0, 꼭대기 y=H.
function roofGeo(n, R, H, up, phase, sx = 1, sz = 1, under = false) {
  const seg = n * 8, rings = 7, pos = [], uv = [], idx = [];
  const per = (Math.PI * 2) / n;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    for (let j = 0; j <= seg; j++) {
      const th = phase + (j / seg) * Math.PI * 2;
      const a = ((th - phase) % per + per) % per;
      const k = Math.cos(Math.PI / n) / Math.cos(a - Math.PI / n); // 다각형 둘레까지의 거리 (모서리 1)
      const corner = 1 - Math.abs(a - Math.PI / n) / (Math.PI / n); // 모서리 1, 변 가운데 0
      const rr = R * (1 - t) * k;
      let y = H * Math.pow(t, 1.7) + up * Math.pow(corner, 4) * Math.pow(1 - t, 2.2);
      if (under) y -= 0.08;
      pos.push(Math.cos(th) * rr * sx, y, Math.sin(th) * rr * sz);
      uv.push((j / seg) * n * 7, t * 4);
    }
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
    const a = i * (seg + 1) + j, b = a + seg + 1;
    if (under) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}
// 처마 끝(지붕 둘레를 따라 아래로 내린 띠) + 용마루(모서리 선을 따라 흰 줄)
function roofTrim(group, n, R, H, up, phase, sx, sz, ridge) {
  const seg = n * 8, pos = [], idx = [];
  const per = (Math.PI * 2) / n;
  const at = (th, t) => {
    const a = ((th - phase) % per + per) % per;
    const k = Math.cos(Math.PI / n) / Math.cos(a - Math.PI / n), corner = 1 - Math.abs(a - Math.PI / n) / (Math.PI / n);
    const rr = R * (1 - t) * k;
    return [Math.cos(th) * rr * sx, H * Math.pow(t, 1.7) + up * Math.pow(corner, 4) * Math.pow(1 - t, 2.2), Math.sin(th) * rr * sz];
  };
  for (let j = 0; j <= seg; j++) { const p = at(phase + (j / seg) * Math.PI * 2, 0); pos.push(p[0], p[1], p[2], p[0], p[1] - 0.16, p[2]); }
  for (let j = 0; j < seg; j++) { const a = j * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); fg.setIndex(idx); fg.computeVertexNormals();
  group.add(new THREE.Mesh(fg, mat('fascia', () => new THREE.MeshLambertMaterial({ color: '#2b2f35', side: THREE.DoubleSide }))));
  if (!ridge) return;
  const white = lam('#e9e4da');
  for (let c = 0; c < n; c++) {
    const th = phase + c * per;
    let prev = at(th, 0);
    for (let s = 1; s <= 6; s++) {
      const p = at(th, s / 6 * 0.97), v = new THREE.Vector3(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
      const len = v.length();
      const m = mesh(new THREE.BoxGeometry(0.16, 0.14, len + 0.04), white, (p[0] + prev[0]) / 2, (p[1] + prev[1]) / 2 + 0.07, (p[2] + prev[2]) / 2);
      m.lookAt(m.position.clone().add(v));
      group.add(m); prev = p;
    }
  }
}
function makeRoof(n, R, H, up, phase, sx = 1, sz = 1, ridge = true) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(roofGeo(n, R, H, up, phase, sx, sz), texMat('tile', tileTex)));
  g.add(new THREE.Mesh(roofGeo(n, R, H, up, phase, sx, sz, true), texMat('raft', raftTex)));
  roofTrim(g, n, R, H, up, phase, sx, sz, ridge);
  const top = mesh(new THREE.CylinderGeometry(0.12, 0.22, 0.45, 8), lam('#3a3f46'), 0, H + 0.12, 0);
  const ball = mesh(new THREE.SphereGeometry(0.17, 10, 8), lam('#3a3f46'), 0, H + 0.45, 0);
  g.add(top, ball);
  return g;
}
// 담 위 기와지붕 (길이 L, 폭 Wd, 축 'x' 또는 'z'). 가운데 위 y=0이 담 꼭대기.
function capRoof(L, Wd, axis) {
  const g = new THREE.Group();
  const tile = texMat('tile', tileTex), half = Wd / 2, h = Math.min(0.42, Wd * 0.38), sl = Math.hypot(half, h);
  const ang = Math.atan2(h, half);
  for (const s of [-1, 1]) {
    const geo = worldBox(L, 0.08, sl, 0.35);
    // 기와 골이 경사를 따라 내려가게: 위 면 UV를 돌림
    const uv = geo.attributes.uv, p = geo.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 0.3, p.getZ(i) / 0.5);
    const m = new THREE.Mesh(geo, tile);
    m.rotation.x = s * ang; m.position.set(0, h / 2 + 0.02, s * half / 2);
    g.add(m);
  }
  g.add(mesh(new THREE.BoxGeometry(L + 0.1, 0.09, 0.15), lam('#cbc6bc'), 0, h + 0.03, 0));
  g.add(mesh(new THREE.BoxGeometry(L, 0.1, Wd * 0.72), lam('#a23a2e'), 0, -0.02, 0));
  if (axis === 'z') g.rotation.y = Math.PI / 2;
  return g;
}

// ---------- 상자 모양 (충돌은 maps.json 상자 그대로, 그림만 예쁘게) ----------
// 돌려주는 것의 가운데가 상자 가운데 (game.js가 b.y0 + b.h/2 높이에 놓음)
export function box(b) {
  const k = b.kind, h = b.h, bot = -h / 2;
  if (k === 'post') { // 붉은 둥근 기둥 + 주춧돌 + 초록 머리
    const g = new THREE.Group();
    g.add(mesh(worldBox(0.56, 0.3, 0.56, 1), texMat('gran', graniteTex), 0, bot + 0.15, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.19, 0.22, h - 0.45, 10), lam('#a8382c'), 0, bot + 0.3 + (h - 0.45) / 2, 0));
    g.add(mesh(new THREE.BoxGeometry(0.42, 0.2, 0.42), lam('#2f7d6d'), 0, h / 2 - 0.1, 0));
    g.add(mesh(new THREE.BoxGeometry(0.46, 0.05, 0.46), lam('#e0b84f'), 0, h / 2 - 0.22, 0));
    return g;
  }
  if (k === 'lantern') { // 석등: 받침 · 기둥 · 불 켜진 화사석 · 지붕돌
    const g = new THREE.Group(), st = texMat('gran', graniteTex);
    g.add(mesh(worldBox(b.sx, 0.22, b.sz, 1), st, 0, bot + 0.11, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.12, 8), st, 0, bot + 0.28, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.5, 8), st, 0, bot + 0.59, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.34, 0.26, 0.1, 8), st, 0, bot + 0.89, 0));
    g.add(mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), basic('#ffd98a'), 0, bot + 1.09, 0));
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(mesh(new THREE.BoxGeometry(0.09, 0.34, 0.09), st, x * 0.18, bot + 1.09, z * 0.18));
    const roof = mesh(new THREE.ConeGeometry(0.5, 0.3, 8), st, 0, bot + 1.41, 0);
    roof.rotation.y = Math.PI / 8;
    g.add(roof, mesh(new THREE.SphereGeometry(0.08, 8, 6), st, 0, h / 2 + 0.05, 0));
    return g;
  }
  if (k === 'curb') { // 연못 둘레돌: 다듬은 화강암 토막
    const g = new THREE.Group(), along = b.sx >= b.sz ? 'x' : 'z', L = Math.max(b.sx, b.sz), T = Math.min(b.sx, b.sz);
    const n = Math.max(1, Math.round(L / 1.1)), seg = L / n, cols = ['#ffffff', '#ece7dd'];
    for (let i = 0; i < n; i++) {
      const c = -L / 2 + seg * (i + 0.5);
      const geo = along === 'x' ? worldBox(seg - 0.04, h, T, 1, c) : worldBox(T, h, seg - 0.04, 1, 0, 0, c);
      g.add(mesh(geo, texMat('gran', graniteTex, cols[i % 2]), along === 'x' ? c : 0, 0, along === 'x' ? 0 : c));
    }
    return g;
  }
  if (k === 'rail' || k === 'srail') { // 다리 난간: 붉은 나무(rail) 또는 돌(srail)
    const g = new THREE.Group(), along = b.sx >= b.sz ? 'x' : 'z', L = Math.max(b.sx, b.sz);
    const stone = k === 'srail', st = texMat('gran', graniteTex);
    const n = Math.max(2, Math.round(L / (stone ? 1.7 : 1.3))), seg = L / n;
    const put = (geo, m, c, y) => g.add(mesh(geo, m, along === 'x' ? c : 0, y, along === 'x' ? 0 : c));
    const bar = (len, t, hh) => (along === 'x' ? new THREE.BoxGeometry(len, hh, t) : new THREE.BoxGeometry(t, hh, len));
    for (let i = 0; i <= n; i++) {
      const c = -L / 2 + seg * i;
      if (stone) { put(new THREE.BoxGeometry(0.22, h - 0.1, 0.22), st, c, bot + (h - 0.1) / 2); put(new THREE.SphereGeometry(0.13, 6, 4), st, c, h / 2 - 0.02); }
      else { put(new THREE.BoxGeometry(0.15, h, 0.15), lam('#a8382c'), c, 0); put(new THREE.BoxGeometry(0.2, 0.08, 0.2), lam('#e0b84f'), c, h / 2 + 0.02); }
    }
    if (stone) {
      put(bar(L, 0.12, 0.5), st, 0, bot + 0.32);
      put(bar(L, 0.14, 0.1), st, 0, h / 2 - 0.2);
    } else {
      put(bar(L, 0.1, 0.1), lam('#8f2d24'), 0, h / 2 - 0.06);
      put(bar(L, 0.07, 0.07), lam('#8f2d24'), 0, bot + 0.5);
      put(bar(L, 0.07, 0.07), lam('#2f7d6d'), 0, bot + 0.12);
    }
    return g;
  }
  if (k === 'dam') { // 돌담 + 기와 지붕
    const g = new THREE.Group();
    g.add(mesh(worldBox(b.sx, h, b.sz, 2, b.x, b.y0 + h / 2, b.z), texMat('stone', stoneTex)));
    const along = b.sx >= b.sz ? 'x' : 'z';
    const cap = capRoof(Math.max(b.sx, b.sz) + 0.3, Math.min(b.sx, b.sz) + 0.55, along);
    cap.position.y = h / 2; g.add(cap);
    return g;
  }
  if (k === 'planter') { // 돌 화분 + 철쭉
    const g = new THREE.Group(), ph = Math.min(0.75, h - 0.25);
    g.add(mesh(worldBox(b.sx, ph, b.sz, 1, b.x, 0, b.z), texMat('gran', graniteTex, '#e9e4da'), 0, bot + ph / 2, 0));
    const mound = mesh(new THREE.IcosahedronGeometry(1, 2), lam('#4f8f45', true), 0, bot + ph, 0);
    mound.scale.set(b.sx / 2 * 0.93, h - ph + 0.12, b.sz / 2 * 0.9);
    g.add(mound);
    addFlowers(g, 0, bot + ph, 0, b.sx / 2 * 0.93, h - ph + 0.12, b.sz / 2 * 0.9, Math.round(b.sx * b.sz * 11), b.x * 13 + b.z * 7, FLOWER, 1.2);
    return g;
  }
  if (k === 'stone') { // 정원석: 울퉁불퉁한 바위
    const geo = new THREE.DodecahedronGeometry(1, 1), p = geo.attributes.position, r = rnd(b.x * 101 + b.z * 37 + 5);
    const jit = new Map();
    for (let i = 0; i < p.count; i++) {
      const key = p.getX(i).toFixed(3) + p.getY(i).toFixed(3) + p.getZ(i).toFixed(3);
      if (!jit.has(key)) jit.set(key, 0.82 + r() * 0.3);
      const s = jit.get(key);
      p.setXYZ(i, p.getX(i) * s, Math.max(-1, p.getY(i) * s), p.getZ(i) * s);
    }
    geo.computeVertexNormals();
    const m = mesh(geo, lam(['#8f8b84', '#9a958b', '#857f77'][Math.floor(r() * 3)], true), 0, 0, 0);
    m.scale.set(b.sx / 2 * 1.08, h / 2 * 1.05, b.sz / 2 * 1.08);
    m.rotation.y = r() * Math.PI;
    return m;
  }
  return null;
}

// 동그란 덩어리 윗면에 작은 꽃(납작한 원반, 바깥쪽만 보임)을 뿌림
const FLOWER = ['#e0418f', '#f27ab4', '#f9b8d6', '#ffffff', '#e0418f', '#f27ab4'];
let flowerGeo = null;
function addFlowers(group, cx, cy, cz, ax, ay, az, count, seed, colors = FLOWER, size = 1) {
  const r = rnd(seed * 7 + 3);
  if (!flowerGeo || !cache.has('fgeo')) { flowerGeo = new THREE.CircleGeometry(0.075, 5); cache.set('fgeo', flowerGeo); }
  const n = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const phi = r() * Math.PI * 2, th = Math.acos(1 - r() * 0.95); // 윗쪽 위주
    n.set(Math.cos(phi) * Math.sin(th), Math.cos(th), Math.sin(phi) * Math.sin(th));
    p.set(cx + n.x * ax * 1.02, cy + n.y * ay * 1.02, cz + n.z * az * 1.02);
    const m = new THREE.Mesh(flowerGeo.clone(), glow(colors[Math.floor(r() * colors.length)], 0.22, false));
    m.position.copy(p);
    m.lookAt(p.x + n.x / ax, p.y + n.y / ay, p.z + n.z / az);
    m.scale.setScalar((0.8 + r() * 0.7) * size);
    group.add(m);
  }
}
// 덤불(철쭉): game.js가 만든 덤불 위에 꽃
export function bushFlowers(world, b, bi) {
  const g = new THREE.Group();
  addFlowers(g, b.x, 1.1, b.z, b.r * 0.97, b.r * 0.92, b.r * 0.97, Math.round(b.r * b.r * 20), bi * 31 + 11, FLOWER, 1.6);
  world.add(g);
}

// ---------- 나무 ----------
const PINK = ['#f7b8ca', '#f4a6bd', '#fbcfdc', '#f9c2d2', '#ffe1ea', '#ee97b2'];
// 벚나무: 굵은 가지 몇 개 + 분홍 꽃구름. s: 크기 배율, trunk: 줄기도 그림(바깥 풍경용)
function blossomTree(x, z, seed, s = 1, trunk = false, cheap = false) {
  const g = new THREE.Group(), r = rnd(seed), bark = lam('#6b4637');
  const ball = (rad) => (cheap ? new THREE.DodecahedronGeometry(rad, 0) : new THREE.IcosahedronGeometry(rad, 1)); // 담 너머 나무는 조각을 줄임
  g.position.set(x, 0, z);
  if (trunk) g.add(mesh(new THREE.CylinderGeometry(0.3 * s, 0.4 * s, 2.6 * s, 8), bark, 0, 1.3 * s, 0));
  const blobs = cheap ? 5 + Math.floor(r() * 2) : 6 + Math.floor(r() * 3);
  for (let i = 0; i < blobs; i++) {
    const a = (i / blobs) * Math.PI * 2 + r() * 0.6, d = (i === 0 ? 0 : 1.1 + r() * 0.9) * s;
    const bx = Math.cos(a) * d, bz = Math.sin(a) * d, by = (3.3 + r() * 1.3 - (d / s) * 0.25) * s;
    // 가지: 줄기 꼭대기에서 꽃구름 아래로
    if (i > 0 && i % 2 === 1) {
      const from = new THREE.Vector3(0, 2.3 * s, 0), to = new THREE.Vector3(bx * 0.8, by - 0.6 * s, bz * 0.8), v = to.clone().sub(from);
      const br = mesh(new THREE.CylinderGeometry(0.08 * s, 0.15 * s, v.length(), 6), bark);
      br.position.copy(from).addScaledVector(v, 0.5);
      br.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize());
      g.add(br);
    }
    const rad = (i === 0 ? 1.55 : 1.0 + r() * 0.55) * s;
    const m = mesh(ball(rad), glow(PINK[Math.floor(r() * PINK.length)]), bx, by, bz);
    m.scale.y = 0.82; m.rotation.set(r() * 3, r() * 3, 0);
    g.add(m);
  }
  // 위쪽 밝은 꽃송이 몇 개 (볕 받는 쪽)
  for (let i = 0; i < (cheap ? 1 : 3); i++) {
    const a = r() * Math.PI * 2, d = r() * 1.2 * s;
    g.add(mesh(new THREE.IcosahedronGeometry((0.55 + r() * 0.3) * s, 0), glow('#ffeef3', 0.2), Math.cos(a) * d, (4.6 + r() * 0.4) * s, Math.sin(a) * d));
  }
  return g;
}
// 소나무: 굽은 붉은 줄기 + 층층이 납작한 솔잎 구름
function pineTree(x, z, seed, s = 1, trunk = true) {
  const g = new THREE.Group(), r = rnd(seed), bark = lam('#8a5a3c');
  g.position.set(x, 0, z);
  let p = new THREE.Vector3(0, 0, 0), lean = r() * Math.PI * 2;
  const pts = [p.clone()];
  for (let i = 0; i < 4; i++) { p = p.clone().add(new THREE.Vector3(Math.cos(lean) * 0.45 * s, 1.35 * s, Math.sin(lean) * 0.45 * s)); lean += (r() - 0.5) * 1.6; pts.push(p); }
  for (let i = 1; i < pts.length; i++) {
    if (i === 1 && !trunk) continue;
    const v = pts[i].clone().sub(pts[i - 1]);
    const m = mesh(new THREE.CylinderGeometry(0.2 * s * (1 - i * 0.12), 0.27 * s * (1 - (i - 1) * 0.12), v.length() + 0.1, 7), bark);
    m.position.copy(pts[i - 1]).addScaledVector(v, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize());
    g.add(m);
  }
  const greens = ['#2f6b3a', '#3a7a45', '#2a5f35'];
  for (let i = 0; i < 6; i++) {
    const base = pts[2 + Math.min(2, Math.floor(i / 2))], a = r() * Math.PI * 2, d = (0.5 + r() * 1.3) * s;
    const m = mesh(new THREE.IcosahedronGeometry((1.0 + r() * 0.5) * s, 1), lam(greens[i % 3], true), base.x + Math.cos(a) * d, base.y + (r() * 0.6 - 0.1) * s, base.z + Math.sin(a) * d);
    m.scale.y = 0.38; g.add(m);
  }
  return g;
}
export function tree(t, i) { return t.k === 'pine' ? pineTree(t.x, t.z, t.x * 17 + t.z * 29 + i) : blossomTree(t.x, t.z, t.x * 13 + t.z * 31 + i, 1, false, LITE); }

// ---------- 바닥 그림 ----------
// game.js groundPiece가 만든 캔버스에 그림 (S: 1m당 픽셀, x0~x1: 이 조각의 x 범위)
export function paintGround(g, map, x0, x1, S) {
  const W = g.canvas.width, H = g.canvas.height, hd = map.d / 2;
  const X = (x) => (x - x0) * S, Z = (z) => (z + hd) * S;
  const r = rnd(4242 + Math.round(x0 * 10));
  const deco = map.deco || [];
  // 1) 잔디: 연두 바탕 + 밝고 어두운 얼룩
  g.fillStyle = '#a6cf86'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 520; i++) {
    g.fillStyle = r() > 0.5 ? 'rgba(122,176,96,.45)' : 'rgba(196,226,150,.45)';
    g.beginPath(); g.ellipse(r() * W, r() * H, (0.4 + r() * 1.8) * S, (0.3 + r() * 1.2) * S, r() * 3, 0, Math.PI * 2); g.fill();
  }
  // 2) 담 밑 꽃밭 띠 (흙 + 들꽃)
  const bed = 1.1;
  g.fillStyle = '#8a6a4f';
  g.fillRect(0, 0, W, bed * S); g.fillRect(0, H - bed * S, W, bed * S);
  if (x0 <= -map.w / 2 + 0.01) g.fillRect(0, 0, bed * S, H);
  if (x1 >= map.w / 2 - 0.01) g.fillRect(W - bed * S, 0, bed * S, H);
  const fl = ['#ffd84a', '#ffffff', '#b88cff', '#ff8fb8', '#ffb44a', '#8fc8ff'];
  const dots = (x, y, w, h, n) => { for (let i = 0; i < n; i++) { g.fillStyle = i % 4 === 0 ? '#5e9a4a' : fl[Math.floor(r() * fl.length)]; g.beginPath(); g.arc(x + r() * w, y + r() * h, (0.07 + r() * 0.08) * S, 0, Math.PI * 2); g.fill(); } };
  dots(0, 0, W, bed * S, (x1 - x0) * 14); dots(0, H - bed * S, W, bed * S, (x1 - x0) * 14);
  if (x0 <= -map.w / 2 + 0.01) dots(0, 0, bed * S, H, map.d * 14);
  if (x1 >= map.w / 2 - 0.01) dots(W - bed * S, 0, bed * S, H, map.d * 14);
  // 3) 길: 마당 모래(yard) → 연못 둘레 산책길(ring) → 돌길(slab)
  const slabs = (p, sw, sh) => {
    g.fillStyle = '#d9d2c2'; g.fillRect(X(p.x0), Z(p.z0), (p.x1 - p.x0) * S, (p.z1 - p.z0) * S);
    const rr = rnd(p.x0 * 11 + p.z0 * 7 + 99);
    for (let z = p.z0, row = 0; z < p.z1 - 0.01; z += sh, row++) {
      for (let x = p.x0 - (row % 2) * sw / 2; x < p.x1 - 0.01; x += sw) {
        const xa = Math.max(x, p.x0), xb = Math.min(x + sw, p.x1), zb = Math.min(z + sh, p.z1);
        const v = Math.floor(rr() * 3);
        g.fillStyle = ['#dfd8c8', '#d2cab8', '#e6e0d2'][v]; g.fillRect(X(xa) + 1, Z(z) + 1, (xb - xa) * S - 2, (zb - z) * S - 2);
      }
    }
  };
  for (const p of deco) {
    if (p.t !== 'path') continue;
    if (p.s === 'yard') {
      g.fillStyle = '#eadfc4'; g.fillRect(X(p.x0), Z(p.z0), (p.x1 - p.x0) * S, (p.z1 - p.z0) * S);
      for (let i = 0; i < (p.x1 - p.x0) * (p.z1 - p.z0) * 6; i++) { g.fillStyle = r() > 0.5 ? 'rgba(150,130,100,.25)' : 'rgba(255,255,255,.45)'; g.fillRect(X(p.x0 + r() * (p.x1 - p.x0)), Z(p.z0 + r() * (p.z1 - p.z0)), 2, 2); }
      g.strokeStyle = 'rgba(160,140,110,.5)'; g.lineWidth = 2; g.strokeRect(X(p.x0) + 1, Z(p.z0) + 1, (p.x1 - p.x0) * S - 2, (p.z1 - p.z0) * S - 2);
    } else if (p.s === 'ring') slabs(p, 1.0, 0.7);
  }
  for (const p of deco) if (p.t === 'path' && p.s === 'slab') {
    if (p.x1 - p.x0 >= p.z1 - p.z0) slabs(p, 1.1, (p.z1 - p.z0) / 3); else slabs(p, (p.x1 - p.x0) / 3, 1.1);
  }
  // 4) 섬: 고운 모래 + 갈퀴 자국, 정자 아래 팔각 돌바닥
  const pond = deco.find((p) => p.t === 'pond'), pav = deco.find((p) => p.t === 'pavilion');
  if (pond && pond.isle) {
    const I = pond.isle;
    g.fillStyle = '#ece3cf'; g.fillRect(X(I.x0), Z(I.z0), (I.x1 - I.x0) * S, (I.z1 - I.z0) * S);
    g.strokeStyle = 'rgba(170,150,120,.35)'; g.lineWidth = 1.5;
    for (let z = I.z0 + 0.3; z < I.z1; z += 0.35) { g.beginPath(); g.moveTo(X(I.x0), Z(z)); g.lineTo(X(I.x1), Z(z)); g.stroke(); }
  }
  if (pav) {
    const R = pav.r + 1.0, oct = (rad) => { g.beginPath(); for (let k = 0; k <= 8; k++) { const a = Math.PI / 8 + k * Math.PI / 4; const px = X(pav.x + Math.cos(a) * rad), pz = Z(pav.z + Math.sin(a) * rad); if (k) g.lineTo(px, pz); else g.moveTo(px, pz); } };
    oct(R); g.fillStyle = '#cfc8b8'; g.fill();
    oct(R); g.lineWidth = 0.25 * S; g.strokeStyle = '#a9a294'; g.stroke();
    g.strokeStyle = 'rgba(110,100,90,.35)'; g.lineWidth = 1.5;
    for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + k * Math.PI / 4; g.beginPath(); g.moveTo(X(pav.x), Z(pav.z)); g.lineTo(X(pav.x + Math.cos(a) * R), Z(pav.z + Math.sin(a) * R)); g.stroke(); }
    for (const rad of [R * 0.35, R * 0.7]) { oct(rad); g.stroke(); }
  }
  // 5) 그림자 (해가 +x +z 위쪽에 있어서 -x -z 쪽으로 살짝 밀림)
  const blob = (x, z, rx, rz, a) => {
    const gr = g.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), rx * S);
    gr.addColorStop(0, `rgba(40,50,30,${a})`); gr.addColorStop(0.6, `rgba(40,50,30,${a * 0.6})`); gr.addColorStop(1, 'rgba(40,50,30,0)');
    g.save(); g.translate(X(x), Z(z)); g.scale(1, rz / rx); g.translate(-X(x), -Z(z));
    g.fillStyle = gr; g.beginPath(); g.arc(X(x), Z(z), rx * S, 0, Math.PI * 2); g.fill(); g.restore();
  };
  for (const t of map.trees) blob(t.x - 0.7, t.z - 0.5, 2.9, 2.5, 0.24);
  for (const b of map.bushes) blob(b.x - 0.3, b.z - 0.2, b.r * 1.25, b.r * 1.15, 0.2);
  for (const b of map.boxes) {
    if (b.kind === 'lantern' || b.kind === 'stone' || b.kind === 'planter') blob(b.x - 0.25, b.z - 0.15, Math.max(b.sx, b.sz) * 0.85, Math.max(b.sx, b.sz) * 0.75, 0.2);
    else if (b.kind === 'dam') for (let k = 0; k < 3; k++) { g.fillStyle = 'rgba(40,50,30,.07)'; const e = 0.25 + k * 0.3; g.fillRect(X(b.x - b.sx / 2 - e - 0.4), Z(b.z - b.sz / 2 - e - 0.3), (b.sx + e * 2) * S, (b.sz + e * 2) * S); }
  }
  if (pav) blob(pav.x - 0.5, pav.z - 0.4, pav.r + 1.6, pav.r + 1.4, 0.22);
  // 6) 꽃잎: 벚나무 아래 수북이, 나머지는 드문드문
  const petal = (x, z) => { g.fillStyle = PINK[Math.floor(r() * PINK.length)]; g.beginPath(); g.ellipse(X(x), Z(z), (0.07 + r() * 0.07) * S, (0.05 + r() * 0.04) * S, r() * 3, 0, Math.PI * 2); g.fill(); };
  for (const t of map.trees) if (t.k !== 'pine') for (let i = 0; i < 170; i++) { const a = r() * Math.PI * 2, d = Math.pow(r(), 0.7) * 3.6; petal(t.x + Math.cos(a) * d, t.z + Math.sin(a) * d); }
  for (let i = 0; i < (x1 - x0) * map.d * 0.35; i++) petal(x0 + r() * (x1 - x0), -hd + r() * map.d);
  // 7) 다리 자리는 뚫음 (나무·돌 바닥판이 그 높이에 그대로 깔림 → 물감 자국도 보임)
  g.globalCompositeOperation = 'destination-out';
  for (const p of deco) if (p.t === 'bridge') g.fillRect(X(p.x0), Z(p.z0), (p.x1 - p.x0) * S, (p.z1 - p.z0) * S);
  g.globalCompositeOperation = 'source-over';
}

// ---------- 큰 장식 ----------
export function build(world, map, camera) {
  const deco = map.deco || [];
  const dyn = { water: [], koi: [], petals: null, sky: null, t: 0 };
  anim = dyn;
  const st = texMat('gran', graniteTex);

  // 연못: 물 아래 벽 · 바닥 · 물결 치는 물 · 연잎 · 잉어
  const pond = deco.find((p) => p.t === 'pond');
  if (pond) {
    const P = pond, I = pond.isle, depth = map.pitDepth || 1.3, WY = -0.42;
    const pw = P.x1 - P.x0, pd = P.z1 - P.z0, cx = (P.x0 + P.x1) / 2, cz = (P.z0 + P.z1) / 2;
    const wall = texMat('stoneD', stoneTex, '#8f8678');
    world.add(mesh(worldBox(pw + 0.4, depth, 0.2, 2), wall, cx, -depth / 2, P.z0 - 0.1));
    world.add(mesh(worldBox(pw + 0.4, depth, 0.2, 2), wall, cx, -depth / 2, P.z1 + 0.1));
    world.add(mesh(worldBox(0.2, depth, pd, 2), wall, P.x0 - 0.1, -depth / 2, cz));
    world.add(mesh(worldBox(0.2, depth, pd, 2), wall, P.x1 + 0.1, -depth / 2, cz));
    if (I) {
      const iw = I.x1 - I.x0, id = I.z1 - I.z0, ix = (I.x0 + I.x1) / 2, iz = (I.z0 + I.z1) / 2;
      world.add(mesh(worldBox(iw, depth, 0.2, 2), wall, ix, -depth / 2, I.z0 + 0.1));
      world.add(mesh(worldBox(iw, depth, 0.2, 2), wall, ix, -depth / 2, I.z1 - 0.1));
      world.add(mesh(worldBox(0.2, depth, id, 2), wall, I.x0 + 0.1, -depth / 2, iz));
      world.add(mesh(worldBox(0.2, depth, id, 2), wall, I.x1 - 0.1, -depth / 2, iz));
    }
    const bottom = mesh(new THREE.PlaneGeometry(pw, pd), lam('#3f6e5f'), cx, -depth + 0.02, cz);
    bottom.rotation.x = -Math.PI / 2; world.add(bottom);
    // 물: 깊은 청록 + 하늘이 비치는 비스듬한 쪽 + 반짝이는 물결 (안개도 적용)
    const wm = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uT: { value: 0 }, uDeep: { value: new THREE.Color('#2a7f86') }, uSky: { value: new THREE.Color('#bfe0f2') } }]),
      vertexShader: '#include <fog_pars_vertex>\nvarying vec3 vW;\nvoid main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}',
      fragmentShader: '#include <fog_pars_fragment>\nuniform float uT; uniform vec3 uDeep; uniform vec3 uSky; varying vec3 vW;\n' +
        'void main(){ vec3 v = normalize(cameraPosition - vW); float fr = pow(1.0 - clamp(v.y, 0.0, 1.0), 2.5);\n' +
        ' float w = sin(vW.x * 1.9 + uT * 1.3) * sin(vW.z * 1.6 - uT * 1.1) + 0.6 * sin((vW.x - vW.z) * 3.3 + uT * 2.1) + 0.35 * sin(vW.x * 6.1 + vW.z * 4.7 - uT * 2.9);\n' +
        ' vec3 col = mix(uDeep, uSky, 0.06 + 0.78 * fr) + vec3(1.0) * smoothstep(1.25, 1.75, w) * 0.2;\n' +
        ' gl_FragColor = vec4(col, 0.5 + 0.45 * fr);\n#include <colorspace_fragment>\n#include <fog_fragment>\n}',
      transparent: true, fog: true, depthWrite: false,
    });
    const water = mesh(new THREE.PlaneGeometry(pw, pd), wm, cx, WY, cz);
    water.rotation.x = -Math.PI / 2; water.userData.keep = true; water.renderOrder = 2;
    world.add(water); dyn.water.push(wm);
    // 연잎·연꽃: 섬과 다리를 피해서 물 위에
    const r = rnd(9001), pads = ['#4f9a55', '#5fae5c', '#47894d'];
    const isWater = (x, z, m) => (map.pools || []).some((q) => x > q.x0 + m && x < q.x1 - m && z > q.z0 + m && z < q.z1 - m);
    for (let i = 0, n = 0; i < 400 && n < 34; i++) {
      const x = P.x0 + r() * pw, z = P.z0 + r() * pd;
      if (!isWater(x, z, 0.8)) continue;
      n++;
      const rad = 0.32 + r() * 0.3, pad = mesh(new THREE.CircleGeometry(rad, 14, 0.35, Math.PI * 2 - 0.35), lam(pads[n % 3]), x, WY + 0.015 + n * 0.0004, z);
      pad.rotation.set(-Math.PI / 2, 0, r() * 6.28); world.add(pad);
      if (n % 4 === 0) { // 연꽃
        const fl = new THREE.Group(); fl.position.set(x + 0.1, WY + 0.05, z);
        for (let k = 0; k < 5; k++) {
          const ka = k * 1.2566;
          const pe = mesh(new THREE.SphereGeometry(0.07, 5, 3), lam(k % 2 ? '#f7a8c4' : '#fbd1e0'), Math.cos(ka) * 0.07, 0.06, Math.sin(ka) * 0.07);
          pe.scale.set(0.8, 2.0, 0.5); pe.rotation.set(Math.sin(ka) * 0.6, 0, -Math.cos(ka) * 0.6); fl.add(pe);
        }
        fl.add(mesh(new THREE.SphereGeometry(0.045, 5, 3), lam('#ffd84a'), 0, 0.08, 0));
        world.add(fl);
      }
    }
    if (!LITE) {
      // 잉어: 섬 둘레를 타원으로 천천히 돎 (다리 밑도 지나감). 몸통·무늬·꼬리를 각각 한 번에 그림(InstancedMesh)
      const kcol = [['#ff6410', '#ffffff'], ['#ffffff', '#e8321f'], ['#ffa21a', '#ffa21a'], ['#f4f0e6', '#1f1f1f'], ['#ff5a00', '#ffd7a0'], ['#e8321f', '#ffffff'], ['#ffc81a', '#ffffff']];
      const ax = I ? (I.x1 - I.x0) / 2 + (P.x1 - I.x1) / 2 : pw / 4, az = I ? (I.z1 - I.z0) / 2 + (P.z1 - I.z1) / 2 : pd / 4;
      const NK = kcol.length, white = new THREE.MeshLambertMaterial({ color: '#ffffff' });
      const bodyGeo = new THREE.SphereGeometry(0.5, 10, 6).scale(0.15, 0.1, 0.46);
      const spotGeo = new THREE.SphereGeometry(0.5, 8, 5).scale(0.12, 0.08, 0.22).translate(0, 0.025, 0.06);
      const tailGeo = new THREE.ConeGeometry(0.13, 0.26, 4).rotateX(-Math.PI / 2).scale(0.25, 1, 1).translate(0, 0, -0.12);
      const body = new THREE.InstancedMesh(bodyGeo, white, NK), spot = new THREE.InstancedMesh(spotGeo, white, NK), tail = new THREE.InstancedMesh(tailGeo, white, NK);
      for (const im of [body, spot, tail]) { im.userData.keep = true; im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); world.add(im); }
      const c3 = new THREE.Color();
      kcol.forEach((c, i) => {
        body.setColorAt(i, c3.set(c[0])); tail.setColorAt(i, c3.set(c[0])); spot.setColorAt(i, c3.set(c[1]));
        dyn.koi.push({ i, s: 1.25 + (i % 3) * 0.2, a: (i / NK) * Math.PI * 2, w: (0.07 + (i % 4) * 0.025) * (i % 2 ? -1 : 1), rx: ax + ((i % 3) - 1) * 0.9, rz: az + ((i % 3) - 1) * 0.8, y: WY - 0.13 - (i % 3) * 0.06, cx, cz, ph: i * 1.7 });
      });
      dyn.koiMesh = { body, spot, tail };
    }
  }

  // 다리 바닥판 (땅 높이와 같게: 위에서 쏘면 물감이 묻음) + 받침
  for (const p of deco) {
    if (p.t !== 'bridge') continue;
    const sx = p.x1 - p.x0, sz = p.z1 - p.z0, cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2, along = sx >= sz ? 'x' : 'z';
    const wood = p.s === 'wood';
    // 판자가 다니는 방향과 엇갈리게: 나무 무늬는 x 방향 줄이 기본이라 z로 가는 다리는 그대로, x로 가는 다리는 돌림
    const geo = worldBox(sx, 0.34, sz, 1);
    if (wood && along === 'x') { const uv = geo.attributes.uv, pp = geo.attributes.position; for (let i = 0; i < uv.count; i++) if (Math.abs(geo.attributes.normal.getY(i)) > 0.5) uv.setXY(i, pp.getX(i) / 1.0, pp.getZ(i)); }
    else if (wood) { const uv = geo.attributes.uv, pp = geo.attributes.position; for (let i = 0; i < uv.count; i++) if (Math.abs(geo.attributes.normal.getY(i)) > 0.5) uv.setXY(i, pp.getZ(i), pp.getX(i)); }
    world.add(mesh(geo, wood ? texMat('plank', plankTex) : st, cx, -0.17, cz));
    const len = along === 'x' ? sx : sz, wid = along === 'x' ? sz : sx;
    for (const s of [-1, 1]) { // 옆 테두리
      const fx = along === 'x' ? cx : cx + s * (wid / 2 + 0.04), fz = along === 'x' ? cz + s * (wid / 2 + 0.04) : cz;
      world.add(mesh(along === 'x' ? new THREE.BoxGeometry(len, 0.22, 0.1) : new THREE.BoxGeometry(0.1, 0.22, len), wood ? lam('#7a2e25') : st, fx, -0.2, fz));
    }
    for (const f of [0.33, 0.67]) { // 받침 기둥
      const c = -len / 2 + len * f;
      if (wood) for (const s of [-1, 1]) {
        const px = along === 'x' ? cx + c : cx + s * (wid / 2 - 0.3), pz = along === 'x' ? cz + s * (wid / 2 - 0.3) : cz + c;
        world.add(mesh(new THREE.CylinderGeometry(0.13, 0.15, 1.1, 8), lam('#5e3a26'), px, -0.85, pz));
      } else world.add(mesh(along === 'x' ? worldBox(0.7, 1.0, wid - 0.4, 1) : worldBox(wid - 0.4, 1.0, 0.7, 1), st, along === 'x' ? cx + c : cx, -0.84, along === 'x' ? cz : cz + c));
    }
  }

  // 팔각정: 돌 테두리 · 들보(단청) · 공포 · 기와지붕
  for (const p of deco) {
    if (p.t !== 'pavilion') continue;
    const g = new THREE.Group(); g.position.set(p.x, 0, p.z);
    const R = p.r, H = p.h, ch = 2 * R * Math.sin(Math.PI / 8);
    for (let k = 0; k < 8; k++) {
      const a = Math.PI / 8 + k * Math.PI / 4, b = a + Math.PI / 4, m = (a + b) / 2, mr = R * Math.cos(Math.PI / 8);
      const beam = (y, h, w, c) => { const o = mesh(new THREE.BoxGeometry(ch + 0.1, h, w), lam(c), Math.cos(m) * mr, y, Math.sin(m) * mr); o.rotation.y = -m + Math.PI / 2; g.add(o); };
      beam(H - 0.18, 0.3, 0.24, '#2f7d6d');
      beam(H - 0.38, 0.08, 0.26, '#c0452f');
      beam(H + 0.03, 0.14, 0.3, '#284f8f');
      // 기둥 머리 위 공포(받침 나무)
      const br = mesh(new THREE.BoxGeometry(0.5, 0.22, 0.5), lam('#d4733a'), Math.cos(a) * R, H + 0.16, Math.sin(a) * R); br.rotation.y = -a; g.add(br);
      // 바닥 테두리 돌 (팔각 둘레)
      const er = (R + 1.0) * Math.cos(Math.PI / 8), elen = 2 * (R + 1.0) * Math.sin(Math.PI / 8);
      const edge = mesh(worldBox(elen + 0.05, 0.1, 0.3, 1), st, Math.cos(m) * er, 0.03, Math.sin(m) * er); edge.rotation.y = -m + Math.PI / 2; g.add(edge);
    }
    const roof = makeRoof(8, R + 1.7, 2.3, 0.55, Math.PI / 8);
    roof.position.y = H + 0.25; g.add(roof);
    // 천장 (안에서 올려다보면 보이는 단청 판)
    const cg = new THREE.CircleGeometry(R + 0.1, 8), cuv = cg.attributes.uv;
    for (let i = 0; i < cuv.count; i++) cuv.setXY(i, cuv.getX(i) * (R + 0.1) * 2 / 0.9, cuv.getY(i) * (R + 0.1) * 2 / 0.9);
    const ceil = mesh(cg, texMat('ceil', ceilTex), 0, H + 0.12, 0);
    ceil.rotation.set(Math.PI / 2, 0, Math.PI / 8); g.add(ceil);
    world.add(g);
  }

  // 문: 기둥(상자) 위 들보 + 네모 기와지붕
  for (const p of deco) {
    if (p.t !== 'gate') continue;
    const g = new THREE.Group(); g.position.set(p.x, 0, p.z);
    g.add(mesh(new THREE.BoxGeometry(0.34, 0.3, p.w + 0.7), lam('#8f2d24'), 0, p.h - 0.35, 0));
    g.add(mesh(new THREE.BoxGeometry(0.36, 0.22, p.w + 0.5), lam('#2f7d6d'), 0, p.h - 0.08, 0));
    g.add(mesh(new THREE.BoxGeometry(0.4, 0.06, p.w + 0.5), lam('#e0b84f'), 0, p.h - 0.2, 0));
    // 현판
    g.add(mesh(new THREE.BoxGeometry(0.42, 0.5, 1.5), lam('#2b2f35'), 0, p.h - 0.75, 0));
    g.add(mesh(new THREE.BoxGeometry(0.44, 0.38, 1.3), lam('#e0b84f'), 0, p.h - 0.75, 0));
    g.add(mesh(new THREE.BoxGeometry(0.46, 0.3, 1.18), lam('#3a2c25'), 0, p.h - 0.75, 0));
    const R = 2.2, roof = makeRoof(4, R, 1.25, 0.35, Math.PI / 4, 1.55 / (R / Math.SQRT2), (p.w / 2 + 1.25) / (R / Math.SQRT2));
    roof.position.y = p.h + 0.05; g.add(roof);
    world.add(g);
  }

  // 바깥 담: 돌 받침 + 기와 얹은 담 지붕 (담 자체는 game.js가 만든 흰 담)
  {
    const T = 0.6, hw = map.w / 2, hd = map.d / 2, H = map.wallH, base = texMat('stone', stoneTex);
    const sides = [[0, -hd - T / 2, map.w + T * 2, 'x'], [0, hd + T / 2, map.w + T * 2, 'x'], [-hw - T / 2, 0, map.d + T * 2, 'z'], [hw + T / 2, 0, map.d + T * 2, 'z']];
    for (const [x, z, L, ax] of sides) {
      world.add(mesh(ax === 'x' ? worldBox(L, 0.95, T + 0.1, 2, x, 0, z) : worldBox(T + 0.1, 0.95, L, 2, x, 0, z), base, x, 0.475, z));
      const cap = capRoof(L + 0.4, T + 0.9, ax); cap.position.set(x, H, z); world.add(cap);
      // 담 위쪽 붉은 띠
      world.add(mesh(ax === 'x' ? new THREE.BoxGeometry(L, 0.14, T + 0.06) : new THREE.BoxGeometry(T + 0.06, 0.14, L), lam('#b5583f'), x, H - 0.35, z));
    }
  }

  // 담 너머 풍경: 큰 벚나무 줄, 전각 지붕, 먼 산 (가벼운 그래픽이면 뺌: 안개 색 하늘만 보임)
  if (!LITE) {
    const r = rnd(555), hw = map.w / 2, hd = map.d / 2;
    const ring = [];
    for (let x = -hw - 2; x <= hw + 2; x += 9) { ring.push([x + r() * 3, -hd - 4 - r() * 3]); ring.push([x + r() * 3, hd + 4 + r() * 3]); }
    for (let z = -hd + 4; z <= hd - 4; z += 9) { ring.push([-hw - 4 - r() * 3, z + r() * 3]); ring.push([hw + 4 + r() * 3, z + r() * 3]); }
    ring.forEach(([x, z], i) => world.add(i % 7 === 3 ? pineTree(x, z, i * 13 + 7, 1.5) : blossomTree(x, z, i * 19 + 3, 1.35 + r() * 0.35, true, true)));
    // 전각: 돌 기단 + 붉은 기둥 + 흰 벽 + 큰 지붕
    const hall = (x, z, w, d, s, rotY) => {
      const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY || 0;
      g.add(mesh(worldBox(w + 2, 1.2 * s, d + 2, 2), texMat('stone', stoneTex), 0, 0.6 * s, 0));
      g.add(mesh(new THREE.BoxGeometry(w - 1, 4 * s, d - 1), lam('#f1e7d4'), 0, 1.2 * s + 2 * s, 0));
      for (let i = 0; i <= 6; i++) for (const zz of [-d / 2 + 0.3, d / 2 - 0.3]) g.add(mesh(new THREE.CylinderGeometry(0.28 * s, 0.32 * s, 4.2 * s, 8), lam('#a8382c'), -w / 2 + 0.3 + (w - 0.6) * i / 6, 1.2 * s + 2.1 * s, zz));
      g.add(mesh(new THREE.BoxGeometry(w + 0.2, 0.7 * s, d + 0.2), lam('#2f7d6d'), 0, 5.4 * s + 0.35 * s, 0));
      const R = 6, roof = makeRoof(4, R, 3.6 * s, 1.0 * s, Math.PI / 4, (w / 2 + 2.6) / (R / Math.SQRT2), (d / 2 + 2.4) / (R / Math.SQRT2));
      roof.position.y = 6.1 * s; g.add(roof);
      world.add(g);
    };
    hall(-14, -hd - 26, 26, 10, 1.25);
    hall(hw + 30, 16, 20, 9, 1.1, Math.PI / 2);
    hall(-hw - 34, -12, 18, 8, 1.0, Math.PI / 2);
    hall(18, hd + 34, 22, 9, 1.1);
    // 먼 산: 낮은 다각뿔 (안개가 분홍빛으로 흐리게 함)
    const hills = ['#86a98f', '#93b59b', '#7f9f8a', '#9cbca6'];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + r() * 0.3, dist = 150 + r() * 50, rad = 38 + r() * 30;
      const m = mesh(new THREE.SphereGeometry(1, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2), lam(hills[i % 4], true), Math.cos(a) * dist, -1, Math.sin(a) * dist);
      m.scale.set(rad, 16 + r() * 22, rad * (0.7 + r() * 0.5)); m.rotation.y = r() * 3; world.add(m);
    }
  }

  // 하늘: 위는 맑은 파랑, 아래는 봄 안개 분홍 (안개 색과 이어짐), 해 쪽은 밝게. 카메라를 따라다님.
  // 가장 먼 깊이(z = w)에 두고 다른 것을 다 그린 뒤에 그림 → 건물 · 나무 · 땅에 가려진 곳은 하늘 색을 계산하지 않음
  // (예전엔 맨 먼저 화면 전체에 그리고 그 위를 다시 덮어 그려서, 화면의 대부분을 두 번 칠했음)
  {
    const sm = new THREE.ShaderMaterial({
      uniforms: { uTop: { value: new THREE.Color('#78b4ee') }, uMid: { value: new THREE.Color('#b9daf3') }, uHor: { value: new THREE.Color(map.skyHorizon || '#f7e4ea') }, uSun: { value: new THREE.Vector3(12, 24, 7).normalize() } },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; }',
      fragmentShader: 'uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uHor; uniform vec3 uSun; varying vec3 vD;\n' +
        'void main(){ float h = clamp(vD.y, 0.0, 1.0); vec3 c = mix(uHor, uMid, smoothstep(0.0, 0.22, h)); c = mix(c, uTop, smoothstep(0.2, 0.75, h));\n' +
        ' float s = max(dot(normalize(vD), uSun), 0.0); c += vec3(1.0, 0.92, 0.8) * (pow(s, 40.0) * 0.5 + pow(s, 6.0) * 0.12);\n' +
        ' gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n}',
      side: THREE.BackSide, depthWrite: false, fog: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(230, 24, 14), sm);
    sky.userData.keep = true; sky.renderOrder = 10; sky.frustumCulled = false;
    world.add(sky); dyn.sky = sky;
  }

  // 흩날리는 꽃잎: 카메라 둘레 상자 안에서 천천히 떨어지고, 바닥에 닿으면 위로 돌아감 (가벼운 그래픽이면 뺌)
  if (!LITE) {
    const N = 240, pos = new Float32Array(N * 3), r = rnd(321), sp = [];
    for (let i = 0; i < N; i++) { pos[i * 3] = (r() - 0.5) * 44; pos[i * 3 + 1] = r() * 9; pos[i * 3 + 2] = (r() - 0.5) * 44; sp.push(0.45 + r() * 0.5, r() * 6.28); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pm = new THREE.PointsMaterial({ size: 0.17, map: petalTex(), transparent: true, alphaTest: 0.35, depthWrite: false, color: '#ffffff' });
    const pts = new THREE.Points(geo, pm); pts.userData.keep = true; pts.frustumCulled = false;
    world.add(pts); dyn.petals = { pts, pos, sp, N, ox: camera.position.x, oz: camera.position.z };
  }
}

// 매 화면: 물결, 잉어, 꽃잎, 하늘 위치
const _m4 = new THREE.Matrix4(), _m5 = new THREE.Matrix4(), _tm = new THREE.Matrix4(), _q = new THREE.Quaternion(), _tq = new THREE.Quaternion();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0), _tailAt = new THREE.Vector3(0, 0, -0.22);
export function tick(dt, camera) {
  const a = anim; if (!a) return;
  a.t += dt;
  for (const m of a.water) m.uniforms.uT.value = a.t;
  if (a.koiMesh) {
    const { body, spot, tail } = a.koiMesh, m = _m4, q = _q, tq = _tq, p = _p, sc = _s, tm = _tm;
    for (const k of a.koi) {
      k.a += k.w * dt;
      const wob = Math.sin(a.t * 0.4 + k.ph) * 0.5;
      const x = k.cx + Math.cos(k.a) * (k.rx + wob), z = k.cz + Math.sin(k.a) * (k.rz + wob * 0.8);
      const dx = -Math.sin(k.a) * k.w, dz = Math.cos(k.a) * k.w;
      p.set(x, k.y + Math.sin(a.t * 1.3 + k.ph) * 0.03, z); q.setFromAxisAngle(_up, Math.atan2(dx, dz)); sc.setScalar(k.s);
      m.compose(p, q, sc);
      body.setMatrixAt(k.i, m); spot.setMatrixAt(k.i, m);
      // 꼬리: 몸 뒤쪽(z −0.22)을 축으로 좌우로 흔듦
      tq.setFromAxisAngle(_up, Math.sin(a.t * 7 + k.ph) * 0.45);
      tm.compose(_tailAt, tq, _one); tail.setMatrixAt(k.i, _m5.multiplyMatrices(m, tm));
    }
    body.instanceMatrix.needsUpdate = spot.instanceMatrix.needsUpdate = tail.instanceMatrix.needsUpdate = true;
  }
  if (a.sky) a.sky.position.copy(camera.position);
  const P = a.petals;
  if (P) {
    const { pos, sp, N } = P, cx = camera.position.x, cz = camera.position.z, H = 22;
    for (let i = 0; i < N; i++) {
      const j = i * 3;
      pos[j + 1] -= sp[i * 2] * dt;
      pos[j] += (Math.sin(a.t * 0.9 + sp[i * 2 + 1]) * 0.35 + 0.18) * dt;
      pos[j + 2] += Math.cos(a.t * 0.7 + sp[i * 2 + 1]) * 0.25 * dt;
      if (pos[j + 1] < 0.02) pos[j + 1] = 8 + Math.random() * 2;
      // 카메라에서 멀어진 꽃잎은 반대편으로 (늘 내 둘레에 날림)
      if (pos[j] - cx > H) pos[j] -= H * 2; else if (pos[j] - cx < -H) pos[j] += H * 2;
      if (pos[j + 2] - cz > H) pos[j + 2] -= H * 2; else if (pos[j + 2] - cz < -H) pos[j + 2] += H * 2;
    }
    P.pts.geometry.attributes.position.needsUpdate = true;
  }
}
