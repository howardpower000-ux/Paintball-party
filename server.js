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
const SnipeBrain = (() => { try { return require('./public/snipebrain.js'); } catch { return undefined; } })(); // 저격전 AI 봇의 눈 · 손 · 머리 (웹 혼자 연습에서 못 받았으면 AI 봇만 빠짐)
const FlagBrain = (() => { try { return require('./public/flagbrain.js'); } catch { return undefined; } })(); // 깃발 뺏기에서 판 전체를 보는 머리
const FLAG_NET = (() => { try { return FlagBrain.loadNet(require('./public/flagnet.js')); } catch { return null; } })();
const SiteBrain = (() => { try { return require('./public/sitebrain.js'); } catch { return undefined; } })(); // 거점 있는 팀전에서 판 전체를 보는 머리
const SITE_NET = (() => { try { return SiteBrain.loadNet(require('./public/sitenet.js')); } catch { return null; } })();
const SNIPE_NET = (() => { try { return SnipeBrain.loadNet(require('./public/snipenet.js')); } catch { return null; } })(); // 배운 신경망
const RIFLE_NET = (() => { try { return SnipeBrain.loadNet(require('./public/riflenet.js')); } catch { return null; } })(); // 일반 총으로 싸우는 신경망
const FLAG_FIGHT = (() => { try { return SnipeBrain.loadNet(require('./public/flagfight.js')); } catch { return null; } })(); // 깃발 뺏기 작전(flagnet.js)과 짝을 맞춰 배운 싸움 신경망 (없으면 SNIPE_NET으로)
const AI_GUNS = [...(SNIPE_NET ? ['sniper'] : []), ...(RIFLE_NET ? ['normal'] : [])];
const SNIPE_MAP = (() => { try { return require('./public/snipemap.js'); } catch { return null; } })(); // 맵마다 상대가 잘 나타나는 쪽 (tools/ai/know.js가 만듦. 없어도 돌아감)

const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_PLAYERS = 6;
const NAME_MAX = 10;
const DROP_AFTER_MS = 20000; // 대기실에서 연결이 끊긴 플레이어를 지우기까지의 시간
const TICK_MS = 33; // 위치 동기화 주기 (초당 30회) — 짧을수록 상대가 덜 늦게 보임
// 와이파이 부담 줄이기: 폰이 많으면 위치를 덜 자주 주고받음. 폰 수 ≤ 앞 숫자면 뒤 간격(ms) (폰 → 서버, 서버 → 폰 모두)
// 와이파이는 보내는 '개수'가 많을 때 막힘. 다른 사람은 받은 위치 사이를 이어 그리므로(game.js) 간격이 길어져도 부드러움. 메인 화면은 같은 컴퓨터라 언제나 매 박자
const NET_STEPS = [[4, 33], [Infinity, 50]];
const NET_MS = Number(process.env.NET_MS) > 0 ? Math.max(TICK_MS, Math.min(100, Number(process.env.NET_MS))) : 0; // 시험용: 폰 수와 상관없이 이 간격(ms)으로 (NET_MS=50 node server.js)
// 폰은 위치마다 '이 자리에 있던 서버 시각'(tm)을 적어 보냄(game.js). 이 창을 벗어난 값은 잘라 냄: 아주 오래된 것 · 앞으로 올 시각
const STAMP_OLD = 1000, STAMP_AHEAD = 50;

// ----- 게임 규칙 (여기 숫자만 바꾸면 밸런스 조정 가능) -----
// 승리 점수 3가지와 개인전·깃발 뺏기 시간은 큰 화면 ⚙ 설정(목표 점수 · 한 판 시간)과 폰 혼자 하기에서, 저격전 쿨타임(SNIPE_SEC)은 큰 화면 ⚙ 설정에서 바꿀 수 있음. 아래는 서버를 켰을 때의 기본값
const ROUND_SEC = Number(process.env.ROUND_SEC) || 180; // 개인전 한 판 길이 (초)
const TEAM_TARGET = Number(process.env.TEAM_TARGET) || 2000; // 팀전 승리 점수
const TEAM_KILL_TARGET = Number(process.env.TEAM_KILL_TARGET) || 1500; // 거점을 끈 팀전 승리 점수 (킬로만 점수, 킬 1번 100점)
const MAX_HP = 100;
const DAMAGE = 20;          // 한 발 데미지 (5발 맞으면 탈락)
const KILL_POINTS = 100;    // 탈락시키면 얻는 점수
const SITE_POINTS = 25;     // 팀전: 거점 안에 있는 사람 1명당 1초마다 얻는 점수 (적이 같이 있으면 0)
// 깃발 뺏기
const CTF_SEC = Number(process.env.CTF_SEC) || 300;      // 한 판 길이 (5분, 설정에서 바꿀 수 있음)
const CTF_TARGET = Number(process.env.CTF_TARGET) || 3;  // 먼저 이 점수를 내면 승리 (기본값, 설정에서 바꿀 수 있음)
const FLAG_R = 1.5;            // 깃발을 줍거나 기지에 찍는 거리 (m)
const FLAG_RETURN_MS = 10000;  // 떨어진 깃발이 저절로 돌아가는 시간
const CTF_CAP_POINTS = 300, CTF_RETURN_POINTS = 100, CTF_TAKE_POINTS = 50, CARRIER_KILL_BONUS = 50;
// 깃발 뺏기 RPG: 한 팀이 승리 점수의 절반(올림)을 내면 가운데에 1개 (3점 승리면 2점)
const RPG_AT = Number(process.env.RPG_AT) || 0;           // 팀전: 어느 팀이든 승리 점수의 절반(2000점이면 1000)에 처음 도달하면 거점에 RPG 1개 (거점을 끄면 가운데에). 숫자를 주면 거점 켠 팀전은 그 점수로 고정
const RPG_SHOTS = 5;        // RPG 탄수 (재장전 없음)
const RPG_DAMAGE = 100;     // RPG 직격 데미지
const RPG_SPLASH = 80;      // RPG 폭발에 휘말렸을 때 데미지
const MG_MAG = 50;          // 머신건전: 탄창
const MG_RELOAD_MS = 2000;  // 머신건전: 다 쓰면 장전 시간
const RPG_MAG = 5;          // RPG전: 탄창 (거점에 떨어지는 RPG는 5발 쓰면 사라짐)
const RPG_RELOAD_MS = 2500; // RPG전: 다 쓰면 장전 시간
const RELOAD_SLACK_MS = 500; // 폰과 서버 시간 차이를 봐주는 여유 (와이파이가 순간 밀려 늦게 도착한 것까지)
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
const SNIPE_SEC = Number(process.env.SNIPE_SEC) || 1.1; // 저격전: 한 발 쏘고 다음 발까지 (초, 설정에서 바꿀 수 있음)
const SHOT_BURST_MS = 600;  // 연사 제한 여유: 와이파이가 밀려 한꺼번에 도착한 정상 탄환을 이만큼까지 인정
const REWIND_MS = 400;      // 맞혔다는 보고를 인정하는 최대 과거 (이보다 전에 떠난 자리는 맞은 걸로 치지 않음)
const REWIND_MAX = 1000;    // 보고가 와이파이에서 늦게 온 경우: 쏜 사람 화면에 보였던 시각(vt)까지는 더 과거도 인정하되 이만큼까지만
const REWIND_PAD = 200;     // vt 앞뒤로 봐주는 여유 (ms)
const HIT_SLACK = 1.2;      // 보고된 탄착점과 상대가 지나온 길 사이 허용 거리 (m) = 피격 반지름 0.56 + 여유
const RPG_SLACK = 1.5;      // 폭발 반경에 더하는 여유 (m)
const WORLD_BACKLOG = 4096; // (빠른 길이 없을 때) 폰으로 보낼 데이터가 이만큼 밀려 있으면 위치 소식은 건너뜀 (밀린 만큼 계속 늦어지는 것을 막음)
const ITEMS_AGAIN = 2;      // 아이템이 바뀌면 폰에는 목록을 이만큼 이어서 보냄 (위치 소식은 하나쯤 사라질 수 있음. 다 사라져도 0.5초 안에 또 감)
const COLORS = ['#ff3d8b', '#2f8bff', '#3ddc5b', '#ffc21a', '#9b5cff', '#ff7a1a'];

let port = Number(process.env.PORT) || 3000;

// ---------- 허브(party-hub) ----------
// 허브로 켜지면 HUB_URL이 넘어옴. 로그인은 허브에서 하고, 여기는 폰이 가져온 표(token)를 허브에 물어 누구인지 앎.
// 허브 계정은 개인 코드 하나와 연결됨 (record.acct = 아이디) → 어느 폰에서 들어와도 같은 기록이 이어짐
const HUB_URL = process.env.HUB_URL || null, HUB_PORT = Number(process.env.HUB_PORT) || 0, HUB_DIR = process.env.HUB_DIR || null;
// 빠른 길(허브의 link/server.js): 위치 소식처럼 새것이 오면 옛것은 쓸모없는 것이, 와이파이에서 하나 사라졌다고 뒤의 것까지 기다리지 않게 함. 없으면(허브 없이 켬 · 예전 허브) 웹소켓으로만
const LINK = (() => { try { return require(path.join(HUB_DIR, 'link', 'server.js')); } catch { return null; } })();
function hubWho(token, cb) { // 허브에 '이 표는 누구 거예요?' → cb(아이디 | null)
  if (!HUB_URL || typeof token !== 'string' || token.length < 10 || token.length > 100) return cb(null);
  let done = false; const fin = (v) => { if (!done) { done = true; cb(v); } };
  const req = http.get(HUB_URL + '/api/who?t=' + encodeURIComponent(token), (r) => { let b = ''; r.on('data', (c) => { b += c; }); r.on('end', () => { try { const j = JSON.parse(b); fin(typeof j.id === 'string' ? j.id : null); } catch { fin(null); } }); });
  req.on('error', () => fin(null)); req.setTimeout(3000, () => { req.destroy(); fin(null); });
}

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
  // 맥이 인터넷 공유로 와이파이를 직접 만들면 폰들은 bridge100(보통 192.168.2.1) 쪽에 있음 → 맨 앞. (192.168.64부터는 가상 컴퓨터가 쓰는 자리라 뺌)
  // 아이폰을 USB로 꽂은 쪽(172.20.10.x)은 다른 폰이 닿을 수 없으니 뒤로. 단, en0이면 맥이 아이폰 핫스팟에 붙은 것이라 그대로
  const rank = ({ name: n, address: a }) => (/^bridge1\d\d$/.test(n) && /^192\.168\.([2-9]|[1-5]\d|6[0-3])\./.test(a) ? 0 : n === 'en0' ? 1 : a.startsWith('172.20.10.') ? 4 : /^en\d+$/.test(n) ? 2 : /^(eth|wl)/.test(n) ? 3 : 5);
  out.sort((a, b) => rank(a) - rank(b));
  return out;
}

function joinUrl() {
  const lan = lanAddresses();
  const host = process.env.HOST_IP || (lan[0] && lan[0].address) || 'localhost';
  return `http://${host}:${HUB_PORT || port}/`; // (허브로 켰으면 QR은 허브 주소: 거기서 로그인하고 이 게임으로 넘어옴)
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
const mapSel = { ffa: 'ffa', team: 'team', ctf: 'team', train: 'range', br: 'br' };
function mapKey() { return mapSel[mode]; }
function supports(id, md) {
  if (typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(MAPS, id)) return false;
  const m = MAPS[id];
  if (md === 'train') return !!m.train;
  if (md === 'br') return !!m.br;
  if (m.br) return false; // 배틀로얄 맵은 배틀로얄 전용
  if (md === 'ctf') return !!(m.spawns.blue && m.spawns.red);
  return md === 'team' ? !!(m.site && m.spawns.blue && m.spawns.red) : !!m.spawns.all;
}
const MAP_LIST = Object.keys(MAPS).map((id) => ({ id, label: MAPS[id].label || id, ffa: supports(id, 'ffa'), team: supports(id, 'team'), ctf: supports(id, 'ctf'), train: supports(id, 'train'), br: supports(id, 'br') }));
let endsAt = 0;
let teamScore = { blue: 0, red: 0 };
// 깃발 뺏기 상태. flag.state: 'base' | 'carried' | 'dropped'
let ctf = null;
function newCtf() {
  const base = (team) => { // 맵이 정해 둔 깃발 자리(flags, 층 높이 y까지), 없으면 팀 리스폰 자리들의 가운데에 가장 가까운 리스폰 자리
    if (MAP.flags && MAP.flags[team]) return MAP.flags[team];
    const list = MAP.spawns[team];
    const cx = list.reduce((a, q) => a + q.x, 0) / list.length, cz = list.reduce((a, q) => a + q.z, 0) / list.length;
    return list.slice().sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz))[0];
  };
  const mk = (team) => { const b = base(team); return { team, bx: b.x, bz: b.z, by: b.y || 0, x: b.x, z: b.z, y: b.y || 0, state: 'base', holder: null, dropAt: 0 }; };
  return { score: { blue: 0, red: 0 }, kills: { blue: 0, red: 0 }, flags: { blue: mk('blue'), red: mk('red') }, sudden: false };
}
const other = (t) => (t === 'blue' ? 'red' : 'blue');
const TEAM_KO = { blue: '블루', red: '레드' };
function carrying(p) { return !!ctf && ['blue', 'red'].some((t) => ctf.flags[t].holder === p.id); }
function flagEvent(ev, team, p) { sendAll({ t: 'flag', ev, team, by: p ? p.id : null }); }
function returnFlag(f) { f.state = 'base'; f.x = f.bx; f.z = f.bz; f.y = f.by; f.holder = null; f.dropAt = 0; }
// 깃발을 든 사람이 죽거나 나가면 그 자리에 떨어뜨림 (물이나 구멍이면 바로 기지로)
function dropFlagOf(p) {
  if (!ctf) return;
  for (const t of ['blue', 'red']) {
    const f = ctf.flags[t];
    if (f.holder !== p.id) continue;
    if (solidGround(p.x, p.z)) { f.state = 'dropped'; f.x = p.x; f.z = p.z; f.y = floorUnder(p); f.holder = null; f.dropAt = Date.now(); flagEvent('drop', t, p); }
    else { returnFlag(f); flagEvent('return', t, null); }
  }
}
function ctfTick(now) {
  for (const t of ['blue', 'red']) {
    const f = ctf.flags[t];
    if (f.state === 'carried') {
      const h = findPlayer(f.holder);
      if (!h || !h.connected || h.hp <= 0) { if (h) dropFlagOf(h); else { returnFlag(f); flagEvent('return', t, null); } continue; }
      f.x = h.x; f.z = h.z; f.y = h.y || 0;
      // 우리 기지에 찍기: 우리 깃발을 뺏겼거나 떨어져 있어도 득점 (양쪽이 동시에 들고 있으면 먼저 찍는 팀이 점수)
      const home = ctf.flags[h.team];
      if (Math.hypot(h.x - home.bx, h.z - home.bz) < FLAG_R && sameFloor(h.y, home.by)) {
        ctf.score[h.team]++; h.score += CTF_CAP_POINTS;
        returnFlag(f);
        flagEvent('cap', h.team, h);
        console.log(`  ${h.name} 깃발 득점! (${ctf.score.blue}:${ctf.score.red})`);
        broadcast();
        if (ctf.score[h.team] >= settings.ctfTarget || ctf.sudden) return endGame(h.team);
      }
      continue;
    }
    if (f.state === 'dropped' && now - f.dropAt >= FLAG_RETURN_MS) { returnFlag(f); flagEvent('return', t, null); broadcast(); continue; }
    for (const p of players.values()) {
      if (dummy(p) || p.benched || !p.connected || p.hp <= 0 || Math.hypot(p.x - f.x, p.z - f.z) >= FLAG_R || !sameFloor(p.y, f.y)) continue;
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
// site: 팀전 거점 (끄면 거점이 없고 킬로만 점수를 내는 순수 팀 대결)
// 목표 점수(숫자): target 거점 켠 팀전 점수 · killTarget 거점 끈 팀전 점수(킬 1번 100점이라 1500이면 15킬) · ctfTarget 깃발 뺏기 득점 수
// 한 판 시간(초): ffaSec 개인전 · ctfSec 깃발 뺏기 (팀전은 시간 제한 없이 목표 점수까지)
// 저격전 쿨타임(ms): snipeMs 한 발 쏘고 다음 발까지. 저격전에서만 쓰고, 배틀로얄에서 줍는 저격총은 늘 BR_SNIPE_MS
const settings = { site: true, rpg: true, ff: false, shield: true, invis: true, lite: false, target: TEAM_TARGET, killTarget: TEAM_KILL_TARGET, ctfTarget: CTF_TARGET, ffaSec: ROUND_SEC, ctfSec: CTF_SEC, snipeMs: Math.round(SNIPE_SEC * 1000), aceName: '' }; // aceName: 맨 위 봇 단계의 이름 (큰 화면 ⚙에서 적음, 비어 있으면 '불가능') · lite: 가벼운 그래픽 (폰이 캐릭터·맵 장식을 단순하게 그림, 게임 규칙은 같음)
// 숫자 설정으로 받아 주는 범위 [가장 작게, 가장 크게, 단위]. 큰 화면·폰의 −/+ 단계는 host.html·play.html의 NUM_STEPS
const NUM_RANGE = { target: [100, 20000, 100], killTarget: [100, 10000, 100], ctfTarget: [1, 20, 1], ffaSec: [30, 1800, 30], ctfSec: [60, 1800, 30], snipeMs: [300, 10000, 100] };
function numValue(k, v) { // 범위 밖이면 끝으로, 단위에 맞게 반올림. 숫자가 아니면 null
  const r = NUM_RANGE[k];
  if (!r || typeof v !== 'number' || !Number.isFinite(v)) return null;
  return Math.min(r[1], Math.max(r[0], Math.round(v / r[2]) * r[2]));
}
const siteOn = () => mode === 'team' && settings.site; // 이번 팀전에 거점이 있는지
function teamTarget() { return settings.site ? settings.target : settings.killTarget; }
function teamRpgAt() { return settings.site && RPG_AT ? RPG_AT : Math.max(KILL_POINTS, Math.round(teamTarget() / 2 / KILL_POINTS) * KILL_POINTS); }
const ctfRpgAt = () => Math.ceil(settings.ctfTarget / 2);
// 전투 종류: 'normal' 일반전 | 'sniper' 저격전 | 'mg' 머신건전 | 'rpg' RPG전 (모두가 같은 기본 무기)
let weapon = 'normal';
const WEAPONS = ['normal', 'sniper', 'mg', 'rpg'];
function baseMag() { return weapon === 'mg' ? MG_MAG : weapon === 'rpg' ? RPG_MAG : 0; }
function refill(p) { p.mag = mode === 'br' && p.gun ? gunMag(p.gun) : baseMag(); p.reloadUntil = 0; }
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
function acctCode(id) { // 이 허브 계정에 연결된 개인 코드
  if (!id) return null;
  for (const r of Object.values(records)) if (r.acct === id) return r.code;
  return null;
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
    const key = (p) => (isBr() ? [-(p.place || 99), p.kills, -p.deaths] : [p.score, p.kills, -p.deaths]); // 배틀로얄은 등수로
    const cmp = (a, b) => { const x = key(a), y = key(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : 0; return 0.5; };
    for (const p of ppl) {
      let sum = 0;
      for (const q of ppl) if (q !== p) sum += cmp(p, q) - exp(records[p.code].r, records[q.code].r);
      delta.set(p, kOf(records[p.code]) * sum / (ppl.length - 1));
    }
  }
  const order = ppl.slice().sort((a, b) => (isBr() ? (a.place || 99) - (b.place || 99) : 0) || b.score - a.score || b.kills - a.kills || a.deaths - b.deaths);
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
    max: capacity(),
    teamScore, target: teamTarget(), rpgAt: teamRpgAt(), roundSec: settings.ffaSec, winner, mvp, settings,
    ctf: ctf ? { score: ctf.score, kills: ctf.kills, target: settings.ctfTarget, sec: settings.ctfSec, bases: { blue: [ctf.flags.blue.bx, ctf.flags.blue.bz, ctf.flags.blue.by], red: [ctf.flags.red.bx, ctf.flags.red.bz, ctf.flags.red.by] }, sudden: ctf.sudden } : { target: settings.ctfTarget, sec: settings.ctfSec },
    solo, botLevel, botLevels: Object.fromEntries(Object.keys(BOT_LEVELS).filter((k) => !BOT_LEVELS[k].nn || AI_GUNS.length).map((k) => [k, levelName(k)])), snipeLevels: Object.keys(BOT_LEVELS).filter((k) => BOT_LEVELS[k].nn), aiWeapons: AI_GUNS, // snipeLevels: 스스로 배운 AI 봇 · aiWeapons: AI 봇이 배운 전투
    net: netMs(), // 폰이 내 위치를 보내는 간격(ms)
    players: [...players.values()].filter((p) => !(p.benched && phase !== 'lobby')).map((p) => ({
      id: p.id, name: p.name, color: p.color, team: p.team, connected: p.connected, bot: !!p.bot, ai: p.ai ? 1 : 0,
      score: Math.round(p.score), kills: p.kills, deaths: p.deaths, rk: p.bot ? null : rankInfo(p), place: p.place || 0, out: !!p.out,
    })),
  };
}

function send(ws, msg) { out(ws, JSON.stringify(msg)); }

// ---------- 폰으로 보내기: 경기 중 자잘한 소식은 모아서 ----------
// 와이파이는 보내는 '개수'가 많을 때 막힘: 머신건전에서 6명이 쏘면 쏠 때마다 가는 'fire'만 폰마다 초당 100개가 넘음.
// 경기 중 sendAll · sendPlayers로 보내는 소식은 폰마다 모아 두었다가 다음 박자(0.033초 안)에 한 덩어리([..])로 보냄. 위치 소식(w)은 길이 달라서 여기 안 붙음(fast).
// 그 폰에 다른 것을 보낼 때는 모아 둔 것을 앞에 붙여 같이 보내므로 순서는 그대로. 메인 화면에는 모으지 않고 바로
function out(ws, data) {
  if (!ws || ws.readyState !== 1) return;
  if (ws.q && ws.q.length) { ws.q.push(data); data = '[' + ws.q.join(',') + ']'; ws.q.length = 0; }
  ws.send(data);
}
function later(ws, data) { if (ws && ws.readyState === 1) (ws.q || (ws.q = [])).push(data); }
function flushQ(ws) {
  if (!ws || !ws.q || !ws.q.length) return;
  const data = ws.q.length === 1 ? ws.q[0] : '[' + ws.q.join(',') + ']';
  ws.q.length = 0;
  if (ws.readyState === 1) ws.send(data);
}
// 위치 · 지연 재기처럼 늦으면 버려도 되는 소식은 빠른 길로. 사건(쏘기 · 맞힘 · 부활 · 점수 …)은 절대 여기 싣지 않음: 사라질 수 있고, 사건 소식과 누가 먼저 도착할지도 모름
function fast(ws, data) {
  if (LINK) return LINK.fast(ws, data);
  if (!ws || ws.readyState !== 1 || ws.bufferedAmount >= WORLD_BACKLOG) return false;
  ws.send(data); return true;
}
// 지금 연결된 폰 수에 맞는 위치 주고받기 간격
function netMs() {
  if (NET_MS) return NET_MS;
  let n = 0; for (const p of players.values()) if (!p.bot && !p.ai && p.ws && p.ws.readyState === 1) n++;
  for (const [max, ms] of NET_STEPS) if (n <= max) return ms;
  return 50;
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
    for (const p of players.values()) if (p.ws) out(p.ws, data);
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
  if (phase === 'game') send(ws, { t: 'spawn', x: p.x, z: p.z, yaw: p.yaw, y: p.y || 0, l: p.life, cd: Math.max(0, (p.shotDue || 0) - Date.now()) }); // cd: 다시 들어온 폰도 남은 쿨타임(ms)은 마저 기다림
}

function validKey(k) { return typeof k === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(k); }

function onPlayerMessage(ws, m) {
  if (m.t === 'auth' && HUB_URL) { // 허브 계정으로 로그인
    return hubWho(m.hub, (id) => {
      if (ws.readyState !== 1) return;
      ws.acct = id || null;
      send(ws, { t: 'acct', ok: !!id, id: id || null, code: acctCode(id) });
    });
  }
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
    if (ws.acct) { // 허브 계정으로 들어옴: 계정에 연결된 코드를 씀
      const mine = acctCode(ws.acct);
      if (m.claim) { // 쓰던 코드를 이 계정에 연결
        const r = records[code];
        if (r.acct && r.acct !== ws.acct) return send(ws, { t: 'error', code: 'code_other_acct' });
        if (mine && mine !== code) {
          if (records[mine].g > 0) return send(ws, { t: 'error', code: 'acct_has_code' });
          delete records[mine].acct; // (아직 한 판도 안 한 빈 기록이면 연결을 풀고 쓰던 코드로 바꿔 줌)
        }
        if (r.acct !== ws.acct) { r.acct = ws.acct; saveRecords(); console.log(`  ${code} → 계정 ${ws.acct}에 연결`); }
      } else if (mine) code = mine;
      else if (code && !records[code].acct) { records[code].acct = ws.acct; saveRecords(); console.log(`  ${code} → 계정 ${ws.acct}에 연결 (이 폰에 있던 코드)`); } // 이 폰에 저장돼 있던 코드를 계정에 연결
      else code = null;
      const busy = code && [...players.values()].find((q) => q.code === code && q.key !== m.key);
      if (busy) return send(ws, { t: 'error', code: 'acct_in_use' });
    }
    const holder = code && [...players.values()].find((q) => q.code === code && q.key !== m.key);
    if (holder) {
      if (m.claim) return send(ws, { t: 'error', code: 'code_in_use' });
      code = null;
    }
    if (p) {
      p.name = uniqueName(name, p.key); // 닉네임 변경
      if (code && code !== p.code) p.code = code;
      if (!p.code) p.code = newRecord(p.name).code;
      if (ws.acct && !records[p.code].acct) records[p.code].acct = ws.acct;
      records[p.code].name = p.name; saveRecords();
      attach(ws, p);
    } else {
      if (phase !== 'lobby') return send(ws, { t: 'error', code: 'in_game' });
      if (players.size >= capacity() && aiBots().length) players.delete(aiBots().pop().key); // 사람이 오면 봇 자리를 내줌
      if (humans().length >= MAX_PLAYERS || players.size >= capacity()) return send(ws, { t: 'error', code: 'full' });
      p = { key: m.key, id: nextId++, name: uniqueName(name, m.key), color: freeColor(), team: smallerTeam(),
            ws: null, connected: false, dropTimer: null,
            x: 0, z: 0, yaw: 0, pitch: 0, life: 0, score: 0, kills: 0, deaths: 0,
            hp: MAX_HP, respawnAt: 0, safeUntil: 0, lastShot: 0, regenAt: 0, mag: 0, reloadUntil: 0, proj: new Map() };
      p.code = code || newRecord(p.name).code;
      if (ws.acct && !records[p.code].acct) { records[p.code].acct = ws.acct; saveRecords(); } // (새로 만든 기록을 계정에 연결)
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
    if (m.l !== undefined && m.l !== p.life) return; // 부활하기 전에 보낸 위치가 늦게 온 것 → 새 자리에서 옛 자리로 끌려가지 않게 버림
    const lim = (v, half) => Math.max(-half, Math.min(half, v));
    if ([m.x, m.z, m.yaw, m.pitch].every(Number.isFinite)) {
      p.x = lim(m.x, MAP.w / 2 - MAP.playerR);
      p.z = lim(m.z, MAP.d / 2 - MAP.playerR);
      p.yaw = m.yaw;
      p.pitch = lim(m.pitch, 1.5);
      p.y = Math.max(0, Math.min(9, Number(m.y) || 0)); // 2층·계단 높이
      stamp(p, m.tm);
      remember(p, p.posAt);
      // 다리가 아닌 곳으로 강을 건너면 낙사. 폰이 '떨어지는 중'(f)이라고 알렸고 가장자리 1cm 안이면 폰 판단을 따름
      // (폰은 좌표를 반올림해서 보내므로, 경계선 위에서는 폰과 서버 판단이 엇갈릴 수 있음)
      if (p.y < 0.3 && (!onGround(p.x, p.z) || (m.f === 1 && atEdge(p.x, p.z)))) fallDeath(p);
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
  if (m.t === 'ping') { fast(ws, JSON.stringify({ t: 'pong', c: Number(m.c) || 0 })); return; } // 지연 측정
  if (m.t === 'net') { // 폰이 잰 자기 통신 상태 (지연, 끊김, 화면 속도) → 메인 화면에 보여 줌
    const p = ws.player, n = (v, max) => (Number.isFinite(v) ? Math.max(-1, Math.min(max, Math.round(v))) : -1);
    if (p) p.nq = [n(m.p, 9999), n(m.j, 9999), n(m.f, 240), Date.now()];
    return;
  }
  if (m.t === 'prep') { if (typeof m.map === 'string') prepNav(m.map); return; } // 혼자 하기에서 고른 맵: 길 찾기 표를 미리 만들어 둠
  if (m.t === 'solo' || m.t === 'soloAgain' || m.t === 'soloLobby') return onSolo(ws.player, m);
  if (m.t === 'use') return useItem(ws.player, m.k);
  if (m.t === 'swap') return swapGun(ws.player, m.id);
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
  for (const p of players.values()) if (p.ws) { if (phase === 'game') later(p.ws, data); else out(p.ws, data); }
}

// 발 디딜 곳이 있는지: 얼음 구멍, 연못, 강·협곡(다리 위는 괜찮음). 움직이는 다리는 펴져 있을 때만.
const BRIDGE_OPEN_MS = 20000, BRIDGE_CLOSED_MS = 10000;
let bridgeOpen = true;
function onGround(x, z) { // (봇 길 찾기가 한 번에 수백 번 부름 → 빈 목록을 새로 만들지 않게 씀)
  const hs = MAP.holes, ps = MAP.pools;
  if (hs) for (let i = 0; i < hs.length; i++) { const h = hs[i]; if ((x - h.x) ** 2 + (z - h.z) ** 2 < h.r * h.r) return false; }
  if (ps) for (let i = 0; i < ps.length; i++) { const q = ps[i]; if (x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1) return false; } // 연못 물 (네모)
  const r = MAP.river || MAP.canyon;
  if (!r || x <= r.x0 || x >= r.x1) return true;
  return (MAP.decks || []).some((d) => z >= d.z0 && z <= d.z1 && x >= d.x0 && x <= d.x1 && (d.kind !== 'moving' || bridgeOpen));
}
function atEdge(x, z) {
  const E = 0.01;
  return !onGround(x + E, z) || !onGround(x - E, z) || !onGround(x, z + E) || !onGround(x, z - E);
}
// p가 지금 자리에 '있던' 서버 시각(p.posAt, performance.now 기준). 폰이 적어 보낸 tm을 쓰면 와이파이가 들쭉날쭉 늦어도 움직임의 시간 간격은 그대로임.
// 도착한 시각으로 적으면(예전) 늦게 온 만큼 다른 폰 화면에서 느려졌다 빨라졌다 함. tm이 없으면(예전 화면) 도착한 지금. 시간은 거꾸로 가지 않게
function stamp(p, tm) {
  const now = performance.now();
  p.posAt = Math.max((p.posAt || 0) + 1, Number.isFinite(tm) ? Math.max(now - STAMP_OLD, Math.min(now + STAMP_AHEAD, tm)) : now);
}
// 각 플레이어가 최근에 지나온 길 (그 자리에 있던 시각 = posAt, x, z를 차례로 넣은 배열). 맞혔다는 보고가 오면 이 길과 견줘 봄.
// 폰 화면도 같은 시각(위치 소식의 '묵은 시간')으로 그리므로, 쏜 사람 화면에 보였던 시각(vt)을 여기서 그대로 찾으면 됨
function remember(p, at) {
  const h = p.hist || (p.hist = []), old = performance.now() - REWIND_MAX;
  h.push(at, p.x, p.z);
  while (h.length > 3 && h[3] <= old) h.splice(0, 3); // 기억 구간이 시작될 때의 위치 하나는 남김
}
// 맞힘 보고에 실려 온 '쏜 사람 화면에 그 상대가 보였던 서버 시각'(vt)으로, 얼마나 과거까지 인정할지 정함.
// 평소에는 REWIND_MS 그대로. 보고가 와이파이에서 밀려 늦게 왔을 때만 그만큼 더 과거를 봄 (쏜 사람 화면에서는 정상적으로 맞힌 것)
function rewindFor(vt) {
  if (!Number.isFinite(vt)) return REWIND_MS;
  return Math.max(REWIND_MS, Math.min(REWIND_MAX, performance.now() - vt + REWIND_PAD));
}
function distSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const k = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - (ax + dx * k), pz - (az + dz * k));
}
// (x, z)가 t가 최근 REWIND_MS 동안 지나온 길에서 r 이내인지.
// 쏜 사람 화면에는 상대가 조금 과거 위치로 보이므로 그만큼은 인정하되, 오래전에 떠난 자리는 인정하지 않음.
function wasNear(t, x, z, r, rewind) {
  let bx = t.x, bz = t.z;
  if (Math.hypot(bx - x, bz - z) <= r) return true;
  const h = t.hist || [], from = performance.now() - (rewind || REWIND_MS);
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

// ---------- 여러 층 (MAP.floors가 있는 맵) ----------
// 폰 game.js의 floorAt · collide와 같은 규칙: STEP_S까지는 저절로 올라서고, 머리 위 BODY_S 안에 상자가 있으면 못 지나감
const STEP_S = 0.45, BODY_S = 1.7, FOOT_S = 0.24;
const sameFloor = (a, b) => Math.abs((a || 0) - (b || 0)) < 1.3; // 줍기 · 거점 · 깃발은 같은 층에 있어야 함
let pgrid = null, pgridOf = null; // 2m 칸마다 걸친 상자 (난간 bars도 들어감: 몸은 막히니까)
function physGrid() {
  if (pgridOf === MAP) return pgrid;
  const C = 2, nx = Math.ceil(MAP.w / C), nz = Math.ceil(MAP.d / C), cells = Array.from({ length: nx * nz }, () => []), pad = 0.55;
  for (const b of MAP.boxes) {
    const q = { x0: b.x - b.sx / 2, x1: b.x + b.sx / 2, z0: b.z - b.sz / 2, z1: b.z + b.sz / 2, y0: b.y0 || 0, y1: (b.y0 || 0) + b.h };
    for (let j = Math.max(0, Math.floor((q.z0 - pad + MAP.d / 2) / C)); j <= Math.min(nz - 1, Math.floor((q.z1 + pad + MAP.d / 2) / C)); j++)
      for (let i = Math.max(0, Math.floor((q.x0 - pad + MAP.w / 2) / C)); i <= Math.min(nx - 1, Math.floor((q.x1 + pad + MAP.w / 2) / C)); i++) cells[j * nx + i].push(q);
  }
  pgridOf = MAP;
  const n = [], cs = new Int32Array(cells.length + 1); cells.forEach((c, k) => { for (const q of c) n.push(q.x0, q.x1, q.z0, q.z1, q.y0, q.y1); cs[k + 1] = n.length; }); // 칸마다 상자들을 이어 붙인 숫자 배열 (floorY · bodyHit이 아주 자주 읽음)
  return pgrid = { C, nx, nz, cells, cs, bx: Float64Array.from(n), hw: MAP.w / 2, hd: MAP.d / 2 };
}
const NONE = [];
function physNear(x, z) {
  const g = physGrid(), i = Math.floor((x + MAP.w / 2) / g.C), j = Math.floor((z + MAP.d / 2) / g.C);
  return i < 0 || j < 0 || i >= g.nx || j >= g.nz ? NONE : g.cells[j * g.nx + i];
}
// 높이 y에 있는 사람의 발밑 (올라설 수 있는 윗면 중 가장 높은 곳, 없으면 땅 0)
function floorY(x, z, y) {
  const g = pgridOf === MAP ? pgrid : physGrid(), i = Math.floor((x + g.hw) / g.C), j = Math.floor((z + g.hd) / g.C);
  if (!(i >= 0 && j >= 0 && i < g.nx && j < g.nz)) return 0;
  const bx = g.bx, c = j * g.nx + i, top = y + STEP_S + 0.01; let best = 0;
  for (let q = g.cs[c], e = g.cs[c + 1]; q < e; q += 6) { const y1 = bx[q + 5]; if (y1 > best && y1 <= top && x > bx[q] - FOOT_S && x < bx[q + 1] + FOOT_S && z > bx[q + 2] - FOOT_S && z < bx[q + 3] + FOOT_S) best = y1; }
  return best;
}
// 높이 y에 선 몸이 r 안에서 무언가에 막히는지
function bodyHit(x, z, y, r) {
  const g = pgridOf === MAP ? pgrid : physGrid();
  if (Math.abs(x) > g.hw - r || Math.abs(z) > g.hd - r) return true;
  const i = Math.floor((x + g.hw) / g.C), j = Math.floor((z + g.hd) / g.C);
  if (!(i >= 0 && j >= 0 && i < g.nx && j < g.nz)) return false;
  const bx = g.bx, c = j * g.nx + i, hi = y + BODY_S, lo = y + STEP_S + 0.001;
  for (let q = g.cs[c], e = g.cs[c + 1]; q < e; q += 6) if (bx[q + 4] < hi && bx[q + 5] > lo && x > bx[q] - r && x < bx[q + 1] + r && z > bx[q + 2] - r && z < bx[q + 3] + r) return true;
  return false;
}
const floorUnder = (p) => (MAP.floors ? floorY(p.x, p.z, p.y || 0) : 0); // 공중에서 떨어뜨린 것은 그 아래 바닥에

function inSite(p) {
  const s = MAP.site;
  return !!s && p.x >= s.x0 && p.x <= s.x1 && p.z >= s.z0 && p.z <= s.z1 && sameFloor(p.y, s.y);
}

function placeAt(p, s) {
  p.x = s.x; p.z = s.z; p.y = s.y || 0; p.vy = 0; p.pitch = 0;
  if (nav && navCache.get(MAP) === nav && !nav.multi && !walkableAt(s.x, s.z)) { const c = nearestWalk(...cellOf(s.x, s.z)); if (c) [p.x, p.z] = cellPos(c[0], c[1]); } // 상자 안에 찍힌 시작 자리(배틀로얄 컨테이너)면 바로 옆 빈자리로
  p.yaw = Math.atan2(p.x, p.z); // 맵 가운데를 바라보게
  p.hp = MAX_HP; p.respawnAt = 0; p.regenAt = 0; p.shield = 0; p.invisUntil = 0; refill(p);
  p.snipeAt = 0; p.shotDue = 0; if (p.b) p.b.fireAt = 0; // 부활하면 바로 쏠 수 있음 (폰도 쿨타임을 0으로 되돌림. 저격전 쿨타임이 부활 시간보다 길 수도 있어서)
  if (!isBr()) { p.inv = { invis: 0, band: 0 }; sendInv(p); } // 부활하면 가진 물약은 없어짐 (배틀로얄은 부활 없음)
  p.safeUntil = Date.now() + SPAWN_SAFE_MS;
  p.life = (p.life || 0) + 1; // 몇 번째 목숨인지: 폰은 위치마다 적어 보내고(l), 위치 소식에도 실림(14번째) → 부활 전후의 소식이 뒤바뀌어 와도 섞이지 않음
  p.posAt = performance.now(); p.hist = []; remember(p, p.posAt);
  send(p.ws, { t: 'spawn', x: p.x, z: p.z, yaw: p.yaw, y: p.y, l: p.life });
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
//   wise  (어려움부터) 쓰러진 길·상대가 있는 쪽을 피해 다른 길로, 깃발 도둑 길목 막기, 부시에서 상대가 다가올 때까지 참았다가 쏘기, 다치면 부시에 숨어 회복
//   bush  돌아다니다가 가까운 부시에 숨어 기다리기로 마음먹을 확률
const BOT_LEVELS = {
  normal: { label: '보통', react: 650, sigma: 0.05, distK: 0.0011, lead: 0.45, head: 0.08, gap: 400, strafe: 0.35, fov: 100, hear: 16, retreat: 0, turn: 5, scope: 1500, keep: 0, bush: 0.18 },
  hard: { label: '어려움', react: 380, sigma: 0.03, distK: 0.0007, lead: 0.8, head: 0.25, gap: 280, strafe: 0.75, fov: 125, hear: 26, retreat: 30, turn: 8, scope: 950, keep: 8, wise: 1, bush: 0.35 },
  hell: { label: '지옥', react: 220, sigma: 0.017, distK: 0.00045, lead: 1.0, head: 0.5, gap: 215, strafe: 1.0, fov: 150, hear: 36, retreat: 40, turn: 12, scope: 650, keep: 9, wise: 1, bush: 0.4 },
  // 지옥 위 세 단계: 숫자(반응·조준)는 사람이 낼 수 있는 범위 안에서 조금씩만 올리고, 대신 "잘하는 사람이 하는 행동"을 단계마다 더함.
  // 여전히 벽 너머는 못 보고, 등 뒤는 못 보고, 반응 시간과 조준 오차가 있음 → 뒤를 잡거나 엄폐물을 끼고 싸우면 이길 수 있음.
  //   aim   영리한 조준: 몸이 가려져 있으면 머리를 봄, 상대가 벽에 막힐 자리는 앞질러 보지 않음, 사라진 상대가 갔을 곳을 짐작 (2: 로켓은 발밑으로)
  //   juke  영리한 피하기: 맞으면 방향을 바꿈, 박자가 불규칙
  //   focus 표적 고르기: 나를 쏘는 상대·깃발 든 상대·싸우던 상대를 먼저
  //   hold  놓친 상대가 사라진 자리를 겨누고 기다림 → 거기서 다시 나오면 반응 시간이 이 배수로 줄어듦
  //   mem   놓친 상대를 기억하는 시간 (ms, 기본 5000)
  //   cover 엄폐: 체력이 적거나 장전 중이면 가까운 엄폐물 뒤로 숨어, 들어온 모서리를 겨누고 기다림 (상대가 6초 안 보이면 다시 나옴)
  //   heal  숨은 김에 체력이 70까지 찰 때까지 기다림 (길어도 11초, 거점 점령 팀전은 제외)
  //   flank 돌아 들어가기: 놓친 상대에게 곧장 가지 않고 옆으로 돌아갈 확률
  //   call  콜아웃: 본 적의 위치를 가까운 팀원 봇에게 알려 줌 (팀전·깃발 뺏기)
  inferno: { label: '불지옥', react: 200, sigma: 0.015, distK: 0.0004, lead: 1.0, head: 0.55, gap: 205, strafe: 1.0, fov: 155, hear: 40, retreat: 40, turn: 13, scope: 600, keep: 9, wise: 1, bush: 0.42, aim: 1, juke: 1, focus: 1, hold: 0.8, mem: 6500 },
  abyss: { label: '심연', react: 185, sigma: 0.0135, distK: 0.00036, lead: 1.0, head: 0.6, gap: 195, strafe: 1.0, fov: 160, hear: 44, retreat: 45, turn: 14, scope: 560, keep: 9, wise: 1, bush: 0.45, aim: 1, juke: 1, focus: 1, hold: 0.7, mem: 8000, cover: 1 },
  god: { label: '신', react: 170, sigma: 0.012, distK: 0.00032, lead: 1.0, head: 0.65, gap: 185, strafe: 1.0, fov: 165, hear: 48, retreat: 50, turn: 15, scope: 520, keep: 9, wise: 1, bush: 0.48, aim: 2, juke: 1, focus: 1, hold: 0.6, mem: 10000, cover: 1, heal: 1, flank: 0.6, call: 1 },
  // 신 위 두 단계: 여기서부터는 사람보다 빠르고 정확함. 그래도 벽 너머를 보거나 백발백중은 아니고, 총은 사람 손과 똑같은 속도로 나감
  //   step   발소리: 이 거리(m) 안에서 뛰어다니는 상대는 벽 너머라도 소리로 앎 (가만히 있으면 안 들림, 부시 안에서도 마찬가지)
  //   read   탄환 읽기: 싸우던 상대가 쏘는 순간 이 확률로 피하는 방향을 바꿈
  //   gang   같이 노리기: 팀원이 싸우고 있는 상대를 먼저 노림
  //   steady 내가 움직이면서 쏠 때 · track 움직이는 상대를 쏠 때 흔들리는 정도 (1이면 다른 단계와 같음) · see 보는 계산 간격 (ms, 기본 150)
  //   rate   발사 단추를 누르고 있는 사람과 똑같은 연사 속도 (다른 단계는 gap 간격으로 들쭉날쭉)
  //   fly    쏜 탄환을 조금씩 날려 보내며 맞는지 봄 (폰에서 보이는 탄환과 같은 때에 맞음). 다른 단계는 아래 botShoot 설명 참고
  //   brave  다쳐도 숨지 않고 끝까지 싸움 (배틀로얄은 목숨이 하나라 제외. 장전 중에는 숨음). 재 보니 숨는 것보다 이쪽이 덜 짐
  //   duel   배틀로얄 싸움 셈: 서로 몇 발 남았는지 어림해, 내가 margin발 이상 앞서면 끝까지 싸우고 아니면 숨음. 숨는 자리는 남은 발수 × 이 거리(m) 안일 때만
  //   weave  상대가 보고 있는데 숨으러(깃발 들고) 뛸 때 좌우로 흔드는 정도 · dance 싸울 때 방향을 바꾸는 평균 간격 (ms)
  //   habit  버릇 읽기: 상대가 움직이는 버릇(좌우로 흔드는 박자 등)을 지켜보고 겨누는 곳을 바꿈
  //   sight  볼 수 있는 거리 · range 일반 총·머신건을 쏘는 거리 (m, 기본 55 · 42)
  //   weak   많이 다친(내가 맞힌) 상대를 먼저 · ready 소리 난 쪽을 미리 겨누고 있다가 나오면 더 빨리 쏨 (hold 배수) · loot 보호막·투명 물약을 주우러 가는 거리 (m)
  //   peek   저격총·RPG: 쏘고 나서 모서리 뒤에 숨었다가, 다음 발이 준비되기 이만큼 전(ms)에 다시 나옴
  beyond: { label: '초월', react: 115, sigma: 0.0075, distK: 0.0002, lead: 1.0, head: 0.85, strafe: 1.0, fov: 190, hear: 56, retreat: 50, turn: 20, scope: 390, keep: 9, wise: 1, bush: 0.48, aim: 2, juke: 1, focus: 1, hold: 0.55, mem: 11000, cover: 1, heal: 1, flank: 0.6, call: 1, step: 13, read: 0.6, gang: 1, steady: 0.4, see: 66, rate: 1, duel: 1.5, weave: 0.8, dance: 330, habit: 1, fly: 1, weak: 1, ready: 1, loot: 24, peek: 500, margin: 1, brave: 1, track: 0.5, range: 50, sight: 65 },
  doom: { label: '종말', react: 65, sigma: 0.0025, distK: 0.00008, lead: 1.0, head: 1, strafe: 1.0, fov: 200, hear: 60, retreat: 50, turn: 24, scope: 270, keep: 9, wise: 1, bush: 0.48, aim: 2, juke: 1, focus: 1, hold: 0.5, mem: 12000, cover: 1, heal: 1, flank: 0.6, call: 1, step: 20, read: 1, gang: 1, steady: 0.1, see: 33, rate: 1, duel: 1.5, weave: 0.8, dance: 250, habit: 1, fly: 1, weak: 1, ready: 1, loot: 30, peek: 500, margin: 1, brave: 1, track: 0.15, range: 60, sight: 75 },
  // 맨 위: 정말 아무도 못 이기게. 생각하는 방법이 따로 있음 (ace → aceThink). 아래 숫자는 다른 봇과 같이 쓰는 목표 고르기(botGoal)에만 쓰임
  impossible: { label: '불가능', ace: 1, react: 0, sigma: 0, distK: 0, lead: 1, head: 1, strafe: 1, fov: 360, hear: 0, retreat: 0, turn: 45, scope: 0, keep: 0, wise: 1, bush: 0, aim: 2, mem: 5000, rate: 1, fly: 1, loot: 26, sight: 130 },
  // AI 봇 (저격 · 일반 총): 더 센 봇이 아니라 사람 같은 봇. 사람처럼 보고 겨누는 법은 public/snipebrain.js, 싸우는 법은 기존 봇들 · 자기 자신과 싸우며 스스로 배움 (tools/ai)
  //   flag 깃발 뺏기에서 판 전체를 보는 머리(public/flagbrain.js)를 씀
  //   nn 신경망 봇 · sk 솜씨 범위 (0 처음 해 보는 사람 ~ 1 아주 잘하는 사람. 봇마다 이 안에서 아무 값) · skN 일반 총에서의 솜씨 범위 (없으면 sk) · as AI 봇이 안 배운 판에서 대신 움직일 봇
  ai1: { label: 'AI 초보', nn: 1, sk: [-1.9, -1.6], skN: [-3, -2.7], as: 'normal' },
  ai2: { label: 'AI 보통', nn: 1, sk: [-0.4, -0.15], skN: [-1.3, -1.05], as: 'hard' },
  ai3: { label: 'AI 고수', nn: 1, sk: [0.85, 1], as: 'hell', flag: 1 },
};
const BOT_NAMES = ['번개', '도토리', '망고', '콩떡', '호떡', '감자', '치즈', '모찌', '쿠키', '두부', '라떼', '젤리', '만두', '누룽지'];
const BOT_SPEED = 7.0;        // 사람과 같은 이동 속도 (m/s)
const BOT_SIGHT = 55;         // 볼 수 있는 최대 거리 (m)
const BOT_EYE = 1.55, BOT_CHEST = 1.0, BOT_HEADY = 1.45;
const HIT_R_S = 0.5625, HIT_H_S = 1.75, HEAD_Y_S = 1.2; // 폰과 같은 피격 범위
const SPEED_BASIC = 165, SPEED_MG = 132, SPEED_RPG = 55;
const FLY_MS = 15; // 날아가는 탄환을 확인하는 간격
const DUCK_MAX_MS = 3000; // 봇이 쏘고 나서 모서리 뒤에 숨어 있는 가장 긴 시간 (저격전 쿨타임이 아주 길어도 거점 · 깃발을 잊고 숨어만 있지 않게)
const BULLET = { basic: SPEED_BASIC, pistol: SPEED_BASIC, mg: SPEED_MG, rpg: SPEED_RPG, snipe: 1e9 }; // 권총도 일반 총과 같은 속도, 저격총은 쏘는 순간 바로 닿음
let botLevel = 'normal';
const levelName = (k) => (BOT_LEVELS[k].ace && settings.aceName) || BOT_LEVELS[k].label; // 화면에 보이는 난이도 이름
let solo = false;            // 폰에서 "혼자 하기"로 시작한 판
let nav = null;              // 맵 길찾기 격자
let botPid = 1;
const dummy = (p) => !!p.bot && !p.ai; // 훈련장 표적
const aiBots = () => [...players.values()].filter((p) => p.ai);
const humans = () => [...players.values()].filter((p) => !p.bot);

function capacity() { return mode === 'br' ? BR_MAX : MAX_PLAYERS; }
function addAiBot(team, lvl) {
  if (players.size >= capacity()) return null;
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
function segCircle(o, d, len, cx, cz, r, yTop) { // 나무 기둥 같은 세로 원기둥
  const fx = o[0] - cx, fz = o[2] - cz, a = d[0] * d[0] + d[2] * d[2];
  if (a < 1e-9) return Infinity;
  const bq = fx * d[0] + fz * d[2], c = fx * fx + fz * fz - r * r, disc = bq * bq - a * c;
  if (disc < 0) return Infinity;
  const t = (-bq - Math.sqrt(disc)) / a;
  if (t < 0 || t > len) return Infinity;
  return o[1] + d[1] * t <= yTop ? t : Infinity;
}
// 맵을 10m 칸으로 나눠 칸마다 상자·나무·덤불 목록을 둠 → 시야·탄환 계산 때 지나가는 칸만 확인 (큰 맵에서도 가볍게)
let wgrid = null, wstamp = 1;
function buildWorldGrid() {
  const C = MAP.floors ? 4 : 10, nx = Math.ceil(MAP.w / C) + 1, nz = Math.ceil(MAP.d / C) + 1; // (여러 층 맵은 상자가 촘촘해서 칸을 작게)
  const cells = Array.from({ length: nx * nz }, () => []), bcells = Array.from({ length: nx * nz }, () => []);
  const put = (arr, o, x0, x1, z0, z1) => {
    for (let j = Math.max(0, Math.floor((z0 + MAP.d / 2) / C)); j <= Math.min(nz - 1, Math.floor((z1 + MAP.d / 2) / C)); j++)
      for (let i = Math.max(0, Math.floor((x0 + MAP.w / 2) / C)); i <= Math.min(nx - 1, Math.floor((x1 + MAP.w / 2) / C)); i++) arr[j * nx + i].push(o);
  };
  for (const b of MAP.boxes) if (!b.bars) put(cells, b, b.x - b.sx / 2, b.x + b.sx / 2, b.z - b.sz / 2, b.z + b.sz / 2); // bars(파이프 난간)는 몸만 막음: 시야와 탄환은 사이로 지나감
  for (const tr of MAP.trees || []) { const b = { x: tr.x, z: tr.z, sx: 0.9, sz: 0.9, h: 4.5, y0: 0, tree: true }; put(cells, b, tr.x - 0.45, tr.x + 0.45, tr.z - 0.45, tr.z + 0.45); }
  for (const bu of MAP.bushes || []) put(bcells, bu, bu.x - bu.r, bu.x + bu.r, bu.z - bu.r, bu.z + bu.r);
  // 상자들을 숫자 배열로도 (rayWorld가 1초에 수천 번 물어보므로 객체를 뒤지지 않게): bb = 상자마다 x0 x1 y0 y1 z0 z1, tr = 나무, cs · ci = 칸마다 상자 번호
  const ids = new Map(), all = [];
  for (const c of cells) for (const b of c) if (!ids.has(b)) { ids.set(b, all.length); all.push(b); }
  const bb = new Float64Array(all.length * 6), tr = new Uint8Array(all.length), st = new Int32Array(all.length);
  all.forEach((b, k) => { bb[k * 6] = b.x - b.sx / 2; bb[k * 6 + 1] = b.x + b.sx / 2; bb[k * 6 + 2] = b.y0 || 0; bb[k * 6 + 3] = (b.y0 || 0) + b.h; bb[k * 6 + 4] = b.z - b.sz / 2; bb[k * 6 + 5] = b.z + b.sz / 2; tr[k] = b.tree ? 1 : 0; });
  const cs = new Int32Array(cells.length + 1), ci = [];
  cells.forEach((c, k) => { for (const b of c) ci.push(ids.get(b)); cs[k + 1] = ci.length; });
  wgrid = { C, nx, nz, cells, bcells, bb, tr, st, stamp: 0, cs, ci: Int32Array.from(ci) };
}
function eachCell(x0, z0, x1, z1, fn) { // 선분이 지나가는 칸 (DDA)
  const { C, nx, nz } = wgrid, ox = x0 + MAP.w / 2, oz = z0 + MAP.d / 2, ex = x1 + MAP.w / 2, ez = z1 + MAP.d / 2;
  let i = Math.floor(ox / C), j = Math.floor(oz / C);
  const iE = Math.floor(ex / C), jE = Math.floor(ez / C), dx = ex - ox, dz = ez - oz, si = Math.sign(dx), sj = Math.sign(dz);
  const tdx = dx ? C / Math.abs(dx) : Infinity, tdz = dz ? C / Math.abs(dz) : Infinity;
  let tx = dx ? (si > 0 ? (i + 1) * C - ox : ox - i * C) / Math.abs(dx) : Infinity, tz = dz ? (sj > 0 ? (j + 1) * C - oz : oz - j * C) / Math.abs(dz) : Infinity;
  for (let n = 0; n < 200; n++) {
    if (i >= 0 && j >= 0 && i < nx && j < nz) fn(j * nx + i);
    if (i === iE && j === jE) break;
    if (tx < tz) { tx += tdx; i += si; } else { tz += tdz; j += sj; }
  }
}
// 탄환이 처음 부딪히는 거리 (상자·나무·바깥 벽·바닥)
let rayHit = -1; // 방금 가린 상자의 번호
function boxT(k, ox, oy, oz, dx, dy, dz, len) { // 선분(o + d*t, 0<=t<=len)과 k번 상자의 첫 교차 t (없으면 Infinity)
  const bb = wgrid.bb, q = k * 6;
  let t0 = 0, t1 = len, a, c, u;
  if (dy < 1e-9 && dy > -1e-9) { if (oy < bb[q + 2] || oy > bb[q + 3]) return Infinity; }
  else { a = (bb[q + 2] - oy) / dy; c = (bb[q + 3] - oy) / dy; if (a > c) { u = a; a = c; c = u; } if (a > t0) t0 = a; if (c < t1) t1 = c; if (t0 > t1) return Infinity; }
  if (dx < 1e-9 && dx > -1e-9) { if (ox < bb[q] || ox > bb[q + 1]) return Infinity; }
  else { a = (bb[q] - ox) / dx; c = (bb[q + 1] - ox) / dx; if (a > c) { u = a; a = c; c = u; } if (a > t0) t0 = a; if (c < t1) t1 = c; if (t0 > t1) return Infinity; }
  if (dz < 1e-9 && dz > -1e-9) { if (oz < bb[q + 4] || oz > bb[q + 5]) return Infinity; }
  else { a = (bb[q + 4] - oz) / dz; c = (bb[q + 5] - oz) / dz; if (a > c) { u = a; a = c; c = u; } if (a > t0) t0 = a; if (c < t1) t1 = c; if (t0 > t1) return Infinity; }
  return t0;
}
// stop < 0: 가장 가까운 거리를 정확히 (rayWorld). stop >= 0: stop보다 가까운 것이 하나라도 있으면 바로 끝냄 (가렸는지만 알면 될 때)
function castWorld(ox, oy, oz, dx, dy, dz, maxLen, noTree, stop) {
  let best = maxLen, t;
  if (!wgrid) buildWorldGrid();
  const { C, nx, nz, cs, ci, bb, tr, st } = wgrid, hw = MAP.w / 2, hd = MAP.d / 2;
  if (stop >= 0) { // 바깥 벽 · 바닥부터 (계산이 쌈)
    if (dx > 1e-9 || dx < -1e-9) { t = (hw - ox) / dx; if (t > 0 && t < stop) return t; t = (-hw - ox) / dx; if (t > 0 && t < stop) return t; }
    if (dz > 1e-9 || dz < -1e-9) { t = (hd - oz) / dz; if (t > 0 && t < stop) return t; t = (-hd - oz) / dz; if (t > 0 && t < stop) return t; }
    if (dy < -1e-6) { t = -oy / dy; if (t > 0 && t < stop) return t; }
  }
  const stamp = ++wgrid.stamp;
  const gx = ox + hw, gz = oz + hd, ex = ox + dx * maxLen + hw, ez = oz + dz * maxLen + hd;
  let i = Math.floor(gx / C), j = Math.floor(gz / C);
  const iE = Math.floor(ex / C), jE = Math.floor(ez / C), ddx = ex - gx, ddz = ez - gz, si = Math.sign(ddx), sj = Math.sign(ddz), adx = Math.abs(ddx), adz = Math.abs(ddz);
  const tdx = ddx ? C / adx : Infinity, tdz = ddz ? C / adz : Infinity;
  let tx = ddx ? (si > 0 ? (i + 1) * C - gx : gx - i * C) / adx : Infinity, tz = ddz ? (sj > 0 ? (j + 1) * C - gz : gz - j * C) / adz : Infinity;
  const ey = oy + dy * maxLen, yLo = Math.min(oy, ey) - 1e-6, yHi = Math.max(oy, ey) + 1e-6;
  for (let n = 0; n < 200; n++) {
    if (i >= 0 && j >= 0 && i < nx && j < nz) {
      const c = j * nx + i;
      for (let e = cs[c], eE = cs[c + 1]; e < eE; e++) {
        const k = ci[e];
        if (st[k] === stamp) continue; st[k] = stamp;
        if (bb[k * 6 + 2] > yHi || bb[k * 6 + 3] < yLo || (noTree && tr[k])) continue;
        t = boxT(k, ox, oy, oz, dx, dy, dz, best);
        if (t < best) { best = t; if (t < stop) { rayHit = k; return t; } }
      }
    }
    if (i === iE && j === jE) break;
    const tn = tx < tz ? tx : tz;
    if (tn * maxLen > best + 1e-3) break; // 여기부터는 이미 찾은 것보다 멂
    if (tx < tz) { tx += tdx; i += si; } else { tz += tdz; j += sj; }
  }
  if (stop >= 0) return best;
  if (dx > 1e-9 || dx < -1e-9) { t = (hw - ox) / dx; if (t > 0 && t < best) best = t; t = (-hw - ox) / dx; if (t > 0 && t < best) best = t; }
  if (dz > 1e-9 || dz < -1e-9) { t = (hd - oz) / dz; if (t > 0 && t < best) best = t; t = (-hd - oz) / dz; if (t > 0 && t < best) best = t; }
  if (dy < -1e-6) { t = -oy / dy; if (t > 0 && t < best) best = t; }
  return best;
}
function rayWorld(o, d, maxLen, noTree) { return castWorld(o[0], o[1], o[2], d[0], d[1], d[2], maxLen, noTree, -1); }
// 이 선 위에 stop보다 가까운 것이 있는지. hint = 지난번에 가렸던 상자 (또 가리는 일이 많아서 먼저 봄)
function rayBlocked(ox, oy, oz, dx, dy, dz, len, noTree, stop, hint) {
  if (!wgrid) buildWorldGrid();
  if (hint >= 0 && hint < wgrid.tr.length && !(noTree && wgrid.tr[hint]) && boxT(hint, ox, oy, oz, dx, dy, dz, len) < stop) { rayHit = hint; return true; }
  rayHit = -1;
  return castWorld(ox, oy, oz, dx, dy, dz, len, noTree, Math.max(0, stop)) < stop;
}
// 눈으로 보이는지 (덤불도 시야를 가림)
function canSee(ax, az, bx, bz, by, ay = 0) {
  const o = [ax, BOT_EYE + ay, az], dx = bx - ax, dy = by - BOT_EYE - ay, dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.01) return true;
  const d = [dx / len, dy / len, dz / len];
  if (rayBlocked(o[0], o[1], o[2], d[0], d[1], d[2], len, false, len - 0.3, -1)) return false;
  let hidden = false;
  const stamp = ++wstamp;
  eachCell(ax, az, bx, bz, (c) => {
    if (hidden) return;
    for (const bu of wgrid.bcells[c]) {
      if (bu._s === stamp) continue; bu._s = stamp;
      const t = segCircle(o, d, len, bu.x, bu.z, bu.r * 0.85, 2.0);
      if (t < len - 0.3 && Math.hypot(bx - bu.x, bz - bu.z) > bu.r * 0.85) { hidden = true; return; } // 덤불 너머
    }
  });
  return !hidden;
}
// 눈(o)과 그 자리(x, y, z) 사이에 덤불이 있어서 가리는지. 그 사람이 들어가 있는 덤불은 빼고 봄 (inBushS가 따로 따짐)
function bushBetween(o, x, y, z) {
  if (!MAP.bushes || !MAP.bushes.length) return false;
  const dx = x - o[0], dy = y - o[1], dz = z - o[2], len = Math.hypot(dx, dy, dz) || 1, d = [dx / len, dy / len, dz / len], stamp = ++wstamp;
  let hidden = false;
  eachCell(o[0], o[2], x, z, (c) => {
    if (!hidden) for (const bu of wgrid.bcells[c]) { if (bu._s === stamp) continue; bu._s = stamp; if (segCircle(o, d, len, bu.x, bu.z, bu.r * 0.85, 2.0) < len - 0.3 && Math.hypot(x - bu.x, z - bu.z) > bu.r * 0.85) { hidden = true; return; } }
  });
  return hidden;
}
function inBushS(x, z, y) { return !(y > 1.5) && (MAP.bushes || []).some((bu) => Math.hypot(x - bu.x, z - bu.z) < bu.r * 0.85); }

// ---------- 길찾기 격자 (1m 칸) ----------
// 칸마다 설 자리(px, pz)와, 여덟 이웃 중 어디로 바로 걸어갈 수 있는지(link, 비트 하나씩)를 미리 구해 둠.
// 배틀로얄(fine)은 문 폭이 1.6m인 집이 있어서, 칸 한가운데가 벽에 걸리면 같은 칸 안의 다른 자리를 설 자리로 씀 → 봇도 문으로 드나듦
const DIR8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const FINE_R = 0.45; // 배틀로얄: 벽에서 이만큼(m) 떨어져 다님 (폰의 몸 반지름 0.4 + 여유)
const navCache = new Map(); // 맵 → 격자 (같은 맵을 다시 하면 새로 만들지 않음)
function boxNear(x, z, r) { // (x, z)에서 r 안에 몸을 막는 상자가 있는지 (2층 바닥·지붕은 지나가고, 계단은 막힘: 봇은 1층만 다님)
  const { C, nx, nz, cells } = wgrid, ox = x + MAP.w / 2, oz = z + MAP.d / 2;
  for (let cj = Math.max(0, Math.floor((oz - r) / C)); cj <= Math.min(nz - 1, Math.floor((oz + r) / C)); cj++)
    for (let ci = Math.max(0, Math.floor((ox - r) / C)); ci <= Math.min(nx - 1, Math.floor((ox + r) / C)); ci++)
      for (const b of cells[cj * nx + ci]) if (!(b.y0 >= 2) && x > b.x - b.sx / 2 - r && x < b.x + b.sx / 2 + r && z > b.z - b.sz / 2 - r && z < b.z + b.sz / 2 + r) return true;
  return false;
}
function buildNav() {
  if (!wgrid) buildWorldGrid();
  if (navCache.has(MAP)) { nav = navCache.get(MAP); return; }
  if (MAP.floors) { buildNavFloors(); return; }
  const CELL = 1, W = Math.floor(MAP.w / CELL), D = Math.floor(MAP.d / CELL), N = W * D, fine = !!MAP.br;
  const ok = new Uint8Array(N), open = new Uint8Array(N), px = new Float32Array(N), pz = new Float32Array(N), link = new Uint8Array(N);
  const r = fine ? FINE_R + 0.05 : (MAP.playerR || 0.45) + 0.2;
  const moving = (MAP.decks || []).filter((d) => d.kind === 'moving');
  const spots = fine ? [[0, 0], [0.33, 0], [-0.33, 0], [0, 0.33], [0, -0.33], [0.33, 0.33], [-0.33, 0.33], [0.33, -0.33], [-0.33, -0.33]] : [[0, 0]];
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i, cx = -MAP.w / 2 + (i + 0.5) * CELL, cz = -MAP.d / 2 + (j + 0.5) * CELL;
    px[k] = cx; pz[k] = cz;
    for (const [sx, sz] of spots) {
      const x = cx + sx, z = cz + sz;
      if (Math.abs(x) > MAP.w / 2 - r || Math.abs(z) > MAP.d / 2 - r) continue;
      const onMoving = moving.some((d) => x >= d.x0 - 0.3 && x <= d.x1 + 0.3 && z >= d.z0 - 0.3 && z <= d.z1 + 0.3);
      if (!onMoving && ![[0, 0], [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]].every(([a, c]) => onGround(x + a, z + c))) continue;
      if (boxNear(x, z, r)) continue;
      ok[k] = onMoving ? 2 : 1; px[k] = x; pz[k] = z; // 2 = 접히는 다리 (펴져 있을 때만 지나감)
      break;
    }
    if (fine && ok[k] && !boxNear(cx, cz, 0.5 + r) && [[0.6, 0.6], [-0.6, 0.6], [0.6, -0.6], [-0.6, -0.6]].every(([a, c]) => onGround(cx + a, cz + c))) open[k] = 1; // 칸 전체가 트인 곳 (벽을 다시 따질 필요 없음)
  }
  const clear = (a, c) => { // 두 칸의 설 자리 사이를 똑바로 걸을 수 있는지 (배틀로얄)
    if (open[a] && open[c]) return true;
    const n = Math.ceil(Math.hypot(px[c] - px[a], pz[c] - pz[a]) / 0.2);
    for (let q = 1; q < n; q++) { const x = px[a] + (px[c] - px[a]) * q / n, z = pz[a] + (pz[c] - pz[a]) * q / n; if (boxNear(x, z, FINE_R) || !onGround(x, z)) return false; }
    return true;
  };
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i;
    if (!ok[k]) continue;
    for (let q = 0; q < 4; q++) {
      const [di, dj] = DIR8[q], ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= W || nj >= D) continue;
      const n = nj * W + ni;
      if (!ok[n] || (fine ? !clear(k, n) : di && dj && (!ok[j * W + ni] || !ok[nj * W + i]))) continue; // 모서리 끼어 지나가기 금지
      link[k] |= 1 << q; link[n] |= 1 << (q + 4);
    }
  }
  nav = { W, D, CELL, ok, px, pz, link, open, fine, pen: new Float32Array(N), penOn: false, zoneAll: navZones(W, D, ok, link, false), zoneFixed: navZones(W, D, ok, link, true) };
  // 순찰용: 8m 네모마다 대표로 들를 자리 하나 (맵에서 가장 넓게 이어진 땅만)
  const size = new Map(); for (const v of nav.zoneAll) if (v) size.set(v, (size.get(v) || 0) + 1);
  nav.main = [...size].sort((a, c) => c[1] - a[1])[0][0];
  const T = 8, tiles = new Map();
  for (let k = 0; k < N; k++) {
    if (nav.zoneAll[k] !== nav.main || ok[k] !== 1) continue;
    const ti = Math.floor((px[k] + MAP.w / 2) / T), tj = Math.floor((pz[k] + MAP.d / 2) / T), key = tj * 64 + ti;
    const d = Math.hypot(px[k] + MAP.w / 2 - (ti + 0.5) * T, pz[k] + MAP.d / 2 - (tj + 0.5) * T), t = tiles.get(key);
    if (!t || d < t.d) tiles.set(key, { d, x: px[k], z: pz[k], id: tiles.has(key) ? t.id : tiles.size });
  }
  nav.tiles = [...tiles.values()];
  // 숨을 수 있는 부시: 걸어 들어갈 수 있고, 가운데 가까이 설 수 있는 것
  nav.bushes = [];
  for (const bu of MAP.bushes || []) {
    let at = null, bd = Infinity;
    for (let q = 0; q < 17; q++) {
      const rr = q ? bu.r * (q < 9 ? 0.25 : 0.45) : 0, x = bu.x + Math.cos(q * 0.785) * rr, z = bu.z + Math.sin(q * 0.785) * rr;
      if (rr < bd && walkableAt(x, z) && zoneOf(x, z) === nav.main) { bd = rr; at = { x, z, r: bu.r, id: nav.bushes.length }; }
    }
    if (at) nav.bushes.push(at);
  }
  // 트인 정도(0~1): 사방으로 멀리까지 보이는 칸일수록 큼 → 영리한 봇은 벽·상자를 끼고 다님 (큰 배틀로얄 맵은 계산이 많아 뺌)
  nav.expo = null;
  if (!fine) {
    const S = 2, ew = Math.ceil(W / S), ed = Math.ceil(D / S), e = new Float32Array(ew * ed);
    for (let j = 0; j < ed; j++) for (let i = 0; i < ew; i++) {
      const o = [-MAP.w / 2 + (i + 0.5) * S * CELL, 1, -MAP.d / 2 + (j + 0.5) * S * CELL];
      for (let a = 0; a < 8; a++) e[j * ew + i] += Math.min(1, rayWorld(o, [Math.sin(a * 0.785), 0, Math.cos(a * 0.785)], 24) / 24) / 8;
    }
    nav.expo = new Float32Array(N);
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) nav.expo[j * W + i] = e[(j >> 1) * ew + (i >> 1)];
  }
  navCache.set(MAP, nav);
}
// 서로 걸어서 오갈 수 있는 칸끼리 같은 번호를 매김 (길 찾기와 같은 이동 규칙). fixedOnly: 접히는 다리를 못 건널 때의 번호.
// 갈 수 없는 곳(상자·나무에 둘러싸인 빈칸 등)이 목표로 잡히면 예전엔 맵 전체를 다 뒤진 뒤에야 '길 없음'이 나와서
// 큰 맵에서는 그때마다 서버가 4~10ms씩 멈칫했음(봇은 0.6초마다 다시 시도함). 이제 번호만 견줘서 바로 앎. 결과는 예전과 같음
function navZones(W, D, ok, link, fixedOnly) {
  const zone = new Int32Array(W * D), stack = new Int32Array(W * D);
  let n = 0;
  for (let s = 0; s < W * D; s++) {
    if (zone[s] || !(fixedOnly ? ok[s] === 1 : ok[s] > 0)) continue;
    let sp = 0; stack[sp++] = s; zone[s] = ++n;
    while (sp) {
      const cur = stack[--sp], ln = link[cur];
      for (let q = 0; q < 8; q++) {
        if (!(ln & (1 << q))) continue;
        const nIdx = cur + DIR8[q][1] * W + DIR8[q][0];
        if (zone[nIdx] || !(fixedOnly ? ok[nIdx] === 1 : ok[nIdx] > 0)) continue;
        zone[nIdx] = n; stack[sp++] = nIdx;
      }
    }
  }
  return zone;
}
function cellOf(x, z) { return [Math.floor((x + MAP.w / 2) / nav.CELL), Math.floor((z + MAP.d / 2) / nav.CELL)]; }
function cellPos(i, j) { const k = j * nav.W + i; return [nav.px[k], nav.pz[k]]; }
function walk(i, j) { return i >= 0 && j >= 0 && i < nav.W && j < nav.D && nav.ok[j * nav.W + i] > 0; }
function nearestWalk(i, j) {
  if (walk(i, j)) return [i, j];
  for (let r = 1; r < 8; r++) for (let a = -r; a <= r; a++) for (const [x, y] of [[i + a, j - r], [i + a, j + r], [i - r, j + a], [i + r, j + a]]) if (walk(x, y)) return [x, y];
  return null;
}
// (x, z)에서 가장 가까운 설 수 있는 칸. 배틀로얄에서는 벽 너머 칸이 잡히지 않게 바로 걸어갈 수 있는 칸을 먼저 고름
function walkCell(x, z) {
  const [i, j] = cellOf(x, z);
  if (nav.fine && !walk(i, j)) {
    let best = null, bd = Infinity;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      if (!walk(i + di, j + dj)) continue;
      const [cx, cz] = cellPos(i + di, j + dj), d = Math.hypot(cx - x, cz - z);
      if (d < bd && straight(x, z, cx, cz)) { bd = d; best = [i + di, j + dj]; }
    }
    if (best) return best;
  }
  return nearestWalk(i, j);
}
function zoneOf(x, z) { const c = walkCell(x, z); return c ? nav.zoneAll[c[1] * nav.W + c[0]] : 0; }
// (x, z)까지 걸어서 near(m) 안으로 다가갈 수 있는지
function canReach(p, x, z, near = 1, y = 0) {
  if (nav.multi) { const n = nodeAt(x, z, y); return !!n && Math.abs(n.y - y) < 0.8 && Math.hypot(n.x - x, n.z - z) <= near; } // (남겨 둔 자리는 모두 서로 오갈 수 있음)
  const c = walkCell(x, z), a = walkCell(p.x, p.z);
  if (!c || !a) return false;
  const k = c[1] * nav.W + c[0];
  return nav.zoneAll[k] === nav.zoneAll[a[1] * nav.W + a[0]] && Math.hypot(nav.px[k] - x, nav.pz[k] - z) <= near;
}
let bridgeLeftMs = 0; // 움직이는 다리: 지금 상태가 바뀌기까지 남은 시간
function walkableAt(x, z, fromX, fromZ, y = 0) { // y: 여러 층 맵에서 어느 층 높이인지
  if (nav.multi) return levelAt(x, z, y) !== null;
  const W = nav.W, i = Math.floor((x + MAP.w / 2) / nav.CELL), j = Math.floor((z + MAP.d / 2) / nav.CELL); // (cellOf · walk와 같은 계산. 길 다듬기가 아주 많이 불러서 배열을 만들지 않게 풀어 씀)
  if (i < 0 || j < 0 || i >= W || j >= nav.D) return false;
  if (nav.fine) return nav.open[j * W + i] === 1 || (Math.abs(x) < MAP.w / 2 - FINE_R && Math.abs(z) < MAP.d / 2 - FINE_R && !boxNear(x, z, FINE_R) && onGround(x, z)); // 배틀로얄: 벽까지의 거리로 바로 따짐
  const kind = nav.ok[j * W + i];
  if (!kind) return false;
  if (kind === 2) { // 접히는 다리: 펴져 있고, 접히기까지 3초 넘게 남았을 때만 올라감 (이미 위에 있으면 내려가는 건 허용)
    const [fi, fj] = fromX === undefined ? [-1, -1] : cellOf(fromX, fromZ);
    const already = fi >= 0 && walk(fi, fj) && nav.ok[fj * nav.W + fi] === 2;
    if (!bridgeOpen || (!already && bridgeLeftMs < 3000)) return false;
    return true;
  }
  return onGround(x, z);
}
// 두 점 사이를 똑바로 걸어갈 수 있는지
function straight(ax, az, bx, bz, ay = 0, by = 0) {
  if (nav.multi) { const y = walkSim(ax, az, ay, bx, bz, false); return y !== null && Math.abs(y - by) < 0.5; }
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.4);
  for (let k = 1; k <= n; k++) { const t = k / n; if (!walkableAt(ax + (bx - ax) * t, az + (bz - az) * t)) return false; }
  return true;
}
// A* (8방향, 모서리 끼어 지나가기 금지) → 꺾이는 점들
// 살펴볼 칸의 줄(heap)은 숫자 배열 두 개(f값 · 칸 번호)에 담아 다시 씀. 예전에는 칸마다 [f, 번호] 배열을 새로 만들어서
// 큰 맵(배틀로얄)은 길 한 번에 수만 개를 만들고 버렸고, 그 정리가 서버 박자를 가끔 밀었음. 찾는 순서 · 결과는 예전과 똑같음.
// (혼자 연습에서는 이 서버가 폰 안에서 돌기 때문에 폰에서는 더 크게 느껴짐)
let pathsThisTick = 0; const PATHS_PER_TICK = 2; // 한 박자에 길 찾기는 2번까지 (몰리면 다음 박자로 미룸 → 서버가 순간적으로 멈추지 않음)
let heapF = new Float64Array(4096), heapI = new Int32Array(4096);
// spots: 되도록 피해 갈 곳 [{ x, z, r, w }] (가운데로 갈수록 한 걸음이 1 + w배로 멀게 느껴짐) → 봇마다 다른 길로 가고, 위험한 곳은 돌아감
// hug: 트인 곳을 얼마나 싫어할지 (0이면 신경 안 씀)
function findPath(ax, az, bx, bz, spots, hug, ay = 0, by = 0) {
  if (nav.multi) return findPathFloors(ax, az, ay, bx, bz, by, spots, hug);
  const s = walkCell(ax, az), g = walkCell(bx, bz);
  if (!s || !g) return null;
  const W = nav.W, D = nav.D, N = W * D, ok = nav.ok, link = nav.link, pen = nav.pen, start = s[1] * W + s[0], goal = g[1] * W + g[0], gx = g[0], gz = g[1];
  if (!nav.buf || nav.buf.N !== N) nav.buf = { N, gs: new Float32Array(N), from: new Int32Array(N), closed: new Uint8Array(N) }; // 매번 새로 만들지 않고 다시 씀
  const { gs, from, closed } = nav.buf;
  pathsThisTick++;
  const avoidMoving = hasMovingBridge() && (!bridgeOpen || bridgeLeftMs < 4000); // 곧 접히거나 접혀 있으면 다른 길로
  const zone = avoidMoving ? nav.zoneFixed : nav.zoneAll;
  if (zone[start] && zone[goal] && zone[start] !== zone[goal]) return null; // 걸어서는 못 가는 곳 (뒤져 볼 필요 없음)
  gs.fill(Infinity); from.fill(-1); closed.fill(0);
  if (nav.penOn) { pen.fill(0); nav.penOn = false; }
  if (hug && nav.expo) { const e = nav.expo; for (let k = 0; k < N; k++) pen[k] = e[k] * hug; nav.penOn = true; }
  for (const q of spots || []) {
    const c = cellOf(q.x, q.z), rc = Math.ceil(q.r / nav.CELL);
    for (let j = Math.max(0, c[1] - rc); j <= Math.min(D - 1, c[1] + rc); j++) for (let i = Math.max(0, c[0] - rc); i <= Math.min(W - 1, c[0] + rc); i++) {
      const k = 1 - Math.hypot(i - c[0], j - c[1]) * nav.CELL / q.r;
      if (k > 0) { pen[j * W + i] += q.w * Math.min(1, k * 1.5); nav.penOn = true; }
    }
  }
  let hn = 0, hf = heapF, hi = heapI;
  const push = (f, idx) => {
    if (hn === hf.length) { heapF = new Float64Array(hn * 2); heapI = new Int32Array(hn * 2); heapF.set(hf); heapI.set(hi); hf = heapF; hi = heapI; }
    let c = hn++; hf[c] = f; hi[c] = idx;
    while (c > 0) { const pr = (c - 1) >> 1; if (hf[pr] <= hf[c]) break; const tf = hf[pr], ti = hi[pr]; hf[pr] = hf[c]; hi[pr] = hi[c]; hf[c] = tf; hi[c] = ti; c = pr; }
  };
  const pop = () => {
    const top = hi[0]; hn--;
    if (hn > 0) {
      hf[0] = hf[hn]; hi[0] = hi[hn];
      let c = 0;
      for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < hn && hf[l] < hf[m]) m = l; if (r < hn && hf[r] < hf[m]) m = r; if (m === c) break; const tf = hf[m], ti = hi[m]; hf[m] = hf[c]; hi[m] = hi[c]; hf[c] = tf; hi[c] = ti; c = m; }
    }
    return top;
  };
  const hw = W > 100 ? 1.4 : 1; // 큰 맵: 조금 덜 정확한 대신 훨씬 빨리 찾음
  const h = (i, j) => { const dx = Math.abs(i - gx), dz = Math.abs(j - gz); return (Math.max(dx, dz) + 0.414 * Math.min(dx, dz)) * hw; };
  gs[start] = 0; push(h(s[0], s[1]), start);
  let steps = 0;
  while (hn && steps++ < 40000) {
    const cur = pop();
    if (closed[cur]) continue;
    if (cur === goal) break;
    closed[cur] = 1;
    const ci = cur % W, cj = (cur - ci) / W, ln = link[cur];
    for (let q = 0; q < 8; q++) {
      if (!(ln & (1 << q))) continue;
      const di = DIR8[q][0], dj = DIR8[q][1], ni = ci + di, nj = cj + dj, nIdx = nj * W + ni;
      if (avoidMoving && ok[nIdx] === 2) continue;
      const cost = gs[cur] + (di && dj ? 1.414 : 1) * (1 + pen[nIdx]);
      if (cost < gs[nIdx]) { gs[nIdx] = cost; from[nIdx] = cur; push(cost + h(ni, nj), nIdx); }
    }
  }
  if (from[goal] === -1 && goal !== start) return null;
  const cells = [], at = [];
  for (let c = goal; c !== -1; c = from[c]) { cells.push(cellPos(c % W, Math.floor(c / W))); at.push(gs[c]); if (c === start) break; }
  cells.reverse(); at.reverse();
  // 지름길로 다듬기: 똑바로 갈 수 있는 점은 건너뜀
  const out = [];
  let cx = ax, cz = az, k = 0;
  while (k < cells.length) {
    let far = k;
    for (let m = cells.length - 1; m > k; m--) if (straight(cx, cz, cells[m][0], cells[m][1]) && (!nav.penOn || lineCost(cx, cz, cells[m][0], cells[m][1]) <= (at[m] - (k ? at[k - 1] : 0)) * 1.05 + 0.5)) { far = m; break; }
    out.push(cells[far]); cx = cells[far][0]; cz = cells[far][1]; k = far + 1;
  }
  return out;
}
// 똑바로 갔을 때의 비용 (피해 갈 곳을 가로지르는 지름길이면 비싸게 나옴)
function lineCost(ax, az, bx, bz) {
  const l = Math.hypot(bx - ax, bz - az) / nav.CELL, n = Math.max(1, Math.ceil(l));
  let sum = 0;
  for (let k = 1; k <= n; k++) { const [i, j] = cellOf(ax + (bx - ax) * k / n, az + (bz - az) * k / n); sum += 1 + (nav.pen[j * nav.W + i] || 0); }
  return sum * l / n;
}
function randomWalkPoint(cx, cz, rad, cy = 0) {
  for (let t = 0; t < 30; t++) {
    const a = Math.random() * Math.PI * 2, r = Math.random() * rad;
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    if (nav.multi) { const y = levelAt(x, z, cy, 1.5); if (y !== null) return [x, z, y]; continue; }
    if (walkableAt(x, z)) return [x, z];
  }
  return [cx, cz, cy];
}

// ---------- 여러 층 길 찾기 (MAP.floors) ----------
// 1m 칸마다 '설 수 있는 자리'를 높이별로 따로 둠(1층 · 계단 · 2층 …). 이웃 자리로 실제로 걸어 보고(walkSim) 갈 수 있으면 잇고,
// 난간 없는 가장자리는 아래로만 가는 한쪽 길(뛰어내리기)로 이음. 규칙은 폰과 같음 (0.45m까지 올라서기, 머리 위 1.7m)
const BODY_R = 0.44; // 길을 만들 때 벽 · 난간에서 떨어지는 거리 (움직일 때는 이보다 조금 가까이도 감)
const DROP = 0.65;   // 이보다 많이 낮아지면 '뛰어내림' (계단은 0.3씩)
// (ax, az, ay)에서 (bx, bz)로 똑바로 걸어 보기. 막히면 null, 갈 수 있으면 도착한 발밑 높이. drop: 뛰어내려도 되는지
function walkSim(ax, az, ay, bx, bz, drop) {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.18));
  let y = ay;
  for (let k = 1; k <= n; k++) {
    const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n;
    if (bodyHit(x, z, y, BODY_R)) return null;
    const f = floorY(x, z, y);
    if (f < y - DROP && (!drop || bodyHit(x, z, f, BODY_R))) return null;
    y = f;
  }
  return y;
}
function buildNavFloors() {
  const CELL = 1, W = Math.floor(MAP.w / CELL), D = Math.floor(MAP.d / CELL);
  const spots = [[0, 0], [0.33, 0], [-0.33, 0], [0, 0.33], [0, -0.33], [0.33, 0.33], [-0.33, 0.33], [0.33, -0.33], [-0.33, -0.33]];
  let nodes = [], cellN = Array.from({ length: W * D }, () => []);
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) for (const [sx, sz] of spots) {
    const x = -MAP.w / 2 + (i + 0.5) * CELL + sx, z = -MAP.d / 2 + (j + 0.5) * CELL + sz, list = cellN[j * W + i];
    const tops = [0]; for (const b of physNear(x, z)) if (!tops.includes(b.y1)) tops.push(b.y1);
    for (const y of tops) {
      if (list.some((n) => Math.abs(n.y - y) < 1.2) || Math.abs(floorY(x, z, y) - y) > 0.001 || bodyHit(x, z, y, BODY_R + 0.06) || (y === 0 && !onGround(x, z))) continue;
      const n = { x, z, y, i, j, out: [] }; list.push(n); nodes.push(n);
    }
  }
  for (const a of nodes) for (const [di, dj] of DIR8) {
    const i = a.i + di, j = a.j + dj;
    if (i < 0 || j < 0 || i >= W || j >= D) continue;
    for (const b of cellN[j * W + i]) {
      if (b.y - a.y > 1.3) continue;
      const down = b.y < a.y - DROP, y = walkSim(a.x, a.z, a.y, b.x, b.z, down);
      if (y !== null && Math.abs(y - b.y) < 0.05) a.out.push([b, Math.hypot(b.x - a.x, b.z - a.z) + (down ? 1 : 0)]);
    }
  }
  // 시작 자리에서 갈 수 있고, 거기서 다시 돌아올 수도 있는 자리만 남김 (올라갈 길 없는 트럭 지붕 같은 곳은 뺌) → 남은 자리끼리는 언제나 길이 있음
  const s0 = MAP.spawns.all[0]; let root = null;
  for (const n of nodes) if (n.y === (s0.y || 0) && (!root || Math.hypot(n.x - s0.x, n.z - s0.z) < Math.hypot(root.x - s0.x, root.z - s0.z))) root = n;
  const flood = (next) => { const seen = new Set([root]), st = [root]; while (st.length) for (const m of next(st.pop())) if (!seen.has(m)) { seen.add(m); st.push(m); } return seen; };
  const inn = new Map(nodes.map((n) => [n, []])); for (const a of nodes) for (const [b] of a.out) inn.get(b).push(a);
  const fw = flood((n) => n.out.map((e) => e[0])), bw = flood((n) => inn.get(n));
  nodes = nodes.filter((n) => fw.has(n) && bw.has(n));
  const keep = new Set(nodes); nodes.forEach((n, k) => { n.k = k; });
  cellN = cellN.map((l) => l.filter((n) => keep.has(n)));
  const eS = new Int32Array(nodes.length + 1), eT = [], eC = [];
  nodes.forEach((n, k) => { for (const [b, c] of n.out) if (keep.has(b)) { eT.push(b.k); eC.push(c); } eS[k + 1] = eT.length; n.out = null; });
  const N = nodes.length;
  nav = { multi: true, W, D, CELL, nodes, cellN, eS, eT: Int32Array.from(eT), eC: Float32Array.from(eC), pen: new Float32Array(N), gs: new Float32Array(N), from: new Int32Array(N), closed: new Uint8Array(N),
    ok: Uint8Array.from(cellN, (l) => (l.length ? 1 : 0)), main: 1, tiles: [], bushes: [], perches: [], expo: new Float32Array(N) };
  // 순찰용: 층마다 8m 네모에 대표 자리 하나
  const T = 8, tiles = new Map(), lv = (y) => { let b = 0; MAP.floors.forEach((f, k) => { if (y >= f - 1.2) b = k; }); return b; };
  for (const n of nodes) {
    const ti = Math.floor((n.x + MAP.w / 2) / T), tj = Math.floor((n.z + MAP.d / 2) / T), key = lv(n.y) * 4096 + tj * 64 + ti;
    if (Math.abs(n.y - MAP.floors[lv(n.y)]) > 0.7) continue; // 계단 가운데는 빼고
    const d = Math.hypot(n.x + MAP.w / 2 - (ti + 0.5) * T, n.z + MAP.d / 2 - (tj + 0.5) * T), t = tiles.get(key);
    if (!t || d < t.d) tiles.set(key, { d, x: n.x, z: n.z, y: n.y, id: t ? t.id : tiles.size });
  }
  nav.tiles = [...tiles.values()];
  for (const bu of MAP.bushes) { // 숨을 수 있는 부시 (모두 1층)
    let at = null; for (const n of nodes) if (n.y < 0.5) { const d = Math.hypot(n.x - bu.x, n.z - bu.z); if (d < bu.r * 0.6 && (!at || d < at.d)) at = { d, x: n.x, z: n.z, r: bu.r, id: nav.bushes.length }; }
    if (at) nav.bushes.push(at);
  }
  // 트인 정도 (0~1, 2m 네모마다)
  const memo = new Map();
  for (const n of nodes) {
    const key = (n.i >> 1) + ',' + (n.j >> 1) + ',' + lv(n.y);
    if (!memo.has(key)) { let e = 0; for (let a = 0; a < 8; a++) e += Math.min(1, rayWorld([n.x, n.y + 1, n.z], [Math.sin(a * 0.785), 0, Math.cos(a * 0.785)], 24) / 24) / 8; memo.set(key, e); }
    nav.expo[n.k] = memo.get(key);
  }
  // 저격 자리: 위층 가장자리 가운데 아래 마당이 멀리까지 내려다보이는 곳. s = 좋은 정도, yaw = 가장 트인 쪽
  const cand = [];
  for (const n of nodes) {
    if (n.y < 2) continue;
    const flat = (di, dj) => { const c = nav.cellN[(n.j + dj) * W + n.i + di]; return !!c && c.some((m) => Math.abs(m.y - n.y) < 0.7); };
    if (flat(1, 0) && flat(-1, 0) && flat(0, 1) && flat(0, -1)) continue;
    const lens = []; for (let a = 0; a < 16; a++) { const an = a * Math.PI / 8, dy = -(n.y + 0.4) / 26, l = Math.hypot(1, dy); lens.push(rayWorld([n.x, n.y + BOT_EYE, n.z], [-Math.sin(an) / l, dy / l, -Math.cos(an) / l], 40)); }
    let best = 0, yaw = 0; for (let a = 0; a < 16; a++) { let v = 0; for (let q = -2; q <= 2; q++) v += Math.min(1, lens[(a + q + 16) % 16] / 26) / 5; if (v > best) { best = v; yaw = a * Math.PI / 8; } }
    if (best < 0.72) continue;
    const guard = rayWorld([n.x, n.y + 0.7, n.z], [-Math.sin(yaw), 0, -Math.cos(yaw)], 1.6) < 1.6; // 앞에 가림벽이 있으면 더 좋음
    cand.push({ x: n.x, z: n.z, y: n.y, yaw, s: best + (guard ? 0.35 : 0) });
  }
  cand.sort((a, b) => b.s - a.s);
  for (const c of cand) if (!nav.perches.some((q) => Math.abs(q.y - c.y) < 1 && Math.hypot(q.x - c.x, q.z - c.z) < 2.6)) { c.id = nav.perches.length; nav.perches.push(c); }
  navCache.set(MAP, nav);
}
// 높이 y 근처(위아래 tol 안)에서 (x, z)에 설 수 있으면 그 발밑 높이, 아니면 null
function levelAt(x, z, y, tol = 1) {
  const i = Math.floor((x + MAP.w / 2) / nav.CELL), j = Math.floor((z + MAP.d / 2) / nav.CELL);
  if (i < 0 || j < 0 || i >= nav.W || j >= nav.D) return null;
  let best = null;
  for (const n of nav.cellN[j * nav.W + i]) {
    const h = floorY(x, z, n.y + 0.25);
    if (h < n.y - 0.75 || Math.abs(h - y) > tol || (best !== null && Math.abs(best - y) <= Math.abs(h - y)) || bodyHit(x, z, h, BODY_R)) continue;
    best = h;
  }
  return best;
}
// (x, y, z)에서 가장 가까운 자리. 같은 높이에서 바로 걸어갈 수 있는 것이 먼저
function nodeAt(x, z, y) {
  const ci = Math.floor((x + MAP.w / 2) / nav.CELL), cj = Math.floor((z + MAP.d / 2) / nav.CELL);
  let best = null, bd = Infinity, any = null, ad = Infinity;
  for (let r = 0; r <= 6; r++) {
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const i = ci + di, j = cj + dj;
      if (i < 0 || j < 0 || i >= nav.W || j >= nav.D) continue;
      for (const n of nav.cellN[j * nav.W + i]) {
        const dy = Math.abs(n.y - y), d = Math.hypot(n.x - x, n.z - z) + dy * 2;
        if (d < ad) { ad = d; any = n; }
        if (r < 3 && dy < 1.3 && d < bd) { const e = walkSim(x, z, y, n.x, n.z, false); if (e !== null && Math.abs(e - n.y) < 0.1) { bd = d; best = n; } }
      }
    }
    if (best && r >= 1) return best;
    if (any && r >= 3) return any;
  }
  return best || any;
}
function findPathFloors(ax, az, ay, bx, bz, by, spots, hug) {
  const s = nodeAt(ax, az, ay), g = nodeAt(bx, bz, by);
  if (!s || !g) return null;
  const { nodes, eS, eT, eC, pen, gs, from, closed, expo } = nav, N = nodes.length;
  if (!nav.ax) { nav.ax = Float64Array.from(nodes, (n) => n.x); nav.az = Float64Array.from(nodes, (n) => n.z); nav.ay = Float64Array.from(nodes, (n) => n.y); nav.hc = new Float64Array(N); }
  const NX = nav.ax, NZ = nav.az, NY = nav.ay, hc = nav.hc; hc.fill(-1);
  pathsThisTick++;
  gs.fill(Infinity); from.fill(-1); closed.fill(0);
  for (let k = 0; k < N; k++) pen[k] = hug ? expo[k] * hug : 0;
  for (const q of spots || []) for (let k = 0; k < N; k++) {
    if (Math.abs(NX[k] - q.x) > q.r || Math.abs(NZ[k] - q.z) > q.r || (q.y !== undefined && Math.abs(NY[k] - q.y) > 2.5)) continue;
    const u = 1 - Math.hypot(NX[k] - q.x, NZ[k] - q.z) / q.r;
    if (u > 0) pen[k] += q.w * Math.min(1, u * 1.5);
  }
  let hn = 0, hf = heapF, hi = heapI;
  const push = (f, idx) => {
    if (hn === hf.length) { heapF = new Float64Array(hn * 2); heapI = new Int32Array(hn * 2); heapF.set(hf); heapI.set(hi); hf = heapF; hi = heapI; }
    let c = hn++; hf[c] = f; hi[c] = idx;
    while (c > 0) { const pr = (c - 1) >> 1; if (hf[pr] <= hf[c]) break; const tf = hf[pr], ti = hi[pr]; hf[pr] = hf[c]; hi[pr] = hi[c]; hf[c] = tf; hi[c] = ti; c = pr; }
  };
  const pop = () => {
    const top = hi[0]; hn--;
    if (hn > 0) {
      hf[0] = hf[hn]; hi[0] = hi[hn];
      let c = 0;
      for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < hn && hf[l] < hf[m]) m = l; if (r < hn && hf[r] < hf[m]) m = r; if (m === c) break; const tf = hf[m], ti = hi[m]; hf[m] = hf[c]; hi[m] = hi[c]; hf[c] = tf; hi[c] = ti; c = m; }
    }
    return top;
  };
  const h = (k) => { let v = hc[k]; if (v < 0) hc[k] = v = Math.hypot(NX[k] - g.x, NZ[k] - g.z); return v; };
  gs[s.k] = 0; push(h(s.k), s.k);
  while (hn) {
    const cur = pop();
    if (closed[cur]) continue;
    if (cur === g.k) break;
    closed[cur] = 1;
    for (let e = eS[cur]; e < eS[cur + 1]; e++) { const t = eT[e], c = gs[cur] + eC[e] * (1 + pen[t]); if (c < gs[t]) { gs[t] = c; from[t] = cur; push(c + h(t), t); } }
  }
  if (from[g.k] === -1 && g !== s) return null;
  const list = []; for (let k = g.k; k !== -1; k = from[k]) { list.push(nodes[k]); if (k === s.k) break; }
  list.reverse();
  // 다듬기: 똑바로 걸어갈 수 있는 자리까지는 건너뜀. 뛰어내리는 곳은 건너뛰지 않아서 앞뒤 자리가 그대로 남음
  const out = []; let x = ax, z = az, y = ay, k = 0;
  const cost = (n) => { let c = 0; const l = Math.hypot(n.x - x, n.z - z), m = Math.max(1, Math.ceil(l)); for (let q = 1; q <= m; q++) { const c2 = nav.cellN[Math.floor((z + (n.z - z) * q / m + MAP.d / 2)) * nav.W + Math.floor(x + (n.x - x) * q / m + MAP.w / 2)]; let p0 = 0, dy = 1.3; for (const o of c2 || []) if (Math.abs(o.y - n.y) < dy) { dy = Math.abs(o.y - n.y); p0 = pen[o.k]; } c += 1 + p0; } return c * l / m; };
  while (k < list.length) {
    let far = k;
    for (let m = Math.min(list.length - 1, k + 22); m > k; m--) {
      if ((hug || (spots && spots.length)) && !(cost(list[m]) <= (gs[list[m].k] - (k ? gs[list[k - 1].k] : 0)) * 1.05 + 0.5)) continue; // 싼 검사 먼저
      const e = walkSim(x, z, y, list[m].x, list[m].z, false);
      if (e !== null && Math.abs(e - list[m].y) < 0.05) { far = m; break; }
    }
    ({ x, z, y } = list[far]); out.push([x, z, y]); k = far + 1;
  }
  const e = walkSim(x, z, y, bx, bz, false); // 마지막은 목표 바로 그 자리까지
  if (e !== null && Math.abs(e - by) < 0.5 && Math.hypot(bx - x, bz - z) > 0.2) out.push([bx, bz, e]);
  return out;
}
// 봇이 (x, z)로 한 걸음 옮길 수 있는지. 길이 아래층으로 이어질 때만 가장자리 밖으로 나감
function floorStep(p, x, z) {
  if (bodyHit(x, z, p.y, 0.41)) return bodyHit(p.x, p.z, p.y, 0.41) && !bodyHit(x, z, p.y, 0.2); // (이미 끼어 있으면 빠져나오게)
  const w = p.b.path && p.b.path[0];
  return p.air || (w && w[2] < p.y - 0.6) || floorY(x, z, p.y) >= p.y - DROP;
}
// 발밑이 비면 떨어짐 (폰과 같은 중력)
function settle(p, dt) {
  const f = floorY(p.x, p.z, p.y || 0);
  if (f >= (p.y || 0) - 0.01) { p.y = f; p.vy = 0; p.air = false; return; }
  p.vy = (p.vy || 0) - 22 * dt; p.y += p.vy * dt; p.air = p.y - f > DROP;
  if (p.y <= f) { p.y = f; p.vy = 0; p.air = false; }
}
const dist3 = (dx, dz, dy) => (dy ? Math.hypot(dx, dz, dy) : Math.hypot(dx, dz)); // 높이까지 잰 거리
const flY = (o) => (nav.multi ? (o.y !== undefined ? o.y : 0) || 0 : 0);           // 길 찾기에 쓰는 높이 (층이 없는 맵에서는 늘 0)
const goalD = (p, g) => dist3(g[0] - p.x, g[1] - p.z, nav.multi ? ((g[2] || 0) - (p.y || 0)) : 0); // 목표 [x, z, y]까지

// ---------- 감각: 보기·듣기 ----------
const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const yawTo = (dx, dz) => Math.atan2(-dx, -dz); // 폰과 같은 방향 규칙 (앞 = (-sin, -cos))
function botSees(p, t, L, now) {
  if (!t.connected || t.hp <= 0 || t === p || !isEnemy(p, t) || t.benched || t.out) return false;
  const dx = t.x - p.x, dz = t.z - p.z, dist = dist3(dx, dz, (t.y || 0) - (p.y || 0));
  if (dist > (L.sight || BOT_SIGHT)) return false;
  if (t.invisUntil > now && dist > 5 && !carrying(t)) return false;            // 투명 물약
  if (inBushS(t.x, t.z, t.y) && dist > 3.5 && now - (t.lastShot || 0) > 1500 && !carrying(t)) return false; // 덤불 속에 숨음
  const aware = p.b.hurtBy === t.id && now - p.b.hurtAt < 3000;
  if (!aware && dist > 4 && Math.abs(angDiff(yawTo(dx, dz), p.yaw)) > (L.fov * Math.PI / 360)) return false; // 시야 밖
  const ty = t.y || 0;
  return canSee(p.x, p.z, t.x, t.z, BOT_CHEST + ty, p.y || 0) || canSee(p.x, p.z, t.x, t.z, BOT_HEADY + ty, p.y || 0);
}
// 총소리 듣기: 쏜 사람 근처의 봇이 그쪽으로 고개를 돌림
function botsHear(shooter, now) {
  for (const p of players.values()) {
    if (!p.ai || !p.b || p.hp <= 0 || !isEnemy(p, shooter)) continue;
    const L0 = BOT_LEVELS[p.lvl || botLevel], L = L0.as ? BOT_LEVELS[L0.as] : L0;
    if (L0.nn && aiSnipe(p)) { snipe.hear(p, shooter, now); continue; }
    if (dist3(shooter.x - p.x, shooter.z - p.z, flY(shooter) - flY(p)) <= L.hear) p.b.heard = { x: shooter.x, z: shooter.z, y: flY(shooter), t: now };
  }
}
// 내가 맞힌 만큼 상대 체력을 어림함 (사람이 '몇 발 맞혔더라' 하고 세는 것처럼). 남이 준 피해는 모름. 보호막은 겉으로 보이니까 앎
function guessHp(p, t, now) {
  const h = p.b.dealt.get(t.id);
  return MAX_HP - (h && h.life === t.deaths ? Math.max(0, h.sum - Math.max(0, now - h.t - REGEN_DELAY_MS) / 1000 * REGEN_HP) : 0) + (t.shield || 0);
}
function botDealt(p, t, amount, now) {
  const h = p.b.dealt.get(t.id), left = MAX_HP + (t.shield || 0) - guessHp(p, t, now);
  p.b.dealt.set(t.id, { sum: (h && h.life === t.deaths ? left : 0) + amount, t: now, life: t.deaths });
}
// 이 싸움을 계속하면 이길 것 같은지: 서로 몇 발 더 맞아야 쓰러지는지 셈
const shotsToDrop = (hp) => Math.ceil(hp / (DAMAGE * 1.35));
function winning(p, foe, L, now) { return shotsToDrop(guessHp(p, foe, now)) + L.margin <= shotsToDrop(p.hp + (p.shield || 0)); }
function botHurt(target, by, now) { if (target.ai && target.b && by) { target.b.hurtBy = by.id; target.b.hurtAt = now; target.b.heard = { x: by.x, z: by.z, y: by.y || 0, t: now }; } }

// ---------- 쏘기 ----------
function botWeapon(p) {
  if (isBr()) return { pistol: 'pistol', rifle: 'basic', sniper: 'snipe', mg: 'mg', rpg: 'rpg' }[p.gun] || 'pistol';
  if (rpg && rpg.holder === p.id && rpg.ammo > 0) return 'rpg';
  return weapon === 'mg' ? 'mg' : weapon === 'rpg' ? 'rpg' : weapon === 'sniper' ? 'snipe' : 'basic';
}
// 버릇 읽기: 싸우는 동안 상대가 어디로 갈지 여러 방법으로 짚어 보고, 탄환이 닿을 때쯤 정말 거기 있었는지 맞춰 봄.
// 그 상대에게 요즘 가장 잘 맞는 방법으로 겨눔 → 그대로 달리는 상대는 앞질러 쏘고, 좌우로 빨리 흔드는 상대는 흔드는 한가운데를 쏨
const GUESS = [
  (t, fl) => [t.x + (t.vx || 0) * fl, t.z + (t.vz || 0) * fl], // 가던 대로 감
  (t) => [t.x, t.z],                                             // 제자리
  (t) => trailMean(t, 9),                                        // 요즘 0.3초 동안 있던 자리의 한가운데
  (t) => trailMean(t, 18),                                       // 0.6초
  (t, fl) => [t.x - (t.vx || 0) * fl * 0.7, t.z - (t.vz || 0) * fl * 0.7], // 반대로 꺾음
  (t, fl) => swingGuess(t, fl),                                  // 좌우로 흔드는 박자를 재서, 다음에 꺾을 때까지 가다가 돌아옴
];
const TRAIL_N = 45; // 지나온 자리를 기억하는 박자 수 (약 1.5초)
function swingGuess(t, fl) {
  const a = t.trail || [];
  let dx = 0, dz = 0, len = 0, moved = 0, last = -1, first = -1, flips = 0, hx = 0, hz = 0;
  for (let k = a.length - 1; k > 0; k--) { // 지금부터 거꾸로 보며, 가는 쪽이 뒤집힌 때를 셈
    const sx = a[k][0] - a[k - 1][0], sz = a[k][1] - a[k - 1][1], l = Math.hypot(sx, sz);
    if (l < 0.05) continue;
    if (!hx && !hz) { hx = sx / l; hz = sz / l; dx = hx; dz = hz; }
    len += l; moved = a.length - k;
    if (sx * dx + sz * dz < 0) { flips++; if (last < 0) last = a.length - 1 - k; first = a.length - 1 - k; }
    dx = sx / l; dz = sz / l;
  }
  if (flips < 2 || !moved) return [t.x + (t.vx || 0) * fl, t.z + (t.vz || 0) * fl];
  const half = (first - last) / (flips - 1) * 0.033, v = len / (moved * 0.033);
  let left = Math.max(0.02, half - last * 0.033), rest = fl, way = 1, go = 0;
  while (rest > 0) { const u = Math.min(rest, left); go += way * u * v; rest -= u; way = -way; left = Math.max(0.05, half); }
  return [t.x + hx * go, t.z + hz * go];
}
function trailMean(t, n) {
  const a = t.trail || [], m = Math.min(n, a.length);
  if (!m) return [t.x, t.z];
  let x = 0, z = 0;
  for (let k = a.length - m; k < a.length; k++) { x += a[k][0]; z += a[k][1]; }
  return [x / m, z / m];
}
function watchFoe(p, t, speed, now) { // 싸우는 동안 박자마다 부름
  const b = p.b;
  if (!b.watch || b.watch.id !== t.id) { const old = b.habit.get(t.id); b.watch = { id: t.id, pend: [], score: old || GUESS.map((_, k) => (k ? 0 : 1)) }; b.habit.set(t.id, b.watch.score); }
  const w = b.watch;
  while (w.pend.length && w.pend[0].at <= now) {
    const q = w.pend.shift();
    if (now - q.at > 100) continue;
    for (let k = 0; k < GUESS.length; k++) { const e = Math.hypot(q.g[k][0] - t.x, q.g[k][1] - t.z); w.score[k] = w.score[k] * 0.93 + Math.max(0, Math.min(1, (0.8 - e) / 0.45)); }
  }
  const fl = Math.hypot(t.x - p.x, t.z - p.z) / speed;
  w.pend.push({ at: now + fl * 1000, g: GUESS.map((f) => f(t, fl)) });
}
function guessSpot(p, t, fl) {
  const w = p.b.watch;
  if (!w || w.id !== t.id) return GUESS[0](t, fl);
  let best = 0; for (let k = 1; k < GUESS.length; k++) if (w.score[k] > w.score[best] + 0.3) best = k;
  return GUESS[best](t, fl);
}
// 조준: 목표 지점을 정하고(움직이면 미리 봄) 난이도만큼 흔들어서 방향을 만듦
function botAimDir(p, t, L, speed, head, kind) {
  const py = p.y || 0, o = [p.x - Math.sin(p.yaw) * 0.45, BOT_EYE - 0.1 + py, p.z - Math.cos(p.yaw) * 0.45];
  let ty = (head ? 1.45 : 0.95 + (Math.random() - 0.5) * 0.3) + (t.y || 0);
  let ax = t.x, az = t.z;
  const dist0 = Math.hypot(ax - o[0], az - o[2]);
  if (speed < 1e6) {
    const fl = dist0 / speed * L.lead;
    let lx = (t.vx || 0) * fl, lz = (t.vz || 0) * fl;
    if (L.habit) { const g = guessSpot(p, t, fl); lx = g[0] - t.x; lz = g[1] - t.z; }
    const ll = Math.hypot(lx, lz);
    if (L.aim && ll > 0.3) { // 상대가 가는 쪽이 벽이면 거기까지만 앞질러 봄 (벽 속을 겨누지 않음)
      const free = rayWorld([t.x, 0.9 + (t.y || 0), t.z], [lx / ll, 0, lz / ll], ll + 0.6) - 0.6;
      if (free < ll) { const k = Math.max(0, free) / ll; lx *= k; lz *= k; }
    }
    ax += lx; az += lz;
  }
  if (L.aim) {
    const y0 = t.y || 0;
    if (kind === 'rpg' && L.aim >= 2 && (nav.multi ? y0 < py + 0.5 : y0 < 0.5) && dist0 > 5 && dist0 < 14 && canSee(p.x, p.z, t.x, t.z, 0.25 + (nav.multi ? y0 : 0), py)) ty = 0.05 + (nav.multi ? y0 : 0); // 가까운 로켓은 발밑으로 (빗나가도 폭발에 휘말리게). 멀면 땅에 스치듯 맞아 한참 앞뒤로 빗나가므로 몸을 겨눔
    else if (!head && !canSee(p.x, p.z, t.x, t.z, BOT_CHEST + y0, py)) ty = 1.45 + y0;                          // 몸이 가려져 있으면 보이는 머리를 겨눔
  }
  const dx = ax - o[0], dy = ty - o[1], dz = az - o[2], len = Math.hypot(dx, dy, dz);
  const tSpeed = Math.hypot(t.vx || 0, t.vz || 0);
  const or1 = (v) => (v === undefined ? 1 : v), sigma = L.sigma + L.distK * len + 0.006 * tSpeed * (1 - L.lead * 0.6) * or1(L.track) + (p.b.moving ? 0.008 * or1(L.steady) : 0);
  const yaw = Math.atan2(dx, dz) + gauss() * sigma, pitch = Math.asin(dy / len) + gauss() * sigma * 0.7;
  const d = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  if (L.rate && kind === 'mg') { // 머신건은 사람이 쏠 때와 똑같이 퍼짐 (폰 game.js의 MG_SPREAD)
    for (let k = 0; k < 3; k++) d[k] += (Math.random() - 0.5) * 2 * 0.014;
    const l = Math.hypot(d[0], d[1], d[2]); for (let k = 0; k < 3; k++) d[k] /= l;
  }
  return { o, d, dist: len };
}
// 가파르게 쏜 탄환: 위아래 뚜껑이 있는 원기둥에 닿는 거리 t와, 몸 한가운데를 지날 때의 높이 y (머리를 맞혔는지는 이 높이로 봄)
function steepHit(o, d, x, y, z, R, H) {
  const fx = o[0] - x, fz = o[2] - z, a = d[0] * d[0] + d[2] * d[2], b = fx * d[0] + fz * d[2], c = fx * fx + fz * fz - R * R;
  let t0 = 0, t1 = Infinity;
  if (a < 1e-9) { if (c > 0) return null; } else { const disc = b * b - a * c; if (disc < 0) return null; const q = Math.sqrt(disc); t0 = (-b - q) / a; t1 = (-b + q) / a; }
  const u = (y - o[1]) / d[1], v = (y + H - o[1]) / d[1];
  t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
  if (t0 > t1 || t1 <= 0) return null;
  const tm = Math.max(t0, Math.min(t1, a < 1e-9 ? t0 : -b / a));
  return { t: Math.max(0, t0), y: o[1] + d[1] * tm - y };
}
// 폭발 자리 e에서 그 사람이 보이는지 (여러 층 맵: 바닥판 너머로는 피해가 없음. 폰 blastHits와 같은 규칙)
function blastReach(e, d, q) {
  if (!MAP.floors) return true;
  const o = [e[0] - d[0] * 0.15, e[1] - d[1] * 0.15, e[2] - d[2] * 0.15];
  if (Math.abs(e[1] - (q.y || 0) - 0.9) > 0.9 + RPG_RADIUS) return false;
  for (const h of [1, 1.6, 0.3]) { const v = [q.x - o[0], (q.y || 0) + h - o[1], q.z - o[2]], l = Math.hypot(...v); if (l < 0.3 || rayWorld(o, v.map((k) => k / l), l) >= l - 0.2) return true; }
  return false;
}
// 탄환이 사람 원기둥에 처음 닿는 거리
function rayPlayers(p, o, d, maxLen, except, from = 0) {
  let best = maxLen, who = null, head = false;
  for (const t of players.values()) {
    if (t === p || t === except || !t.connected || t.hp <= 0 || t.benched) continue;
    if (MAP.floors && Math.abs(d[1]) > 0.2) { // 위에서 내려다보고(아래에서 올려다보고) 쏜 탄환은 머리 꼭대기로도 들어감 (폰 castPlayers와 같은 규칙)
      const q = steepHit(o, d, t.x, t.y || 0, t.z, HIT_R_S, HIT_H_S);
      if (q && q.t >= from && q.t < best) { best = q.t; who = t; head = q.y >= HEAD_Y_S; }
      continue;
    }
    const fx = o[0] - t.x, fz = o[2] - t.z, a = d[0] * d[0] + d[2] * d[2];
    if (a < 1e-9) continue;
    const bq = fx * d[0] + fz * d[2], c = fx * fx + fz * fz - HIT_R_S * HIT_R_S, disc = bq * bq - a * c;
    if (disc < 0) continue;
    const s = (-bq - Math.sqrt(disc)) / a;
    for (const tt of [s, (-bq + Math.sqrt(disc)) / a]) {
      if (tt < from || tt >= best) continue;
      const y = o[1] + d[1] * tt - (t.y || 0);
      if (y >= 0 && y <= HIT_H_S) { best = tt; who = t; head = y >= HEAD_Y_S; break; }
    }
  }
  return { t: best, who, head };
}
const BR_SNIPE_MS = 1100;          // 배틀로얄 저격총의 쿨타임 (저격전은 settings.snipeMs)
const HAND_MS = { basic: 192, mg: 70, rpg: 850, pistol: 260 }; // 사람이 발사 단추를 누르고 있을 때의 연사 간격 (폰 game.js의 *_CD와 같은 값)
const snipeMs = () => (isBr() ? BR_SNIPE_MS : settings.snipeMs);
const snipeMinMs = () => { const ms = snipeMs(); return ms - Math.min(100, Math.round(ms / 11)); }; // 서버의 연사 제한은 조금 짧게 (폰과 서버 시간 차이. 1.1초면 1초)
const handMs = (kind) => (kind === 'snipe' ? snipeMs() : HAND_MS[kind]);
function botShoot(p, t, L, now, aim) { // aim: 불가능 봇이 미리 정한 { o, d }
  const kind = botWeapon(p);
  const speed = BULLET[kind], noTree = !!aim && !MAP.br;
  const { o, d } = aim || botAimDir(p, t, L, speed, Math.random() < L.head, kind);
  // 팀원이 앞을 막고 있으면 쏘지 않음
  const wall120 = rayWorld(o, d, 120, noTree), firstHit = rayPlayers(p, o, d, wall120);
  if (firstHit.who && !isEnemy(p, firstHit.who) && firstHit.who !== t) return false;
  if (kind === 'snipe') {
    if (now - (p.snipeAt || 0) < snipeMinMs() || now - p.lastShot < Math.min(1000, snipeMinMs())) return false; // (다른 총을 쏜 뒤에는 길어도 1초만)
    const before = p.lastShot;
    const wall = rayWorld(o, d, 150, noTree), hit = rayPlayers(p, o, d, wall);
    const end = hit.who ? hit.t : wall;
    const e = [o[0] + d[0] * end, o[1] + d[1] * end, o[2] + d[2] * end];
    onShot(p, { o, e, n: hit.who ? null : [-d[0], -d[1], -d[2]], hit: hit.who ? hit.who.id : null, hs: hit.head });
    botsHear(p, now);
    return p.lastShot !== before;
  }
  const pid = botPid++;
  const before = p.lastShot;
  onFire(p, { pid, k: kind, o, d });
  if (p.lastShot === before) return false; // 규칙상 못 쏨 (장전 중 등)
  botsHear(p, now);
  const land = (hit, end) => { // 탄환이 사람이나 벽에 닿음
    const e = [o[0] + d[0] * end, o[1] + d[1] * end, o[2] + d[2] * end];
    if (kind === 'rpg') {
      const hits = [];
      for (const q of players.values()) if (q !== hit.who && q.connected && q.hp > 0 && Math.hypot(q.x - e[0], q.z - e[2]) <= RPG_RADIUS + HIT_R_S && (MAP.floors ? blastReach(e, d, q) : e[1] < HIT_H_S + RPG_RADIUS)) hits.push(q.id);
      onBoom(p, { pid, e, n: hit.who ? null : [-d[0], -d[1], -d[2]], direct: hit.who ? hit.who.id : null, hits });
    } else onHit(p, { pid, e, n: hit.who ? null : [-d[0], -d[1], -d[2]], hit: hit.who ? hit.who.id : null, hs: hit.head });
  };
  if (L.fly) { // 탄환을 실제로 날려 보냄: 조금씩 나아가며, 지금 탄환이 있는 자리를 지나는 사람이 맞음 (사람이 쏜 탄환이 폰 화면에서 날아가는 것과 같음)
    let gone = 0;
    const step = () => {
      if (phase !== 'game') return;
      const to = Math.min(wall120, (Date.now() - now) / 1000 * speed), hit = rayPlayers(p, o, d, to, null, gone);
      if (hit.who || to >= wall120) return land(hit, hit.who ? hit.t : wall120);
      gone = to; setTimeout(step, FLY_MS);
    };
    setTimeout(step, FLY_MS);
    return true;
  }
  const pre = rayPlayers(p, o, d, wall120);
  const flight = Math.min(wall120, pre.who ? pre.t : wall120) / speed * 1000;
  setTimeout(() => { // 탄환이 날아가는 동안 상대가 피할 수 있음 (앞질러 쏜 탄환은 뒤쪽 벽에 닿을 때쯤의 자리로 따지므로 조금 덜 맞음. 신까지는 이 세기에 맞춰 둔 난이도라 그대로 둠)
    if (phase !== 'game') return;
    const hit = rayPlayers(p, o, d, wall120);
    land(hit, hit.who ? hit.t : wall120);
  }, Math.max(10, flight));
  return true;
}

// ---------- 판단 ----------
function teamBase(team) { return ctf ? ctf.flags[team] : null; }
// 엄폐 자리 찾기: 가까운 곳 중 (fx, fz)에 있는 상대 눈에 몸·머리·어깨가 모두 안 보이는 자리. 없으면 null
function findCover(p, fx, fz, maxR = 10.2, fy = 0) {
  const fdx = fx - p.x, fdz = fz - p.z, fl = Math.hypot(fdx, fdz) || 1;
  let best = null, bs = Infinity;
  for (let k = 0; k < 36; k++) {
    const a = Math.random() * Math.PI * 2, r = 1.2 + Math.random() * (maxR - 1.2);
    const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
    const y = nav.multi ? levelAt(x, z, p.y || 0) : walkableAt(x, z) ? 0 : null;
    if (y === null) continue;
    const toward = (Math.cos(a) * fdx + Math.sin(a) * fdz) / fl; // 1이면 상대 쪽으로 가는 자리
    const cl = Math.hypot(x - fx, z - fz) || 1;
    let s = r + (toward > 0.2 ? 7 * toward : 0) + (cl < 6 ? 8 : 0);
    if (s >= bs) continue;
    const px = -(z - fz) / cl * 0.5, pz = (x - fx) / cl * 0.5; // 상대가 볼 때 좌우 어깨
    if (canSee(fx, fz, x, z, BOT_CHEST + y, fy) || canSee(fx, fz, x, z, BOT_HEADY + y, fy) || canSee(fx, fz, x + px, z + pz, BOT_CHEST + y, fy) || canSee(fx, fz, x - px, z - pz, BOT_CHEST + y, fy)) continue;
    if (!straight(p.x, p.z, x, z, flY(p), y)) s += 3; // 돌아가야 닿는 자리는 조금 덜 좋음
    if (s < bs) { bs = s; best = [x, z, y]; }
  }
  return best;
}
// 엄폐 (심연부터): 체력이 적거나 장전 중이면 엄폐물 뒤로. 숨어 있는 동안은 그 자리를 지킴. 숨을 일이 없으면 null
function coverGoal(p, L, now, foe) {
  const b = p.b;
  const fd = foe ? dist3(foe.x - p.x, foe.z - p.z, flY(foe) - flY(p)) : Infinity;
  const threat = foe || (b.mem && now - b.mem.t < 6000 ? b.mem : null);
  if (b.cover) {
    const c = b.cover;
    // 그만 숨는 때: 체력이 찼거나(장전이 끝났거나), 너무 오래됐거나, 상대가 사라졌거나, 코앞까지 왔을 때
    const done = c.reload ? !(p.reloadUntil > now) : p.hp >= 70;
    const wait = L.heal && !siteOn(); // 거점 점령은 숨어 있는 시간이 곧 점수 손해라, 상대가 사라지면 바로 나옴
    if (done || now > c.until || (!threat && !wait) || fd < 7) {
      if (!done && now > c.until) b.coverCd = now + 6000; // 끝까지 못 채웠으면 한동안은 다시 숨지 않고 싸움
      b.cover = null; b.retreatUntil = 0;
      return null;
    }
    if (foe && now >= c.checkAt) { // 상대가 돌아와서 보이는 자리가 됐으면 다른 자리로
      c.checkAt = now + 1200;
      const g = findCover(p, foe.x, foe.z, 10.2, flY(foe));
      if (g) { c.x = g[0]; c.z = g[1]; c.y = g[2]; }
    }
    b.retreatUntil = c.until;
    return [c.x, c.z, c.y];
  }
  if (!foe || now < (b.coverCd || 0) || carrying(p)) return null;
  const reload = p.reloadUntil > now + 500;
  const hurt = !(L.brave && !isBr()) && p.hp <= L.retreat && fd < 25 && fd >= 7 && (!isBr() || (p.inv && p.inv.band > 0)); // 배틀로얄은 저절로 회복되지 않으니 붕대가 있을 때만
  if (!hurt && !(reload && fd < 40)) return null;
  if (L.duel && !reload && winning(p, foe, L, now)) return null; // 이길 것 같으면 등을 보이지 않고 마저 싸움
  const g = findCover(p, foe.x, foe.z, 10.2, flY(foe));
  if (!g) return null;
  if (L.duel && !reload && Math.hypot(g[0] - p.x, g[1] - p.z) > L.duel * shotsToDrop(p.hp + (p.shield || 0))) return null; // 숨기 전에 쓰러질 거리면 차라리 싸움
  b.cover = { x: g[0], z: g[1], y: g[2], reload: !hurt, until: hurt ? now + 11000 : p.reloadUntil, checkAt: now + 1200 };
  b.retreatUntil = b.cover.until;
  return g;
}
// 놓친 상대 쫓기: 마지막으로 본 곳(영리한 봇은 갔을 법한 곳)으로. 신 단계는 가끔 옆으로 돌아서 들어감
function huntGoal(p, L, now, foe) {
  const b = p.b, m = b.mem;
  if (foe || !L.aim) return [m.x, m.z, flY(m)];
  let gx = m.x, gz = m.z; const gy = flY(m);
  const T = Math.min(1.5, (now - m.t) / 1000), ex = m.x + (m.vx || 0) * T, ez = m.z + (m.vz || 0) * T;
  if (walkableAt(ex, ez, undefined, undefined, gy)) { gx = ex; gz = ez; }
  if (L.flank && b.lost) {
    if (!b.flank || b.flank.key !== b.lost.t) { // 놓칠 때마다 한 번 정함: 곧장 갈지, 어느 쪽으로 돌지
      b.flank = { key: b.lost.t, pt: null, until: now + 7000 };
      const d = Math.hypot(gx - p.x, gz - p.z);
      if (d > 9 && p.hp >= 50 && Math.random() < L.flank && !(L.duel && now - b.lost.t < 1500 && (b.lost.hp || 100) <= 60)) { // (많이 맞힌 상대면 돌지 않고 바로 쫓아가 마무리)
        const ang = Math.atan2(p.z - gz, p.x - gx) + (Math.random() < 0.5 ? -1 : 1) * (1.1 + Math.random() * 0.6), r = Math.min(12, d * 0.75);
        if (nav.multi) { const n = nodeAt(gx + Math.cos(ang) * r, gz + Math.sin(ang) * r, Math.random() < 0.5 ? gy : MAP.floors[Math.floor(Math.random() * MAP.floors.length)]); if (n) b.flank.pt = [n.x, n.z, n.y]; } // (여러 층: 다른 층으로 돌아가기도 함)
        else { const c = walkCell(gx + Math.cos(ang) * r, gz + Math.sin(ang) * r); if (c) b.flank.pt = cellPos(c[0], c[1]); }
      }
    }
    if (b.flank.pt && now < b.flank.until && goalD(p, b.flank.pt) > 2.5) return b.flank.pt;
    b.flank.pt = null;
  }
  return [gx, gz, gy];
}
// 배틀로얄: 자기장 안으로 → (권총뿐이면) 무기 → 붕대·보호막 → 싸움 흔적 → 자기장 안 돌아다니기
function brGoal(p, L, now, foe) {
  const b = p.b, z = zone ? zoneAt(now) : null;
  if (z) {
    const soon = z.shrink || z.left < 25;
    const tx = soon ? z.next.x : z.cx, tz = soon ? z.next.z : z.cz, tr = Math.max(4, soon ? z.next.r : z.r);
    if (Math.hypot(p.x - tx, p.z - tz) > tr * 0.85) {
      if (!b.goal || Math.hypot(b.goal[0] - tx, b.goal[1] - tz) > tr * 0.7) return randomWalkPoint(tx, tz, tr * 0.5);
      return b.goal;
    }
  }
  const inZone = (x, zz) => !z || Math.hypot(x - z.cx, zz - z.cz) < z.r - 3;
  if (L.cover) { const g = coverGoal(p, L, now, foe); if (g) { if (inZone(g[0], g[1])) return g; b.cover = null; b.retreatUntil = 0; } }
  if (!foe) {
    const want = items.filter((it) => !it.y && Math.hypot(it.x - p.x, it.z - p.z) < 45 && inZone(it.x, it.z) && !badGoal(b, it.x, it.z, now) && (
      (WEAPON_ITEM[it.kind] && p.gun === 'pistol') || (it.kind === 'band' && p.inv && p.inv.band < CARRY_MAX) ||
      (it.kind === 'shield' && (p.shield || 0) <= 0) || (it.kind === 'invis' && p.inv && p.inv.invis < 1)));
    const it = nearestItem(p, want);
    if (it) return [it.x, it.z];
  }
  if (b.mem && now - b.mem.t < (L.mem || 5000)) return huntGoal(p, L, now, foe);
  if (b.heard && now - b.heard.t < 6000 && !(b.amb && b.amb.at) && inZone(b.heard.x, b.heard.z)) return [b.heard.x, b.heard.z];
  if (!foe) { const g = bushGoal(p, L, now, (q) => inZone(q.x, q.z) && (!z || !z.shrink || Math.hypot(q.x - z.next.x, q.z - z.next.z) < z.next.r)); if (g) return g; }
  return patrolGoal(p, now, inZone);
}
// 가까운 순서로 보면서, 걸어서 주울 수 있는 첫 아이템 (갈 수 없는 곳에 있는 것을 붙들고 서 있지 않게)
function nearestItem(p, list) {
  const D = (a) => Math.hypot(a.x - p.x, a.z - p.z) + (nav.multi ? Math.abs(flY(a) - flY(p)) * 2.5 : 0); // (다른 층이면 계단까지 돌아가는 만큼 멀게 침)
  list.sort((a, c) => D(a) - D(c));
  return list.find((it) => canReach(p, it.x, it.z, PICKUP_R - 0.15, flY(it))) || null;
}
const badGoal = (b, x, z, now, y = 0) => !!b.bad && now < b.bad.until && dist3(b.bad.x - x, b.bad.z - z, (b.bad.y || 0) - y) < 1.5; // 방금 길을 못 찾은 곳
// 순찰: 맵 전체를 8m 네모로 나눠, 가 본 지 오래됐고 너무 멀지 않은 곳으로 (팀원이 가는 곳은 피해서 흩어짐)
function patrolGoal(p, now, allow) {
  const b = p.b, c = b.patrol;
  b.roam = true;
  if (c && goalD(p, c.g) > 2.5 && now - c.at < 20000 && !badGoal(b, c.g[0], c.g[1], now, flY({ y: c.g[2] })) && (!allow || allow(c.g[0], c.g[1]))) return c.g;
  let best = null, bs = -Infinity;
  const half = Math.hypot(MAP.w, MAP.d) / 2;
  for (let k = 0; k < 24; k++) {
    const t = nav.tiles[Math.floor(Math.random() * nav.tiles.length)], d = Math.hypot(t.x - p.x, t.z - p.z) + (nav.multi ? Math.abs(flY(t) - flY(p)) * 2 : 0);
    if (d < 6 || (allow && !allow(t.x, t.z)) || badGoal(b, t.x, t.z, now, flY(t))) continue;
    let s = Math.min(60, (now - (b.seen.get(t.id) || now - 60000)) / 1000) - Math.abs(d - 18) * 0.8 - Math.hypot(t.x, t.z) / half * 14 + Math.random() * 18;
    if (teamish()) for (const q of players.values()) if (q !== p && q.ai && q.b && q.b.goal && q.team === p.team && q.hp > 0 && dist3(q.b.goal[0] - t.x, q.b.goal[1] - t.z, nav.multi ? ((q.b.goal[2] || 0) - flY(t)) * 2 : 0) < 14) s -= 25;
    if (s > bs) { bs = s; best = t; }
  }
  const z = !best && allow && zone ? zoneAt(now) : null;
  b.patrol = { g: best ? [best.x, best.z, flY(best)] : z ? randomWalkPoint(z.cx, z.cz, Math.max(4, z.r * 0.6)) : randomWalkPoint(p.x, p.z, 12, flY(p)), at: now };
  return b.patrol.g;
}

// ---------- 저격 자리 (여러 층 맵) ----------
// 위층 가장자리에 자리 잡고 아래를 겨누며 기다림. 저격전이면 자주, 다른 총이면 가끔. 두 발 쏘거나 맞으면 자리를 옮김 (한곳에 눌러앉지 않게)
function perchGoal(p, now, near) {
  if (!nav.multi || !nav.perches.length || carrying(p)) return null;
  const b = p.b, q = b.perch;
  if (q) {
    const there = Math.hypot(q.x - p.x, q.z - p.z) < 0.9 && sameFloor(p.y, q.y);
    if (there && !q.at) { q.at = now; q.until = now + 5000 + Math.random() * 6000; }
    if (now < (q.at ? q.until : q.from + 14000) && !(q.at && (b.hurtAt > q.at || (q.shots || 0) >= 2))) { b.hold = there; b.roam = !there; return [q.x, q.z, q.y]; }
    b.perchUsed.set(q.id, now); b.perch = null;
  }
  if (now < (b.perchAt || 0)) return null;
  b.perchAt = now + 3000 + Math.random() * 4000;
  if (Math.random() > (botWeapon(p) === 'snipe' ? 0.75 : 0.4)) return null;
  let best = null, bs = -Infinity;
  for (let k = 0; k < 14; k++) {
    const c = nav.perches[Math.floor(Math.random() * nav.perches.length)];
    if (near && Math.hypot(c.x - near.x, c.z - near.z) > near.r) continue;
    let s = c.s * 8 + Math.random() * 5 - (Math.hypot(c.x - p.x, c.z - p.z) + Math.abs(c.y - (p.y || 0)) * 2) * 0.12 - (now - (b.perchUsed.get(c.id) || -1e9) < 40000 ? 8 : 0);
    for (const o of players.values()) if (o !== p && o.hp > 0 && !isEnemy(p, o)) { const t = o.b && o.b.perch ? o.b.perch : o; if (Math.hypot(t.x - c.x, t.z - c.z) < 5 && sameFloor(t.y, c.y)) s -= 8; }
    if (s > bs) { bs = s; best = c; }
  }
  if (!best) return null;
  b.perch = { x: best.x, z: best.z, y: best.y, id: best.id, yaw: best.yaw, from: now, at: 0, until: 0, shots: 0 };
  b.roam = true;
  return [best.x, best.z, best.y];
}

// ---------- 부시에 숨기 ----------
// 부시 안에 있으면 쏘기 전까지 상대에게 안 보임(3.5m 안쪽 빼고). 사람이 숨는 것과 같은 규칙.
//  기습: 돌아다니다가 가끔 가까운 부시에 들어가 웅크리고, 지나가는 상대가 가까이 오면 쏨. 들키거나, 쏘고 나면 다른 곳으로
//  회복: 많이 다쳤는데 상대가 안 보이면 부시에서 체력이 찰 때까지 기다림 (어려움부터, 배틀로얄은 붕대가 있어야 하니 제외)
function pickBush(p, now, maxD, allow) {
  const b = p.b;
  let best = null, bs = Infinity;
  for (const q of nav.bushes) {
    const d = Math.hypot(q.x - p.x, q.z - p.z) + flY(p) * 2.5; // (위층에서는 내려가야 하니까 멀게 침)
    if (d > maxD || (b.bushUsed.get(q.id) || 0) > now || (allow && !allow(q)) || badGoal(b, q.x, q.z, now)) continue;
    if ([...players.values()].some((o) => o !== p && o.hp > 0 && ((o.ai && o.b && o.b.amb && o.b.amb.id === q.id && !isEnemy(p, o)) || (!o.ai && !isEnemy(p, o) && Math.hypot(o.x - q.x, o.z - q.z) < q.r)))) continue; // 우리 편이 이미 숨은 곳
    const s = d + Math.random() * 10;
    if (s < bs) { bs = s; best = q; }
  }
  return best;
}
function bushGoal(p, L, now, allow, always) {
  const b = p.b, a = b.amb;
  if (a) {
    const inside = Math.hypot(a.x - p.x, a.z - p.z) < 0.9 && flY(p) < 1;
    if (inside && !a.at) { a.at = now; a.until = now + (a.heal ? 14000 : 7000 + Math.random() * 8000); }
    const healed = a.heal && p.hp >= 80;
    if (b.hurtAt > a.from || healed || a.shot || now > (a.at ? a.until : a.from + 12000) || (allow && !allow(a))) { leaveBush(b, now); return null; }
    b.hold = inside;
    return [a.x, a.z];
  }
  if (!nav.bushes.length || carrying(p)) return null;
  const heal = !!L.wise && !isBr() && p.hp <= 50 && now - (b.hurtAt || 0) < 9000;
  if (!heal && !always) {
    if (now < (b.bushAt || 0)) return null;
    b.bushAt = now + 5000 + Math.random() * 4000; // 몇 초에 한 번씩만 마음먹어 봄 → 늘 숨어만 있지 않게
    if (Math.random() > (L.bush || 0)) return null;
    let n = 0, hid = 0; for (const q of players.values()) if (q.ai && q.hp > 0 && !q.out) { n++; if (q.b && q.b.amb) hid++; }
    if (hid >= Math.max(1, Math.floor(n / 3))) return null; // 한꺼번에 다 숨으면 심심해짐
  }
  const q = pickBush(p, now, heal ? 24 : 30, allow);
  if (!q) return null;
  b.amb = { x: q.x, z: q.z, id: q.id, r: q.r, from: now, at: 0, until: 0, heal, shot: false };
  b.path = null;
  return [q.x, q.z];
}
function leaveBush(b, now) { if (!b.amb) return; b.bushUsed.set(b.amb.id, now + 45000); b.amb = null; b.hold = false; b.goal = null; }
// 부시에 숨은 채로 상대를 봤을 때, 아직 쏘지 않고 참을지. 가까이 왔거나, 등을 보이거나, 멀어지기 시작하면 쏨
function holdFire(p, foe, fd, L, now) {
  const a = p.b.amb;
  if (!a || !a.at || a.shot || !L.wise || p.b.hurtAt > a.from) return false;
  if (!a.sawAt || a.sawId !== foe.id) { a.sawAt = now; a.sawId = foe.id; a.near = fd; }
  a.near = Math.min(a.near, fd);
  a.until = Math.max(a.until, now + 1500);
  const away = Math.abs(angDiff(yawTo(p.x - foe.x, p.z - foe.z), foe.yaw || 0)) > 1.6; // 상대가 다른 쪽을 보고 있음
  return !(fd < 14 || botWeapon(p) === 'snipe' || (away && fd < 30) || fd > a.near + 1.5 || now - a.sawAt > 3000);
}
function botGoal(p, L, now, foe) {
  const b = p.b;
  if (isBr()) return brGoal(p, L, now, foe);
  // 1) 체력이 적으면 후퇴 (어려움부터). 심연부터는 먼 곳으로 달아나는 대신 가까운 엄폐물 뒤로 숨음
  if (L.cover) { const g = coverGoal(p, L, now, foe); if (g) return g; }
  if (L.retreat && !L.duel && p.hp <= L.retreat && foe && dist3(foe.x - p.x, foe.z - p.z, flY(foe) - flY(p)) < 25 && !(L.cover && (now < (b.coverCd || 0) || Math.hypot(foe.x - p.x, foe.z - p.z) < 7))) {
    const list = teamish() ? MAP.spawns[p.team] : MAP.spawns.all;
    const far = list.slice().sort((a, c) => Math.hypot(c.x - foe.x, c.z - foe.z) - Math.hypot(a.x - foe.x, a.z - foe.z))[0];
    b.retreatUntil = now + 3500;
    return [far.x, far.z, flY(far)];
  }
  if (b.retreatUntil > now && p.hp < 80 && b.goal) return b.goal;
  if (!foe && L.wise && !carrying(p) && (b.amb ? b.amb.heal : p.hp <= 50 && now - (b.hurtAt || 0) < 9000)) { const g = bushGoal(p, L, now); if (g) return g; } // 다쳤으면 부시에서 회복
  // 2) 깃발 뺏기
  if (ctf) return ctfGoal(p, L, now, foe);
  // 3) 아이템 (보호막·투명 물약이 없을 때 가까운 것)
  const it = !foe && nearItem(p, now, siteOn() ? 9 : L.loot || 14);
  if (it) return it;
  if (rpg && rpg.holder === undefined && Math.hypot(rpg.x - p.x, rpg.z - p.z) < 28 && canReach(p, rpg.x, rpg.z, 1, flY(rpg))) return [rpg.x, rpg.z, flY(rpg)];
  // 4) 팀전: 거점 (거점을 끈 팀전은 개인전처럼 상대를 찾아다님)
  if (siteOn() && MAP.site) return siteGoal(p, L, now, foe);
  // 5) 개인전: 마지막으로 본 곳 → 소리 난 곳 → 부시에 숨기 → 돌아다니기
  if (b.amb && b.amb.at && !foe) { const g = bushGoal(p, L, now); if (g) return g; } // 숨어 있을 땐 소리만 듣고 뛰쳐나가지 않음
  if (nav.multi && (b.perch || !foe || dist3(foe.x - p.x, foe.z - p.z, flY(foe) - flY(p)) > 12)) { const g = perchGoal(p, now); if (g) return g; } // 여러 층 맵: 상대를 쫓아다니기만 하지 않고, 틈나면 높은 자리로 올라감 (가까이 붙은 상대가 있으면 먼저 싸움)
  if (b.mem && now - b.mem.t < (L.mem || 5000)) return huntGoal(p, L, now, foe);
  if (!foe) { const g = bushGoal(p, L, now); if (g) return g; } // 소리를 들었을 때도 가끔은 뛰어가는 대신 부시에서 기다림
  if (b.heard && now - b.heard.t < 6000 && dist3(b.heard.x - p.x, b.heard.z - p.z, flY(b.heard) - flY(p)) > 3) { b.roam = true; return [b.heard.x, b.heard.z, flY(b.heard)]; }
  return patrolGoal(p, now);
}
function nearItem(p, now, maxD) {
  if (!items.length) return null;
  const it = nearestItem(p, items.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) + Math.abs(flY(q) - flY(p)) * 2 < maxD && !badGoal(p.b, q.x, q.z, now, flY(q)) && (q.kind === 'shield' ? (p.shield || 0) <= 0 : !(p.inv && p.inv.invis > 0))));
  return it ? [it.x, it.z, flY(it)] : null;
}
// 지키는 자리: 후보 몇 곳 중 옆에 기댈 것이 있고(사방이 트이지 않고) 팀원과 떨어진 곳. 몇 초마다 자리를 바꿈
function postGoal(p, now, key, pick, minMs, maxMs) {
  const b = p.b;
  if (b.post && b.post.key === key && now < b.post.until) { b.hold = goalD(p, [b.post.x, b.post.z, b.post.y]) < 1; return [b.post.x, b.post.z, b.post.y]; }
  let best = null, bs = -Infinity;
  for (let k = 0; k < 10; k++) {
    const q = pick(), qy = q && nav.multi ? q[3] || 0 : 0; // 후보: [x, z, 더 좋은 정도, 층 높이]
    if (!q || !walkableAt(q[0], q[1], undefined, undefined, qy) || (k < 8 && b.post && Math.hypot(b.post.x - q[0], b.post.z - q[1]) < 2.5)) continue;
    let walls = 0;
    for (let a = 0; a < 8; a++) if (rayWorld([q[0], 1 + qy, q[1]], [Math.sin(a * 0.785), 0, Math.cos(a * 0.785)], 2.2) < 2.2) walls++;
    let s = (walls >= 1 && walls <= 4 ? 4 : 0) + Math.random() * 3 + (q[2] || 0);
    for (const o of players.values()) if (o !== p && o.hp > 0 && !isEnemy(p, o)) { const t = o.b && o.b.post ? o.b.post : o; s -= Math.max(0, 4 - Math.hypot(t.x - q[0], t.z - q[1])) * 1.5; }
    if (s > bs) { bs = s; best = q; }
  }
  if (!best) best = [p.x, p.z, 0, flY(p)];
  b.post = { x: best[0], z: best[1], y: nav.multi ? best[3] || 0 : 0, key, until: now + minMs + Math.random() * (maxMs - minMs) + Math.hypot(best[0] - p.x, best[1] - p.z) / BOT_SPEED * 1000 };
  return [best[0], best[1], b.post.y];
}
function siteGoal(p, L, now, foe) {
  const b = p.b, s = MAP.site, cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2;
  b.roam = !inSite(p); // 거점까지는 봇마다 다른 길로
  if (nav.multi && !foe && b.role === 'def' && botWeapon(p) === 'snipe') { const g = perchGoal(p, now, { x: cx, z: cz, r: 22 }); if (g) return g; } // 저격전: 절반은 거점 둘레 높은 곳에서 엄호
  if (!foe && b.mem && now - b.mem.t < 3500 && Math.hypot(b.mem.x - cx, b.mem.z - cz) < 14 && Math.hypot(b.mem.x - p.x, b.mem.z - p.z) > 2) return huntGoal(p, L, now, foe); // 거점 둘레에서 놓친 상대는 쫓아냄
  return postGoal(p, now, 'site', () => { const q = [s.x0 + 0.6 + Math.random() * (s.x1 - s.x0 - 1.2), s.z0 + 0.6 + Math.random() * (s.z1 - s.z0 - 1.2), 0, s.y || 0]; return q; }, 3500, 7500);
}
function ctfGoal(p, L, now, foe) {
  const b = p.b, mine = ctf.flags[p.team], theirs = ctf.flags[other(p.team)];
  const D = (x, z) => Math.hypot(x - p.x, z - p.z);
  if (theirs.holder === p.id) { b.roam = !!L.wise; return [mine.bx, mine.bz, mine.by]; } // 들고 있으면 우리 기지로 (우리 깃발이 없어도 찍으면 득점). 상대가 보였던 쪽은 피해 감
  if (mine.state === 'dropped' && (b.role === 'def' || D(mine.x, mine.z) < 30)) return [mine.x, mine.z, mine.y]; // 떨어진 우리 깃발 되찾기
  if (mine.state === 'carried') { // 우리 깃발 쫓기 (깃발 든 사람은 모두에게 보임)
    const h = findPlayer(mine.holder);
    if (h) {
      // 도둑은 자기 기지로 가야 하니까, 내가 그 기지에 더 가까우면 뒤쫓지 않고 앞에서 막음
      if (L.wise && D(theirs.bx, theirs.bz) < Math.hypot(h.x - theirs.bx, h.z - theirs.bz) - 4) { if (theirs.state === 'base' && D(theirs.x, theirs.z) > 1) return [theirs.x, theirs.z, theirs.y]; if (D(theirs.bx, theirs.bz) > 6) return [theirs.bx, theirs.bz, theirs.by]; }
      return [h.x + (h.vx || 0) * 0.5, h.z + (h.vz || 0) * 0.5, flY(h)];
    }
  }
  const it = !foe && nearItem(p, now, 8);
  if (it) return it;
  // 같이 밀기: 상대가 절반 넘게 쓰러져 있으면 수비수도 이때 같이 공격
  let foes = 0, down = 0;
  for (const q of players.values()) if (q.connected && !q.benched && isEnemy(p, q)) { foes++; if (q.hp <= 0) down++; }
  const rush = L.wise && foes > 1 && down * 2 >= foes && mine.state === 'base';
  if (b.role === 'def' && !rush) {
    if (!foe && b.mem && now - b.mem.t < 4000 && Math.hypot(b.mem.x - mine.bx, b.mem.z - mine.bz) < 20) return huntGoal(p, L, now, foe);
    if (nav.multi && !foe && !b.amb) { const g = perchGoal(p, now, { x: mine.bx, z: mine.bz, r: 16 }); if (g) return g; }
    if (b.amb || (!foe && Math.random() < 0.5)) { const g = bushGoal(p, L, now, (q) => Math.hypot(q.x - mine.bx, q.z - mine.bz) < 20 && canSee(q.x, q.z, mine.bx, mine.bz, 1 + mine.by)); if (g) return g; } // 깃발이 보이는 부시가 있으면 거기서 지키기도 함
    const ex = theirs.bx - mine.bx, ez = theirs.bz - mine.bz, el = Math.hypot(ex, ez) || 1;
    return postGoal(p, now, 'def', () => { // 깃발이 보이는 둘레 자리 (상대가 오는 쪽을 조금 더 좋아함)
      const a = Math.random() * 6.283, r = 3 + Math.random() * 7, x = mine.bx + Math.cos(a) * r, z = mine.bz + Math.sin(a) * r;
      const y = !nav.multi ? 0 : levelAt(x, z, mine.by) !== null ? levelAt(x, z, mine.by) : levelAt(x, z, 0); // (깃발 층에 자리가 없으면 그 아래 1층)
      return y !== null && walkableAt(x, z, undefined, undefined, y) && canSee(x, z, mine.bx, mine.bz, 1 + mine.by, y) ? [x, z, (Math.cos(a) * ex + Math.sin(a) * ez) / el * 2, y] : null;
    }, 4500, 9000);
  }
  if (theirs.state === 'carried') { const h = findPlayer(theirs.holder); if (h) { const a = p.id * 2.4; return [h.x + Math.cos(a) * 2.5, h.z + Math.sin(a) * 2.5, flY(h)]; } } // 깃발 든 팀원 호위
  b.roam = true;
  return [theirs.x, theirs.z, theirs.y];
}

// 깃발 뺏기 머리(flagbrain.js)가 고른 '맡을 일'을 실제로 걸어갈 자리로. 언제 무엇을 맡을지는 신경망이 정함
const flagField = (team) => { const b = ctf.flags[team]; return walkField(team, b.bx, b.bz, b.by); }; // 그 팀 기지까지 걸어서 얼마나 먼지
function walkField(key, x0, z0, y0) { // 그 자리까지 걸어서 얼마나 먼지 (맵마다 한 번만 셈)
  const f = nav.ff || (nav.ff = {}); if (f[key]) return f[key];
  const N = nav.multi ? nav.nodes.length : nav.W * nav.D, d = new Float32Array(N).fill(1e4), c = nav.multi ? nodeAt(x0, z0, y0) : walkCell(x0, z0), q = [], back = nav.multi ? Array.from({ length: N }, () => []) : null;
  if (nav.multi) for (let k = 0; k < N; k++) for (let e = nav.eS[k]; e < nav.eS[k + 1]; e++) back[nav.eT[e]].push([k, nav.eC[e]]);
  if (c) { const s = nav.multi ? c.k : c[1] * nav.W + c[0]; d[s] = 0; q.push(s); }
  for (let h = 0; h < q.length; h++) { const k = q[h], put = (m, w) => { if (d[k] + w < d[m] - 1e-3) { d[m] = d[k] + w; q.push(m); } }; if (nav.multi) for (const [m, w] of back[k]) put(m, w); else for (let e = 0; e < 8; e++) if (nav.link[k] & (1 << e)) put(k + DIR8[e][1] * nav.W + DIR8[e][0], (DIR8[e][0] && DIR8[e][1] ? 1.414 : 1) * nav.CELL); }
  return f[key] = d;
}
const flagDist = (team, x, z, y = 0) => fieldDist(flagField(team), x, z, y);
function fieldDist(d, x, z, y = 0) {
  if (nav.multi) { const n = nodeAt(x, z, y); return n ? Math.min(200, d[n.k]) : 200; }
  const i = Math.floor((x + MAP.w / 2) / nav.CELL), j = Math.floor((z + MAP.d / 2) / nav.CELL); let m = 1e4;
  for (let r = 0; r < 3 && m >= 1e4; r++) for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const u = i + a, v = j + b; if (u >= 0 && v >= 0 && u < nav.W && v < nav.D) m = Math.min(m, d[v * nav.W + u]); }
  return Math.min(200, m);
}
function flagAt(f, home) { return f.state === 'base' ? 0 : Math.max(0, Math.min(1, 1 - flagDist(home, f.x, f.z, f.y) / Math.max(1, flagDist(home, f.bx, f.bz, f.by)))); } // 깃발이 상대 기지까지 얼마나 왔는지 (0 제자리 ~ 1 득점)
function flagView(p) { // 신경망이 보는 판 전체 (폰 화면에 나오는 것만)
  const mine = ctf.flags[p.team], o = other(p.team), theirs = ctf.flags[o], now = Date.now();
  return { map: MAP.name, mine, theirs, sig: mine.state + (mine.holder || 0) + theirs.state + (theirs.holder || 0), mineAt: flagAt(mine, o), theirsAt: flagAt(theirs, p.team), dist: (f, x, z, y) => flagDist(f.team, x, z, y), my: ctf.score[p.team], their: ctf.score[o], lead: ctf.kills[p.team] - ctf.kills[o], target: settings.ctfTarget, left: ctf.sudden ? 0 : Math.max(0, (endsAt - now) / 1000), sudden: ctf.sudden, items, span: flagDist(p.team, theirs.bx, theirs.bz, theirs.by) };
}
function flagLane(p, g, side) { // 왼쪽(-1) · 오른쪽(1)으로 돌아가게, 가운데와 반대쪽을 피할 곳으로 찍음
  const dx = g[0] - p.x, dz = g[1] - p.z, d = Math.hypot(dx, dz); if (d < 12) return null; const ux = dx / d, uz = dz / d, H = Math.min(MAP.w, MAP.d) / 2, out = [];
  for (const u of [0.3, 0.5, 0.7]) for (const [v, r] of [[0, 0.38], [-side * 0.62, 0.42]]) out.push({ x: p.x + ux * u * d - uz * v * H, z: p.z + uz * u * d + ux * v * H, y: flY(p), r: r * H, w: 2.5 });
  return out;
}
const postNear = (p, now, key, cx, cz, cy, r0, r1, ex, ez) => { const el = Math.hypot(ex, ez) || 1; return postGoal(p, now, key, () => { const a = Math.random() * 6.283, r = r0 + Math.random() * (r1 - r0), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, y = !nav.multi ? 0 : levelAt(x, z, cy) !== null ? levelAt(x, z, cy) : levelAt(x, z, 0); return y !== null && walkableAt(x, z, undefined, undefined, y) && canSee(x, z, cx, cz, 1 + cy, y) ? [x, z, (Math.cos(a) * ex + Math.sin(a) * ez) / el * 2, y] : null; }, p.b.sn.gg === 3 ? 10000 : 4000, p.b.sn.gg === 3 ? 20000 : 8000); };
// 지키기 좋은 자리: 볼 곳(깃발이나 길목)과 그 둘레는 잘 보이는데, 옆과 뒤에서는 내가 안 보이는 곳. 많이 해 본 사람이 맵마다 아는 자리 같은 것 (맵마다 한 번만 찾아 둠)
const nookAt = new WeakMap(); // 맵 → { 이름: [[x, z, 높이, 점수], …] }
function nooks(key, cx, cz, cy, ok) { // ok(x, z): 이런 자리만 (없으면 다)
  let G = nookAt.get(MAP); if (!G) nookAt.set(MAP, G = {}); if (G[key]) return G[key];
  const eyes = [], near = [], L = [], up = (x, z) => (nav.multi ? levelAt(x, z, cy) !== null ? levelAt(x, z, cy) : levelAt(x, z, 0) : 0);
  for (let k = 0; k < 140; k++) { const q = randomWalkPoint(cx, cz, 32, cy); if (Math.hypot(q[0] - cx, q[1] - cz) > 7) eyes.push(q); }
  for (let k = 0; k < 60 && near.length < 24; k++) { const a = Math.random() * 6.283, r = 1 + Math.random() * 6, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, y = up(x, z); if (y !== null && walkableAt(x, z, undefined, undefined, y)) near.push([x, z, y]); }
  for (let k = 0; k < 400 && L.length < 90; k++) {
    const a = Math.random() * 6.283, r = 6 + Math.random() * 16, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, y = up(x, z);
    if (y === null || (ok && !ok(x, z)) || !walkableAt(x, z, undefined, undefined, y) || !canSee(x, z, cx, cz, 1 + cy, y)) continue;
    const to = Math.atan2(cx - x, cz - z); let side = 0, front = 0, all = 0; for (const q of near) if (canSee(x, z, q[0], q[1], 1.2 + (q[2] || 0), y)) all++;
    for (const q of eyes) if (canSee(x, z, q[0], q[1], 1.2 + (q[2] || 0), y)) { let d = Math.abs(Math.atan2(q[0] - x, q[1] - z) - to); if (d > Math.PI) d = 6.283 - d; if (d > 0.6) side++; else front++; }
    L.push([x, z, y, 1.2 * all / (near.length || 1) - (4 * side + front) / (eyes.length || 1) - (r < 9 ? (9 - r) * 0.06 : 0)]);
  }
  L.sort((a, b) => b[3] - a[3]); const out = []; for (const q of L) if (out.length < 6 && !out.some((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) < 3)) out.push(q); return (G[key] = out);
}
function flagNooks(kind, t) { // kind: base = t편 깃발 자리를 보는 곳 · mid = 상대가 t편 깃발로 오는 세 길의 길목을 보는 곳
  if (kind === 'base') { const f = ctf.flags[t]; return nooks('base' + t, f.bx, f.bz, f.by || 0); }
  const G = nookAt.get(MAP), key = 'mid' + t; if (G && G[key]) return G[key]; const f = ctf.flags[t], g = ctf.flags[other(t)], from = { x: g.bx, z: g.bz, y: g.by || 0 }, to = [f.bx, f.bz, f.by || 0], out = [];
  for (const side of [0, -1, 1]) {
    const w = findPath(g.bx, g.bz, f.bx, f.bz, side && flagLane(from, to, side), 0, from.y, to[2]) || []; let T = 0, x = g.bx, z = g.bz; for (const q of w) { T += Math.hypot(q[0] - x, q[1] - z); x = q[0]; z = q[1]; }
    let L = 0; x = g.bx; z = g.bz; for (const q of w) { const l = Math.hypot(q[0] - x, q[1] - z), u = T * 0.58 - L; if (u <= l) { const X = x + (q[0] - x) * u / (l || 1), Z = z + (q[1] - z) * u / (l || 1); if (!out.some((o) => o.m && Math.hypot(o.m[0] - X, o.m[1] - Z) < 7)) for (const n of nooks(key + side, X, Z, q[2] || 0).slice(0, 3)) { const e = n.slice(); e.m = [X, Z]; out.push(e); } break; } L += l; x = q[0]; z = q[1]; }
  }
  nookAt.get(MAP) || nookAt.set(MAP, {}); return (nookAt.get(MAP)[key] = out);
}
const nookGoal = (p, now, kind, t) => nookAmong(p, now, flagNooks(kind, t), 'nook' + kind + t);
function nookAmong(p, now, L, key) { // 그 가운데 좋고 가깝고 우리 편이 안 쓰는 자리
  const b = p.b; if (!L.length) return null;
  if (!(b.post && b.post.key === key && now < b.post.until)) {
    let m = null, w = -99; for (const q of L) { let s = q[3] + Math.random() * 0.3 - Math.hypot(q[0] - p.x, q[1] - p.z) * 0.004; for (const o of players.values()) if (o !== p && o.hp > 0 && o.b && o.b.post && o.b.post.key === key && !isEnemy(p, o) && Math.hypot(o.b.post.x - q[0], o.b.post.z - q[1]) < 6) s -= 1; if (s > w) { w = s; m = q; } }
    b.post = { x: m[0], z: m[1], y: m[2], key, until: now + 20000 + Math.random() * 20000 + Math.hypot(m[0] - p.x, m[1] - p.z) / BOT_SPEED * 1000 };
  }
  b.hold = goalD(p, [b.post.x, b.post.z, b.post.y]) < 1; return [b.post.x, b.post.z, b.post.y];
}
function flagGoal(p, now) {
  const b = p.b, s = b.sn, K = FlagBrain.GOAL, k = s.gl, mine = ctf.flags[p.team], theirs = ctf.flags[other(p.team)], sx = theirs.bx - mine.bx, sz = theirs.bz - mine.bz; b.lane = null;
  const att = k === K.att || k === K.attL || k === K.attR, lane = k === K.attL ? -1 : k === K.attR ? 1 : 0;
  if (theirs.holder === p.id && (att || k === K.item)) { const g = [mine.bx, mine.bz, mine.by]; b.lane = lane && flagLane(p, g, lane); return g; }
  if (k === K.item) { const it = nearItem(p, now, 60); if (it) return it; }
  if (k === K.mate) { // 우리 편 곁에 붙어 다니기: 앞장선 우리 편의 옆, 조금 뒤 (한 발에 한 명씩이라, 둘이 같이 있으면 하나가 맞아도 다른 하나가 되갚음)
    let m = null, w = 1e9; for (const q of players.values()) if (q !== p && q.team === p.team && q.hp > 0 && !q.benched && !(q.b && q.b.sn && q.b.sn.fl && q.b.sn.gl === K.mate)) { const d = Math.hypot(q.x - p.x, q.z - p.z) - (theirs.holder === q.id ? 15 : 0); if (d < w) { w = d; m = q; } }
    if (m) { const vx = m.vx || 0, vz = m.vz || 0, v = Math.hypot(vx, vz), z = m.b && m.b.sn, h = v > 1 ? [vx / v, vz / v] : [-Math.sin(m.yaw || 0), -Math.cos(m.yaw || 0)], sd = p.id % 2 ? 1 : -1; const at = [m.x - h[0] * 1.5 - h[1] * sd * 2.6, m.z - h[1] * 1.5 + h[0] * sd * 2.6]; return walkableAt(at[0], at[1], undefined, undefined, flY(m)) ? [at[0], at[1], flY(m)] : [m.x, m.z, flY(m)]; }
  }
  if (k === K.hunt) { const e = s.slots[0]; if (e) return [e.x, e.z, e.y]; return patrolGoal(p, now); }
  if (k === K.def || k === K.cut) {
    if (mine.state === 'dropped') return [mine.x, mine.z, mine.y];
    const h = mine.state === 'carried' && findPlayer(mine.holder);
    if (h) {
      if (k === K.def) return [h.x + (h.vx || 0) * 0.5, h.z + (h.vz || 0) * 0.5, flY(h)];
      const w = findPath(h.x, h.z, theirs.bx, theirs.bz, null, 0, flY(h), theirs.by) || []; let x = h.x, z = h.z, L = 0; // 도둑이 갈 길에서 내가 먼저 닿을 수 있는 가장 가까운 곳
      for (const q of w) { const l = Math.hypot(q[0] - x, q[1] - z), n = Math.max(1, Math.ceil(l / 4)); for (let u = 1; u <= n; u++) { const X = x + (q[0] - x) * u / n, Z = z + (q[1] - z) * u / n; if (Math.hypot(X - p.x, Z - p.z) * 1.2 + 2 < (L + l * u / n) / 0.85) return nav.multi ? [q[0], q[1], q[2] || 0] : [X, Z]; } L += l; x = q[0]; z = q[1]; }
      return [theirs.bx, theirs.bz, theirs.by];
    }
    { const g = nookGoal(p, now, k === K.def ? 'base' : 'mid', p.team); if (g) return g; }
    if (k === K.def) return postNear(p, now, 'def', mine.bx, mine.bz, mine.by, 3, 10, sx, sz);
    return postGoal(p, now, 'mid', () => { const g = randomWalkPoint(mine.bx + sx * 0.42, mine.bz + sz * 0.42, Math.min(MAP.w, MAP.d) * 0.4, 0); return [g[0], g[1], 0, g[2] || 0]; }, 4000, 8000);
  }
  if (k === K.camp) { const g = nookGoal(p, now, 'base', other(p.team)); if (g) return g; }
  if (k === K.camp) return postNear(p, now, 'camp', theirs.bx, theirs.bz, theirs.by, 4, 12, -sx, -sz);
  if (theirs.state === 'carried') { // 깃발 든 우리 편 곁: 바로 옆 · 앞장서기 · 뒤에서 막기
    const h = findPlayer(theirs.holder); if (h) {
      if (k === K.attL) { const w = findPath(h.x, h.z, mine.bx, mine.bz, null, 0, flY(h), mine.by) || []; let x = h.x, z = h.z, left = 9; for (const q of w) { const l = Math.hypot(q[0] - x, q[1] - z); if (l >= left) return [x + (q[0] - x) * left / l, z + (q[1] - z) * left / l, q[2] || 0]; left -= l; x = q[0]; z = q[1]; } return [mine.bx, mine.bz, mine.by]; }
      if (k === K.attR) { const dx = theirs.bx - h.x, dz = theirs.bz - h.z, l = Math.hypot(dx, dz) || 1, m = Math.min(7, l); return [h.x + dx / l * m, h.z + dz / l * m, flY(h)]; }
      const a = p.id * 2.4; return [h.x + Math.cos(a) * 2.5, h.z + Math.sin(a) * 2.5, flY(h)];
    }
  }
  const g = [theirs.x, theirs.z, theirs.y]; b.lane = lane && flagLane(p, g, lane); return g;
}

// 거점 팀전 머리(sitebrain.js)가 고른 '맡을 일'을 실제로 걸어갈 자리로. 언제 무엇을 맡을지는 신경망이 정함
const siteMid = () => { const s = MAP.site; return [(s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2, s.y || 0]; };
const homeAt = new WeakMap(); function homeOf(t) { // 그 편이 부활하는 자리들의 가운데에서 가장 가까운 부활 자리
  let H = homeAt.get(MAP); if (!H) homeAt.set(MAP, H = {}); if (H[t]) return H[t]; const L = MAP.spawns[t], x = L.reduce((a, q) => a + q.x, 0) / L.length, z = L.reduce((a, q) => a + q.z, 0) / L.length, D = (q) => Math.hypot(q.x - x, q.z - z), m = L.reduce((a, q) => (D(q) < D(a) ? q : a)); return (H[t] = [m.x, m.z, m.y || 0]);
}
function siteView(p) { // 신경망이 보는 판 전체 (폰 화면에 나오는 것만)
  const [x, z, y] = siteMid(), o = other(p.team), home = homeOf(p.team), away = homeOf(o), at = { site: ['mid', x, z, y], home: ['home' + p.team, ...home], away: ['home' + o, ...away] }, D = (k, a, b, c) => fieldDist(walkField(...at[k]), a, b, c);
  return { map: MAP.name, x, z, y, in: inSite, state: siteState === 3 ? 3 : siteState === 0 ? 0 : (siteState === 1) === (p.team === 'blue') ? 1 : 2, home, away, dist: D, span: D('site', away[0], away[1], away[2]), my: teamScore[p.team], their: teamScore[o], target: teamTarget(), items };
}
function siteNooks(kind, t) { // near/far: 거점이 보이는 자리 가운데 t편 쪽 · 반대쪽 · cut: t편이 부활해서 거점으로 오는 길목이 보이는 자리
  const key = 's' + kind + t, G = nookAt.get(MAP); if (G && G[key]) return G[key]; const [x, z, y] = siteMid(), h = homeOf(t), hx = h[0] - x, hz = h[1] - z, hl = Math.hypot(hx, hz) || 1, sd = (a, b) => ((a - x) * hx + (b - z) * hz) / hl;
  if (kind === 'near') return nooks(key, x, z, y, (a, b) => !(a >= MAP.site.x0 && a <= MAP.site.x1 && b >= MAP.site.z0 && b <= MAP.site.z1) && sd(a, b) > 1); // (상대 쪽은 상대 편의 near)
  const out = [], from = { x: h[0], z: h[1], y: h[2] };
  for (const side of [0, -1, 1]) {
    const w = findPath(h[0], h[1], x, z, side && flagLane(from, [x, z, y], side), 0, h[2], y) || []; let T = 0, X0 = h[0], Z0 = h[1]; for (const q of w) { T += Math.hypot(q[0] - X0, q[1] - Z0); X0 = q[0]; Z0 = q[1]; }
    let L = 0; X0 = h[0]; Z0 = h[1]; for (const q of w) { const l = Math.hypot(q[0] - X0, q[1] - Z0), u = T * 0.55 - L; if (u <= l) { const X = X0 + (q[0] - X0) * u / (l || 1), Z = Z0 + (q[1] - Z0) * u / (l || 1); if (!out.some((o) => o.m && Math.hypot(o.m[0] - X, o.m[1] - Z) < 7)) for (const n of nooks(key + side, X, Z, q[2] || 0).slice(0, 3)) { const e = n.slice(); e.m = [X, Z]; out.push(e); } break; } L += l; X0 = q[0]; Z0 = q[1]; }
  }
  if (!nookAt.get(MAP)) nookAt.set(MAP, {}); return (nookAt.get(MAP)[key] = out);
}
function besideMate(p, k) { // 우리 편 곁에 붙어 다니기 (자기도 붙어 다니는 중인 우리 편은 빼고)
  let m = null, w = 1e9; for (const q of players.values()) if (q !== p && q.team === p.team && q.hp > 0 && !q.benched && !(q.b && q.b.sn && q.b.sn.fl && q.b.sn.gl === k)) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < w) { w = d; m = q; } } if (!m) return null;
  const vx = m.vx || 0, vz = m.vz || 0, v = Math.hypot(vx, vz), h = v > 1 ? [vx / v, vz / v] : [-Math.sin(m.yaw || 0), -Math.cos(m.yaw || 0)], sd = p.id % 2 ? 1 : -1, x = m.x - h[0] * 1.5 - h[1] * sd * 2.6, z = m.z - h[1] * 1.5 + h[0] * sd * 2.6; return walkableAt(x, z, undefined, undefined, flY(m)) ? [x, z, flY(m)] : [m.x, m.z, flY(m)];
}
function siteTact(p, now) {
  const b = p.b, s = b.sn, K = SiteBrain.GOAL, k = s.gl, st = MAP.site; b.lane = null; let g = null;
  if (k === K.item) g = nearItem(p, now, 60); else if (k === K.mate) g = besideMate(p, K.mate); else if (k === K.hunt) { const e = s.slots[0]; g = e ? [e.x, e.z, e.y] : patrolGoal(p, now); }
  else if (k === K.near || k === K.far) g = nookAmong(p, now, siteNooks('near', k === K.near ? p.team : other(p.team)), 'nook' + k + p.team); else if (k === K.cut || k === K.back) g = nookAmong(p, now, siteNooks('cut', k === K.cut ? other(p.team) : p.team), 'nook' + k + p.team);
  if (g) return g; g = postGoal(p, now, 'site', () => [st.x0 + 0.6 + Math.random() * (st.x1 - st.x0 - 1.2), st.z0 + 0.6 + Math.random() * (st.z1 - st.z0 - 1.2), 0, st.y || 0], 3500, 7500);
  if ((k === K.inL || k === K.inR) && !inSite(p)) b.lane = flagLane(p, g, k === K.inL ? -1 : 1); return g;
}

function newBrain(p, now) {
  return { path: null, goal: null, planAt: 0, target: null, fireAt: 0, strafe: 1, strafeAt: 0, stuckAt: now, sx: p.x, sz: p.z, role: 'att', aimStart: 0, retreatUntil: 0,
    graves: [], known: new Map(), dealt: new Map(), habit: new Map(), seen: new Map(), bushUsed: new Map(), perch: null, perchUsed: new Map(), bushAt: now + Math.random() * 6000, amb: null, post: null, route: null, look: null, hold: false, roam: false, patrol: null, bad: null, jam: 0 };
}
const HUG = 3; // 트인 곳을 피하는 정도 (0: 신경 안 씀. 크게 하면 벽을 따라 멀리 돌아감)
// 길 고르기: 같은 목표라도 봇마다, 판마다 다른 길로 (가는 길 중간에 '피해 갈 곳'을 아무 데나 두엇 찍어 둠).
// 어려움부터는 얼마 전에 쓰러진 자리, 깃발을 들었을 땐 방금 상대를 본 자리도 피해 감
function routeSpots(p, L, g, now) {
  const b = p.b, d = Math.hypot(g[0] - p.x, g[1] - p.z);
  if (!b.roam || d < 8) { if (!b.roam) b.route = null; return null; }
  if (!b.route || Math.hypot(b.route.x - g[0], b.route.z - g[1]) > 8) {
    const pts = [], dx = (g[0] - p.x) / d, dz = (g[1] - p.z) / d, r = Math.min(13, 4 + d * 0.13);
    for (let k = 0; k < (d > 14 ? 3 : 1); k++) { const u = (0.2 + Math.random() * 0.6) * d, v = (Math.random() - 0.5) * 0.7 * d; pts.push({ x: p.x + dx * u - dz * v, z: p.z + dz * u + dx * v, r, w: 0.6 + Math.random() * 1.2 }); }
    b.route = { x: g[0], z: g[1], pts };
  }
  const out = b.route.pts.slice();
  if (L.wise) {
    for (const q of b.graves) if (now - q.t < 25000 && Math.hypot(q.x - g[0], q.z - g[1]) > 8) out.push({ x: q.x, z: q.z, y: q.y, r: 8, w: 2 });
    if (carrying(p)) for (const q of b.known.values()) if (now - q.t < 6000) out.push({ x: q.x, z: q.z, y: q.y, r: 12, w: 3 });
  }
  return out;
}
// 상대가 안 보일 때 어디를 볼지. 서 있으면 멀리까지 트인 쪽을 차례로 훑고, 걸을 땐 앞을 보다가 가끔 옆을 살핌
function lookYaw(p, now, fwd) {
  const b = p.b;
  if (!b.look || now > b.look.until || b.look.move !== (fwd !== null)) {
    const move = fwd !== null, glance = move && b.look && !b.look.side;
    let yaw = p.yaw, best = -1;
    if (!move || glance) for (let k = 0; k < 6; k++) {
      const off = move ? (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.6) : (Math.random() - 0.5) * 6.283, a = move ? fwd + off : p.yaw + off;
      const s = rayWorld([p.x, 1.4 + flY(p), p.z], [-Math.sin(a), 0, -Math.cos(a)], 28) * (0.55 + Math.random() * 0.45) - (!move && Math.abs(off) < 0.5 ? 8 : 0);
      if (s > best) { best = s; yaw = move ? off : a; }
    }
    b.look = { move, side: glance, yaw, until: now + (move ? (glance ? 300 + Math.random() * 350 : 1300 + Math.random() * 2200) : 800 + Math.random() * 1200) };
  }
  if (fwd === null) return b.look.yaw;
  return b.look.side ? fwd + b.look.yaw : fwd;
}
// 다른 사람과 몸이 겹치지 않게 조금씩 비켜 섬 (피하는 방향)
function sidestep(p) {
  let x = 0, z = 0;
  for (const q of players.values()) {
    if (q === p || q.hp <= 0 || !q.connected || q.benched || q.out) continue;
    const dx = p.x - q.x, dz = p.z - q.z;
    if (Math.abs(dx) > 1.2 || Math.abs(dz) > 1.2 || Math.abs((q.y || 0) - flY(p)) > 1.5) continue;
    const d = Math.hypot(dx, dz);
    if (d >= 1.2) continue;
    const k = (1.2 - d) / 1.2 * 1.5;
    if (d < 0.05) { x += Math.cos(p.id) * k; z += Math.sin(p.id) * k; } else { x += dx / d * k; z += dz / d * k; }
  }
  return [x, z];
}
// 길의 다음 점으로 가는 방향 (닿은 점은 지움). 길이 없거나 다 왔으면 null
function pathDir(p, b) {
  while (b.path && b.path.length) {
    const w = b.path[0], l = Math.hypot(w[0] - p.x, w[1] - p.z);
    if (nav.multi && l < 0.5 && Math.abs(w[2] - p.y) > 1.2) { // 자리는 거의 맞는데 층이 다름
      if (p.y > w[2] && (p.air || l > 0.1)) { const u = Math.min(1, l / 0.25) / (l || 1); return [(w[0] - p.x) * u, (w[1] - p.z) * u]; } // 뛰어내리는 중: 내려설 자리 위에 맞춤
      b.path = null; b.planAt = 0; return null; // 아래층으로 떨어졌음: 길을 다시 찾음
    }
    if (nav.multi) { // 좁은 다리 · 계단 모서리: 다음 점까지 바로 갈 수 있을 때만 이 점을 일찍 지나친 것으로 침 (모서리에 걸리지 않게)
      const n = b.path[1];
      if (l >= 0.5 || (l >= 0.1 && n && walkSim(p.x, p.z, p.y, n[0], n[1], true) === null)) { const u = Math.min(1, l / 0.23) / l; return [(w[0] - p.x) * u, (w[1] - p.z) * u]; }
    } else if (l >= 0.5) return [(w[0] - p.x) / l, (w[1] - p.z) / l];
    b.path.shift();
  }
  return null;
}
// 발소리 (초월·종말): 가까이서 뛰어다니는 상대가 있는 쪽을 앎. 총소리처럼 그쪽으로 고개를 돌리고 살피러 감
function footsteps(p, L, now) {
  let best = null, bd = L.step;
  for (const t of players.values()) {
    if (t.hp <= 0 || !t.connected || t.benched || t.out || dummy(t) || !isEnemy(p, t) || Math.hypot(t.vx || 0, t.vz || 0) < 2) continue;
    const d = dist3(t.x - p.x, t.z - p.z, flY(t) - flY(p));
    if (d < bd) { bd = d; best = t; }
  }
  if (best) p.b.heard = { x: best.x, z: best.z, y: flY(best), t: now };
}
function botThink(p, now, dt) {
  const L0 = BOT_LEVELS[p.lvl || botLevel], L = L0.as ? BOT_LEVELS[L0.as] : L0;
  if (!p.b) p.b = newBrain(p, now);
  const b = p.b;
  if (p.hp <= 0 || p.out) { b.path = null; b.goal = null; b.target = null; b.foeId = null; b.cover = null; b.lost = null; b.duck = null; b.flank = null; b.mem = null; b.heard = null; b.post = null; b.route = null; b.amb = null; b.perch = null; b.hold = false; b.patrol = null; return; }
  // 볼 수 있는 적 중 가장 가까운 상대 (보는 계산은 0.15초마다, 그 사이엔 같은 상대를 따라감)
  let foe = null, fd = Infinity, fw = Infinity;
  if (now >= (b.seeAt || 0)) {
    b.seeAt = now + (L.see || 150);
    if (L.step) footsteps(p, L, now);
    // 배틀로얄 처음 40초: 권총뿐이면 가까운 상대만 신경 쓰고 무기부터 찾음 (시작하자마자 다 같이 죽지 않게)
    const sightR = isBr() && p.gun === 'pistol' && now - brStartAt < 40000 ? 22 : L.sight || BOT_SIGHT;
    for (const t of players.values()) {
      if (Math.abs(t.x - p.x) > sightR || Math.abs(t.z - p.z) > sightR) continue;
      if (!botSees(p, t, L, now)) continue;
      const d = dist3(t.x - p.x, t.z - p.z, flY(t) - flY(p));
      b.known.set(t.id, { x: t.x, z: t.z, y: flY(t), t: now });
      let w = b.target === t.id ? d * 0.8 : d; // 싸우던 상대를 조금 먼저 (거리가 비슷한 둘 사이에서 왔다 갔다 하지 않게)
      if (L.focus) { // 가까운 순서가 기본이지만, 나를 쏘는 상대·깃발 든 상대·싸우던 상대를 먼저
        if (b.hurtBy === t.id && now - b.hurtAt < 2500) w *= 0.6;
        if (carrying(t)) w *= 0.5;
        if (L.weak) w *= 0.4 + 0.6 * Math.min(1, guessHp(p, t, now) / MAX_HP);
        if (L.gang && teamish() && [...players.values()].some((q) => q !== p && q.ai && q.b && q.team === p.team && q.hp > 0 && q.b.target === t.id)) w *= 0.7;
      }
      if (w < fw) { fw = w; fd = d; foe = t; }
    }
    b.foeId = foe ? foe.id : null;
    // 콜아웃 (신부터): 내가 본 적을 가까운 팀원 봇에게 알림 → 팀원이 그쪽을 미리 봄
    if (L.call && foe && teamish()) {
      for (const q of players.values()) if (q.ai && q !== p && q.b && q.team === p.team && q.hp > 0 && !q.b.target && Math.hypot(q.x - p.x, q.z - p.z) < 40) q.b.heard = { x: foe.x, z: foe.z, y: flY(foe), t: now };
    }
  } else if (b.foeId) {
    const t = findPlayer(b.foeId);
    if (t && t.hp > 0 && !t.out && t.connected) { foe = t; fd = dist3(t.x - p.x, t.z - p.z, flY(t) - flY(p)); }
  }
  // 아이템 쓰기: 싸움이 없을 때 붕대, 위험할 때 투명 물약 (어려움·지옥)
  if (p.inv) {
    if (p.inv.band > 0 && p.hp <= 55 && (!foe || fd > 35)) useItem(p, 'band');
    if (p.inv.invis > 0 && foe && p.hp <= 45 && L.retreat && !(p.invisUntil > now)) useItem(p, 'invis');
  }
  if (foe) {
    if (!b.target || b.target !== foe.id) {
      let react = L.react * (0.8 + Math.random() * 0.5);
      // 방금 놓친 상대가 내가 겨누고 있던 곳에서 다시 나오면 더 빨리 쏨 (모서리를 겨누고 기다린 사람처럼)
      if (L.hold && b.lost && b.lost.id === foe.id && (now - b.lost.t < 3000 || b.cover) && Math.abs(angDiff(yawTo(foe.x - p.x, foe.z - p.z), p.yaw)) < 0.3) react *= L.hold;
      else if (L.ready && ((b.heard && now - b.heard.t < 2500) || (b.mem && now - b.mem.t < 4000)) && Math.abs(angDiff(yawTo(foe.x - p.x, foe.z - p.z), p.yaw)) < 0.45) react *= L.hold;
      b.target = foe.id; b.fireAt = now + react; b.aimStart = now;
    }
    b.mem = { x: foe.x, z: foe.z, y: flY(foe), t: now, vx: foe.vx || 0, vz: foe.vz || 0 };
  } else {
    if (b.target) { // 방금 놓침. 영리한 봇은 상대가 쓰러진 거라면 그 자리를 더 찾지 않음
      const lt = findPlayer(b.target);
      if (L.aim && (!lt || lt.hp <= 0 || lt.out)) b.mem = null; else b.lost = { id: b.target, t: now, x: p.x, z: p.z, hp: lt ? guessHp(p, lt, now) : 100 };
    }
    b.target = null;
  }
  if (foe && L.habit && botWeapon(p) !== 'snipe') watchFoe(p, foe, BULLET[botWeapon(p)], now);
  // 바라보는 방향: 적 > 맞은 쪽 > 소리 난 쪽 > 가는 방향
  let wantYaw = p.yaw, calm = false; // calm: 급할 것 없이 둘러보는 중 (고개를 천천히 돌림)
  if (foe) wantYaw = yawTo(foe.x - p.x, foe.z - p.z);
  else if (b.hurtAt && now - b.hurtAt < 1500 && b.heard) wantYaw = yawTo(b.heard.x - p.x, b.heard.z - p.z);
  else if (b.heard && now - b.heard.t < 1200) wantYaw = yawTo(b.heard.x - p.x, b.heard.z - p.z);
  else if (b.cover && b.lost && now - b.lost.t < 12000 && Math.hypot(b.cover.x - p.x, b.cover.z - p.z) < 1.5 && Math.hypot(b.lost.x - p.x, b.lost.z - p.z) > 1.5) wantYaw = yawTo(b.lost.x - p.x, b.lost.z - p.z); // 숨은 자리에서는 상대가 따라 들어올 모서리를 겨눔
  else if (L.hold && b.mem && now - b.mem.t < 2500) wantYaw = yawTo(b.mem.x - p.x, b.mem.z - p.z); // 놓친 상대가 사라진 자리를 겨눔
  else { const w = b.path && b.path.length && !b.hold ? b.path[0] : null; calm = true; wantYaw = lookYaw(p, now, w ? yawTo(w[0] - p.x, w[1] - p.z) : null); }
  const turn = (calm ? Math.min(L.turn, b.hold ? 3.2 : 6) : L.turn) * dt, dy = angDiff(wantYaw, p.yaw);
  p.yaw += Math.max(-turn, Math.min(turn, dy));
  let wantPitch = foe ? Math.atan2((foe.y || 0) - (p.y || 0) + BOT_CHEST - BOT_EYE, Math.max(1, nav.multi ? Math.hypot(foe.x - p.x, foe.z - p.z) : fd)) : 0;
  if (nav.multi && !foe) { // 위층에서는 아래 마당을, 아래에서는 소리 난 위층을 봄
    const q = b.heard && now - b.heard.t < 2500 ? b.heard : L.hold && b.mem && now - b.mem.t < 2500 ? b.mem : null;
    wantPitch = q ? Math.atan2(flY(q) - p.y - 0.4, Math.max(2, Math.hypot(q.x - p.x, q.z - p.z))) : b.perch && b.perch.at ? -Math.atan2(p.y, 24) : 0;
  }
  p.pitch += Math.max(-turn, Math.min(turn, wantPitch - p.pitch));
  // 길 정하기 (0.6초마다, 목표가 바뀌면 다시)
  if (L.cover) { // 체력이 후퇴선 아래로 떨어지거나 장전이 시작되면 바로 다시 판단 (엄폐를 늦지 않게)
    const weak = p.hp <= L.retreat || p.reloadUntil > now;
    if (weak && !b.weak && !b.cover) b.planAt = 0;
    b.weak = weak;
  }
  if (now >= b.planAt && pathsThisTick < PATHS_PER_TICK && !p.air) {
    b.planAt = now + 600 + Math.random() * 300;
    for (const t of nav.tiles) if (Math.abs(t.x - p.x) < 6 && Math.abs(t.z - p.z) < 6 && Math.abs(flY(t) - flY(p)) < 1.5) b.seen.set(t.id, now);
    b.hold = false; b.roam = false;
    const was = b.goal, g = botGoal(p, L, now, foe);
    if (g && b.hold && goalD(p, g) < 1) { b.goal = g; b.path = null; } // 지키는 자리에 다 왔음
    else if (g && (!was || dist3(g[0] - was[0], g[1] - was[1], nav.multi ? (g[2] || 0) - (was[2] || 0) : 0) > 1.5 || !b.path || !b.path.length)) {
      b.goal = g;
      b.path = goalD(p, g) < 0.6 ? null : findPath(p.x, p.z, g[0], g[1], routeSpots(p, L, g, now), L.wise && b.roam ? HUG : 0, flY(p), g[2] || 0);
      if (b.path === null && goalD(p, g) > 2) { b.bad = { x: g[0], z: g[1], y: g[2] || 0, until: now + 10000 }; b.goal = null; b.post = null; if (b.amb) leaveBush(b, now); } // 갈 수 없는 곳: 한동안 잊음
    }
  }
  // 움직이기: 싸울 때는 거리 유지 + 옆으로 피하기, 아니면 길 따라가기
  let mx = 0, mz = 0;
  const carryMul = carrying(p) ? 0.85 : 1;
  const atCover = b.cover && Math.hypot(b.cover.x - p.x, b.cover.z - p.z) < 1; // 숨은 자리까지 들켰으면 가만히 서 있지 않고 싸움
  const fighting = foe && !carrying(p) && (!(b.retreatUntil > now) || atCover);
  const lurk = foe && b.amb && b.amb.at && !(b.hurtAt > b.amb.from) && !(b.amb.shot && now - b.amb.shot > 2600); // 부시에 숨어서 노리는 중: 움직이지 않음 (쏘기 시작한 뒤에도 잠깐은 그 자리에서)
  if (foe && b.amb && !lurk && (b.amb.shot || b.hurtAt > b.amb.from)) leaveBush(b, now);
  const way = pathDir(p, b);
  if (b.duck && foe && now - b.duck.from > 1200) b.duck = null; // (쿨타임이 길 때) 숨은 자리까지 들켰으면 가만히 서 있지 않고 피하며 싸움
  const duck = b.duck && now < b.duck.until ? b.duck : null; // 한 발 쏘고 다음 발을 준비하는 동안 모서리 뒤로 (저격총·RPG)
  if (duck) { const dx = duck.x - p.x, dz = duck.z - p.z, l = Math.hypot(dx, dz); if (l > 0.25) { mx = dx / l; mz = dz / l; } }
  else if (lurk) { /* 가만히 */ } else if (fighting) {
    const fh = nav.multi ? Math.max(0.5, Math.hypot(foe.x - p.x, foe.z - p.z)) : fd || 1, tx = (foe.x - p.x) / fh, tz = (foe.z - p.z) / fh;
    if (now > b.strafeAt) { b.strafeAt = now + (L.dance ? L.dance * (0.5 + Math.random()) : L.juke ? 350 + Math.random() * 800 : 600 + Math.random() * 900); b.strafe = Math.random() < 0.5 ? -1 : 1; b.dodge = Math.random() < L.strafe; }
    if (L.juke && b.hurtAt && b.hurtAt !== b.jukeAt && now - b.hurtAt < 250) { b.jukeAt = b.hurtAt; b.dodge = true; if (Math.random() < 0.6) b.strafe = -b.strafe; } // 맞으면 방향을 바꿈
    if (L.read && foe.lastShot && foe.lastShot !== b.readAt) { // 상대가 쏘는 걸 보고 방향을 바꿈 → 앞질러 쏜 탄환이 빗나감
      b.readAt = foe.lastShot;
      if (now - foe.lastShot < 150 && now - (b.turnedAt || 0) > 220 && Math.random() < L.read) { b.turnedAt = now; b.dodge = true; b.strafe = -b.strafe; b.strafeAt = now + 350 + Math.random() * 500; }
    }
    if (b.dodge) { // 피할 쪽이 벽·물·낭떠러지면 반대쪽으로. 양쪽 다 막혔으면 옆으로는 안 움직임 (벽에 대고 비비지 않게)
      const free = (k) => walkableAt(p.x - tz * k * 1.1, p.z + tx * k * 1.1, p.x, p.z, flY(p));
      if (!free(b.strafe)) { if (free(-b.strafe)) b.strafe = -b.strafe; else b.dodge = false; }
    }
    const push = !!ctf && !!way && b.role === 'att' && !b.amb && fd > 2.5; // 깃발 공격수: 서서 싸우지 않고, 지그재그로 피하며 깃발로 밀고 들어감
    if (b.dodge) { const k = push ? 0.6 : 1; mx += -tz * b.strafe * k; mz += tx * b.strafe * k; }
    const kd = botWeapon(p), keep = !L.keep ? 0 : kd === 'snipe' ? L.keep + 8 : kd === 'rpg' ? L.keep + 1 : L.keep; // 저격총은 더 멀리서
    if (push) { mx += way[0]; mz += way[1]; }
    else if (keep && fd < keep) { mx -= tx * 0.8; mz -= tz * 0.8; }
    else if (fd > 22 && way) { mx += way[0]; mz += way[1]; }
    else if ((siteOn() || ctf || (b.perch && !b.perch.at && fd > 10)) && way) { mx += way[0] * 0.8; mz += way[1] * 0.8; } // (높은 자리로 올라가는 중이면 쏘면서 계속 감)
  } else if (way && !b.hold) {
    mx = way[0]; mz = way[1];
    if (L.weave && foe && fd < 40) { // 상대가 보고 있는데 숨으러(깃발 들고) 갈 때: 똑바로 뛰지 않고 좌우로 흔듦
      if (now > b.strafeAt) { b.strafeAt = now + 220 + Math.random() * 380; b.strafe = -b.strafe; }
      const ex = mx - mz * b.strafe * L.weave, ez = mz + mx * b.strafe * L.weave;
      if (walkableAt(p.x + ex * 0.8, p.z + ez * 0.8, p.x, p.z, flY(p))) { mx = ex; mz = ez; }
    }
  }
  if (!lurk && !(b.amb && b.amb.at)) { const [sx, sz] = sidestep(p); if (sx || sz) { const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; } mx += sx; mz += sz; } }
  const ml = Math.hypot(mx, mz);
  b.moving = ml > 0.1;
  if (ml > 0.05) {
    const step = BOT_SPEED * carryMul * dt / Math.max(1, ml);
    const nx = p.x + mx * step, nz = p.z + mz * step;
    const can = nav.multi ? (x, z) => floorStep(p, x, z) : (x, z) => walkableAt(x, z, p.x, p.z);
    if (can(nx, nz)) { p.x = nx; p.z = nz; b.jam = 0; }
    else if (Math.abs(nx - p.x) > 0.02 && can(nx, p.z)) p.x = nx;
    else if (Math.abs(nz - p.z) > 0.02 && can(p.x, nz)) p.z = nz;
    else if (nav.multi) {
      if (p.air) { /* 떨어지는 중 */ } else if (++b.jam > 6 && !fighting) { // 계속 막히면 가장 가까운 설 수 있는 자리로 빠져나옴
        const q = nodeAt(p.x, p.z, p.y), l = q ? Math.hypot(q.x - p.x, q.z - p.z) : 0, k = Math.min(l, BOT_SPEED * dt) / (l || 1);
        if (l > 0.05 && Math.abs(q.y - p.y) < 1.3) { p.x += (q.x - p.x) * k; p.z += (q.z - p.z) * k; } else b.jam = 0;
        b.path = null;
      } else if (b.jam > 2) { b.strafe = -b.strafe; b.path = null; b.planAt = Math.min(b.planAt, now + 100); }
    } else if (++b.jam > 6 && !fighting) { // 계속 막히면 가장 가까운 설 수 있는 칸으로 빠져나옴
      const c = nearestWalk(...cellOf(p.x, p.z)), q = c && cellPos(c[0], c[1]), l = q ? Math.hypot(q[0] - p.x, q[1] - p.z) : 0, k = Math.min(l, BOT_SPEED * dt) / (l || 1);
      if (l > 0.05 && nav.ok[c[1] * nav.W + c[0]] === 1) { p.x += (q[0] - p.x) * k; p.z += (q[1] - p.z) * k; } else b.jam = 0;
      b.path = null;
    } else { b.strafe = -b.strafe; b.path = null; b.planAt = Math.min(b.planAt, now + 100); } // 막혔으면 (다리가 접혔으면 다른 다리로) 길을 다시 찾음
  }
  if (nav.multi) settle(p, dt); // 계단 오르기 · 뛰어내리기
  // 싸우는 중 상대가 너무 멀면 다가감
  // 끼어서 못 움직이면 다른 곳으로
  if (now - b.stuckAt > 2500) {
    if (Math.hypot(p.x - b.sx, p.z - b.sz) < 0.6 && !fighting && !b.cover && !b.hold && !lurk) { b.goal = randomWalkPoint(p.x, p.z, 10, flY(p)); b.post = null; b.patrol = null; b.perch = null; b.path = findPath(p.x, p.z, b.goal[0], b.goal[1], null, 0, flY(p), b.goal[2] || 0); }
    b.stuckAt = now; b.sx = p.x; b.sz = p.z;
  }
  // 쏘기: 발견하고 반응 시간이 지났고, 대충 그쪽을 보고 있을 때
  const wk = botWeapon(p);
  const range = wk === 'snipe' ? L.sight || BOT_SIGHT : L.range && (wk === 'basic' || wk === 'mg') ? L.range : wk === 'pistol' ? 30 : wk === 'mg' ? 38 : 42; // 너무 먼 상대에게는 쏘지 않음 (저격 제외)
  if (foe && fd <= range && now >= b.fireAt && Math.abs(angDiff(yawTo(foe.x - p.x, foe.z - p.z), p.yaw)) < 0.25 && now >= p.safeUntil - 1000) {
    if (holdFire(p, foe, fd, L, now)) return;
    const kind = botWeapon(p);
    if (kind === 'snipe' && now - b.aimStart < L.scope) return; // 저격은 조준경을 보고 쏨
    if (kind === 'rpg' && fd < 3) return;                        // 너무 가까우면 로켓을 쏘지 않음
    if (botShoot(p, foe, L, now)) {
      if (b.amb && b.amb.at && !b.amb.shot) b.amb.shot = now;
      if (b.perch) b.perch.shots += kind === 'snipe' ? 1 : 0.15;
      const gap = L.rate ? handMs(kind) : kind === 'mg' ? (b.burst = (b.burst || 0) + 1) % 10 === 0 ? 350 + Math.random() * 250 : 75
        : kind === 'rpg' ? RPG_MIN_MS + 150 + Math.random() * 300
        : kind === 'snipe' ? snipeMs() + Math.random() * 500
        : kind === 'pistol' ? Math.max(PISTOL_MIN_MS + 30, L.gap * 1.1) * (0.85 + Math.random() * 0.4)
        : L.gap * (0.85 + Math.random() * 0.4);
      b.fireAt = (L.rate && now - b.fireAt < 60 ? b.fireAt : now) + gap; // (rate: 박자 사이에 늦은 만큼은 다음 간격에서 빼 줌)
      if (kind === 'snipe') b.aimStart = now;
      if (L.peek && (kind === 'snipe' || kind === 'rpg') && !b.amb && !carrying(p)) { // 가까운 모서리 뒤에 숨었다가 다음 발 때 다시 나옴
        const g = findCover(p, foe.x, foe.z, 4.5, flY(foe));
        b.duck = g && straight(p.x, p.z, g[0], g[1], flY(p), g[2]) ? { x: g[0], z: g[1], from: now, until: Math.min(b.fireAt - L.peek, now + DUCK_MAX_MS) } : null;
      }
    } else b.fireAt = now + 120;
  }
}

// ======================= '불가능' 봇 (맨 위 단계) =======================
// 총의 데미지 · 연사 · 탄환 속도 · 이동 속도 · 체력은 사람과 똑같음. 그 규칙 안에서 할 수 있는 것을 전부 함:
//  1) 상대가 어디 있는지 늘 앎 (벽 너머, 부시, 투명 물약도 소용없음). 보이는 순간 쏘고, 몸이 조금만 나와도 나온 곳(머리 먼저)을 쏨
//  2) 상대가 겨누는 선을 보고 거기서 벗어나게 움직임. 멀리서 오는 탄환과 로켓도 보고 비킴
//  3) 다음 발이 아직 안 될 때(저격 · RPG · 장전)는 안 보이는 쪽으로 빠졌다가, 준비되면 나옴
//  4) 상대가 보고 있지 않은 쪽으로 돌아서 다가감. 다쳤고 가까이 아무도 없으면 숨어서 회복
// 목표(거점 · 깃발 · 배틀로얄)는 다른 봇과 같은 함수(botGoal)를 씀. 숫자를 바꾸면 tools/humancheck.js로 다시 잴 것
const ACE_EYE = 1.6;               // 폰의 눈높이. 사람처럼 눈 자리에서 탄환이 나감
const ACE_SPOTS = [[0, 1.45], [0.3, 1.42], [-0.3, 1.42], [0.47, 1.4], [-0.47, 1.4], [0, 0.95], [0.45, 0.9], [-0.45, 0.9], [0, 0.35], [0.45, 0.4], [-0.45, 0.4]]; // 겨눌 수 있는 곳 [옆으로, 높이]: 머리 → 머리 양옆 → 몸 → 다리
const ACE_DIRS = Array.from({ length: 16 }, (_, k) => [Math.cos(k * Math.PI / 8), Math.sin(k * Math.PI / 8)]);
const ACE_T = [0.09, 0.18, 0.28];   // 움직임을 고를 때 내다보는 시간 (초)
const ACE = { lag: 60, near: 7, far: 17 }; // lag: 사람 화면에 내가 늦게 보이는 시간(ms) · near~far: 싸우기 좋은 거리(m)
let flying = [];                    // 지금 날아가는 탄환 { id, k, o, d, t, v } (불가능 봇이 있을 때만 모음)
let aceOn = false;                  // 이번 판에 불가능 봇이 있는지
const aceRay = (o, d, len) => rayWorld(o, d, len, !MAP.br); // 배틀로얄 말고는 나무가 폰에서 탄환을 안 막음(줄기는 상자로 따로 있음) → 봇도 똑같이

// 상대 몸에서 내 눈에 보이는 곳. 안 보이면 null
function aceHints(b, id) { const H = b.hints || (b.hints = new Map()); let h = H.get(id); if (!h) H.set(id, h = new Int32Array(ACE_SPOTS.length).fill(-1)); return h; }
function acePoint(eye, t, hints) { // hints: 이 상대의 자리마다 지난번에 가렸던 상자
  const dx = t.x - eye[0], dz = t.z - eye[2], dh = Math.hypot(dx, dz) || 0.01, px = -dz / dh, pz = dx / dh, ty = t.y || 0, noTree = !MAP.br;
  for (let q = 0; q < ACE_SPOTS.length; q++) {
    const s = ACE_SPOTS[q][0], h = ACE_SPOTS[q][1];
    const x = t.x + px * s, y = ty + h, z = t.z + pz * s, vx = x - eye[0], vy = y - eye[1], vz = z - eye[2], l = Math.hypot(vx, vy, vz) || 0.01;
    const skin = s ? 0.28 : 0.5; // 몸 겉까지만 닿으면 맞은 것
    if (l <= skin || !rayBlocked(eye[0], eye[1], eye[2], vx / l, vy / l, vz / l, l, noTree, l - skin, hints[q])) return { x, y, z, s, head: h > HEAD_Y_S };
    hints[q] = rayHit;
  }
  return null;
}
let exHint = -1, hdHint = -1; // aceExposed · aceHidden에서 지난번에 가렸던 상자
// (ex, ez)에 있는 상대가 (x, z)에 선 나를 볼 수 있는지 (머리와 몸만 빠르게)
function aceExposed(t, x, z, y) {
  const e = [t.x, ACE_EYE + (t.y || 0), t.z];
  for (const h of [1.45, 0.8]) { const vx = x - e[0], vy = y + h - e[1], vz = z - e[2], l = Math.hypot(vx, vy, vz) || 0.01; if (!rayBlocked(e[0], e[1], e[2], vx / l, vy / l, vz / l, l, !MAP.br, l - 0.5, exHint)) return true; exHint = rayHit; }
  return false;
}
// 여러 상대에게서 다 가려지는 가까운 자리 찾기 (머리 · 양 어깨까지 안 보여야 함). 없으면 덜 보이는 자리
function aceHidden(q, x, z, y) {
  const e = [q.x, ACE_EYE + (q.y || 0), q.z], dx = x - e[0], dz = z - e[2], dh = Math.hypot(dx, dz) || 0.01, px = -dz / dh * 0.55, pz = dx / dh * 0.55;
  for (const [s, h] of [[0, 1.5], [1, 1], [-1, 1]]) { const vx = dx + px * s, vy = y + h - e[1], vz = dz + pz * s, l = Math.hypot(vx, vy, vz) || 0.01; if (!rayBlocked(e[0], e[1], e[2], vx / l, vy / l, vz / l, l, !MAP.br, l - 0.1, hdHint)) return false; hdHint = rayHit; }
  return true;
}
function aceCover(p, th, R) {
  let best = null, bs = Infinity;
  for (let k = 0; k < 44; k++) {
    const a = Math.random() * 6.2832, r = k ? 0.6 + Math.random() * Math.random() * (R - 0.6) : 0, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
    const y = nav.multi ? levelAt(x, z, p.y || 0) : walkableAt(x, z) ? 0 : null; if (y === null) continue;
    let s = r + (r > 0.7 && !straight(p.x, p.z, x, z, flY(p), y) ? 4 + r * 0.5 : 0); if (s >= bs) continue;
    for (const q of th) { if (!aceHidden(q, x, z, y)) s += q.soft || 30; else if (Math.hypot(q.x - x, q.z - z) < 7) s += 6; if (s >= bs) break; }
    if (s < bs) { bs = s; best = [x, z, y]; }
  }
  return bs < 30 ? best : null;
}
// 상대의 지금 속도: 폰이 보낸 위치들의 시각으로 바로 셈 (방향을 바꾸면 곧바로 알아챔)
function aceVel(t) {
  const h = t.hist, n = h ? h.length : 0;
  if (n < 6) return [t.vx || 0, t.vz || 0];
  let k = n - 6; while (k > 0 && h[n - 3] - h[k] < 28) k -= 3;
  const dt = (h[n - 3] - h[k]) / 1000; if (dt < 0.015 || dt > 0.3) return [0, 0];
  const vx = (h[n - 2] - h[k + 1]) / dt, vz = (h[n - 1] - h[k + 2]) / dt, v = Math.hypot(vx, vz);
  return v > 14 ? [0, 0] : v > BOT_SPEED * 1.02 ? [vx / v * BOT_SPEED, vz / v * BOT_SPEED] : [vx, vz];
}
// 버릇 읽기 (watchFoe와 같은 생각, 더 많은 방법으로): 탄환이 닿을 때쯤 어디 있을지
const ACE_GUESS = [
  (t, fl, v) => [t.x + v[0] * fl, t.z + v[1] * fl],
  (t, fl, v) => [t.x + v[0] * fl * 0.5, t.z + v[1] * fl * 0.5],
  (t) => [t.x, t.z],
  (t) => trailMean(t, 8),
  (t) => trailMean(t, 16),
  (t, fl, v) => [t.x - v[0] * fl * 0.6, t.z - v[1] * fl * 0.6],
  (t, fl) => swingGuess(t, fl),
];
function aceWatch(p, t, speed, now) {
  const b = p.b, v = aceVel(t), fl = Math.hypot(t.x - p.x, t.z - p.z) / speed;
  let w = b.aceW.get(t.id); if (!w) b.aceW.set(t.id, w = { pend: [], score: ACE_GUESS.map((_, k) => (k ? 0 : 1.5)) });
  while (w.pend.length && w.pend[0].at <= now) {
    const q = w.pend.shift(); if (now - q.at > 100) continue;
    for (let k = 0; k < ACE_GUESS.length; k++) { const e = Math.hypot(q.g[k][0] - t.x, q.g[k][1] - t.z); w.score[k] = w.score[k] * 0.92 + Math.max(0, Math.min(1, (0.75 - e) / 0.4)); }
  }
  if (w.pend.length < 40) w.pend.push({ at: now + fl * 1000, g: ACE_GUESS.map((f) => f(t, fl, v)) });
  let best = 0; for (let k = 1; k < ACE_GUESS.length; k++) if (w.score[k] > w.score[best] + 0.25) best = k;
  return ACE_GUESS[best](t, fl, v);
}
// 겨누기: 갈 자리를 앞질러 겨누되, 거기가 벽에 가리면 덜 앞지름. { o, d }
function aceAim(p, eye, t, at, kind, spot) {
  let lx = 0, lz = 0;
  if (spot) {
    lx = spot[0] - t.x; lz = spot[1] - t.z; const ll = Math.hypot(lx, lz);
    if (ll > 0.25) { const free = aceRay([t.x, 0.9 + (t.y || 0), t.z], [lx / ll, 0, lz / ll], ll + 0.5) - 0.42; if (free < ll) { const k = Math.max(0, free) / ll; lx *= k; lz *= k; } }
  }
  const ty = t.y || 0, d0 = Math.hypot(t.x - eye[0], t.z - eye[2]);
  const tries = [];
  if (kind === 'rpg' && d0 > 2.5 && d0 < 26 && ty < eye[1] - 1) tries.push([t.x + lx, ty + 0.08, t.z + lz, 0.6]); // 로켓은 발밑으로: 빗나가도 옆 바닥에서 터짐
  tries.push([t.x + lx, ty + 1.45, t.z + lz, 0.5], [at.x + lx, at.y, at.z + lz, 0.28], [t.x + lx * 0.5, ty + 1.45, t.z + lz * 0.5, 0.5], [at.x, at.y, at.z, 0]);
  for (let k = 0; k < tries.length; k++) {
    const q = tries[k], vx = q[0] - eye[0], vy = q[1] - eye[1], vz = q[2] - eye[2], l = Math.hypot(vx, vy, vz) || 0.01, d = [vx / l, vy / l, vz / l];
    if (k < tries.length - 1 && aceRay(eye, d, l) < l - q[3]) continue;
    if (kind === 'mg') { for (let i = 0; i < 3; i++) d[i] += (Math.random() - 0.5) * 2 * 0.014; const m = Math.hypot(d[0], d[1], d[2]); for (let i = 0; i < 3; i++) d[i] /= m; } // 머신건은 사람과 똑같이 퍼짐
    return { o: eye, d };
  }
}
// 이 자리로 몸을 옮길 수 있는지 (폰의 몸 크기 0.4m와 같은 기준 → 벽에 바짝 붙을 수 있음)
function aceFree(p, x, z) {
  if (nav.multi) return !bodyHit(x, z, p.y || 0, 0.41) && floorY(x, z, p.y || 0) >= (p.y || 0) - DROP;
  if (nav.fine) return walkableAt(x, z, p.x, p.z);
  if (bodyHit(x, z, 0, 0.41)) return false;
  for (const [a, c] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) if (!onGround(x + a, z + c)) return false;
  for (const d of MAP.decks || []) if (d.kind === 'moving' && x > d.x0 - 0.3 && x < d.x1 + 0.3 && z > d.z0 - 0.3 && z < d.z1 + 0.3) return walkableAt(x, z, p.x, p.z) && bridgeLeftMs > 1200;
  return true;
}
const aceDamage = (kind, head) => (kind === 'snipe' ? (isBr() ? (head ? BR_SNIPE_HS : BR_SNIPE_DMG) : SNIPE_DAMAGE) : kind === 'rpg' ? RPG_SPLASH : (kind === 'mg' ? MG_DAMAGE : kind === 'pistol' ? PISTOL_DMG : DAMAGE) * (head ? HEADSHOT_X : 1));
const aceHp = (t) => t.hp + (t.shield || 0);

// 배틀로얄: 줄어들 원 안으로 미리 → 총 → 붕대 · 보호막 → 다쳤으면 숨어 있기 → 사냥
function aceBr(p, now, foe, foes) {
  const b = p.b, z = zone ? zoneAt(now) : null, off = (x, zz, k) => Math.hypot(x - z.next.x, zz - z.next.z) - Math.max(1.5, z.next.r * k);
  const inZone = (x, zz) => !z || (Math.hypot(x - z.cx, zz - z.cz) < z.r - 3 && (!z.shrink || off(x, zz, 1) < 4)), ok = (x, zz, y) => !badGoal(b, x, zz, now, y);
  if (z) {
    const far = off(p.x, p.z, 0.85), late = z.shrink || z.left < 8 + far / (BOT_SPEED * 0.6);
    if (far > 0 && (late || Math.hypot(p.x - z.cx, p.z - z.cz) > z.r - 4)) { // 원까지 걸어갈 시간을 남기고 출발
      if (b.safe && off(b.safe[0], b.safe[1], 0.9) < 0 && goalD(p, b.safe) > 1 && ok(...b.safe)) return b.safe;
      let best = null, bs = Infinity;
      for (let k = 0; k < 12; k++) { const g = randomWalkPoint(z.next.x, z.next.z, Math.max(1.5, z.next.r * 0.8)), d = goalD(p, g) + (ok(...g) ? 0 : 200); if (d < bs) { bs = d; best = g; } }
      return b.safe = best;
    }
  }
  b.safe = null;
  const near = foes[0], hurt = p.hp < 60 && !(p.inv && p.inv.band > 0);
  if (!foe) {
    const it = nearestItem(p, items.filter((q) => !q.y && Math.hypot(q.x - p.x, q.z - p.z) < (p.gun === 'pistol' || hurt ? 70 : 30) && inZone(q.x, q.z) && ok(q.x, q.z, 0) && (
      (WEAPON_ITEM[q.kind] && p.gun === 'pistol') || (q.kind === 'band' && p.inv && p.inv.band < CARRY_MAX) || (q.kind === 'shield' && (p.shield || 0) <= 0) || (q.kind === 'invis' && p.inv && p.inv.invis < 1))));
    if (it) return [it.x, it.z];
    if (hurt && near && foes.length > 1) { // 나을 길이 없으면 남들이 싸우는 동안 떨어져 있음
      if (b.rest && now < b.rest.until && inZone(b.rest.g[0], b.rest.g[1])) return b.rest.g;
      let best = null, bs = -Infinity;
      for (let k = 0; k < 16; k++) { const g = z ? randomWalkPoint(z.next.x, z.next.z, Math.max(2, z.next.r * 0.9)) : patrolGoal(p, now); let m = 60; for (const f of foes) m = Math.min(m, Math.hypot(f.t.x - g[0], f.t.z - g[1])); const s = m - goalD(p, g) * 0.3; if (s > bs && ok(...g)) { bs = s; best = g; } }
      if (best) { b.rest = { g: best, until: now + 6000 }; return best; }
    }
  }
  let best = null, bw = Infinity;
  for (const f of foes) { const w = f.d * (0.55 + 0.45 * Math.min(1, aceHp(f.t) / 100)) - (b.huntId === f.t.id ? 6 : 0) + (inZone(f.t.x, f.t.z) ? 0 : 60); if (w < bw && ok(f.t.x, f.t.z, flY(f.t))) { bw = w; best = f; } }
  if (!best || (!inZone(best.t.x, best.t.z) && !best.at)) return patrolGoal(p, now, inZone);
  b.huntId = best.t.id;
  return [best.t.x, best.t.z, flY(best.t)];
}
// 어디로 갈지 (0.3초마다). 거점과 깃발은 botGoal, 나머지는 여기서
function aceGoal(p, L, now, foe, foes) {
  const b = p.b;
  if (isBr()) return aceBr(p, now, foe, foes);
  if (ctf || (siteOn() && MAP.site)) return botGoal(p, L, now, foe);
  const near = foes[0];
  if (!foe) { const it = nearItem(p, now, near && near.d < 12 ? 7 : L.loot); if (it) return it; }
  if (rpg && rpg.holder === undefined && !foe && Math.hypot(rpg.x - p.x, rpg.z - p.z) < 40 && canReach(p, rpg.x, rpg.z, 1, flY(rpg))) return [rpg.x, rpg.z, flY(rpg)];
  if (!near) return patrolGoal(p, now);
  // 다쳤고 아무도 가까이 없으면: 누구에게도 안 보이는 먼 자리에서 회복
  if (!foe && aceHp(p) < (b.rest ? 95 : 55) && near.d > 13) {
    if (!b.rest || now > b.rest.until || foes.some((f) => aceExposed(f.t, b.rest.g[0], b.rest.g[1], b.rest.g[2] || 0))) {
      let best = null, bs = -Infinity;
      for (let k = 0; k < 20; k++) {
        const t = nav.tiles[Math.floor(Math.random() * nav.tiles.length)], d = Math.hypot(t.x - p.x, t.z - p.z); if (d > 40) continue;
        let m = 60; for (const f of foes) m = Math.min(m, Math.hypot(f.t.x - t.x, f.t.z - t.z)); if (m < 10) continue;
        const s = Math.min(30, m) - d * 0.7 - (foes.slice(0, 3).some((f) => aceExposed(f.t, t.x, t.z, flY(t))) ? 25 : 0);
        if (s > bs) { bs = s; best = [t.x, t.z, flY(t)]; }
      }
      b.rest = best ? { g: best, until: now + 2500 } : null;
    }
    if (b.rest) return b.rest.g;
  } else b.rest = null;
  // 사냥: 가깝고 약한 상대부터
  let best = near, bw = Infinity;
  for (const f of foes) { const w = f.d * (0.55 + 0.45 * Math.min(1, aceHp(f.t) / 100)) + (f.t.safeUntil > now ? 12 : 0) - (b.huntId === f.t.id ? 4 : 0); if (w < bw) { bw = w; best = f; } }
  b.huntId = best.t.id;
  return [best.t.x, best.t.z, flY(best.t)];
}
// 상대가 보고 있는 쪽은 피해서 가게 (뒤나 옆으로 돌아 들어감)
function aceSpots(p, L, g, foes, now) {
  const out = [];
  for (const f of foes.slice(0, 4)) {
    if (f.d > 45) continue;
    const t = f.t, ax = -Math.sin(t.yaw), az = -Math.cos(t.yaw);
    for (const [r, w] of [[5, 5], [12, 7], [21, 9]]) out.push({ x: t.x + ax * r, z: t.z + az * r, y: nav.multi ? flY(t) : undefined, r: w, w: 1.6 });
  }
  return out;
}

function aceThink(p, now, dt, L) {
  const b = p.b;
  if (p.hp <= 0 || p.out) { b.path = null; b.goal = null; b.target = null; b.foeId = null; b.mem = null; b.rest = null; b.duck = null; b.out = null; b.safe = null; b.post = null; b.amb = null; b.perch = null; b.hold = false; b.patrol = null; b.cover = null; b.dir = null; return; }
  const kind = botWeapon(p), speed = BULLET[kind], py = p.y || 0, eye = [p.x, ACE_EYE + py, p.z], sight = isBr() ? 90 : 130;
  // ---- 상대들: 누가 어디 있고, 누가 보이는지 ----
  const foes = [], seen = [];
  for (const t of players.values()) {
    if (t === p || !t.connected || t.hp <= 0 || t.benched || t.out || dummy(t) || !isEnemy(p, t)) continue;
    const d = dist3(t.x - p.x, t.z - p.z, (t.y || 0) - py), f = { t, d, at: d < sight ? acePoint(eye, t, aceHints(b, t.id)) : null };
    foes.push(f); if (f.at) seen.push(f);
    if (!isBr() || d < 60) b.known.set(t.id, { x: t.x, z: t.z, y: flY(t), t: now });
  }
  foes.sort((a, c) => a.d - c.d);
  // ---- 누구를 쏠지: 빨리 쓰러뜨릴 수 있는 상대 먼저 ----
  let foe = null, fw = Infinity;
  for (const f of seen) {
    const need = Math.ceil(aceHp(f.t) / aceDamage(kind, f.at.head)), off = Math.abs(angDiff(yawTo(p.x - f.t.x, p.z - f.t.z), f.t.yaw || 0));
    f.w = need + f.d * 0.04 + (f.t.safeUntil > now + 150 ? 8 : 0) - (off < 0.25 ? 0.8 : 0) - (carrying(f.t) ? 2 : 0) - (b.target === f.t.id ? 0.7 : 0);
    if (f.w < fw) { fw = f.w; foe = f; }
  }
  // 곧 되살아날 자리와, 방금 되살아나 아직 무적인 상대: 나는 못 맞히는데 그쪽은 나를 쏠 수 있음 → 무적이 풀릴 때까지 안 보이는 곳에
  const ghosts = [];
  for (const t of players.values()) {
    if (t === p || !t.connected || t.benched || t.out || dummy(t) || !isEnemy(p, t)) continue;
    if (t.hp > 0) { if (t.safeUntil > now + 120) ghosts.push({ x: t.x, z: t.z, y: t.y || 0 }); }
    else if (t.respawnAt && t.respawnAt - now < 1700) { const s = pickSpawn(t); ghosts.push({ x: s.x, z: s.z, y: s.y || 0 }); }
  }
  if (isBr() && kind !== 'snipe') { // 배틀로얄: 멀리 있는 저격총 앞에는 나가지 않고, 가까이 오거나 다른 데를 볼 때까지 숨어서 기다림
    const q = seen.find((f) => f.d > 30 && botWeapon(f.t) === 'snipe'); if (q) b.out = { t: q.t, until: now + 3500 };
    if (b.out && (now > b.out.until || b.out.t.hp <= 0 || b.safe || Math.hypot(b.out.t.x - p.x, b.out.t.z - p.z) < 26)) b.out = null;
    if (b.out) ghosts.push({ x: b.out.t.x, z: b.out.t.z, y: b.out.t.y || 0 });
  }
  const T = foe && foe.t, lure = ghosts.length > 0 && (isBr() || !(T && T.safeUntil <= now + 120));
  b.target = b.foeId = T ? T.id : null;
  const nr = foes[0]; b.mem = nr && (!isBr() || nr.d < 45) ? { x: nr.t.x, z: nr.t.z, y: flY(nr.t), t: now, vx: nr.t.vx || 0, vz: nr.t.vz || 0 } : null;
  if (p.inv) {
    if (p.inv.band > 0 && (p.hp <= 100 - BANDAGE_HEAL || (p.hp < 90 && p.inv.band >= CARRY_MAX)) && !foe) useItem(p, 'band');
    if (p.inv.invis > 0 && foe && foe.d < 40 && !(p.invisUntil > now)) useItem(p, 'invis');
  }
  // ---- 쏘기 ----
  const spot = T && speed < 1e6 ? aceWatch(p, T, speed, now) : null;
  const look = T || (nr && (nr.d < 30 || !(b.path && b.path.length)) ? nr.t : null) || (b.lure && ghosts.length ? ghosts.reduce((a, q) => (Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? q : a)) : null), way0 = b.path && b.path.length ? b.path[0] : null;
  const wantYaw = look ? yawTo(look.x - p.x, look.z - p.z) : way0 ? yawTo(way0[0] - p.x, way0[1] - p.z) : p.yaw;
  const turn = (look ? L.turn : 7) * dt;
  p.yaw += Math.max(-turn, Math.min(turn, angDiff(wantYaw, p.yaw)));
  const wantPitch = look ? Math.atan2((look.y || 0) - py + 1.3 - ACE_EYE, Math.max(1, Math.hypot(look.x - p.x, look.z - p.z))) : 0;
  p.pitch += Math.max(-turn, Math.min(turn, wantPitch - p.pitch));
  const range = kind === 'pistol' ? 60 : sight, flight = T ? foe.d / speed * 1000 : 0;
  if (T && foe.d < range && now >= b.fireAt && now + flight >= T.safeUntil && Math.abs(angDiff(yawTo(T.x - p.x, T.z - p.z), p.yaw)) < 0.25) {
    if (botShoot(p, T, L, now, aceAim(p, eye, T, foe.at, kind, spot))) {
      b.fireAt = (now - b.fireAt < 60 ? b.fireAt : now) + handMs(kind);
      if (kind === 'snipe' || kind === 'rpg') b.duckAt = now;
    } else b.fireAt = Math.max(b.fireAt, now + (p.reloadUntil > now ? 60 : 33));
  }
  // ---- 갈 곳 ----
  if (lure && !p.air && !carrying(p)) {
    if (now >= (b.lureAt || 0) || !b.lure) {
      b.lureAt = now + 130;
      const there = !!b.lure && goalD(p, b.lure) < 0.9;
      if (!b.lure || ghosts.some((q) => !aceHidden(q, b.lure[0], b.lure[1], b.lure[2] || 0))) {
        const th = ghosts.slice(0, 3); for (const q of ghosts.slice(0, 2)) for (const [a, c] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) th.push({ x: q.x + a, z: q.z + c, y: q.y, soft: 3 }); // (몇 걸음 옮겨도 안 보이면 더 좋음)
        b.lure = aceCover(p, th, 15); b.path = b.lure ? findPath(p.x, p.z, b.lure[0], b.lure[1], null, 0, flY(p), b.lure[2] || 0) || [b.lure] : null;
      } else if (there && now > (b.fidget || 0)) { // 숨은 채로 조금씩 자리를 옮김 (멍하니 서 있지 않게)
        b.fidget = now + 350 + Math.random() * 700;
        for (let k = 0; k < 12; k++) { const a = Math.random() * 6.2832, r = 0.45 + Math.random() * 1.6, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; if (aceFree(p, x, z) && straight(p.x, p.z, x, z, flY(p), flY(p)) && ghosts.every((q) => aceHidden(q, x, z, p.y || 0))) { b.lure = [x, z, flY(p)]; b.path = [b.lure]; break; } }
      } else if (!there && !(b.path && b.path.length)) b.path = findPath(p.x, p.z, b.lure[0], b.lure[1], null, 0, flY(p), b.lure[2] || 0) || [b.lure]; // 비키다가 밀려났으면 다시
    }
    if (b.lure) { b.goal = b.lure; b.hold = false; b.planAt = now + 60; if (goalD(p, b.lure) < 0.4) b.path = null; }
  } else b.lure = null;
  if (now >= b.planAt && pathsThisTick < PATHS_PER_TICK && !p.air) {
    b.planAt = now + 280 + Math.random() * 120; b.hold = false; b.roam = false;
    for (const t of nav.tiles) if (Math.abs(t.x - p.x) < 6 && Math.abs(t.z - p.z) < 6 && Math.abs(flY(t) - flY(p)) < 1.5) b.seen.set(t.id, now);
    const g = aceGoal(p, L, now, T, foes);
    b.goal = g;
    if (g && b.hold && goalD(p, g) < 1) b.path = null;
    else if (g) {
      b.path = goalD(p, g) < 0.6 ? null : findPath(p.x, p.z, g[0], g[1], T ? null : aceSpots(p, L, g, foes, now), T ? 0 : HUG, flY(p), g[2] || 0);
      if (b.path === null && goalD(p, g) > 2) { b.bad = { x: g[0], z: g[1], y: g[2] || 0, until: now + 4000 }; b.post = null; b.patrol = null; b.rest = null; b.safe = null; if (b.amb) leaveBush(b, now); }
    }
  }
  // ---- 움직이기 ----
  const ready = Math.max(0, b.fireAt - now, (p.reloadUntil || 0) - now, T && T.safeUntil > now ? T.safeUntil - now - flight : 0) / 1000; // 다음 발까지 (초)
  let way = pathDir(p, b);
  if (b.duckAt && now - b.duckAt < 40 && T) { // 저격총 · RPG: 쏘고 나서 바로 숨을 자리
    b.duckAt = 0; const g = aceCover(p, seen.map((f) => f.t), 5.5); b.duck = g ? { x: g[0], z: g[1], until: Math.min(b.fireAt - Math.hypot(g[0] - p.x, g[1] - p.z) / BOT_SPEED * 1000, now + DUCK_MAX_MS) } : null;
  }
  let duck = false;
  if (b.duck) { const dx = b.duck.x - p.x, dz = b.duck.z - p.z, l = Math.hypot(dx, dz); if (now > b.duck.until || !seen.length && l < 0.3) b.duck = l < 0.3 && now < b.duck.until ? b.duck : null; if (b.duck) { duck = true; way = l > 0.25 ? [dx / l, dz / l] : null; } }
  const m = aceMove(p, b, seen, foe, kind, now, way, ready, duck || !!b.lure);
  let mx = m[0], mz = m[1];
  if (!seen.length) { const [sx, sz] = sidestep(p); mx += sx; mz += sz; }
  const ml = Math.hypot(mx, mz), step = BOT_SPEED * (carrying(p) ? 0.85 : 1) * dt / Math.max(1, ml);
  b.moving = ml > 0.1;
  if (ml > 0.05) {
    const nx = p.x + mx * step, nz = p.z + mz * step, can = (x, z) => aceFree(p, x, z) || (nav.multi && floorStep(p, x, z));
    if (can(nx, nz)) { p.x = nx; p.z = nz; b.jam = 0; }
    else if (Math.abs(nx - p.x) > 0.02 && can(nx, p.z)) { p.x = nx; b.jam += 0.3; }
    else if (Math.abs(nz - p.z) > 0.02 && can(p.x, nz)) { p.z = nz; b.jam += 0.3; }
    else b.jam++;
    if (b.jam > 8 && !p.air) { // 끼었으면 가장 가까운 설 수 있는 자리로
      const c = nav.multi ? nodeAt(p.x, p.z, py) : nearestWalk(...cellOf(p.x, p.z)), q = c && (nav.multi ? [c.x, c.z] : cellPos(c[0], c[1])), l = q ? Math.hypot(q[0] - p.x, q[1] - p.z) : 0, k = Math.min(l, BOT_SPEED * dt) / (l || 1);
      if (l > 0.05 && (!nav.multi || Math.abs(c.y - py) < 1.3)) { p.x += (q[0] - p.x) * k; p.z += (q[1] - p.z) * k; } else b.jam = 0;
      b.path = null; b.planAt = Math.min(b.planAt, now + 60);
    }
  }
  if (nav.multi) settle(p, dt);
}
// 이번 박자에 움직일 방향 고르기: 16방향과 제자리를 조금 뒤까지 그려 보고, 맞을 위험이 가장 적은 쪽
function aceMove(p, b, seen, foe, kind, now, way, ready, duck) {
  const spd = BOT_SPEED * (carrying(p) ? 0.85 : 1), safe = p.safeUntil > now + 250;
  const bul = []; // 나를 스칠 수 있는 탄환
  for (const q of flying) {
    const s = players.get(q.key); if (!s || s === p || !canHurt(s, p)) continue;
    const rx = p.x - q.o[0], rz = p.z - q.o[2], al = rx * q.d[0] + rz * q.d[2], hit = q.t + al / q.v * 1000 - (s.ai ? 0 : ACE.lag);
    if (q.k === 'rpg') { if (q.len === undefined) q.len = aceRay(q.o, q.d, 120); const e = q.t + Math.min(q.len, Math.max(0, al)) / q.v * 1000 - (s.ai ? 0 : ACE.lag); if (e > now - 40) bul.push({ rpg: 1, x: q.o[0] + q.d[0] * Math.min(q.len, Math.max(0, al)), z: q.o[2] + q.d[2] * Math.min(q.len, Math.max(0, al)), dx: q.d[0], dz: q.d[2], at: e }); }
    else if (al > 0 && hit > now - 40 && Math.abs(rx * q.d[2] - rz * q.d[0]) < 3) bul.push({ x: q.o[0], z: q.o[2], dx: q.d[0], dz: q.d[2], at: hit });
  }
  if ((!seen.length || safe) && !bul.length) { b.dir = null; return b.hold || !way ? [0, 0] : way; }
  const th = seen.slice().sort((a, c) => a.d - c.d).slice(0, 4).map((f) => {
    const t = f.t, k = botWeapon(t), gap = Math.min(BR_SNIPE_MS, handMs(k)) || 200, next = Math.max((t.lastShot || 0) + gap, k === 'snipe' ? (t.snipeAt || 0) + snipeMs() : 0, t.reloadUntil || 0) - now;
    return { t, d: f.d, k, next, R: k === 'rpg' ? 2.7 : 0.85, dmg: Math.min(1.5, aceDamage(k, true) / Math.max(20, aceHp(p)) * (k === 'mg' ? 2.5 : 1)) };
  });
  const hide = duck || (ready > 0.22 && th.length > 0), F = foe && foe.t;
  let best = null, bs = Infinity;
  for (let c = -1; c < 16; c++) {
    const D = c < 0 ? [0, 0] : ACE_DIRS[c];
    let free = 0; if (c >= 0) { while (free < 2) { const s = free + (free < 0.3 ? 0.24 : 0.45); if (!aceFree(p, p.x + D[0] * s, p.z + D[1] * s)) break; free = s; } if (free < 0.2) continue; }
    const at = (tau) => { const l = Math.min(free, spd * tau); return [p.x + D[0] * l, p.z + D[1] * l]; };
    let cost = 0;
    for (const q of th) {
      for (let k = 0; k < 3; k++) {
        const tau = ACE_T[k], P = at(tau), yaw = q.t.yaw + (q.t.yr || 0) * tau * 0.7, ax = -Math.sin(yaw), az = -Math.cos(yaw), rx = P[0] - q.t.x, rz = P[1] - q.t.z, al = rx * ax + rz * az;
        if (al < 0) continue;
        const L = Math.abs(rx * az - rz * ax), can = q.next > tau * 1000 + 40 ? 0.15 : 1;
        cost += (q.t.ai ? 0.25 : 1) * q.dmg * can * Math.exp(-(L / q.R) * (L / q.R)) * (1 - k * 0.2);
      }
    }
    for (const q of bul) {
      const tau = Math.max(0, (q.at - now) / 1000); if (tau > 0.7) continue; const P = at(tau);
      if (q.rpg) { const e = Math.hypot(P[0] - q.x, P[1] - q.z); cost += e < 3.4 ? 3 * (1.3 - e / 3.4) : 0; }
      else { const L = Math.abs((P[0] - q.x) * q.dz - (P[1] - q.z) * q.dx); cost += 1.2 * Math.exp(-(L / 0.7) * (L / 0.7)); }
    }
    if (b.dir) { const dot = b.dir.x * D[0] + b.dir.z * D[1], age = (now - b.dir.t) / 1000; // 한번 정한 방향은 조금 유지 (너무 잘게 떨면 제자리에 선 것과 같음), 오래 같은 쪽으로만 가지는 않음
      cost += age < 0.12 ? (1 - dot) * 0.5 : (1 - dot) * 0.03 + Math.max(0, dot) * Math.min(0.5, Math.max(0, age - b.dir.max) * 1.6); }
    if (c < 0) cost += 0.35;
    if (F && !hide) { const P = at(0.28), d = Math.hypot(P[0] - F.x, P[1] - F.z); cost += (d < ACE.near ? (ACE.near - d) * 0.07 : d > ACE.far ? (d - ACE.far) * 0.05 : 0); }
    if (way && !b.hold) cost -= (D[0] * way[0] + D[1] * way[1]) * (duck ? 1.5 : ctf || siteOn() || isBr() ? 0.35 : 0.04);
    if (hide || F) { const P = at(0.2); let ex = 0; if (hide) { for (const q of th) if (aceExposed(q.t, P[0], P[1], p.y || 0)) ex += Math.min(1, q.dmg); cost += ex * 0.8; } else if (!aceExposed(F, P[0], P[1], p.y || 0)) cost += 0.35; }
    cost += Math.random() * 0.05;
    if (cost < bs) { bs = cost; best = D; }
  }
  if (!best) { b.dir = null; return way || [0, 0]; }
  if (!b.dir || b.dir.x * best[0] + b.dir.z * best[1] < 0.7) b.dir = { x: best[0], z: best[1], t: now, max: 0.25 + Math.random() * 0.45 };
  return best;
}

// ======================= AI 봇 (저격 · 일반 총) =======================
// 사람처럼 보고 겨누는 봇. 눈 · 손 · 머리는 public/snipebrain.js, 배운 신경망은 public/snipenet.js, 배우는 곳은 tools/ai. 저격전이 아닌 판에서는 as에 적힌 봇처럼 움직임
const aiSnipe = (p) => (weapon === 'sniper' ? !!(SNIPE_NET || aiExt) : weapon === 'normal' && !!(RIFLE_NET || aiExt)) && !isBr() && !(rpg && rpg.holder === p.id); // 지금 AI 봇답게 움직이는지 (RPG를 들면 as에 적힌 봇처럼)
let aiExt = false; // 학습장에서만 켬: 신경망 대신 밖에서 결정을 넣어 줌
// 깃발 뺏기에서 flagbrain.js의 머리를 쓰는지 (BOT_LEVELS의 flag. p.fnet은 견주어 볼 때 신경망을 바꿔 끼우는 자리: tools/ai/flagcheck.js)
const flagNet = (p) => (p.fnet !== undefined ? p.fnet : BOT_LEVELS[p.lvl || botLevel].flag ? FLAG_NET : null);
const siteNet = (p) => (p.snet !== undefined ? p.snet : BOT_LEVELS[p.lvl || botLevel].flag ? SITE_NET : null); // 거점 있는 팀전도 같은 식 (sitebrain.js)
const flagOn = (p) => (weapon === 'sniper' || aiExt) && (ctf ? !!FlagBrain : siteOn() && !!MAP.site && !!SiteBrain) && (aiExt && p.flagExt !== undefined ? p.flagExt : !!(ctf ? flagNet(p) : siteNet(p)));
const flagger = FlagBrain && FlagBrain.create({ players, isEnemy, ctf: flagView, net: (p) => flagNet(p) }), siter = SiteBrain && SiteBrain.create({ players, isEnemy, view: siteView, net: (p) => siteNet(p) });
const AI_GOAL = { wise: 1, bush: 0.2, loot: 16 }, AI_TEAM = [0, 0, 0, 0, 0];
function aiBush(p, now, foe) { // 개인전: 가끔 덤불에 숨어 기다림 (숨는 성격일수록 자주). 쏘고 나면 자리를 옮김
  const b = p.b, a = b.amb, K = p.sk || {}; if (a && (p.lastShot || 0) > a.from) a.shot = true; if (foe && !a) return null;
  AI_GOAL.bush = K.hide !== undefined ? K.hide : 0.06 + 0.26 * (1 - (K.aggr === undefined ? 0.5 : K.aggr)); const g = bushGoal(p, AI_GOAL, now); AI_GOAL.bush = 0.2; return g;
}
const AI_SHOT = { ...BOT_LEVELS.normal, fly: 1 }; // 일반 총의 탄환을 사람 것처럼 날려 보냄
const snipe = SnipeBrain && SnipeBrain.create({
  know: SNIPE_MAP,
  players, isEnemy, carrying, inBushS, bushBetween, onGround, floorY, rayBlocked, castWorld, settle, useItem, findPath, newBrain, snipeMs, flagOn, flag: { think: (p, now, o) => (ctf ? flagger : siter).think(p, now, o) },
  routeSpots: (p, L, g, now) => (p.b.sn && p.b.sn.fl ? p.b.lane || null : routeSpots(p, L, g, now)),
  get MAP() { return MAP; }, get nav() { return nav; }, get rayHit() { return rayHit; }, get bridgeOpen() { return bridgeOpen; }, get bridgeLeftMs() { return bridgeLeftMs; },
  grid: () => (pgridOf === MAP ? pgrid : physGrid()),
  wet: () => !!(MAP.holes || MAP.pools || MAP.river || MAP.canyon),
  busy: () => pathsThisTick >= PATHS_PER_TICK && !aiExt,
  // 어디로 갈지: 가까운 아이템 → 거점 · 깃발(다른 봇과 같은 목표) → 돌아다니기
  goal: (p, now, foe) => (ctf ? (p.b.sn && p.b.sn.fl ? flagGoal(p, now) : ctfGoal(p, AI_GOAL, now, foe)) : siteOn() && MAP.site ? (p.b.sn && p.b.sn.fl ? siteTact(p, now) : (!foe && nearItem(p, now, 9)) || siteGoal(p, AI_GOAL, now, foe)) : (!foe && nearItem(p, now, 16)) || aiBush(p, now, foe) || patrolGoal(p, now)),
  team: (p) => { AI_TEAM[0] = teamish() ? 1 : 0; AI_TEAM[1] = siteOn() && MAP.site ? 1 : 0; AI_TEAM[2] = ctf ? 1 : 0; AI_TEAM[3] = carrying(p) ? 1 : 0; AI_TEAM[4] = AI_TEAM[1] && inSite(p) ? 1 : 0; return AI_TEAM; },
  stand: (p, x, z) => (nav.multi ? !bodyHit(x, z, p.y || 0, 0.41) : walkableAt(x, z, p.x, p.z)),
  shoot: (p, now, aim) => botShoot(p, null, AI_SHOT, now, aim),
  auto: () => weapon === 'normal', autoMs: HAND_MS.basic, ballSpeed: SPEED_BASIC, guessHp,
});

let botTurn = 0;
function botsTick(now, dt) {
  // 모든 사람의 속도 (미리 보고 쏘기용)
  for (const p of players.values()) {
    if (p.lx !== undefined) {
      const vx = (p.x - p.lx) / dt, vz = (p.z - p.lz) / dt;
      if (Math.hypot(vx, vz) < 20) { p.vx = (p.vx || 0) * 0.6 + vx * 0.4; p.vz = (p.vz || 0) * 0.6 + vz * 0.4; }
    }
    p.lx = p.x; p.lz = p.z;
    const tr = p.trail || (p.trail = []); if (tr.length && Math.hypot(tr[tr.length - 1][0] - p.x, tr[tr.length - 1][1] - p.z) > 3) tr.length = 0; tr.push([p.x, p.z]); if (tr.length > TRAIL_N) tr.shift();
  }
  if (!nav) return;
  pathsThisTick = 0;
  // 먼저 움직이는 봇이 늘 유리하지 않게, 박자마다 시작하는 차례를 바꿈
  const list = [...players.values()].filter((p) => p.ai && !p.benched && !p.out);
  botTurn++;
  aceOn = list.some((p) => BOT_LEVELS[p.lvl || botLevel].ace);
  if (aceOn) {
    flying = flying.filter((q) => now - q.t < 1500);
    for (const p of players.values()) { const y = p.ly === undefined ? 0 : angDiff(p.yaw || 0, p.ly) / dt; p.yr = (p.yr || 0) * 0.5 + Math.max(-12, Math.min(12, y)) * 0.5; p.ly = p.yaw || 0; } // 고개를 돌리는 빠르기
  }
  for (let k = 0; k < list.length; k++) {
    const p = list[(k + botTurn) % list.length], L = BOT_LEVELS[p.lvl || botLevel];
    if (L.ace) { if (!p.b) p.b = newBrain(p, now); if (!p.b.aceW) p.b.aceW = new Map(); aceThink(p, now, dt, L); } else if (L.nn && aiSnipe(p)) snipe.think(p, now, dt, aiExt ? null : weapon === 'normal' ? RIFLE_NET : (ctf && flagOn(p) && FLAG_FIGHT) || SNIPE_NET);
    else botThink(p, now, dt);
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
  if (!['ffa', 'team', 'ctf', 'br', 'train'].includes(m.mode) || !BOT_LEVELS[m.level] || !WEAPONS.includes(m.weapon)) return;
  const n = m.mode === 'train' ? 0 : Math.max(1, Math.min((m.mode === 'br' ? BR_MAX : MAX_PLAYERS) - 1, Number(m.n) || 3)); // 훈련장은 AI 봇 없이 표적만 (끝이 없어서 '나가기'로 끝냄)
  removeAiBots();
  mode = m.mode; botLevel = m.level; weapon = m.weapon;
  if (typeof m.map === 'string' && MAPS[m.map] && supports(m.map, mode)) mapSel[mode] = m.map;
  if (mode === 'team' && typeof m.site === 'boolean') settings.site = m.site; // 폰에서 고른 거점 켜기·끄기
  const gk = mode === 'ctf' ? 'ctfTarget' : mode === 'team' ? (settings.site ? 'target' : 'killTarget') : null; // 폰에서 고른 목표 점수
  if (gk && numValue(gk, m.goal) !== null) settings[gk] = numValue(gk, m.goal);
  const tk = mode === 'ffa' ? 'ffaSec' : mode === 'ctf' ? 'ctfSec' : null; // 폰에서 고른 한 판 시간
  if (tk && numValue(tk, m.sec) !== null) settings[tk] = numValue(tk, m.sec);
  if (typeof m.lite === 'boolean') settings.lite = m.lite; // 폰에서 고른 가벼운 그래픽
  if (mode !== 'ffa') { p.team = 'blue'; }
  for (let i = 0; i < n; i++) addAiBot(mode === 'ffa' || mode === 'br' ? 'blue' : smallerTeam());
  solo = true;
  console.log(mode === 'train' ? `  혼자 하기: ${p.name} 훈련장` : `  혼자 하기: ${p.name} + 봇 ${n} (${levelName(botLevel)})`);
  startGame();
}

let brSpawnOrder = null;
// 고른 맵의 길 찾기 표를 대기실에서 미리 만들어 둠 (여러 층 맵은 0.2~0.4초 걸려서, 시작할 때 만들면 그만큼 다들 기다림)
let navTimer = null;
function prepNav(id, wait = 400) {
  clearTimeout(navTimer);
  navTimer = setTimeout(() => {
    const m = Object.prototype.hasOwnProperty.call(MAPS, String(id)) ? MAPS[id] : null;
    if (phase !== 'lobby' || !m || navCache.has(m)) return;
    const was = [MAP, wgrid, nav, bridgeOpen];
    MAP = m; wgrid = null; bridgeOpen = true;
    try { buildNav(); } finally { [MAP, wgrid, nav, bridgeOpen] = was; }
  }, wait);
}
function startGame() {
  removeBots();
  if (mode !== 'br') { zone = null; for (const p of players.values()) { p.out = false; p.gun = null; } }
  // 한참 전에 연결이 끊긴 사람은 새 판에 데려가지 않음 ("한 판 더"를 눌러도 없는 사람이 계속 남지 않게)
  for (const p of [...players.values()]) if (!p.connected && Date.now() - (p.lostAt || 0) > DROP_AFTER_MS) removePlayer(p);
  phase = 'game';
  MAP = MAPS[mapKey()];
  endsAt = Date.now() + (mode === 'ctf' ? settings.ctfSec : mode === 'br' ? 3600 : settings.ffaSec) * 1000;
  ctf = mode === 'ctf' ? newCtf() : null;
  teamScore = { blue: 0, red: 0 };
  siteState = 0; siteTickAt = Date.now() + 1000;
  winner = null; mvp = null;
  items = []; nextItemAt = Date.now() + ITEM_EVERY_MS;
  gameStartAt = Date.now(); rpgNextAt = 0; bridgeOpen = true;
  for (const pad of (MAP.pads ? MAP.pads.items : [])) pad.nextAt = 0;
  rpg = null; rpgSpawned = false;
  const used = {};
  wgrid = null; buildWorldGrid();
  buildNav();
  const roleN = { blue: 0, red: 0 };
  for (const p of players.values()) {
    if (p.ai) { // AI 봇: 훈련장에서는 쉬고, 깃발 뺏기에서는 공격·수비를 번갈아 맡음
      p.benched = mode === 'train';
      p.b = newBrain(p, Date.now());
      const nn = BOT_LEVELS[p.lvl || botLevel]; const R = (weapon === 'normal' && nn.skN) || nn.sk, sk = nn.nn ? R[0] + Math.random() * (R[1] - R[0]) : 0; p.sk = nn.nn && SnipeBrain ? SnipeBrain.persona(sk, Math.random(), Math.max(0.85, sk)) : null; // AI 봇: 판마다 솜씨와 성격이 조금씩 다름
      p.b.role = roleN[p.team]++ % 2 === 1 ? 'def' : 'att'; p.b.roleSet = true;
      if (p.benched) { p.hp = 0; continue; }
    }
    p.score = 0; p.kills = 0; p.deaths = 0; p.lastShot = 0; p.shotDue = 0; p.hs = 0; p.lastDelta = null;
    const key = teamish() ? p.team : mode === 'train' ? 'train' : 'all';
    const list = mode === 'br' ? brSpawnOrder || (brSpawnOrder = shuffled(MAP.spawns.all)) : MAP.spawns[key];
    const n = used[key] = (used[key] || 0) + 1;
    const s = list[(n - 1) % list.length];
    // 같은 지점을 두 번째로 쓰는 사람은 살짝 옆에서 시작
    const extra = Math.floor((n - 1) / list.length) * 1.6;
    placeAt(p, { x: s.x - Math.sign(s.x) * extra, z: s.z, y: s.y });
  }
  brSpawnOrder = null;
  if (mode === 'train') addBots();
  if (mode === 'br') brStart(Date.now());
  if (ctf && [...players.values()].some((p) => p.ai && aiSnipe(p) && flagOn(p))) for (const t of ['blue', 'red']) { flagNooks('base', t); flagNooks('mid', t); } // AI 고수가 지킬 자리를 미리 찾아 둠 (맵마다 한 번, 0.1초 안쪽. 판 중간에 멈칫하지 않게)
  console.log(mode === 'br' ? '배틀로얄 시작' : mode === 'team' ? '팀전 시작' : mode === 'ctf' ? '깃발 뺏기 시작' : mode === 'train' ? '훈련장 시작' : '개인전 시작');
  broadcast();
}

function endGame(who) {
  phase = 'result';
  winner = who;
  const all = [...players.values()];
  const pool = teamish() ? all.filter((p) => p.team === who) : all;
  const top = (pool.length ? pool : all).slice().sort((a, b) => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths)[0];
  mvp = top ? top.id : null;
  if (isBr()) { mvp = who; for (const p of all) if (!p.out && !p.benched && !dummy(p)) p.place = p.place || 1; } // 배틀로얄: 살아남은 사람이 우승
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
  if (target.ai && target.b) { const g = target.b.graves; g.push({ x: target.x, z: target.z, y: target.y || 0, t: now }); if (g.length > 2) g.shift(); } // 쓰러진 자리를 기억 (다음엔 다른 길로)
  target.deaths++;
  target.respawnAt = now + (dummy(target) ? BOT_RESPAWN_MS : RESPAWN_MS);
  if (rpg && rpg.holder === target.id) { rpg = null; sendAll({ t: 'item', k: 'rpg', ev: 'gone', by: target.id }); }
  if (ctf && carrying(target)) { target.wasCarrier = true; dropFlagOf(target); } else target.wasCarrier = false;
  if (isBr() && !dummy(target)) brEliminate(target, now);
}

// RPG를 든 사람이 나가면(연결 끊김·나가기·내보내기) 그 자리에 내려놓음. 설 수 없는 자리면 원래 나오던 자리로.
function dropRpgOf(p) {
  if (!rpg || rpg.holder !== p.id) return;
  const at = solidGround(p.x, p.z) ? { x: p.x, z: p.z, y: floorUnder(p) } : (mode === 'train' && MAP.pads ? MAP.pads.rpg : MAP.rpgAt || { x: 0, z: 3.5 });
  rpg = { x: at.x, z: at.z, y: at.y || 0, ammo: rpg.ammo };
  console.log(`  ${p.name}의 RPG가 바닥에 떨어짐`);
}

// 맞힌 사람에게 데미지를 주고 점수 처리. 결과: { dmg, kill }
function damage(p, target, amount, now) {
  if (now < target.safeUntil) return { dmg: false, kill: false };
  const absorbed = Math.min(target.shield || 0, amount); // 보호막이 먼저 깎임
  target.shield = (target.shield || 0) - absorbed;
  target.hp = Math.max(0, target.hp - (amount - absorbed));
  if (p.ai && p.b && p !== target) botDealt(p, target, amount - absorbed, now);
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
  if (MAP.floors && nav && nav.multi) { // 여러 층 맵: 걸어서 갈 수 있는 자리 중 아무 데나 (층마다 고르게: 1층이 가장 넓어서 그냥 고르면 거의 1층에만 나옴)
    const y = MAP.floors[Math.floor(Math.random() * MAP.floors.length)], list = nav.nodes.filter((q) => Math.abs(q.y - y) < 0.05 && !bodyHit(q.x, q.z, q.y, 0.8) && !MAP.bushes.some((b) => y < 1 && Math.hypot(q.x - b.x, q.z - b.z) < b.r + 0.6));
    const q = list[Math.floor(Math.random() * list.length)];
    return q ? { x: Math.round(q.x * 100) / 100, z: Math.round(q.z * 100) / 100, y: q.y } : null;
  }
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
// ======================= 배틀로얄 =======================
// 개인전 · 목숨 하나 · 줄어드는 자기장 · 맵에서 무기·아이템을 주워 씀 · 체력은 붕대로만 회복
const BR_MAX = 10;                 // 배틀로얄 최대 인원 (사람 + 봇)
const PISTOL_DMG = 10, PISTOL_MAG = 12, PISTOL_RELOAD_MS = 1500, PISTOL_MIN_MS = 230; // 권총: 헤드샷 15
const RIFLE_MAG = 20, RIFLE_RELOAD_MS = 1800;   // 일반 총: 일반전 총과 같고 20발마다 장전
const BR_SNIPE_DMG = 80, BR_SNIPE_HS = 150, BR_SNIPE_SHOTS = 10; // 저격총: 10발 쓰면 사라짐
const BANDAGE_HEAL = 50;           // 붕대 회복량
const CARRY_MAX = 2;               // 투명 물약·붕대 최대 소지 수
const GUN_CODE = { pistol: 0, rifle: 1, sniper: 2, mg: 3, rpg: 4 };
const GUN_LABEL = { pistol: '권총', rifle: '일반 총', sniper: '저격총', mg: '머신건', rpg: 'RPG' };
Object.assign(ITEM_CODE, { rifle: 3, sniper: 4, mgun: 5, rpgun: 6, band: 7 });
const WEAPON_ITEM = { rifle: 'rifle', sniper: 'sniper', mgun: 'mg', rpgun: 'rpg' }; // 아이템 이름 → 총
const LOOT_TABLE = [['rifle', 26], ['band', 24], ['shield', 15], ['invis', 12], ['mgun', 9], ['sniper', 6], ['rpgun', 4], [null, 8]];
// 자기장: [기다림(초), 줄어드는 시간(초), 다음 반지름(m), 밖에 있으면 초당 데미지]
const ZONE_PHASES = [[60, 60, 115, 3], [45, 50, 60, 5], [40, 40, 28, 8], [30, 35, 9, 12], [20, 30, 0, 20]];
const SUPPLY_AT = [90, 210, 330];  // 보급품이 떨어지기 시작하는 시각(초)
const SUPPLY_FALL_MS = 10000;      // 떨어지는 데 걸리는 시간
const SUPPLY_ITEMS = ['sniper', 'rpgun', 'invis', 'invis', 'shield'];
const BR_SPEED = Number(process.env.PP_BR_SPEED) || 1; // 시험용: 자기장·보급품 시간을 빠르게
let zone = null, supplies = [], brStartAt = 0, brAliveN = 0, itemsVer = 0;
const isBr = () => mode === 'br';

function pickLoot() {
  const total = LOOT_TABLE.reduce((a, x) => a + x[1], 0);
  let r = Math.random() * total;
  for (const [k, w] of LOOT_TABLE) { if ((r -= w) < 0) return k; }
  return null;
}
function addItem(kind, x, z, y, extra) { items.push(Object.assign({ id: nextItemId++, kind, x, z, y: y || 0 }, extra || {})); itemsVer++; }
function gunMag(gun) { return gun === 'pistol' ? PISTOL_MAG : gun === 'rifle' ? RIFLE_MAG : gun === 'mg' ? MG_MAG : 0; }
function gunReloadMs(gun) { return gun === 'pistol' ? PISTOL_RELOAD_MS : gun === 'rifle' ? RIFLE_RELOAD_MS : MG_RELOAD_MS; }
function setGun(p, gun, ammo) {
  p.gun = gun; p.reloadUntil = 0; p.mag = gunMag(gun);
  p.gunAmmo = gun === 'sniper' ? (ammo || BR_SNIPE_SHOTS) : gun === 'rpg' ? (ammo || RPG_SHOTS) : 0;
  sendInv(p);
}
function sendInv(p) {
  if (!p.ws) return;
  send(p.ws, { t: 'inv', invis: p.inv ? p.inv.invis : 0, band: p.inv ? p.inv.band : 0, gun: p.gun || null, ammo: p.gunAmmo || 0 });
}
// 투명 물약·붕대 쓰기 (모든 모드: 투명 물약은 들고 있다가 버튼으로)
function useItem(p, k) {
  if (!p || phase !== 'game' || p.hp <= 0 || !p.inv) return;
  const now = Date.now();
  if (k === 'invis' && p.inv.invis > 0 && !(p.invisUntil > now)) { p.inv.invis--; p.invisUntil = now + INVIS_MS; sendAll({ t: 'item', k: 'useinvis', by: p.id }); }
  else if (k === 'band' && p.inv.band > 0 && p.hp < MAX_HP) { p.inv.band--; p.hp = Math.min(MAX_HP, p.hp + BANDAGE_HEAL); sendAll({ t: 'item', k: 'useband', by: p.id }); }
  else return;
  sendInv(p);
}
// 무기 바꾸기: 발밑의 무기를 줍고 들고 있던 무기는 그 자리에 내려놓음
function swapGun(p, id) {
  if (!p || !isBr() || phase !== 'game' || p.hp <= 0) return;
  const q = items.find((it) => it.id === id && WEAPON_ITEM[it.kind]);
  if (!q || Math.hypot(p.x - q.x, p.z - q.z) > PICKUP_R + 0.6 || Math.abs((p.y || 0) - (q.y || 0)) > 1.3) return;
  items.splice(items.indexOf(q), 1);
  if (p.gun && p.gun !== 'pistol') {
    const back = Object.keys(WEAPON_ITEM).find((k) => WEAPON_ITEM[k] === p.gun);
    addItem(back, p.x + (Math.random() - 0.5) * 0.6, p.z + (Math.random() - 0.5) * 0.6, p.y || 0, p.gunAmmo ? { ammo: p.gunAmmo } : null);
  }
  setGun(p, WEAPON_ITEM[q.kind], q.ammo);
  itemsVer++;
  sendAll({ t: 'item', k: q.kind, by: p.id });
}
// 배틀로얄 아이템 줍기 (itemTick에서 부름)
function brPickup(p, q, now) {
  if (Math.abs((p.y || 0) - (q.y || 0)) > 1.3) return false;
  if (WEAPON_ITEM[q.kind]) { // 무기: 권총만 있으면 바로 줍고, 아니면 '교체' 버튼으로
    if (p.gun && p.gun !== 'pistol') return false;
    setGun(p, WEAPON_ITEM[q.kind], q.ammo);
    return true;
  }
  if (q.kind === 'band') { if (p.inv.band >= CARRY_MAX) return false; p.inv.band++; sendInv(p); return true; }
  return null; // 보호막·투명 물약은 공통 규칙
}

// ---------- 자기장 ----------
function zoneAt(now) { // 지금의 원 (줄어드는 중이면 중간 크기)
  const t = (now - brStartAt) / 1000 * BR_SPEED;
  const z = zone;
  let tt = t;
  for (let i = 0; i < z.plan.length; i++) {
    const ph = z.plan[i];
    if (tt < ph.wait) return { cx: ph.from.x, cz: ph.from.z, r: ph.from.r, next: ph.to, left: ph.wait - tt, shrink: false, dmg: ph.dmg, i };
    tt -= ph.wait;
    if (tt < ph.shrink) {
      const k = tt / ph.shrink;
      return { cx: ph.from.x + (ph.to.x - ph.from.x) * k, cz: ph.from.z + (ph.to.z - ph.from.z) * k, r: ph.from.r + (ph.to.r - ph.from.r) * k, next: ph.to, left: ph.shrink - tt, shrink: true, dmg: ph.dmg, i };
    }
    tt -= ph.shrink;
  }
  const last = z.plan[z.plan.length - 1];
  return { cx: last.to.x, cz: last.to.z, r: last.to.r, next: last.to, left: 0, shrink: false, dmg: last.dmg, i: z.plan.length };
}
function planZone() {
  let cur = { x: 0, z: 0, r: Math.hypot(MAP.w, MAP.d) / 2 + 2 };
  const plan = [];
  for (const [wait, shrink, r, dmg] of ZONE_PHASES) {
    let to = null;
    for (let tries = 0; tries < 60 && !to; tries++) { // 다음 원은 지금 원 안쪽, 땅 위 (강 한가운데 X)
      const room = Math.max(0, Math.min(cur.r - r, 1e9)), a = Math.random() * Math.PI * 2, d = Math.random() * room * 0.8;
      const x = cur.x + Math.cos(a) * d, z = cur.z + Math.sin(a) * d;
      if (Math.abs(x) > MAP.w / 2 - r - 4 || Math.abs(z) > MAP.d / 2 - r - 4) continue;
      if (r < 30 && !onGround(x, z)) continue;
      to = { x, z, r };
    }
    if (!to) to = { x: cur.x, z: cur.z, r };
    plan.push({ wait, shrink, from: cur, to, dmg });
    cur = to;
  }
  return { plan, tickAt: 0 };
}

// ---------- 시작 · 탈락 · 끝 ----------
function brStart(now) {
  brStartAt = now; zone = planZone(); supplies = [];
  items = []; itemsVer++;
  for (const l of MAP.br.loot) { const k = pickLoot(); if (k) addItem(k, l.x, l.z, l.y); }
  for (const p of players.values()) {
    if (p.benched || dummy(p)) continue;
    p.out = false; p.place = 0; p.inv = { invis: 0, band: 0 };
    setGun(p, 'pistol');
  }
  brAliveN = [...players.values()].filter((p) => !p.benched && !dummy(p)).length;
}
function brEliminate(p, now) {
  if (p.out) return;
  p.out = true; p.respawnAt = 0;
  p.place = brAliveN; brAliveN--;
  // 가진 것은 그 자리에 떨어뜨림 (무기·붕대·투명 물약)
  if (p.gun && p.gun !== 'pistol') { const back = Object.keys(WEAPON_ITEM).find((k) => WEAPON_ITEM[k] === p.gun); addItem(back, p.x, p.z, p.y || 0, p.gunAmmo ? { ammo: p.gunAmmo } : null); }
  for (let i = 0; i < (p.inv ? p.inv.band : 0); i++) addItem('band', p.x + 0.7 * (i + 1), p.z, p.y || 0);
  for (let i = 0; i < (p.inv ? p.inv.invis : 0); i++) addItem('invis', p.x, p.z + 0.7 * (i + 1), p.y || 0);
  p.inv = { invis: 0, band: 0 }; p.gun = null;
  sendAll({ t: 'out', id: p.id, place: p.place, left: brAliveN });
  console.log(`  ${p.name} 탈락 (${p.place}위, 남은 ${brAliveN}명)`);
  const alive = [...players.values()].filter((q) => !q.benched && !dummy(q) && !q.out);
  if (alive.length <= 1) setTimeout(() => { if (phase === 'game' && isBr()) { if (alive[0]) alive[0].place = 1; endGame(alive[0] ? alive[0].id : null); } }, 1200);
}
function brTick(now) {
  const z = zoneAt(now);
  // 자기장 밖이면 1초마다 데미지 (보호막 무시)
  if (now >= zone.tickAt) {
    zone.tickAt = now + 1000;
    for (const p of players.values()) {
      if (p.out || p.hp <= 0 || p.benched || dummy(p)) continue;
      if (Math.hypot(p.x - z.cx, p.z - z.cz) > z.r) {
        p.hp = Math.max(0, p.hp - z.dmg);
        if (p.hp <= 0) { kill(p, now); sendAll({ t: 'zonek', id: p.id }); console.log(`  ${p.name} 자기장에 쓰러짐`); broadcast(); }
      }
    }
  }
  // 보급품
  const t = (now - brStartAt) / 1000 * BR_SPEED;
  for (const at of SUPPLY_AT) {
    if (t >= at && !supplies.some((s) => s.at === at)) {
      const nx = z.next.x, nz = z.next.z, nr = Math.max(6, z.next.r - 4);
      const cands = MAP.br.supply.filter((s) => Math.hypot(s.x - nx, s.z - nz) < nr);
      let spot = cands.length ? cands[Math.floor(Math.random() * cands.length)] : null;
      for (let k = 0; k < 40 && !spot; k++) { const a = Math.random() * 6.283, d = Math.random() * nr; const x = nx + Math.cos(a) * d, zz = nz + Math.sin(a) * d; if (solidGround(x, zz)) spot = { x, z: zz }; }
      if (!spot) spot = { x: nx, z: nz };
      supplies.push({ at, x: spot.x, z: spot.z, landAt: now + SUPPLY_FALL_MS, landed: false });
      sendAll({ t: 'sup', ev: 'drop', x: spot.x, z: spot.z, ms: SUPPLY_FALL_MS });
      console.log('  보급품 떨어지는 중');
    }
  }
  for (const s of supplies) if (!s.landed && now >= s.landAt) {
    s.landed = true;
    SUPPLY_ITEMS.forEach((k, i) => { const a = i / SUPPLY_ITEMS.length * Math.PI * 2; addItem(k, s.x + Math.cos(a) * 1.4, s.z + Math.sin(a) * 1.4, 0); });
    sendAll({ t: 'sup', ev: 'land', x: s.x, z: s.z });
  }
  return z;
}


// 훈련장: 정해진 자리에 보호막·투명·RPG가 계속 다시 생김 (설정과 무관)
function padTick(now) {
  for (const pad of MAP.pads.items) {
    if (!ITEM_CODE.hasOwnProperty(pad.kind)) continue; // 머신건 자리는 더 이상 쓰지 않음
    if (items.some((q) => q.pad === pad)) continue;
    if (!pad.nextAt) pad.nextAt = now + (now - gameStartAt < 1000 ? 0 : PAD_RESPAWN_MS);
    if (now >= pad.nextAt) { items.push({ id: nextItemId++, kind: pad.kind, x: pad.x, z: pad.z, pad }); pad.nextAt = 0; itemsVer++; }
  }
  if (!rpg && weapon !== 'rpg') {
    if (!rpgNextAt) rpgNextAt = now + (now - gameStartAt < 1000 ? 0 : PAD_RESPAWN_MS);
    if (now >= rpgNextAt) { rpg = { x: MAP.pads.rpg.x, z: MAP.pads.rpg.z }; rpgNextAt = 0; }
  }
}

function itemTick(now) {
  if (mode === 'train') padTick(now);
  else if (isBr()) { /* 배틀로얄: 처음 깔린 것과 보급품만 */ }
  else if (now >= nextItemAt) {
    nextItemAt = now + ITEM_EVERY_MS;
    const kinds = ['shield', 'invis'].filter((k) => settings[k]);
    if (kinds.length && items.length < ITEM_MAX) {
      const s = randomSpot();
      if (s) { items.push({ id: nextItemId++, kind: kinds[Math.floor(Math.random() * kinds.length)], x: s.x, z: s.z, y: s.y || 0 }); itemsVer++; }
    }
  }
  const rpgReady = isBr() ? false : mode === 'team' ? Math.max(teamScore.blue, teamScore.red) >= teamRpgAt() : mode === 'ctf' && Math.max(ctf.score.blue, ctf.score.red) >= ctfRpgAt();
  if (rpgReady && settings.rpg && weapon !== 'rpg' && !rpgSpawned) {
    rpgSpawned = true;
    const at = MAP.rpgAt || { x: 0, z: 3.5 }; // 맵마다 정해 둔 자리 (거점 안. 다른 곳이면 그 맵의 rpgName이 화면에 나오는 이름)
    rpg = { x: at.x, z: at.z, y: at.y || 0 };
    sendAll({ t: 'item', k: 'rpg', ev: 'spawn' });
    console.log('  RPG 등장');
  }
  for (const p of players.values()) {
    if (!p.connected || p.hp <= 0 || dummy(p) || p.benched) continue;
    for (let i = items.length - 1; i >= 0; i--) {
      const q = items[i];
      if (Math.hypot(p.x - q.x, p.z - q.z) >= PICKUP_R || !sameFloor(p.y, q.y)) continue;
      if (!p.inv) p.inv = { invis: 0, band: 0 };
      const br = isBr() ? brPickup(p, q, now) : null;
      if (br === false) continue;
      // 보호막은 바로 씀 (이미 꽉 차면 남겨 둠). 투명 물약은 들고 다니다가 버튼으로 (최대 2개)
      if (br === true) { /* 배틀로얄 무기·붕대 */ }
      else if (q.kind === 'shield' && (p.shield || 0) < SHIELD_HP) p.shield = SHIELD_HP;
      else if (q.kind === 'invis' && p.inv.invis < CARRY_MAX) { p.inv.invis++; sendInv(p); }
      else continue;
      items.splice(i, 1); itemsVer++;
      sendAll({ t: 'item', k: q.kind, by: p.id });
    }
    if (rpg && rpg.holder === undefined && Math.hypot(p.x - rpg.x, p.z - rpg.z) < PICKUP_R && sameFloor(p.y, rpg.y)) {
      rpg = { holder: p.id, ammo: rpg.ammo || RPG_SHOTS }; // 떨어진 RPG는 남은 탄 그대로
      if (weapon === 'sniper' && settings.snipeMs > BR_SNIPE_MS) { p.shotDue = Math.min(p.shotDue || 0, now + RPG_MIN_MS); if (p.b) p.b.fireAt = Math.min(p.b.fireAt, now + HAND_MS.rpg); } // 저격총의 긴 쿨타임은 주운 RPG까지 묶지 않음 (폰도 같음)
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
  return Array.isArray(a) && a.length === 3 && a.every((v) => Number.isFinite(v) && Math.abs(v) < 400);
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
  for (const p of players.values()) if (p !== except && p.ws) { if (phase === 'game') later(p.ws, data); else out(p.ws, data); }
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
  if (isBr()) { // 배틀로얄: 들고 있는 총만 (권총 / 일반 총 / 머신건 / RPG)
    const want = { pistol: 'pistol', basic: 'rifle', mg: 'mg', rpg: 'rpg' }[k];
    if (!want || p.gun !== want) return;
    if (want === 'rpg') { if (!(p.gunAmmo > 0)) return; p.gunAmmo--; if (p.gunAmmo <= 0) setGun(p, 'pistol'); else sendInv(p); minMs = RPG_MIN_MS; }
    else {
      if (p.reloadUntil && now < p.reloadUntil - RELOAD_SLACK_MS) return;
      if (p.reloadUntil) refill(p);
      if (!(p.mag > 0)) return;
      p.mag--;
      if (p.mag <= 0) p.reloadUntil = now + gunReloadMs(want);
      minMs = want === 'pistol' ? PISTOL_MIN_MS : want === 'mg' ? MG_MIN_MS : SHOT_MIN_MS;
    }
  } else if (k === 'rpg') {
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
  if (aceOn) { if (flying.length > 80) flying = flying.filter((q) => now - q.t < 1500); flying.push({ key: p.key, k, o: m.o, d: m.d, t: now, v: BULLET[k] }); } // 불가능 봇이 보고 비킴
  const fired = { t: 'fire', id: p.id, pid: m.pid, k, o: m.o, d: m.d };
  sendPlayers(fired, p);
  sendHosts(fired); // 큰 화면 3D 중계에서 날아가는 탄환을 그림 (같은 컴퓨터라 와이파이 부담 없음)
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
  if (!validTarget(p, target) || !wasNear(target, m.e[0], m.e[2], HIT_SLACK, rewindFor(m.vt))) {
    if (out.n) sendHosts(out); // 벽·바닥에 맞은 자국은 메인 화면 지도에만 필요
    return;
  }
  out.hit = target.id;
  const head = m.hs === true;
  const base = rec.k === 'mg' ? MG_DAMAGE : rec.k === 'pistol' ? PISTOL_DMG : DAMAGE;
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
  const rew = rewindFor(m.vt);
  const near = (t) => wasNear(t, m.e[0], m.e[2], RPG_RADIUS + RPG_SLACK, rew); // 최근에 폭발 반경 근처에 있었던 사람만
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
  if (!p || phase !== 'game' || p.hp <= 0 || (isBr() ? p.gun !== 'sniper' || !(p.gunAmmo > 0) : weapon !== 'sniper')) return;
  if (!isVec(m.o) || !isVec(m.e)) return;
  const now = Date.now();
  if (!shotReady(p, now)) return;
  shotUsed(p, now, snipeMinMs());
  p.lastShot = p.snipeAt = now;
  if (isBr()) { p.gunAmmo--; if (p.gunAmmo <= 0) setGun(p, 'pistol'); else sendInv(p); }
  const out = { t: 'shot', id: p.id, o: m.o, e: m.e, n: isVec(m.n) ? m.n : null, hit: null, dmg: false, kill: false, sn: true };
  if (!p.ai) botsHear(p, now);
  const target = Number.isInteger(m.hit) ? findPlayer(m.hit) : null;
  if (validTarget(p, target) && wasNear(target, m.e[0], m.e[2], HIT_SLACK, rewindFor(m.vt))) {
    out.hit = target.id;
    const head = m.hs === true;
    const r = damage(p, target, isBr() ? (head ? BR_SNIPE_HS : BR_SNIPE_DMG) : Math.round(head ? SNIPE_DAMAGE * HEADSHOT_X : SNIPE_DAMAGE), now);
    if (r.dmg && head) { out.hs = true; if (!target.bot) p.hs = (p.hs || 0) + 1; }
    out.dmg = r.dmg; out.kill = r.kill; out.tk = !!r.tk;
  }
  sendAll(out);
  if (out.kill) { broadcast(); checkTeamWin(); }
}

function checkTeamWin() {
  if (mode !== 'team' || phase !== 'game') return;
  const target = teamTarget();
  if (teamScore.blue >= target || teamScore.red >= target) {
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
  if (hasMovingBridge()) {
    const cyc = (now - gameStartAt) % (BRIDGE_OPEN_MS + BRIDGE_CLOSED_MS);
    const open = cyc < BRIDGE_OPEN_MS;
    bridgeLeftMs = open ? BRIDGE_OPEN_MS - cyc : BRIDGE_OPEN_MS + BRIDGE_CLOSED_MS - cyc;
    if (open !== bridgeOpen) {
      bridgeOpen = open;
      if (!open) for (const p of players.values()) if (!dummy(p) && !p.benched && p.connected && p.hp > 0 && !onGround(p.x, p.z)) fallDeath(p);
    }
  } else bridgeOpen = true;
  if (siteOn()) { siteTick(now); if (phase !== 'game') return; }
  if (ctf) { ctfTick(now); if (phase !== 'game') return; }
  zoneNow = isBr() && zone ? brTick(now) : null;
  if (phase !== 'game') return;
  itemTick(now);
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
      p.posAt = performance.now(); remember(p, p.posAt);
      continue;
    }
    if (p.ai) { p.posAt = performance.now(); remember(p, p.posAt); } // 봇도 지나온 길을 남김 (사람이 봇을 맞힌 판정에 씀)
    if (p.hp <= 0 && p.respawnAt && now >= p.respawnAt) placeAt(p, pickSpawn(p));
    if (p.reloadUntil && now >= p.reloadUntil) refill(p);
    if (p.hp > 0 && p.hp < MAX_HP && p.regenAt && now >= p.regenAt && !isBr()) { // 배틀로얄은 붕대로만 회복
      p.hp = Math.min(MAX_HP, p.hp + REGEN_HP);
      p.regenAt = now + 1000;
    }
  }
  const msg = worldMsg(now, itemsDue(itHost, 1, now));
  // 폰들의 통신 상태를 메인 화면에 2초마다 (어느 폰의 와이파이가 느린지 보이게)
  if (now - netSentAt >= 2000) {
    netSentAt = now;
    msg.nq = [...players.values()].filter((p) => !p.bot && !p.ai && p.connected && p.nq && now - p.nq[3] < 6000).map((p) => [p.id, p.nq[0], p.nq[1], p.nq[2]]);
  }
  const data = JSON.stringify(msg);
  for (const ws of hosts) if (ws.readyState === 1) ws.send(data);
}

// 위치 소식 한 장: 지금 모두의 자리 · 체력과 맵 상태. 새것이 오면 옛것은 쓸모없으므로 폰에는 빠른 길로 감 (중간이 빠져도 다음 장에 다 들어 있음)
let zoneNow = null; // 자기장의 지금 모습 (배틀로얄, 박자마다 brTick이 돌려준 것)
function worldMsg(now, withItems) {
  const r = (v) => Math.round(v * 1000) / 1000;
  // tm: 이 소식을 만든 서버 시각(ms). 폰은 도착 시각 대신 이 값으로 움직임을 이어 그려서, 소식이 몰려 와도 끊기지 않음
  const tm = Math.round(performance.now());
  // 그 자리에 있던 것이 몇 ms 전인지 (탈락한 사람은 0). 폰은 tm에서 이만큼 뺀 시각에 그 자리를 놓고 이어 그림. 자르지 않음: 같은 위치는 몇 번을 실어 보내도 늘 같은 시각이어야 함
  const ageOf = (p) => (p.hp > 0 ? tm - Math.round(p.posAt || tm) : 0);
  const list = [];
  for (const p of players.values()) {
    if (p.benched) continue;
    if (dummy(p)) list.push([p.id, r(p.x), r(p.z), r(p.yaw), 0, p.hp, 0, 0, 0, 0, ageOf(p)]);
    else if (p.connected) list.push([p.id, r(p.x), r(p.z), r(p.yaw), r(p.pitch), p.hp, p.shield || 0, (p.invisUntil > now ? 1 : 0) | (now < p.safeUntil ? 2 : 0), p.mag || 0, p.reloadUntil > now ? 1 : 0, ageOf(p), r(p.y || 0), p.gun ? GUN_CODE[p.gun] : -1, p.life || 0]); // 8번째: 1 투명, 2 부활 직후 무적 · 11: 위치가 묵은 시간(ms) · 12: 높이 · 13: 배틀로얄 총 · 14: 몇 번째 목숨
  }
  const msg = { t: 'w', tm, p: list };
  if (withItems) msg.it = items.map((q) => (q.y ? [q.id, ITEM_CODE[q.kind], q.x, q.z, q.y] : [q.id, ITEM_CODE[q.kind], q.x, q.z]));
  const zn = zoneNow;
  if (zn) { // 자기장: 지금 원, 다음 원, 다음 변화까지 초, 줄어드는 중, 단계, 밖 데미지 · 생존 인원 · 보급품
    const r1 = (v) => Math.round(v * 10) / 10;
    msg.zn = [r1(zn.cx), r1(zn.cz), r1(zn.r), r1(zn.next.x), r1(zn.next.z), r1(zn.next.r), Math.ceil(zn.left), zn.shrink ? 1 : 0, zn.i, zn.dmg];
    msg.al = brAliveN;
    msg.sp = supplies.map((q) => [r1(q.x), r1(q.z), q.landed ? 0 : Math.ceil((q.landAt - now) / 1000)]);
  }
  if (rpg) msg.rg = rpg.holder !== undefined ? [1, rpg.holder, rpg.ammo] : [0, rpg.x, rpg.z, rpg.y || 0];
  if (hasMovingBridge()) msg.br = [bridgeOpen ? 1 : 0, bridgeLeftMs];
  if (mode === 'team') { msg.ts = [teamScore.blue, teamScore.red]; msg.site = siteOn() ? siteState : -1; } // -1: 거점 없는 팀전
  else if (mode === 'ffa') msg.left = Math.ceil((endsAt - now) / 1000);
  if (ctf) {
    const r1 = (v) => Math.round(v * 100) / 100;
    const st = { base: 0, carried: 1, dropped: 2 };
    msg.cf = ['blue', 'red'].map((t) => { const f = ctf.flags[t]; return [st[f.state], r1(f.x), r1(f.z), f.holder || 0, f.state === 'dropped' ? Math.max(0, Math.ceil((FLAG_RETURN_MS - (now - f.dropAt)) / 1000)) : 0, r1(f.y)]; }); // 6번째: 깃발 높이
    msg.cs = [ctf.score.blue, ctf.score.red];
    msg.left = ctf.sudden ? -1 : Math.max(0, Math.ceil((endsAt - now) / 1000));
  }
  return msg;
}
// 아이템 목록은 바뀌었을 때(+0.5초마다 한 번)만 실음 — 배틀로얄은 아이템이 100개가 넘어서 매번 보내면 데이터가 몇 배로 늘어남. 메인 화면과 폰은 보내는 박자가 달라 따로 셈
const itHost = { ver: -1, at: 0, left: 0 }, itPhone = { ver: -1, at: 0, left: 0 };
function itemsDue(o, again, now) {
  if (o.ver !== itemsVer) { o.ver = itemsVer; o.left = again; }
  if (o.left <= 0 && now - o.at <= 500) return false;
  o.left--; o.at = now; return true;
}
function sendWorld() {
  const now = Date.now(), data = JSON.stringify(worldMsg(now, itemsDue(itPhone, ITEMS_AGAIN, now)));
  for (const p of players.values()) if (p.ws) fast(p.ws, data);
}
// 폰으로 위치 소식을 보낼 때가 됐는지 (박자마다 부름). 간격이 박자와 같으면 바로, 더 길면(0.05초) 박자 사이의 정확한 때에 예약해서 보냄.
// 예전에는 박자에 맞춰서만 보내서 0.033초 · 0.066초가 번갈아 됐음 → 위치 다섯 개 중 하나는 못 실리고, 폰은 그만큼 더 과거를 그려야 했음
let wAt = 0, wTimer = null;
function worldTick() {
  if (phase !== 'game' || wTimer) return;
  const ms = netMs(), t = performance.now();
  if (ms <= TICK_MS) { wAt = 0; return sendWorld(); }
  if (wAt < t - ms || wAt > t + ms) wAt = t; // 처음이거나 서버가 오래 밀렸음 → 밀린 것을 몰아 보내지 않고 지금부터 다시
  const wait = wAt - t;
  if (wait >= TICK_MS) return; // 다음 박자에서
  const go = () => { wTimer = null; if (phase !== 'game') return; wAt = Math.max(wAt + ms, performance.now() + ms / 2); sendWorld(); }; // (조금 늦었으면 다음 것은 제때로 돌아가되, 두 장을 붙여 보내지는 않음)
  if (wait < 1) go(); else wTimer = setTimeout(go, wait);
}
let netSentAt = 0;
const PROF = !!process.env.PP_PROF; let profMax = 0, profSum = 0, profN = 0;
setInterval(() => {
  const t0 = performance.now(); tick();
  for (const p of players.values()) if (p.ws) flushQ(p.ws); // 모아 둔 사건 소식을 먼저 보내고 위치 소식
  worldTick(); const dt = performance.now() - t0;
  if (PROF) { profMax = Math.max(profMax, dt); profSum += dt; if (++profN >= 150) { console.log(`tick avg ${(profSum / profN).toFixed(2)}ms max ${profMax.toFixed(1)}ms`); profMax = profSum = profN = 0; } }
}, TICK_MS).unref();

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
    if (phase !== 'lobby' || !Object.prototype.hasOwnProperty.call(settings, m.k)) return;
    if (m.k === 'aceName') { if (typeof m.v === 'string') { settings.aceName = cleanName(m.v); broadcast(); } } // 맨 위 봇 단계 이름 (글자)
    else if (NUM_RANGE[m.k]) { const v = numValue(m.k, m.v); if (v !== null) { settings[m.k] = v; broadcast(); } } // 목표 점수 · 한 판 시간 (숫자)
    else if (typeof m.v === 'boolean') { settings[m.k] = m.v; broadcast(); } // 켜기·끄기
  } else if (m.t === 'map') {
    if (phase === 'lobby' && typeof m.map === 'string' && supports(m.map, mode)) { mapSel[mode] = m.map; broadcast(); prepNav(m.map); }
  } else if (m.t === 'mode') {
    if (phase === 'lobby' && ['ffa', 'team', 'ctf', 'train', 'br'].includes(m.mode)) {
      mode = m.mode;
      while (players.size > capacity() && aiBots().length) players.delete(aiBots().pop().key); // 배틀로얄이 아니면 6명까지
      broadcast(); prepNav(mapKey());
    }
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
  '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json',
};

// 글자 파일은 gzip으로 줄여 보내고(폰 한 대가 받는 양 1.9MB → 0.5MB), 폰은 받은 것을 갖고 있다가 다음에 열 때 '그대로인지'만 물어봄(ETag).
// no-cache = 늘 물어보고 쓰라는 뜻이라, 파일을 고치면 바로 새것이 나감
const zipped = new Map(); // 파일 → { tag, gz: 줄인 것(Promise) }
const ZIP = /^(text|application\/(json|manifest))|svg/;
function sendFile(req, res, file) {
  const no = () => { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); };
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) return no();
    const type = TYPES[path.extname(file)] || 'application/octet-stream', tag = '"' + st.size.toString(36) + '-' + Math.round(st.mtimeMs).toString(36) + '"';
    const head = { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: tag, Vary: 'Accept-Encoding' };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, head); return res.end(); }
    const plain = () => fs.readFile(file, (err, buf) => { if (err) return no(); res.writeHead(200, head); res.end(buf); });
    if (!ZIP.test(type) || !/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return plain();
    let z = zipped.get(file);
    if (!z && zipped.size >= 100) zipped.clear(); // (대소문자를 안 가리는 컴퓨터에서 이름을 이리저리 바꿔 불러도 끝없이 쌓이지 않게)
    if (!z || z.tag !== tag) zipped.set(file, z = { tag, gz: new Promise((ok, bad) => fs.readFile(file, (err, buf) => (err ? bad(err) : require('zlib').gzip(buf, (er, gz) => (er ? bad(er) : ok(gz)))))) });
    z.gz.then((gz) => { res.writeHead(200, Object.assign({ 'Content-Encoding': 'gzip' }, head)); res.end(gz); }, () => { zipped.delete(file); plain(); });
  });
}
let qrUrl = '', qrSvg = ''; // QR은 주소가 바뀔 때만 다시 만듦

const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
  catch { res.writeHead(400); return res.end(); }
  if (pathname.includes('\0')) { res.writeHead(400); return res.end(); } // 파일 이름에 널 문자가 있으면 서버가 죽음

  if (pathname === '/') return sendFile(req, res, path.join(PUBLIC_DIR, 'play.html'));
  if (pathname === '/host') {
    if (!isLocal(req.socket.remoteAddress)) {
      res.writeHead(302, { Location: '/' }); return res.end();
    }
    return sendFile(req, res, path.join(PUBLIC_DIR, 'host.html'));
  }
  if (pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (pathname === '/hub.js') { // 허브 연결 스크립트 (허브 없이 켰으면 window.HUB = null)
    res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-store' });
    if (!HUB_URL) return res.end('window.HUB = null;');
    let boot = ''; try { boot = fs.readFileSync(path.join(HUB_DIR || '', 'public', 'hubboot.js'), 'utf8'); } catch { /* 허브 파일을 못 찾음 */ }
    return res.end('window.HUB_CFG = ' + JSON.stringify({ port: HUB_PORT, game: process.env.HUB_GAME || 'paint' }) + ';\n' + (boot || 'window.HUB = null;'));
  }
  if (pathname === '/api/info') {
    res.writeHead(200, { 'Content-Type': TYPES['.json'], 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ url: joinUrl(), addresses: lanAddresses() }));
  }
  if (pathname === '/qr.svg') {
    const url = joinUrl();
    if (url !== qrUrl) { const qr = qrcode(0, 'M'); qr.addData(url); qr.make(); qrSvg = qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true }); qrUrl = url; }
    res.writeHead(200, { 'Content-Type': TYPES['.svg'], 'Cache-Control': 'no-store' });
    return res.end(qrSvg);
  }
  const file = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }
  sendFile(req, res, file);
});

// ---------- WebSocket ----------

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
wss.on('error', () => {}); // 포트가 이미 쓰이는 경우 등은 아래 server.on('error')에서 처리 (이 줄이 없으면 거기까지 가기 전에 꺼짐)

wss.on('connection', (ws, req) => {
  if (LINK) LINK.attach(ws, req); // 폰이 빠른 길로 보낸 것도 아래 'message'로 똑같이 들어옴 (맨 먼저 붙여야 함)
  ws.isAlive = true;
  ws.role = null;
  ws.player = null;
  ws.local = isLocal(req.socket.remoteAddress);
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('error', () => {});

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    if (Array.isArray(m)) { for (const x of m.slice(0, 40)) safe(x); return; } // 폰이 쏘기 · 맞힘 몇 개를 한 덩어리로 보냄
    safe(m);
  });
  function safe(m) { try { onWsMessage(ws, m); } catch (e) { console.error('메시지 처리 오류:', e && e.message); } } // 메시지 하나가 잘못돼도 서버는 계속
  function onWsMessage(ws, m) {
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
  }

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
prepNav(mapKey(), 1500);
