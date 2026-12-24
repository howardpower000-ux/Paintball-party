// 큰 화면 3D 중계 (host.html이 불러 씀)
//
// 하는 일: 싸움이 난 곳을 카메라가 알아서 따라가고, 킬 자막을 띄우고, 판이 끝나면 마지막 킬과 명장면을 다시 보여 줌.
//  · 그림(맵 · 캐릭터 · 탄환)은 폰 게임의 game.js에서 그대로 빌려 옴 (game.js의 stage)
//  · 녹화와 명장면 고르기는 casttape.js, 여기는 '어디를 어떻게 찍을지'와 화면 글자
//
// 엿보기 막기: 큰 화면은 하는 사람도 볼 수 있으므로
//  · 중계는 실제보다 DELAY만큼 늦음 (화면에 보이는 자리는 이미 지나간 자리)
//  · 카메라는 싸우는 사람 · 깃발 든 사람만 따라감. 조용할 때도 부시에 숨었거나 가만히 숨어 있는 사람은 찍지 않음
//  · 부시에 숨은 사람 · 투명한 사람은 아예 그리지 않고, 이름표는 방금 싸운 사람에게만 붙임
import * as THREE from './vendor/three.module.min.js';
import { stage as S } from './game.js';
import { Tape, Story } from './casttape.js';

// ----- 여기 숫자만 바꾸면 되는 것들 -----
export const DELAY = 4000;     // 중계가 실제보다 늦는 시간 (ms). 이만큼 앞날을 알고 카메라를 보냄 (줄이면 엿보기 쉬워지고 킬을 놓침)
const LOOK = 3400;             // 카메라를 정할 때 내다보는 시간 (ms). DELAY보다 짧아야 함
const LEAD = 2400;             // 킬이 나기 이만큼 전에 그쪽으로 넘어감 (ms)
const MIN_SHOT = 2200;         // 한 화면을 적어도 이만큼 유지 (ms)
const MAX_SHOT = 7000;         // 같은 화면이 이보다 길어지면 다른 각도로 (ms)
const HOT_MS = 2500;           // 싸운 뒤 이 시간 동안은 '드러난 사람' (이름표를 붙임)
const SLOW = 0.3;              // 다시 보기에서 킬 순간의 느린 정도
const REPLAY_SCORE = 3.4;      // 경기 중 조용할 때 다시 보여 줄 만한 점수
const REEL_N = 2;              // 판이 끝나면 마지막 킬 다음에 보여 줄 명장면 수
const MAX_PIXELS = 2.3e6;      // 한 번에 그리는 점 개수 상한 (풀HD쯤)
const BG = { arena: '#8d93b5', field: '#8fb56f', yard: '#74777a', garden: '#9cc47a', ice: '#e8eff4', blossom: '#9fbe78', factory: '#2f3238', canyon: '#cfae7e', br: '#8fbb6c' }; // 맵 담 밖의 땅 색
const MODE_TXT = { ffa: '개인전', team: '팀전', ctf: '깃발 뺏기', br: '배틀로얄', train: '훈련장' };
const WEAPON_TXT = { normal: '일반전', sniper: '저격전', mg: '머신건전', rpg: 'RPG전' };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const CSS = `
.cast { position: absolute; inset: 0; overflow: hidden; background: #14151c; color: #fff; font-family: var(--font); user-select: none; }
.cast canvas { position: absolute; inset: 0; width: 100% !important; height: 100% !important; display: block; }
.cast .bars::before, .cast .bars::after { content: ''; position: absolute; left: 0; right: 0; height: 7.5%; background: #14151c; transition: transform .35s ease; }
.cast .bars::before { top: 0; transform: translateY(-100%); }
.cast .bars::after { bottom: 0; transform: translateY(100%); }
.cast.replay .bars::before, .cast.replay .bars::after { transform: none; }
.cast .ctag { position: absolute; left: 24px; top: 20px; display: flex; align-items: center; gap: 9px; height: 40px; padding: 0 16px; border-radius: 12px; background: rgba(20,21,28,.78); font-weight: 900; font-size: 18px; white-space: nowrap; }
.cast .ctag i { width: 11px; height: 11px; border-radius: 50%; background: #ff3d8b; }
.cast.replay .ctag { background: #ff3d8b; font-size: clamp(20px, 1.7vw, 30px); height: auto; padding: 8px 18px; font-style: italic; }
.cast.replay .ctag i { display: none; }
.cast .plate { position: absolute; left: 24px; bottom: 28px; display: flex; align-items: stretch; border-radius: 16px; overflow: hidden; background: rgba(20,21,28,.82); opacity: 0; transform: translateY(12px); transition: opacity .18s, transform .18s; }
.cast .plate.on { opacity: 1; transform: none; }
.cast.replay .plate { bottom: calc(7.5% + 22px); }
.cast .plate .bar { width: 10px; }
.cast .plate .in { padding: 10px 20px 12px 16px; min-width: 210px; }
.cast .plate .nm { font-size: clamp(24px, 2.2vw, 40px); font-weight: 900; line-height: 1.1; white-space: nowrap; }
.cast .plate .st { font-size: clamp(14px, 1.05vw, 19px); font-weight: 700; color: #c9cad6; margin: 3px 0 7px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.cast .plate .hp { height: 9px; border-radius: 5px; background: rgba(255,255,255,.18); overflow: hidden; display: flex; }
.cast .plate .hp i { height: 100%; background: #3ddc5b; } .cast .plate .hp i + i { background: #46a0ff; }
.cast .plate .hp.low i:first-child { background: #ff5a59; }
.cast .kill { position: absolute; left: 50%; bottom: 28px; transform: translate(-50%, 0); display: flex; flex-direction: column; align-items: center; gap: 8px; opacity: 0; }
.cast .kill.on { opacity: 1; }
.cast.replay .kill { bottom: calc(7.5% + 22px); }
@media (max-width: 1250px) { .cast .kill, .cast.replay .kill { bottom: 128px; } }
.cast .kill .l { display: flex; align-items: center; gap: 14px; padding: 9px 24px; border-radius: 16px; background: rgba(20,21,28,.84); font-size: clamp(26px, 2.6vw, 46px); font-weight: 900; font-style: italic; white-space: nowrap; }
.cast .kill .l svg { width: 1.05em; height: 1.05em; flex: none; }
.cast .kill .chips { display: flex; gap: 8px; }
.cast .kill .chips span { padding: 5px 14px; border-radius: 10px; background: #ffc21a; color: #14151c; font-weight: 900; font-size: clamp(16px, 1.3vw, 23px); white-space: nowrap; }
.cast .title { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%); text-align: center; opacity: 0; transition: opacity .3s; text-shadow: 0 3px 24px rgba(0,0,0,.55); }
.cast .title.on { opacity: 1; }
.cast .title b { display: block; font-size: clamp(48px, 6.4vw, 116px); font-weight: 900; font-style: italic; line-height: 1; letter-spacing: -.02em; }
.cast .title span { display: inline-block; margin-top: 16px; padding: 7px 20px; border-radius: 12px; background: #ff3d8b; font-size: clamp(18px, 1.6vw, 28px); font-weight: 900; text-shadow: none; }
.cast .wipe { position: absolute; top: -10%; bottom: -10%; left: -30%; width: 160%; transform: translateX(-110%); pointer-events: none; display: flex; align-items: center; justify-content: center; background: #ff3d8b; border-left: 5vw solid #ffc21a; border-right: 5vw solid #2f8bff; clip-path: polygon(8% 0, 100% 0, 92% 100%, 0 100%); }
.cast .wipe b { font-size: clamp(48px, 6vw, 110px); font-weight: 900; font-style: italic; }
`;

// ---------- 가려짐 표: 카메라와 사람 사이를 막는 것이 있는지 ----------
// 맵을 작은 칸으로 나누고, 벽 · 지붕 · 나뭇잎 · 부시처럼 그려진 것이 지나가는 칸을 채워 둠 (맵을 지을 때 한 번)
const TOP = 16;                // 이 높이(m)까지만 따짐
class Occ {
  constructor(world, map, late) { // late: 경기 중에 다시 만듦 → 움직이는 것(공 · 로켓) 말고 맵 그림(keep)만 봄
    this.rev = world.userData.rev || 0;
    const c = this.c = Math.max(map.w, map.d) > 150 ? 0.5 : 0.34, M = 4;
    this.x0 = -map.w / 2 - M; this.z0 = -map.d / 2 - M;
    this.nx = Math.ceil((map.w + M * 2) / c); this.nz = Math.ceil((map.d + M * 2) / c); this.ny = Math.ceil(TOP / c);
    this.v = new Uint8Array(this.nx * this.ny * this.nz);
    world.updateMatrixWorld(true);
    const a = V(), b = V(), d = V();
    const visit = (node) => {
      for (const o of node.children) {
        if (late && !o.userData.keep) continue;
        if (o.userData.keep && !o.userData.solid) continue; // 물 · 하늘 · 꽃잎 · 유리 · 먼 도시 (solid: 학교 건물처럼 한 덩어리로 그린 벽 · 바닥)
        if (o.isInstancedMesh && o.userData.solid) this.many(o); // 민사고의 소나무 · 덤불처럼 같은 모양을 여러 개 찍어 놓은 것
        if (o.isMesh && !o.isInstancedMesh && !(o.material.transparent)) {
          const P = o.geometry.attributes.position, I = o.geometry.index, n = I ? I.count : P.count, at = (i, out) => out.fromBufferAttribute(P, I ? I.getX(i) : i).applyMatrix4(o.matrixWorld);
          for (let i = 0; i < n; i += 3) this.tri(at(i, a), at(i + 1, b), at(i + 2, d));
        }
        visit(o);
      }
    };
    visit(world);
  }
  many(o) {
    const P = o.geometry.attributes.position, I = o.geometry.index, n = I ? I.count : P.count, M = new THREE.Matrix4(), p = [V(), V(), V()];
    for (let k = 0; k < o.count; k++) { o.getMatrixAt(k, M); M.premultiply(o.matrixWorld); for (let i = 0; i < n; i += 3) { for (let q = 0; q < 3; q++) p[q].fromBufferAttribute(P, I ? I.getX(i + q) : i + q).applyMatrix4(M); this.tri(...p); } }
  }
  tri(a, b, d) {
    if (Math.max(a.y, b.y, d.y) < 0.15 || Math.min(a.y, b.y, d.y) > TOP) return;
    const ab = a.distanceTo(b), ad = a.distanceTo(d), bd = b.distanceTo(d), h = (ab + ad + bd) / 2;
    if (2 * Math.sqrt(Math.max(0, h * (h - ab) * (h - ad) * (h - bd))) / Math.max(ab, ad, bd) < 0.09) return; // 난간 · 전선처럼 가는 것은 가리지 않는 것으로 봄
    const s = this.c * 0.7, n1 = Math.min(1500, Math.ceil(ab / s)) || 1, n2 = Math.min(1500, Math.ceil(ad / s)) || 1;
    for (let i = 0; i <= n1; i++) for (let j = 0, u = i / n1; j <= n2 && u + j / n2 <= 1.0001; j++) {
      const w = j / n2, y = a.y + (b.y - a.y) * u + (d.y - a.y) * w;
      if (y > 0.12) this.set(a.x + (b.x - a.x) * u + (d.x - a.x) * w, y, a.z + (b.z - a.z) * u + (d.z - a.z) * w);
    }
  }
  idx(x, y, z) {
    const i = Math.floor((x - this.x0) / this.c), j = Math.floor(y / this.c), k = Math.floor((z - this.z0) / this.c);
    return i < 0 || j < 0 || k < 0 || i >= this.nx || j >= this.ny || k >= this.nz ? -1 : (k * this.nx + i) * this.ny + j;
  }
  set(x, y, z) { const i = this.idx(x, y, z); if (i >= 0) this.v[i] = 1; }
  full(x, y, z) { const i = this.idx(x, y, z); return i >= 0 && this.v[i] === 1; }
  // a에서 b까지 막는 것이 있는지 (양 끝 조금은 봐줌)
  blocked(ax, ay, az, bx, by, bz, pad = 0.5) {
    const L = Math.hypot(bx - ax, by - ay, bz - az), st = this.c * 0.6;
    for (let s = 0.3; s < L - pad; s += st) { const k = s / L; if (this.full(ax + (bx - ax) * k, ay + (by - ay) * k, az + (bz - az) * k)) return true; }
    return false;
  }
  // 카메라가 들어가도 되는 빈자리인지
  free(x, y, z) {
    if (y < 0.4) return false;
    const r = 0.34;
    return !(this.full(x, y, z) || this.full(x + r, y, z) || this.full(x - r, y, z) || this.full(x, y, z + r) || this.full(x, y, z - r) || this.full(x, y - r, z));
  }
}

// ---------- 화면 틀 ----------
let el = null, ui = {}, ready = null;
let snap = null, tape = null, story = null, occ = null, occMap = null;
let mode = 'off';              // off · intro(맵 소개) · live(중계) · replay(경기 중 다시 보기) · reel(끝난 뒤 다시 보기) · hold(다 보여 주고 멈춤)
let t0 = 0, last = 0, lastDraw = 0, raf = 0, clock = 0; // t0: 판이 시작된 시각, clock: 화면 속 시간(초, 느린 화면이면 천천히 감)
let head = 0, evAt = 0, cur = null; // head: 지금 틀고 있는 테이프 시각, evAt: 다음에 처리할 사건, cur: 지금 트는 테이프
let shot = null, lastType = '', occluded = 0, clip = null, reel = [], reelDone = null, wipe = null, lastIt = null;
let quality = 1, slowRun = 0, okRun = 0, fN = 0, fSum = 0, pin = false, onFail = null, errs = 0, visible = true, endAt = 0, reduce = false;
const spot = () => ({ pos: V(), look: V(), at: V(), fov: 50 }); // at: 카메라가 매달린 곳 (주인공이나 두 사람 가운데)
const cam = spot(), want = spot();
const hot = new Map();         // 사람 → 마지막으로 싸운 테이프 시각
const info = (id) => (snap ? snap.players.find((p) => p.id === id) || null : null);
const h = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; };

export function init(mount, opt = {}) {
  if (!ready) ready = (async () => {
    el = mount; pin = !!opt.pin; onFail = opt.onFail || null;
    reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    h('style', '', document.head).textContent = CSS;
    const gl = h('div', '', el);
    h('div', 'bars', el);
    ui.title = h('div', 'title', el); ui.titleB = h('b', '', ui.title); ui.titleS = h('span', '', ui.title);
    ui.tag = h('div', 'ctag', el); h('i', '', ui.tag); ui.tagT = h('span', '', ui.tag);
    ui.plate = h('div', 'plate', el); ui.bar = h('div', 'bar', ui.plate);
    const inn = h('div', 'in', ui.plate); ui.nm = h('div', 'nm', inn); ui.st = h('div', 'st', inn); ui.hp = h('div', 'hp', inn); ui.hpA = h('i', '', ui.hp); ui.hpB = h('i', '', ui.hp);
    ui.kill = h('div', 'kill', el); ui.killL = h('div', 'l', ui.kill); ui.chips = h('div', 'chips', ui.kill);
    ui.wipe = h('div', 'wipe', el); ui.wipeT = h('b', '', ui.wipe);
    await S.init(gl);
    buildFx();
    window.addEventListener('resize', resize);
    S.renderer.domElement.addEventListener('webglcontextlost', () => fail(false));
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

function resize() {
  if (!el || !el.clientWidth) return;
  const w = el.clientWidth, hh = el.clientHeight, r = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / (w * hh))) * quality;
  S.resize(w, hh, r);
}

// ---------- 물감 튐 · 탄환 꼬리 (중계에서만) ----------
const DROPS = 220, TAILS = 64;
let dropIM = null, tailIM = null, hero = null;
const drops = [], tails = [];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = V(), _s = V(), _c = new THREE.Color(), UP = V(0, 1, 0), _d = V();
function buildFx() {
  const mk = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.count = 0; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.setColorAt(0, _c.set('#fff')); S.scene.add(m); return m; };
  dropIM = mk(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ emissive: '#555555' }), DROPS);
  tailIM = mk(new THREE.CylinderGeometry(0.045, 0.012, 1, 6, 1, true).translate(0, -0.5, 0), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, depthWrite: false }), TAILS);
}
function burst(x, y, z, floor, dir, color, n, power = 1) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.random() * 3.2 * power;
    drops.push({ x, y, z, vx: Math.cos(a) * r + dir[0] * 3 * power * Math.random(), vy: 1 + Math.random() * 4.2 * power, vz: Math.sin(a) * r + dir[2] * 3 * power * Math.random(), s: 0.035 + Math.random() * 0.075 * power, t: 0, floor, color, splat: i % 3 === 0 });
  }
  if (drops.length > DROPS) drops.splice(0, drops.length - DROPS);
}
function tickFx(dt) {
  let n = 0;
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i];
    d.t += dt; d.vy -= 14 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
    if (d.y < d.floor + 0.03 || d.t > 2) { if (d.splat && d.y < d.floor + 0.03 && S.onGround(d.x, d.z)) S.splat([d.x, d.floor, d.z], [0, 1, 0], d.color, 0.9 + Math.random() * 0.9); drops.splice(i, 1); }
  }
  for (const d of drops) { dropIM.setMatrixAt(n, _m.compose(_p.set(d.x, d.y, d.z), _q.identity(), _s.setScalar(d.s))); dropIM.setColorAt(n++, _c.set(d.color)); }
  put(dropIM, n);
  n = 0;
  for (let i = tails.length - 1; i >= 0; i--) if ((tails[i].t += dt) > tails[i].dur) tails.splice(i, 1);
  for (const b of tails) {
    if (n >= TAILS) break;
    const L = Math.min(b.t * b.v, b.rocket ? 2.6 : 3.4), k = b.t * b.v;
    _d.set(...b.d); _q.setFromUnitVectors(UP, _d);
    tailIM.setMatrixAt(n, _m.compose(_p.set(b.o[0] + b.d[0] * k, b.o[1] - 0.16 + b.d[1] * k, b.o[2] + b.d[2] * k), _q, _s.set(b.rocket ? 3 : 1, L, b.rocket ? 3 : 1)));
    tailIM.setColorAt(n++, _c.set(b.rocket ? '#ffd9a0' : b.color));
  }
  put(tailIM, n);
}
function put(im, n) { im.count = n; if (n) { im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; } }

// ---------- 테이프 틀기 ----------
function seek(tp, t) { // 이 시각으로 건너뜀
  cur = tp; head = t; lastIt = null;
  evAt = tp.events.findIndex((e) => e.t >= t); if (evAt < 0) evAt = tp.events.length;
  S.clearFx(); drops.length = 0; tails.length = 0; hot.clear();
  dropHero();
  for (const p of snap.players) { const o = S.avatar(p); o.killT = null; o.drop = null; o.lx = undefined; o.flash = 0; }
  for (const e of tp.events) if (e.t < t && e.t > t - HOT_MS) warm(e); // 막 싸우던 사람은 드러난 사람으로
  ui.kill.classList.remove('on'); ui.killUntil = 0;
}
function warm(e) { const m = e.m; if (m.t === 'fire' || m.t === 'shot') { hot.set(m.id, e.t); if (m.dmg) hot.set(m.hit, e.t); if (m.boom) for (const b of m.boom) hot.set(b[0], e.t); } }

function playEvents(t) {
  for (; evAt < cur.events.length && cur.events[evAt].t <= t; evAt++) {
    const e = cur.events[evAt], m = e.m;
    warm(e);
    const by = m.id !== undefined ? info(m.id) : null, color = by ? S.color(by) : '#ffffff';
    if (m.t === 'fire') {
      if (!by || (hero && hero.pid === m.pid && hero.by === m.id)) continue; // (느린 탄환 장면의 주인공 탄환은 따로 그림)
      S.fire(m);
      const v = m.k === 'rpg' ? 55 : m.k === 'mg' ? 132 : 165;
      tails.push({ o: m.o, d: m.d, v, t: 0, dur: S.cast(...m.o, ...m.d).t / v, color, pid: m.pid, by: m.id, rocket: m.k === 'rpg' });
    } else if (m.t === 'shot' && m.k === 'rpg') {
      cutBall(m); S.explode(m.e, color, m.n);
      for (const b of m.boom) hurt(b[0], m, color, b[1], !!b[2]);
    } else if (m.t === 'shot') {
      if (m.sn && by) { S.tracer(m.o, m.e, color, m.n); S.sound('snipe', m.o[0], m.o[2], 0.8); } else if (m.hit !== null) cutBall(m);
      if (m.dmg) hurt(m.hit, m, color, m.kill, !!m.tk);
    } else if (m.t === 'fall') { const p = info(m.id); if (p) { const o = S.avatar(p); o.killT = e.t; o.drop = { t: 0, sink: true }; } }
    else if (m.t === 'zonek') { const p = info(m.id); if (p) { const o = S.avatar(p); o.killT = e.t; o.drop = { t: 0 }; } }
    else if (m.t === 'sup') S.supply(m);
  }
}
function cutBall(m) { S.dropBall(m.pid, m.id); const i = tails.findIndex((b) => b.pid === m.pid && b.by === m.id); if (i >= 0) tails.splice(i, 1); }
function hurt(id, m, color, killed, tk) {
  const p = info(id); if (!p) return;
  const o = S.avatar(p), s = cur.sample(id, head) || { x: m.e[0], z: m.e[2], y: 0 };
  o.flash = 0.13;
  const by = cur.sample(m.id, head), dx = by ? s.x - by.x : 0, dz = by ? s.z - by.z : 0, L = Math.hypot(dx, dz) || 1;
  burst(s.x, s.y + 1.1, s.z, s.y, [dx / L, 0, dz / L], color, killed ? 34 : 6, killed ? 1.25 : 0.6);
  if (!killed) return;
  o.killT = head; o.drop = { t: 0 };
  if (mode === 'replay' || mode === 'reel') SFX_('kill');
  caption(m, id, tk);
}
const SFX_ = (n, v) => { if (window.SFX) window.SFX.play(n, v); };

// 사람들을 테이프의 그 순간 자리에 세움
const _t = {}, seenNow = new Set();
function pose(dt) {
  const f = cur.at(head); if (!f) return;
  if (f.it === lastIt) S.state(Object.assign({}, f, { it: null })); else { S.state(f); lastIt = f.it; }
  const C = S.camera.position, sh = S.shadows, br = snap.mode === 'br';
  seenNow.clear();
  sh.begin();
  for (const p of snap.players) {
    const o = S.avatar(p), row = f.p.find((a) => a[0] === p.id), s = row && cur.sample(p.id, head, _t);
    if (!s) { o.group.visible = false; o.hp = 0; continue; }
    if (o.killT != null && (head < o.killT || (f.t > o.killT + 250 && row[5] > 0))) { o.killT = null; o.drop = null; }
    const dead = row[5] <= 0 || o.killT != null;
    o.hp = dead ? 0 : row[5]; o.shield = row[6] || 0;
    const mv = o.lx === undefined ? 0 : Math.hypot(s.x - o.lx, s.z - o.lz);
    o.lx = s.x; o.lz = s.z;
    if (!o.drop) { o.x = s.x; o.z = s.z; o.y = s.y; }
    const g = o.group, isHot = head - (hot.get(p.id) || -1e9) < HOT_MS, star = shot && (shot.id === p.id || shot.to === p.id), carry = S.carrying(p.id);
    g.rotation.order = 'YXZ'; g.rotation.set(0, s.yaw, 0); g.scale.setScalar(1); g.position.set(o.x, o.y, o.z);
    let show = !dead;
    if (dead && o.drop) { // 뒤로 넘어졌다가 사라짐 (빠진 사람은 아래로)
      const d = o.drop; d.t += dt;
      const k = Math.min(1, d.t / 0.45);
      if (d.sink) g.position.y = o.y - 8 * d.t * d.t; else { g.rotation.x = 1.45 * k * k; g.position.y = o.y + 0.16 * k; }
      if (d.t > 1.7) g.scale.setScalar(Math.max(0.01, 1 - (d.t - 1.7) / 0.25));
      show = d.t < 1.95;
    } else if (!dead) {
      if ((row[7] & 1) && !carry) show = false;                                  // 투명한 사람
      else if (!isHot && !star && !carry && S.inBush(s.x, s.z)) show = false;    // 부시에 숨은 사람
    }
    g.visible = show;
    if (show) {
      const dist = Math.hypot(o.x - C.x, o.z - C.z) * (cam.fov / 60);
      o.av.animate(dt, dead ? 0 : mv, s.pitch, br ? row[12] === 4 : S.rpgAll || S.rpgHolder === p.id, dist > 26);
      if (!dead || !o.drop.sink) sh.add(o.x, o.y, o.z);
      if (!dead) seenNow.add(p.id);
    }
    const safe = !!(row[7] & 2);
    S.guard(o, !dead && show && (o.shield > 0 || safe), safe);
    // 이름표: 방금 싸운 사람 · 화면의 주인공만. 거리와 상관없이 같은 크기로 보이게 (어깨 너머로 찍는 주인공은 아래 자막에 이름이 있음)
    const near = Math.hypot(o.x - C.x, o.y + 1.2 - C.y, o.z - C.z);
    o.label.visible = !dead && show && (isHot || star || carry) && near > 3 && !(shot && shot.type === 'ots' && shot.id === p.id);
    if (o.label.visible) { const k = clamp(near * Math.tan(cam.fov * Math.PI / 360) * 0.19, 0.4, 5.5); o.label.scale.set(2.2 * k, 0.55 * k, 1); o.label.position.y = 1.95 + 0.22 * k; }
    if (o.flash > 0) o.flash -= dt;
    o.mat.emissive.setScalar(o.flash > 0 ? 0.7 : 0);
  }
  sh.end();
}

// ---------- 카메라 자리 ----------
// 화면(shot) 하나 = { type, id: 주인공, to: 상대, ... }. place()가 t 때의 카메라 자리 · 보는 곳 · 화각을 계산
//  ots 어깨 너머 · side 둘을 옆에서 · high 위에서 · front 앞에서 · orbit 빙 둘러 · ball 날아가는 탄환 뒤
const A = {}, B = {};
function place(q, tp, t, out) {
  out.at.set(0, 0, 0);
  if (q.type === 'orbit') {
    const a = q.a + (t - q.t0) / 1000 * q.w;
    out.pos.set(q.x + Math.cos(a) * q.r, q.y + q.h, q.z + Math.sin(a) * q.r); out.look.set(q.x, q.y + 0.8, q.z); out.fov = 50; return true;
  }
  if (q.type === 'ball') return placeBall(q, t, out);
  const a = tp.smooth(q.id, t, 260, A); if (!a) return false;
  out.at.set(a.x, a.y, a.z);
  const row = q.to != null ? tp.row(q.to, t) : null;
  let b = q.to != null && row ? tp.smooth(q.to, t, q.type === 'ots' ? 200 : 600, B) : null;
  if (b && q.lock) b = Object.assign(B, q.lock); // 쓰러진 상대는 쓰러진 자리를 봄
  const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw);
  if (q.type === 'ots') {
    let dx = fx, dz = fz, w = 0, L = 14;
    if (b) { L = Math.hypot(b.x - a.x, b.z - a.z) || 0.1; const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L; w = clamp((ux * fx + uz * fz + 0.1) / 0.6, 0, 1) * 0.85; dx = fx + (ux - fx) * w; dz = fz + (uz - fz) * w; const n = Math.hypot(dx, dz) || 1; dx /= n; dz /= n; }
    // 상대가 멀면 당겨 찍고(화각을 좁힘), 그만큼 뒤로 · 옆으로 물러나 주인공이 화면을 가리지 않게
    out.fov = b && w > 0.3 ? clamp(60 - (L - 7) * 1.4 * w, 27, 60) : 58;
    const sx = -dz * q.side, sz = dx * q.side, far = Math.min(L, 24), back = 3.2 + (60 - out.fov) * 0.05, off = 1.15 + (60 - out.fov) * 0.006;
    out.pos.set(a.x + sx * off - dx * back, a.y + 2.2, a.z + sz * off - dz * back);
    const ly = b && w > 0.3 ? b.y + 1.15 : a.y + 1.45 + Math.sin(a.pitch) * 8;
    out.look.set(a.x + dx * far, a.y + 1.45 + (ly - a.y - 1.45) * (b ? w : 1), a.z + dz * far);
    boom(out, a, q);
    return true;
  }
  if (q.type === 'front') {
    const s = tp.smooth(q.id, t, 900, B), gx = -Math.sin(s.yaw), gz = -Math.cos(s.yaw), a0 = tp.smooth(q.id, t, 260, A);
    out.pos.set(a0.x + gx * 4.3 - gz * 1.5 * q.side, a0.y + 1.45, a0.z + gz * 4.3 + gx * 1.5 * q.side);
    out.look.set(a0.x, a0.y + 1.2, a0.z); out.fov = 46;
    boom(out, a0, q);
    return true;
  }
  // side · high: 두 사람(또는 한 사람) 가운데를 정해 둔 방향에서 봄
  const mx = b ? (a.x + b.x) / 2 : a.x, mz = b ? (a.z + b.z) / 2 : a.z, my = b ? (a.y + b.y) / 2 : a.y, sep = b ? Math.hypot(a.x - b.x, a.z - b.z) : 6;
  const up = q.up || 1, D = (q.type === 'side' ? clamp(sep * 0.72 + 3, 5.5, 24) : clamp(sep * 0.55 + 5, 8, 20)) / Math.sqrt(up), H = (q.type === 'side' ? clamp(1.5 + sep * 0.2, 2.2, 8) : clamp(sep * 0.5 + 5, 7.5, 18)) * up;
  out.pos.set(mx + Math.cos(q.az) * D, my + H, mz + Math.sin(q.az) * D);
  out.look.set(mx, my + 0.9, mz); out.at.set(mx, my, mz);
  out.fov = fit(out, a, b);
  return true;
}
// 두 사람(한 사람이면 그 둘레)이 화면에 꽉 차는 화각
function fit(o, a, b) {
  let fx = o.look.x - o.pos.x, fy = o.look.y - o.pos.y, fz = o.look.z - o.pos.z; const n = Math.hypot(fx, fy, fz), g = Math.hypot(fx, fz) || 1; fx /= n; fy /= n; fz /= n;
  const rx = -fz * n / g, rz = fx * n / g; let need = 0.1;
  for (const p of b ? [a, b] : [a]) {
    const x = p.x - o.pos.x, y = p.y + 1 - o.pos.y, z = p.z - o.pos.z, d = Math.max(1, x * fx + y * fy + z * fz), m = b ? 2.3 : 2.6;
    need = Math.max(need, (Math.abs(x * rx + z * rz) + m) / d / S.camera.aspect, (Math.abs((rz * fx - rx * fz) * y + rx * fy * z - rz * fy * x) + m) / d);
  }
  return clamp(2 * Math.atan(need) * 57.3, 18, 64);
}
// 머리에서 카메라까지 벽이나 나뭇잎이 있으면 그 앞까지만
function boom(out, a, q) {
  const hx = a.x, hy = a.y + 1.75, hz = a.z, dx = out.pos.x - hx, dy = out.pos.y - hy, dz = out.pos.z - hz, L = Math.hypot(dx, dy, dz) || 1;
  let len = Math.max(0.5, Math.min(L, S.cast(hx, hy, hz, dx / L, dy / L, dz / L).t - 0.3));
  for (let s = 0.7; occ && s < len; s += 0.2) if (occ.full(hx + dx / L * s, hy + dy / L * s, hz + dz / L * s)) { len = Math.max(0.5, s - 0.45); break; } // 나뭇잎 · 부시처럼 몸은 지나가도 앞을 가리는 것
  q.len = len / L;
  if (len < L) out.pos.set(hx + dx / L * len, hy + dy / L * len + (1 - len / L) * 0.35, hz + dz / L * len);
}
function placeBall(q, t, out) {
  const k = (t - q.ft) / Math.max(1, q.ht - q.ft), kk = clamp(k, -0.02, 1), d = q.d;
  const x = q.o[0] + (q.e[0] - q.o[0]) * kk, y = q.o[1] + (q.e[1] - q.o[1]) * kk, z = q.o[2] + (q.e[2] - q.o[2]) * kk;
  const back = 1.7 + (k > 1 ? Math.min(2.2, (t - q.ht) / 420) : 0), up = 0.34 + (k > 1 ? Math.min(0.8, (t - q.ht) / 1300) : 0);
  out.pos.set(x - d[0] * back - d[2] * 0.32, Math.max(0.5, y - d[1] * back + up), z - d[2] * back + d[0] * 0.32);
  out.look.set(x + d[0] * 5, y + d[1] * 5 + (k > 1 ? -0.25 : 0), z + d[2] * 5); out.fov = 56;
  return true;
}

// 여러 자리 가운데 앞으로 horizon(ms) 동안 가장 잘 보이는 것을 고름
const T1 = spot(), E1 = {}, E2 = {};
function rate(q, tp, t, horizon, killT) {
  let sum = 0, wsum = 0;
  const step = Math.max(300, horizon / 5), times = [];
  for (let tau = 0; tau <= horizon + 1; tau += step) times.push(t + tau);
  if (killT) times.push(killT - 150, killT + 60);
  for (const tt of times) {
    if (!place(q, tp, tt, T1)) return -9;
    const w = killT && Math.abs(tt - killT) < 400 ? 2.6 : 1, P = T1.pos, a = tp.sample(q.id, tt, E1), tan = Math.tan(T1.fov * Math.PI / 360);
    const size = (d) => Math.min(1, 1.7 / (2 * d * tan) / 0.14); // 화면에서 키가 얼마나 크게 보이나 (화면 높이의 14%면 충분)
    const sa = !occ.blocked(P.x, P.y, P.z, a.x, a.y + 1.35, a.z);
    let v = occ.free(P.x, P.y, P.z) ? 0 : -1.6;
    v += sa ? 0.4 + 0.6 * size(Math.hypot(a.x - P.x, a.y + 1 - P.y, a.z - P.z)) : -0.9;
    if (q.len !== undefined && q.len < 0.55) v -= 0.8; // 벽에 밀려 등에 바짝 붙음
    if (q.to != null) {
      const b = tp.sample(q.to, tt, E2);
      if (b) {
        const bx = b.x - P.x, by = b.y + 1.2 - P.y, bz = b.z - P.z, bl = Math.hypot(bx, by, bz) || 1, lx = T1.look.x - P.x, ly = T1.look.y - P.y, lz = T1.look.z - P.z, ll = Math.hypot(lx, ly, lz) || 1;
        const ang = Math.acos(clamp((bx * lx + by * ly + bz * lz) / bl / ll, -1, 1)) * 57.3;
        const seen = ang < T1.fov * 0.62 && !occ.blocked(P.x, P.y, P.z, b.x, b.y + 1.3, b.z);
        v += seen ? 0.2 + size(bl) : -0.35;
        if (seen && sa && w > 1) v += 0.5; // 킬 순간에 둘 다 보이는 자리
      }
    }
    sum += v * w; wsum += w;
  }
  return sum / wsum;
}
// 그 킬이 나는 순간 이 자리에서 둘 다 보이는지
function sees(q, tp, kill) {
  if (!place(q, tp, kill.t, T1)) return false;
  const P = T1.pos;
  return occ.free(P.x, P.y, P.z) && [kill.by, kill.to].every((id) => {
    const s = tp.sample(id, kill.t, E1); if (!s) return false;
    const bx = s.x - P.x, by = s.y + 1.2 - P.y, bz = s.z - P.z, lx = T1.look.x - P.x, ly = T1.look.y - P.y, lz = T1.look.z - P.z;
    return (bx * lx + by * ly + bz * lz) / Math.hypot(bx, by, bz) / Math.hypot(lx, ly, lz) > Math.cos(T1.fov * 0.65 / 57.3) && !occ.blocked(P.x, P.y, P.z, s.x, s.y + 1.3, s.z);
  });
}
const LIKE = { ots: 0.32, side: 0.24, high: -0.08, front: -0.2 };
function choose(tp, t, id, to, horizon, killT, types, avoid) {
  const c = [], a = tp.sample(id, t, {}), b = to != null ? tp.sample(to, t, {}) : null;
  if (!a) return null;
  const az = b ? Math.atan2(b.z - a.z, b.x - a.x) + Math.PI / 2 : a.yaw;
  const add = (type, more) => c.push(Object.assign({ type, id, to, t0: t }, more));
  if (types.includes('ots')) { add('ots', { side: 1 }); add('ots', { side: -1 }); }
  if (types.includes('front')) { add('front', { side: 1 }); add('front', { side: -1 }); }
  if (types.includes('side')) for (const d of [0, Math.PI, 0.55, -0.55, Math.PI + 0.55, Math.PI - 0.55]) add('side', { az: az + d, up: 1 }), add('side', { az: az + d, up: 1.7 });
  if (types.includes('high')) for (let i = 0; i < 8; i++) add('high', { az: az + i * Math.PI / 4 });
  let best = null;
  for (const q of c) {
    q.v = rate(q, tp, t, horizon, killT) + LIKE[q.type] + (q.type === 'ots' && q.side > 0 ? 0.15 : 0) /* 주인공은 되도록 왼쪽에 (오른쪽 아래엔 작은 지도) */ - (q.type === avoid ? 0.3 : 0) - (clip && (q.type === 'high' || q.up > 1) ? 0.4 : 0) /* 다시 보기는 되도록 가까이에서 */ + Math.random() * 0.08;
    if (!best || q.v > best.v) best = q;
  }
  return best;
}
function cutTo(q) {
  if (!q) return;
  shot = q; lastType = q.type; occluded = 0; q.t0 = head;
  if (place(q, cur, head, want)) { cam.pos.copy(want.pos); cam.look.copy(want.look); cam.at.copy(want.at); cam.fov = want.fov; put3d(); } // (이름표 크기가 카메라 자리를 보므로 바로 옮김)
  S.cut(); cuts++;
}
let cuts = 0;
function aim(dt) {
  if (!shot || !place(shot, cur, head, want)) return;
  // 자리는 테이프를 앞뒤로 섞어 이미 부드러움. 여기서는 벽에 밀리거나 상대가 바뀔 때 튀는 것만 풀어 줌
  const k = shot.type === 'ball' ? 1 : 1 - Math.exp(-dt * 9), kl = shot.type === 'ball' ? 1 : 1 - Math.exp(-dt * 7);
  cam.pos.add(want.at).sub(cam.at); cam.look.add(want.at).sub(cam.at); cam.at.copy(want.at); // 주인공이 움직인 만큼은 그대로 따라가고, 그 둘레에서 도는 것만 부드럽게
  cam.pos.lerp(want.pos, k); cam.look.lerp(want.look, kl); cam.fov += (want.fov - cam.fov) * kl;
  put3d();
}
function put3d() {
  const C = S.camera;
  C.position.copy(cam.pos); C.lookAt(cam.look);
  if (Math.abs(C.fov - cam.fov) > 0.05) { C.fov = cam.fov; C.updateProjectionMatrix(); }
  C.updateMatrixWorld();
}

// ---------- 누구를 찍을까 (중계 중) ----------
// 지금 ~ LOOK 뒤까지의 일을 보고 사람마다 점수를 매김. 킬을 낼 사람이 가장 높고, 맞히는 사람, 깃발 든 사람 순
function rank(t) {
  const val = new Map();
  const get = (id) => { let v = val.get(id); if (!v) val.set(id, v = { id, v: 0, fire: 0, kill: null, was: null, to: new Map(), dir: null }); return v; };
  for (let i = story.acts.length - 1; i >= 0; i--) {
    const a = story.acts[i], d = a.t - t;
    if (d > LOOK) continue;
    if (d < -1400) break;
    if (a.by == null || (a.tk && a.k === 'kill')) continue;
    const near = d >= 0 ? 1 - d / 5200 : Math.max(0, 1 + d / 1400), v = get(a.by);
    if (a.k === 'fire') { v.fire = Math.min(1.6, v.fire + 0.22 * near); if (a.d) v.dir = a.d; }
    else if (a.k === 'hit') { v.v += 1.3 * near; v.to.set(a.to, (v.to.get(a.to) || 0) + near); get(a.to).v += 0.45 * near; }
    else if (a.k === 'kill') {
      v.v += (7 + (a.score || 0)) * near; v.to.set(a.to, (v.to.get(a.to) || 0) + 6 * near);
      if (d >= 0) { if (!v.kill || a.t < v.kill.t) v.kill = a; } else if (!v.was || a.t > v.was.t) v.was = a;
    } else if (a.k === 'take') v.v += 3 * near; else if (a.k === 'cap') v.v += 8 * near;
  }
  const f = tape.at(t);
  if (f && f.cf) for (const q of f.cf) if (q[0] === 1) get(q[3]).v += 3.2;
  let best = null;
  for (const v of val.values()) {
    const row = tape.row(v.id, t);
    v.v += v.fire;
    if (!row || row[5] <= 0) v.v *= 0.03;
    if (row && (row[7] & 1)) v.v *= 0.25;
    if (story.human(v.id)) v.v *= 1.3;
    v.best = null; let bt = 0; for (const [id, w] of v.to) if (w > bt) { bt = w; v.best = id; }
    if (v.kill && v.kill.t - t < LEAD) v.best = v.kill.to;
    if (v.best == null && v.dir) v.best = guess(v.id, v.dir, t);
    if (!best || v.v > best.v) best = v;
  }
  return { val, best: best && best.v > 0.5 ? best : null };
}
// 쏘고는 있는데 아직 못 맞혔을 때: 쏘는 쪽에 있는 상대
function guess(id, d, t) {
  const a = tape.sample(id, t, {}); if (!a) return null;
  const me = info(id), L0 = Math.hypot(d[0], d[2]) || 1; let r = null, bc = 0.95;
  for (const p of snap.players) {
    if (p.id === id || (me && (snap.mode === 'team' || snap.mode === 'ctf') && p.team === me.team)) continue;
    const row = tape.row(p.id, t), b = row && row[5] > 0 && !(row[7] & 1) ? tape.sample(p.id, t, {}) : null; if (!b) continue;
    if (S.inBush(b.x, b.z) && t - (hot.get(p.id) || -1e9) > HOT_MS) continue; // 부시에 숨은 사람을 카메라가 알려 주지 않게
    const L = Math.hypot(b.x - a.x, b.z - a.z) || 1, c = ((b.x - a.x) * d[0] + (b.z - a.z) * d[2]) / L / L0;
    if (c > bc && L < 60) { bc = c; r = p.id; }
  }
  return r;
}

function direct(t, dt) {
  fallen(tape, t);
  if (shot && shot.id != null) { // 찍던 사람이 쓰러지면 잠깐 보여 주고 다른 사람으로 (다시 태어난 곳으로 따라 날아가지 않게)
    const r = tape.row(shot.id, t);
    if (!shot.dead && (!r || r[5] <= 0)) shot.dead = t;
    if (shot.dead && t - shot.dead > 1300) shot = null;
  }
  const { val, best } = rank(t), age = shot ? t - shot.t0 : 1e9, mine = shot && !shot.idle ? val.get(shot.id) : null;
  if (!best) { // 조용함: 방금 킬이면 잠깐 더 보여 주고, 다시 보기나 돌아다니는 사람으로
    if (shot && !shot.idle && age < MIN_SHOT) return;
    if (quiet(t) && replayMaybe(t)) return;
    return roam(t, age);
  }
  const fresh = (kill) => cutTo(choose(tape, t, best.id, best.best, Math.min(LOOK, kill ? Math.max(900, kill.t - t + 700) : 2400), kill && kill.t, ['ots', 'side', 'high'], lastType));
  if (!shot || shot.idle) { if (!shot || age > 900 || (best.kill && best.kill.t - t < LEAD)) fresh(best.kill); return; }
  const just = mine && mine.was && t - mine.was.t < 1000; // 방금 잡은 순간은 조금 더 봄
  if (best.id !== shot.id) {
    const soon = best.kill && best.kill.t - t < LEAD, mineSoon = mine && mine.kill && mine.kill.t - t < LEAD;
    if (!just && ((soon && !mineSoon) || (age > MIN_SHOT && !mineSoon && best.v > (mine ? mine.v : 0) * 1.35 + 0.6))) return fresh(best.kill);
    if (!mine) return;
  }
  const v = mine || best;
  if (!just && v.best == null && shot.gone && t - shot.gone > 1100 && shot.type === 'ots') { shot.to = null; shot.lock = null; shot.gone = 0; } // 쓰러뜨린 뒤: 다시 앞을 봄
  if (!just && v.best != null && v.best !== shot.to) { // 상대가 바뀜: 어깨 너머면 고개만 돌리고, 정해 둔 방향이면 새로 잡음
    if (shot.type === 'ots') { shot.to = v.best; shot.lock = null; shot.gone = 0; } else if (age > 1400) return fresh(v.kill);
  }
  // 가려졌거나 너무 오래 같은 화면이면 다른 각도로 (킬 직전에는 안 바꿈)
  const left = v.kill ? v.kill.t - t : 1e9, near = left < 1100;
  if (!just && near && left > 450 && age > 900 && shot.ok !== v.kill) { // 곧 킬인데 지금 자리에서 둘 다 안 보이면 마지막으로 한 번 더 고름
    shot.ok = v.kill;
    if (!sees(shot, tape, v.kill)) {
      const q = choose(tape, t, v.id, v.kill.to, left + 500, v.kill.t, ['ots', 'side', 'high'], '');
      if (q && sees(q, tape, v.kill)) { q.ok = v.kill; return cutTo(q); }
    }
  }
  occluded = unseen(cur.sample(shot.id, t, E1)) ? occluded + dt : 0;
  if (!just && !near && (age > MAX_SHOT || (occluded > 0.5 && age > 1200))) fresh(v.kill);
}
// 찍던 사람이 무언가에 가려졌거나 화면 밖으로 나갔는지
function unseen(s) {
  if (!s) return false;
  const P = S.camera.position; _p.set(s.x, s.y + 1.2, s.z).project(S.camera);
  return _p.z > 1 || Math.abs(_p.x) > 1 || Math.abs(_p.y) > 1 || occ.blocked(P.x, P.y, P.z, s.x, s.y + 1.35, s.z);
}
// 상대가 쓰러지면 쓰러진 자리를 계속 봄 (다시 태어난 곳으로 카메라가 날아가지 않게)
function fallen(tp, t) {
  if (!shot || shot.to == null || shot.lock) return;
  const r = tp.row(shot.to, t); if (r && r[5] > 0) return;
  const s = tp.sample(shot.to, t); if (s) { shot.lock = { x: s.x, y: s.y, z: s.z }; shot.gone = t; }
}
const quiet = (t) => { const a = story.acts; for (let i = a.length - 1; i >= 0 && a[i].t > t - 1500; i--) if (a[i].k !== 'fall') return false; return true; };

// 조용할 때: 트인 곳을 뛰어다니는 사람을 따라감. 부시 · 투명 · 가만히 숨은 사람은 찍지 않음
function openMove(id, t) {
  let d = 0, p = tape.sample(id, t, {});
  if (!p) return 0;
  for (let k = 0; k <= 2400; k += 400) {
    const r = tape.row(id, t + k), q = tape.sample(id, t + k, {});
    if (!r || r[5] <= 0 || (r[7] & 1) || S.inBush(q.x, q.z)) return 0;
    d += Math.hypot(q.x - p.x, q.z - p.z); p = q;
  }
  return d / 2.4; // m/s
}
function roam(t, age) {
  if (shot && shot.idle) {
    const lost = shot.type !== 'orbit' && openMove(shot.id, t) < 0.6;
    if (age < 5600 && !(lost && age > 700)) return;
  }
  const c = snap.players.filter((p) => snap.mode !== 'train' || story.human(p.id)).map((p) => ({ id: p.id, v: openMove(p.id, t) * (story.human(p.id) ? 1.6 : 1) * (0.7 + Math.random() * 0.6) * (shot && shot.id === p.id ? 0.4 : 1) })).filter((q) => q.v > 1.2).sort((a, b) => b.v - a.v)[0];
  const q = c && choose(tape, t, c.id, null, 2400, 0, ['ots', 'front', 'high'], lastType);
  if (q) { q.idle = true; return cutTo(q); }
  if (!shot || shot.type !== 'orbit') cutTo(wide(t));
}
// 맵 한가운데를 천천히 도는 화면
function wide(t) {
  const m = S.map, R = clamp(Math.max(m.w, m.d) * 0.4, 18, 40), si = m.site || { x0: 0, x1: 0, z0: 0, z1: 0 };
  return { type: 'orbit', idle: true, id: null, x: (si.x0 + si.x1) / 2, y: (si.y || 0) / 2, z: (si.z0 + si.z1) / 2, r: R, h: R * 0.62, a: Math.random() * 6.28, w: 0.13, t0: t };
}

// ---------- 다시 보기 ----------
function replayMaybe(t) {
  const c = story.clips.find((q) => !q.shown && q.score >= REPLAY_SCORE && t - q.last < 22000 && q.last < t);
  if (!c) return false;
  startWipe('다시 보기', () => { c.shown = true; openClip(c, '다시 보기', false); mode = 'replay'; });
  return true;
}
function openClip(c, label, final) {
  clip = { c, label, final, pass: 0, i: 0 };
  el.classList.add('replay'); ui.tagT.textContent = label;
  startPass();
}
function startPass() {
  const { c, final, pass } = clip, k = c.kills[c.kills.length - 1];
  shot = null;
  if (pass === 1) { // 마지막 킬 두 번째: 탄환을 따라 날아감 (저격 · 가까운 킬이면 옆이나 앞에서 천천히)
    const fire = k && c.tape.events.find((e) => e.m.t === 'fire' && e.m.id === k.by && e.m.pid === k.pid);
    if (fire && k.dist > 7) {
      const o = [fire.m.o[0], fire.m.o[1] - 0.16, fire.m.o[2]], d = [k.e[0] - o[0], k.e[1] - o[1], k.e[2] - o[2]], L = Math.hypot(...d) || 1;
      const q = { type: 'ball', id: k.by, to: k.to, o, e: k.e, d: d.map((v) => v / L), ft: fire.t, ht: k.t };
      seek(c.tape, fire.t - 260);
      hero = { mesh: heroMesh(fire.m.k, S.color(info(k.by))), pid: k.pid, by: k.by, q };
      S.scene.add(hero.mesh);
      clip.end = k.t + 1100; clip.slow = (t) => (t < fire.t ? 0.35 : t < k.t ? clamp((k.t - fire.t) / 1500, 0.02, 0.5) : 0.42);
      return cutTo(q);
    }
    seek(c.tape, k.t - 900);
    clip.end = k.t + 900; clip.slow = () => 0.3;
    return cutTo(choose(c.tape, head, k.by, k.to, 1400, k.t, ['side', 'high', 'front'], clip.first));
  }
  seek(c.tape, c.t0);
  clip.end = Math.min(c.t1, (c.kills.length || c.cap ? c.last : c.t1) + (final ? 900 : 1300));
  // 킬 순간만 느리게 (연속 킬은 마지막 것만)
  clip.slow = (t) => { const d = t - c.last; return d < -650 || d > 420 ? 1 : d < -300 ? 1 - (1 - SLOW) * (d + 650) / 350 : d < 200 ? SLOW : SLOW + (1 - SLOW) * (d - 200) / 220; };
}
function heroMesh(kind, color) {
  if (kind === 'rpg') return S.rocketMesh(color);
  return new THREE.Mesh(new THREE.SphereGeometry(kind === 'mg' ? 0.07 : 0.1, 20, 14), new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.35 }));
}
function directClip(dt) {
  const c = clip.c, t = head;
  fallen(c.tape, t);
  if (clip.pass === 1) return;
  const next = c.kills.find((k) => k.t > t - 750) || c.kills[c.kills.length - 1], to = next ? next.to : null;
  const age = shot ? t - shot.t0 : 1e9;
  const s = shot && c.tape.sample(c.by, t, E1);
  occluded = unseen(s) ? occluded + dt : 0;
  const hidden = occluded > 0.35 && age > 900 && !(next && Math.abs(next.t - t) < 700);
  if (!shot || hidden || (shot.to !== to && !(shot.type === 'ots' && next.t - t < 900)) || (age > 3000 && (!next || next.t - t > 1200 || next.t < t))) {
    cutTo(choose(c.tape, t, c.by, to, next && next.t > t ? Math.max(900, next.t - t + 600) : 1500, next && next.t, ['ots', 'side', 'high'], shot ? shot.type : ''));
    clip.first = shot && shot.type;
  } else if (shot.to !== to) { shot.to = to; shot.lock = null; shot.gone = 0; }
}
function clipStep(dt) {
  if (head >= clip.end || (clip.pass === 0 && !clip.c.tape.frames.length)) {
    if (clip.final && clip.pass === 0 && clip.c.kills.length) { if (!wipe) { clip.pass = 1; startPass(); } return; }
    if (wipe) return;
    if (mode === 'replay') return startWipe('', backLive);
    const n = reel.shift();
    if (n) startWipe(n.label, () => openClip(n.c, n.label, n.final)); else finish();
  }
}
function backLive() { closeClip(); mode = 'live'; seek(tape, clock_() - DELAY); shot = null; }
function closeClip() { clip = null; el.classList.remove('replay'); ui.tagT.textContent = '중계'; dropHero(); }
function dropHero() {
  if (!hero) return;
  S.scene.remove(hero.mesh);
  if (!hero.mesh.geometry.userData.shared) { hero.mesh.geometry.dispose(); hero.mesh.material.dispose(); } // (로켓은 모양을 같이 쓰는 것이라 그대로 둠)
  hero = null;
}
let nowMs = 0; const clock_ = () => nowMs;

// 화면을 쓸고 지나가며 장면 바꾸기: 화면이 다 덮인 순간에 fn
function startWipe(text, fn) { if (wipe) return; ui.wipeT.textContent = text || 'PAINTBALL PARTY'; wipe = { t: 0, fn, done: false }; }
function stepWipe(dt) {
  if (!wipe) return;
  wipe.t += dt;
  const T = reduce ? 0.01 : 0.34, H = reduce ? 0.02 : 0.2, t = wipe.t;
  if (t >= T && !wipe.done) { wipe.done = true; wipe.fn(); }
  const x = t < T ? -110 + 110 * (1 - (1 - t / T) ** 3) : t < T + H ? 0 : 110 * ((t - T - H) / T) ** 3;
  ui.wipe.style.transform = 'translateX(' + x.toFixed(1) + '%)';
  if (t >= T * 2 + H) { ui.wipe.style.transform = 'translateX(-110%)'; wipe = null; }
}

// ---------- 글자 ----------
const SPLAT = '<svg viewBox="0 0 24 24"><path d="M12 2c2 0 2.300 3 4 3.600S20 5 21 7s-2 3-2 5 3 3 2.200 5-3.700.8-5.200 2-1.500 3.200-4 3-2.500-2.500-4.300-3.400S3.300 19 2.500 17 5 14.300 5 12.300 2 9.500 3 7.500s3.500-.6 5-1.700S10 2 12 2z" fill="#fff"/></svg>';
function caption(m, id, tk) {
  const a = info(m.id), b = info(id); if (!a || !b) return;
  if (clip && m.id !== clip.c.by) return; // 다시 보기에서는 주인공의 킬만
  if (mode === 'live' && !(shot && (shot.id === m.id || shot.to === id || shot.id === id))) return; // 화면 밖의 킬은 왼쪽 목록에만
  const src = clip ? clip.c.kills : story.acts, k = src.find((q) => (q.k === 'kill') && q.by === m.id && q.to === id && Math.abs(q.t - cur.events[evAt].t) < 5) || {};
  ui.killL.textContent = '';
  const nm = (p) => { const s = h('span', '', ui.killL); s.textContent = p.name; s.style.color = S.color(p); };
  nm(a); ui.killL.insertAdjacentHTML('beforeend', SPLAT); nm(b);
  ui.chips.textContent = '';
  const chip = (t) => { h('span', '', ui.chips).textContent = t; };
  if (tk) chip('팀킬!');
  if (k.n >= 2) chip(k.n === 2 ? '더블 킬' : k.n === 3 ? '트리플 킬' : k.n + '연속 킬');
  if (k.hs) chip('헤드샷');
  if (k.w === 'rpg') chip(k.direct ? 'RPG 직격' : 'RPG');
  if (k.carrier) chip('깃발 저지');
  if (k.dist >= 25) chip(Math.round(k.dist) + 'm');
  if (k.low) chip('체력 ' + (cur.row(m.id, head) || [0, 0, 0, 0, 0, 1])[5] + ' 남기고');
  ui.kill.classList.add('on'); ui.killUntil = clock + (mode === 'live' ? 1.9 : 1.3);
  if (!reduce && ui.killL.animate) ui.kill.animate([{ transform: 'translate(-50%, 0) scale(1.35)', opacity: 0 }, { transform: 'translate(-50%, 0) scale(1)', opacity: 1 }], { duration: 170, easing: 'ease-out' });
}
let plateSig = '';
function hud() {
  if (ui.killUntil && clock > ui.killUntil) { ui.killUntil = 0; ui.kill.classList.remove('on'); }
  const p = shot && shot.id != null && mode !== 'intro' ? info(shot.id) : null, row = p && cur.row(p.id, head);
  const on = !!row && (row[5] > 0 || !!clip);
  const sig = on ? [p.id, row[5], row[6], p.kills, p.deaths, mode].join() : '';
  if (sig === plateSig) return; plateSig = sig;
  ui.plate.classList.toggle('on', on);
  if (!on) return;
  ui.bar.style.background = S.color(p); ui.nm.textContent = p.name;
  ui.st.textContent = clip ? (clip.c.cap ? '깃발 득점' : clip.c.kills.length > 1 ? clip.c.kills[clip.c.kills.length - 1].n + '연속 킬' : '체력 ' + row[5]) : (p.kills || 0) + '킬 ' + (p.deaths || 0) + '데스';
  ui.hpA.style.width = clamp(row[5], 0, 100) + '%'; ui.hpB.style.width = clamp(row[6] || 0, 0, 100 - row[5]) + '%';
  ui.hp.classList.toggle('low', row[5] <= 30);
}

// ---------- 밖에서 부르는 것 ----------
// 맵 담 밖이 텅 비어 보이지 않게 땅을 이어 붙임 (꾸민 맵은 이미 풍경이 있음). 위에서 멀리 보므로 안개도 뒤로 물림
function decorate(world, map) {
  const c = BG[map.theme || 'arena'];
  if (c) {
    const mat = new THREE.MeshLambertMaterial({ color: c }), W = map.w / 2 + 0.6, D = map.d / 2 + 0.6, F = 220;
    for (const [x0, x1, z0, z1] of [[-F, F, -F, -D], [-F, F, D, F], [-F, -W, -D, D], [W, F, -D, D]]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), mat);
      m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, -0.02, (z0 + z1) / 2); m.userData.apron = true; world.add(m);
    }
  }
  if (!map.br) { S.scene.fog.near *= 1.6; S.scene.fog.far *= 1.8; }
  occ = null;
}

// 대기실에서 미리: 고른 맵을 조금씩 지어 둠 (다 지었거나 짓는 중이면 아무것도 안 함)
export function prepare(s) { if (mode === 'off') S.premap(s, (world, map) => { decorate(world, map); occ = new Occ(world, map); occMap = map; }); }
// 새 판. now = performance.now()
export function begin(s, now) {
  snap = s; nowMs = now;
  S.begin(s, decorate);
  if (!occ || occMap !== S.map) { occ = new Occ(S.world, S.map); occMap = S.map; }
  tape = new Tape(); story = new Story(tape, info);
  snapNext.length = 0; reelAt = 0;
  t0 = now; endAt = 0; clip = null; reel = []; reelDone = null; wipe = null; shot = null; cuts = 0; plateSig = 'x';
  ui.wipe.style.transform = 'translateX(-110%)';
  closeClip();
  ui.titleB.textContent = s.mapLabel || ''; ui.titleS.textContent = MODE_TXT[s.mode] + (s.mode === 'br' || s.mode === 'train' ? '' : ' · ' + WEAPON_TXT[s.weapon || 'normal']);
  ui.title.classList.add('on');
  resize();
  mode = 'intro'; cur = tape; seek(tape, now); cutTo(wide(now));
  run();
}
export function push(m, now) {
  if (mode === 'off' || !tape) return;
  if (m.t === 'state') { snapNext.push([now, m]); if (m.phase === 'result' && !endAt) { endAt = now; story.settle(now, true); } return; }
  tape.push(m, now);
  if (m.t !== 'w') story.push(m, now); else if ((tick_++ & 31) === 0) story.settle(now, false);
}
let reelAt = 0;
function startReel() { reelAt = 0; mode = 'reel'; const n = reel.shift(); wipe = null; startWipe(n.label, () => openClip(n.c, n.label, n.final)); }
let tick_ = 0; const snapNext = [];

// 판이 끝난 화면까지 중계가 따라왔을 때 부름: 마지막 킬 → 명장면 → done()
export function finale(done, all) {
  if (!story || !el) return done();
  const list = [], f = all ? null : story.final(endAt || nowMs);
  if (f) list.push({ c: f, label: f.cap ? '결승 득점' : '마지막 킬', final: true });
  let tops = story.clips.filter((c) => !(f && ((f.cap && c.cap === f.cap) || (f.kills.length && c.kills.length === 1 && c.kills[0] === f.kills[0])))).slice(0, all ? 5 : REEL_N);
  tops = tops.reverse(); // 가장 좋은 장면을 맨 뒤에
  tops.forEach((c, i) => list.push({ c, label: tops.length > 1 ? '명장면 ' + (i + 1) + ' / ' + tops.length : '이 판의 명장면' }));
  if (!list.length) { mode = 'hold'; return done(); }
  reel = list; reelDone = done; ui.title.classList.remove('on');
  // 경기의 마지막 순간을 잠깐 보여 준 뒤에 시작 (결과판에서 다시 보기를 누른 것이면 바로)
  reelAt = nowMs + (all ? 0 : 1200);
  if (all) { nowMs = performance.now(); mode = 'reel'; }
  run();
}
export function hasClips() { return !!story && story.clips.length > 0; }
function finish() { reelAt = 0; const d = reelDone; reelDone = null; reel = []; mode = 'hold'; closeClip(); ui.kill.classList.remove('on'); ui.plate.classList.remove('on'); plateSig = 'x'; if (d) d(); }
export function skip() { if (reelDone) { wipe = null; ui.wipe.style.transform = 'translateX(-110%)'; finish(); } }
export function stop() { mode = 'off'; cancelAnimationFrame(raf); raf = 0; reelDone = null; reelAt = 0; reel = []; snapNext.length = 0; }
export function show(on) { visible = on; el.style.display = on ? '' : 'none'; if (on) { resize(); run(); } }
// 지금 화면에 드러나도 되는 사람들 (작은 지도에 표시할 사람). 다시 보기 중이면 null
export function shown() { if (mode !== 'live') return null; const r = new Set(); for (const [id, t] of hot) if (head - t < HOT_MS && seenNow.has(id)) r.add(id); if (shot && shot.id != null && seenNow.has(shot.id)) r.add(shot.id); return r; }

// ---------- 매 화면 ----------
export function step(now, draw = true) {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now; nowMs = now;
  if (mode === 'off') return;
  while (snapNext.length && snapNext[0][0] <= now - DELAY) { const m = snapNext.shift()[1]; if (m.phase !== 'lobby') { snap = m; S.snap(m); } }
  if (reelAt && now >= reelAt) startReel();
  stepWipe(dt);
  let dtw = dt; // 화면 속 시간
  const live = now - DELAY;
  if (mode === 'intro') {
    head = tape.frames.length ? tape.start : now;
    if (now - t0 > DELAY - 1700 && shot.type === 'orbit' && tape.frames.length && !shot.hold) { // 소개 뒷부분: 시작 자리의 사람 앞으로
      const p = snap.players.find((q) => story.human(q.id) && tape.sample(q.id, head)) || snap.players.find((q) => tape.sample(q.id, head));
      const q = p && choose(tape, head, p.id, null, 0, 0, ['front'], ''); if (q) { q.idle = true; cutTo(q); } else shot.hold = true;
    }
    if (shot.type === 'orbit') { const a = shot; a.t0 -= dt * 1000; } // (테이프가 멈춰 있어도 카메라는 돎)
    if (tape.frames.length && live >= tape.start) { mode = 'live'; ui.title.classList.remove('on'); seek(tape, tape.start); shot = null; }
  }
  if (mode === 'live') {
    const t = Math.min(live, endAt ? tape.end + 1500 : Infinity);
    if (t - head > 1500) seek(tape, t); // 창을 가렸다가 돌아옴
    head = Math.max(head, t);
    playEvents(head); direct(head, dt);
  }
  if (mode === 'replay' && !wipe) { // 다시 보는 사이 싸움이 나면 바로 중계로
    const a = story.acts; for (let i = a.length - 1; i >= 0 && a[i].t > live; i--) if (a[i].k !== 'fall' && a[i].t - live < 1500) { startWipe('', backLive); break; }
  }
  if ((mode === 'replay' || mode === 'reel') && clip) {
    dtw = dt * clip.slow(head); head += dtw * 1000;
    playEvents(head); directClip(dtw); clipStep(dt);
  }
  clock += dt;
  if (!cur.frames.length) { aim(dt); if (draw) S.render(); return; }
  pose(dtw);
  if (hero) stepHero(dtw);
  aim(clip ? Math.max(dtw, dt * 0.5) : dt);
  tickFx(dtw); S.tick(dtw, clock);
  if (occ && occ.rev !== (S.world.userData.rev || 0)) occ = new Occ(S.world, S.map, true); // 맵 그림을 늦게 받아 바꿔 끼웠음 (민족교육관) → 카메라가 새 나무 · 처마 속으로 안 들어가게
  hud();
  if (draw) S.render();
}
function stepHero(dt) {
  const q = hero.q, k = clamp((head - q.ft) / Math.max(1, q.ht - q.ft), 0, 1);
  hero.mesh.visible = head >= q.ft - 30 && head < q.ht;
  hero.mesh.position.set(q.o[0] + (q.e[0] - q.o[0]) * k, q.o[1] + (q.e[1] - q.o[1]) * k, q.o[2] + (q.e[2] - q.o[2]) * k);
  if (!hero.aimed) { hero.aimed = true; _d.set(-q.d[0], -q.d[1], -q.d[2]); hero.mesh.quaternion.setFromUnitVectors(V(0, 0, 1), _d); }
  if (hero.mesh.visible && k > 0.02 && k < 0.97 && Math.random() < dt * 260) { const p = hero.mesh.position; drops.push({ x: p.x, y: p.y, z: p.z, vx: q.d[0] * 6 + Math.random() - 0.5, vy: Math.random() * 0.8, vz: q.d[2] * 6 + Math.random() - 0.5, s: 0.012 + Math.random() * 0.022, t: 1.5, floor: -9, color: S.color(info(hero.by)) }); }
}

function run() { if (!raf && visible) { last = performance.now(); raf = requestAnimationFrame(loop); } }
function loop(t) {
  raf = 0;
  if (mode === 'off' || mode === 'hold' || !visible) return;
  raf = requestAnimationFrame(loop);
  if (t - lastDraw < 12) return; // 120Hz 화면이어도 60장이면 충분 (서버 컴퓨터 부담 줄이기)
  if (!pin) tune(t - lastDraw);
  lastDraw = t;
  try { step(performance.now()); errs = 0; } catch (e) { console.error(e); if (++errs >= 5) { errs = 0; fail(false); } } // (여기서 멈춰 버리면 결과판이 안 나오므로 지도로)
}
// 이 컴퓨터가 버거우면 덜 선명하게, 그래도 안 되면 알림 (host.html이 지도로 바꿈)
let raised = false, held = 0, upWait = 25, fQ = 0; // fQ: 19ms 안에 나온 장 수
let baseMs = 0, stuck = false; // stuck: 선명도를 낮춰도 빨라지지 않는 화면 (초당 30장짜리 TV 등) → 흐리게만 되니 그대로 둠
function tune(ms) {
  if (ms > 250) { fN = fSum = fQ = 0; return; }
  fN++; fSum += ms; if (ms < 19) fQ++;
  if (fSum < 1000) return;
  const avg = fSum / fN, own = avg <= 24 && fQ < fN / 2; fN = fSum = fQ = 0; // own: 원래 초당 42~50장으로 보이는 화면(50 · 90 · 100Hz)이라 더 빨라질 수 없음. 60Hz에서 버거운 컴퓨터는 빠른 장이 절반을 넘음
  if (avg <= 19.4 || own) { // 초당 52장 넘게 나옴
    slowRun = 0;
    if (raised && ++held > 10) { raised = false; upWait = 25; } // 올린 채로 10초를 버팀
    if (avg < 17.6 && quality < 1 && ++okRun > upWait) { okRun = 0; raised = true; held = 0; quality = Math.min(1, quality + 0.17); resize(); }
    return;
  }
  okRun = 0;
  if (++slowRun < 2) return;
  if (raised) { raised = false; upWait = Math.min(600, upWait * 2); } // 올렸더니 다시 느려짐 → 다음에는 두 배 기다렸다가 올려 봄 (올렸다 내렸다 하지 않게)
  if (quality > 0.5 && !stuck) { slowRun = 0; if (quality === 1) baseMs = avg; quality = Math.max(0.5, quality - 0.17); return resize(); }
  if (avg > 55) { if (slowRun > 2) fail(true); return; }
  if (!stuck && avg > baseMs * 0.88) { stuck = true; quality = 1; resize(); }
  slowRun = 0; // (늘 조금 느린 화면이 한 번 덜컥했다고 바로 지도로 바뀌지 않게)
}
// 더는 3D로 못 함: 멈추고 host.html에 알림 (slow = 느려서, 아니면 오류)
function fail(slow) { slowRun = 0; if (onFail) onFail(slow); }

// 테스트용
export const debug = { get mode() { return mode; }, get shot() { return shot; }, get head() { return head; }, get cuts() { return cuts; }, get story() { return story; }, get tape() { return tape; }, get clip() { return clip; }, get reel() { return reel; }, get cam() { return cam; }, get occ() { return occ; }, get snap() { return snap; }, get hot() { return hot; }, get quality() { return quality; }, seenNow, stage: S };
