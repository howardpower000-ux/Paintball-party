// 벚꽃 정원 맵(maps.json의 "blossom")을 만드는 스크립트.
// 맵을 고칠 때는 아래 숫자를 바꾸고 `node tools/blossom-map.js`를 돌리면 maps.json의 blossom만 새로 써요.
// (다른 맵 글자는 한 글자도 안 건드림. 배틀로얄 맵 앞에 들어감)
//
// 모양: 가운데 네모난 연못 + 섬 위 팔각정(거점) + 다리 넷(동서 나무다리, 남북 돌다리).
// 블루는 서쪽 문 안, 레드는 동쪽 문 안에서 시작. 맵 전체가 가운데를 기준으로 점대칭(x,z → -x,-z)이라 두 팀 조건이 같아요.
// 연못(pools)은 땅이 아니라서 빠지면 떨어지지만, 둘레돌(curb)과 다리 난간(rail)이 막고 있어서 실제로는 못 들어가요.
// 봇은 다리로만 섬에 건너가요.
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'public', 'maps.json');
const r2 = (v) => Math.round(v * 1000) / 1000;

const W = 88, D = 52;
const POND = { x0: -16, x1: 16, z0: -12, z1: 12 };
const ISLE = { x0: -6.5, x1: 6.5, z0: -5.5, z1: 5.5 };
const BW = 1.75;           // 다리 반폭 (다리 폭 3.5m, 난간 안쪽 3.1m)
const CURB_H = 0.7, CURB_T = 0.5, RAIL_H = 1.0, RAIL_T = 0.2;
const POST_R = 3.8;        // 팔각정 기둥이 놓인 반지름 (기둥 사이로 봇도 지나감)

const boxes = [], bushes = [], trees = [];
const box = (list, x, z, sx, sz, h, kind) => list.push({ x: r2(x), z: r2(z), sx: r2(sx), sz: r2(sz), h, y0: 0, kind });
// 가로(x) 구간·세로(z) 구간으로 상자 만들기
const span = (list, x0, x1, z0, z1, h, kind) => box(list, (x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, h, kind);

// ---------- 연못 둘레 (모양이 이미 점대칭이라 그대로 넣음) ----------
// 바깥 둘레돌: 다리 자리만 비움
for (const s of [-1, 1]) {
  span(boxes, POND.x0 - CURB_T, -BW, s < 0 ? POND.z0 - CURB_T : POND.z1, s < 0 ? POND.z0 : POND.z1 + CURB_T, CURB_H, 'curb');
  span(boxes, BW, POND.x1 + CURB_T, s < 0 ? POND.z0 - CURB_T : POND.z1, s < 0 ? POND.z0 : POND.z1 + CURB_T, CURB_H, 'curb');
  span(boxes, s < 0 ? POND.x0 - CURB_T : POND.x1, s < 0 ? POND.x0 : POND.x1 + CURB_T, POND.z0 - CURB_T, -BW, CURB_H, 'curb');
  span(boxes, s < 0 ? POND.x0 - CURB_T : POND.x1, s < 0 ? POND.x0 : POND.x1 + CURB_T, BW, POND.z1 + CURB_T, CURB_H, 'curb');
}
// 섬 둘레돌 (섬 가장자리 안쪽)
for (const s of [-1, 1]) {
  span(boxes, ISLE.x0, -BW, s < 0 ? ISLE.z0 : ISLE.z1 - CURB_T, s < 0 ? ISLE.z0 + CURB_T : ISLE.z1, CURB_H, 'curb');
  span(boxes, BW, ISLE.x1, s < 0 ? ISLE.z0 : ISLE.z1 - CURB_T, s < 0 ? ISLE.z0 + CURB_T : ISLE.z1, CURB_H, 'curb');
  span(boxes, s < 0 ? ISLE.x0 : ISLE.x1 - CURB_T, s < 0 ? ISLE.x0 + CURB_T : ISLE.x1, ISLE.z0 + CURB_T, -BW, CURB_H, 'curb');
  span(boxes, s < 0 ? ISLE.x0 : ISLE.x1 - CURB_T, s < 0 ? ISLE.x0 + CURB_T : ISLE.x1, BW, ISLE.z1 - CURB_T, CURB_H, 'curb');
}
// 다리 난간: 동서는 붉은 나무 난간, 남북은 돌난간. 바깥 둘레돌부터 섬 둘레돌까지 이어서 물로 못 내려가게.
for (const s of [-1, 1]) {
  const ax0 = s < 0 ? POND.x0 - CURB_T : ISLE.x1 - CURB_T, ax1 = s < 0 ? ISLE.x0 + CURB_T : POND.x1 + CURB_T;
  span(boxes, ax0, ax1, -BW, -BW + RAIL_T, RAIL_H, 'rail');
  span(boxes, ax0, ax1, BW - RAIL_T, BW, RAIL_H, 'rail');
  const az0 = s < 0 ? POND.z0 - CURB_T : ISLE.z1 - CURB_T, az1 = s < 0 ? ISLE.z0 + CURB_T : POND.z1 + CURB_T;
  span(boxes, -BW, -BW + RAIL_T, az0, az1, RAIL_H, 'srail');
  span(boxes, BW - RAIL_T, BW, az0, az1, RAIL_H, 'srail');
}
// 팔각정 기둥 8개 (축 방향은 비어 있어서 다리에서 곧장 들어감)
for (let k = 0; k < 8; k++) {
  const a = Math.PI / 8 + (k * Math.PI) / 4;
  box(boxes, Math.cos(a) * POST_R, Math.sin(a) * POST_R, 0.45, 0.45, 3, 'post');
}
// 섬 네 모서리 화분 (낮은 엄폐물)
for (const sx of [-1, 1]) for (const sz of [-1, 1]) span(boxes, sx < 0 ? -6 : 4.2, sx < 0 ? -4.2 : 6, sz < 0 ? -5 : 3.6, sz < 0 ? -3.6 : 5, 1.1, 'planter');

// ---------- 반쪽 (서쪽 땅 x < -16.5, 북쪽 띠 z < -12.5) → 점대칭으로 나머지 반쪽 ----------
const half = { boxes: [], bushes: [], trees: [] };
const tree = (x, z, k) => { box(half.boxes, x, z, 0.6, 0.6, 2.6, 'trunk'); half.trees.push(k ? { x, z, k } : { x, z }); };
const bush = (x, z, r) => half.bushes.push({ x, z, r });

// 블루 문: 기둥 둘 + 양옆 돌담 (문 지붕은 그림 장식)
box(half.boxes, -35, -2.45, 0.45, 0.45, 3, 'post');
box(half.boxes, -35, 2.45, 0.45, 0.45, 3, 'post');
span(half.boxes, -35.35, -34.65, 2.65, 10, 2.3, 'dam');
span(half.boxes, -35.35, -34.65, -10, -2.65, 2.3, 'dam');
// 다리 머리 석등
box(half.boxes, -18.2, -3, 0.8, 0.8, 1.5, 'lantern');
box(half.boxes, -18.2, 3, 0.8, 0.8, 1.5, 'lantern');
box(half.boxes, -3, -14.2, 0.8, 0.8, 1.5, 'lantern');
box(half.boxes, 3, -14.2, 0.8, 0.8, 1.5, 'lantern');
// 서쪽 들: 길가 화분, 정원석, 돌담, 벚나무, 철쭉 덤불
box(half.boxes, -28, -3.2, 2.8, 1, 1.1, 'planter');
box(half.boxes, -28, 3.2, 2.8, 1, 1.1, 'planter');
box(half.boxes, -23, -8.5, 2.2, 1.6, 1.5, 'stone');
box(half.boxes, -24.5, 9, 1.8, 2.2, 1.3, 'stone');
box(half.boxes, -28.5, -15.5, 7, 0.7, 2.3, 'dam');
box(half.boxes, -27, 17.5, 0.7, 6, 2.3, 'dam');
box(half.boxes, -39.5, -12.5, 2, 1.6, 1.2, 'stone');
tree(-31, -8); tree(-22, -19); tree(-37.5, -21); tree(-33, 11); tree(-21, 20.5); tree(-39, 19.5, 'pine');
bush(-34, -13.5, 1.5); bush(-20.5, -12.5, 1.4); bush(-23, 14.5, 1.5); bush(-41.5, -22.5, 1.4); bush(-31.5, 21.5, 1.4);
// 북쪽 띠: 돌담 둘, 화분, 정원석, 나무, 덤불
box(half.boxes, -9.5, -19, 6, 0.7, 2.3, 'dam');
box(half.boxes, 9, -21.5, 0.7, 5, 2.3, 'dam');
box(half.boxes, 4.5, -17, 2.6, 1, 1.1, 'planter');
box(half.boxes, -13.5, -15.5, 1.6, 1.6, 1.3, 'stone');
tree(-4, -22.5); tree(14, -16.5); tree(-15, -23, 'pine');
bush(14.5, -21.5, 1.5); bush(-2.5, -18.5, 1.3);

const mir = (o) => Object.assign({}, o, { x: r2(-o.x), z: r2(-o.z) });
boxes.push(...half.boxes, ...half.boxes.map(mir));
bushes.push(...half.bushes, ...half.bushes.map(mir));
trees.push(...half.trees, ...half.trees.map(mir));

// ---------- 연못 물 (땅이 아닌 곳) = 연못 − 섬 − 다리 ----------
const pools = [
  { x0: POND.x0, x1: ISLE.x0, z0: POND.z0, z1: -BW }, { x0: POND.x0, x1: ISLE.x0, z0: BW, z1: POND.z1 },
  { x0: ISLE.x1, x1: POND.x1, z0: POND.z0, z1: -BW }, { x0: ISLE.x1, x1: POND.x1, z0: BW, z1: POND.z1 },
  { x0: ISLE.x0, x1: -BW, z0: POND.z0, z1: ISLE.z0 }, { x0: BW, x1: ISLE.x1, z0: POND.z0, z1: ISLE.z0 },
  { x0: ISLE.x0, x1: -BW, z0: ISLE.z1, z1: POND.z1 }, { x0: BW, x1: ISLE.x1, z0: ISLE.z1, z1: POND.z1 },
];

// ---------- 그림 장식 (게임 규칙과 상관없음) ----------
const deco = [
  { t: 'pond', x0: POND.x0, x1: POND.x1, z0: POND.z0, z1: POND.z1, isle: ISLE },
  { t: 'pavilion', x: 0, z: 0, r: POST_R, h: 3 },
  { t: 'bridge', x0: POND.x0 - 0.9, x1: ISLE.x0 + 0.9, z0: -BW - 0.12, z1: BW + 0.12, s: 'wood' },
  { t: 'bridge', x0: ISLE.x1 - 0.9, x1: POND.x1 + 0.9, z0: -BW - 0.12, z1: BW + 0.12, s: 'wood' },
  { t: 'bridge', x0: -BW - 0.12, x1: BW + 0.12, z0: POND.z0 - 0.9, z1: ISLE.z0 + 0.9, s: 'stone' },
  { t: 'bridge', x0: -BW - 0.12, x1: BW + 0.12, z0: ISLE.z1 - 0.9, z1: POND.z1 + 0.9, s: 'stone' },
  { t: 'gate', x: -35, z: 0, w: 4.9, h: 3 },
  { t: 'gate', x: 35, z: 0, w: 4.9, h: 3 },
  // 바닥 그림: 돌길(slab), 마당 모래(yard), 연못 둘레 산책길(ring)
  { t: 'path', s: 'yard', x0: -44, x1: -34.6, z0: -10, z1: 10 },
  { t: 'path', s: 'yard', x0: 34.6, x1: 44, z0: -10, z1: 10 },
  { t: 'path', s: 'ring', x0: -18.6, x1: 18.6, z0: -14.6, z1: 14.6 },
  { t: 'path', s: 'slab', x0: -35, x1: -18.6, z0: -1.6, z1: 1.6 },
  { t: 'path', s: 'slab', x0: 18.6, x1: 35, z0: -1.6, z1: 1.6 },
  { t: 'path', s: 'slab', x0: -1.6, x1: 1.6, z0: -26, z1: -14.6 },
  { t: 'path', s: 'slab', x0: -1.6, x1: 1.6, z0: 14.6, z1: 26 },
];

const map = {
  name: 'blossom', label: '벚꽃 정원', w: W, d: D, wallH: 3, playerR: 0.4, eye: 1.6, theme: 'blossom',
  boxes, bushes, trees, river: null, decks: [], holes: [], pools, pitDepth: 1.3,
  site: { x0: -5, x1: 5, z0: -4.2, z1: 4.2 }, rpgAt: { x: 0, z: 0 },
  spawns: {
    blue: [{ x: -41, z: -5 }, { x: -41, z: 5 }, { x: -42, z: 0 }],
    red: [{ x: 41, z: 5 }, { x: 41, z: -5 }, { x: 42, z: 0 }],
    all: [{ x: -41, z: -16 }, { x: -40, z: 12.5 }, { x: -25.5, z: -22.5 }, { x: 4, z: -23.5 }, { x: 41, z: 16 }, { x: 40, z: -12.5 }, { x: 25.5, z: 22.5 }, { x: -4, z: 23.5 }],
  },
  deco,
};

// maps.json에 넣기: 글자 그대로 끼워 넣어서 다른 맵은 바뀌지 않게
let text = fs.readFileSync(FILE, 'utf8');
const KEY = '"blossom":';
const at = text.indexOf(KEY);
if (at >= 0) { // 예전 blossom 지우기 (괄호 짝 맞춰서 끝 찾기)
  let i = at + KEY.length, depth = 0, inStr = false;
  for (; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}') { depth--; if (!depth) { i++; break; } }
  }
  if (text[i] === ',') i++;
  text = text.slice(0, at) + text.slice(i);
}
const BR = '"br":{';
if (text.indexOf(BR) < 0) throw new Error('maps.json에서 배틀로얄 맵을 못 찾음');
text = text.replace(BR, KEY + JSON.stringify(map) + ',' + BR);
JSON.parse(text); // 깨지지 않았는지
fs.writeFileSync(FILE, text);
console.log(`blossom: 상자 ${boxes.length} · 덤불 ${bushes.length} · 나무 ${trees.length} · 물 ${pools.length}칸 → ${FILE}`);
