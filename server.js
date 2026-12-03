'use strict';
// Paintball Party — 대기실 + 1인칭 페인트볼 (개인전 / 팀전)
// 실행: node server.js

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');
const { performance } = require('perf_hooks');
const { WebSocketServer } = require('ws');
const qrcode = require('qrcode-generator');
const MAPS = require('./public/maps.json'); // 개인전(ffa) 경기장과 팀전(team) 경기장

const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_PLAYERS = 6;
const NAME_MAX = 10;
const DROP_AFTER_MS = 20000; // 대기실에서 연결이 끊긴 플레이어를 지우기까지의 시간
const TICK_MS = 33; // 위치 동기화 주기 (초당 30회) — 짧을수록 상대가 덜 늦게 보임

// ----- 게임 규칙 (여기 숫자만 바꾸면 밸런스 조정 가능) -----
const ROUND_SEC = Number(process.env.ROUND_SEC) || 180; // 개인전 한 판 길이 (초)
const TEAM_TARGET = Number(process.env.TEAM_TARGET) || 2000; // 팀전 승리 점수
const MAX_HP = 100;
const DAMAGE = 20;          // 한 발 데미지 (5발 맞으면 탈락)
const KILL_POINTS = 100;    // 탈락시키면 얻는 점수
const SITE_POINTS = 25;     // 팀전: 거점 안에 있는 사람 1명당 1초마다 얻는 점수 (적이 같이 있으면 0)
// 깃발 뺏기
const CTF_SEC = Number(process.env.CTF_SEC) || 300;      // 한 판 길이 (5분)
const CTF_TARGET = Number(process.env.CTF_TARGET) || 3;  // 먼저 이 점수를 내면 승리
const FLAG_R = 1.5;            // 깃발을 줍거나 기지에 찍는 거리 (m)
const FLAG_RETURN_MS = 10000;  // 떨어진 깃발이 저절로 돌아가는 시간
const CTF_CAP_POINTS = 300, CTF_RETURN_POINTS = 100, CTF_TAKE_POINTS = 50, CARRIER_KILL_BONUS = 50;
const CTF_RPG_AT = 2;          // 한 팀이 이 점수를 내면 RPG가 가운데에 1개
const RPG_AT = Number(process.env.RPG_AT) || 1000;        // 팀전: 어느 팀이든 이 점수에 처음 도달하면 거점에 RPG 1개가 생김
const RPG_SHOTS = 5;        // RPG 탄수 (재장전 없음)
const RPG_DAMAGE = 100;     // RPG 직격 데미지
const RPG_SPLASH = 80;      // RPG 폭발에 휘말렸을 때 데미지
const MG_MAG = 50;          // 머신건전: 탄창
const MG_RELOAD_MS = 2000;  // 머신건전: 다 쓰면 장전 시간
const RPG_MAG = 5;          // RPG전: 탄창 (거점에 떨어지는 RPG는 5발 쓰면 사라짐)
const RPG_RELOAD_MS = 2500; // RPG전: 다 쓰면 장전 시간
const RELOAD_SLACK_MS = 250; // 폰과 서버 시간 차이를 봐주는 여유
const MG_DAMAGE = 10;       // 머신건 한 발 데미지
const MG_MIN_MS = 50;       // 머신건 연사 제한
const PROJ_LIFE_MS = 4000;  // 쏜 탄환이 유효한 시간
const RPG_RADIUS = 2.5;     // RPG 폭발 반경 (m)
const RPG_MIN_MS = 800;     // RPG 연사 제한
const ITEM_EVERY_MS = Number(process.env.ITEM_MS) || 30000; // 아이템(보호막/투명)이 생기는 간격
const ITEM_MAX = 3;         // 맵에 동시에 있을 수 있는 아이템 수
const SHIELD_HP = 50;       // 보호막 (체력보다 먼저 깎임, 최대 50)
const INVIS_MS = 2500;      // 투명 지속 시간
const PICKUP_R = 1.2;       // 아이템을 줍는 거리 (m)
const REGEN_DELAY_MS = 7000; // 마지막으로 맞은 뒤 이 시간이 지나면 회복 시작
const REGEN_HP = 10;        // 회복이 시작되면 1초마다 차는 체력
const RESPAWN_MS = 5000;    // 부활까지 걸리는 시간
const SPAWN_SAFE_MS = 1500; // 부활 직후 무적 시간
const SHOT_MIN_MS = 150;    // 연사 속도 제한
const HEADSHOT_X = 1.5;     // 헤드샷 데미지 배수
const SNIPE_DAMAGE = 100;   // 저격전: 한 발 데미지 (몸에 맞아도 탈락)
const SNIPE_MIN_MS = 1000;  // 저격전: 연사 제한
const SHOT_BURST_MS = 250;  // 연사 제한 여유: 와이파이가 밀려 한꺼번에 도착한 정상 탄환을 이만큼까지 인정
const REWIND_MS = 400;      // 맞혔다는 보고를 인정하는 최대 과거 (이보다 전에 떠난 자리는 맞은 걸로 치지 않음)
const HIT_SLACK = 1.2;      // 보고된 탄착점과 상대가 지나온 길 사이 허용 거리 (m) = 피격 반지름 0.56 + 여유
const RPG_SLACK = 1.5;      // 폭발 반경에 더하는 여유 (m)
const WORLD_BACKLOG = 4096; // 폰으로 보낼 데이터가 이만큼 밀려 있으면 위치 소식은 건너뜀 (밀린 만큼 계속 늦어지는 것을 막음)
const COLORS = ['#ff3d8b', '#2f8bff', '#3ddc5b', '#ffc21a', '#9b5cff', '#ff7a1a'];

let port = Number(process.env.PORT) || 3000;

// ---------- 네트워크 주소 ----------

function isV4(a) { return a.family === 'IPv4' || a.family === 4; }

function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (isV4(a) && !a.internal && !a.address.startsWith('169.254.')) {
        out.push({ name, address: a.address });
      }
    }
  }
  const rank = (n) => (n === 'en0' ? 0 : /^en\d+$/.test(n) ? 1 : /^(eth|wl)/.test(n) ? 2 : 3);
  out.sort((a, b) => rank(a.name) - rank(b.name));
  return out;
}

function joinUrl() {
  const lan = lanAddresses();
  const host = process.env.HOST_IP || (lan[0] && lan[0].address) || 'localhost';
  return `http://${host}:${port}/`;
}

// 이 컴퓨터에서 온 연결인지 확인 (메인 화면은 이 컴퓨터에서만 열 수 있음)
function isLocal(addr) {
  if (!addr) return false;
  const a = addr.replace(/^::ffff:/, '');
  if (a === '127.0.0.1' || a === '::1') return true;
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) if (i.address === a) return true;
  }
  return false;
}

// ---------- 게임 상태 ----------

const players = new Map(); // key(비밀) -> player
const hosts = new Set();
let nextId = 1;
let phase = 'lobby'; // 'lobby' | 'game' | 'result'
let mode = 'ffa';    // 'ffa' 개인전 | 'team' 팀전 | 'ctf' 깃발 뺏기 | 'train' 훈련장
const teamish = () => mode === 'team' || mode === 'ctf'; // 팀이 나뉘는 모드
let MAP = MAPS.ffa;
// 모드별로 고른 맵 (maps.json의 이름). 팀전은 거점과 팀 리스폰이 있는 맵만 가능.
const mapSel = { ffa: 'ffa', team: 'team', ctf: 'team', train: 'range' };
function mapKey() { return mapSel[mode]; }
function supports(id, md) {
  if (typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(MAPS, id)) return false;
  const m = MAPS[id];
  if (md === 'train') return !!m.train;
  if (md === 'ctf') return !!(m.spawns.blue && m.spawns.red);
  return md === 'team' ? !!(m.site && m.spawns.blue && m.spawns.red) : !!m.spawns.all;
}
const MAP_LIST = Object.keys(MAPS).map((id) => ({ id, label: MAPS[id].label || id, ffa: supports(id, 'ffa'), team: supports(id, 'team'), ctf: supports(id, 'ctf'), train: supports(id, 'train') }));
let endsAt = 0;
let teamScore = { blue: 0, red: 0 };
// 깃발 뺏기 상태. flag.state: 'base' | 'carried' | 'dropped'
let ctf = null;
function newCtf() {
  const base = (team) => { // 팀 리스폰 자리들의 가운데에 가장 가까운 리스폰 자리
    const list = MAP.spawns[team];
    const cx = list.reduce((a, q) => a + q.x, 0) / list.length, cz = list.reduce((a, q) => a + q.z, 0) / list.length;
    return list.slice().sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz))[0];
  };
  const mk = (team) => { const b = base(team); return { team, bx: b.x, bz: b.z, x: b.x, z: b.z, state: 'base', holder: null, dropAt: 0 }; };
  return { score: { blue: 0, red: 0 }, kills: { blue: 0, red: 0 }, flags: { blue: mk('blue'), red: mk('red') }, sudden: false };
}
const other = (t) => (t === 'blue' ? 'red' : 'blue');
const TEAM_KO = { blue: '블루', red: '레드' };
function carrying(p) { return !!ctf && ['blue', 'red'].some((t) => ctf.flags[t].holder === p.id); }
function flagEvent(ev, team, p) { sendAll({ t: 'flag', ev, team, by: p ? p.id : null }); }
function returnFlag(f) { f.state = 'base'; f.x = f.bx; f.z = f.bz; f.holder = null; f.dropAt = 0; }
// 깃발을 든 사람이 죽거나 나가면 그 자리에 떨어뜨림 (물이나 구멍이면 바로 기지로)
function dropFlagOf(p) {
  if (!ctf) return;
  for (const t of ['blue', 'red']) {
    const f = ctf.flags[t];
    if (f.holder !== p.id) continue;
    if (solidGround(p.x, p.z)) { f.state = 'dropped'; f.x = p.x; f.z = p.z; f.holder = null; f.dropAt = Date.now(); flagEvent('drop', t, p); }
    else { returnFlag(f); flagEvent('return', t, null); }
  }
}
function ctfTick(now) {
  for (const t of ['blue', 'red']) {
    const f = ctf.flags[t];
    if (f.state === 'carried') {
      const h = findPlayer(f.holder);
      if (!h || !h.connected || h.hp <= 0) { if (h) dropFlagOf(h); else { returnFlag(f); flagEvent('return', t, null); } continue; }
      f.x = h.x; f.z = h.z;
      // 우리 기지에 찍기: 우리 깃발이 기지에 있어야 득점
      const home = ctf.flags[h.team];
      if (home.state === 'base' && Math.hypot(h.x - home.bx, h.z - home.bz) < FLAG_R) {
        ctf.score[h.team]++; h.score += CTF_CAP_POINTS;
        returnFlag(f);
        flagEvent('cap', h.team, h);
        console.log(`  ${h.name} 깃발 득점! (${ctf.score.blue}:${ctf.score.red})`);
        broadcast();
        if (ctf.score[h.team] >= CTF_TARGET || ctf.sudden) return endGame(h.team);
      }
      continue;
    }
    if (f.state === 'dropped' && now - f.dropAt >= FLAG_RETURN_MS) { returnFlag(f); flagEvent('return', t, null); broadcast(); continue; }
    for (const p of players.values()) {
      if (dummy(p) || p.benched || !p.connected || p.hp <= 0 || Math.hypot(p.x - f.x, p.z - f.z) >= FLAG_R) continue;
      if (p.team === t) { // 우리 깃발: 떨어져 있으면 되찾기
        if (f.state === 'dropped') { returnFlag(f); p.score += CTF_RETURN_POINTS; flagEvent('return', t, p); console.log(`  ${p.name} 깃발 되찾음`); broadcast(); break; }
      } else if (!carrying(p)) { // 상대 깃발: 들기
        if (f.state === 'base') p.score += CTF_TAKE_POINTS;
        f.state = 'carried'; f.holder = p.id; f.dropAt = 0;
        flagEvent('take', t, p); console.log(`  ${p.name} ${TEAM_KO[t]} 깃발 획득`); broadcast(); break;
      }
    }
  }
  if (now >= endsAt && !ctf.sudden) {
    const s = ctf.score, k = ctf.kills;
    if (s.blue !== s.red) return endGame(s.blue > s.red ? 'blue' : 'red');
    if (k.blue !== k.red) return endGame(k.blue > k.red ? 'blue' : 'red');
    ctf.sudden = true; // 점수도 킬도 같으면 연장전: 다음 득점이나 킬을 한 팀이 승리
    sendAll({ t: 'flag', ev: 'sudden', team: null, by: null });
    console.log('  연장전!');
    broadcast();
  }
}
let siteState = 0;   // 0 비어 있음, 1 블루 점령 중, 2 레드 점령 중, 3 교전 중
let siteTickAt = 0;
let winner = null;   // 개인전: 플레이어 id, 팀전: 'blue' | 'red'
let mvp = null;      // 플레이어 id
let items = [];      // { id, kind: 'shield' | 'invis', x, z }
let nextItemAt = 0, nextItemId = 1;
// 대기실 설정 (노트북에서 켜고 끔)
const settings = { rpg: true, ff: false, shield: true, invis: true };
// 전투 종류: 'normal' 일반전 | 'sniper' 저격전 | 'mg' 머신건전 | 'rpg' RPG전 (모두가 같은 기본 무기)
let weapon = 'normal';
const WEAPONS = ['normal', 'sniper', 'mg', 'rpg'];
function baseMag() { return weapon === 'mg' ? MG_MAG : weapon === 'rpg' ? RPG_MAG : 0; }
function refill(p) { p.mag = baseMag(); p.reloadUntil = 0; }
// ---------- 개인 코드 · 기록 · 랭크 ----------
// 기록은 이 폴더의 data/records.json 파일 하나에 저장돼요. (지우면 기록 초기화)
const RECORDS_FILE = process.env.RECORDS_FILE || path.join(__dirname, 'data', 'records.json');
const START_RATING = 1000;
const PLACEMENT_GAMES = 3;   // 배치 판 수
const K_PLACEMENT = 64;      // 배치 판에서는 점수가 크게 움직임
const K_NORMAL = 32;
const PERF_MIN = 0.5, PERF_MAX = 1.5; // 팀전 활약 보정 범위 (기본 점수 변화의 0.5배 ~ 1.5배)
const TIERS = [ // [이 점수 이상, 이름]
  [1500, '마스터'], [1350, '다이아'], [1200, '플래티넘'], [1050, '골드'], [900, '실버'], [-Infinity, '브론즈'],
];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// 총 스킨: 등급 스킨은 지금까지 오른 가장 높은 등급까지, 스페셜 스킨은 스페셜 코드로 해금
const TIER_SKINS = ['브론즈', '실버', '골드', '플래티넘', '다이아', '마스터']; // 레벨 1~6
// 스페셜 코드는 special-codes.json 파일에 둠 (GitHub에는 올라가지 않음 — .gitignore)
// 예: { "코드": "퀀텀" }  · 파일이 없으면 스페셜 코드 없음
let SPECIAL_CODES = {};
try {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'special-codes.json'), 'utf8'));
  for (const [k, v] of Object.entries(raw)) if (typeof v === 'string') SPECIAL_CODES[String(k).trim().toUpperCase()] = v;
} catch (e) { if (e.code !== 'ENOENT') console.error('special-codes.json을 읽지 못했어요:', e.message); } // 헷갈리는 0 O 1 I 제외

let records = {};
try {
  const raw = JSON.parse(fs.readFileSync(RECORDS_FILE, 'utf8'));
  if (raw && raw.players && typeof raw.players === 'object') records = raw.players;
} catch (e) {
  if (e.code !== 'ENOENT') console.error('기록 파일을 읽지 못했어요 (새로 시작해요):', e.message);
}
function saveRecords() {
  try {
    fs.mkdirSync(path.dirname(RECORDS_FILE), { recursive: true });
    const tmp = RECORDS_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, players: records }, null, 1));
    fs.renameSync(tmp, RECORDS_FILE); // 저장 도중 꺼져도 파일이 깨지지 않게
  } catch (e) { console.error('기록을 저장하지 못했어요:', e.message); }
}
function normCode(raw) {
  const s = String(raw == null ? '' : raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z0-9]{6}$/.test(s) ? s.slice(0, 3) + '-' + s.slice(3) : null;
}
function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 6; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    c = c.slice(0, 3) + '-' + c.slice(3);
    if (!records[c]) return c;
  }
}
function newRecord(name) {
  const code = newCode();
  records[code] = { code, name, r: START_RATING, g: 0, w: 0, k: 0, d: 0, hs: 0, mvp: 0, best: 0, last: 0, created: Date.now() };
  saveRecords();
  return records[code];
}
function tierLevel(rec) { // 0: 배치 중, 1: 브론즈 … 6: 마스터
  if (!rec || rec.g < PLACEMENT_GAMES) return 0;
  return 6 - TIERS.findIndex((t) => rec.r >= t[0]);
}
function skinsOf(rec) {
  const peak = Math.max(rec.peak || 0, tierLevel(rec));
  return ['default', ...TIER_SKINS.slice(0, peak), ...(rec.special || [])];
}
function tierOf(rec) {
  if (!rec) return null;
  if (rec.g < PLACEMENT_GAMES) return '배치 ' + rec.g + '/' + PLACEMENT_GAMES;
  return TIERS.find((t) => rec.r >= t[0])[1];
}
function rankInfo(p) {
  const rec = p.code && records[p.code];
  if (!rec) return null;
  return { r: rec.r, g: rec.g, t: tierOf(rec), placed: rec.g >= PLACEMENT_GAMES, d: p.lastDelta == null ? null : p.lastDelta, pt: p.lastDelta == null ? null : p.prevTier };
}
function myRecord(p) {
  const rec = p.code && records[p.code];
  if (!rec) return null;
  const skins = skinsOf(rec);
  return { code: rec.code, r: rec.r, t: tierOf(rec), placed: rec.g >= PLACEMENT_GAMES, g: rec.g, w: rec.w, k: rec.k, d: rec.d, hs: rec.hs, mvp: rec.mvp, best: rec.best,
    skins, skin: skins.includes(rec.skin) ? rec.skin : 'default', next: TIER_SKINS[Math.max(rec.peak || 0, tierLevel(rec))] || null };
}
function rankList() { // 메인 화면 순위표 (배치 끝난 사람 먼저, 점수 순)
  return Object.values(records)
    .filter((r) => r.g > 0)
    .sort((a, b) => (b.g >= PLACEMENT_GAMES) - (a.g >= PLACEMENT_GAMES) || b.r - a.r || b.g - a.g)
    .map((r) => ({ code: r.code, name: r.name, r: r.r, t: tierOf(r), placed: r.g >= PLACEMENT_GAMES, g: r.g, w: r.w, k: r.k, d: r.d, hs: r.hs, mvp: r.mvp, best: r.best }));
}
function sendRanks() { const data = JSON.stringify({ t: 'ranks', list: rankList() }); for (const ws of hosts) if (ws.readyState === 1) ws.send(data); }

// 실력형 랭크 (엘로 방식): 이기면 오르고 지면 떨어짐. 강한 상대를 이기면 더 많이 오름.
function rateGame() {
  const ppl = [...players.values()].filter((p) => !p.bot && p.connected && p.code && records[p.code]); // 끝까지 남은 사람만
  for (const p of players.values()) p.lastDelta = null;
  if ([...players.values()].some((p) => p.ai)) return false; // 봇이 있는 판은 랭크·기록에 넣지 않음
  if (mode === 'train' || ppl.length < 2) return false;
  const exp = (ra, rb) => 1 / (1 + Math.pow(10, (rb - ra) / 400));
  const kOf = (rec) => (rec.g < PLACEMENT_GAMES ? K_PLACEMENT : K_NORMAL);
  const delta = new Map();
  if (teamish()) {
    const side = { blue: ppl.filter((p) => p.team === 'blue'), red: ppl.filter((p) => p.team === 'red') };
    if (!side.blue.length || !side.red.length) return false; // 한 팀이 비면 기록하지 않음
    const avg = (arr) => arr.reduce((s, p) => s + records[p.code].r, 0) / arr.length;
    const rb = avg(side.blue), rr = avg(side.red);
    // 팀 안에서의 활약(개인 점수 비율)에 따라 0.5배 ~ 1.5배
    //  이긴 팀: 많이 기여할수록 더 많이 오름 / 진 팀: 많이 기여할수록 덜 떨어짐
    const total = { blue: side.blue.reduce((a, p) => a + p.score, 0), red: side.red.reduce((a, p) => a + p.score, 0) };
    for (const p of ppl) {
      const mine = p.team === 'blue' ? rb : rr, theirs = p.team === 'blue' ? rr : rb;
      const sc = winner === p.team ? 1 : winner ? 0 : 0.5;
      const base = kOf(records[p.code]) * (sc - exp(mine, theirs));
      const n = side[p.team].length, sum = total[p.team];
      const rel = n > 1 && sum > 0 ? p.score / sum * n : 1; // 1 = 팀 평균만큼 기여
      const f = Math.max(PERF_MIN, Math.min(PERF_MAX, 0.5 + 0.5 * rel));
      delta.set(p, base >= 0 ? base * f : base * (2 - f));
    }
  } else {
    // 개인전: 순위로 모든 상대와 1:1 비교한 결과의 평균
    const key = (p) => [p.score, p.kills, -p.deaths];
    const cmp = (a, b) => { const x = key(a), y = key(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : 0; return 0.5; };
    for (const p of ppl) {
      let sum = 0;
      for (const q of ppl) if (q !== p) sum += cmp(p, q) - exp(records[p.code].r, records[q.code].r);
      delta.set(p, kOf(records[p.code]) * sum / (ppl.length - 1));
    }
  }
  const order = ppl.slice().sort((a, b) => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths);
  for (const p of ppl) {
    const rec = records[p.code];
    p.prevTier = tierOf(rec); // 이번 판 전 등급 (승급·강등 표시용)
    const d = Math.round(delta.get(p));
    rec.r = Math.max(0, rec.r + d);
    rec.g++; rec.k += p.kills; rec.d += p.deaths; rec.hs += p.hs || 0;
    rec.best = Math.max(rec.best, p.kills);
    if (teamish() ? winner === p.team : order[0] === p) rec.w++;
    if (mvp === p.id) rec.mvp++;
    rec.name = p.name; rec.last = Date.now();
    rec.peak = Math.max(rec.peak || 0, tierLevel(rec)); // 한 번 오른 등급의 스킨은 강등돼도 유지
    p.lastDelta = d;
  }
  saveRecords();
  console.log('  랭크 반영: ' + ppl.map((p) => `${p.name} ${p.lastDelta >= 0 ? '+' : ''}${p.lastDelta}`).join(', '));
  return true;
}

let rpg = null;      // null | { x, z } 바닥에 있음 | { holder: id, ammo }
let rpgSpawned = false;

function snapshot() {
  return {
    t: 'state',
    phase, mode, weapon, map: mapKey(), mapLabel: MAPS[mapKey()].label, maps: MAP_LIST,
    max: MAX_PLAYERS,
    teamScore, target: TEAM_TARGET, winner, mvp, settings,
    ctf: ctf ? { score: ctf.score, kills: ctf.kills, target: CTF_TARGET, sec: CTF_SEC, bases: { blue: [ctf.flags.blue.bx, ctf.flags.blue.bz], red: [ctf.flags.red.bx, ctf.flags.red.bz] }, sudden: ctf.sudden } : { target: CTF_TARGET, sec: CTF_SEC },
    solo, botLevel, botLevels: Object.fromEntries(Object.entries(BOT_LEVELS).map(([k, v]) => [k, v.label])),
    players: [...players.values()].filter((p) => !(p.benched && phase !== 'lobby')).map((p) => ({
      id: p.id, name: p.name, color: p.color, team: p.team, connected: p.connected, bot: !!p.bot, ai: p.ai ? 1 : 0,
      score: Math.round(p.score), kills: p.kills, deaths: p.deaths, rk: p.bot ? null : rankInfo(p),
    })),
  };
}

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

// 전체 상태 보내기: 같은 순간에 여러 번 불려도 한 번만 보냄. 게임 중에는 0.1초에 최대 한 번.
const STATE_GAP_MS = 100;
let statePending = false, stateSentAt = 0;
function broadcast() {
  if (statePending) return;
  statePending = true;
  const wait = phase === 'game' ? Math.max(0, stateSentAt + STATE_GAP_MS - Date.now()) : 0;
  const flush = () => {
    statePending = false; stateSentAt = Date.now();
    const data = JSON.stringify(snapshot());
    for (const ws of hosts) if (ws.readyState === 1) ws.send(data);
    for (const p of players.values()) if (p.ws && p.ws.readyState === 1) p.ws.send(data);
  };
  if (wait > 0) setTimeout(flush, wait); else setImmediate(flush);
}

function cleanName(raw) {
  const s = String(raw == null ? '' : raw)
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(s).slice(0, NAME_MAX).join('').trim();
}

function uniqueName(name, selfKey) {
  const taken = new Set();
  for (const p of players.values()) if (p.key !== selfKey) taken.add(p.name);
  if (!taken.has(name)) return name;
  for (let n = 2; n < 100; n++) {
    const suffix = String(n);
    const base = Array.from(name).slice(0, NAME_MAX - suffix.length).join('');
    if (!taken.has(base + suffix)) return base + suffix;
  }
  return name;
}

function freeColor() {
  const used = new Set([...players.values()].map((p) => p.color));
  return COLORS.find((c) => !used.has(c)) || COLORS[0];
}

// 인원이 적은 팀으로 배정 (같으면 블루)
function smallerTeam() {
  let b = 0, r = 0;
  for (const p of players.values()) { if (p.team === 'blue') b++; else r++; }
  return r < b ? 'red' : 'blue';
}

function removePlayer(p, reason) {
  clearTimeout(p.dropTimer);
  if (phase === 'game') dropRpgOf(p);
  players.delete(p.key);
  if (p.ws) {
    send(p.ws, { t: 'you', id: null, reason: reason || null });
    p.ws.player = null;
  }
}

function attach(ws, p) {
  if (p.ws && p.ws !== ws) {
    const old = p.ws;
    old.player = null;
    send(old, { t: 'error', code: 'replaced' });
    old.close();
  }
  clearTimeout(p.dropTimer);
  p.ws = ws;
  p.connected = true;
  ws.player = p;
  send(ws, { t: 'you', id: p.id, name: p.name, color: p.color, rec: myRecord(p) });
  if (phase === 'game') send(ws, { t: 'spawn', x: p.x, z: p.z, yaw: p.yaw });
}

function validKey(k) { return typeof k === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(k); }

function onPlayerMessage(ws, m) {
  if (m.t === 'hello') {
    const p = validKey(m.key) ? players.get(m.key) : null;
    if (p) { attach(ws, p); broadcast(); }
    else { send(ws, { t: 'you', id: null }); send(ws, snapshot()); }
    return;
  }
  if (m.t === 'join') {
    if (!validKey(m.key)) return send(ws, { t: 'error', code: 'bad_key' });
    const name = cleanName(m.name);
    if (!name) return send(ws, { t: 'error', code: 'bad_name' });
    let p = players.get(m.key);
    // 개인 코드: 직접 입력한 코드(claim)는 꼭 있어야 하고, 폰에 저장된 코드는 없으면 새로 만들어 줌
    let code = normCode(m.code);
    if (m.claim) {
      if (!code || !records[code]) return send(ws, { t: 'error', code: 'bad_code' });
      if (p && p.code !== code && phase !== 'lobby') return send(ws, { t: 'error', code: 'code_in_game' });
    } else if (code && !records[code]) code = null;
    const holder = code && [...players.values()].find((q) => q.code === code && q.key !== m.key);
    if (holder) {
      if (m.claim) return send(ws, { t: 'error', code: 'code_in_use' });
      code = null;
    }
    if (p) {
      p.name = uniqueName(name, p.key); // 닉네임 변경
      if (code && code !== p.code) p.code = code;
      if (!p.code) p.code = newRecord(p.name).code;
      records[p.code].name = p.name; saveRecords();
      attach(ws, p);
    } else {
      if (phase !== 'lobby') return send(ws, { t: 'error', code: 'in_game' });
      if (players.size >= MAX_PLAYERS && aiBots().length) players.delete(aiBots().pop().key); // 사람이 오면 봇 자리를 내줌
      if (players.size >= MAX_PLAYERS) return send(ws, { t: 'error', code: 'full' });
      p = { key: m.key, id: nextId++, name: uniqueName(name, m.key), color: freeColor(), team: smallerTeam(),
            ws: null, connected: false, dropTimer: null,
            x: 0, z: 0, yaw: 0, pitch: 0, score: 0, kills: 0, deaths: 0,
            hp: MAX_HP, respawnAt: 0, safeUntil: 0, lastShot: 0, regenAt: 0, mag: 0, reloadUntil: 0, proj: new Map() };
      p.code = code || newRecord(p.name).code;
      if (records[p.code].name !== p.name) { records[p.code].name = p.name; saveRecords(); }
      players.set(p.key, p);
      attach(ws, p);
      console.log(`+ ${p.name} 참가 (${players.size}/${MAX_PLAYERS})`);
    }
    broadcast();
    sendRanks();
    return;
  }
  if (m.t === 'pos') {
    const p = ws.player;
    if (!p || phase !== 'game' || p.hp <= 0) return;
    const lim = (v, half) => Math.max(-half, Math.min(half, v));
    if ([m.x, m.z, m.yaw, m.pitch].every(Number.isFinite)) {
      p.x = lim(m.x, MAP.w / 2 - MAP.playerR);
      p.z = lim(m.z, MAP.d / 2 - MAP.playerR);
      p.yaw = m.yaw;
      p.pitch = lim(m.pitch, 1.5);
      remember(p, Date.now());
      p.posAt = performance.now();
      // 다리가 아닌 곳으로 강을 건너면 낙사. 폰이 '떨어지는 중'(f)이라고 알렸고 가장자리 1cm 안이면 폰 판단을 따름
      // (폰은 좌표를 반올림해서 보내므로, 경계선 위에서는 폰과 서버 판단이 엇갈릴 수 있음)
      if (!onGround(p.x, p.z) || (m.f === 1 && atEdge(p.x, p.z))) fallDeath(p);
    }
    return;
  }
  if (m.t === 'team') { // 대기실에서 자기 팀 바꾸기
    const p = ws.player;
    if (p && phase === 'lobby') { p.team = p.team === 'blue' ? 'red' : 'blue'; broadcast(); }
    return;
  }
  if (m.t === 'skin') { // 총 스킨 고르기 (내 화면에만 보임)
    const p = ws.player, rec = p && p.code && records[p.code];
    if (!rec || typeof m.s !== 'string' || !skinsOf(rec).includes(m.s)) return;
    rec.skin = m.s; saveRecords();
    return send(ws, { t: 'you', id: p.id, name: p.name, color: p.color, rec: myRecord(p) });
  }
  if (m.t === 'special') { // 스페셜 코드 입력
    const p = ws.player, rec = p && p.code && records[p.code];
    if (!rec) return;
    const now = Date.now();
    if (now - (p.lastSpecialTry || 0) < 1000) return; // 너무 빠른 연속 입력 막기
    p.lastSpecialTry = now;
    const skin = SPECIAL_CODES[String(m.code || '').trim().toUpperCase()];
    if (!skin) return send(ws, { t: 'special', ok: false });
    rec.special = [...new Set([...(rec.special || []), skin])];
    rec.skin = skin; saveRecords();
    console.log(`  ${p.name} 스페셜 스킨 해금: ${skin}`);
    send(ws, { t: 'special', ok: true, skin });
    return send(ws, { t: 'you', id: p.id, name: p.name, color: p.color, rec: myRecord(p) });
  }
  if (m.t === 'ping') return send(ws, { t: 'pong', c: Number(m.c) || 0 }); // 지연 측정
  if (m.t === 'solo' || m.t === 'soloAgain' || m.t === 'soloLobby') return onSolo(ws.player, m);
  if (m.t === 'fire') return onFire(ws.player, m);
  if (m.t === 'hit') return onHit(ws.player, m);
  if (m.t === 'boom') return onBoom(ws.player, m);
  if (m.t === 'shot') return onShot(ws.player, m);
  if (m.t === 'leave') {
    const p = ws.player;
    if (p) { removePlayer(p); console.log(`- ${p.name} 나감`); broadcast(); }
  }
}

function shuffled(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function sendAll(msg) {
  const data = JSON.stringify(msg);
  for (const ws of hosts) if (ws.readyState === 1) ws.send(data);
  for (const p of players.values()) if (p.ws && p.ws.readyState === 1) p.ws.send(data);
}

// 발 디딜 곳이 있는지: 얼음 구멍, 강·협곡(다리 위는 괜찮음). 움직이는 다리는 펴져 있을 때만.
const BRIDGE_OPEN_MS = 20000, BRIDGE_CLOSED_MS = 10000;
let bridgeOpen = true;
function onGround(x, z) {
  for (const h of MAP.holes || []) if ((x - h.x) ** 2 + (z - h.z) ** 2 < h.r * h.r) return false;
  const r = MAP.river || MAP.canyon;
  if (!r || x <= r.x0 || x >= r.x1) return true;
  return (MAP.decks || []).some((d) => z >= d.z0 && z <= d.z1 && x >= d.x0 && x <= d.x1 && (d.kind !== 'moving' || bridgeOpen));
}
function atEdge(x, z) {
  const E = 0.01;
  return !onGround(x + E, z) || !onGround(x - E, z) || !onGround(x, z + E) || !onGround(x, z - E);
}
// 각 플레이어가 최근에 지나온 길 (시각, x, z를 차례로 넣은 배열). 맞혔다는 보고가 오면 이 길과 견줘 봄.
function remember(p, now) {
  const h = p.hist || (p.hist = []);
  h.push(now, p.x, p.z);
  while (h.length > 3 && h[3] <= now - REWIND_MS) h.splice(0, 3); // 기억 구간이 시작될 때의 위치 하나는 남김
}
function distSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const k = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - (ax + dx * k), pz - (az + dz * k));
}
// (x, z)가 t가 최근 REWIND_MS 동안 지나온 길에서 r 이내인지.
// 쏜 사람 화면에는 상대가 조금 과거 위치로 보이므로 그만큼은 인정하되, 오래전에 떠난 자리는 인정하지 않음.
function wasNear(t, x, z, r, now) {
  let bx = t.x, bz = t.z;
  if (Math.hypot(bx - x, bz - z) <= r) return true;
  const h = t.hist || [], from = now - REWIND_MS;
  for (let i = h.length - 3; i >= 0; i -= 3) {
    if (distSeg(x, z, h[i + 1], h[i + 2], bx, bz) <= r) return true;
    if (h[i] <= from) break;
    bx = h[i + 1]; bz = h[i + 2];
  }
  return false;
}
function hasMovingBridge() { return (MAP.decks || []).some((d) => d.kind === 'moving'); }
// 아이템을 놓아도 되는 곳: 주변 1m까지 땅이고, 움직이는 다리 위가 아닌 곳
function solidGround(x, z) {
  for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) if (!onGround(x + dx, z + dz)) return false;
  return !(MAP.decks || []).some((d) => d.kind === 'moving' && x >= d.x0 - 1 && x <= d.x1 + 1 && z >= d.z0 - 1 && z <= d.z1 + 1);
}

function inSite(p) {
  const s = MAP.site;
  return !!s && p.x >= s.x0 && p.x <= s.x1 && p.z >= s.z0 && p.z <= s.z1;
}

function placeAt(p, s) {
  p.x = s.x; p.z = s.z; p.pitch = 0;
  p.yaw = Math.atan2(s.x, s.z); // 맵 가운데를 바라보게
  p.hp = MAX_HP; p.respawnAt = 0; p.regenAt = 0; p.shield = 0; p.invisUntil = 0; refill(p);
  p.safeUntil = Date.now() + SPAWN_SAFE_MS;
  p.hist = []; remember(p, Date.now()); p.posAt = performance.now();
  send(p.ws, { t: 'spawn', x: p.x, z: p.z, yaw: p.yaw });
}

function isEnemy(a, b) {
  if (a === b) return false;
  if (mode === 'train') return !!a.bot !== !!b.bot; // 훈련장: 표적만 맞힐 수 있음
  return !teamish() || a.team !== b.team;
}
// 맞힐 수 있는 상대: 적, 또는 팀킬이 켜져 있으면 팀원도 (자기 자신은 제외)
function canHurt(a, b) { return a !== b && (isEnemy(a, b) || (settings.ff && mode !== 'train')); }

// 리스폰: 개인전은 맵 구석, 팀전은 자기 팀 끝. 그중 살아 있는 적에게서 가장 먼 곳.
function pickSpawn(p) {
  const list = teamish() ? MAP.spawns[p.team] : mode === 'train' ? MAP.spawns.train : MAP.spawns.all;
  let best = list[0], bestD = -1;
  for (const s of shuffled(list)) {
    let d = Infinity;
    for (const o of players.values()) {
      if (!o.connected || o.hp <= 0) continue;
      if (o === p) continue;
      // 같은 자리에 겹쳐 태어나지 않도록 아군과도 거리를 봄
      const dist = Math.hypot(o.x - s.x, o.z - s.z);
      d = Math.min(d, isEnemy(p, o) ? dist : dist + 30);
    }
    if (d > bestD) { bestD = d; best = s; }
  }
  return best;
}

// ----- 훈련장: 서버가 움직이는 표적 (쏘지 않음) -----
const BOT_RESPAWN_MS = 2000; // 표적이 쓰러졌다가 다시 서는 시간
const BOT_HEAL_MS = 3000;    // 표적이 마지막으로 맞은 뒤 체력을 다시 채우는 시간
const PAD_RESPAWN_MS = 4000; // 훈련장 아이템이 다시 생기는 시간
let gameStartAt = 0, rpgNextAt = 0;

function removeBots() { // 훈련장 표적만 지움 (AI 봇은 대기실에 남음)
  for (const p of [...players.values()]) if (dummy(p)) players.delete(p.key);
}

function addBots() {
  (MAP.dummies || []).forEach((d, i) => {
    const key = 'bot-' + i;
    players.set(key, {
      key, id: nextId++, name: d.name, color: '#9aa0a6', team: 'red', bot: true,
      ws: null, connected: true, dropTimer: null,
      home: { x: d.x, z: d.z }, move: d.move || null,
      x: d.x, z: d.z, yaw: Math.PI / 2, pitch: 0, score: 0, kills: 0, deaths: 0,
      hp: MAX_HP, shield: 0, invisUntil: 0, respawnAt: 0, safeUntil: 0, lastShot: 0, regenAt: 0, mag: 0, reloadUntil: 0, proj: new Map(),
    });
  });
}

// ======================= AI 봇 =======================
// 서버가 직접 움직이는 상대. 사람과 같은 총·데미지·속도 규칙을 따르고, 벽 너머를 보거나 백발백중으로 쏘지 않음.
// 난이도는 "사람 같은 실수"의 정도로 조절: 반응 시간, 조준 오차, 미리 보고 쏘기, 헤드샷, 피하기, 시야, 후퇴.
const BOT_LEVELS = {
  normal: { label: '보통', react: 650, sigma: 0.05, distK: 0.0011, lead: 0.45, head: 0.08, gap: 400, strafe: 0.35, fov: 100, hear: 16, retreat: 0, turn: 5, scope: 1500, keep: 0 },
  hard: { label: '어려움', react: 380, sigma: 0.03, distK: 0.0007, lead: 0.8, head: 0.25, gap: 280, strafe: 0.75, fov: 125, hear: 26, retreat: 30, turn: 8, scope: 950, keep: 8 },
  hell: { label: '지옥', react: 220, sigma: 0.017, distK: 0.00045, lead: 1.0, head: 0.5, gap: 215, strafe: 1.0, fov: 150, hear: 36, retreat: 40, turn: 12, scope: 650, keep: 9 },
};
const BOT_NAMES = ['번개', '도토리', '망고', '콩떡', '호떡', '감자', '치즈', '모찌', '쿠키', '두부', '라떼', '젤리', '만두', '누룽지'];
const BOT_SPEED = 7.0;        // 사람과 같은 이동 속도 (m/s)
const BOT_SIGHT = 55;         // 볼 수 있는 최대 거리 (m)
const BOT_EYE = 1.55, BOT_CHEST = 1.0, BOT_HEADY = 1.45;
const HIT_R_S = 0.5625, HIT_H_S = 1.75, HEAD_Y_S = 1.2; // 폰과 같은 피격 범위
const SPEED_BASIC = 165, SPEED_MG = 132, SPEED_RPG = 55;
let botLevel = 'normal';
let solo = false;            // 폰에서 "혼자 하기"로 시작한 판
let nav = null;              // 맵 길찾기 격자
let botPid = 1;
const dummy = (p) => !!p.bot && !p.ai; // 훈련장 표적
const aiBots = () => [...players.values()].filter((p) => p.ai);
const humans = () => [...players.values()].filter((p) => !p.bot);

function addAiBot(team, lvl) {
  if (players.size >= MAX_PLAYERS) return null;
  const used = new Set([...players.values()].map((p) => p.name));
  const name = '🤖 ' + (shuffled(BOT_NAMES).find((n) => !used.has('🤖 ' + n)) || '봇' + nextId);
  const usedColors = new Set([...players.values()].map((p) => p.color));
  const key = 'ai-' + nextId;
  const p = {
    key, id: nextId++, name, color: COLORS.find((c) => !usedColors.has(c)) || COLORS[nextId % COLORS.length],
    team: team || smallerTeam(), bot: true, ai: true, ws: null, connected: true, dropTimer: null,
    x: 0, z: 0, yaw: 0, pitch: 0, score: 0, kills: 0, deaths: 0,
    hp: MAX_HP, shield: 0, invisUntil: 0, respawnAt: 0, safeUntil: 0, lastShot: 0, regenAt: 0, mag: 0, reloadUntil: 0, proj: new Map(),
    b: null, lvl: BOT_LEVELS[lvl] ? lvl : null, // lvl: 테스트용 개별 난이도 (평소엔 전체 난이도를 따름)
  };
  players.set(key, p);
  return p;
}
function removeAiBots() { for (const p of aiBots()) players.delete(p.key); }

// ---------- 맵 기하: 시야·탄환이 막히는지 ----------
function segBox(o, d, len, b) { // 선분(o + d*t, 0<=t<=len) 과 상자의 첫 교차 t (없으면 Infinity)
  const lo = [b.x - b.sx / 2, b.y0 || 0, b.z - b.sz / 2], hi = [b.x + b.sx / 2, (b.y0 || 0) + b.h, b.z + b.sz / 2];
  let t0 = 0, t1 = len;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < lo[i] || o[i] > hi[i]) return Infinity; continue; }
    let a = (lo[i] - o[i]) / d[i], c = (hi[i] - o[i]) / d[i];
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, c);
    if (t0 > t1) return Infinity;
  }
  return t0;
}
function segCircle(o, d, len, cx, cz, r, yTop) { // 나무 기둥 같은 세로 원기둥
  const fx = o[0] - cx, fz = o[2] - cz, a = d[0] * d[0] + d[2] * d[2];
  if (a < 1e-9) return Infinity;
  const bq = fx * d[0] + fz * d[2], c = fx * fx + fz * fz - r * r, disc = bq * bq - a * c;
  if (disc < 0) return Infinity;
  const t = (-bq - Math.sqrt(disc)) / a;
  if (t < 0 || t > len) return Infinity;
  return o[1] + d[1] * t <= yTop ? t : Infinity;
}
// 탄환이 처음 부딪히는 거리 (상자·나무·바깥 벽·바닥)
function rayWorld(o, d, maxLen) {
  let best = maxLen;
  for (const b of MAP.boxes) { const t = segBox(o, d, best, b); if (t < best) best = t; }
  for (const tr of MAP.trees || []) { const t = segCircle(o, d, best, tr.x, tr.z, 0.45, 4.5); if (t < best) best = t; }
  const hw = MAP.w / 2, hd = MAP.d / 2;
  for (const [i, lim] of [[0, hw], [0, -hw], [2, hd], [2, -hd]]) if (Math.abs(d[i]) > 1e-9) { const t = (lim - o[i]) / d[i]; if (t > 0 && t < best) best = t; }
  if (d[1] < -1e-6) { const t = -o[1] / d[1]; if (t > 0 && t < best) best = t; }
  return best;
}
// 눈으로 보이는지 (덤불도 시야를 가림)
function canSee(ax, az, bx, bz, by) {
  const o = [ax, BOT_EYE, az], dx = bx - ax, dy = by - BOT_EYE, dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.01) return true;
  const d = [dx / len, dy / len, dz / len];
  if (rayWorld(o, d, len) < len - 0.3) return false;
  for (const bu of MAP.bushes || []) {
    const t = segCircle(o, d, len, bu.x, bu.z, bu.r * 0.85, 2.0);
    if (t < len - 0.3 && Math.hypot(bx - bu.x, bz - bu.z) > bu.r * 0.85) return false; // 덤불 너머
  }
  return true;
}
function inBushS(x, z) { return (MAP.bushes || []).some((bu) => Math.hypot(x - bu.x, z - bu.z) < bu.r * 0.85); }

// ---------- 길찾기 격자 (1m 칸) ----------
function buildNav() {
  const CELL = 1, W = Math.floor(MAP.w / CELL), D = Math.floor(MAP.d / CELL);
  const ok = new Uint8Array(W * D);
  const r = (MAP.playerR || 0.45) + 0.2;
  const moving = (MAP.decks || []).filter((d) => d.kind === 'moving');
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
    const x = -MAP.w / 2 + (i + 0.5) * CELL, z = -MAP.d / 2 + (j + 0.5) * CELL;
    if (Math.abs(x) > MAP.w / 2 - r || Math.abs(z) > MAP.d / 2 - r) continue;
    const onMoving = moving.some((d) => x >= d.x0 - 0.3 && x <= d.x1 + 0.3 && z >= d.z0 - 0.3 && z <= d.z1 + 0.3);
    if (!onMoving && ![[0, 0], [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]].every(([a, c]) => onGround(x + a, z + c))) continue;
    let blocked = false;
    for (const b of MAP.boxes) {
      if (b.y0 >= 2) continue;
      if (x > b.x - b.sx / 2 - r && x < b.x + b.sx / 2 + r && z > b.z - b.sz / 2 - r && z < b.z + b.sz / 2 + r) { blocked = true; break; }
    }
    if (!blocked) for (const tr of MAP.trees || []) if (Math.hypot(x - tr.x, z - tr.z) < 0.5 + r) { blocked = true; break; }
    if (!blocked) ok[j * W + i] = onMoving ? 2 : 1; // 2 = 접히는 다리 (펴져 있을 때만 지나감)
  }
  nav = { W, D, CELL, ok };
}
function cellOf(x, z) { return [Math.floor((x + MAP.w / 2) / nav.CELL), Math.floor((z + MAP.d / 2) / nav.CELL)]; }
function cellPos(i, j) { return [-MAP.w / 2 + (i + 0.5) * nav.CELL, -MAP.d / 2 + (j + 0.5) * nav.CELL]; }
function walk(i, j) { return i >= 0 && j >= 0 && i < nav.W && j < nav.D && nav.ok[j * nav.W + i] > 0; }
function nearestWalk(i, j) {
  if (walk(i, j)) return [i, j];
  for (let r = 1; r < 8; r++) for (let a = -r; a <= r; a++) for (const [x, y] of [[i + a, j - r], [i + a, j + r], [i - r, j + a], [i + r, j + a]]) if (walk(x, y)) return [x, y];
  return null;
}
let bridgeLeftMs = 0; // 움직이는 다리: 지금 상태가 바뀌기까지 남은 시간
function walkableAt(x, z, fromX, fromZ) {
  const [i, j] = cellOf(x, z);
  if (!walk(i, j)) return false;
  if (nav.ok[j * nav.W + i] === 2) { // 접히는 다리: 펴져 있고, 접히기까지 3초 넘게 남았을 때만 올라감 (이미 위에 있으면 내려가는 건 허용)
    const [fi, fj] = fromX === undefined ? [-1, -1] : cellOf(fromX, fromZ);
    const already = fi >= 0 && walk(fi, fj) && nav.ok[fj * nav.W + fi] === 2;
    if (!bridgeOpen || (!already && bridgeLeftMs < 3000)) return false;
    return true;
  }
  return onGround(x, z);
}
// 두 점 사이를 똑바로 걸어갈 수 있는지
function straight(ax, az, bx, bz) {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.4);
  for (let k = 1; k <= n; k++) { const t = k / n; if (!walkableAt(ax + (bx - ax) * t, az + (bz - az) * t)) return false; }
  return true;
}
// A* (8방향, 모서리 끼어 지나가기 금지) → 꺾이는 점들
function findPath(ax, az, bx, bz) {
  const s = nearestWalk(...cellOf(ax, az)), g = nearestWalk(...cellOf(bx, bz));
  if (!s || !g) return null;
  const W = nav.W, N = W * nav.D, start = s[1] * W + s[0], goal = g[1] * W + g[0];
  const gs = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const heap = [];
  const push = (f, idx) => { heap.push([f, idx]); let c = heap.length - 1; while (c > 0) { const pr = (c - 1) >> 1; if (heap[pr][0] <= heap[c][0]) break; [heap[pr], heap[c]] = [heap[c], heap[pr]]; c = pr; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  const avoidMoving = hasMovingBridge() && (!bridgeOpen || bridgeLeftMs < 4000); // 곧 접히거나 접혀 있으면 다른 길로
  const h = (idx) => { const dx = Math.abs((idx % W) - g[0]), dz = Math.abs(Math.floor(idx / W) - g[1]); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
  gs[start] = 0; push(h(start), start);
  let steps = 0;
  while (heap.length && steps++ < 20000) {
    const [, cur] = pop();
    if (closed[cur]) continue;
    if (cur === goal) break;
    closed[cur] = 1;
    const ci = cur % W, cj = Math.floor(cur / W);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = ci + di, nj = cj + dj;
      if (!walk(ni, nj) || (avoidMoving && nav.ok[nj * W + ni] === 2)) continue;
      if (di && dj && (!walk(ci + di, cj) || !walk(ci, cj + dj))) continue;
      const nIdx = nj * W + ni, cost = gs[cur] + (di && dj ? 1.414 : 1);
      if (cost < gs[nIdx]) { gs[nIdx] = cost; from[nIdx] = cur; push(cost + h(nIdx), nIdx); }
    }
  }
  if (from[goal] === -1 && goal !== start) return null;
  const cells = [];
  for (let c = goal; c !== -1; c = from[c]) { cells.push(cellPos(c % W, Math.floor(c / W))); if (c === start) break; }
  cells.reverse();
  // 지름길로 다듬기: 똑바로 갈 수 있는 점은 건너뜀
  const out = [];
  let cx = ax, cz = az, k = 0;
  while (k < cells.length) {
    let far = k;
    for (let m = cells.length - 1; m > k; m--) if (straight(cx, cz, cells[m][0], cells[m][1])) { far = m; break; }
    out.push(cells[far]); cx = cells[far][0]; cz = cells[far][1]; k = far + 1;
  }
  return out;
}
function randomWalkPoint(cx, cz, rad) {
  for (let t = 0; t < 30; t++) {
    const a = Math.random() * Math.PI * 2, r = Math.random() * rad;
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    if (walkableAt(x, z)) return [x, z];
  }
  return [cx, cz];
}

// ---------- 감각: 보기·듣기 ----------
const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const yawTo = (dx, dz) => Math.atan2(-dx, -dz); // 폰과 같은 방향 규칙 (앞 = (-sin, -cos))
function botSees(p, t, L, now) {
  if (!t.connected || t.hp <= 0 || t === p || !isEnemy(p, t) || t.benched) return false;
  const dx = t.x - p.x, dz = t.z - p.z, dist = Math.hypot(dx, dz);
  if (dist > BOT_SIGHT) return false;
  if (t.invisUntil > now && dist > 5 && !carrying(t)) return false;            // 투명 물약
  if (inBushS(t.x, t.z) && dist > 3.5 && now - (t.lastShot || 0) > 1500 && !carrying(t)) return false; // 덤불 속에 숨음
  const aware = p.b.hurtBy === t.id && now - p.b.hurtAt < 3000;
  if (!aware && dist > 4 && Math.abs(angDiff(yawTo(dx, dz), p.yaw)) > (L.fov * Math.PI / 360)) return false; // 시야 밖
  return canSee(p.x, p.z, t.x, t.z, BOT_CHEST) || canSee(p.x, p.z, t.x, t.z, BOT_HEADY);
}
// 총소리 듣기: 쏜 사람 근처의 봇이 그쪽으로 고개를 돌림
function botsHear(shooter, now) {
  for (const p of players.values()) {
    if (!p.ai || !p.b || p.hp <= 0 || !isEnemy(p, shooter)) continue;
    const L = BOT_LEVELS[p.lvl || botLevel];
    if (Math.hypot(shooter.x - p.x, shooter.z - p.z) <= L.hear) p.b.heard = { x: shooter.x, z: shooter.z, t: now };
  }
}
function botHurt(target, by, now) { if (target.ai && target.b && by) { target.b.hurtBy = by.id; target.b.hurtAt = now; target.b.heard = { x: by.x, z: by.z, t: now }; } }

// ---------- 쏘기 ----------
function botWeapon(p) {
  if (rpg && rpg.holder === p.id && rpg.ammo > 0) return 'rpg';
  return weapon === 'mg' ? 'mg' : weapon === 'rpg' ? 'rpg' : weapon === 'sniper' ? 'snipe' : 'basic';
}
// 조준: 목표 지점을 정하고(움직이면 미리 봄) 난이도만큼 흔들어서 방향을 만듦
function botAimDir(p, t, L, speed, head) {
  const o = [p.x - Math.sin(p.yaw) * 0.45, BOT_EYE - 0.1, p.z - Math.cos(p.yaw) * 0.45];
  const ty = head ? 1.45 : 0.95 + (Math.random() - 0.5) * 0.3;
  let ax = t.x, az = t.z;
  const dist0 = Math.hypot(ax - o[0], az - o[2]);
  if (speed < 1e6) { const fl = dist0 / speed * L.lead; ax += (t.vx || 0) * fl; az += (t.vz || 0) * fl; }
  const dx = ax - o[0], dy = ty - o[1], dz = az - o[2], len = Math.hypot(dx, dy, dz);
  const tSpeed = Math.hypot(t.vx || 0, t.vz || 0);
  const sigma = L.sigma + L.distK * len + 0.006 * tSpeed * (1 - L.lead * 0.6) + (p.b.moving ? 0.008 : 0);
  const yaw = Math.atan2(dx, dz) + gauss() * sigma, pitch = Math.asin(dy / len) + gauss() * sigma * 0.7;
  const d = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  return { o, d, dist: len };
}
// 탄환이 사람 원기둥에 처음 닿는 거리
function rayPlayers(p, o, d, maxLen, except) {
  let best = maxLen, who = null, head = false;
  for (const t of players.values()) {
    if (t === p || t === except || !t.connected || t.hp <= 0 || t.benched) continue;
    const fx = o[0] - t.x, fz = o[2] - t.z, a = d[0] * d[0] + d[2] * d[2];
    if (a < 1e-9) continue;
    const bq = fx * d[0] + fz * d[2], c = fx * fx + fz * fz - HIT_R_S * HIT_R_S, disc = bq * bq - a * c;
    if (disc < 0) continue;
    const s = (-bq - Math.sqrt(disc)) / a;
    for (const tt of [s, (-bq + Math.sqrt(disc)) / a]) {
      if (tt < 0 || tt >= best) continue;
      const y = o[1] + d[1] * tt;
      if (y >= 0 && y <= HIT_H_S) { best = tt; who = t; head = y >= HEAD_Y_S; break; }
    }
  }
  return { t: best, who, head };
}
function botShoot(p, t, L, now) {
  const kind = botWeapon(p);
  const speed = kind === 'mg' ? SPEED_MG : kind === 'rpg' ? SPEED_RPG : kind === 'snipe' ? 1e9 : SPEED_BASIC;
  const head = Math.random() < L.head;
  const { o, d } = botAimDir(p, t, L, speed, head);
  // 팀원이 앞을 막고 있으면 쏘지 않음
  const firstHit = rayPlayers(p, o, d, rayWorld(o, d, 120));
  if (firstHit.who && !isEnemy(p, firstHit.who) && firstHit.who !== t) return false;
  if (kind === 'snipe') {
    if (now - p.lastShot < SNIPE_MIN_MS) return false;
    const wall = rayWorld(o, d, 150), hit = rayPlayers(p, o, d, wall);
    const end = hit.who ? hit.t : wall;
    const e = [o[0] + d[0] * end, o[1] + d[1] * end, o[2] + d[2] * end];
    onShot(p, { o, e, n: hit.who ? null : [-d[0], -d[1], -d[2]], hit: hit.who ? hit.who.id : null, hs: hit.head });
    botsHear(p, now);
    return true;
  }
  const pid = botPid++;
  const before = p.lastShot;
  onFire(p, { pid, k: kind, o, d });
  if (p.lastShot === before) return false; // 규칙상 못 쏨 (장전 중 등)
  botsHear(p, now);
  const wall = rayWorld(o, d, 120);
  const pre = rayPlayers(p, o, d, wall);
  const flight = Math.min(wall, pre.who ? pre.t : wall) / speed * 1000;
  setTimeout(() => { // 탄환이 날아가는 동안 상대가 피할 수 있음
    if (phase !== 'game') return;
    const w2 = rayWorld(o, d, 120);
    const hit = rayPlayers(p, o, d, w2);
    const end = hit.who ? hit.t : w2;
    const e = [o[0] + d[0] * end, o[1] + d[1] * end, o[2] + d[2] * end];
    if (kind === 'rpg') {
      const hits = [];
      for (const q of players.values()) if (q !== hit.who && q.connected && q.hp > 0 && Math.hypot(q.x - e[0], q.z - e[2]) <= RPG_RADIUS + HIT_R_S && e[1] < HIT_H_S + RPG_RADIUS) hits.push(q.id);
      onBoom(p, { pid, e, n: hit.who ? null : [-d[0], -d[1], -d[2]], direct: hit.who ? hit.who.id : null, hits });
    } else onHit(p, { pid, e, n: hit.who ? null : [-d[0], -d[1], -d[2]], hit: hit.who ? hit.who.id : null, hs: hit.head });
  }, Math.max(10, flight));
  return true;
}

// ---------- 판단 ----------
function teamBase(team) { return ctf ? ctf.flags[team] : null; }
function botGoal(p, L, now, foe) {
  const b = p.b;
  // 1) 체력이 적으면 후퇴 (어려움·지옥)
  if (L.retreat && p.hp <= L.retreat && foe && Math.hypot(foe.x - p.x, foe.z - p.z) < 25) {
    const list = teamish() ? MAP.spawns[p.team] : MAP.spawns.all;
    const far = list.slice().sort((a, c) => Math.hypot(c.x - foe.x, c.z - foe.z) - Math.hypot(a.x - foe.x, a.z - foe.z))[0];
    b.retreatUntil = now + 3500;
    return [far.x, far.z];
  }
  if (b.retreatUntil > now && p.hp < 80) return b.goal;
  // 2) 깃발 뺏기
  if (ctf) {
    const mine = ctf.flags[p.team], theirs = ctf.flags[other(p.team)];
    if (theirs.holder === p.id) { // 들고 있으면 집으로. 우리 깃발도 뺏겼는데 도와줄 팀원이 없으면 직접 쫓아감
      if (mine.state === 'dropped') return [mine.x, mine.z];
      if (mine.state === 'carried') {
        const helpers = [...players.values()].filter((q) => q !== p && q.team === p.team && q.hp > 0 && !q.benched && !dummy(q));
        const h = findPlayer(mine.holder);
        if (!helpers.length && h) return [h.x, h.z];
      }
      return [mine.bx, mine.bz];
    }
    if (mine.state === 'carried') { const h = findPlayer(mine.holder); if (h) return [h.x, h.z]; } // 우리 깃발 쫓기 (깃발 든 사람은 모두에게 보임)
    if (mine.state === 'dropped') return [mine.x, mine.z];                     // 떨어진 우리 깃발 되찾기
    if (b.role === 'def') { if (!b.goal || Math.hypot(b.goal[0] - mine.bx, b.goal[1] - mine.bz) > 9 || Math.random() < 0.05) return randomWalkPoint(mine.bx, mine.bz, 7); return b.goal; }
    if (theirs.state === 'carried') { const h = findPlayer(theirs.holder); if (h) return randomWalkPoint(h.x, h.z, 3); } // 깃발 든 팀원 호위
    return [theirs.x, theirs.z];
  }
  // 3) 아이템 (체력이 적거나 보호막이 없을 때 가까운 것)
  const want = items.filter((it) => Math.hypot(it.x - p.x, it.z - p.z) < 14 && (it.kind === 'shield' ? (p.shield || 0) <= 0 : p.hp < 70 || Math.random() < 0.3));
  if (want.length && !foe) { want.sort((a, c) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(c.x - p.x, c.z - p.z)); return [want[0].x, want[0].z]; }
  if (rpg && rpg.holder === undefined && Math.hypot(rpg.x - p.x, rpg.z - p.z) < 28) return [rpg.x, rpg.z];
  // 4) 팀전: 거점
  if (mode === 'team' && MAP.site) {
    const s = MAP.site;
    if (!b.goal || !(b.goal[0] > s.x0 && b.goal[0] < s.x1 && b.goal[1] > s.z0 && b.goal[1] < s.z1) || Math.random() < 0.04) {
      return randomWalkPoint((s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2, Math.min(s.x1 - s.x0, s.z1 - s.z0) / 2 - 0.5);
    }
    return b.goal;
  }
  // 5) 개인전: 마지막으로 본 곳 → 소리 난 곳 → 돌아다니기
  if (b.mem && now - b.mem.t < 5000) return [b.mem.x, b.mem.z];
  if (b.heard && now - b.heard.t < 6000) return [b.heard.x, b.heard.z];
  if (!b.goal || Math.hypot(b.goal[0] - p.x, b.goal[1] - p.z) < 2 || now - b.goalAt > 12000) { b.goalAt = now; return randomWalkPoint(0, 0, Math.min(MAP.w, MAP.d) / 2 - 2); }
  return b.goal;
}

function newBrain(p, now) {
  return { path: null, goal: null, goalAt: 0, planAt: 0, target: null, fireAt: 0, strafe: 1, strafeAt: 0, stuckAt: now, sx: p.x, sz: p.z, role: 'att', aimStart: 0, retreatUntil: 0 };
}
function botThink(p, now, dt) {
  const L = BOT_LEVELS[p.lvl || botLevel];
  if (!p.b) p.b = newBrain(p, now);
  const b = p.b;
  if (p.hp <= 0) { b.path = null; b.target = null; return; }
  // 볼 수 있는 적 중 가장 가까운 상대
  let foe = null, fd = Infinity;
  for (const t of players.values()) {
    if (!botSees(p, t, L, now)) continue;
    const d = Math.hypot(t.x - p.x, t.z - p.z);
    if (d < fd) { fd = d; foe = t; }
  }
  if (foe) {
    if (!b.target || b.target !== foe.id) { b.target = foe.id; b.fireAt = now + L.react * (0.8 + Math.random() * 0.5); b.aimStart = now; }
    b.mem = { x: foe.x, z: foe.z, t: now };
  } else b.target = null;
  // 바라보는 방향: 적 > 맞은 쪽 > 소리 난 쪽 > 가는 방향
  let wantYaw = p.yaw;
  if (foe) wantYaw = yawTo(foe.x - p.x, foe.z - p.z);
  else if (b.hurtAt && now - b.hurtAt < 1500 && b.heard) wantYaw = yawTo(b.heard.x - p.x, b.heard.z - p.z);
  else if (b.heard && now - b.heard.t < 1200) wantYaw = yawTo(b.heard.x - p.x, b.heard.z - p.z);
  else if (b.path && b.path.length) wantYaw = yawTo(b.path[0][0] - p.x, b.path[0][1] - p.z);
  const turn = L.turn * dt, dy = angDiff(wantYaw, p.yaw);
  p.yaw += Math.max(-turn, Math.min(turn, dy));
  p.pitch = 0;
  // 길 정하기 (0.6초마다, 목표가 바뀌면 다시)
  if (now >= b.planAt) {
    b.planAt = now + 600 + Math.random() * 300;
    const g = botGoal(p, L, now, foe);
    if (g && (!b.goal || Math.hypot(g[0] - b.goal[0], g[1] - b.goal[1]) > 1.5 || !b.path || !b.path.length)) {
      b.goal = g; b.goalAt = b.goalAt || now;
      b.path = findPath(p.x, p.z, g[0], g[1]);
    }
  }
  // 움직이기: 싸울 때는 거리 유지 + 옆으로 피하기, 아니면 길 따라가기
  let mx = 0, mz = 0;
  const carryMul = carrying(p) ? 0.85 : 1;
  const fighting = foe && !carrying(p) && !(b.retreatUntil > now);
  if (fighting) {
    const tx = (foe.x - p.x) / (fd || 1), tz = (foe.z - p.z) / (fd || 1);
    if (now > b.strafeAt) { b.strafeAt = now + 600 + Math.random() * 900; b.strafe = Math.random() < 0.5 ? -1 : 1; b.dodge = Math.random() < L.strafe; }
    if (b.dodge) { mx += -tz * b.strafe; mz += tx * b.strafe; }
    const keep = L.keep;
    if (keep && fd < keep) { mx -= tx * 0.8; mz -= tz * 0.8; }
    else if (fd > 22 && b.path && b.path.length) { const w = b.path[0]; const l = Math.hypot(w[0] - p.x, w[1] - p.z) || 1; mx += (w[0] - p.x) / l; mz += (w[1] - p.z) / l; }
    else if (mode === 'team' || ctf) { if (b.path && b.path.length) { const w = b.path[0]; const l = Math.hypot(w[0] - p.x, w[1] - p.z) || 1; mx += (w[0] - p.x) / l * 0.7; mz += (w[1] - p.z) / l * 0.7; } }
  } else if (b.path && b.path.length) {
    const w = b.path[0];
    const l = Math.hypot(w[0] - p.x, w[1] - p.z);
    if (l < 0.5) b.path.shift();
    else { mx = (w[0] - p.x) / l; mz = (w[1] - p.z) / l; }
  }
  const ml = Math.hypot(mx, mz);
  b.moving = ml > 0.1;
  if (ml > 0.01) {
    const step = BOT_SPEED * carryMul * dt / ml;
    const nx = p.x + mx * step, nz = p.z + mz * step;
    if (walkableAt(nx, nz, p.x, p.z)) { p.x = nx; p.z = nz; }
    else if (walkableAt(nx, p.z, p.x, p.z)) p.x = nx;
    else if (walkableAt(p.x, nz, p.x, p.z)) p.z = nz;
    else { b.strafe = -b.strafe; b.path = null; b.planAt = 0; } // 막혔으면 (다리가 접혔으면 다른 다리로) 길을 다시 찾음
  }
  // 싸우는 중 상대가 너무 멀면 다가감
  // 끼어서 못 움직이면 다른 곳으로
  if (now - b.stuckAt > 2500) {
    if (Math.hypot(p.x - b.sx, p.z - b.sz) < 0.6 && !fighting) { b.goal = randomWalkPoint(p.x, p.z, 10); b.path = findPath(p.x, p.z, b.goal[0], b.goal[1]); }
    b.stuckAt = now; b.sx = p.x; b.sz = p.z;
  }
  // 쏘기: 발견하고 반응 시간이 지났고, 대충 그쪽을 보고 있을 때
  const range = botWeapon(p) === 'snipe' ? BOT_SIGHT : 42; // 너무 먼 상대에게는 쏘지 않음 (저격 제외)
  if (foe && fd <= range && now >= b.fireAt && Math.abs(angDiff(yawTo(foe.x - p.x, foe.z - p.z), p.yaw)) < 0.25 && now >= p.safeUntil - 1000) {
    const kind = botWeapon(p);
    if (kind === 'snipe' && now - b.aimStart < L.scope) return; // 저격은 조준경을 보고 쏨
    if (kind === 'rpg' && fd < 3) return;                        // 너무 가까우면 로켓을 쏘지 않음
    if (botShoot(p, foe, L, now)) {
      const gap = kind === 'mg' ? (b.burst = (b.burst || 0) + 1) % 10 === 0 ? 350 + Math.random() * 250 : 75
        : kind === 'rpg' ? RPG_MIN_MS + 150 + Math.random() * 300
        : kind === 'snipe' ? 1100 + Math.random() * 500
        : L.gap * (0.85 + Math.random() * 0.4);
      b.fireAt = now + gap;
      if (kind === 'snipe') b.aimStart = now;
    } else b.fireAt = now + 120;
  }
}

function botsTick(now, dt) {
  // 모든 사람의 속도 (미리 보고 쏘기용)
  for (const p of players.values()) {
    if (p.lx !== undefined) {
      const vx = (p.x - p.lx) / dt, vz = (p.z - p.lz) / dt;
      if (Math.hypot(vx, vz) < 20) { p.vx = (p.vx || 0) * 0.6 + vx * 0.4; p.vz = (p.vz || 0) * 0.6 + vz * 0.4; }
    }
    p.lx = p.x; p.lz = p.z;
  }
  if (!nav) return;
  for (const p of players.values()) {
    if (!p.ai || p.benched) continue;
    botThink(p, now, dt);
  }
}

function toLobby() {
  phase = 'lobby';
  removeBots();
  for (const p of [...players.values()]) { if (!p.connected) removePlayer(p); p.benched = false; }
  broadcast();
}
// 폰에서 "혼자 하기": 대기실에 사람이 나 혼자일 때만, 봇과 바로 시작
function onSolo(p, m) {
  if (!p) return;
  const alone = humans().filter((q) => q.connected).length === 1;
  if (!alone) return send(p.ws, { t: 'error', code: 'solo_busy' });
  if (m.t === 'soloLobby') { if (phase !== 'lobby') { solo = false; toLobby(); } return; }
  if (m.t === 'soloAgain') { if (phase === 'result' && solo) startGame(); return; }
  if (phase !== 'lobby') return;
  if (!['ffa', 'team', 'ctf'].includes(m.mode) || !BOT_LEVELS[m.level] || !WEAPONS.includes(m.weapon)) return;
  const n = Math.max(1, Math.min(MAX_PLAYERS - 1, Number(m.n) || 3));
  removeAiBots();
  mode = m.mode; botLevel = m.level; weapon = m.weapon;
  if (typeof m.map === 'string' && MAPS[m.map] && supports(m.map, mode)) mapSel[mode] = m.map;
  if (mode !== 'ffa') { p.team = 'blue'; }
  for (let i = 0; i < n; i++) addAiBot(mode === 'ffa' ? 'blue' : smallerTeam());
  solo = true;
  console.log(`  혼자 하기: ${p.name} + 봇 ${n} (${BOT_LEVELS[botLevel].label})`);
  startGame();
}

function startGame() {
  removeBots();
  // 한참 전에 연결이 끊긴 사람은 새 판에 데려가지 않음 ("한 판 더"를 눌러도 없는 사람이 계속 남지 않게)
  for (const p of [...players.values()]) if (!p.connected && Date.now() - (p.lostAt || 0) > DROP_AFTER_MS) removePlayer(p);
  phase = 'game';
  MAP = MAPS[mapKey()];
  endsAt = Date.now() + (mode === 'ctf' ? CTF_SEC : ROUND_SEC) * 1000;
  ctf = mode === 'ctf' ? newCtf() : null;
  teamScore = { blue: 0, red: 0 };
  siteState = 0; siteTickAt = Date.now() + 1000;
  winner = null; mvp = null;
  items = []; nextItemAt = Date.now() + ITEM_EVERY_MS;
  gameStartAt = Date.now(); rpgNextAt = 0; bridgeOpen = true;
  for (const pad of (MAP.pads ? MAP.pads.items : [])) pad.nextAt = 0;
  rpg = null; rpgSpawned = false;
  const used = {};
  buildNav();
  const roleN = { blue: 0, red: 0 };
  for (const p of players.values()) {
    if (p.ai) { // AI 봇: 훈련장에서는 쉬고, 깃발 뺏기에서는 공격·수비를 번갈아 맡음
      p.benched = mode === 'train';
      p.b = newBrain(p, Date.now());
      p.b.role = roleN[p.team]++ % 2 === 1 ? 'def' : 'att'; p.b.roleSet = true;
      if (p.benched) { p.hp = 0; continue; }
    }
    p.score = 0; p.kills = 0; p.deaths = 0; p.lastShot = 0; p.shotDue = 0; p.hs = 0; p.lastDelta = null;
    const key = teamish() ? p.team : mode === 'train' ? 'train' : 'all';
    const list = MAP.spawns[key];
    const n = used[key] = (used[key] || 0) + 1;
    const s = list[(n - 1) % list.length];
    // 같은 지점을 두 번째로 쓰는 사람은 살짝 옆에서 시작
    const extra = Math.floor((n - 1) / list.length) * 1.6;
    placeAt(p, { x: s.x - Math.sign(s.x) * extra, z: s.z });
  }
  if (mode === 'train') addBots();
  console.log(mode === 'team' ? '팀전 시작' : mode === 'ctf' ? '깃발 뺏기 시작' : mode === 'train' ? '훈련장 시작' : '개인전 시작');
  broadcast();
}

function endGame(who) {
  phase = 'result';
  winner = who;
  const all = [...players.values()];
  const pool = teamish() ? all.filter((p) => p.team === who) : all;
  const top = (pool.length ? pool : all).slice().sort((a, b) => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths)[0];
  mvp = top ? top.id : null;
  if (!teamish()) winner = mvp;
  console.log('게임 종료');
  const rated = rateGame();
  broadcast();
  if (rated) {
    for (const p of players.values()) if (p.ws && !p.bot) send(p.ws, { t: 'you', id: p.id, name: p.name, color: p.color, rec: myRecord(p) });
    sendRanks();
  }
}

function kill(target, now) {
  target.hp = 0;
  target.deaths++;
  target.respawnAt = now + (dummy(target) ? BOT_RESPAWN_MS : RESPAWN_MS);
  if (rpg && rpg.holder === target.id) { rpg = null; sendAll({ t: 'item', k: 'rpg', ev: 'gone', by: target.id }); }
  if (ctf && carrying(target)) { target.wasCarrier = true; dropFlagOf(target); } else target.wasCarrier = false;
}

// RPG를 든 사람이 나가면(연결 끊김·나가기·내보내기) 그 자리에 내려놓음. 설 수 없는 자리면 원래 나오던 자리로.
function dropRpgOf(p) {
  if (!rpg || rpg.holder !== p.id) return;
  const at = solidGround(p.x, p.z) ? { x: p.x, z: p.z } : (mode === 'train' && MAP.pads ? MAP.pads.rpg : MAP.rpgAt || { x: 0, z: 3.5 });
  rpg = { x: at.x, z: at.z, ammo: rpg.ammo };
  console.log(`  ${p.name}의 RPG가 바닥에 떨어짐`);
}

// 맞힌 사람에게 데미지를 주고 점수 처리. 결과: { dmg, kill }
function damage(p, target, amount, now) {
  if (now < target.safeUntil) return { dmg: false, kill: false };
  const absorbed = Math.min(target.shield || 0, amount); // 보호막이 먼저 깎임
  target.shield = (target.shield || 0) - absorbed;
  target.hp = Math.max(0, target.hp - (amount - absorbed));
  target.regenAt = now + (dummy(target) ? BOT_HEAL_MS : REGEN_DELAY_MS);
  botHurt(target, p, now);
  if (target.hp > 0) return { dmg: true, kill: false };
  kill(target, now);
  if (!isEnemy(p, target)) { console.log(`  ${p.name} -> ${target.name} (팀킬)`); return { dmg: true, kill: true, tk: true }; } // 팀킬은 점수 없음
  p.kills++;
  p.score += KILL_POINTS;
  if (mode === 'team') teamScore[p.team] += KILL_POINTS;
  if (ctf) {
    ctf.kills[p.team]++;
    if (target.wasCarrier) p.score += CARRIER_KILL_BONUS;
    if (ctf.sudden) setTimeout(() => { if (phase === 'game' && ctf && ctf.sudden) endGame(p.team); }, 0);
  }
  console.log(`  ${p.name} -> ${target.name}`);
  return { dmg: true, kill: true };
}

// 걸어갈 수 있는 랜덤 위치 (상자, 벽, 강, 부시 피함)
function randomSpot() {
  for (let i = 0; i < 300; i++) {
    const x = (Math.random() - 0.5) * (MAP.w - 3);
    const z = (Math.random() - 0.5) * (MAP.d - 3);
    if (!solidGround(x, z)) continue;
    let ok = true;
    for (const b of MAP.boxes) {
      if (b.y0 >= 2) continue;
      if (Math.abs(x - b.x) < b.sx / 2 + 0.9 && Math.abs(z - b.z) < b.sz / 2 + 0.9) { ok = false; break; }
    }
    if (ok) for (const b of MAP.bushes) if (Math.hypot(x - b.x, z - b.z) < b.r + 0.6) { ok = false; break; }
    if (ok) return { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 };
  }
  return null;
}

const ITEM_CODE = { shield: 0, invis: 1 };

// 훈련장: 정해진 자리에 보호막·투명·RPG가 계속 다시 생김 (설정과 무관)
function padTick(now) {
  for (const pad of MAP.pads.items) {
    if (!ITEM_CODE.hasOwnProperty(pad.kind)) continue; // 머신건 자리는 더 이상 쓰지 않음
    if (items.some((q) => q.pad === pad)) continue;
    if (!pad.nextAt) pad.nextAt = now + (now - gameStartAt < 1000 ? 0 : PAD_RESPAWN_MS);
    if (now >= pad.nextAt) { items.push({ id: nextItemId++, kind: pad.kind, x: pad.x, z: pad.z, pad }); pad.nextAt = 0; }
  }
  if (!rpg && weapon !== 'rpg') {
    if (!rpgNextAt) rpgNextAt = now + (now - gameStartAt < 1000 ? 0 : PAD_RESPAWN_MS);
    if (now >= rpgNextAt) { rpg = { x: MAP.pads.rpg.x, z: MAP.pads.rpg.z }; rpgNextAt = 0; }
  }
}

function itemTick(now) {
  if (mode === 'train') padTick(now);
  else if (now >= nextItemAt) {
    nextItemAt = now + ITEM_EVERY_MS;
    const kinds = ['shield', 'invis'].filter((k) => settings[k]);
    if (kinds.length && items.length < ITEM_MAX) {
      const s = randomSpot();
      if (s) items.push({ id: nextItemId++, kind: kinds[Math.floor(Math.random() * kinds.length)], x: s.x, z: s.z });
    }
  }
  const rpgReady = mode === 'team' ? Math.max(teamScore.blue, teamScore.red) >= RPG_AT : mode === 'ctf' && Math.max(ctf.score.blue, ctf.score.red) >= CTF_RPG_AT;
  if (rpgReady && settings.rpg && weapon !== 'rpg' && !rpgSpawned) {
    rpgSpawned = true;
    const at = MAP.rpgAt || { x: 0, z: 3.5 }; // 맵마다 정해 둔 거점 안 자리
    rpg = { x: at.x, z: at.z };
    sendAll({ t: 'item', k: 'rpg', ev: 'spawn' });
    console.log('  RPG 등장');
  }
  for (const p of players.values()) {
    if (!p.connected || p.hp <= 0 || dummy(p) || p.benched) continue;
    for (let i = items.length - 1; i >= 0; i--) {
      const q = items[i];
      if (Math.hypot(p.x - q.x, p.z - q.z) >= PICKUP_R) continue;
      // 이미 꽉 찬 보호막, 이미 투명한 상태면 줍지 않고 남겨 둠
      if (q.kind === 'shield' && (p.shield || 0) < SHIELD_HP) p.shield = SHIELD_HP;
      else if (q.kind === 'invis' && !(p.invisUntil > now)) p.invisUntil = now + INVIS_MS;
      else continue;
      items.splice(i, 1);
      sendAll({ t: 'item', k: q.kind, by: p.id });
    }
    if (rpg && rpg.holder === undefined && Math.hypot(p.x - rpg.x, p.z - rpg.z) < PICKUP_R) {
      rpg = { holder: p.id, ammo: rpg.ammo || RPG_SHOTS }; // 떨어진 RPG는 남은 탄 그대로
      sendAll({ t: 'item', k: 'rpg', ev: 'take', by: p.id, n: rpg.ammo });
      console.log(`  ${p.name} RPG 획득`);
    }
  }
}

function fallDeath(p) {
  if (p.hp <= 0) return;
  kill(p, Date.now());
  sendAll({ t: 'fall', id: p.id });
  console.log(`  ${p.name} 낙사`);
  broadcast();
}

function isVec(a) {
  return Array.isArray(a) && a.length === 3 && a.every((v) => Number.isFinite(v) && Math.abs(v) < 200);
}

// ---------- 발사 ----------
// 기본 총·머신건·RPG는 실제로 날아가는 탄환. 쏠 때 'fire'로 알리고(다른 폰이 탄환을 그림),
// 쏜 사람 폰이 탄환을 날려 보다가 무언가에 닿으면 'hit'(탄환) 또는 'boom'(로켓)으로 알림.
// 서버는 규칙(생존, 무기와 탄수, 연사 속도, 무적, 아군, 한 탄환에 한 번)을 확인.
// 저격전의 기본 총만 즉시 판정('shot').
const findPlayer = (id) => [...players.values()].find((x) => x.id === id);
const validTarget = (p, t) => !!t && canHurt(p, t) && t.connected && t.hp > 0;

function sendPlayers(msg, except) {
  const data = JSON.stringify(msg);
  for (const p of players.values()) if (p !== except && p.ws && p.ws.readyState === 1) p.ws.send(data);
}
function sendHosts(msg) {
  const data = JSON.stringify(msg);
  for (const ws of hosts) if (ws.readyState === 1) ws.send(data);
}

// 연사 제한: 평균 간격은 지키게 하되, 통신이 밀려 몰려서 도착한 정상 탄환은 버리지 않음.
// (예전에는 '서버에 도착한 간격'만 봐서, 와이파이가 순간 밀리면 정상적으로 쏜 탄환이 무효가 됐음)
function shotReady(p, now) { return now >= (p.shotDue || 0) - SHOT_BURST_MS; }
function shotUsed(p, now, minMs) { p.shotDue = Math.max(now, p.shotDue || 0) + minMs; }

function onFire(p, m) {
  if (!p || phase !== 'game' || p.hp <= 0) return;
  if (!isVec(m.o) || !isVec(m.d) || !Number.isInteger(m.pid)) return;
  const len = Math.hypot(m.d[0], m.d[1], m.d[2]);
  if (len < 0.9 || len > 1.1) return;
  const now = Date.now();
  const k = m.k;
  // 탄창을 쓰는 기본 무기 (머신건전·RPG전): 장전 중엔 못 쏘고, 다 쓰면 자동 장전 시작
  const useMag = () => {
    if (p.reloadUntil && now < p.reloadUntil - RELOAD_SLACK_MS) return false;
    if (p.reloadUntil) refill(p);
    if (!(p.mag > 0)) return false;
    p.mag--;
    if (p.mag <= 0) p.reloadUntil = now + (weapon === 'rpg' ? RPG_RELOAD_MS : MG_RELOAD_MS);
    return true;
  };
  if (!shotReady(p, now)) return;
  let minMs;
  if (k === 'rpg') {
    if (rpg && rpg.holder === p.id && rpg.ammo > 0) { // 주운 RPG가 먼저
      rpg.ammo--;
      if (rpg.ammo <= 0) rpg = null;
    } else if (weapon !== 'rpg' || !useMag()) return;
    minMs = RPG_MIN_MS;
  } else if (k === 'mg') {
    if (weapon !== 'mg' || (rpg && rpg.holder === p.id) || !useMag()) return;
    minMs = MG_MIN_MS;
  } else if (k === 'basic') {
    if (weapon !== 'normal' || (rpg && rpg.holder === p.id)) return;
    minMs = SHOT_MIN_MS;
  } else return;
  shotUsed(p, now, minMs);
  p.lastShot = now;
  for (const [pid, rec] of p.proj) if (now - rec.t > PROJ_LIFE_MS) p.proj.delete(pid);
  p.proj.set(m.pid, { k, t: now });
  sendPlayers({ t: 'fire', id: p.id, pid: m.pid, k, o: m.o, d: m.d }, p);
  if (!p.ai) botsHear(p, now);
}

// 쏜 탄환을 한 번만 꺼내 씀 (같은 탄환으로 두 번 맞힐 수 없음)
function takeProj(p, pid, rocket) {
  const rec = p && p.proj.get(pid);
  if (!rec || (rec.k === 'rpg') !== rocket || Date.now() - rec.t > PROJ_LIFE_MS) return null;
  p.proj.delete(pid);
  return rec;
}

function onHit(p, m) {
  if (!p || phase !== 'game') return;
  const rec = takeProj(p, m.pid, false);
  if (!rec || !isVec(m.e)) return;
  const now = Date.now();
  const out = { t: 'shot', k: rec.k, id: p.id, pid: m.pid, e: m.e, n: isVec(m.n) ? m.n : null, hit: null, dmg: false, kill: false };
  const target = Number.isInteger(m.hit) ? findPlayer(m.hit) : null;
  if (!validTarget(p, target) || !wasNear(target, m.e[0], m.e[2], HIT_SLACK, now)) {
    if (out.n) sendHosts(out); // 벽·바닥에 맞은 자국은 메인 화면 지도에만 필요
    return;
  }
  out.hit = target.id;
  const head = m.hs === true;
  const base = rec.k === 'mg' ? MG_DAMAGE : DAMAGE;
  const r = damage(p, target, Math.round(head ? base * HEADSHOT_X : base), now);
  if (r.dmg && head) { out.hs = true; if (!target.bot) p.hs = (p.hs || 0) + 1; }
  out.dmg = r.dmg; out.kill = r.kill; out.tk = !!r.tk;
  sendAll(out);
  if (out.kill) { broadcast(); checkTeamWin(); }
}

// 로켓 폭발: 직격은 100, 폭발 반경 안은 80
function onBoom(p, m) {
  if (!p || phase !== 'game') return;
  const rec = takeProj(p, m.pid, true);
  if (!rec || !isVec(m.e)) return;
  const now = Date.now();
  const out = { t: 'shot', k: 'rpg', id: p.id, pid: m.pid, e: m.e, n: isVec(m.n) ? m.n : null, boom: [] };
  const near = (t) => wasNear(t, m.e[0], m.e[2], RPG_RADIUS + RPG_SLACK, now); // 최근에 폭발 반경 근처에 있었던 사람만
  const direct = Number.isInteger(m.direct) ? findPlayer(m.direct) : null;
  const hitOne = (t, amount, isDirect) => {
    if (!validTarget(p, t) || !near(t)) return;
    const r = damage(p, t, amount, now);
    if (r.dmg) out.boom.push([t.id, r.kill ? 1 : 0, r.tk ? 1 : 0, isDirect ? 1 : 0]);
  };
  if (direct) hitOne(direct, RPG_DAMAGE, true);
  const ids = Array.isArray(m.hits) ? [...new Set(m.hits.filter(Number.isInteger))].slice(0, 16) : [];
  for (const id of ids) {
    const t = findPlayer(id);
    if (t && t !== direct) hitOne(t, RPG_SPLASH, false);
  }
  sendAll(out);
  if (out.boom.length) { broadcast(); checkTeamWin(); }
}

// 저격전 기본 총: 쏘는 순간 바로 판정
function onShot(p, m) {
  if (!p || phase !== 'game' || p.hp <= 0 || weapon !== 'sniper') return;
  if (!isVec(m.o) || !isVec(m.e)) return;
  const now = Date.now();
  if (!shotReady(p, now)) return;
  shotUsed(p, now, SNIPE_MIN_MS);
  p.lastShot = now;
  const out = { t: 'shot', id: p.id, o: m.o, e: m.e, n: isVec(m.n) ? m.n : null, hit: null, dmg: false, kill: false, sn: true };
  if (!p.ai) botsHear(p, now);
  const target = Number.isInteger(m.hit) ? findPlayer(m.hit) : null;
  if (validTarget(p, target) && wasNear(target, m.e[0], m.e[2], HIT_SLACK, now)) {
    out.hit = target.id;
    const head = m.hs === true;
    const r = damage(p, target, Math.round(head ? SNIPE_DAMAGE * HEADSHOT_X : SNIPE_DAMAGE), now);
    if (r.dmg && head) { out.hs = true; if (!target.bot) p.hs = (p.hs || 0) + 1; }
    out.dmg = r.dmg; out.kill = r.kill; out.tk = !!r.tk;
  }
  sendAll(out);
  if (out.kill) { broadcast(); checkTeamWin(); }
}

function checkTeamWin() {
  if (mode !== 'team' || phase !== 'game') return;
  if (teamScore.blue >= TEAM_TARGET || teamScore.red >= TEAM_TARGET) {
    endGame(teamScore.blue >= teamScore.red ? 'blue' : 'red');
  }
}

// 팀전 거점: 1초마다 확인. 한 팀만 들어와 있으면 그 팀이 1인당 점수를 얻고, 섞여 있으면 아무도 못 얻음.
function siteTick(now) {
  const inside = { blue: [], red: [] };
  for (const p of players.values()) if (p.connected && p.hp > 0 && inSite(p)) inside[p.team].push(p);
  const b = inside.blue.length, r = inside.red.length;
  siteState = b && r ? 3 : b ? 1 : r ? 2 : 0;
  if (now < siteTickAt) return;
  siteTickAt = now + 1000;
  const owner = siteState === 1 ? 'blue' : siteState === 2 ? 'red' : null;
  if (!owner) return;
  // 들어와 있는 사람 수만큼 점수 (2명이면 1초에 50점)
  teamScore[owner] += SITE_POINTS * inside[owner].length;
  for (const p of inside[owner]) p.score += SITE_POINTS;
  broadcast();
  checkTeamWin();
}

// 게임 중: 부활, 체력 회복, 거점, 종료 확인을 처리하고 모든 플레이어 위치를 폰과 메인 화면에 뿌림
function tick() {
  if (phase !== 'game') return;
  const now = Date.now();
  if (mode === 'ffa' && now >= endsAt) return endGame(null); // 훈련장은 끝이 없음
  // 움직이는 다리: 시작부터 20초 펴짐, 10초 접힘을 반복. 접히는 순간 위에 있던 사람은 떨어짐.
  let brLeft = 0;
  if (hasMovingBridge()) {
    const cyc = (now - gameStartAt) % (BRIDGE_OPEN_MS + BRIDGE_CLOSED_MS);
    const open = cyc < BRIDGE_OPEN_MS;
    brLeft = open ? BRIDGE_OPEN_MS - cyc : BRIDGE_OPEN_MS + BRIDGE_CLOSED_MS - cyc;
    bridgeLeftMs = brLeft;
    if (open !== bridgeOpen) {
      bridgeOpen = open;
      if (!open) for (const p of players.values()) if (!dummy(p) && !p.benched && p.connected && p.hp > 0 && !onGround(p.x, p.z)) fallDeath(p);
    }
  } else bridgeOpen = true;
  if (mode === 'team') { siteTick(now); if (phase !== 'game') return; }
  if (ctf) { ctfTick(now); if (phase !== 'game') return; }
  itemTick(now);
  const r = (v) => Math.round(v * 1000) / 1000;
  const tmNow = Math.round(performance.now());
  // 이 위치가 폰에서 온 지 몇 ms 됐는지 (탈락한 사람은 0). 폰이 움직임을 실제 시간 간격대로 이어 그리는 데 씀
  const ageOf = (p) => (p.hp > 0 ? Math.max(0, Math.min(100, tmNow - Math.round(p.posAt || tmNow))) : 0);
  const list = [];
  botsTick(now, TICK_MS / 1000);
  if (phase !== 'game') return;
  for (const p of players.values()) {
    if (p.benched) continue;
    if (dummy(p)) {
      if (p.hp <= 0 && now >= p.respawnAt) { p.hp = MAX_HP; p.respawnAt = 0; p.regenAt = 0; }
      if (p.hp > 0 && p.hp < MAX_HP && p.regenAt && now >= p.regenAt) { p.hp = MAX_HP; p.regenAt = 0; }
      if (p.move) { // 정해진 구간을 왔다 갔다
        const k = Math.sin(((now - gameStartAt) / 1000) * p.move.w);
        p.x = p.home.x + k * p.move.ax; p.z = p.home.z + k * p.move.az;
      }
      remember(p, now);
      list.push([p.id, r(p.x), r(p.z), r(p.yaw), 0, p.hp, 0, 0]);
      continue;
    }
    if (p.ai) { remember(p, now); p.posAt = performance.now(); } // 봇도 지나온 길을 남김 (사람이 봇을 맞힌 판정에 씀)
    if (p.hp <= 0 && p.respawnAt && now >= p.respawnAt) placeAt(p, pickSpawn(p));
    if (p.reloadUntil && now >= p.reloadUntil) refill(p);
    if (p.hp > 0 && p.hp < MAX_HP && p.regenAt && now >= p.regenAt) {
      p.hp = Math.min(MAX_HP, p.hp + REGEN_HP);
      p.regenAt = now + 1000;
    }
    if (p.connected) list.push([p.id, r(p.x), r(p.z), r(p.yaw), r(p.pitch), p.hp, p.shield || 0, (p.invisUntil > now ? 1 : 0) | (now < p.safeUntil ? 2 : 0), p.mag || 0, p.reloadUntil > now ? 1 : 0, ageOf(p)]); // 8번째: 1 투명, 2 부활 직후 무적 · 11번째: 위치가 묵은 시간(ms)
  }
  // tm: 이 위치들을 만든 서버 시각(ms). 폰은 도착 시각 대신 이 값으로 움직임을 이어 그려서, 소식이 몰려 와도 끊기지 않음
  const msg = { t: 'w', tm: tmNow, p: list, it: items.map((q) => [q.id, ITEM_CODE[q.kind], q.x, q.z]) };
  if (rpg) msg.rg = rpg.holder !== undefined ? [1, rpg.holder, rpg.ammo] : [0, rpg.x, rpg.z];
  if (hasMovingBridge()) msg.br = [bridgeOpen ? 1 : 0, brLeft];
  if (mode === 'team') { msg.ts = [teamScore.blue, teamScore.red]; msg.site = siteState; }
  else if (mode === 'ffa') msg.left = Math.ceil((endsAt - now) / 1000);
  if (ctf) {
    const r1 = (v) => Math.round(v * 100) / 100;
    const st = { base: 0, carried: 1, dropped: 2 };
    msg.cf = ['blue', 'red'].map((t) => { const f = ctf.flags[t]; return [st[f.state], r1(f.x), r1(f.z), f.holder || 0, f.state === 'dropped' ? Math.max(0, Math.ceil((FLAG_RETURN_MS - (now - f.dropAt)) / 1000)) : 0]; });
    msg.cs = [ctf.score.blue, ctf.score.red];
    msg.left = ctf.sudden ? -1 : Math.max(0, Math.ceil((endsAt - now) / 1000));
  }
  // 위치 소식은 새것이 오면 옛것이 쓸모없으므로, 보낼 것이 밀린 폰에는 이번 것을 건너뜀
  const data = JSON.stringify(msg);
  for (const ws of hosts) if (ws.readyState === 1) ws.send(data);
  for (const p of players.values()) if (p.ws && p.ws.readyState === 1 && p.ws.bufferedAmount < WORLD_BACKLOG) p.ws.send(data);
}
setInterval(tick, TICK_MS).unref();

function onHostMessage(ws, m) {
  if (m.t === 'kick') {
    const p = [...players.values()].find((x) => x.id === m.id);
    if (p) { removePlayer(p, 'kicked'); broadcast(); }
  } else if (m.t === 'start') {
    const ready = [...players.values()].filter((p) => p.connected).length;
    if (phase !== 'game' && ready >= 1) startGame();
  } else if (m.t === 'weapon') {
    if (phase !== 'game' && WEAPONS.includes(m.w)) { weapon = m.w; broadcast(); }
  } else if (m.t === 'set') {
    if (phase === 'lobby' && Object.prototype.hasOwnProperty.call(settings, m.k) && typeof m.v === 'boolean') { settings[m.k] = m.v; broadcast(); }
  } else if (m.t === 'map') {
    if (phase === 'lobby' && typeof m.map === 'string' && supports(m.map, mode)) { mapSel[mode] = m.map; broadcast(); }
  } else if (m.t === 'mode') {
    if (phase === 'lobby' && ['ffa', 'team', 'ctf', 'train'].includes(m.mode)) { mode = m.mode; broadcast(); }
  } else if (m.t === 'bot') { // 대기실: 봇 추가·빼기·난이도
    if (phase !== 'lobby') return;
    if (m.op === 'add') addAiBot(m.team === 'blue' || m.team === 'red' ? m.team : undefined, m.lvl);
    else if (m.op === 'remove') { const last = aiBots().pop(); if (last) players.delete(last.key); }
    else if (m.op === 'level' && BOT_LEVELS[m.level]) botLevel = m.level;
    solo = false;
    broadcast();
  } else if (m.t === 'shuffle') { // 팀 완전 랜덤 섞기 (지금과 같은 조합은 피함)
    if (phase !== 'lobby') return;
    const ppl = [...players.values()].filter((p) => !dummy(p));
    if (ppl.length < 2) return;
    const sig = (arr) => arr.filter((p) => p.team === 'blue').map((p) => p.id).sort().join(',');
    const before = sig(ppl), beforeR = ppl.filter((p) => p.team === 'red').map((p) => p.id).sort().join(',');
    for (let tries = 0; tries < 30; tries++) {
      const order = shuffled(ppl);
      const nBlue = ppl.length % 2 ? Math.floor(ppl.length / 2) + (Math.random() < 0.5 ? 1 : 0) : ppl.length / 2;
      order.forEach((p, i) => { p.team = i < nBlue ? 'blue' : 'red'; });
      const now = sig(ppl);
      if (ppl.length <= 2 || (now !== before && now !== beforeR)) break;
    }
    console.log('  팀 섞기: ' + ppl.map((p) => p.name + '(' + TEAM_KO[p.team] + ')').join(' '));
    broadcast();
  } else if (m.t === 'team') {
    const p = [...players.values()].find((x) => x.id === m.id);
    if (p && phase === 'lobby') { p.team = p.team === 'blue' ? 'red' : 'blue'; broadcast(); }
  } else if (m.t === 'lobby') {
    toLobby();
  }
}

// ---------- HTTP ----------

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon',
};

function sendFile(res, file) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found'); }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(buf);
  });
}

const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
  catch { res.writeHead(400); return res.end(); }
  if (pathname.includes('\0')) { res.writeHead(400); return res.end(); } // 파일 이름에 널 문자가 있으면 서버가 죽음

  if (pathname === '/') return sendFile(res, path.join(PUBLIC_DIR, 'play.html'));
  if (pathname === '/host') {
    if (!isLocal(req.socket.remoteAddress)) {
      res.writeHead(302, { Location: '/' }); return res.end();
    }
    return sendFile(res, path.join(PUBLIC_DIR, 'host.html'));
  }
  if (pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (pathname === '/api/info') {
    res.writeHead(200, { 'Content-Type': TYPES['.json'], 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ url: joinUrl(), addresses: lanAddresses() }));
  }
  if (pathname === '/qr.svg') {
    const qr = qrcode(0, 'M');
    qr.addData(joinUrl());
    qr.make();
    res.writeHead(200, { 'Content-Type': TYPES['.svg'], 'Cache-Control': 'no-store' });
    return res.end(qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true }));
  }
  const file = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }
  sendFile(res, file);
});

// ---------- WebSocket ----------

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
wss.on('error', () => {}); // 포트가 이미 쓰이는 경우 등은 아래 server.on('error')에서 처리 (이 줄이 없으면 거기까지 가기 전에 꺼짐)

wss.on('connection', (ws, req) => {
  ws.isAlive = true;
  ws.role = null;
  ws.player = null;
  ws.local = isLocal(req.socket.remoteAddress);
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('error', () => {});

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    if (!m || typeof m.t !== 'string') return;

    if (m.t === 'host') {
      if (!ws.local) return send(ws, { t: 'error', code: 'host_local_only' });
      ws.role = 'host';
      hosts.add(ws);
      send(ws, { t: 'ranks', list: rankList() });
      return send(ws, snapshot());
    }
    if (ws.role === 'host') return onHostMessage(ws, m);
    onPlayerMessage(ws, m);
  });

  ws.on('close', () => {
    hosts.delete(ws);
    const p = ws.player;
    if (p && p.ws === ws) {
      p.ws = null;
      p.connected = false;
      p.lostAt = Date.now();
      if (phase === 'game') { dropFlagOf(p); dropRpgOf(p); }
      clearTimeout(p.dropTimer);
      if (phase === 'lobby') {
        p.dropTimer = setTimeout(() => {
          if (!p.connected && players.get(p.key) === p) {
            players.delete(p.key);
            console.log(`- ${p.name} 연결 끊김`);
            broadcast();
          }
        }, DROP_AFTER_MS);
      }
      broadcast();
    }
  });
});

// 응답 없는 연결 정리
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch {}
  }
}, 5000).unref();

// ---------- 시작 ----------

let tries = 0;
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && tries < 10) {
    tries++; port++;
    server.listen(port, '0.0.0.0');
  } else {
    console.error('서버를 켤 수 없어요:', err.message);
    process.exit(1);
  }
});

server.on('listening', () => {
  const hostUrl = `http://localhost:${port}/host`;
  console.log('');
  console.log('  PAINTBALL PARTY 서버가 켜졌어요');
  console.log('');
  console.log(`  메인 화면 (이 컴퓨터) : ${hostUrl}`);
  console.log(`  폰 접속 주소          : ${joinUrl()}`);
  if (!lanAddresses().length) console.log('  ! 와이파이 주소를 찾지 못했어요. 와이파이에 연결돼 있는지 확인해 주세요.');
  console.log('');
  console.log(`  기록 파일           : ${RECORDS_FILE} (${Object.keys(records).length}명)`);
  console.log('  끄려면 Ctrl + C');
  console.log('');
  if (process.platform === 'darwin' && !process.env.NO_OPEN) exec(`open "${hostUrl}"`);
});

server.listen(port, '0.0.0.0');
