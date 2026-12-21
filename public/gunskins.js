// 기본 총 스킨 — 등급마다 하나씩 (RPG·머신건에는 적용하지 않음)
// makeSkinGun(skin, tint): skin = 'default' | '브론즈' | '실버' | '골드' | '플래티넘' | '다이아' | '마스터'
//   tint = 탄창(호퍼) 색. 팀전에서는 팀 색이라 스킨을 바꿔도 아군/적 구분이 그대로 됨.
import * as THREE from './vendor/three.module.min.js';

export const SKINS = ['default', '브론즈', '실버', '골드', '플래티넘', '다이아', '마스터', '퀀텀'];
export const SKIN_LABEL = { default: '기본', 브론즈: '브론즈', 실버: '실버', 골드: '골드', 플래티넘: '플래티넘', 다이아: '다이아', 마스터: '마스터', 퀀텀: '퀀텀 (스페셜)' };

const phong = (color, o = {}) => new THREE.MeshPhongMaterial(Object.assign({ color, shininess: 60, specular: 0x444444 }, o));
const glow = (color, k = 1) => new THREE.MeshBasicMaterial({ color, transparent: k < 1, opacity: k });

function box(sx, sy, sz, mat, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); m.position.set(x, y, z); return m; }
function cyl(r, len, mat, z, y = 0.02, seg = 12) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat); m.rotation.x = Math.PI / 2; m.position.set(0, y, z); return m; }

const LOOK = {
  default: { body: '#23252f', barrel: '#23252f', grip: '#23252f', shine: 20 },
  브론즈: { body: '#a8602e', barrel: '#5a3014', grip: '#3b2412', trim: '#e3a06a', shine: 70 },
  실버: { body: '#c3cad6', barrel: '#6c7586', grip: '#2a2e38', trim: '#ffffff', shine: 110 },
  골드: { body: '#f2b51a', barrel: '#c98a00', grip: '#2a1d08', trim: '#fff0a0', shine: 140 },
  플래티넘: { body: '#e9f3f1', barrel: '#9fb3b0', grip: '#24303a', trim: '#2fe6c4', shine: 150, glow: '#2fe6c4' },
  다이아: { body: '#4f7dff', barrel: '#2a3f9e', grip: '#141c4a', trim: '#d6e4ff', shine: 160, glow: '#7fb0ff' },
  마스터: { body: '#2b1145', barrel: '#d9a21a', grip: '#16091f', trim: '#ffd25a', shine: 150, glow: '#c26bff' },
  퀀텀: { body: '#0d1f4d', barrel: '#1b2f66', grip: '#081436', trim: '#c9d6ff', shine: 160, glow: '#3fd8ff' },
};

export function makeSkinGun(skin, tint) {
  const L = LOOK[skin] || LOOK.default;
  const g = new THREE.Group();
  const spec = skin === 'default' ? 0x222222 : 0xffffff;
  const bodyM = phong(L.body, { shininess: L.shine, specular: spec });
  const barM = phong(L.barrel, { shininess: L.shine, specular: spec });
  const gripM = phong(L.grip, { shininess: 20 });
  const trimM = L.trim ? phong(L.trim, { shininess: 160, specular: 0xffffff }) : null;
  const tintM = new THREE.MeshLambertMaterial({ color: tint || '#ffffff' });
  // 기본 모양 (모든 스킨이 같은 크기 — 맞는 범위와 시야는 똑같음)
  const body = box(0.09, 0.12, 0.42, bodyM);
  const barrel = cyl(0.022, 0.34, barM, -0.36);
  const grip = box(0.07, 0.17, 0.08, gripM, 0, -0.13, 0.1); grip.rotation.x = 0.25;
  g.add(body, barrel, grip);
  const spin = []; // 돌아가는 부품 (매 프레임 tick에서 회전)
  // 페인트통: 기본 총은 둥근 통(내 색), 스킨은 각자 다른 모양
  if (skin === 'default') {
    const hopper = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), tintM);
    hopper.scale.set(1, 0.85, 1.35); hopper.position.set(0, 0.14, 0.02); g.add(hopper);
  } else makeHopper(skin, L, g, tintM, spin);
  const side = (fn) => { fn(1); fn(-1); };

  if (skin === '브론즈') { // 리벳 박힌 구리
    side((s) => { for (const z of [-0.14, 0, 0.14]) { const r = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), trimM); r.position.set(s * 0.047, 0.035, z); g.add(r); } });
    g.add(box(0.094, 0.018, 0.42, phong('#7a4520', { shininess: 40 }), 0, -0.045, 0));
  }
  if (skin === '실버') { // 은색 + 위쪽 레일 + 옆 홈
    g.add(box(0.05, 0.016, 0.36, trimM, 0, 0.068, -0.02));
    side((s) => g.add(box(0.004, 0.02, 0.34, phong('#4a5262'), s * 0.046, 0.0, 0)));
    g.add(cyl(0.03, 0.05, trimM, -0.52));
  }
  if (skin === '골드') { // 광택 금 + 고리 + 총구
    for (const z of [-0.28, -0.4]) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.007, 8, 18), trimM); t.position.set(0, 0.02, z); g.add(t); }
    g.add(cyl(0.034, 0.06, trimM, -0.55));
    side((s) => g.add(box(0.004, 0.03, 0.3, trimM, s * 0.046, 0.01, -0.02)));
    g.add(box(0.075, 0.012, 0.09, trimM, 0, -0.05, 0.1));
  }
  if (skin === '플래티넘') { // 흰 세라믹 + 민트 빛 줄
    side((s) => g.add(box(0.004, 0.014, 0.38, glow(L.glow), s * 0.047, 0.015, 0)));
    g.add(box(0.05, 0.016, 0.36, phong('#cfd8d6', { shininess: 160, specular: 0xffffff }), 0, 0.068, -0.02));
    g.add(cyl(0.032, 0.05, phong('#ffffff', { shininess: 180, specular: 0xffffff }), -0.53));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 8, 20), glow(L.glow)); ring.position.set(0, 0.02, -0.555); g.add(ring);
  }
  if (skin === '다이아') { // 파란 보석 + 수정 덮개
    side((s) => { for (const z of [-0.12, 0.02, 0.15]) { const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.02), phong('#e6efff', { shininess: 200, specular: 0xffffff, emissive: '#3a5cff', emissiveIntensity: 0.35 })); gem.position.set(s * 0.05, 0.02, z); gem.scale.set(0.6, 1, 1); g.add(gem); } });
    const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.24, 6), new THREE.MeshPhongMaterial({ color: '#9cc0ff', transparent: true, opacity: 0.45, shininess: 200, specular: 0xffffff, emissive: '#3a5cff', emissiveIntensity: 0.3 }));
    shroud.rotation.x = Math.PI / 2; shroud.position.set(0, 0.02, -0.38); g.add(shroud);
    g.add(box(0.05, 0.014, 0.36, trimM, 0, 0.067, -0.02));
    const tip = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.007, 8, 20), glow(L.glow)); tip.position.set(0, 0.02, -0.535); g.add(tip);
  }
  if (skin === '마스터') { // 검보라 + 금 장식 + 보라 빛
    side((s) => {
      g.add(box(0.004, 0.012, 0.4, glow(L.glow), s * 0.047, 0.02, 0));
      g.add(box(0.006, 0.006, 0.42, trimM, s * 0.046, 0.058, 0));
      g.add(box(0.006, 0.006, 0.42, trimM, s * 0.046, -0.058, 0));
      const fin = box(0.006, 0.07, 0.09, trimM, s * 0.05, 0.04, 0.17); fin.rotation.x = -0.5; g.add(fin);
    });
    g.add(cyl(0.036, 0.07, trimM, -0.55));
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; const c = new THREE.Mesh(new THREE.ConeGeometry(0.009, 0.035, 6), trimM); c.rotation.x = -Math.PI / 2; c.position.set(Math.cos(a) * 0.03, 0.02 + Math.sin(a) * 0.03, -0.6); g.add(c); }
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.026), phong('#e3b3ff', { shininess: 200, specular: 0xffffff, emissive: '#9b3bff', emissiveIntensity: 0.5 })); gem.position.set(0, 0.075, -0.16); g.add(gem);
  }
  if (skin === '퀀텀') { // 스페셜: 회로가 빛나는 남색 몸체 + 코일 총열
    const cyan = glow(L.glow);
    side((s) => {
      // 회로 선: 꺾이는 빛줄과 단자
      g.add(box(0.004, 0.006, 0.2, cyan, s * 0.047, 0.03, -0.08));
      g.add(box(0.004, 0.04, 0.006, cyan, s * 0.047, 0.01, 0.02));
      g.add(box(0.004, 0.006, 0.14, cyan, s * 0.047, -0.01, 0.09));
      for (const [y, z] of [[0.03, -0.18], [-0.01, 0.16], [0.03, 0.02]]) { const d = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.006, 10), cyan); d.rotation.z = Math.PI / 2; d.position.set(s * 0.048, y, z); g.add(d); }
    });
    for (let i = 0; i < 5; i++) { const c = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 6, 6), i % 2 ? trimM : cyan); c.position.set(0, 0.02, -0.25 - i * 0.055); c.rotation.z = Math.PI / 6; g.add(c); }
    const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.03, 0.05, 6), phong('#c9d6ff', { shininess: 200, specular: 0xffffff }));
    muzzle.rotation.x = Math.PI / 2; muzzle.position.set(0, 0.02, -0.55); g.add(muzzle);
    const core = new THREE.Mesh(new THREE.CircleGeometry(0.022, 6), cyan); core.position.set(0, 0.02, -0.576); core.rotation.y = Math.PI; g.add(core);
    g.add(box(0.05, 0.014, 0.3, trimM, 0, 0.067, -0.05));
  }
  g.userData.tint = tintM;
  g.userData.skin = skin;
  g.userData.tick = (t) => { for (const [m, ax, sp] of spin) m.rotation[ax] = t * sp; };
  return g;
}

// 스킨별 페인트통
function makeHopper(skin, L, g, tintM, spin) {
  const at = (m, x, y, z) => { m.position.set(x, y, z); g.add(m); return m; };
  const P = (c, o) => phong(c, Object.assign({ shininess: 160, specular: 0xffffff }, o || {}));
  if (skin === '브론즈') { // 리벳 박힌 구리 통
    const c = at(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.08, 0.17, 16), P('#b8692f', { shininess: 70 })), 0, 0.15, 0.02);
    for (const y of [0.09, 0.2]) at(new THREE.Mesh(new THREE.TorusGeometry(0.079, 0.008, 6, 20), P('#6b3514')), 0, y, 0.02).rotation.x = Math.PI / 2;
    at(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.03, 12), P('#e3a06a')), 0, 0.245, 0.02);
    at(new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.06, 0.004), tintM), 0, 0.15, 0.1);
  }
  if (skin === '실버') { // 매끈한 은색 캡슐 + 페인트가 보이는 창
    const c = at(new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.16, 6, 16), P('#dfe5ee')), 0, 0.14, 0.0); c.rotation.x = Math.PI / 2;
    const w = at(new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.12, 4, 12), tintM), 0, 0.172, 0.0); w.rotation.x = Math.PI / 2; w.scale.set(1, 1, 0.5);
    at(new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.03), P('#6c7586')), 0, 0.085, 0.0);
  }
  if (skin === '골드') { // 옆으로 누운 금 드럼 탄창
    const d = at(new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.11, 24), P('#f5c02a')), 0, 0.15, 0.02); d.rotation.z = Math.PI / 2;
    for (const x of [-0.058, 0.058]) { const r = at(new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.01, 8, 28), P('#fff0a0')), x, 0.15, 0.02); r.rotation.y = Math.PI / 2; }
    const cap = at(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.122, 16), tintM), 0, 0.15, 0.02); cap.rotation.z = Math.PI / 2;
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; at(new THREE.Mesh(new THREE.SphereGeometry(0.009, 6, 4), P('#9a5c00')), 0.058, 0.15 + Math.sin(a) * 0.062, 0.02 + Math.cos(a) * 0.062); }
  }
  if (skin === '플래티넘') { // 유리 돔 안에 페인트볼이 보임
    const dome = at(new THREE.Mesh(new THREE.SphereGeometry(0.095, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhongMaterial({ color: '#dffcf6', transparent: true, opacity: 0.35, shininess: 220, specular: 0xffffff })), 0, 0.075, 0.02);
    dome.scale.set(1, 1.3, 1.25);
    at(new THREE.Mesh(new THREE.CylinderGeometry(0.096, 0.1, 0.02, 24), P('#e9f3f1')), 0, 0.075, 0.02).scale.set(1, 1, 1.25);
    at(new THREE.Mesh(new THREE.TorusGeometry(0.097, 0.006, 6, 30), glow(L.glow)), 0, 0.086, 0.02).rotation.x = Math.PI / 2;
    const balls = new THREE.Group(); at(balls, 0, 0.0, 0.02);
    for (let i = 0; i < 9; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), tintM); const a = i * 2.4; b.position.set(Math.cos(a) * 0.045 * (i % 3 ? 1 : 0.3), 0.1 + (i % 3) * 0.028, Math.sin(a) * 0.05); balls.add(b); }
  }
  if (skin === '다이아') { // 떠 있는 보석 + 안에 빛나는 핵
    const gem = at(new THREE.Mesh(new THREE.OctahedronGeometry(0.085), new THREE.MeshPhongMaterial({ color: '#9cc0ff', transparent: true, opacity: 0.6, shininess: 240, specular: 0xffffff, emissive: '#2a4dff', emissiveIntensity: 0.35, flatShading: true })), 0, 0.17, 0.02);
    gem.scale.set(0.9, 1.15, 0.9); spin.push([gem, 'y', 1.2]);
    at(new THREE.Mesh(new THREE.OctahedronGeometry(0.03), tintM), 0, 0.17, 0.02);
    at(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.02, 6), P('#d6e4ff')), 0, 0.07, 0.02);
    const halo = at(new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.004, 6, 30), glow(L.glow)), 0, 0.075, 0.02); halo.rotation.x = Math.PI / 2;
  }
  if (skin === '마스터') { // 보라 오브 + 금관 고리 + 도는 금 고리
    const orb = at(new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 14), P('#7b2fd6', { emissive: '#5a17b0', emissiveIntensity: 0.45 })), 0, 0.165, 0.02);
    at(new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), tintM), 0, 0.165, 0.055);
    const crown = at(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.03, 8, 1, true), P('#ffd25a', { side: THREE.DoubleSide })), 0, 0.095, 0.02);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; at(new THREE.Mesh(new THREE.ConeGeometry(0.01, 0.03, 5), P('#ffd25a')), Math.cos(a) * 0.058, 0.122, 0.02 + Math.sin(a) * 0.058); }
    const ring = at(new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.006, 6, 40), P('#ffd25a')), 0, 0.165, 0.02); ring.rotation.x = 1.2; spin.push([ring, 'z', 1.5]);
  }
  if (skin === '퀀텀') { // 원자: 빛나는 핵 + 세 궤도 + 전자
    const core = at(new THREE.Mesh(new THREE.IcosahedronGeometry(0.045, 1), new THREE.MeshPhongMaterial({ color: '#bff4ff', emissive: '#18b8ff', emissiveIntensity: 0.9, shininess: 200, flatShading: true })), 0, 0.17, 0.02);
    spin.push([core, 'y', 0.8]);
    for (let i = 0; i < 3; i++) {
      const orbit = new THREE.Group(); at(orbit, 0, 0.17, 0.02);
      orbit.rotation.set(Math.PI / 2, (i * Math.PI) / 3, 0);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.004, 6, 48), glow('#3fd8ff', 0.85)); orbit.add(ring);
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), glow('#ffffff')); e.position.set(0.095, 0, 0); orbit.add(e);
      const holder = new THREE.Group(); holder.add(orbit); at(holder, 0, 0, 0);
      spin.push([orbit, 'z', 2.2 + i * 0.7]);
    }
    at(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.03, 6), P('#c9d6ff')), 0, 0.07, 0.02);
    at(new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.005, 6, 6), glow('#3fd8ff')), 0, 0.087, 0.02).rotation.x = Math.PI / 2;
  }
}
