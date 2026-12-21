// 루프탑 라운지 맵(maps.json의 "rooftop")을 만드는 스크립트.
// 맵을 고칠 때는 아래 숫자를 바꾸고 `node tools/rooftop-map.js`를 돌리면 maps.json의 rooftop만 새로 써요.
// (다른 맵 글자는 한 글자도 안 건드림. 배틀로얄 맵 앞에 들어감)
//
// 모양: 해 질 녘 고층 빌딩 옥상. 둘레는 유리 난간이라 도시가 내려다보여요.
// 가운데는 철제 퍼걸러 아래 바 카운터 둘(거점), 북쪽·남쪽 가장자리에 유리 난간에 닿는 인피니티 풀.
// 블루는 서쪽 엘리베이터 홀 앞, 레드는 동쪽에서 시작. 맵 전체가 가운데를 기준으로 점대칭(x,z → -x,-z)이라 두 팀 조건이 같아요.
// 풀(pools)은 땅이 아니라서 빠지면 떨어지지만, 둘레 턱(coping, 0.6m)이 막고 있어서 실제로는 못 들어가요.
// 그림은 public/roofdeco.js (게임 규칙과 무관).
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'public', 'maps.json');
const r2 = (v) => Math.round(v * 1000) / 1000;

const W = 88, D = 50;
const POOL = { x0: -10, x1: 10, z0: -25, z1: -19 }; // 북쪽 풀 (남쪽 풀은 점대칭)
const COPE_T = 0.4, COPE_H = 0.6;                   // 풀 둘레 턱 (0.45m보다 높아서 못 올라섬)
const PG = { x: 4.7, z: 3.7, h: 3.3 };              // 퍼걸러 기둥 자리(±x, ±z)와 높이

const boxes = [], bushes = [], trees = [];
const box = (list, x, z, sx, sz, h, kind) => list.push({ x: r2(x), z: r2(z), sx: r2(sx), sz: r2(sz), h, y0: 0, kind });
const span = (list, x0, x1, z0, z1, h, kind) => box(list, (x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, h, kind);

// ---------- 반쪽: 서쪽(x < 0) 전부 + 가운데 북쪽 띠(z < 0) → 점대칭으로 나머지 반쪽 ----------
const half = { boxes: [], bushes: [], trees: [] };
const B = half.boxes;
const tree = (x, z, s, k) => { box(B, x, z, s, s, 0.9, 'tplanter'); half.trees.push({ x, z, k }); }; // 네모 화분 + 나무 (화분이 막힘)
const bush = (x, z, r) => half.bushes.push({ x, z, r }); // 억새·그라스 화단 (들어가 숨을 수 있음)

// 가운데: 퍼걸러 기둥 넷 중 서쪽 둘 + 바 카운터 하나 (동쪽 둘·카운터 하나는 대칭)
box(B, -PG.x, -PG.z, 0.3, 0.3, PG.h, 'steel');
box(B, -PG.x, PG.z, 0.3, 0.3, PG.h, 'steel');
span(B, -3.3, -2.3, -2.8, 1.2, 1.1, 'bar');

// 블루 진영: 엘리베이터 홀(코어) + 앞 가림막 + 올리브 화분
span(B, -44, -40.4, -4.2, 4.2, 3.6, 'core');
span(B, -31.3, -30.7, -2.6, 2.6, 2.4, 'slat');
tree(-34.5, -9, 1.8, 'olive');
tree(-34.5, 9, 1.8, 'olive');
// 모서리 단풍·올리브
tree(-41.5, -22.5, 2, 'maple');
tree(-41.5, 22.5, 2, 'olive');
// 가운데 길 단풍 화분
tree(-15, 0, 2.2, 'maple');
// 콘크리트 벽(벽면 정원) 둘: 가운데 길 양옆
span(B, -21.6, -21, -9, -3, 2.6, 'cwall');
span(B, -21.6, -21, 3, 9, 2.6, 'cwall');
// 북서 라운지: ㄱ자 소파 + 낮은 탁자
span(B, -31.4, -26.6, -15.3, -14.5, 0.85, 'sofa');
span(B, -31.4, -30.6, -14.5, -11.2, 0.85, 'sofa');
span(B, -29.4, -27.6, -13.4, -12.2, 0.5, 'ctable');
// 남서 화로 라운지: 마주 보는 소파 둘 + 둥근 화로 탁자
span(B, -32.4, -31.6, 11, 15.4, 0.85, 'sofa');
span(B, -26.4, -25.6, 11, 15.4, 0.85, 'sofa');
span(B, -29.8, -28.2, 12.4, 14, 0.5, 'fire');
// 조각 받침 (위에 은빛 고리 조각)
span(B, -22.6, -21.4, -19.6, -18.4, 1.0, 'plinth');
// 덤불(그라스 화단)
bush(-35.5, -16.5, 1.6); bush(-24.5, -6, 1.5); bush(-35.5, 16.5, 1.6); bush(-24.5, 6, 1.5);

// 가운데 북쪽 띠: 풀 둘레 턱, 선베드, 카바나 둘, 낮은 화단
span(B, POOL.x0 - COPE_T, POOL.x1 + COPE_T, POOL.z1, POOL.z1 + COPE_T, COPE_H, 'coping');
span(B, POOL.x0 - COPE_T, POOL.x0, POOL.z0, POOL.z1, COPE_H, 'coping');
span(B, POOL.x1, POOL.x1 + COPE_T, POOL.z0, POOL.z1, COPE_H, 'coping');
for (const x of [-7.6, -5.4, 5.4, 7.6]) span(B, x - 0.4, x + 0.4, -18.9, -17, 0.5, 'lounger');
for (const s of [-1, 1]) { // 카바나: 양옆 나무 가림막 + 데이베드 (지붕은 그림)
  const xa = s < 0 ? -17.8 : 13.2, xb = s < 0 ? -13.2 : 17.8;
  span(B, xa, xa + 0.3, -25, -20.6, 2.3, 'slat');
  span(B, xb - 0.3, xb, -25, -20.6, 2.3, 'slat');
  span(B, xa + 0.7, xb - 0.7, -24.7, -22.4, 0.55, 'daybed');
}
span(B, -4, 4, -12, -10.8, 1.1, 'rplanter');
bush(-10, -11.5, 1.5); bush(10, -11.5, 1.5);

const mir = (o) => Object.assign({}, o, { x: r2(-o.x), z: r2(-o.z) });
boxes.push(...half.boxes, ...half.boxes.map(mir));
bushes.push(...half.bushes, ...half.bushes.map(mir));
trees.push(...half.trees, ...half.trees.map(mir));

// ---------- 풀 물 (땅이 아닌 곳) ----------
const pools = [{ ...POOL }, { x0: -POOL.x1, x1: -POOL.x0, z0: -POOL.z1, z1: -POOL.z0 }];

// ---------- 그림 장식 (게임 규칙과 상관없음) ----------
const mirSpan = (o) => Object.assign({}, o, { x0: r2(-o.x1), x1: r2(-o.x0), z0: r2(-o.z1), z1: r2(-o.z0) });
const decoHalf = [
  { t: 'pool', x0: POOL.x0, x1: POOL.x1, z0: POOL.z0, z1: POOL.z1 },
  { t: 'canopy', x0: -44, x1: -37, z0: -5.8, z1: 5.8, h: 3.1 },
  { t: 'cabana', x0: -17.8, x1: -13.2, z0: -25, z1: -20.3, h: 2.45 },
  { t: 'cabana', x0: 13.2, x1: 17.8, z0: -25, z1: -20.3, h: 2.45 },
  // 바닥 그림: 나무 데크(deck), 짙은 돌(dark)
  { t: 'floor', s: 'deck', x0: -12.6, x1: 12.6, z0: -25, z1: -15.6 },
  { t: 'floor', s: 'deck', x0: -18.6, x1: -12.6, z0: -25, z1: -19.6 },
  { t: 'floor', s: 'deck', x0: 12.6, x1: 18.6, z0: -25, z1: -19.6 },
  { t: 'floor', s: 'dark', x0: -44, x1: -36.4, z0: -7, z1: 7 },
  { t: 'floor', s: 'deck', x0: -33.4, x1: -24.6, z0: -16.4, z1: -9.8 },
  { t: 'floor', s: 'deck', x0: -33.6, x1: -24.4, z0: 9.8, z1: 16.6 },
  // 줄 전구: 퍼걸러 모서리 ↔ 콘크리트 벽 ↔ 카바나 (a·b = [x, y, z])
  { t: 'string', a: [-PG.x, PG.h, -PG.z], b: [-21.3, 2.6, -5.5] },
  { t: 'string', a: [-PG.x, PG.h, PG.z], b: [-21.3, 2.6, 5.5] },
  { t: 'string', a: [-21.3, 2.6, -8.7], b: [-13.5, 2.45, -20.3] },
  { t: 'string', a: [-21.3, 2.6, -3.3], b: [-21.3, 2.6, 3.3] },
  { t: 'string', a: [-PG.x, PG.h, -PG.z], b: [-13.5, 2.45, -20.3] },
  { t: 'string', a: [PG.x, PG.h, -PG.z], b: [13.5, 2.45, -20.3] },
];
const deco = [
  ...decoHalf,
  ...decoHalf.map((o) => (o.t === 'string' ? { t: 'string', a: [-o.a[0], o.a[1], -o.a[2]], b: [-o.b[0], o.b[1], -o.b[2]] } : mirSpan(o))),
  { t: 'pergola', x0: -PG.x - 0.15, x1: PG.x + 0.15, z0: -PG.z - 0.15, z1: PG.z + 0.15, h: PG.h },
  { t: 'floor', s: 'oak', x0: -PG.x - 0.6, x1: PG.x + 0.6, z0: -PG.z - 0.6, z1: PG.z + 0.6 },
];
// 그림 순서: 바닥(floor)은 먼저
deco.sort((a, b) => (a.t === 'floor' ? 0 : 1) - (b.t === 'floor' ? 0 : 1));

const map = {
  name: 'rooftop', label: '루프탑 라운지', w: W, d: D, wallH: 1.15, playerR: 0.4, eye: 1.6, theme: 'rooftop',
  boxes, bushes, trees, river: null, decks: [], holes: [], pools, pitDepth: 1.6, waterName: '수영장',
  site: { x0: -PG.x, x1: PG.x, z0: -PG.z, z1: PG.z }, rpgAt: { x: 0, z: 0 },
  spawns: {
    blue: [{ x: -38, z: -5.5 }, { x: -38, z: 5.5 }, { x: -37.5, z: 0 }],
    red: [{ x: 38, z: 5.5 }, { x: 38, z: -5.5 }, { x: 37.5, z: 0 }],
    all: [{ x: -39, z: -15 }, { x: -38.5, z: 15.5 }, { x: -24, z: -22.5 }, { x: -3, z: -15 }, { x: 39, z: 15 }, { x: 38.5, z: -15.5 }, { x: 24, z: 22.5 }, { x: 3, z: 15 }],
  },
  deco,
};

// maps.json에 넣기: 글자 그대로 끼워 넣어서 다른 맵은 바뀌지 않게
let text = fs.readFileSync(FILE, 'utf8');
const KEY = '"rooftop":';
const at = text.indexOf(KEY);
if (at >= 0) { // 예전 rooftop 지우기 (괄호 짝 맞춰서 끝 찾기)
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
console.log(`rooftop: 상자 ${boxes.length} · 덤불 ${bushes.length} · 나무 ${trees.length} · 물 ${pools.length}칸 → ${FILE}`);
