// Paintball Party — 폰 화면 (1인칭 3D)
// 이동, 시점, 발사(무한 탄창), RPG, 보호막·투명 아이템, 체력, 부활 — 개인전 / 팀전 공통
import * as THREE from './vendor/three.module.min.js';
import { makeSkinGun } from './gunskins.js';
import { makeCharacter, makeShadows } from './avatar.js';
import { poly } from './geocache.js'; // 나뭇잎 · 수풀에 쓰는 둥근 다면체
import * as Deco from './mapdeco.js'; // 꾸민 맵(벚꽃 정원)의 그림
import * as Roof from './roofdeco.js'; // 꾸민 맵(루프탑 라운지)의 그림
import * as Site from './sitedeco.js'; // 꾸민 맵(고층 공사장)의 그림
import * as School from './schooldeco.js'; // 꾸민 맵(3층 학교)의 그림
import * as Kmla from './kmladeco.js'; // 꾸민 맵(민사고)의 그림
import * as Minjok from './minjokdeco.js'; // 꾸민 맵(민족교육관 한옥)의 그림

// ----- 조작감 / 밸런스 숫자 -----
const SPEED = 7.0;          // 이동 속도 (m/s)
const LOOK_SENS = 0.0054;   // 시점 감도 (rad/px)
const PITCH_MAX = 1.25;
const STICK_R = 52;         // 조이스틱 최대 반경 (px)
const SEND_MS = 33;           // 내 위치를 서버에 알리는 간격 (초당 30회). 폰이 많으면 서버가 더 긴 간격을 알려 줌(net)
const sendMs = () => { const s = api && api.snap(); return Math.max(SEND_MS, Math.min(100, (s && Number(s.net)) || SEND_MS)); };
// 화면 선명도 자동 조절: 그리는 점의 개수를 제한하고, 초당 60장을 못 지키면 더 낮춤. 여유가 생기면 다시 올려 봄 (tuneQuality)
const MAX_PIXELS = 1.4e6;     // 한 번에 그리는 점 개수 상한 (폰 가로 화면 정도)
const Q_SLOW_MS = 19.4;       // 최근 1초의 평균 간격이 이보다 길면(약 52fps 미만) '느림' → 2초 이어지면 선명도를 낮춤
const Q_OK_MS = 17.6;         // 이보다 짧으면(약 57fps 이상) '여유 있음' → 한동안 이어지면 한 칸 올려 봄
const Q_DOWN = 0.12, Q_UP = 0.1; // 한 번에 낮추는 폭(많이 느리면 두 배) · 올려 보는 폭
const Q_UP_WAIT = 6, Q_UP_WAIT_MAX = 96; // 올려 보기 전에 여유가 이어져야 하는 시간(초). 올렸다가 느려져서 되돌릴 때마다 두 배로 길어짐
const Q_HOLD = 120, Q_HOLD_MAX = 600;    // 낮춰도 소용없던 폰(계산이 느리거나 절전 모드)은 이 시간(초) 동안 다시 낮추지 않음. 되풀이되면 두 배씩
const FIRE_CD = 0.192;      // 연사 간격 (초) — 초당 약 5.2발
const RESPAWN_SEC = 5;
const BALL_SPEED = 165;     // 기본 총 탄환 속도 (m/s) — 실제로 날아가서 맞음
const MG_SPEED = 132;       // 머신건 탄환 속도 (기본 총의 0.8배)
const MG_MAG = 50, MG_RELOAD = 2.0;   // 머신건전: 탄창, 장전 시간(초)
const RPG_MAG = 5, RPG_RELOAD = 2.5;  // RPG전: 탄창, 장전 시간(초)
const PC_SENS = 0.0022;     // 컴퓨터 마우스 시점 감도 (rad/px)
const MG_CD = 0.07;         // 머신건 연사 간격 (초) — 초당 약 14발
const MG_SPREAD = 0.014;    // 머신건 탄 퍼짐 (rad)
const RANGE = 140;
const TEAM_COLOR = { blue: '#2f8bff', red: '#ff4a4a' };
const SITE_COLOR = ['#ffd84a', TEAM_COLOR.blue, TEAM_COLOR.red, '#ffffff']; // 비어 있음, 블루, 레드, 교전
const SITE_TEXT = ['거점 비어 있음', '블루 점령 중', '레드 점령 중', '교전 중'];
const HIT_R = 0.5625, HIT_H = 1.75; // 플레이어 피격 범위 (가로 반지름, 키)
const HEAD_Y = 1.2;          // 이 높이보다 위를 맞히면 헤드샷 (머리)
const SNIPE_CD = 1.1;        // 저격총: 발사 간격 (초). 저격전에서는 큰 화면 ⚙ 설정(settings.snipeMs)이 정한 값을 씀 → snipeCd
const SCOPE_FOV = 24;        // 저격전: 조준경 확대 시야각 (기본 60)
const KILLCAM_BACK = 2.8;    // 킬캠: 상대 뒤로 떨어지는 거리
const RPG_CD = 0.85;        // RPG 연사 간격 (초)
const RPG_SPEED = 55;       // 로켓 속도 (m/s) — 실제로 날아가서 터짐, 보고 피할 수 있음
const RPG_RADIUS = 2.5;     // 폭발 반경 (m)
const MAX_SPLATS = 120;
const SPLAT_SEC = 3;        // 물감 자국이 남아 있는 시간 (초)
let splatSec = SPLAT_SEC;   // (큰 화면 중계는 stage가 더 길게 바꿈)
// 다른 플레이어는 조금 과거 위치로 그려서 통신이 들쭉날쭉해도 부드럽게 이어 보이게 함.
// 과거로 가는 폭은 사람마다 '평소' 통신 상태에 맞춰 자동으로 정함 (소식이 고르게 오면 30ms까지 줄고, 늘 들쭉날쭉해도 100ms까지만).
// 이 폭에는 상대 폰이 위치를 보내서 와이파이를 두 번 건너오는 시간까지 들어 있음 (위치마다 '있던 시각'이 적혀 오므로)
// 가끔 한 번 크게 늦거나 하나가 사라진 것(와이파이가 순간 끊김)에는 폭을 늘리지 않고, 그 순간만 마지막 속도로 이어 그림(EXTRAP_*).
// (예전에는 최근 가장 늦었던 한 번에 맞춰 폭을 늘려서, 0.3초 한 번 끊기면 그 뒤 15초 넘게 모두가 0.2초씩 늦게 보였음)
// 이어 그리기로 못 메우는 구멍이 최근 몇 초에 LATE_N번 넘게 났을 때만(정말 자주 끊기는 폰) INTERP_MAX까지 더 과거를 그림 → 좋은 와이파이에서는 조금도 더 늦어지지 않음
const INTERP_MIN = 30, INTERP_CALM = 100, INTERP_MAX = 130;
const PEAK_N = 72, PEAK_Q = 0.65, LATE_N = 3; // 최근 소식 72번(2~4초) 가운데 65%가 끊기지 않을 만큼만 과거를 그림 (나머지는 잠깐 이어 그림). LATE_N번째로 늦었던 것까지는 이어 그리기로 메워지게
const EXTRAP_FULL = 80, EXTRAP_MS = 220; // 소식이 늦으면 마지막 속도로 이어 그리는 시간: 0.08초까지 그대로(하나가 사라져도 0.05초라 티가 안 남), 그 뒤 서서히 멈춰 0.22초에 정지
const CORR_SEC = 0.09;   // 이어 그린 자리와 실제 자리가 다를 때 이 시간에 걸쳐 부드럽게 맞춤
const TAP_BUFFER_MS = 220;  // 쿨다운 중에 누른 발사를 이만큼 기억해 뒀다가, 쿨다운이 끝나자마자 쏨
const QUALITY_MIN = 0.3;    // 화면 선명도 자동 조절의 최저값 (느린 기기는 더 흐리게 해서라도 속도를 지킴)
const GUN_X = 0.27, GUN_Y = -0.2, GUN_Z = -0.48; // 손에 든 총 위치 (화면 오른쪽 아래)
// 다른 캐릭터가 이 거리(m)보다 멀면 면이 적은 모양으로 그림 (부품은 그대로, 둥근 면만 덜 촘촘 → 그 거리에서는 차이가 1픽셀도 안 됨).
// 다시 원래 모양으로 돌아오는 거리는 조금 더 가깝게(왔다 갔다 하지 않게). 조준경으로 당겨 보면 그만큼 가까운 것으로 침
const LOD_FAR = 16, LOD_NEAR = 13;
const ITEM_MAX = 48;        // 한 화면에 그리는 같은 종류 아이템 최대 개수 (가까운 것만 그리므로 넉넉함)

const FONT = 'ui-rounded, "SF Pro Rounded", "Apple SD Gothic Neo", "Noto Sans KR", system-ui, sans-serif';
const CSS = `
#game .btn.use { width: 64px; height: 64px; font-size: 26px; letter-spacing: 0; display: none; bottom: calc(200px + var(--sa-b)); }
#game .btn.use.show { display: grid; }
#game .btn.use b { position: absolute; right: -4px; top: -4px; min-width: 22px; height: 22px; border-radius: 11px; background: #ff3d8b; font-size: 13px; line-height: 22px; text-align: center; padding: 0 4px; }
#game .btn.use.invb { right: calc(28px + var(--sa-r)); border-color: #b48cff; }
#game .btn.use.bandb { right: calc(104px + var(--sa-r)); border-color: #ff8a8a; }
#game .btn.use.on { background: rgba(255,255,255,.45); }
#game .btn.use small { position: absolute; bottom: -18px; font-size: 11px; letter-spacing: 0; white-space: nowrap; }
#game .btn.swap { width: 92px; height: 54px; border-radius: 16px; font-size: 14px; display: none; right: calc(172px + var(--sa-r)); bottom: calc(40px + var(--sa-b)); border-color: #ffc21a; background: rgba(255,170,30,.4); line-height: 1.15; text-align: center; }
#game .btn.swap.show { display: grid; }
#game.pc .btn.use { width: 52px; height: 52px; font-size: 22px; bottom: calc(64px + var(--sa-b)); }
#game.pc .btn.use.invb { right: calc(24px + var(--sa-r)); }
#game.pc .btn.use.bandb { right: calc(88px + var(--sa-r)); }
#game.pc .btn.swap { right: calc(160px + var(--sa-r)); bottom: calc(64px + var(--sa-b)); }
#game .mini { inset: auto; top: calc(40px + var(--sa-t)); left: calc(12px + var(--sa-l)); width: 116px; height: 116px; border-radius: 12px; border: 2px solid rgba(255,255,255,.55); display: none; }
#game .mini.on { display: block; }
#game .brinfo { top: calc(160px + var(--sa-t)); left: calc(8px + var(--sa-l)); width: 124px; text-align: center; font-weight: 900; font-size: 12px; line-height: 1.5; text-shadow: 0 1px 3px rgba(0,0,0,.8); display: none; }
#game .brinfo.on { display: block; }
#game .brinfo .warn { color: #ff9a9a; }
#game .zonev { inset: 0; box-shadow: inset 0 0 120px 40px rgba(120,80,255,.55); background: rgba(90,60,200,.12); opacity: 0; transition: opacity .3s; }
#game .zonev.on { opacity: 1; }
#game.br .feed { left: calc(140px + var(--sa-l)); }
#game { position: fixed; top: 0; left: 0; transform-origin: top left; overflow: hidden; background: #bfe3ff; color: #fff; font-family: ${FONT};
  touch-action: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; z-index: 10;
  --sa-t: env(safe-area-inset-top, 0px); --sa-r: env(safe-area-inset-right, 0px); --sa-b: env(safe-area-inset-bottom, 0px); --sa-l: env(safe-area-inset-left, 0px); }
/* 노치·홈바 안전 여백: 세로 폰에서 90도 돌려 그릴 때는 게임 화면의 위·오른쪽·아래·왼쪽 = 실제 화면의 오른쪽·아래·왼쪽·위 */
#game.rot { --sa-t: env(safe-area-inset-right, 0px); --sa-r: env(safe-area-inset-bottom, 0px); --sa-b: env(safe-area-inset-left, 0px); --sa-l: env(safe-area-inset-top, 0px); }
#game .saprobe { left: var(--sa-l); top: var(--sa-t); right: var(--sa-r); bottom: var(--sa-b); visibility: hidden; }
/* 낮은 가로 화면: 아이템 버튼을 SHOOT 위가 아니라 왼쪽에 둠 (위쪽 킬 수 · '나가기'와 겹치지 않게) */
#game.short .btn.use { bottom: calc(90px + var(--sa-b)); }
#game.short .btn.use.invb, #game.short .btn.use.bandb { right: calc(172px + var(--sa-r)); }
#game.short .btn.use.bandb { bottom: calc(18px + var(--sa-b)); }
#game.short .btn.swap { bottom: calc(162px + var(--sa-b)); }
#game canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
#game .ui { position: absolute; pointer-events: none; }
#game .cross { left: 50%; top: 50%; width: 22px; height: 22px; margin: -11px 0 0 -11px; }
#game .cross::before, #game .cross::after { content: ''; position: absolute; background: #ff2d2d; box-shadow: 0 0 0 1px rgba(0,0,0,.35); border-radius: 1px; }
#game .cross::before { left: 10px; top: 0; width: 2px; height: 22px; }
#game .cross::after { top: 10px; left: 0; height: 2px; width: 22px; }
#game .cross.hit { transform: rotate(45deg) scale(1.35); }
#game .cross.hit::before, #game .cross.hit::after { background: #fff; }
#game .stick { width: 120px; height: 120px; margin: -60px 0 0 -60px; border-radius: 50%; border: 3px solid rgba(255,255,255,.55); background: rgba(20,21,28,.18); }
#game .knob { position: absolute; left: 50%; top: 50%; width: 54px; height: 54px; margin: -27px 0 0 -27px; border-radius: 50%; background: rgba(255,255,255,.75); box-shadow: 0 2px 8px rgba(0,0,0,.25); will-change: transform; }
#game .btn { position: absolute; display: grid; place-items: center; font-weight: 900; letter-spacing: .04em; border: 3px solid rgba(255,255,255,.6); background: rgba(20,21,28,.28); text-shadow: 0 1px 2px rgba(0,0,0,.5); border-radius: 50%; }
#game .btn.on { background: rgba(255,61,139,.6); border-color: #fff; }
#game .btn.dim { opacity: .45; }
#game .shoot { width: 132px; height: 132px; right: calc(28px + var(--sa-r)); bottom: calc(22px + var(--sa-b)); font-size: 21px; }
#game .shoot.rpg { border-color: #ffc21a; background: rgba(255,140,30,.35); }
#game .shoot.rpg.on { background: rgba(255,140,30,.75); }
#game .ammo { right: calc(28px + var(--sa-r)); bottom: calc(164px + var(--sa-b)); width: 132px; text-align: center; font-weight: 900; font-size: 18px; color: #ffc21a; text-shadow: 0 1px 3px rgba(0,0,0,.7); display: none; }
#game .ammo.on { display: block; }
#game .ammo.cool { z-index: 1; } /* 저격전의 남은 쿨타임은 조준경의 어두운 테두리 위에서도 보이게 */
#game .shbar { width: 130px; height: 6px; border-radius: 3px; background: rgba(20,21,28,.45); overflow: hidden; margin-top: 3px; display: none; }
#game .shbar.on { display: block; }
#game .shbar i { display: block; height: 100%; background: #46a0ff; }
#game .hp .col { display: flex; flex-direction: column; }
#game .hp b small { color: #8fc4ff; font-size: 12px; margin-left: 3px; }
#game .kdr { top: calc(8px + var(--sa-t)); right: calc(12px + var(--sa-r)); padding: 4px 10px; border-radius: 10px; background: rgba(20,21,28,.5); font-size: 14px; font-weight: 900; font-variant-numeric: tabular-nums; text-shadow: 0 1px 3px rgba(0,0,0,.6); }
#game .perf { top: calc(44px + var(--sa-t)); right: calc(14px + var(--sa-r)); font-size: 11px; font-weight: 800; opacity: .55; font-variant-numeric: tabular-nums; text-shadow: 0 1px 2px rgba(0,0,0,.6); }
#game .kdr em { font-style: normal; color: #ff8a8a; }
#game .hp { left: calc(12px + var(--sa-l)); top: calc(10px + var(--sa-t)); display: flex; align-items: center; gap: 8px; font-weight: 900; font-size: 15px; text-shadow: 0 1px 3px rgba(0,0,0,.6); }
#game .hpbar { width: 130px; height: 12px; border-radius: 6px; background: rgba(20,21,28,.5); overflow: hidden; border: 2px solid rgba(255,255,255,.7); }
#game .hpbar i { display: block; height: 100%; width: 100%; background: #3ddc5b; }
#game .floorv { left: calc(12px + var(--sa-l)); top: calc(40px + var(--sa-t)); display: none; padding: 3px 10px; border-radius: 9px; background: #2b8a57; font-weight: 900; font-size: 14px; }
#game .floorv.on { display: block; }
#game .timer { left: 50%; top: calc(8px + var(--sa-t)); transform: translateX(-50%); padding: 4px 12px; border-radius: 999px; background: rgba(20,21,28,.5); font-weight: 900; font-size: 15px; font-variant-numeric: tabular-nums; }
#game .timer.end { background: rgba(255,61,60,.75); }
#game .board { top: calc(8px + var(--sa-t)); right: calc(10px + var(--sa-r)); min-width: 118px; padding: 7px 10px; border-radius: 12px; background: rgba(20,21,28,.5); font-weight: 700; font-size: 12px; }
#game .board .row { display: flex; align-items: center; gap: 6px; line-height: 1.55; }
#game .board .row i { width: 9px; height: 9px; border-radius: 50%; flex: none; }
#game .board .row span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 90px; }
#game .board .row.me span { color: #ffe27a; }
#game .teams { left: 50%; top: calc(8px + var(--sa-t)); transform: translateX(-50%); display: none; flex-direction: column; align-items: center; gap: 3px; }
#game .teams.on { display: flex; }
#game .ctfbar { left: 50%; top: calc(40px + var(--sa-t)); transform: translateX(-50%); display: none; flex-direction: column; align-items: center; gap: 3px; }
#game .ctfbar.on { display: flex; }
#game .ctfbar .cl { display: flex; align-items: center; gap: 8px; padding: 3px 12px; border-radius: 999px; background: rgba(20,21,28,.55); font-weight: 900; font-size: 20px; font-variant-numeric: tabular-nums; text-shadow: 0 1px 3px rgba(0,0,0,.6); }
#game .ctfbar .cl i { font-style: normal; opacity: .7; }
#game .ctfbar .fs { font-size: 11px; font-weight: 900; padding: 2px 7px; border-radius: 8px; background: rgba(255,255,255,.15); white-space: nowrap; }
#game .ctfbar .fs.fb { box-shadow: inset 0 0 0 2px #2f8bff; } #game .ctfbar .fs.fr { box-shadow: inset 0 0 0 2px #ff4a4a; }
#game .ctfbar .fs.taken { background: #ffc21a; color: #14151c; }
#game .ctfbar .fs.drop { background: #ff8a2e; color: #14151c; }
#game .ctfbar .cst { font-size: 11px; font-weight: 800; padding: 2px 10px; border-radius: 999px; background: rgba(20,21,28,.55); }
#game .ctfbar .cst:empty { display: none; }
#game .carry { left: 50%; top: 32%; transform: translateX(-50%); display: none; padding: 6px 16px; border-radius: 999px; background: rgba(255,194,26,.92); color: #14151c; font-weight: 900; font-size: 15px; }
#game .carry.on { display: block; animation: carryPulse 1s ease-in-out infinite; }
@keyframes carryPulse { 50% { transform: translateX(-50%) scale(1.06); } }
#game .teams .line { display: flex; align-items: center; gap: 8px; font-weight: 900; font-size: 15px; font-variant-numeric: tabular-nums; text-shadow: 0 1px 3px rgba(0,0,0,.6); }
#game .teams .bar { width: 92px; height: 10px; border-radius: 5px; background: rgba(20,21,28,.5); overflow: hidden; border: 2px solid rgba(255,255,255,.7); display: flex; }
#game .teams .bar.r { justify-content: flex-end; }
#game .teams .bar i { display: block; height: 100%; width: 0; }
#game .teams .st { padding: 2px 10px; border-radius: 999px; background: rgba(20,21,28,.55); font-weight: 800; font-size: 11px; }
#game .brnote { left: 50%; top: calc(62px + var(--sa-t)); transform: translateX(-50%); padding: 3px 12px; border-radius: 999px; background: rgba(20,21,28,.55); font-weight: 800; font-size: 12px; white-space: nowrap; display: none; }
#game .brnote.warn { background: rgba(255,61,60,.85); font-size: 14px; }
#game .brnote.closed { background: rgba(90,60,30,.75); }
#game.pc .stick, #game.pc .shoot { display: none; }
#game.pc .ammo { right: calc(24px + var(--sa-r)); bottom: calc(24px + var(--sa-b)); font-size: 20px; }
#game .lock { position: absolute; inset: 0; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 8px; background: rgba(20,21,28,.55); cursor: pointer; text-align: center; z-index: 3; }
#game .lock b { font-size: 30px; font-weight: 900; }
#game .lock span { font-size: 15px; font-weight: 700; opacity: .85; line-height: 1.6; }
#game .hide { left: 50%; bottom: calc(44px + var(--sa-b)); transform: translateX(-50%); padding: 5px 14px; border-radius: 999px; background: rgba(46,125,50,.85); font-weight: 800; font-size: 13px; display: none; white-space: nowrap; }
#game .hide.on { display: block; }
#game .feed { left: calc(12px + var(--sa-l)); top: calc(40px + var(--sa-t)); display: flex; flex-direction: column; align-items: flex-start; gap: 3px; }
#game .feed div { padding: 2px 8px; border-radius: 8px; background: rgba(20,21,28,.5); font-weight: 700; font-size: 11px; white-space: nowrap; }
#game .feed div.mine { background: rgba(255,61,139,.85); }
#game .tip { left: 50%; bottom: calc(10px + var(--sa-b)); transform: translateX(-50%); padding: 6px 12px; border-radius: 999px; background: rgba(20,21,28,.55); font-weight: 700; font-size: 12px; transition: opacity .6s; white-space: nowrap; }
#game .hurt, #game .heal, #game .invisv, #game .bushv { display: none; } /* 화면 테두리 번쩍임은 이제 3D 화면 안에서 그림 (아래 buildVignettes) */
#game .splash { left: 0; top: 0; width: 34vmin; height: 31vmin; border-radius: 58% 42% 63% 37% / 45% 58% 42% 55%; opacity: 0; transition: opacity 1s; }
#game .scope { inset: 0; display: none; background: radial-gradient(circle at 50% 50%, transparent 0, transparent 33vmin, rgba(0,0,0,.92) 33.5vmin); }
#game .scope.on { display: block; }
#game .scope::before, #game .scope::after { content: ''; position: absolute; background: rgba(0,0,0,.75); }
#game .scope::before { left: 50%; top: 0; bottom: 0; width: 1px; }
#game .scope::after { top: 50%; left: 0; right: 0; height: 1px; }
#game .cross.hs::before, #game .cross.hs::after { background: #ffd21a; }
#game .shoot.cool { opacity: .45; }
#game .shoot.snipe { border-color: #9be7ff; }
#game .cover.dead { justify-content: flex-start; padding-top: calc(54px + var(--sa-t)); gap: 4px; background: linear-gradient(rgba(20,21,28,.78), rgba(20,21,28,.0) 55%); }
#game .cover.dead .big { font-size: 15px; font-weight: 800; opacity: .9; }
#game .cover.dead h3 { font-size: 22px; }
#game .cover.dead .kc { font-size: 14px; }
#game .cover.dead small { font-size: 12px; font-weight: 800; letter-spacing: .2em; color: #ff8a8a; }
#game .cover { inset: 0; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 8px; background: rgba(20,21,28,.72); text-align: center; }
#game .cover.on { display: flex; }
#game .cover h3 { margin: 0; font-size: 26px; font-weight: 900; }
#game .cover p { margin: 0; font-size: 16px; font-weight: 700; opacity: .85; }
#game .cover .big { font-size: 54px; font-weight: 900; line-height: 1; }
#game .rank { display: flex; flex-direction: column; gap: 4px; margin-top: 6px; min-width: 300px; }
#game .cover.result { justify-content: safe center; padding: calc(8px + var(--sa-t)) calc(12px + var(--sa-r)) calc(8px + var(--sa-b)) calc(12px + var(--sa-l)); }
#game .cover.result > * { flex: none; }
#game .cover.result .rank { flex: 0 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; pointer-events: auto; touch-action: pan-x pan-y; } /* 길면 순위만 스크롤 (세로 폰에서 90도 돌린 화면은 손가락이 가로로 움직임) */
#game .cover.result .rank.more { -webkit-mask-image: linear-gradient(#000 calc(100% - 16px), transparent); mask-image: linear-gradient(#000 calc(100% - 16px), transparent); } /* 아래에 더 있음 */
/* 결과가 화면에 다 안 들어가면 순위를 두 줄로 촘촘하게 */
#game .result.tight { gap: 5px; }
#game .result.tight h3 { font-size: 21px; }
#game .result.tight .rank { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 8px; min-width: 0; width: min(680px, 100%); margin-top: 0; align-content: start; }
#game .result.tight .rank div { padding: 3px 10px; font-size: 13px; gap: 7px; }
#game .result.tight .rkline { padding: 3px 12px; font-size: 14px; }
#game .result.tight .solobtns { margin-top: 2px; }
#game .result.tight .solobtns button { height: 40px; }
#game .rank div small { font-size: 12px; font-weight: 700; opacity: .75; font-variant-numeric: tabular-nums; white-space: nowrap; }
#game .rkline { display: none; align-items: center; gap: 8px; padding: 6px 14px; border-radius: 12px; background: rgba(255,255,255,.12); font-size: 16px; font-weight: 900; font-variant-numeric: tabular-nums; }
#game .rkline.on { display: flex; }
#game .botnote { font-size: 13px; font-weight: 800; opacity: .75; }
#game .botnote:empty { display: none; }
#game .solobtns { display: none; gap: 10px; margin-top: 6px; pointer-events: auto; }
#game .solobtns.on { display: flex; }
#game .solobtns button { height: 46px; padding: 0 22px; border: 0; border-radius: 14px; font: 900 17px ui-rounded, system-ui, sans-serif; background: #f4f2ea; color: #14151c; }
#game .solobtns .tolobby { background: rgba(255,255,255,.18); color: #f4f2ea; }
#game .quit { display: none; pointer-events: auto; z-index: 4; /* (컴퓨터: '클릭해서 시작' 막 위에서도 눌리게) */ right: calc(12px + var(--sa-r)); top: calc(62px + var(--sa-t)); height: 28px; padding: 0 12px; border: 0; border-radius: 9px; background: rgba(20,21,28,.55); color: #f4f2ea; font: 800 12px ui-rounded, system-ui, sans-serif; }
#game .quit.on { display: block; }
#game .quit.sure { background: #ff4a4a; }
#game .rkline .emb { line-height: 0; }
#game .promo { inset: 0; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 6px; background: rgba(12,13,20,.82); z-index: 5; pointer-events: none; }
#game .promo.on { display: flex; animation: promoIn .35s ease-out; }
#game .promo .pe { line-height: 0; animation: promoPop .7s cubic-bezier(.2,1.6,.4,1); }
#game .promo.up .pe { filter: drop-shadow(0 0 18px rgba(255,255,255,.35)); }
#game .promo b { font-size: 34px; font-weight: 900; letter-spacing: .02em; }
#game .promo small { font-size: 16px; font-weight: 800; opacity: .85; }
@keyframes promoIn { from { opacity: 0; } }
@keyframes promoPop { 0% { transform: scale(.3) rotate(-12deg); opacity: 0; } 60% { transform: scale(1.12) rotate(3deg); opacity: 1; } 100% { transform: scale(1) rotate(0); } }
#game .rkline .up { color: #5be38a; } #game .rkline .down { color: #ff7a7a; }
#game .rank div .dl { font-size: 12px; font-weight: 900; font-variant-numeric: tabular-nums; min-width: 34px; text-align: right; }
#game .result .mykd { font-size: 14px; font-weight: 800; opacity: .9; }
#game .rank div { display: flex; gap: 10px; align-items: center; padding: 5px 12px; border-radius: 10px; background: rgba(255,255,255,.1); font-weight: 800; font-size: 15px; }
#game .rank div.me { background: rgba(255,255,255,.28); }
#game .rank div em { font-style: normal; font-size: 11px; font-weight: 900; padding: 1px 6px; border-radius: 6px; background: #ffc21a; color: #14151c; }
#game .rank div span { flex: 1; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#game .rank div i { width: 10px; height: 10px; border-radius: 50%; flex: none; }
`;

let api = null, maps = null, map = null, world = null, root = null, renderer = null, scene = null, camera = null, gun = null;
let sun = null, siteGroup = null, siteMesh = null, siteShown = null, siteOn = true, teamMode = false, myTeam = null;
// 깃발 뺏기
let ctfMode = false, flagObjs = null, flagState = null, carriers = new Set(), iCarry = false;
const CARRIER_SPEED = 0.85; // 깃발을 들면 이동 속도 0.85배
let running = false, raf = 0, lastT = 0, nextSend = 0, built = false; // nextSend: 내 위치를 다음에 보낼 때
let gw = 0, gh = 0, rotated = false, vw = 0;
const me = { x: 0, z: 0, y: 0, vy: 0, viewY: 0, yaw: 0, pitch: 0, spawned: false, hp: 100, shield: 0, invis: false, alive: true, rpg: 0, mag: 0, reload: 0, falling: false, fallY: 0, fallV: 0, life: undefined, killer: null }; // life: 몇 번째 목숨인지(서버가 부활 소식에 실어 줌) · killer: 나를 잡은 사람
const others = new Map();
const keys = {};
const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
const looks = new Map(); // pointerId -> {x, y, fire}
let hiding = false;
const shots = [];             // 내가 쏜 탄환 (내 폰에서 날려 보며 판정)
let nextPid = 1, lastSpecial = 0;
let mgGun = null;             // 머신건을 들었을 때 화면에 보이는 총
let pistolGun = null;         // 배틀로얄 권총
let weaponMode = 'normal';      // 전투 종류: normal | sniper | mg | rpg
const special = () => me.rpg > 0; // 주운 RPG를 들고 있는지 (저격전에서도 RPG는 누르고 있으면 연사)
// ---- 배틀로얄: 들고 있는 총 (권총은 항상, 주운 무기는 한 칸) ----
let brMode = false, brGun = 'pistol', brAmmo = 0, brOut = false, brPlace = 0, zn = null, brAlive = 0, brSup = [], swapId = null;
const inv = { invis: 0, band: 0 };
const BR_KIND = { pistol: 'pistol', rifle: 'basic', sniper: 'snipe', mg: 'mg', rpg: 'rpg' };
const BR_LABEL = { pistol: '권총', rifle: '일반 총', sniper: '저격총', mg: '머신건', rpg: 'RPG' };
const BR_MAG = { pistol: 12, rifle: 20, mg: 50 };
const BR_RELOAD = { pistol: 1.5, rifle: 1.8, mg: 2.0 };
const PISTOL_CD = 0.26;      // 권총 연사 간격 (초)
const ITEM_KINDS = ['shield', 'invis', 'mg', 'rifle', 'sniper', 'mgun', 'rpgun', 'band'];
const WEAPON_ITEMS = { rifle: 'rifle', sniper: 'sniper', mgun: 'mg', rpgun: 'rpg' };
const baseKind = () => brMode ? BR_KIND[brGun] || 'pistol' : weaponMode === 'mg' ? 'mg' : weaponMode === 'rpg' ? 'rpg' : weaponMode === 'sniper' ? 'snipe' : 'basic';
const magSize = () => brMode ? BR_MAG[brGun] || 0 : weaponMode === 'mg' ? MG_MAG : weaponMode === 'rpg' ? RPG_MAG : 0;
const reloadSec = () => brMode ? BR_RELOAD[brGun] || 1.5 : weaponMode === 'rpg' ? RPG_RELOAD : MG_RELOAD;
// 컴퓨터(마우스·키보드)로 참가: 터치가 없고 마우스가 있는 기기
const PC = !('ontouchstart' in window) && !!(window.matchMedia && matchMedia('(pointer: fine)').matches);
let locked = false;
let trainMode = false;         // 훈련장: 표적만 맞힐 수 있고, 명중률을 보여줌
const stats = { shots: 0, hits: 0, hs: 0, kills: 0 };
let sniper = false, scoping = false, fov = 60; // 저격전
let snipeCd = SNIPE_CD, coolShown = false; // 이번 판의 저격총 쿨타임 (초) · 남은 쿨타임을 글자로 보여 주는 중인지
const coolLong = () => !brMode && sniper && !special() && me.alive && !ended && fireCd > 0 && snipeCd > SNIPE_CD; // 기본보다 길게 정했을 때만 남은 시간을 보여 줌 (기본은 짧아서 버튼만 흐려짐)
let killcam = null;           // 나를 잡은 사람 id (킬캠)
const kcPos = new THREE.Vector3(), kcLook = new THREE.Vector3();
let nextHeart = 0, spectAt = 0;
const SFX = window.SFX || { play() {}, unlock() {} };
// 소리 방향: 내 위치·시선 기준으로 [볼륨, 좌우]
function where(x, z, base, y) { // y: 소리 난 높이 (여러 층 맵에서 위아래 층 소리가 바로 옆처럼 들리지 않게)
  const dx = x - camera.position.x, dz = z - camera.position.z, dy = y === undefined ? 0 : y - camera.position.y;
  const d = Math.hypot(dx, dz, dy) || 0.001;
  const rx = Math.cos(me.yaw), rz = -Math.sin(me.yaw);
  const pan = ((dx * rx + dz * rz) / d) * 0.85;
  return [(base == null ? 1 : base) / (1 + d / 7), pan, d];
}
let firing = 0, recoil = 0, bob = 0, fireCd = 0, deadUntil = 0, hitUntil = 0, ended = false;
let tapUntil = 0, lastDt = 0.016, landDip = 0;
// 서버 시각 ↔ 내 시각 맞추기 (상대 움직임을 서버 시각 기준으로 이어 그림)
let clockOff = Infinity, lateRun = 0, interpMs = 0, wTm = 0, wGot = 0; // wTm · wGot: 마지막 위치 소식이 만들어진 서버 시각 · 받은 내 시각
let teamSig = '', ctfSig = '';
const setText = (el, s) => { if (el.textContent !== s) el.textContent = s; }; // 같은 글자를 다시 쓰지 않음 (화면 다시 그리기 줄이기)
let solids = [];           // 총알이 막히는 상자들 (엄폐물 + 바깥벽)
const balls = [];          // 날아가는 페인트볼
const splats = [];         // 벽과 바닥에 남은 물감
const splatMats = new Map();
let ballGeo = null, splatGeo = null;
let launcher = null;          // 내가 RPG를 들었을 때 화면에 보이는 발사기
const items = new Map();        // 아이템 id -> { kind(서버 번호), k(그릴 모양 번호), x, y, z }
let itemLayer = null;           // 아이템 그림 (종류마다 한 번에 그림)
let shadows = null;             // 다른 캐릭터 발밑 그림자 (모두 한 번에 그림)
let ff = false;               // 팀킬 설정
let lite = false, worldLite = null; // 가벼운 그래픽(서버 설정 lite): 캐릭터를 단순한 모양으로, 꾸민 맵 장식을 줄임. worldLite = 지금 맵을 만들 때의 값
let rpgItem = null;           // 바닥에 놓인 RPG 3D 모델
let rpgHolder = null;         // RPG를 든 사람 id
const booms = [];             // 폭발 효과
let els = {};
const Z_AXIS = new THREE.Vector3(0, 0, 1);

// ---------- 화면 구성 ----------

function buildDom() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  root = document.getElementById('game');
  root.innerHTML =
    '<div class="ui hurt"></div><div class="ui heal"></div><div class="ui invisv"></div><div class="ui splash"></div>' +
    '<div class="ui cross"></div>' +
    '<div class="ui stick"><div class="knob"></div></div>' +
    '<div class="ui ammo"></div>' +
    '<div class="btn shoot" data-btn="shoot">SHOOT</div>' +
    '<div class="btn use invb" data-btn="invis">👻<b>0</b><small></small></div><div class="btn use bandb" data-btn="band">🩹<b>0</b><small></small></div>' +
    '<div class="btn swap" data-btn="swap"></div>' +
    '<canvas class="ui mini" width="232" height="232"></canvas><div class="ui brinfo"></div><div class="ui zonev"></div>' +
    '<div class="ui hp"><div class="col"><div class="hpbar"><i></i></div><div class="shbar"><i></i></div></div><b></b></div>' +
    '<div class="ui floorv"></div>' +
    '<div class="ui kdr"></div>' +
    '<div class="ui perf"></div>' +
    '<div class="ui timer"></div>' +
    '<div class="ui teams"><div class="line"><b class="tb">0</b><div class="bar"><i class="fb"></i></div><div class="bar r"><i class="fr"></i></div><b class="tr">0</b></div><div class="st"></div></div>' +
    '<div class="ui ctfbar"><div class="cl"><span class="fs fb"></span><b class="cb">0</b><i>:</i><b class="cr">0</b><span class="fs fr"></span></div><div class="cst"></div></div>' +
    '<div class="ui carry">깃발을 들고 있어요! 우리 기지로 가세요</div>' +
    '<div class="ui board"></div>' +
    '<div class="ui feed"></div>' +
    '<div class="ui brnote"></div>' +
    '<div class="ui bushv"></div><div class="ui hide">부시에 숨는 중</div>' +
    '<div class="ui tip">왼쪽: 이동 · 오른쪽: 시점 · SHOOT을 누른 채 끌면 조준</div>' +
    '<div class="ui scope"></div>' +
    '<div class="lock"><b>클릭해서 시작</b><span>WASD 이동 · 마우스로 조준 · 클릭 발사' + '<br>저격전: 누르고 있으면 조준경, 떼면 발사 · Esc로 커서 풀기</span></div>' +
    '<div class="ui cover dead"><small>KILLCAM</small><h3></h3><p class="kc"></p><div class="big"></div></div>' +
    '<div class="ui cover result"><h3>게임 종료</h3><p></p><div class="rkline"></div><div class="botnote"></div><div class="rank"></div><div class="solobtns"><button class="again">다시 하기</button><button class="tolobby">대기실로</button></div></div>' +
    '<button class="ui quit">나가기</button>' +
    '<div class="ui saprobe"></div>' +
    '<div class="ui promo"></div>';
  const q = (s) => root.querySelector(s);
  els = {
    floorv: q('.floorv'), stick: q('.stick'), knob: q('.knob'), shoot: q('.shoot'), ammo: q('.ammo'), heal: q('.heal'), invisv: q('.invisv'), shbar: q('.shbar'), shFill: q('.shbar i'), kd: q('.kdr'), perf: q('.perf'),
    board: q('.board'), tip: q('.tip'), cross: q('.cross'), hpFill: q('.hpbar i'), hpNum: q('.hp b'),
    timer: q('.timer'), feed: q('.feed'), hurt: q('.hurt'), splash: q('.splash'),
    dead: q('.dead'), deadTitle: q('.dead h3'), deadNum: q('.dead .big'), kc: q('.dead .kc'), kcTag: q('.dead small'), scope: q('.scope'),
    lock: q('.lock'),
    hide: q('.hide'), bushv: q('.bushv'), brnote: q('.brnote'),
    invb: q('.invb'), bandb: q('.bandb'), swap: q('.swap'), mini: q('.mini'), brinfo: q('.brinfo'), zonev: q('.zonev'),
    teams: q('.teams'), tb: q('.tb'), tr: q('.tr'), fb: q('.fb'), fr: q('.fr'), siteText: q('.teams .st'), resultTitle: q('.result h3'),
    result: q('.result'), resultSub: q('.result p'), rank: q('.rank'), rkline: q('.rkline'), botnote: q('.botnote'), solobtns: q('.solobtns'), quit: q('.quit'), saprobe: q('.saprobe'), promo: q('.promo'), ctfbar: q('.ctfbar'), cb: q('.ctfbar .cb'), cr: q('.ctfbar .cr'), cfb: q('.ctfbar .fs.fb'), cfr: q('.ctfbar .fs.fr'), cst: q('.ctfbar .cst'), carry: q('.carry'),
  };
}

// 맵 분위기: 하늘, 안개, 조명, 바깥벽과 물체 색
const THEMES = {
  arena:   { sky: '#bfe3ff', fog: [40, 95],  light: [1.5, 1.6], outer: '#5c6591', kinds: { tall: '#4d5683', low: '#f0a23c' } },
  field:   { sky: '#a9dcff', fog: [70, 180], light: [1.5, 1.6], outer: '#8a8f77', kinds: { tall: '#7d8494', low: '#c98f4e' } },
  yard:    { sky: '#c9dcec', fog: [70, 180], light: [1.5, 1.6], outer: '#9a9da3', kinds: { tall: '#7d8494', low: '#c98f4e' } },
  garden:  { sky: '#b8e2ff', fog: [45, 120], light: [1.5, 1.6], outer: '#6f8f5a', kinds: { low: '#b98a4e', hedge: '#2f7a3d', fountain: '#d5dbe0' } },
  ice:     { sky: '#dceefa', fog: [60, 150], light: [1.6, 1.5], outer: '#b9c7d2', kinds: { rock: '#8a8f98', ice: '#9fd3ee' }, bush: ['#b7a76a', '#a3955a'] },
  factory: { sky: '#2b2e35', fog: [24, 70],  light: [1.0, 1.0], outer: '#44474f', kinds: { wall: '#7a3d30', belt: '#3b3f47', pillar: '#26282d', crate: '#b98a4e', tank: '#5f7052', machine: '#5a5f6b', roof: '#33363d' } },
  br:      { sky: '#b8dcf0', fog: [30, 95], light: [1.5, 1.6], outer: '#7f8a6b', kinds: { rock: '#8a8f98', tent: '#e67e22', tower: '#5d6470', hay: '#e0c068', fence: '#8d6e4c', step: '#8d6e4c', floor: '#a1887f', roof: '#6d4c41' }, bush: ['#4f9a4a', '#43884a'] },
  canyon:  { sky: '#ffdcb0', fog: [70, 180], light: [1.5, 1.7], outer: '#a07a52', kinds: { rock: '#8a6f55', low: '#c98f4e' } },
  // 벚꽃 정원: 하늘·안개가 봄 안개 분홍으로 이어지고, 해는 따뜻한 색. 정자·석등·연못 등은 mapdeco.js가 그림
  blossom: { sky: '#f7e4ea', fog: [60, 210], light: [1.35, 1.75], outer: '#f1e6cf', kinds: { trunk: '#6b4637' }, bush: ['#4e9a4c', '#5aa356'],
    sun: '#fff1dc', hemi: ['#fff6fa', '#c2a7a2'], deco: Deco },
  // 루프탑 라운지: 해 질 녘. 안개는 지평선 복숭아빛, 해는 남남서에서 낮고 따뜻하게. 유리 난간·풀·도시는 roofdeco.js가 그림
  rooftop: { sky: '#eeaa92', fog: [70, 330], light: [1.25, 1.9], outer: '#d6d0c6', kinds: {}, bush: ['#97a55e', '#899852'],
    sun: '#ffc58f', hemi: ['#ffd8c8', '#5b5470'], sunPos: [-9, 14, 22], bushSmooth: true, deco: Roof },
  // 고층 공사장: 맑은 아침. 여러 층(map.floors). 콘크리트 · 비계 · 크레인 · 아파트 · 구름은 sitedeco.js가 그림 (sunPos를 바꾸면 거기 SUN · SHX · SHZ도)
  highrise: { sky: '#d6e6f1', fog: [95, 330], light: [1.75, 2.1], outer: '#e8ebee', kinds: {}, bush: ['#7f9a4e', '#728d45'],
    sun: '#fff0d8', hemi: ['#f3f8ff', '#a59a8c'], sunPos: [14, 26, 12], deco: Site },
  // 3층 학교: 맑은 가을 낮, 창문을 활짝 연 운동회 날. 여러 층. 실내 · 운동장 · 동네 · 하늘은 schooldeco.js가 그림 (sunPos를 바꾸면 거기 SUN · SHX · SHZ도)
  school: { sky: '#dfeaf0', fog: [95, 330], light: [2.0, 2.6], outer: '#efe9dc', kinds: {}, bush: ['#7f9a44', '#93a94e'],
    sun: '#ffefcf', hemi: ['#f6f9ff', '#d2bfa2'], sunPos: [9, 22, 14], deco: School },
  // 민사고: 맑은 봄 아침. 여러 층. 다산관 · 충무관(기와지붕 건물 둘) · 소나무 쉼터 · 연못 · 학교 둘레는 kmladeco.js가 그림 (sunPos를 바꾸면 거기 SUN · SHX · SHZ도)
  kmla: { sky: '#dbe9f3', fog: [95, 330], light: [2.0, 2.5], outer: '#d8d5ca', kinds: {}, bush: ['#5f8a44', '#6f9a4c'],
    sun: '#fff0d8', hemi: ['#f3f8ff', '#c4b79c'], sunPos: [6, 22, 15], deco: Kmla },
  // 민족교육관: 맑은 봄 낮의 한옥 마당. 받은 3D 파일을 구운 것(minjok.bin)을 minjokdeco.js가 올림 (sunPos는 거기 SUN과 같은 방향)
  minjok: { sky: '#dbe9f3', fog: [95, 330], light: [2.0, 2.5], outer: '#d8d5ca', kinds: {}, bush: ['#5f8a44', '#6f9a4c'],
    sun: '#fff0d8', hemi: ['#f3f8ff', '#c4b79c'], sunPos: [-1.7, 14.4, -13.8], deco: Minjok },
};
// 꾸민 맵이면 그 맵의 그림 모듈 (THEMES의 deco). buildWorld가 정하고 step이 매 화면 tick을 부름
let DECO = null;
const theme = () => THEMES[map.theme] || THEMES.arena;
const pitDepth = () => map.pitDepth || (map.river && map.river.depth) || (map.canyon && map.canyon.depth) || 3;
let bridgeOpen = true, bridgeLeft = 0, lastBeep = -1;
const movingDecks = [];
let hemi = null;

function dispColor(info) {
  return teamMode && info && TEAM_COLOR[info.team] ? TEAM_COLOR[info.team] : (info ? info.color : '#ffffff');
}

// 한 번만: 렌더러, 카메라, 조명, 손에 든 총
// ---------- 화면 테두리 번쩍임 (맞음 · 회복 · 투명 · 부시) ----------
// 예전에는 화면 전체를 덮는 HTML 요소를 겹쳐서 그렸음. HTML은 폰 화면의 원래 해상도로 합쳐지기 때문에,
// 고해상도 폰에서는 (해상도를 낮춰 그리는) 게임 화면 전체보다 이 번쩍임 한 장이 더 무거웠고
// 맞을 때마다·부시에 숨어 있는 내내 화면이 느려졌음. 이제 3D 화면 안에서 같이 그려서 부담이 거의 없음.
const vig = { scene: null, cam: null, list: [], hurt: null, heal: null, invis: null, bush: null };
function buildVignettes() {
  vig.scene = new THREE.Scene();
  vig.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geo = new THREE.PlaneGeometry(2, 2);
  const make = (color, alpha, edge, rise, fall) => {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uAlpha: { value: 0 }, uSize: { value: new THREE.Vector2(1, 1) }, uEdge: { value: edge } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      // 화면 가장자리에서 uEdge(px) 안쪽까지 서서히 옅어지는 테두리
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; uniform vec2 uSize; uniform float uEdge; varying vec2 vUv;\n' +
        'void main() { vec2 p = vUv * uSize; float d = min(min(p.x, uSize.x - p.x), min(p.y, uSize.y - p.y));\n' +
        '  float k = clamp(1.0 - d / uEdge, 0.0, 1.0); gl_FragColor = vec4(uColor, uAlpha * k * k);\n' +
        '  #include <colorspace_fragment>\n}',
      transparent: true, depthTest: false, depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false; mesh.visible = false;
    vig.scene.add(mesh);
    const it = { mesh, mat, alpha, v: 0, target: 0, rise, fall }; // v: 지금 세기(0~1), target: 향하는 세기, rise/fall: 켜지고 꺼지는 데 걸리는 시간(초)
    vig.list.push(it);
    return it;
  };
  vig.hurt = make('#ff2828', 0.85, 115, 0, 0.5);   // 맞았을 때: 번쩍 → 0.5초에 걸쳐 사라짐
  vig.heal = make('#46a0ff', 0.85, 102, 0, 0.6);   // 보호막 얻음
  vig.invis = make('#aa78ff', 0.75, 115, 0.3, 0.3); // 투명한 동안
  vig.bush = make('#34963e', 0.9, 90, 0.25, 0.25); // 부시에 숨은 동안
}
function resetVignettes() { for (const it of vig.list) { it.v = 0; it.target = 0; it.mesh.visible = false; } }
// 세기를 목표로 조금씩 옮기고, 보이는 것이 있으면 true
function updateVignettes(dt) {
  let any = false;
  for (const it of vig.list) {
    if (it.v < it.target) it.v = it.rise > 0 ? Math.min(it.target, it.v + dt / it.rise) : it.target;
    else if (it.v > it.target) it.v = Math.max(it.target, it.v - dt / it.fall);
    const on = it.v > 0.004;
    it.mesh.visible = on;
    if (on) { any = true; it.mat.uniforms.uAlpha.value = it.alpha * it.v; it.mat.uniforms.uSize.value.set(gw, gh); }
  }
  return any;
}

function initRenderer() {
  // 촘촘한 폰 화면(배율 1.5 이상)은 계단 현상이 잘 안 보여서 안티에일리어싱을 끔 → 그리기 부담이 크게 줄어듦
  const aa = PC || (window.devicePixelRatio || 1) < 1.5;
  // 그림판을 '비치지 않는 것'으로 만듦(three는 늘 비치는 것으로 만듦) → 폰이 매 화면 뒤 배경과 섞는 일을 안 함. 게임 그림은 어차피 빈 곳이 없음
  const canvas = document.createElement('canvas'), opt = { alpha: false, depth: true, stencil: false, antialias: aa, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
  renderer = new THREE.WebGLRenderer({ canvas, context: canvas.getContext('webgl2', opt) || undefined, antialias: aa, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); // 실제 배율은 layout()의 applyQuality()에서 정함
  root.insertBefore(renderer.domElement, root.firstChild);
  scene = new THREE.Scene();
  buildVignettes();
  camera = new THREE.PerspectiveCamera(60, 2, 0.05, 260);
  camera.rotation.order = 'YXZ';
  scene.add(camera);
  hemi = new THREE.HemisphereLight(0xffffff, 0x8d93a6, 1.5);
  scene.add(hemi);
  sun = new THREE.DirectionalLight(0xffffff, 1.6);
  hemi.layers.enable(WARM); sun.layers.enable(WARM); // 미리 그려 둘 때도 빛이 같아야 같은 셰이더가 됨 (warmOnly)
  sun.position.set(12, 24, 7);
  scene.add(sun);

  setGunSkin('default', '#ffffff');
  launcher = baked(makeLauncher());
  launcher.scale.setScalar(0.62);
  launcher.position.set(0.27, -0.21, -0.42);
  launcher.visible = false;
  camera.add(launcher);
  mgGun = baked(makeMg());
  mgGun.scale.setScalar(0.6);
  mgGun.visible = false;
  camera.add(mgGun);
  pistolGun = baked(makePistol());
  pistolGun.scale.setScalar(0.75);
  pistolGun.visible = false;
  camera.add(pistolGun);
  shadows = makeShadows(16);
  scene.add(shadows.mesh);
  itemLayer = buildItemLayer();

  ballGeo = new THREE.SphereGeometry(0.07, 8, 6);
  // 울퉁불퉁한 물감 자국 모양
  const sh = new THREE.Shape();
  const wob = [1, 0.72, 1.08, 0.8, 0.97, 0.66, 1.12, 0.84, 1.02, 0.7, 0.93, 0.78];
  wob.forEach((r, i) => {
    const a = (i / wob.length) * Math.PI * 2;
    if (i) sh.lineTo(Math.cos(a) * r, Math.sin(a) * r); else sh.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  });
  splatGeo = new THREE.ShapeGeometry(sh);
}

function groundPiece(x0, x1) {
  const th = map.theme, field = th === 'field' || th === 'br', yard = th === 'yard';
  const S = Math.min(16, 2048 / Math.max(x1 - x0, map.d)); // px per meter (큰 맵은 텍스처가 너무 커지지 않게)
  const c = document.createElement('canvas');
  c.width = Math.round((x1 - x0) * S); c.height = Math.round(map.d * S);
  const g = c.getContext('2d');
  if (field) {
    g.fillStyle = '#9cc47a'; g.fillRect(0, 0, c.width, c.height);
    let seed = 11 + Math.abs(Math.round(x0 * 7 + 500)); // 음수가 되면 무늬 크기가 음수가 됨 (큰 맵)
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const blobs = Math.round(260 * Math.max(1, (x1 - x0) * map.d / 1920));
    for (let i = 0; i < blobs; i++) {
      g.fillStyle = rnd() > 0.5 ? 'rgba(120,170,95,.55)' : 'rgba(175,210,135,.5)';
      g.beginPath(); g.ellipse(rnd() * c.width, rnd() * c.height, (0.4 + rnd() * 1.6) * S, (0.3 + rnd() * 1.1) * S, rnd() * 3, 0, Math.PI * 2); g.fill();
    }
  } else if (yard) {
    // 아스팔트 + 노란 차선
    g.fillStyle = '#7f8285'; g.fillRect(0, 0, c.width, c.height);
    let seed = 7 + Math.round(x0 * 3 + 900);
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 900; i++) { g.fillStyle = rnd() > 0.5 ? 'rgba(0,0,0,.08)' : 'rgba(255,255,255,.06)'; g.fillRect(rnd() * c.width, rnd() * c.height, 2 + rnd() * 3, 2 + rnd() * 3); }
    g.strokeStyle = 'rgba(240,200,60,.75)'; g.lineWidth = 5; g.setLineDash([3 * S, 2 * S]);
    for (const z of [-13, 0, 13]) { const y = (z + map.d / 2) * S; g.beginPath(); g.moveTo(0, y); g.lineTo(c.width, y); g.stroke(); }
    g.setLineDash([]);
  } else if (th === 'garden' || th === 'canyon') {
    // 잔디 / 모래
    const base = th === 'garden' ? '#a9cf87' : '#d9b98a';
    g.fillStyle = base; g.fillRect(0, 0, c.width, c.height);
    let seed = 13 + Math.round(x0 * 5 + 700);
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 300; i++) {
      g.fillStyle = th === 'garden' ? (rnd() > 0.5 ? 'rgba(110,165,85,.5)' : 'rgba(190,220,150,.45)') : (rnd() > 0.5 ? 'rgba(160,120,80,.25)' : 'rgba(255,240,210,.3)');
      g.beginPath(); g.ellipse(rnd() * c.width, rnd() * c.height, (0.4 + rnd() * 1.6) * S, (0.3 + rnd() * 1.1) * S, rnd() * 3, 0, Math.PI * 2); g.fill();
    }
    if (th === 'garden' && map.site) { // 광장 자갈
      const st = map.site;
      g.fillStyle = '#d8cfb8'; g.fillRect((st.x0 - x0 - 1) * S, (st.z0 + map.d / 2 - 1) * S, (st.x1 - st.x0 + 2) * S, (st.z1 - st.z0 + 2) * S);
    }
  } else if (th === 'ice') {
    // 얼음판 + 금 + 양 끝 눈밭
    g.fillStyle = '#cfe6f2'; g.fillRect(0, 0, c.width, c.height);
    let seed = 17;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 2;
    for (let i = 0; i < 70; i++) {
      let x = rnd() * c.width, y = rnd() * c.height;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 4; k++) { x += (rnd() - 0.5) * 5 * S; y += (rnd() - 0.5) * 5 * S; g.lineTo(x, y); }
      g.stroke();
    }
    if (map.shore) {
      g.fillStyle = '#f4f7fa';
      g.fillRect(0, 0, (-map.shore - x0) * S, c.height);
      g.fillRect((map.shore - x0) * S, 0, (x1 - map.shore) * S, c.height);
    }
  } else if (th === 'factory') {
    // 콘크리트 + 얼룩 + 홀 둘레 경고선
    g.fillStyle = '#9d988f'; g.fillRect(0, 0, c.width, c.height);
    let seed = 19;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 60; i++) { g.fillStyle = 'rgba(40,35,30,.12)'; g.beginPath(); g.ellipse(rnd() * c.width, rnd() * c.height, (0.5 + rnd() * 2.5) * S, (0.4 + rnd() * 1.5) * S, rnd() * 3, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = 'rgba(0,0,0,.12)'; g.lineWidth = 2;
    for (let x = 0; x <= x1 - x0; x += 4) { g.beginPath(); g.moveTo(x * S, 0); g.lineTo(x * S, c.height); g.stroke(); }
    for (let z = 0; z <= map.d; z += 4) { g.beginPath(); g.moveTo(0, z * S); g.lineTo(c.width, z * S); g.stroke(); }
    if (map.site) {
      const st = map.site;
      g.strokeStyle = 'rgba(240,190,40,.8)'; g.lineWidth = 6; g.setLineDash([S, S]);
      g.strokeRect((st.x0 - x0) * S, (st.z0 + map.d / 2) * S, (st.x1 - st.x0) * S, (st.z1 - st.z0) * S);
      g.setLineDash([]);
    }
  } else if (THEMES[th] && THEMES[th].deco) {
    THEMES[th].deco.paintGround(g, map, x0, x1, S); // 꾸민 맵: 벚꽃 정원(잔디·돌길·섬·꽃잎) · 루프탑(타일·데크·그림자·번진 빛)
  } else {
    g.fillStyle = '#d6d1c2'; g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = 'rgba(60,60,80,.13)'; g.lineWidth = 2;
    for (let x = 0; x <= x1 - x0; x += 2) { g.beginPath(); g.moveTo(x * S, 0); g.lineTo(x * S, c.height); g.stroke(); }
    for (let z = 0; z <= map.d; z += 2) { g.beginPath(); g.moveTo(0, z * S); g.lineTo(c.width, z * S); g.stroke(); }
  }
  // 얼음 구멍 자리는 바닥을 뚫어서 아래(물)가 보이게
  if (map.holes && map.holes.length) {
    g.globalCompositeOperation = 'destination-out';
    for (const h of map.holes) { g.beginPath(); g.arc((h.x - x0) * S, (h.z + map.d / 2) * S, h.r * S, 0, Math.PI * 2); g.fill(); }
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 4;
    for (const h of map.holes) { g.beginPath(); g.arc((h.x - x0) * S, (h.z + map.d / 2) * S, h.r * S + 2, 0, Math.PI * 2); g.stroke(); }
  }
  // 연못(네모난 물) 자리도 뚫음 → 아래 물이 보임
  if (map.pools && map.pools.length) {
    g.globalCompositeOperation = 'destination-out';
    for (const q of map.pools) g.fillRect((q.x0 - x0) * S, (q.z0 + map.d / 2) * S, (q.x1 - q.x0) * S, (q.z1 - q.z0) * S);
    g.globalCompositeOperation = 'source-over';
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  // 뚫린 곳(얼음 구멍 · 연못)이 있는 맵만 투명한 점을 버림. 다른 맵 바닥은 꽉 찬 그림이라 그 검사가 필요 없음
  // (폰 그래픽 칩은 '버릴 수도 있는 면'은 가려진 곳을 미리 걸러 내지 못해서 더 느리게 그림)
  const cut = (map.holes && map.holes.length) || (map.pools && map.pools.length);
  const gm = new THREE.MeshLambertMaterial(cut ? { map: t, alphaTest: 0.5 } : { map: t });
  gm.userData.last = true; // 바닥은 화면의 절반을 덮지만 상자 · 벽 · 사람에 많이 가려짐 → 맨 나중에 그려서 가려진 곳은 색을 계산하지 않게 (mergeStatic)
  const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, map.d), gm);
  m.rotation.x = -Math.PI / 2;
  m.position.set((x0 + x1) / 2, 0, 0);
  world.add(m);
}

function clearWorld() {
  if (world) {
    world.traverse((o) => {
      if (o.geometry && o.geometry !== splatGeo && o.geometry !== ballGeo && !o.geometry.userData.shared) o.geometry.dispose();
      if (o.material) for (const mt of [].concat(o.material)) if (!mt.userData.shared) { if (mt.map) mt.map.dispose(); mt.dispose(); }
    });
    scene.remove(world);
  }
  worldMatCache.clear();
  chunks.length = 0; extraBlocks.length = 0;
  world = new THREE.Group();
  scene.add(world);
  solids = [];
  splats.length = 0; balls.length = 0; booms.length = 0; tracers.length = 0; shots.length = 0;
  items.clear(); rpgItem = null; rpgHolder = null;
  siteMesh = null; siteGroup = null; siteShown = null;
}

// 맵 데이터로 경기장을 만듦 (개인전: 실내 경기장, 팀전: 강이 흐르는 야외).
// 큰 맵은 느린 폰에서 몇 초가 걸리므로 'yield'마다 쉬었다 갈 수 있게 나눔: 대기실에서는 premap이 조금씩 돌리고,
// 다 못 지은 채로 판이 시작되면 buildWorld가 남은 것을 한 번에 끝냄. (새 그림을 더할 때: 오래 걸리는 반복문 안에 yield를 하나 넣으면 됨)
function* worldSteps() {
  worldMap = null;
  clearWorld();
  const TH = theme();
  scene.background = new THREE.Color(TH.sky);
  scene.fog = new THREE.Fog(TH.sky, TH.fog[0], TH.fog[1]);
  hemi.intensity = TH.light[0]; sun.intensity = TH.light[1];
  sun.color.set(TH.sun || '#ffffff'); hemi.color.set(TH.hemi ? TH.hemi[0] : '#ffffff'); hemi.groundColor.set(TH.hemi ? TH.hemi[1] : '#8d93a6');
  sun.position.set(...(TH.sunPos || [12, 24, 7]));
  if (DECO && DECO.end) DECO.end();
  DECO = TH.deco || null;
  worldLite = lite;
  if (DECO) { if (DECO.preload) yield* DECO.preload(lite); DECO.begin({ lite, map }); yield; }
  const lam = (color, flat) => new THREE.MeshLambertMaterial({ color, flatShading: !!flat });
  movingDecks.length = 0;
  bridgeOpen = true; bridgeLeft = 0; lastBeep = -1;

  // 바닥 (강·협곡이 있으면 그 부분만 비움)
  const R = map.river || map.canyon, D = pitDepth();
  if (R) { groundPiece(-map.w / 2, R.x0); yield; groundPiece(R.x1, map.w / 2); }
  else groundPiece(-map.w / 2, map.w / 2);
  yield;

  // 얼음 구멍: 아래로 뚫린 원통 + 차가운 물
  for (const h of map.holes || []) {
    const well = new THREE.Mesh(new THREE.CylinderGeometry(h.r, h.r, D, 24, 1, true), new THREE.MeshLambertMaterial({ color: '#6fa9cc', side: THREE.BackSide }));
    well.position.set(h.x, -D / 2, h.z);
    const water = new THREE.Mesh(new THREE.CircleGeometry(h.r, 24), new THREE.MeshBasicMaterial({ color: '#1f5f8f' }));
    water.rotation.x = -Math.PI / 2; water.position.set(h.x, -D + 0.4, h.z);
    world.add(well, water);
  }

  // 강·협곡: 아래로 꺼진 길. 다리와 거점만 건널 수 있음 (난간 없음)
  if (R) {
    const canyon = !!map.canyon;
    const w = R.x1 - R.x0, cxr = (R.x0 + R.x1) / 2;
    const bottom = new THREE.Mesh(new THREE.PlaneGeometry(w, map.d + 2), new THREE.MeshBasicMaterial({ color: canyon ? '#2a1d16' : '#3f9bd8' }));
    bottom.rotation.x = -Math.PI / 2; bottom.position.set(cxr, -D, 0);
    world.add(bottom);
    const bank = lam(canyon ? '#8a5f3e' : '#7b6549');
    for (const x of [R.x0 - 0.15, R.x1 + 0.15]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.3, D, map.d), bank);
      b.position.set(x, -D / 2 - 0.01, 0); world.add(b);
    }
    for (const z of [-map.d / 2 - 0.3, map.d / 2 + 0.3]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, D, 0.6), bank);
      b.position.set(cxr, -D / 2, z); world.add(b);
    }
    const wood = lam('#b88a56'), stone = lam('#cfcabc'), sand = lam('#c9a46e'), plank = lam('#d4a35a');
    for (const d of map.decks) {
      const sx = d.x1 - d.x0 + 0.04, sz = d.z1 - d.z0;
      if (d.kind === 'island') { // 바닥까지 이어진 바위섬
        const m = new THREE.Mesh(new THREE.BoxGeometry(sx, D, sz), sand);
        m.position.set((d.x0 + d.x1) / 2, -D / 2, (d.z0 + d.z1) / 2);
        world.add(m);
        continue;
      }
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.5, sz), d.kind === 'moving' ? plank.clone() : d.kind === 'bridge' ? wood : stone);
      if (d.kind === 'moving') {
        // 바깥쪽(벼랑) 끝을 축으로 섬 쪽으로 늘었다 줄었다
        const pivot = Math.abs(d.x0) > Math.abs(d.x1) ? d.x0 : d.x1;
        const gp = new THREE.Group();
        gp.position.set(pivot, -0.25, (d.z0 + d.z1) / 2);
        m.position.set((d.x0 + d.x1) / 2 - pivot, 0, 0);
        gp.add(m); world.add(gp);
        gp.userData.keep = true; // 움직이는 다리는 합치지 않음
        movingDecks.push({ gp, m, k: 1 });
        continue;
      }
      m.position.set((d.x0 + d.x1) / 2, -0.25, (d.z0 + d.z1) / 2);
      world.add(m);
    }
  }

  // 거점 표시 (색은 점령 상태에 따라 바뀜). 개인전에서는 숨김.
  if (map.site) {
    const st = map.site;
    siteGroup = new THREE.Group();
    siteGroup.userData.keep = true; // 색이 바뀌는 거점은 합치지 않음
    siteGroup.position.y = st.y || 0; // 거점이 2층에 있는 맵
    world.add(siteGroup);
    siteMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(st.x1 - st.x0, st.z1 - st.z0),
      new THREE.MeshBasicMaterial({ color: SITE_COLOR[0], transparent: true, opacity: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
    );
    siteMesh.rotation.x = -Math.PI / 2;
    siteMesh.position.set((st.x0 + st.x1) / 2, 0.02, (st.z0 + st.z1) / 2);
    siteGroup.add(siteMesh);
    const post = lam('#ffffff');
    for (const x of [st.x0, st.x1]) for (const z of [st.z0, st.z1]) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.6, 8), post);
      m.position.set(x, 1.3, z); siteGroup.add(m);
    }
  }

  // 상자, 벽, 창고, 지붕
  const KC = Object.assign({ tall: '#7d8494', low: '#c98f4e', wall: '#b4533f', roof: '#3d4350', trunk: '#7a5536' }, TH.kinds);
  const mats = {};
  for (const k in KC) mats[k] = lam(KC[k], k === 'rock' || k === 'hedge');
  const outer = lam(TH.outer);
  const addSolid = (x, z, sx, sz, y0, h) => solids.push({ x0: x - sx / 2, x1: x + sx / 2, y0, y1: y0 + h, z0: z - sz / 2, z1: z + sz / 2 });
  for (const b of map.boxes) {
    let m = DECO ? DECO.box(b) : null; // 꾸민 맵의 상자 모양 (그 맵이 모르는 종류는 null → 아래 기본 모양)
    if (m) { /* 위에서 만듦 */ } else if (b.kind === 'trunk') m = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.38, b.h, 10), mats.trunk);
    else if (b.kind === 'container') m = makeContainer(b);
    else if (b.kind === 'fountain') m = makeFountain(b, mats.fountain);
    else if (b.kind === 'hedge') m = new THREE.Mesh(hedgeGeo(b), hedgeMat(b));
    else m = new THREE.Mesh(new THREE.BoxGeometry(b.sx, b.h, b.sz), b.color ? cachedMat('box' + b.color + b.kind, () => lam(b.color, b.kind === 'rock')) : (mats[b.kind] || mats.tall));
    m.position.set(b.x, b.y0 + b.h / 2, b.z);
    world.add(m);
    if (!b.bars) addSolid(b.x, b.z, b.sx, b.sz, b.y0, b.h); // bars: 파이프 난간 (몸만 막고 탄환은 사이로 지나감)
    yield;
  }
  const H = map.wallH, T = 0.6;
  const wallAt = (x, z, sx, sz) => {
    if (!(DECO && DECO.ownWalls)) { // 루프탑은 유리 난간을 roofdeco.js가 그림 (막히는 건 그대로)
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, H, sz), outer);
      m.position.set(x, H / 2, z); world.add(m);
    }
    addSolid(x, z, sx, sz, 0, H);
  };
  wallAt(0, -map.d / 2 - T / 2, map.w + T * 2, T);
  wallAt(0, map.d / 2 + T / 2, map.w + T * 2, T);
  wallAt(-map.w / 2 - T / 2, 0, T, map.d);
  wallAt(map.w / 2 + T / 2, 0, T, map.d);

  // 나무: 줄기는 막히고, 잎은 머리 위 장식
  const leaf = lam('#2f8f4e', true), leaf2 = lam('#3da35a', true);
  if (DECO) for (const [ti, t] of map.trees.entries()) { world.add(DECO.tree(t, ti)); yield; } // 꾸민 맵의 나무 (벚나무·소나무, 단풍·올리브)
  for (const t of DECO ? [] : map.trees) {
    const c1 = new THREE.Mesh(new THREE.ConeGeometry(2.1, 3.2, 8), leaf);
    c1.position.set(t.x, 2.6 + 1.3, t.z);
    const c2 = new THREE.Mesh(new THREE.ConeGeometry(1.5, 2.6, 8), leaf2);
    c2.position.set(t.x, 2.6 + 3.1, t.z);
    world.add(c1, c2);
    if (map.br) { // 배틀로얄 맵: 나무 줄기 (막힘)
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 2.7, 8), mats.trunk);
      tr.position.set(t.x, 1.35, t.z); world.add(tr);
      addSolid(t.x, t.z, 0.6, 0.6, 0, 2.7);
      extraBlocks.push({ x: t.x, z: t.z, sx: 0.6, sz: 0.6, h: 2.7, y0: 0 });
    }
    yield;
  }

  // 부시: 밖에서는 안이 안 보이고, 안에서는 밖이 보임. 총알은 통과.
  // 겉면이 한 겹뿐인 울퉁불퉁한 덩어리라서, 안에 들어가면 면이 뒤집혀 보이지 않게 됨.
  const bc = TH.bush || ['#58b85c', '#4aa653'];
  const bm = [lam(bc[0], !TH.bushSmooth), lam(bc[1], !TH.bushSmooth)]; // 루프탑 그라스 화단은 매끈하게 (각지면 바위처럼 보임)
  for (const [bi, b] of map.bushes.entries()) {
    yield;
    if (DECO && DECO.ownBush) { DECO.bushFlowers(world, b, bi); continue; } // 덤불을 통째로 그리는 맵(민사고)
    const geo = TH.bushSmooth ? new THREE.IcosahedronGeometry(1, 2) : poly('i', 1, 2); // (각진 면은 법선을 그릴 때 계산하므로 가벼운 틀을 씀)
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const h = Math.sin(Math.round(x * 50) * 12.9898 + Math.round(y * 50) * 78.233 + Math.round(z * 50) * 37.719 + bi) * 43758.5453;
      const k = 0.86 + (h - Math.floor(h)) * 0.3; // 같은 위치의 꼭짓점은 같은 값 → 틈이 생기지 않음
      pos.setXYZ(i, x * k, y * k, z * k);
    }
    if (TH.bushSmooth) geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, bm[bi % 2]);
    m.scale.set(b.r, b.r * 0.95, b.r);
    m.position.set(b.x, 1.1, b.z);
    world.add(m);
    if (DECO) DECO.bushFlowers(world, b, bi); // 철쭉 꽃 · 그라스 잎과 이삭
  }
  yield;
  if (DECO) yield* DECO.build(world, map, camera); // 벚꽃: 연못·다리·팔각정·문·담 너머 풍경·하늘·꽃잎 / 루프탑: 풀·퍼걸러·카바나·유리 난간·도시·하늘
  yield* mergeStatic(world);
  world.add(splatIM = makeSplatLayer());
  buildBoxGrid();
  buildBushGrid();
  camera.far = map.br ? TH.fog[1] + 5 : 260; camera.updateProjectionMatrix();
  worldMap = map;
}
let worldMap = null; // 다 지은 맵 (짓는 중이면 null)
// 지금 맵(map · lite)을 다 지어 놓음. 이미 지어 둔 것이면 false. 대기실에서 짓던 중이면 남은 것만 이어서 지음
function buildWorld() {
  if (job && job.map === map && job.lite === lite && worldMap !== map) { try { while (worldMap !== map && !job.it.next().done); } catch (e) { console.warn('짓던 맵을 버리고 다시 지음', e); } }
  dropJob();
  if (worldMap === map && worldLite === lite && world) return false;
  for (const _ of worldSteps());
  return true;
}

// ---------- 맵 합치기: 움직이지 않는 조각들을 재질별로 하나로 묶음 ----------
// 맵이 수십~수백 조각이면 폰이 매 화면마다 그만큼 따로 그려야 함. 재질이 같은 조각을 한 덩어리로 합쳐서
// 그리는 횟수를 크게 줄임 (모양과 색은 그대로).
// 큰 맵은 50m 칸으로 나눠 합침 → 먼 칸은 아예 그리지 않음. 무늬 없는 재질은 색을 꼭짓점에 넣어 한 덩어리로.
const chunks = [];
const vcMats = {};
function vcMat(flat, side) { const k = (flat ? 1 : 0) + '|' + side; return vcMats[k] || (vcMats[k] = Object.assign(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: flat, side }), { userData: { shared: true } })); }
let cullN = 0;
function cullChunks() { // 안개 너머 칸은 그리지 않음
  if (!chunks.length || (cullN++ % 6)) return;
  const far = theme().fog[1] + 10, cx = camera.position.x, cz = camera.position.z;
  for (const ch of chunks) { const d = Math.hypot(ch.c.x - cx, ch.c.z - cz) - ch.r; ch.mesh.visible = d < far; }
}
// (아래 세 함수는 수만 번 도는 반복문. 작은 함수로 떼어 둬야 폰이 빨리 다듬어서 빠르게 돌림)
function putPoints(e, p, out, v, end, b) {
  for (; v < end; v++, b += 3) {
    const a = v * 3, x = p[a], y = p[a + 1], z = p[a + 2];
    out[b] = e[0] * x + e[4] * y + e[8] * z + e[12]; out[b + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; out[b + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
}
function putNormals(f, n, out, v, end, b) {
  for (; v < end; v++, b += 3) {
    const a = v * 3, X = n[a], Y = n[a + 1], Z = n[a + 2];
    const x = f[0] * X + f[3] * Y + f[6] * Z, y = f[1] * X + f[4] * Y + f[7] * Z, z = f[2] * X + f[5] * Y + f[8] * Z, k = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    out[b] = x * k; out[b + 1] = y * k; out[b + 2] = z * k;
  }
}
function putIndex(ix, out, i, end, d, w) {
  if (ix) for (; i < end; i++) out[w++] = ix[i] + d; else for (; i < end; i++) out[w++] = i + d;
  return w;
}
// 조각의 꼭짓점을 바로 마지막 자리에 옮겨 적음 (조각마다 복사본을 만들지 않음). 꼭짓점을 나눠 쓰는 모양(상자 · 공 · 잎)은 그대로 나눠 쓰게 둬서, 폰이 같은 점을 여러 번 계산하지 않음
function* mergeStatic(rootObj) {
  rootObj.updateMatrixWorld(true);
  const TILE = Math.max(map.w, map.d) > 150 ? 50 : 1e6;
  const buckets = new Map(), olds = [], info = new Map();
  const bb = new THREE.Box3(), cc = new THREE.Vector3(), nm = new THREE.Matrix3();
  const infoOf = (mt) => {
    let q = info.get(mt);
    if (q) return q;
    const plain = mt.isMeshLambertMaterial && !mt.map && !mt.transparent && !mt.vertexColors && !(mt.emissive && mt.emissive.getHex()); // 색을 꼭짓점에 넣음 → 색이 달라도 같은 덩어리
    const k = plain ? 'vc|' + (mt.flatShading ? 1 : 0) + '|' + mt.side : [mt.type, mt.color ? mt.color.getHexString() : '', mt.emissive ? mt.emissive.getHexString() : '', mt.map ? mt.map.uuid : '',
      mt.flatShading ? 1 : 0, mt.side, mt.transparent ? 1 : 0, mt.opacity, mt.depthWrite ? 1 : 0].join('|');
    info.set(mt, q = { k, plain, mt: plain ? vcMat(!!mt.flatShading, mt.side) : mt, c: plain ? mt.color : null });
    return q;
  };
  // geo의 삼각형 중 start부터 count개(점 번호 기준)를 재질 mt로
  const add = (geo, mt, m, start, count) => {
    if (!geo.attributes.normal) { if (geo.index) geo = geo.toNonIndexed(); geo.computeVertexNormals(); }
    const q = infoOf(mt), ix = geo.index;
    let v0 = 0, nv = geo.attributes.position.count;
    if (ix && count < ix.count) { // 상자의 한 면처럼 일부만 쓰면 그 점들만
      let hi = 0; v0 = Infinity;
      for (let i = start; i < start + count; i++) { const v = ix.getX(i); if (v < v0) v0 = v; if (v > hi) hi = v; }
      nv = hi - v0 + 1;
    }
    let tile = '';
    if (TILE < 1e5) { if (!geo.boundingBox) geo.computeBoundingBox(); bb.copy(geo.boundingBox).applyMatrix4(m).getCenter(cc); tile = Math.floor((cc.x + map.w / 2) / TILE) + ',' + Math.floor((cc.z + map.d / 2) / TILE); }
    const k = q.k + '|' + tile;
    let bk = buckets.get(k);
    if (!bk) buckets.set(k, bk = { mt: q.mt, parts: [], nv: 0, ni: 0, vc: q.plain });
    bk.parts.push({ geo, m, c: q.c, v0, nv, start, count }); bk.nv += nv; bk.ni += count;
  };
  const visit = (node) => {
    for (const ch of node.children) {
      if (ch.userData.keep) continue;
      if (ch.isMesh && !ch.isInstancedMesh) {
        const geo = ch.geometry, all = geo.index ? geo.index.count : geo.attributes.position.count;
        if (Array.isArray(ch.material) && geo.groups.length) for (const gr of geo.groups) add(geo, ch.material[gr.materialIndex], ch.matrixWorld, gr.start, gr.count);
        else add(geo, [].concat(ch.material)[0], ch.matrixWorld, 0, all);
        olds.push(ch);
      }
      visit(ch);
    }
  };
  visit(rootObj);
  yield;
  const made = [];
  let work = 0;
  for (const bk of buckets.values()) {
    const N = bk.nv, pos = new Float32Array(N * 3), nor = new Float32Array(N * 3), uv = bk.vc ? null : new Float32Array(N * 2), col = bk.vc ? new Float32Array(N * 3) : null;
    const idx = N > 65535 ? new Uint32Array(bk.ni) : new Uint16Array(bk.ni);
    let o = 0, w = 0;
    for (const pt of bk.parts) {
      const at = pt.geo.attributes, end = pt.v0 + pt.nv;
      putPoints(pt.m.elements, at.position.array, pos, pt.v0, end, o * 3);
      putNormals(nm.getNormalMatrix(pt.m).elements, at.normal.array, nor, pt.v0, end, o * 3);
      if (uv && at.uv) uv.set(at.uv.array.subarray(pt.v0 * 2, end * 2), o * 2);
      if (col) for (let b = o * 3, to = b + pt.nv * 3; b < to; b += 3) { col[b] = pt.c.r; col[b + 1] = pt.c.g; col[b + 2] = pt.c.b; }
      w = putIndex(pt.geo.index ? pt.geo.index.array : null, idx, pt.start, pt.start + pt.count, o - pt.v0, w);
      o += pt.nv;
      if ((work += pt.nv) > 1500) { work = 0; yield; }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, bk.mt);
    mesh.matrixAutoUpdate = false; // 움직이지 않음 → 매 화면 자리 계산을 건너뜀
    if (bk.mt.userData.last) mesh.renderOrder = 1; // 바닥은 다른 것 다음에
    if (TILE < 1e5) mesh.userData.tile = true; // 큰 맵의 조각 (멀리 있는 조각은 보일 때 올림. warmUp 참고)
    made.push(mesh);
    yield;
  }
  // 합친 조각과, 조각을 다 내준 빈 묶음(나무 · 정자 · 꽃 한 송이마다 하나씩)을 한 번에 치움. 남겨 두면 폰이 매 화면마다 그 자리를 다시 계산함
  const gone = new Set(olds);
  const prune = (node) => {
    const left = [];
    for (const ch of node.children) {
      if (gone.has(ch)) { ch.parent = null; continue; }
      if (!ch.userData.keep) { prune(ch); if (!ch.children.length && !(ch.isMesh || ch.isLine || ch.isPoints || ch.isSprite || ch.isLight)) { ch.parent = null; continue; } }
      left.push(ch);
    }
    node.children = left;
  };
  prune(rootObj);
  for (const m of olds) m.geometry.dispose();
  for (const mesh of made) {
    rootObj.add(mesh);
    if (TILE < 1e5) chunks.push({ mesh, c: mesh.geometry.boundingSphere.center.clone(), r: mesh.geometry.boundingSphere.radius });
  }
}

// 화물 컨테이너: 골진 철판 무늬 + 문짝 쪽 테두리
const ribCache = new Map();
function ribTexture(color) {
  let base = ribCache.get(color);
  if (!base) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = color; g.fillRect(0, 0, 64, 64);
    for (let x = 0; x < 64; x += 8) { g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x, 0, 3, 64); g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(x + 4, 0, 2, 64); }
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, 0, 64, 4); g.fillRect(0, 60, 64, 4);
    base = c;
    ribCache.set(color, base);
  }
  return base;
}
// 같은 색 컨테이너는 재질 하나를 같이 씀 (무늬 반복은 텍스처 대신 UV에 넣음 → 맵 합치기 가능)
const worldMatCache = new Map();
function cachedMat(key, make) { let m = worldMatCache.get(key); if (!m) { m = make(); worldMatCache.set(key, m); } return m; }
function scaleFaceUV(geo, face, rx, ry) { // BoxGeometry 면 하나(꼭짓점 4개)의 UV를 rx×ry 배
  const uv = geo.attributes.uv;
  for (let i = face * 4; i < face * 4 + 4; i++) uv.setXY(i, uv.getX(i) * rx, uv.getY(i) * ry);
  uv.needsUpdate = true;
}
function makeContainer(b) {
  const rib = cachedMat('rib' + b.color, () => {
    const t = new THREE.CanvasTexture(ribTexture(b.color));
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return new THREE.MeshLambertMaterial({ map: t });
  });
  const top = cachedMat('top' + b.color, () => new THREE.MeshLambertMaterial({ color: b.color }));
  const geo = new THREE.BoxGeometry(b.sx, b.h, b.sz);
  const ry = Math.max(1, Math.round(b.h / 2.6));
  // 면 순서: +x, -x, +y, -y, +z, -z
  for (const f of [0, 1]) scaleFaceUV(geo, f, Math.max(1, Math.round(b.sz / 1.2)), ry);
  for (const f of [4, 5]) scaleFaceUV(geo, f, Math.max(1, Math.round(b.sx / 1.2)), ry);
  return new THREE.Mesh(geo, [rib, rib, top, top, rib, rib]);
}

// 산울타리: 잎사귀 무늬 (크기에 맞게 반복)
let leafCanvas = null;
function hedgeMat(b) {
  if (!leafCanvas) {
    leafCanvas = document.createElement('canvas');
    leafCanvas.width = leafCanvas.height = 64;
    const g = leafCanvas.getContext('2d');
    g.fillStyle = '#2f7a3d'; g.fillRect(0, 0, 64, 64);
    let seed = 29;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 140; i++) {
      g.fillStyle = ['#255f30', '#3a8f49', '#2a6c37', '#47a055'][i % 4];
      g.beginPath(); g.ellipse(rnd() * 64, rnd() * 64, 2 + rnd() * 4, 1.5 + rnd() * 2.5, rnd() * 3, 0, Math.PI * 2); g.fill();
    }
  }
  return cachedMat('hedge', () => {
    const t = new THREE.CanvasTexture(leafCanvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return new THREE.MeshLambertMaterial({ map: t });
  });
}
function hedgeGeo(b) {
  const geo = new THREE.BoxGeometry(b.sx, b.h, b.sz);
  const rx = Math.max(1, Math.round(Math.max(b.sx, b.sz) / 1.5)), ry = Math.max(1, Math.round(b.h / 1.5));
  for (let f = 0; f < 6; f++) scaleFaceUV(geo, f, rx, ry);
  return geo;
}

function makeFountain(b, mat) {
  const g = new THREE.Group();
  const r = Math.min(b.sx, b.sz) / 2;
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, b.h, 20), mat);
  const water = new THREE.Mesh(new THREE.CircleGeometry(r * 0.85, 20), new THREE.MeshBasicMaterial({ color: '#6fc3ec' }));
  water.rotation.x = -Math.PI / 2; water.position.y = b.h / 2 + 0.01;
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.2, 10), mat);
  spout.position.y = b.h / 2 + 0.6;
  g.add(basin, water, spout);
  return g;
}

// 발 디딜 곳이 있는지 (서버와 같은 규칙)
function onGround(x, z) {
  for (const h of map.holes || []) if ((x - h.x) ** 2 + (z - h.z) ** 2 < h.r * h.r) return false;
  for (const q of map.pools || []) if (x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1) return false; // 연못 물 (네모)
  const R = map.river || map.canyon;
  if (!R || x <= R.x0 || x >= R.x1) return true;
  for (const d of map.decks) if (z >= d.z0 && z <= d.z1 && x >= d.x0 && x <= d.x1 && (d.kind !== 'moving' || bridgeOpen)) return true;
  return false;
}

function fallText(short) {
  if (map.pools && map.pools.length) { const w = map.waterName || '연못'; return short ? w + '에 빠짐' : w + '에 빠졌어요'; }
  if (map.holes && map.holes.length) return short ? '얼음에 빠짐' : '얼음 구멍에 빠졌어요';
  if (map.canyon) return short ? '협곡으로 추락' : '협곡으로 떨어졌어요';
  return short ? '강에 빠짐' : '강에 빠졌어요';
}

// 움직이는 다리: 펴짐/접힘 애니메이션, 접히기 직전 깜빡임, 남은 시간 표시
function updateBridges(dt) {
  if (!movingDecks.length) { if (els.brnote && els.brnote.style.display !== 'none') els.brnote.style.display = 'none'; return; }
  const secs = Math.ceil(bridgeLeft / 1000);
  for (const md of movingDecks) {
    md.k += ((bridgeOpen ? 1 : 0) - md.k) * Math.min(1, dt * 4);
    md.gp.scale.x = Math.max(0.02, md.k);
    md.gp.visible = md.k > 0.03;
    const warn = bridgeOpen && secs <= 3 && Math.floor(performance.now() / 250) % 2 === 0;
    md.m.material.emissive.set(warn ? '#7a2a10' : '#000000');
  }
  if (!els.brnote) return; // 큰 화면 중계에는 이 글자가 없음
  if (els.brnote.style.display !== 'block') els.brnote.style.display = 'block';
  setText(els.brnote, bridgeOpen ? '다리 접힘까지 ' + secs + '초' : '다리 펴짐까지 ' + secs + '초');
  const brCls = 'ui brnote' + (bridgeOpen && secs <= 5 ? ' warn' : '') + (bridgeOpen ? '' : ' closed');
  if (els.brnote.className !== brCls) els.brnote.className = brCls;
  if (bridgeOpen && secs <= 3 && secs !== lastBeep && me.alive && !ended) { lastBeep = secs; SFX.play('beep', secs === 1); }
  if (secs > 3) lastBeep = -1;
}

// 부시 안인지. 매 화면 나와 다른 사람 모두에 대해 물어보므로, 부시가 많은 맵(배틀로얄 300여 개)은 8m 칸으로 나눠 둔 표에서 근처 것만 봄
let bushGrid = null;
const BUSH_CELL = 8;
function buildBushGrid() {
  bushGrid = null;
  if (map.bushes.length < 24) return;
  bushGrid = new Map();
  for (const b of map.bushes) {
    const r = b.r * 0.8;
    for (let i = Math.floor((b.x - r) / BUSH_CELL); i <= Math.floor((b.x + r) / BUSH_CELL); i++) for (let j = Math.floor((b.z - r) / BUSH_CELL); j <= Math.floor((b.z + r) / BUSH_CELL); j++) {
      const key = i * 4096 + j, list = bushGrid.get(key);
      if (list) list.push(b); else bushGrid.set(key, [b]);
    }
  }
}
function inBush(x, z, y) {
  if (y > 1.5) return false; // 위층 · 다리 위는 부시 밖
  const list = bushGrid ? bushGrid.get(Math.floor(x / BUSH_CELL) * 4096 + Math.floor(z / BUSH_CELL)) : map.bushes;
  if (!list) return false;
  for (const b of list) { const dx = x - b.x, dz = z - b.z, r = b.r * 0.8; if (dx * dx + dz * dz < r * r) return true; }
  return false;
}

function makeMg() {
  const g = new THREE.Group();
  const dark = new THREE.MeshLambertMaterial({ color: '#2b2e38' });
  const steel = new THREE.MeshLambertMaterial({ color: '#70757f' });
  const hot = new THREE.MeshLambertMaterial({ color: '#ff8a2e' });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.13, 0.5), dark);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 10), steel);
  barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.02, -0.48);
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.1, 14), hot);
  drum.rotation.z = Math.PI / 2; drum.position.set(0, -0.12, -0.05);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.08), dark);
  grip.position.set(0, -0.13, 0.17); grip.rotation.x = 0.25;
  g.add(body, barrel, drum, grip);
  return g;
}

function makeLauncher() {
  const g = new THREE.Group();
  const olive = new THREE.MeshLambertMaterial({ color: '#5d6b3a' });
  const dark = new THREE.MeshLambertMaterial({ color: '#23252f' });
  const warn = new THREE.MeshLambertMaterial({ color: '#ffc21a' });
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.95, 14), olive);
  tube.rotation.x = Math.PI / 2; tube.position.z = -0.15;
  const mouth = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.08, 0.14, 14), dark);
  mouth.rotation.x = Math.PI / 2; mouth.position.z = -0.66;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 14), warn);
  band.rotation.x = Math.PI / 2; band.position.z = -0.45;
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.08), dark);
  grip.position.set(0, -0.11, 0.0); grip.rotation.x = 0.2;
  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.07, 0.1), dark);
  sight.position.set(0, 0.1, -0.05);
  g.add(tube, mouth, band, grip, sight);
  return g;
}

function makePistol() {
  const g = new THREE.Group();
  const dark = new THREE.MeshLambertMaterial({ color: '#2b2e38' });
  const slide = new THREE.MeshLambertMaterial({ color: '#8a91a0' });
  const pink = new THREE.MeshLambertMaterial({ color: '#ff5fa2' });
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.3), slide); top.position.set(0, 0.03, -0.12);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.17, 0.08), dark); grip.position.set(0, -0.08, 0.0); grip.rotation.x = 0.28;
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.05, 8), pink); tip.rotation.x = Math.PI / 2; tip.position.set(0, 0.03, -0.29);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 0.09), dark); guard.position.set(0, -0.04, -0.06);
  g.add(top, grip, tip, guard);
  return g;
}
function makeSniperItem() {
  const g = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: '#7a5233' }), dark = new THREE.MeshLambertMaterial({ color: '#23252f' }), lens = new THREE.MeshLambertMaterial({ color: '#9be7ff', emissive: '#1f5a70' });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 0.7), wood);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.6, 8), dark); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.02, -0.62);
  const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 10), dark); scope.rotation.x = Math.PI / 2; scope.position.set(0, 0.11, -0.1);
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.035, 10), lens); glass.position.set(0, 0.11, -0.26); glass.rotation.y = Math.PI;
  g.add(body, barrel, scope, glass);
  return g;
}
function makeRifleItem() {
  const g = new THREE.Group();
  const blue = new THREE.MeshLambertMaterial({ color: '#2f8bff' }), dark = new THREE.MeshLambertMaterial({ color: '#23252f' }), pink = new THREE.MeshLambertMaterial({ color: '#ff5fa2' });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.5), blue);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.35, 10), dark); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.02, -0.42);
  const hopper = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), pink); hopper.position.set(0, 0.14, -0.02);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.15, 0.08), dark); grip.position.set(0, -0.12, 0.12); grip.rotation.x = 0.25;
  g.add(body, barrel, hopper, grip);
  return g;
}
function makeBandage() {
  const g = new THREE.Group();
  const white = new THREE.MeshLambertMaterial({ color: '#f4f1ea' }), red = new THREE.MeshLambertMaterial({ color: '#ff3d3d', emissive: '#5a0000' });
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.2, 16), white); roll.rotation.z = Math.PI / 2;
  const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.2), red); c1.position.y = 0.2;
  const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.06), red); c2.position.y = 0.2; c2.scale.set(1, 0.3, 1);
  const c3 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.24), red); c3.position.y = 0.2; c3.rotation.y = Math.PI / 2;
  g.add(roll, c1, c3);
  return g;
}
// 보호막: 파란 방패, 투명: 보라색 유령 물약 (빙글빙글 도는 모형만. 바닥 고리는 buildItemLayer가 모든 아이템 것을 한 번에 그림)
const ITEM_COLOR = { shield: '#46a0ff', mg: '#ff8a2e', mgun: '#ff8a2e', rifle: '#4fe0c8', sniper: '#9be7ff', rpgun: '#ffc21a', band: '#ff6a6a' };
function makeItem(kind) {
  const spin = new THREE.Group();
  const color = ITEM_COLOR[kind] || '#a878ff';
  const extra = { rifle: makeRifleItem, sniper: makeSniperItem, rpgun: makeLauncher, band: makeBandage }[kind];
  if (extra) {
    const g2 = extra();
    g2.scale.setScalar(kind === 'band' ? 1.3 : kind === 'rpgun' ? 1.3 : 1.5);
    if (kind === 'rpgun') g2.rotation.z = 0.35;
    spin.add(g2);
  } else if (kind === 'mg' || kind === 'mgun') {
    const g2 = makeMg();
    g2.scale.setScalar(1.5);
    spin.add(g2);
  } else if (kind === 'shield') {
    const face = new THREE.MeshLambertMaterial({ color, emissive: '#123d7a' });
    const rim = new THREE.MeshLambertMaterial({ color: '#e8f3ff' });
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.08, 6), face);
    plate.rotation.x = Math.PI / 2;
    const edge = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.035, 6, 6), rim);
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), rim);
    boss.position.z = 0.05;
    spin.add(plate, edge, boss);
  } else {
    const glass = new THREE.MeshLambertMaterial({ color, emissive: '#3b1a7a', transparent: true, opacity: 0.8 });
    const cork = new THREE.MeshLambertMaterial({ color: '#c9a06a' });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), glass);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.18, 12), glass);
    neck.position.y = 0.27;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.09, 12), cork);
    top.position.y = 0.4;
    const eyeM = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const e1 = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), eyeM), e2 = e1.clone();
    e1.position.set(-0.07, 0.03, 0.22); e2.position.set(0.07, 0.03, 0.22);
    spin.add(body, neck, top, e1, e2);
  }
  return spin;
}

// ---------- 모형 합치기 ----------
// 여러 조각(조각마다 재질이 다름)으로 만든 작은 모형을 모양 하나로 합쳐서 한 번에 그림. 조각마다 달랐던 색은 꼭짓점 색으로,
// 스스로 빛나는 색(emissive)과 빛을 안 받는 조각(MeshBasicMaterial)은 꼭짓점의 '빛나는 색'(aGlow)으로 적어 둠 → 보이는 모습은 그대로.
// pick(재질)을 주면 그 조각만 (예: 투명한 조각만 따로)
const BLACK = new THREE.Color(0, 0, 0);
function bake(obj, pick) {
  obj.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert(), rel = new THREE.Matrix4();
  const pos = [], nor = [], col = [], glow = [];
  obj.traverse((o) => {
    if (!o.isMesh || (pick && !pick(o.material))) return;
    const mt = o.material, g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(rel.multiplyMatrices(inv, o.matrixWorld));
    const c = mt.isMeshBasicMaterial ? BLACK : mt.color, e = mt.isMeshBasicMaterial ? mt.color : mt.emissive || BLACK;
    const P = g.attributes.position.array, N = g.attributes.normal.array;
    for (let i = 0; i < P.length; i += 3) { pos.push(P[i], P[i + 1], P[i + 2]); nor.push(N[i], N[i + 1], N[i + 2]); col.push(c.r, c.g, c.b); glow.push(e.r, e.g, e.b); }
    g.dispose();
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 3));
  out.computeBoundingSphere();
  out.userData.shared = true; // 여럿이 같이 쓰는 모양 → 하나가 사라져도 지우지 않음
  return out;
}
// 합친 모형이 쓰는 재질 (모두 같이 씀). opacity가 1보다 작으면 반투명 (물약 유리)
// (여러 개를 한 번에 그리는 것(inst)과 하나씩 그리는 것은 재질을 따로 둠: 한 재질을 두 가지로 같이 쓰면 three가 매 화면마다 셰이더를 다시 고르느라 시간을 씀)
const bakeMats = {};
function bakeMat(opacity = 1, inst = false) {
  const key = opacity + (inst ? 'i' : '');
  let m = bakeMats[key];
  if (!m) {
    m = bakeMats[key] = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: opacity < 1, opacity });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aGlow;\nvarying vec3 vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGlow;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vGlow;');
    };
    m.customProgramCacheKey = () => 'pp-bake-1';
    m.userData.shared = true;
  }
  return m;
}
const baked = (obj) => new THREE.Mesh(bake(obj), bakeMat());

// ---------- 아이템 그리기 ----------
// 같은 종류 아이템은 몇 개가 깔려 있든 한 번에 그림 (InstancedMesh), 바닥 고리는 모든 종류를 합쳐 한 번.
// 예전에는 아이템 하나가 조각 4~7개 + 고리였고 조각마다 따로 그렸음. 배틀로얄처럼 100개 가까이 깔리면
// 안 보이는 것까지 폰이 매 화면마다 수백 조각의 자리를 다시 계산했음. 이제 아이템은 자리(x, y, z)만 기억함.
function buildItemLayer() {
  const inst = (geo, mt, max) => {
    const m = new THREE.InstancedMesh(geo, mt, max);
    m.count = 0; m.visible = false; m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m);
    return m;
  };
  const kinds = ITEM_KINDS.map((kind) => {
    const src = makeItem(kind), meshes = [];
    const solid = bake(src, (mt) => !mt.transparent), clear = bake(src, (mt) => mt.transparent);
    if (solid.attributes.position.count) meshes.push(inst(solid, bakeMat(1, true), ITEM_MAX));
    if (clear.attributes.position.count) meshes.push(inst(clear, bakeMat(0.8, true), ITEM_MAX));
    return { meshes, color: new THREE.Color(ITEM_COLOR[kind] || '#a878ff'), n: 0 };
  });
  // (양면 + 반투명이면 three가 뒷면 · 앞면을 따로 두 번 그리고 그때마다 셰이더를 다시 고름. 납작한 고리는 한 번에 그려도 똑같아서 forceSinglePass)
  const ringMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, side: THREE.DoubleSide, forceSinglePass: true });
  const ring = inst(new THREE.RingGeometry(0.45, 0.6, 28).rotateX(-Math.PI / 2), ringMat, ITEM_MAX * 3);
  ring.renderOrder = -0.5; // 바닥에 붙은 고리는 다른 반투명한 것들보다 먼저 그림 (발밑 그림자 다음)
  ring.setColorAt(0, kinds[0].color); ring.instanceColor.setUsage(THREE.DynamicDrawUsage);
  return { kinds, ring };
}
const _iq = new THREE.Quaternion(), _ip = new THREE.Vector3(), _im = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1), Y_AXIS = new THREE.Vector3(0, 1, 0);
// 매 화면: 가까운 아이템만 골라 자리를 적음 (빙글빙글 돌면서 둥실둥실). 먼 것은 그리지 않음
function drawItems(tt) {
  const L = itemLayer, far2 = brMode ? 1225 : 3600, cam = camera.position;
  for (const k of L.kinds) k.n = 0;
  let rn = 0;
  if (items.size) {
    const bob = 0.55 + Math.sin(tt * 3) * 0.08, rmax = L.ring.instanceMatrix.count;
    _iq.setFromAxisAngle(Y_AXIS, tt * 2);
    for (const it of items.values()) {
      const dx = it.x - cam.x, dy = it.y - cam.y, dz = it.z - cam.z;
      if (dx * dx + dy * dy + dz * dz > far2) continue;
      const k = L.kinds[it.k];
      if (k.n < ITEM_MAX) { _im.compose(_ip.set(it.x, it.y + bob, it.z), _iq, ONE); for (const m of k.meshes) m.setMatrixAt(k.n, _im); k.n++; }
      if (rn < rmax) { L.ring.setMatrixAt(rn, _im.makeTranslation(it.x, it.y + 0.03, it.z)); L.ring.setColorAt(rn, k.color); rn++; }
    }
  }
  for (const k of L.kinds) for (const m of k.meshes) {
    if (!k.n && !m.count) continue;
    m.count = k.n; m.visible = k.n > 0;
    if (k.n) { m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, k.n * 16); m.instanceMatrix.needsUpdate = true; }
  }
  if (rn || L.ring.count) {
    L.ring.count = rn; L.ring.visible = rn > 0;
    if (rn) {
      L.ring.instanceMatrix.clearUpdateRanges(); L.ring.instanceMatrix.addUpdateRange(0, rn * 16); L.ring.instanceMatrix.needsUpdate = true;
      L.ring.instanceColor.clearUpdateRanges(); L.ring.instanceColor.addUpdateRange(0, rn * 3); L.ring.instanceColor.needsUpdate = true;
    }
  }
}

// 바닥에 놓인 큰 RPG (개인전 · 팀전 가운데에 나오는 것): 발사기 모형 한 덩어리 + 고리
function makeRpgItem() {
  const g = new THREE.Group();
  const spin = new THREE.Group();
  const geo = fxGeo('rpgItem', () => { const src = new THREE.Group(), l = makeLauncher(); l.scale.setScalar(2.4); l.rotation.z = 0.35; src.add(l); return bake(src); });
  spin.add(new THREE.Mesh(geo, bakeMat()));
  if (!FX.rpgRingMat) { FX.rpgRingMat = new THREE.MeshBasicMaterial({ color: '#ffc21a', transparent: true, opacity: 0.75, side: THREE.DoubleSide, forceSinglePass: true }); FX.rpgRingMat.userData.shared = true; }
  const ring = new THREE.Mesh(fxGeo('rpgRing', () => new THREE.RingGeometry(0.8, 1.05, 32)), FX.rpgRingMat);
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03;
  g.add(spin, ring);
  g.userData.spin = spin;
  return g;
}

// 내 1인칭 기본 총: 고른 스킨으로 만듦 (다른 사람 화면에는 언제나 기본 총)
let gunSkin = null;
function setGunSkin(skin, color) {
  if (gun && gunSkin === skin) { gun.userData.tint.color.set(color); return; }
  if (gun) { camera.remove(gun); disposeGroup(gun); }
  gunSkin = skin;
  gun = skin === 'default' ? makeGun(color) : makeSkinGun(skin, color);
  gun.scale.setScalar(0.52);
  gun.position.set(GUN_X, GUN_Y, GUN_Z);
  gun.traverse((x) => {
    if (!x.material) return;
    if (x.material.userData.shared) { x.material = x.material.clone(); x.material.userData = {}; } // 투명해질 때 다른 캐릭터 총까지 바뀌지 않게 내 총만 따로
    x.material.userData.op0 = x.material.opacity; x.material.userData.tr0 = x.material.transparent;
  });
  camera.add(gun);
}

// 여러 조각을 모양 하나로 합침 (색이 있으면 꼭짓점 색으로 넣음) — 캐릭터를 적은 횟수로 그리기 위해
function mergeParts(parts, withColor) {
  const geos = parts.map(([geo, px, py, pz, rx, sx, sy, sz, color]) => {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone());
    const m = new THREE.Matrix4().compose(new THREE.Vector3(px || 0, py || 0, pz || 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, 0, 0)), new THREE.Vector3(sx || 1, sy || 1, sz || 1));
    g.applyMatrix4(m);
    if (withColor) { const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
    geo.dispose();
    return g;
  });
  const n = geos.reduce((a, g) => a + g.attributes.position.count, 0);
  const out = new THREE.BufferGeometry();
  for (const name of withColor ? ['position', 'normal', 'color'] : ['position', 'normal']) {
    const arr = new Float32Array(n * 3); let off = 0;
    for (const g of geos) { arr.set(g.attributes[name].array, off); off += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  geos.forEach((g) => g.dispose());
  out.computeBoundingSphere();
  out.userData.shared = true;
  return out;
}
// 모든 캐릭터·기본 총이 같이 쓰는 모양과 재질 (한 번만 만듦)
let SHARED = null;
function shared() {
  if (SHARED) return SHARED;
  const dark = new THREE.MeshLambertMaterial({ color: '#23252f' }); dark.userData.shared = true;
  const hopperGeo = new THREE.SphereGeometry(0.1, 14, 10); hopperGeo.userData.shared = true;
  SHARED = {
    dark, hopperGeo,
    gunGeo: mergeParts([ // 총 몸통 + 총열 + 손잡이
      [new THREE.BoxGeometry(0.09, 0.12, 0.42)],
      [new THREE.CylinderGeometry(0.022, 0.022, 0.34, 10), 0, 0.02, -0.36, Math.PI / 2],
      [new THREE.BoxGeometry(0.07, 0.17, 0.08), 0, -0.13, 0.1, 0.25],
    ]),
  };
  return SHARED;
}
function makeGun(color) {
  const S = shared();
  const g = new THREE.Group();
  const tint = new THREE.MeshLambertMaterial({ color });
  const hopper = new THREE.Mesh(S.hopperGeo, tint);
  hopper.scale.set(1, 0.85, 1.35); hopper.position.set(0, 0.14, 0.02);
  g.add(new THREE.Mesh(S.gunGeo, S.dark), hopper);
  g.userData.tint = tint;
  return g;
}

function nameSprite(name) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.font = '900 64px ' + FONT;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 12; g.strokeStyle = 'rgba(20,21,28,.85)'; g.lineJoin = 'round';
  g.strokeText(name, 256, 64); g.fillStyle = '#fff'; g.fillText(name, 256, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true }));
  s.scale.set(2.2, 0.55, 1);
  return s;
}

// 아군 표시: 작은 화살표 + 닉네임. 벽 너머에서도 보이고, 거리와 상관없이 같은 크기
function allyMarker(name, team) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 160;
  const g = c.getContext('2d');
  const col = TEAM_COLOR[team] || '#ffffff';
  g.font = '900 54px ' + FONT;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round'; g.lineWidth = 10; g.strokeStyle = 'rgba(20,21,28,.8)';
  g.strokeText(name, 256, 48); g.fillStyle = col; g.fillText(name, 256, 48);
  // 아래를 가리키는 꺾쇠(V)
  g.beginPath(); g.moveTo(226, 98); g.lineTo(256, 126); g.lineTo(286, 98);
  g.lineCap = 'round'; g.lineWidth = 22; g.strokeStyle = 'rgba(20,21,28,.8)'; g.stroke();
  g.lineWidth = 11; g.strokeStyle = col; g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, opacity: 0.92 }));
  s.scale.set(0.34, 0.106, 1);
  s.center.set(0.5, 0.1); // 화살표 끝이 머리 위를 가리키도록
  s.renderOrder = 999;
  s.position.y = 2.0;
  return s;
}

// ---------- 깃발 뺏기: 3D 깃발 ----------
function flagMarker(team) { // 벽 너머로도 보이는 깃발 표시
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const col = TEAM_COLOR[team];
  g.lineJoin = 'round'; g.lineCap = 'round';
  g.strokeStyle = 'rgba(20,21,28,.85)'; g.lineWidth = 22;
  g.beginPath(); g.moveTo(80, 220); g.lineTo(80, 40); g.stroke();
  g.beginPath(); g.moveTo(84, 44); g.lineTo(200, 84); g.lineTo(84, 124); g.closePath(); g.stroke();
  g.strokeStyle = '#ffffff'; g.lineWidth = 10;
  g.beginPath(); g.moveTo(80, 220); g.lineTo(80, 40); g.stroke();
  g.fillStyle = col; g.beginPath(); g.moveTo(84, 44); g.lineTo(200, 84); g.lineTo(84, 124); g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false }));
  sp.scale.set(0.075, 0.075, 1); sp.center.set(0.31, 0.1); sp.renderOrder = 998; sp.position.y = 3.1;
  return sp;
}
function makeFlag(team) {
  const g = new THREE.Group();
  const col = TEAM_COLOR[team];
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 8), new THREE.MeshLambertMaterial({ color: 0xdddddd }));
  pole.position.y = 1.3;
  const clothGeo = new THREE.PlaneGeometry(1.1, 0.7, 8, 1);
  clothGeo.translate(0.55, 0, 0);
  const cloth = new THREE.Mesh(clothGeo, new THREE.MeshLambertMaterial({ color: col, side: THREE.DoubleSide, emissive: col, emissiveIntensity: 0.25 }));
  cloth.position.set(0.05, 2.2, 0);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshLambertMaterial({ color: 0xffd84a }));
  knob.position.y = 2.65;
  g.add(pole, cloth, knob);
  const mk = flagMarker(team); g.add(mk);
  // 기지 표시: 바닥의 팀 색 고리
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.5, 40), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75, side: THREE.DoubleSide, forceSinglePass: true }));
  ring.rotation.x = -Math.PI / 2;
  const pad = new THREE.Mesh(new THREE.CircleGeometry(1.15, 40), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.18 }));
  pad.rotation.x = -Math.PI / 2;
  const base = new THREE.Group(); base.add(ring, pad);
  return { group: g, cloth, base, marker: mk, team };
}
function setupFlags(snap) {
  removeFlags();
  if (!ctfMode || !snap.ctf || !snap.ctf.bases) return;
  flagObjs = {};
  for (const t of ['blue', 'red']) {
    const f = makeFlag(t), b = snap.ctf.bases[t];
    f.bx = b[0]; f.bz = b[1]; f.by = b[2] || 0; // (세 번째: 깃발이 있는 층 높이)
    f.group.position.set(b[0], f.by, b[1]);
    f.base.position.set(b[0], f.by + 0.03, b[1]);
    scene.add(f.group, f.base);
    flagObjs[t] = f;
  }
  flagState = ['blue', 'red'].map((t) => [0, flagObjs[t].bx, flagObjs[t].bz, 0, 0, flagObjs[t].by]);
}
function removeFlags() {
  if (!flagObjs) return;
  for (const t in flagObjs) { const f = flagObjs[t]; scene.remove(f.group, f.base); disposeGroup(f.group); disposeGroup(f.base); }
  flagObjs = null; flagState = null; carriers = new Set(); iCarry = false;
}
function updateFlags(dt, now) {
  if (!flagObjs || !flagState) return;
  const my = api.me();
  ['blue', 'red'].forEach((t, i) => {
    const f = flagObjs[t], st = flagState[i];
    let x = st[1], z = st[2], y = st[5] || 0, show = true;
    if (st[0] === 1) {
      if (my && st[3] === my.id) { show = false; x = me.x; z = me.z; }
      else { const o = others.get(st[3]); if (o) { x = o.group.position.x; z = o.group.position.z; y = o.group.position.y + 0.6; if (o.hp <= 0) show = false; } }
    }
    f.group.visible = show;
    f.group.position.set(x, y, z);
    f.group.rotation.y = st[0] === 1 ? 0 : now * 0.0006;
    // 깃발이 바람에 펄럭임
    const pos = f.cloth.geometry.attributes.position;
    for (let k = 0; k < pos.count; k++) { const px = pos.getX(k); pos.setZ(k, Math.sin(px * 5 - now * 0.008) * 0.08 * px); }
    pos.needsUpdate = true;
  });
}
function renderCtf(cf, cs, left) {
  flagState = cf;
  const my = api.me();
  carriers = new Set(cf.filter((f) => f[0] === 1).map((f) => f[3]));
  const carryNow = !!(my && carriers.has(my.id));
  if (carryNow !== iCarry) { iCarry = carryNow; els.carry.classList.toggle('on', iCarry); }
  const sig = [cs[0], cs[1], cf[0][0], cf[0][4], cf[1][0], cf[1][4], left === -1].join('|');
  if (sig === ctfSig) return; // 보이는 내용이 바뀔 때만 다시 그림
  ctfSig = sig;
  els.cb.textContent = cs[0]; els.cr.textContent = cs[1];
  els.cb.style.color = TEAM_COLOR.blue; els.cr.style.color = TEAM_COLOR.red;
  const lab = (f) => (f[0] === 0 ? '기지' : f[0] === 1 ? '뺏김' : '떨어짐 ' + f[4]);
  [[els.cfb, cf[0]], [els.cfr, cf[1]]].forEach(([el, f]) => { el.textContent = lab(f); el.className = 'fs ' + (el === els.cfb ? 'fb' : 'fr') + (f[0] === 1 ? ' taken' : f[0] === 2 ? ' drop' : ''); });
  els.cst.textContent = left === -1 ? '연장전 · 다음 득점이나 킬로 승부!' : '';
}
function onFlagMsg(m) {
  const by = m.by ? playerInfo(m.by) : null, my = api.me();
  const T = { blue: '블루', red: '레드' };
  const mineTeam = m.team === myTeam;
  if (m.ev === 'take') { feed((by ? by.name : '') + '이(가) ' + T[m.team] + ' 깃발을 가져갔다!', my && by && by.id === my.id); SFX.play(mineTeam ? 'alarm' : 'pickup'); }
  else if (m.ev === 'drop') { feed(T[m.team] + ' 깃발이 떨어졌다', false); SFX.play('beep'); }
  else if (m.ev === 'return') { feed(by ? by.name + '이(가) ' + T[m.team] + ' 깃발을 되찾았다' : T[m.team] + ' 깃발이 기지로 돌아갔다', my && by && by.id === my.id); SFX.play('shield'); }
  else if (m.ev === 'cap') { feed(T[m.team] + ' 팀 득점! (' + (by ? by.name : '') + ')', my && by && by.id === my.id); SFX.play(m.team === myTeam ? 'capture' : 'hurt'); }
  else if (m.ev === 'sudden') { feed('연장전! 다음 득점이나 킬로 승부', false); SFX.play('alarm'); }
}

// 보호막(파랑) · 부활 직후 무적(흰색)일 때 캐릭터를 감싸는 막: 모양 하나 · 재질 둘을 모두가 같이 씀
let BUBBLE = null;
function bubbleParts() {
  if (!BUBBLE) {
    const mk = (color, opacity) => { const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }); m.userData.shared = true; return m; };
    const geo = new THREE.SphereGeometry(1, 20, 14); geo.userData.shared = true;
    BUBBLE = { geo, shield: mk('#46a0ff', 0.18), safe: mk('#ffffff', 0.32) };
  }
  return BUBBLE;
}
// 다른 플레이어: 캐릭터 모양은 avatar.js (옷 = 플레이어 색 · 팀전은 팀 색, 머리 모양 · 머리색 · 피부색은 이름으로. 가벼운 그래픽이면 단순한 모양)
// 몸 · 팔 · 다리 · 든 총 · RPG까지 한 번에 그림 (자세는 매 화면 av.animate가 정함), 발밑 그림자는 shadows가 모두의 것을 한 번에
function makeAvatar(info) {
  const color = dispColor(info);
  const av = makeCharacter(info, color, { lite });
  const g = av.group;
  const label = nameSprite(info.name);
  label.position.y = 2.15;
  const B = bubbleParts();
  const bubble = new THREE.Mesh(B.geo, B.shield);
  bubble.scale.set(0.75, 1.05, 0.75); bubble.position.y = 0.95; bubble.visible = false;
  g.add(label, bubble);
  scene.add(g);
  return { group: g, av, mat: av.mat, label, bubble, shield: 0, invis: false, id: info.id, name: info.name, color, team: info.team, bot: !!info.bot, hp: 100, flash: 0,
    x: 0, z: 0, yaw: 0, pitch: 0, buf: [], peaks: [], want: 60, interp: 0, cx: 0, cz: 0, cy: 0, cyaw: 0, cpitch: 0, safe: false, mv: 0, far: false };
}

function markAlly(o) { // 아군 화살표 + 닉네임
  if (o.marker) { o.group.remove(o.marker); o.marker.material.map.dispose(); o.marker.material.dispose(); }
  o.marker = allyMarker(o.name, o.team); o.markerTeam = o.team; o.group.add(o.marker);
}
function disposeGroup(g) {
  g.traverse((o) => {
    if (o.geometry && !o.isSprite && !o.geometry.userData.shared) o.geometry.dispose(); // (이름표 Sprite의 모양은 three가 모두 같이 쓰는 것)
    if (o.material) for (const mt of [].concat(o.material)) if (!mt.userData.shared) { if (mt.map) mt.map.dispose(); mt.dispose(); }
  });
  scene.remove(g);
}

// ---------- 화면 방향 ----------
// 세로로 인식되는 폰(화면 회전 잠금)에서도 가로 화면으로 보이도록 통째로 90도 돌려서 그림

function layout() {
  if (!root) return;
  vw = window.innerWidth;
  const vh = window.innerHeight;
  rotated = !PC && vh > vw;
  gw = rotated ? vh : vw;
  gh = rotated ? vw : vh;
  root.style.width = gw + 'px';
  root.style.height = gh + 'px';
  root.style.transform = rotated ? 'translate(' + vw + 'px,0) rotate(90deg)' : 'none';
  root.classList.toggle('rot', rotated);
  measureSafe();
  root.classList.toggle('short', !PC && gh - safe.t - safe.b < 370);
  if (renderer) {
    applyQuality();
    camera.aspect = gw / gh;
    camera.updateProjectionMatrix();
  }
  if (stick.id === null) restStick();
  fitResult();
}

// 노치·홈바 안전 여백 (게임 화면 기준 px) — 조이스틱 기본 자리를 그 안쪽에 둠
let safe = { t: 0, r: 0, b: 0, l: 0 };
function measureSafe() {
  const p = els.saprobe;
  if (!p || !p.offsetWidth) return;
  safe = { t: p.offsetTop, l: p.offsetLeft, r: gw - p.offsetLeft - p.offsetWidth, b: gh - p.offsetTop - p.offsetHeight };
}
function restStick() { placeStick(96 + safe.l, gh - 96 - safe.b, 0, 0); }

// 화면 크기에 맞는 최대 배율 × 자동 조절 값(quality, 0.3~1)
let quality = 1, fpsShown = 0, frames = 0, fpsAt = 0, pingMs = null;
let bufW = 0, bufH = 0; // 지금 그리는 판의 크기 (게임 화면 px)
// 자동 조절 상태. n·sum: 재는 중인 1초, skip: 이때까지는 재지 않음, slow·ok: 느림 / 여유가 이어진 횟수(초), wait: 올려 보기까지 기다릴 초,
// probe: 올려 보는 중(back = 되돌아갈 값), from: 낮추기 시작했을 때의 값과 속도, hold: 이때까지는 낮추지 않음
const qt = { n: 0, sum: 0, skip: 0, slow: 0, ok: 0, wait: Q_UP_WAIT, probe: null, from: null, hold: 0, holdSec: Q_HOLD };
let pingBuf = [], pingTimer = 0, gapMax = 0; // 통신 지연 표본(최근 4개), 지연 재는 타이머, 최근 1초에서 화면이 가장 길게 멈춘 시간
// 와이파이 끊김: 서버 소식이 '가장 빨리 올 때'보다 얼마나 늦게 왔는지의 최근 최댓값 (평균 지연이 짧아도 가끔 크게 늦으면 여기 잡힘)
let lateMax = 0, spikePrev = 0, spikeNow = 0, netBadRun = 0, netTold = false, netSentAt = 0;
function applyQuality() {
  const dpr = window.devicePixelRatio || 1;
  const cap = Math.sqrt(MAX_PIXELS / Math.max(1, gw * gh));
  const ratio = Math.max(0.35, Math.min(dpr, 2, cap) * quality);
  if (bufW === gw && bufH === gh && Math.abs(renderer.getPixelRatio() - ratio) <= 0.01) return;
  bufW = gw; bufH = gh;
  renderer.setDrawingBufferSize(gw, gh, ratio); // 크기와 배율을 한 번에 바꿈 (예전엔 따로 바꿔서 그리는 판을 두 번 다시 만들었음)
}
// 매 화면 불림. 최근 약 1초의 평균 간격으로 판단함.
// 예전 방식의 문제: '평균 15ms보다 빠르면 올림'이었는데 60Hz 폰은 아무리 여유가 있어도 16.7ms라서 한번 내려간 선명도가 다시는 안 올라갔고,
// 시작할 때나 맵을 만들 때 한두 장 멈춘 것만으로도 내려갔음(판을 거듭할수록 흐려짐). 절전 모드처럼 화면이 초당 30장에 묶인 폰은 얻는 것 없이 바닥까지 흐려졌음.
function tuneQuality(frameMs, t) {
  // 한 장이 크게 멈춘 것(맵 만들기 · 다른 앱에 갔다 옴)은 선명도와 상관없으니 세지 않고, 그 직후 잠깐도 건너뜀
  if (frameMs > 250) { qt.n = 0; qt.sum = 0; qt.skip = t + 500; return; }
  if (t < qt.skip) return;
  qt.n++; qt.sum += frameMs;
  if (qt.sum < 1000) return;
  const ms = qt.sum / qt.n; qt.n = 0; qt.sum = 0;
  const slow = ms > Q_SLOW_MS, ok = ms < Q_OK_MS;
  const set = (q) => { quality = q; applyQuality(); qt.skip = t + 400; qt.slow = 0; qt.ok = 0; }; // 바꾼 직후 잠깐은 재지 않음
  if (qt.probe) { // 한 칸 올려 보는 중: 3초 안에 느려지면 이 폰은 못 버티는 것 → 되돌리고 다음엔 더 오래 기다렸다가 해 봄
    if (slow) { const back = qt.probe.back; qt.probe = null; qt.wait = Math.min(Q_UP_WAIT_MAX, qt.wait * 2); set(back); }
    else if (--qt.probe.left <= 0) { qt.probe = null; qt.wait = Q_UP_WAIT; }
    return;
  }
  if (slow) {
    qt.ok = 0;
    if (++qt.slow < 2 || t < qt.hold) return;
    if (quality > QUALITY_MIN) {
      if (!qt.from) qt.from = { q: quality, ms }; // 낮추기 시작한 자리 (나중에 효과가 있었는지 견줌)
      set(Math.max(QUALITY_MIN, quality - (ms > 25 ? Q_DOWN * 2 : Q_DOWN))); // 초당 40장도 안 되면 두 칸씩
    } else if (qt.from) {
      // 바닥까지 낮췄는데도 빨라지지 않았으면 선명도 탓이 아님 (폰 계산이 느리거나, 절전 모드로 화면이 초당 30장에 묶인 것)
      // → 흐리기만 하고 얻는 게 없으니 처음 선명도로 되돌리고 한동안 그대로 둠
      const from = qt.from; qt.from = null;
      if (ms > from.ms * 0.92) { qt.hold = t + qt.holdSec * 1000; qt.holdSec = Math.min(Q_HOLD_MAX, qt.holdSec * 2); set(from.q); }
    }
    return;
  }
  qt.slow = 0; qt.from = null;
  if (!ok) { qt.ok = 0; return; }
  if (++qt.ok >= qt.wait && quality < 1) { qt.probe = { back: quality, left: 3 }; set(Math.min(1, quality + Q_UP)); }
}

function toGame(e) {
  return rotated ? { x: e.clientY, y: vw - e.clientX } : { x: e.clientX, y: e.clientY };
}

// ---------- 조작 ----------

function placeStick(ox, oy, dx, dy) {
  els.stick.style.left = ox + 'px';
  els.stick.style.top = oy + 'px';
  els.knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
}

function onDown(e) {
  if (!running) return;
  const p = toGame(e);
  const btn = e.target && e.target.closest ? e.target.closest('[data-btn]') : null;
  const kind = btn ? btn.dataset.btn : null;
  if (kind === 'invis' || kind === 'band' || kind === 'swap') { useItem(kind); return; }
  if (brMode && brOut && !ended) { nextSpectate(1); return; }
  if (!kind && stick.id === null && p.x < gw * 0.42) {
    stick.id = e.pointerId; stick.ox = p.x; stick.oy = p.y; stick.x = 0; stick.y = 0;
    placeStick(p.x, p.y, 0, 0);
    return;
  }
  const fire = kind === 'shoot';
  looks.set(e.pointerId, { x: p.x, y: p.y, fire });
  if (fire) { firing++; els.shoot.classList.add('on'); }
  if (fire && sniper && !special()) scoping = true; // 저격전: 누르면 조준경, 떼면 발사
  else if (fire) pressFire();
  if (els.tip) els.tip.style.opacity = '0';
}

// 누르는 순간 바로 발사 (다음 화면이 그려질 때까지 기다리지 않음 → 느린 기기에서도 바로 나감, 짧게 톡 눌러도 안 씹힘).
// 쿨다운 중이면 잠깐 기억해 뒀다가 끝나자마자 쏨.
function pressFire() {
  tapUntil = performance.now() + TAP_BUFFER_MS;
  if (me.spawned && !me.falling) fire();
}

function onMove(e) {
  if (!running) return;
  const p = toGame(e);
  if (e.pointerId === stick.id) {
    let dx = p.x - stick.ox, dy = p.y - stick.oy;
    const d = Math.hypot(dx, dy);
    if (d > STICK_R) { dx *= STICK_R / d; dy *= STICK_R / d; }
    stick.x = dx / STICK_R; stick.y = dy / STICK_R;
    placeStick(stick.ox, stick.oy, dx, dy);
    return;
  }
  const l = looks.get(e.pointerId);
  if (l) {
    if (me.alive && !ended) {
      const sens = LOOK_SENS * (fov / 60); // 확대 중에는 감도도 같이 낮춤
      me.yaw -= (p.x - l.x) * sens;
      me.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, me.pitch - (p.y - l.y) * sens));
    }
    l.x = p.x; l.y = p.y;
  }
}

function onUp(e) {
  if (e.pointerId === stick.id) {
    stick.id = null; stick.x = 0; stick.y = 0;
    restStick();
    return;
  }
  const l = looks.get(e.pointerId);
  if (l) {
    looks.delete(e.pointerId);
    if (l.fire) {
      firing = Math.max(0, firing - 1);
      if (!firing) els.shoot.classList.remove('on');
      if (!firing && scoping) { scoping = false; if (!special()) fire(); }
    }
  }
}

function resetInput() {
  stick.id = null; stick.x = 0; stick.y = 0;
  looks.clear(); firing = 0; scoping = false; tapUntil = 0;
  for (const k in keys) delete keys[k];
  if (els.shoot) els.shoot.classList.remove('on');
}

let fsTried = false;
function tryFullscreen() {
  // 안드로이드: 전체 화면 + 가로 고정. 아이폰 사파리는 지원하지 않아 그냥 넘어감.
  if (fsTried || !running) return;
  fsTried = true;
  const el = document.documentElement;
  if (!el.requestFullscreen || !('ontouchstart' in window)) return;
  el.requestFullscreen({ navigationUI: 'hide' }).then(() => {
    if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
  }).catch(() => {});
}

// 컴퓨터: 화면 클릭으로 마우스 잠금 → 마우스로 시점, 왼쪽 클릭으로 발사(저격전은 누르면 조준경, 떼면 발사)
function triggerDown() {
  firing++; els.shoot.classList.add('on');
  if (sniper && !special()) scoping = true; else pressFire();
  if (els.tip) els.tip.style.opacity = '0';
}
function triggerUp() {
  if (!firing) return;
  firing = Math.max(0, firing - 1);
  if (!firing) els.shoot.classList.remove('on');
  if (!firing && scoping) { scoping = false; if (!special()) fire(); }
}
function bindPc() {
  root.classList.add('pc');
  els.tip.textContent = 'WASD 이동 · 마우스로 조준 · 클릭 발사 · E 투명 물약' + ' · Esc 커서 풀기';
  const req = () => { if (running && !ended && root.requestPointerLock) { const r = root.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } };
  els.lock.addEventListener('click', (e) => { e.stopPropagation(); SFX.unlock(); req(); });
  root.addEventListener('mousedown', (e) => {
    if (brMode && brOut && !ended && locked) { nextSpectate(e.button === 2 ? -1 : 1); return; }
    if (!locked) return;
    if (e.button === 0) triggerDown();
  });
  window.addEventListener('mouseup', (e) => { if (e.button === 0) triggerUp(); });
  document.addEventListener('mousemove', (e) => {
    if (!locked || !me.alive || ended) return;
    const sens = PC_SENS * (fov / 60);
    me.yaw -= (e.movementX || 0) * sens;
    me.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, me.pitch - (e.movementY || 0) * sens));
  });
  document.addEventListener('pointerlockchange', () => {
    locked = document.pointerLockElement === root;
    if (!locked) resetInput();
    renderLock();
  });
}
function renderLock() {
  if (!els.lock) return;
  els.lock.style.display = PC && running && !ended && !locked ? 'flex' : 'none';
}

function bindSolo() {
  const tap = (el, fn) => el.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); fn(); });
  tap(els.solobtns.querySelector('.again'), () => api.send({ t: 'soloAgain' }));
  tap(els.solobtns.querySelector('.tolobby'), () => api.send({ t: 'soloLobby' }));
  let sureAt = 0;
  tap(els.quit, () => { // 혼자 하기 중 나가기 (두 번 눌러야 나감)
    const t = performance.now();
    if (t - sureAt < 2500) { api.send({ t: 'soloLobby' }); els.quit.classList.remove('sure'); els.quit.textContent = '나가기'; return; }
    sureAt = t; els.quit.classList.add('sure'); els.quit.textContent = '한 번 더 누르면 나가요';
    setTimeout(() => { if (performance.now() - sureAt >= 2400) { els.quit.classList.remove('sure'); els.quit.textContent = '나가기'; } }, 2600);
  });
}

function bindInput() {
  bindSolo();
  const touchOnly = (fn) => (e) => { if (PC && e.pointerType === 'mouse') return; fn(e); };
  root.addEventListener('pointerdown', touchOnly((e) => { SFX.unlock(); onDown(e); }));
  root.addEventListener('pointermove', touchOnly(onMove));
  root.addEventListener('pointerup', touchOnly(onUp));
  root.addEventListener('pointercancel', touchOnly(onUp));
  if (PC) bindPc();
  const listScroll = (e) => ended && e.target && e.target.closest && e.target.closest('.result .rank'); // 결과 순위가 길면 손가락으로 스크롤
  root.addEventListener('touchstart', (e) => { if (!listScroll(e)) e.preventDefault(); }, { passive: false });
  root.addEventListener('touchmove', (e) => { if (!listScroll(e)) e.preventDefault(); }, { passive: false });
  root.addEventListener('touchend', tryFullscreen);
  els.rank.addEventListener('scroll', rankMore, { passive: true });
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('keydown', (e) => {
    if (!running) return;
    if (e.code === 'Space' && !keys.Space) { if (sniper && !special()) scoping = true; else pressFire(); }
    if (!e.repeat && e.code === 'KeyE') useItem('invis');
    if (!e.repeat && e.code === 'KeyQ') useItem('band');
    if (!e.repeat && e.code === 'KeyF') useItem('swap');
    keys[e.code] = true;
  });
  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
    if (e.code === 'Space' && scoping) { scoping = false; if (!special()) fire(); }
  });
  window.addEventListener('blur', resetInput);
  window.addEventListener('resize', layout);
  window.addEventListener('orientationchange', () => setTimeout(layout, 250));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', layout);
}

// ---------- 이동과 충돌 ----------

// 상자 빨리 찾기: 8m 칸마다 그 칸에 걸친 상자 목록
const STEP = 0.45;          // 이 높이까지는 올라설 수 있음 (계단 한 칸 0.32m)
const BODY_H = 1.7;         // 머리 높이 (이보다 위에 있는 상자는 지나감)
let boxGrid = null;
const extraBlocks = [];     // 나무 줄기처럼 map.boxes에 없는 막힘
function buildBoxGrid() {
  const C = 8, nx = Math.ceil(map.w / C) + 1, nz = Math.ceil(map.d / C) + 1;
  const cells = Array.from({ length: nx * nz }, () => []);
  for (const b of map.boxes.concat(extraBlocks)) {
    const i0 = Math.floor((b.x - b.sx / 2 + map.w / 2) / C), i1 = Math.floor((b.x + b.sx / 2 + map.w / 2) / C);
    const j0 = Math.floor((b.z - b.sz / 2 + map.d / 2) / C), j1 = Math.floor((b.z + b.sz / 2 + map.d / 2) / C);
    for (let j = Math.max(0, j0); j <= Math.min(nz - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(nx - 1, i1); i++) cells[j * nx + i].push(b);
  }
  boxGrid = { C, nx, nz, cells, near: new Map() };
}
// 그 자리 둘레 아홉 칸의 상자들 [{ x0, x1, z0, z1, y0, top }]. 칸마다 한 번 모아 두고 다시 씀 (여러 층 맵은 방 하나에 수백 개라, 매 화면 새로 모으면 느림)
function nearBoxes(x, z) {
  const { C, nx, nz, cells, near } = boxGrid;
  const i = Math.floor((x + map.w / 2) / C), j = Math.floor((z + map.d / 2) / C), key = j * 4096 + i;
  let list = near.get(key);
  if (list) return list;
  const seen = new Set();
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const ii = i + di, jj = j + dj;
    if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
    for (const b of cells[jj * nx + ii]) seen.add(b);
  }
  list = Array.from(seen, (b) => ({ x0: b.x - b.sx / 2, x1: b.x + b.sx / 2, z0: b.z - b.sz / 2, z1: b.z + b.sz / 2, y0: b.y0, top: b.y0 + b.h }));
  near.set(key, list);
  return list;
}
// 발밑 높이: 땅(0) 또는 올라설 수 있는 상자 윗면 중 가장 높은 곳 (없으면 -Infinity: 강·구멍)
function floorAt(x, z, y) {
  let best = onGround(x, z) ? 0 : -Infinity;
  const r = map.playerR * 0.6;
  for (const b of nearBoxes(x, z)) {
    const top = b.top;
    if (top > y + STEP + 0.01 || top <= best) continue;
    if (x < b.x0 - r || x > b.x1 + r || z < b.z0 - r || z > b.z1 + r) continue;
    best = top;
  }
  return best;
}
function collide(x, z, y = me.y || 0) {
  const r = map.playerR;
  const hx = map.w / 2 - r, hz = map.d / 2 - r;
  for (let it = 0; it < 3; it++) {
    x = Math.max(-hx, Math.min(hx, x));
    z = Math.max(-hz, Math.min(hz, z));
    let hit = false;
    for (const b of nearBoxes(x, z)) {
      if (b.y0 >= y + BODY_H || b.top <= y + STEP) continue; // 머리 위(지붕·2층 바닥)나 발밑(올라설 수 있는 높이)은 막지 않음
      const { x0, x1, z0, z1 } = b;
      const cx = Math.max(x0, Math.min(x1, x)), cz = Math.max(z0, Math.min(z1, z));
      const dx = x - cx, dz = z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      hit = true;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2);
        x = cx + (dx / d) * r; z = cz + (dz / d) * r;
      } else {
        // 상자 안쪽에 들어간 경우: 가장 가까운 면으로 밀어냄
        const l = x - x0, rt = x1 - x, t = z - z0, bt = z1 - z;
        const m = Math.min(l, rt, t, bt);
        if (m === l) x = x0 - r; else if (m === rt) x = x1 + r; else if (m === t) z = z0 - r; else z = z1 + r;
      }
    }
    if (!hit) break; // 아무것도 안 밀었으면 다시 해도 똑같음
  }
  return [x, z];
}

// ---------- 발사 ----------

// 벽, 엄폐물, 바닥 중 가장 먼저 맞는 곳
function castWorld(ox, oy, oz, dx, dy, dz) {
  let best = RANGE, nx = 0, ny = 0, nz = 0, found = false;
  if (dy < -1e-6) {
    const t = -oy / dy;
    if (t > 0 && t < best) {
      if (onGround(ox + dx * t, oz + dz * t)) { best = t; nx = 0; ny = 1; nz = 0; found = true; }
      else best = Math.min(best, (-pitDepth() - oy) / dy); // 물·구멍·협곡으로 떨어짐 (자국 없음)
    }
  }
  for (let s = 0; s < solids.length; s++) {
    const b = solids[s];
    let t0 = 0, t1 = best, ax = -1, sign = 0, ta, tb, sg;
    // x
    if (Math.abs(dx) < 1e-9) { if (ox < b.x0 || ox > b.x1) continue; }
    else {
      ta = (b.x0 - ox) / dx; tb = (b.x1 - ox) / dx; sg = -1;
      if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; sg = 1; }
      if (ta > t0) { t0 = ta; ax = 0; sign = sg; }
      if (tb < t1) t1 = tb;
      if (t0 > t1) continue;
    }
    // y
    if (Math.abs(dy) < 1e-9) { if (oy < b.y0 || oy > b.y1) continue; }
    else {
      ta = (b.y0 - oy) / dy; tb = (b.y1 - oy) / dy; sg = -1;
      if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; sg = 1; }
      if (ta > t0) { t0 = ta; ax = 1; sign = sg; }
      if (tb < t1) t1 = tb;
      if (t0 > t1) continue;
    }
    // z
    if (Math.abs(dz) < 1e-9) { if (oz < b.z0 || oz > b.z1) continue; }
    else {
      ta = (b.z0 - oz) / dz; tb = (b.z1 - oz) / dz; sg = -1;
      if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; sg = 1; }
      if (ta > t0) { t0 = ta; ax = 2; sign = sg; }
      if (tb < t1) t1 = tb;
      if (t0 > t1) continue;
    }
    if (ax >= 0 && t0 < best) {
      best = t0; found = true;
      nx = ax === 0 ? sign : 0; ny = ax === 1 ? sign : 0; nz = ax === 2 ? sign : 0;
    }
  }
  return { t: best, n: found ? [nx, ny, nz] : null };
}

// 가파르게 쏜 탄환: 위아래 뚜껑이 있는 원기둥(발밑이 0)에 닿는 거리 t와, 몸 한가운데를 지날 때의 높이 y (머리를 맞혔는지는 이 높이로 봄)
function steepHit(fx, fy, fz, dx, dy, dz) {
  const a = dx * dx + dz * dz, b = fx * dx + fz * dz, c = fx * fx + fz * fz - HIT_R * HIT_R;
  let t0 = 0, t1 = Infinity;
  if (a < 1e-9) { if (c > 0) return null; } else { const disc = b * b - a * c; if (disc < 0) return null; const q = Math.sqrt(disc); t0 = (-b - q) / a; t1 = (-b + q) / a; }
  const u = -fy / dy, v = (HIT_H - fy) / dy;
  t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
  if (t0 > t1 || t1 <= 0) return null;
  const tm = Math.max(t0, Math.min(t1, a < 1e-9 ? t0 : -b / a));
  return { t: Math.max(0, t0), y: fy + dy * tm };
}
// 다른 플레이어(세로 원기둥) 중 가장 먼저 맞는 사람
function castPlayers(ox, oy, oz, dx, dy, dz, maxT) {
  let best = maxT, hit = null, hy = 0;
  const a = dx * dx + dz * dz, steep = map.floors && Math.abs(dy) > 0.2;
  if (a < 1e-9 && !steep) return null;
  for (const [id, o] of others) {
    if (o.hp <= 0 || (teamMode && o.team === myTeam && !ff) || (trainMode && !o.bot)) continue; // 아군은 통과 (팀킬 켜면 맞음)
    if (steep) { // 여러 층 맵에서 위아래로 가파르게 쏜 탄환은 머리 꼭대기로도 들어감 (서버 rayPlayers와 같은 규칙)
      const q = steepHit(ox - o.x, oy - (o.y || 0), oz - o.z, dx, dy, dz);
      if (q && q.t < best) { best = q.t; hit = id; hy = q.y; }
      continue;
    }
    const fx = ox - o.x, fz = oz - o.z;
    const b = fx * dx + fz * dz;
    const c = fx * fx + fz * fz - HIT_R * HIT_R;
    const disc = b * b - a * c;
    if (disc < 0) continue;
    const t = (-b - Math.sqrt(disc)) / a;
    if (t <= 0 || t >= best) continue;
    const y = oy + dy * t - (o.y || 0); // 2층에 있으면 그만큼 높음
    if (y < 0 || y > HIT_H) continue;
    best = t; hit = id; hy = y;
  }
  return hit === null ? null : { id: hit, t: best, head: hy >= HEAD_Y };
}

function aimRay() { // 눈(카메라)이 있는 높이에서 나감. 2층에 있으면 그만큼 위에서
  const cp = Math.cos(me.pitch);
  return { ox: me.x, oy: map.eye + me.viewY - landDip, oz: me.z, dx: -Math.sin(me.yaw) * cp, dy: Math.sin(me.pitch), dz: -Math.cos(me.yaw) * cp };
}

function muzzleFrom(r, fwd) {
  // 총구 위치 (보이는 효과용): 눈에서 오른쪽 아래 앞
  const rx = Math.cos(me.yaw), rz = -Math.sin(me.yaw);
  return [r.ox + rx * 0.22 + r.dx * fwd, r.oy - 0.16 + r.dy * fwd, r.oz + rz * 0.22 + r.dz * fwd];
}

const r3 = (v) => v.map((n) => +n.toFixed(2));

function fire() {
  if (!me.alive || ended || fireCd > 0) return;
  const item = me.rpg > 0;
  const kind = item ? 'rpg' : baseKind();
  // 머신건전·RPG전: 탄창이 비면 자동 장전, 장전 중엔 못 쏨
  if (!item && magSize()) {
    if (me.reload > 0) return;
    if (me.mag <= 0) { me.reload = reloadSec(); renderAmmo(); return; }
  }
  tapUntil = 0;
  stats.shots++; if (trainMode) renderBoard();
  const r = aimRay();
  const color = dispColor(playerInfo(api.me().id));

  if (kind === 'snipe') {
    // 저격전: 쏘는 순간 바로 판정 (히트스캔)
    fireCd = snipeCd; recoil = 2;
    if (brMode) { brAmmo = Math.max(0, brAmmo - 1); lastSpecial = performance.now(); renderAmmo(); }
    SFX.play('snipe', 0.9);
    const w = castWorld(r.ox, r.oy, r.oz, r.dx, r.dy, r.dz);
    const p = castPlayers(r.ox, r.oy, r.oz, r.dx, r.dy, r.dz, w.t);
    const t = p ? p.t : w.t;
    const end = [r.ox + r.dx * t, r.oy + r.dy * t, r.oz + r.dz * t];
    const muzzle = muzzleFrom(r, 0.7);
    spawnTracer(muzzle, end, color, p ? null : w.n);
    if (p) hitPreview(p.id);
    api.send({ t: 'shot', o: r3(muzzle), e: r3(end), n: p ? null : w.n, hit: p ? p.id : null, hs: !!(p && p.head), vt: p ? viewT(p.id) : undefined });
    return;
  }

  // 기본 총, 머신건, RPG: 실제로 날아가는 탄환
  let dx = r.dx, dy = r.dy, dz = r.dz;
  if (kind === 'mg') {
    dx += (Math.random() - 0.5) * 2 * MG_SPREAD; dy += (Math.random() - 0.5) * 2 * MG_SPREAD; dz += (Math.random() - 0.5) * 2 * MG_SPREAD;
    const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
  }
  // 쿨다운이 방금(직전 화면 안에서) 끝났으면 넘친 시간만큼 다음 간격에서 빼 줌
  // → 화면이 초당 30장이든 120장이든 연사 속도가 같아짐 (예전에는 느린 기기일수록 연사가 느렸음)
  const over = fireCd > -lastDt - 0.001 ? fireCd : 0;
  fireCd = (kind === 'rpg' ? RPG_CD : kind === 'mg' ? MG_CD : kind === 'pistol' ? PISTOL_CD : FIRE_CD) + over;
  recoil = kind === 'rpg' ? 2.2 : kind === 'mg' ? 0.6 : kind === 'pistol' ? 0.8 : 1;
  SFX.play(kind === 'rpg' ? 'rpg' : kind === 'mg' ? 'mg' : 'shot', kind === 'rpg' ? 0.8 : kind === 'mg' ? 0.4 : 0.55);
  if (kind !== 'basic') lastSpecial = performance.now();
  if (item) { me.rpg--; if (brMode) brAmmo = me.rpg; if (me.rpg <= 0) { feed('RPG를 다 썼어요', false); if (brMode) setBrGun('pistol', 0); } renderAmmo(); }
  else if (magSize()) {
    me.mag--;
    if (me.mag <= 0) me.reload = reloadSec();
    renderAmmo();
  }
  const w = castWorld(r.ox, r.oy, r.oz, dx, dy, dz);
  const pid = nextPid++;
  const mesh = kind === 'rpg' ? rocketMesh(color) : new THREE.Mesh(ballGeo, splatMat(color));
  if (kind === 'mg') mesh.scale.setScalar(0.7);
  if (kind === 'pistol') mesh.scale.setScalar(0.8);
  world.add(mesh);
  // 보이는 탄환은 총구에서 출발해 조준선으로 모여듦 (판정은 조준선 그대로)
  const rx = Math.cos(me.yaw), rz = -Math.sin(me.yaw);
  shots.push({ pid, kind, x: r.ox, y: r.oy, z: r.oz, dx, dy, dz, speed: kind === 'rpg' ? RPG_SPEED : kind === 'mg' ? MG_SPEED : BALL_SPEED,
    left: w.t, n: w.n, mesh, color, trav: 0, offx: rx * 0.22, offy: -0.16, offz: rz * 0.22 });
  if (kind === 'rpg') mesh.lookAt(new THREE.Vector3(r.ox + dx * 50, r.oy + dy * 50, r.oz + dz * 50)), mesh.rotateY(Math.PI);
  api.send({ t: 'fire', pid, k: kind, o: r3([r.ox, r.oy, r.oz]), d: [+dx.toFixed(4), +dy.toFixed(4), +dz.toFixed(4)] });
}

// 내 화면에 그 사람이 그려져 있던 시각 (서버 시각). 맞힘 보고에 붙여 보내면, 보고가 와이파이에서 늦게 가도 서버가 '그때 그 자리'로 판정함
function viewT(id) {
  const v = others.get(id);
  return v && v.interp && Number.isFinite(clockOff) ? Math.round(performance.now() - clockOff - v.interp) : undefined;
}

// 내 화면에서 맞은 순간 조준점·상대 깜빡임을 바로 보여 줌 (서버 확인을 기다리지 않음. 소리와 점수는 서버 확인 뒤)
function hitPreview(id) {
  const v = others.get(id);
  if (!v || v.safe) return; // 부활 직후 무적인 상대는 표시하지 않음
  v.flash = Math.max(v.flash, 0.12);
  els.cross.classList.add('hit');
  hitUntil = Math.max(hitUntil, performance.now() + 140);
}

// 폭발이 그 사람에게 닿는지: 여러 층 맵에서는 바닥판 · 벽이 막아 줌 (위층에서 터진 로켓에 아래층 사람이 맞지 않게). 다른 맵은 예전 그대로
function blastHits(at, b, o) {
  if (!map.floors) return true;
  const ox = at[0] - b.dx * 0.15, oy = at[1] - b.dy * 0.15, oz = at[2] - b.dz * 0.15;
  for (const h of [1, 1.6, 0.3]) {
    const dx = o.x - ox, dy = (o.y || 0) + h - oy, dz = o.z - oz, l = Math.hypot(dx, dy, dz);
    if (l < 0.3 || castWorld(ox, oy, oz, dx / l, dy / l, dz / l).t >= l - 0.2) return true;
  }
  return false;
}

// 내 탄환을 한 프레임씩 날려 보면서, 지나간 구간에 사람이 있었는지 확인
function updateShots(dt) {
  for (let i = shots.length - 1; i >= 0; i--) {
    const b = shots[i];
    const seg = Math.min(b.speed * dt, b.left);
    const p = castPlayers(b.x, b.y, b.z, b.dx, b.dy, b.dz, seg);
    const t = p ? p.t : seg;
    b.x += b.dx * t; b.y += b.dy * t; b.z += b.dz * t;
    b.left -= t; b.trav += t;
    const f = Math.max(0, 1 - b.trav / 10);
    b.mesh.position.set(b.x + b.offx * f, b.y + b.offy * f, b.z + b.offz * f);
    if (!p && b.left > 1e-4) continue;

    const at = [b.x, b.y, b.z];
    const normal = p ? null : b.n;
    if (b.kind === 'rpg') {
      // 로켓: 닿은 곳에서 폭발. 직격한 사람 + 폭발 반경 안의 사람
      const hits = [];
      for (const [id, o] of others) {
        if (o.hp <= 0 || (teamMode && o.team === myTeam && !ff) || (trainMode && !o.bot) || (p && p.id === id)) continue;
        if (Math.hypot(o.x - at[0], o.z - at[2]) <= RPG_RADIUS + HIT_R && at[1] - (o.y || 0) > -1 && at[1] - (o.y || 0) < HIT_H + RPG_RADIUS && blastHits(at, b, o)) hits.push(id);
      }
      api.send({ t: 'boom', pid: b.pid, e: r3(at), n: normal, direct: p ? p.id : null, hits, vt: p ? viewT(p.id) : hits.length ? viewT(hits[0]) : undefined });
      disposeMesh(b.mesh);
      explode(at, b.color, normal);
    } else {
      api.send({ t: 'hit', pid: b.pid, e: r3(at), n: normal, hit: p ? p.id : null, hs: !!(p && p.head), vt: p ? viewT(p.id) : undefined });
      if (p) hitPreview(p.id);
      if (normal) { addSplat(at, normal, b.color, b.kind === 'mg' ? 0.7 : 1); if (b.kind !== 'mg' || Math.random() < 0.3) SFX.play('splat', 0.3); }
    }
    world.remove(b.mesh);
    shots.splice(i, 1);
  }
}

// 다른 사람이 쏜 탄환: 보이기만 함 (판정은 쏜 사람 폰에서)
function onFireMsg(m) {
  const shooter = playerInfo(m.id);
  if (!shooter || !Array.isArray(m.o) || !Array.isArray(m.d)) return;
  const color = dispColor(shooter);
  const w = castWorld(m.o[0], m.o[1], m.o[2], m.d[0], m.d[1], m.d[2]);
  const from = [m.o[0], m.o[1] - 0.16, m.o[2]];
  const to = [m.o[0] + m.d[0] * w.t, m.o[1] + m.d[1] * w.t, m.o[2] + m.d[2] * w.t];
  if (m.k === 'rpg') spawnRocket(from, to, color, null, m.pid);
  else spawnBall(from, to, color, w.n, m.pid, m.k === 'mg' ? MG_SPEED : BALL_SPEED, m.k === 'mg' ? 0.7 : 1);
  balls[balls.length - 1].by = m.id;
  const snd = where(m.o[0], m.o[2], m.k === 'rpg' ? 0.9 : m.k === 'mg' ? 0.4 : 0.6, m.o[1]);
  SFX.play(m.k === 'rpg' ? 'rpg' : m.k === 'mg' ? 'mg' : 'shot', snd[0], snd[1]);
}

// 맞았다는 소식이 오면 날아가던 그 탄환 그림을 지움
function dropBall(pid, shooterId) {
  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i];
    if (b.pid === pid && b.by === shooterId) { world.remove(b.mesh); if (b.rocket) disposeMesh(b.mesh); balls.splice(i, 1); }
  }
}

function splatMat(color) {
  let m = splatMats.get(color);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
    m.userData.shared = true;
    splatMats.set(color, m);
  }
  return m;
}

let splatIM = null;
const _sm = new THREE.Matrix4(), _sq = new THREE.Quaternion(), _sp = new THREE.Vector3(), _ss = new THREE.Vector3(), _sn = new THREE.Vector3(), _sc = new THREE.Color(), _rz = new THREE.Quaternion();
function makeSplatLayer() {
  const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
  // 자국의 깊이만 눈 쪽으로 0.14m 당김 (자리 · 크기는 그대로, 바닥 자국은 뺌)
  if (DECO && DECO.splatPull) mat.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
  if (instanceMatrix[2].y < .5 * length(instanceMatrix[2].xyz)) { float d = length(mvPosition.xyz); vec4 q = projectionMatrix * vec4(mvPosition.xyz * (1. - min(.14, d * .5) / d), 1.); gl_Position.z = q.z / q.w * gl_Position.w; }`); };
  const im = new THREE.InstancedMesh(splatGeo, mat, MAX_SPLATS);
  im.count = 0; im.frustumCulled = false;
  im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  im.setColorAt(0, _sc.set('#ffffff')); im.instanceColor.setUsage(THREE.DynamicDrawUsage);
  im.userData.keep = true;
  splatsDirty = true;
  return im;
}
// 자국이 새로 생기거나 사라졌을 때(splatsDirty), 가장 오래된 자국이 줄어드는 중일 때만 다시 적어서 올림 (예전엔 자국이 없어도 매 화면 올렸음)
let splatsDirty = true;
function drawSplats() {
  if (!splatIM) return;
  const n = splats.length;
  if (!splatsDirty && !(n && splats[0].life < 0.4)) return; // (오래된 것이 앞에 있음)
  splatsDirty = false;
  let colors = false;
  for (let i = 0; i < n; i++) {
    const s = splats[i];
    const k = s.life < 0.4 ? s.life / 0.4 : 1;
    _ss.setScalar(s.size * k);
    _sm.compose(s.pos, s.quat, _ss);
    splatIM.setMatrixAt(i, _sm);
    if (s.dirty) { splatIM.setColorAt(i, s.color); s.dirty = false; colors = true; }
  }
  splatIM.count = n;
  if (!n) return;
  splatIM.instanceMatrix.clearUpdateRanges(); splatIM.instanceMatrix.addUpdateRange(0, n * 16); splatIM.instanceMatrix.needsUpdate = true;
  if (colors) { splatIM.instanceColor.clearUpdateRanges(); splatIM.instanceColor.addUpdateRange(0, n * 3); splatIM.instanceColor.needsUpdate = true; }
}
function addSplat(pos, n, color, big) {
  _sn.set(n[0], n[1], n[2]);
  const quat = new THREE.Quaternion().setFromUnitVectors(Z_AXIS, _sn);
  quat.multiply(_rz.setFromAxisAngle(Z_AXIS, Math.random() * Math.PI * 2));
  const s = { pos: new THREE.Vector3(pos[0] + n[0] * 0.012, pos[1] + n[1] * 0.012, pos[2] + n[2] * 0.012), quat,
    size: (0.2 + Math.random() * 0.16) * (big || 1), life: splatSec, color: new THREE.Color(color), dirty: true };
  splats.push(s);
  splatsDirty = true;
  if (splats.length > MAX_SPLATS) { splats.shift(); for (const q of splats) q.dirty = true; } // 자리가 당겨졌으니 색을 다시 씀
}
function spawnBall(from, to, color, normal, pid, speed, size) {
  const mesh = new THREE.Mesh(ballGeo, splatMat(color));
  if (size) mesh.scale.setScalar(size);
  mesh.position.set(from[0], from[1], from[2]);
  world.add(mesh);
  const dist = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  balls.push({ mesh, from, to, t: 0, dur: Math.max(0.02, dist / (speed || BALL_SPEED)), color, normal, pid, size });
}

// 저격전: 총알 대신 순간 궤적선
const tracers = [];
function spawnTracer(from, to, color, normal) {
  const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(from[0], from[1], from[2]), new THREE.Vector3(to[0], to[1], to[2])]);
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 }));
  world.add(line);
  tracers.push({ line, t: 0 });
  if (normal) addSplat(to, normal, color, 1.3);
}

function updateTracers(dt) {
  for (let i = tracers.length - 1; i >= 0; i--) {
    const tr = tracers[i];
    tr.t += dt;
    tr.line.material.opacity = Math.max(0, 0.95 * (1 - tr.t / 0.35));
    if (tr.t >= 0.35) { world.remove(tr.line); tr.line.geometry.dispose(); tr.line.material.dispose(); tracers.splice(i, 1); }
  }
}

// 로켓·폭발 모양은 한 번만 만들어 돌려 씀
const FX = {};
function fxGeo(name, make) { let g = FX[name]; if (!g) { g = FX[name] = make(); g.userData.shared = true; } return g; }
// 로켓: 몸통 + 쏜 사람 색 탄두 + 불꽃을 한 덩어리로 (색마다 모양을 한 번만 만들어 둠. 예전엔 로켓마다 조각 셋 · 재질 셋을 새로 만들었음)
function rocketMesh(color) {
  return new THREE.Mesh(fxGeo('rocket' + color, () => {
    const src = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 10), new THREE.MeshLambertMaterial({ color: '#5d6b3a' }));
    body.rotation.x = Math.PI / 2;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 10), new THREE.MeshLambertMaterial({ color: color }));
    tip.rotation.x = -Math.PI / 2; tip.position.z = -0.35;
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffb02e' }));
    flame.position.z = 0.3;
    src.add(body, tip, flame);
    return bake(src);
  }), bakeMat());
}

// 다른 사람이 쏜 로켓 그림. 폭발은 서버 소식이 올 때 그림.
function spawnRocket(from, to, color, normal, pid) {
  const mesh = rocketMesh(color);
  mesh.position.set(from[0], from[1], from[2]);
  mesh.lookAt(new THREE.Vector3(to[0], to[1], to[2]));
  mesh.rotateY(Math.PI);
  world.add(mesh);
  const dist = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  balls.push({ mesh, from, to, t: 0, dur: Math.max(0.03, dist / RPG_SPEED), color, normal, rocket: true, pid });
}

function explode(pos, color, normal) {
  const w = where(pos[0], pos[2], 1.1, pos[1]);
  SFX.play('boom', w[0], w[1]);
  const sph = fxGeo('boom', () => new THREE.SphereGeometry(1, 18, 12));
  const ball = new THREE.Mesh(sph, new THREE.MeshBasicMaterial({ color: '#ffb02e', transparent: true, opacity: 0.85 }));
  const ring = new THREE.Mesh(sph, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55 }));
  ball.position.set(pos[0], pos[1], pos[2]); ring.position.copy(ball.position);
  world.add(ball, ring);
  booms.push({ ball, ring, t: 0 });
  // 폭발 자리에 큰 물감 자국 여러 개
  if (normal) for (let i = 0; i < 6; i++) {
    const o = [pos[0] + (Math.random() - 0.5) * 2.4 * (1 - Math.abs(normal[0])), pos[1] + (Math.random() - 0.5) * 2.4 * (1 - Math.abs(normal[1])), pos[2] + (Math.random() - 0.5) * 2.4 * (1 - Math.abs(normal[2]))];
    addSplat(o, normal, color, 1.6 + Math.random());
  }
}

function updateBooms(dt) {
  for (let i = booms.length - 1; i >= 0; i--) {
    const b = booms[i];
    b.t += dt;
    const k = b.t / 0.45;
    b.ball.scale.setScalar(0.3 + k * RPG_RADIUS * 0.8);
    b.ring.scale.setScalar(0.3 + k * RPG_RADIUS);
    b.ball.material.opacity = Math.max(0, 0.85 * (1 - k));
    b.ring.material.opacity = Math.max(0, 0.55 * (1 - k));
    if (k >= 1) {
      for (const m of [b.ball, b.ring]) { world.remove(m); m.material.dispose(); } // 모양은 같이 쓰는 것이라 지우지 않음
      booms.splice(i, 1);
    }
  }
}

function disposeMesh(m) {
  m.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); if (o.material && !o.material.userData.shared) o.material.dispose(); });
}

function updateBalls(dt) {
  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i];
    b.t += dt;
    const k = Math.min(1, b.t / b.dur);
    b.mesh.position.set(
      b.from[0] + (b.to[0] - b.from[0]) * k,
      b.from[1] + (b.to[1] - b.from[1]) * k,
      b.from[2] + (b.to[2] - b.from[2]) * k
    );
    if (k >= 1) {
      world.remove(b.mesh);
      if (b.rocket) disposeMesh(b.mesh);
      else if (b.normal) {
        addSplat(b.to, b.normal, b.color, b.size || 1);
        const w = where(b.to[0], b.to[2], 0.5, b.to[1]);
        if (w[2] < 16) SFX.play('splat', w[0], w[1]);
      }
      balls.splice(i, 1);
    }
  }
  // 물감 자국은 3초 뒤 사라짐 (마지막 0.4초 동안 줄어들며 없어짐)
  let gone = 0;
  for (const s of splats) { s.life -= dt; if (s.life <= 0) gone++; }
  if (gone) { splats.splice(0, gone); splatsDirty = true; for (const q of splats) q.dirty = true; } // 오래된 것부터 사라짐
  drawSplats();
}

function clearPaint() {
  splats.length = 0; splatsDirty = true;
  drawSplats();
  for (const b of balls) { world.remove(b.mesh); if (b.rocket) disposeMesh(b.mesh); }
  for (const b of shots) { world.remove(b.mesh); if (b.kind === 'rpg') disposeMesh(b.mesh); }
  shots.length = 0;
  balls.length = 0;
}

// ---------- 매 프레임 ----------

function step(dt, now) {
  const active = me.alive && !ended && !me.falling;
  let s = stick.x, f = -stick.y;
  if (keys.KeyW || keys.ArrowUp) f += 1;
  if (keys.KeyS || keys.ArrowDown) f -= 1;
  if (keys.KeyD) s += 1;
  if (keys.KeyA) s -= 1;
  if (active && keys.ArrowLeft) me.yaw += 2.2 * dt;
  if (active && keys.ArrowRight) me.yaw -= 2.2 * dt;
  const len = Math.hypot(s, f);
  if (len > 1) { s /= len; f /= len; }
  const moving = active && len > 0.08;
  if (moving) {
    const sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
    const spd = SPEED * (iCarry ? CARRIER_SPEED : 1);
    const nx = me.x + (-sin * f + cos * s) * spd * dt;
    const nz = me.z + (-cos * f - sin * s) * spd * dt;
    const c = collide(nx, nz);
    me.x = c[0]; me.z = c[1];
    bob += dt * 10 * Math.min(1, len);
    // 다리가 아닌 곳으로 강에 들어서면 바로 떨어짐
  }
  // 2층·계단: 올라설 수 있으면 올라서고, 발밑이 비면 중력으로 떨어짐
  if (me.alive && !me.falling) {
    const fl = floorAt(me.x, me.z, me.y);
    if (fl >= me.y - 0.01) { me.y = fl; me.vy = 0; }
    else if (fl > -Infinity || me.y > 0.05) {
      me.vy -= 22 * dt; me.y += me.vy * dt;
      const land = Math.max(fl, -Infinity);
      if (me.y <= land) { if (me.vy < -8) { landDip = Math.min(0.42, -me.vy * 0.028); SFX.play('step', 1); } me.y = land; me.vy = 0; } // 높은 데서 뛰어내리면 쿵 하고 무릎을 굽힘 (다치지는 않음)
      if (me.y < 0) me.y = 0;
    }
  }
  me.viewY += (me.y - me.viewY) * Math.min(1, dt * 16);
  renderFloor();
  if (landDip > 0) landDip = Math.max(0, landDip - dt * (0.6 + landDip * 4));
  // 발밑이 비면 떨어짐 (걷다가 빠지거나, 서 있던 다리가 접힐 때)
  if (me.alive && !ended && !me.falling && me.y < 0.05 && !onGround(me.x, me.z)) { me.falling = true; me.fallY = 0; me.fallV = 0; nextSend = 0; SFX.play('fall'); }
  // 떨어진다고 봤는데 서버는 살려 두었고 지금은 발밑이 있으면(다리가 막 펴진 순간 등) 다시 올려놓음 → 떨어지는 화면에 갇히지 않음
  if (me.falling && me.alive && !ended && onGround(me.x, me.z)) { me.falling = false; me.fallY = 0; me.fallV = 0; }
  if (me.falling) {
    me.fallV += 22 * dt;
    me.fallY = Math.max(-pitDepth() + 0.5, me.fallY - me.fallV * dt);
  }

  fireCd -= dt; lastDt = dt;
  // 페인트볼·RPG는 누르고 있으면 연사. 저격전은 손을 뗄 때 한 발.
  if ((firing > 0 || keys.Space || performance.now() < tapUntil) && !me.falling && (!sniper || special())) {
    fire();
    if (fireCd <= 0 && (firing > 0 || keys.Space)) fire(); // 화면이 아주 느린 기기: 한 장 사이에 두 발 몫이 지났으면 두 발
  }
  if (!me.alive || ended || me.falling) scoping = false;
  const wantFov = scoping ? SCOPE_FOV : 60;
  if (Math.abs(fov - wantFov) > 0.1) { fov += (wantFov - fov) * (1 - Math.exp(-dt * 18)); camera.fov = fov; camera.updateProjectionMatrix(); }
  els.scope.classList.toggle('on', scoping && fov < 40);
  els.cross.style.visibility = me.alive ? '' : 'hidden';
  els.shoot.classList.toggle('cool', sniper && !special() && fireCd > 0);
  if (coolShown || coolLong()) renderAmmo();
  recoil = Math.max(0, recoil - dt * 7);

  camera.position.set(me.x, map.eye + me.viewY + me.fallY - landDip + (moving ? Math.sin(bob) * 0.035 : 0), me.z);
  camera.rotation.set(me.pitch, me.yaw, 0);
  // 킬캠: 죽은 동안 나를 잡은 사람 어깨 뒤에서 그 사람이 보는 쪽을 보여줌
  if (brOut && !ended && (killcam === null || !others.get(killcam) || others.get(killcam).hp <= 0) && now > (spectAt || 0)) { spectAt = now + 700; nextSpectate(1); }
  const kco = !me.alive && killcam !== null ? others.get(killcam) : null;
  if (kco && kco.hp > 0) {
    const fx = -Math.sin(kco.yaw), fz = -Math.cos(kco.yaw);
    const rx = Math.cos(kco.yaw), rz = -Math.sin(kco.yaw);
    const k = 1 - Math.exp(-dt * 5);
    const ky = kco.y || 0;
    kcPos.lerp(new THREE.Vector3(kco.x - fx * KILLCAM_BACK + rx * 0.7, 2.3 + ky, kco.z - fz * KILLCAM_BACK + rz * 0.7), k);
    kcLook.lerp(new THREE.Vector3(kco.x + fx * 12, 1.5 + ky + Math.sin(kco.pitch) * 12, kco.z + fz * 12), k);
    camera.position.copy(kcPos);
    camera.lookAt(kcLook);
    setText(els.kc, '상대 체력 ' + kco.hp + (kco.shield > 0 ? ' +' + kco.shield : ''));
  } else { kcPos.copy(camera.position); kcLook.set(me.x - Math.sin(me.yaw) * 5, map.eye + me.viewY, me.z - Math.cos(me.yaw) * 5); }
  if (me.reload > 0) {
    me.reload -= dt;
    if (me.reload <= 0) { me.reload = 0; me.mag = magSize(); }
    renderAmmo();
  }
  const sway = moving ? Math.sin(bob) * 0.006 : 0;
  const dip = me.reload > 0 ? 0.12 : 0; // 장전 중엔 총을 내림
  gun.position.set(GUN_X + (moving ? Math.cos(bob * 0.5) * 0.006 : 0), GUN_Y + sway, GUN_Z + recoil * 0.05);
  gun.rotation.x = recoil * 0.12;
  if (gun.userData.tick) gun.userData.tick(now / 1000); // 스킨의 돌아가는 부품
  const bk = baseKind();
  gun.visible = me.alive && !special() && (bk === 'basic' || bk === 'snipe') && !(scoping && fov < 40);
  mgGun.visible = me.alive && !special() && bk === 'mg';
  pistolGun.visible = me.alive && !special() && bk === 'pistol';
  if (pistolGun.visible) { pistolGun.position.set(0.24, -0.2 + sway - dip, -0.4 + recoil * 0.03); pistolGun.rotation.x = recoil * 0.14 - dip * 2; }
  mgGun.rotation.x = -dip * 2;
  mgGun.position.set(0.26, -0.2 + sway - dip, -0.46 + recoil * 0.02);
  updateShots(dt);
  launcher.visible = me.alive && (special() || bk === 'rpg');
  launcher.position.set(0.27, -0.21 + sway - (special() ? 0 : dip), -0.42 + recoil * 0.04);
  launcher.rotation.x = recoil * 0.08 - (special() ? 0 : dip * 2);

  // 아이템: 빙글빙글 돌면서 둥실둥실
  const tt = now / 1000;
  drawItems(tt);
  if (rpgItem) { rpgItem.userData.spin.rotation.y = tt * 1.4; rpgItem.userData.spin.position.y = 0.9 + Math.sin(tt * 2.4) * 0.1; }
  updateBooms(dt);
  if (brMode) { updateZone(); drawMini(now); updateSupplies(now); updateSwap(); }
  updateBridges(dt);
  if (DECO) DECO.tick(dt, camera); // 꾸민 맵: 물결 · 잉어 · 꽃잎 · 불꽃 · 장애등
  updateFlags(dt, now);
  cullChunks();
  updateTracers(dt);
  if (me.alive && !ended && me.hp > 0 && me.hp <= 30 && now > nextHeart) { nextHeart = now + 950; SFX.play('heart'); }

  // 받은 위치들을 잠깐 모아 두고 그 사이를 이어서 그림 → 통신이 한꺼번에 몰려 와도 뚝뚝 끊기지 않음
  clockOff += dt * 0.3; // 두 기기 시계가 조금씩 어긋나는 것 보정 (더 빨리 온 소식이 있으면 다시 내려감)
  // 지금의 서버 시각 (추정). 화면 그리기가 밀려 늦게 시작된 경우에도 정확하도록, 그리기 예정 시각(now)이 아니라 실제 지금 시각을 씀
  const srvNow = performance.now() - clockOff;
  let interpSum = 0, interpN = 0;
  shadows.begin();
  for (const o of others.values()) {
    if (o.buf.length) { follow(o, dt, srvNow); interpSum += o.interp; interpN++; }
    // 근처 사람 발소리 (투명해도 들림 → 소리로 위치를 짐작할 수 있음)
    if (o.lx !== undefined && o.hp > 0) {
      const moved = Math.hypot(o.x - o.lx, o.z - o.lz);
      if (moved < 1) o.stepAcc = (o.stepAcc || 0) + moved;
      if (o.stepAcc > 1.9) {
        o.stepAcc = 0;
        const w = where(o.x, o.z, 0.55, (o.y || 0) + map.eye);
        if (w[2] < 14) SFX.play('step', w[0], w[1]);
      }
    }
    o.mv = o.lx === undefined ? 0 : Math.hypot(o.x - o.lx, o.z - o.lz); // 이번 프레임에 움직인 거리 → 걷는 동작
    o.lx = o.x; o.lz = o.z;
    o.group.position.set(o.x, o.y || 0, o.z);
    o.group.rotation.y = o.yaw;
    const ally = teamMode && o.team === myTeam;
    // 투명: 적에게는 안 보임, 아군에게는 반투명한 보호막 없이 이름만 보임
    o.group.visible = o.hp > 0 && (!o.invis || ally || carriers.has(o.id)); // 깃발을 든 사람은 투명해도 보임
    if (o.group.visible) {
      // 멀리 있으면 면이 적은 모양으로 (조준경으로 당겨 보면 그만큼 가까운 것으로 침)
      const dist = Math.hypot(o.x - camera.position.x, o.z - camera.position.z) * (fov / 60);
      if (o.far ? dist < LOD_NEAR : dist > LOD_FAR) o.far = !o.far;
      // 걷기 · 위아래로 겨눈 팔과 고개 · 든 무기(RPG면 어깨에 멘 발사기)
      o.av.animate(dt, o.mv, o.pitch, brMode ? o.gunCode === 4 : rpgHolder === o.id || weaponMode === 'rpg', o.far);
      if (!lite) shadows.add(o.x, o.y || 0, o.z);
    }
    // 보호막(파랑) 또는 부활 직후 무적(흰색)일 때 둘레에 막을 보여 줌 → 무적인 상대를 쏴도 왜 안 맞는지 보임
    const guard = o.safe && o.hp > 0;
    o.bubble.visible = (o.shield > 0 || guard) && !o.invis;
    if (o.bubble.visible) o.bubble.material = guard ? BUBBLE.safe : BUBBLE.shield;
    // 부시에 숨은 적은 닉네임도 숨김 (아군은 계속 보임)
    o.label.visible = !ally && !(inBush(o.x, o.z, o.y)) && !(killcam === o.id && !me.alive);
    // 아군만: 화살표 + 닉네임 (팀 색)
    if (ally && o.hp > 0) {
      if (!o.marker || o.markerTeam !== o.team) markAlly(o);
      o.marker.visible = true;
      // 거리에 따라 작아짐: 10m 이내는 최대 크기, 멀수록 작게 (글자가 읽히도록 최대의 60%는 유지)
      const md = Math.hypot(o.x - me.x, o.z - me.z);
      const mk = Math.max(0.6, Math.min(1, Math.pow(10 / Math.max(md, 0.1), 0.6)));
      o.marker.scale.set(0.34 * mk, 0.106 * mk, 1);
    } else if (o.marker) o.marker.visible = false;
    if (o.flash > 0) { o.flash -= dt; o.mat.emissive.setScalar(o.flash > 0 ? 0.7 : 0); }
  }
  shadows.end();
  interpMs = interpN ? interpSum / interpN : 0;
  updateBalls(dt);
  const hidden = me.alive && !ended && inBush(me.x, me.z, me.y);
  if (hidden !== hiding) { hiding = hidden; els.hide.classList.toggle('on', hidden); vig.bush.target = hidden ? 1 : 0; }

  if (!me.alive) {
    const left = Math.max(0, Math.ceil((deadUntil - now) / 1000));
    setText(els.deadNum, brMode ? (PC ? '클릭하면 다른 사람 보기' : '화면을 누르면 다른 사람 보기') : '부활까지 ' + left + '초');
  }
  if (hitUntil && now > hitUntil) { hitUntil = 0; els.cross.classList.remove('hit', 'hs'); }
}

// 그 사람이 서버 시각 rt에 있던 자리를 out에 적음: 받은 위치 사이면 이어서, 가장 새 위치보다 뒤면 마지막 속도로 조금 더 나아가게
const angDiff = (d) => d - Math.PI * 2 * Math.round(d / (Math.PI * 2)); // 가까운 쪽으로 도는 각도 차이
function sampleAt(o, rt, out) {
  const b = o.buf, n = b.length, last = b[n - 1];
  if (rt >= last.t) {
    const prev = n > 1 ? b[n - 2] : null, span = prev ? last.t - prev.t : 0;
    let k = 0;
    if (prev && span > 4 && span < 260 && Math.hypot(last.x - prev.x, last.z - prev.z) / span < 0.014) { // (초속 14m 넘게 움직인 것은 순간이동이므로 잇지 않음)
      const te = Math.min(rt - last.t, EXTRAP_MS), slow = te - EXTRAP_FULL;
      k = (slow > 0 ? te - slow * slow / (2 * (EXTRAP_MS - EXTRAP_FULL)) : te) / span;
    }
    if (k > 0) {
      out.x = last.x + (last.x - prev.x) * k; out.z = last.z + (last.z - prev.z) * k; out.y = (last.y || 0) + Math.max(-0.4, Math.min(0.4, ((last.y || 0) - (prev.y || 0)) * k));
      out.yaw = last.yaw + Math.max(-0.5, Math.min(0.5, angDiff(last.yaw - prev.yaw) * k)); out.pitch = last.pitch + Math.max(-0.3, Math.min(0.3, (last.pitch - prev.pitch) * k));
    } else { out.x = last.x; out.z = last.z; out.y = last.y || 0; out.yaw = last.yaw; out.pitch = last.pitch; }
    return;
  }
  if (n < 2) { out.x = last.x; out.z = last.z; out.y = last.y || 0; out.yaw = last.yaw; out.pitch = last.pitch; return; }
  let i = n - 2;
  while (i > 0 && b[i].t > rt) i--;
  const a = b[i], c = b[i + 1];
  if (rt > a.t) {
    const f = c.t - a.t < 1 ? 1 : Math.min(1, (rt - a.t) / (c.t - a.t));
    out.x = a.x + (c.x - a.x) * f; out.z = a.z + (c.z - a.z) * f; out.y = (a.y || 0) + ((c.y || 0) - (a.y || 0)) * f;
    out.yaw = a.yaw + angDiff(c.yaw - a.yaw) * f; out.pitch = a.pitch + (c.pitch - a.pitch) * f;
  } else { out.x = a.x; out.z = a.z; out.y = a.y || 0; out.yaw = a.yaw; out.pitch = a.pitch; }
}
const SA = { x: 0, z: 0, y: 0, yaw: 0, pitch: 0 }, SB = { x: 0, z: 0, y: 0, yaw: 0, pitch: 0 };
const _pk = new Float64Array(PEAK_N);
// 새 위치를 넣음. 그 순간 이어 그리던 자리(넣기 전)와 새로 계산되는 자리(넣은 뒤)가 다르면 그 차이를 기억해 뒀다가 서서히 줄임
function pushSample(o, smp, arr) {
  const b = o.buf, last = b[b.length - 1];
  if (last) {
    // 방금 전까지 가장 새 위치가 얼마나 묵었었나 → 최근 PEAK_N번 가운데 PEAK_Q 자리의 값이 '평소 필요한 과거 폭'
    const peak = arr - last.t;
    if (peak >= 0 && peak < 2000) {
      o.peaks.push(peak); if (o.peaks.length > PEAK_N) o.peaks.shift();
      // 작은 것부터 줄 세웠을 때 PEAK_Q 자리의 값 (소식이 올 때마다 하는 일이라 새 배열을 만들지 않고 미리 둔 칸에 끼워 넣으며 정렬)
      const n = o.peaks.length;
      for (let i = 0; i < n; i++) { const v = o.peaks[i]; let j = i - 1; while (j >= 0 && _pk[j] > v) { _pk[j + 1] = _pk[j]; j--; } _pk[j + 1] = v; }
      const often = Math.min(INTERP_CALM, _pk[Math.min(n - 1, Math.floor(n * PEAK_Q))]);
      o.want = n > LATE_N * 4 ? Math.max(often, _pk[n - LATE_N] - EXTRAP_FULL) : often;
    }
  }
  const rt = arr - o.interp;
  if (!last || !o.interp || rt <= last.t) { b.push(smp); if (b.length > 16) b.shift(); return; }
  sampleAt(o, rt, SA); b.push(smp); if (b.length > 16) b.shift(); sampleAt(o, rt, SB);
  o.cx += SA.x - SB.x; o.cz += SA.z - SB.z; o.cy += SA.y - SB.y; o.cyaw += SA.yaw - SB.yaw; o.cpitch += SA.pitch - SB.pitch;
  if (Math.hypot(o.cx, o.cz) > 3) o.cx = o.cz = o.cy = 0; // 너무 멀면 그냥 옮김
}
// 위치 소식 한 줄(a)을 그 사람의 받은 자리들에 넣음. tm: 소식이 만들어진 서버 시각, arr: 지금의 서버 시각(추정)
function takeRow(o, a, tm, arr) {
  const last = o.buf[o.buf.length - 1];
  // 부활했거나(a[13] = 몇 번째 목숨) 멀리 순간이동했으면 미끄러지지 않게 지난 자리를 모두 버리고 바로 옮김
  if (last && (a[13] !== o.life || Math.hypot(a[1] - last.x, a[2] - last.z) > 8)) { o.buf.length = 0; o.cx = o.cz = o.cy = o.cyaw = o.cpitch = 0; }
  o.life = a[13];
  // 이 자리에 '있던' 시각 = 소식이 만들어진 시각 - 묵은 시간. 같은 위치가 두 번 실려 와도 한 번만 넣음
  // → 상대 폰이 위치를 보내는 박자나 와이파이가 들쭉날쭉해도, 소식 하나가 사라져도 움직임이 덜컥거리지 않음
  const st = tm - (a[10] || 0);
  if (o.buf.length && st <= last.t) { if (st < last.t - 1000) { o.buf.length = 0; o.peaks.length = 0; } else return; }
  pushSample(o, { t: st, x: a[1], z: a[2], y: a[11] || 0, yaw: a[3], pitch: a[4] }, arr);
}
// 이번 화면에 그 사람을 그릴 자리를 o에 적음
function follow(o, dt, srvNow) {
  // 과거 보정 폭: 그 사람의 소식이 '평소' 얼마나 묵어서 오는지(o.want, 소식이 올 때마다 다시 셈)에 맞춤. 늘릴 때는 빨리, 줄일 때는 천천히
  const want = Math.max(INTERP_MIN, Math.min(INTERP_MAX, o.want));
  o.interp = o.interp ? o.interp + Math.max(-dt * 60, Math.min(dt * 200, want - o.interp)) : want;
  sampleAt(o, srvNow - o.interp, o);
  // 이어 그리던 자리와 새로 온 실제 자리의 차이는 한 번에 옮기지 않고 잠깐에 걸쳐 줄임 (순간이동처럼 튀지 않게)
  if (o.cx || o.cz || o.cy || o.cyaw || o.cpitch) {
    const k = Math.exp(-dt / CORR_SEC);
    o.cx *= k; o.cz *= k; o.cy *= k; o.cyaw *= k; o.cpitch *= k;
    if (Math.abs(o.cx) + Math.abs(o.cz) + Math.abs(o.cy) < 0.004 && Math.abs(o.cyaw) + Math.abs(o.cpitch) < 0.004) o.cx = o.cz = o.cy = o.cyaw = o.cpitch = 0;
    o.x += o.cx; o.z += o.cz; o.y += o.cy; o.yaw += o.cyaw; o.pitch += o.cpitch;
  }
}

function frame(t) {
  if (!running) return;
  raf = requestAnimationFrame(frame);
  const frameMs = t - lastT;
  const dt = Math.max(0, Math.min(0.1, frameMs / 1000 || 0)); // (게임 화면을 켠 직후 첫 장은 시각이 lastT보다 앞설 수 있음 → 거꾸로 가지 않게)
  if (sniper && fireCd > 0 && frameMs > 100) fireCd = Math.max(0, fireCd - (frameMs / 1000 - dt)); // 저격총 쿨타임은 진짜 시간으로: 다른 앱에 다녀오거나 화면이 멈춘 동안에도 줄어듦 (서버도 그렇게 셈)
  lastT = t;
  if (!me.spawned) return;
  if (frameMs > 0) tuneQuality(frameMs, t);
  if (frameMs > gapMax && frameMs < 3000) gapMax = frameMs;
  frames++;
  if (t - fpsAt >= 1000) { // 화면 속도 · 통신 지연 · (있으면) 화면 멈춤 표시
    fpsShown = Math.round(frames * 1000 / (t - fpsAt)); frames = 0; fpsAt = t;
    if (els.perf) {
      // 멈춤: 최근 1초 동안 화면 한 장이 가장 오래 걸린 시간. 70ms 넘게 멈췄을 때만 보여 줌 (폰이 버벅인 것 — 통신 문제와 구분)
      const stall = gapMax >= 70 ? Math.round(gapMax) : 0;
      // 끊김: 최근 2초 동안 서버 소식이 가장 크게 늦은 시간 (화면이 멈춰서 늦게 읽은 것은 뺌). 70ms 넘을 때만 보여 줌 → 이 폰과 공유기 사이가 끊기는 것
      spikePrev = spikeNow; spikeNow = Math.max(0, Math.round(lateMax - Math.max(0, gapMax - 17))); lateMax = 0;
      const spike = Math.max(spikeNow, spikePrev) >= 70 ? Math.max(spikeNow, spikePrev) : 0;
      els.perf.textContent = fpsShown + 'fps' + (pingMs == null ? '' : ' · ' + pingMs + 'ms') + (spike ? ' · 끊김 ' + spike + 'ms' : '') + (stall ? ' · 멈춤 ' + stall + 'ms' : '');
      // 화면이 초당 30장 미만, 통신 지연 80ms 초과, 끊김 150ms 이상, 멈춤 120ms 이상이면 빨갛게 → 어느 기기가 왜 느린지 바로 보임
      const bad = fpsShown < 30 || (pingMs != null && pingMs > 80) || spike >= 150 || stall >= 120;
      els.perf.style.color = bad ? '#ff8a8a' : ''; els.perf.style.opacity = bad ? '1' : '';
      // 이 폰의 와이파이가 계속 끊기면 한 판에 한 번 알려 줌 (게임이 아니라 이 폰과 공유기 사이 문제라는 것)
      netBadRun = spike >= 150 ? netBadRun + 1 : 0;
      if (netBadRun >= 6 && !netTold && !ended) { netTold = true; feed(window.HUB && window.HUB.out ? '이 폰의 인터넷이 자주 끊겨요 · 신호가 잘 잡히는 곳으로 옮겨 보세요' : '이 폰의 와이파이가 자주 끊겨요 · 공유기 가까이, 블루투스 끄기' + (/Android/i.test(navigator.userAgent) ? ', Wi-Fi 절전 끄기' : ''), false, 9000); }
      // 메인 화면에 알림: 누구 폰이 느린지 큰 화면에서 보임 (2초에 한 번)
      if (t - netSentAt >= 1900) { netSentAt = t; api.send({ t: 'net', p: pingMs == null ? -1 : pingMs, j: Math.max(spikeNow, spikePrev), f: fpsShown }); }
    }
    gapMax = 0;
  }
  step(dt, t);
  // 내 위치 보내기 (그리기 전에: 느린 폰은 한 장 그리는 데 오래 걸려서 그만큼 늦게 나감). 정해진 박자(nextSend)가 된 첫 화면에서. 화면 속도가 30 · 45 · 90이어도 평균은 정해진 횟수가 됨. 늦었다고 몰아 보내지는 않음(적어도 반 박자는 띄움)
  // 보낼 것이 밀려 있으면(와이파이가 막힌 순간) 위치는 건너뜀 → 발사·명중 소식이 밀린 위치 뒤에 줄 서지 않음
  if (t >= nextSend - 2 && me.alive && !ended && !(api.backlog && api.backlog() > 2048)) {
    const ms = sendMs(); nextSend = Math.max(nextSend + ms, t + ms / 2);
    const pm = { t: 'pos', x: +me.x.toFixed(3), z: +me.z.toFixed(3), yaw: +me.yaw.toFixed(3), pitch: +me.pitch.toFixed(3) };
    if (Number.isFinite(clockOff)) pm.tm = Math.round(t - clockOff); // 이 자리에 있던 때를 서버 시각으로 (화면 한 장의 시각 t에 맞춰 움직였으므로 보내는 순간이 아니라 t) → 늦게 도착해도 남의 화면에서 제때 움직임
    pm.l = me.life; // 몇 번째 목숨인지 → 부활하기 전 위치가 늦게 도착하면 서버가 버림
    if (me.y > 0.01) pm.y = +me.y.toFixed(2); // 2층·계단 높이
    if (me.falling) pm.f = 1; // 떨어지는 중 (가장자리에서 서버와 판단이 엇갈리지 않게 알림)
    api.fast(pm);
  }
  renderer.render(scene, camera);
  if (updateVignettes(dt)) { // 테두리 번쩍임이 있을 때만 한 번 더 겹쳐 그림
    renderer.autoClear = false;
    renderer.render(vig.scene, vig.cam);
    renderer.autoClear = true;
  }
}

// 통신 지연 재기: 화면 그리기와 상관없이 1초에 4번, 타이머로 보냄.
// 예전에는 화면을 그리기 직전에 보내서, 답이 와도 그리기가 끝날 때까지 못 읽었음
// → 숫자에 '화면 한 장 그리는 시간'이 섞여, 화면이 버벅일 때마다(예: 맞는 순간) 통신이 느려진 것처럼 튀었음
function sendPing() {
  if (!running) return;
  if (api && api.fast) api.fast({ t: 'ping', c: Math.round(performance.now() * 10) / 10 });
  // 간격을 매번 조금씩 다르게: 화면 그리는 박자와 겹쳐서 늘 바쁜 순간에만 재는 일을 피함
  pingTimer = setTimeout(sendPing, sendMs() > SEND_MS ? 450 + Math.random() * 200 : 170 + Math.random() * 120); // 폰이 많을 때는 덜 자주 (와이파이 부담)
}

// ---------- HUD ----------

function renderAmmo() {
  if (!els.ammo) return;
  const cool = coolShown = coolLong();
  els.ammo.classList.toggle('cool', cool);
  if (brMode) return renderBrAmmo();
  const item = me.rpg > 0, bk = baseKind(), magged = !item && magSize() > 0;
  els.ammo.classList.toggle('on', item || magged || cool);
  setText(els.ammo, item ? 'RPG × ' + me.rpg
    : magged ? (me.reload > 0 ? '장전 중… ' + me.reload.toFixed(1) + '초' : (bk === 'rpg' ? 'RPG ' : '머신건 ') + me.mag + ' / ' + magSize())
    : cool ? '다음 발 ' + (Math.ceil(fireCd * 10) / 10).toFixed(1) + '초' : '');
  els.shoot.classList.toggle('rpg', item || bk === 'mg' || bk === 'rpg');
  els.shoot.classList.toggle('dim', magged && me.reload > 0);
  const label = item ? 'RPG' : bk === 'mg' ? 'MG' : bk === 'rpg' ? 'RPG' : bk === 'snipe' ? 'SNIPE' : 'SHOOT';
  if (els.shoot.textContent !== label) els.shoot.textContent = label;
}

function renderBrAmmo() {
  const bk = baseKind(), item = me.rpg > 0;
  els.ammo.classList.add('on');
  const lab = BR_LABEL[brGun] || '권총';
  setText(els.ammo, item ? 'RPG × ' + me.rpg : bk === 'snipe' ? '저격총 ' + brAmmo + '발 남음'
    : me.reload > 0 ? '장전 중… ' + me.reload.toFixed(1) + '초' : lab + ' ' + me.mag + ' / ' + magSize());
  els.shoot.classList.toggle('rpg', item || bk === 'mg');
  els.shoot.classList.toggle('snipe', bk === 'snipe');
  els.shoot.classList.toggle('dim', magSize() > 0 && me.reload > 0);
  const label = item ? 'RPG' : bk === 'mg' ? 'MG' : bk === 'snipe' ? 'SNIPE' : bk === 'pistol' ? 'PISTOL' : 'SHOOT';
  if (els.shoot.textContent !== label) els.shoot.textContent = label;
}
// 투명 물약·붕대 버튼 (투명 물약은 모든 모드, 붕대는 배틀로얄)
function renderInv() {
  if (!els.invb) return;
  els.invb.classList.toggle('show', inv.invis > 0 && !ended);
  els.invb.querySelector('b').textContent = inv.invis;
  els.bandb.classList.toggle('show', brMode && inv.band > 0 && !ended);
  els.bandb.querySelector('b').textContent = inv.band;
  els.invb.querySelector('small').textContent = PC ? 'E' : '';
  els.bandb.querySelector('small').textContent = PC ? 'Q' : '';
}
function setBrGun(gun, ammo) {
  const changed = gun !== brGun;
  brGun = gun || 'pistol'; brAmmo = ammo || 0;
  me.rpg = brGun === 'rpg' ? brAmmo : 0;
  if (changed) { me.mag = magSize(); me.reload = 0; scoping = false; }
  sniper = brGun === 'sniper';
  renderAmmo();
}
function useItem(k) {
  if (!me.alive || ended) return;
  if (k === 'invis' && inv.invis > 0) api.send({ t: 'use', k: 'invis' });
  else if (k === 'band' && inv.band > 0) { if (me.hp >= 100) { feed('체력이 가득 찼어요', false); return; } api.send({ t: 'use', k: 'band' }); }
  else if (k === 'swap' && swapId !== null) api.send({ t: 'swap', id: swapId });
  const el = k === 'invis' ? els.invb : k === 'band' ? els.bandb : els.swap;
  el.classList.add('on'); setTimeout(() => el.classList.remove('on'), 150);
}
// 발밑의 무기 (주운 무기가 있을 때만 '교체' 버튼)
function updateSwap() {
  let best = null, bd = 1.8;
  if (brMode && me.alive && !ended && brGun !== 'pistol') {
    for (const [id, it] of items) {
      const k = ITEM_KINDS[it.kind];
      if (!WEAPON_ITEMS[k] || (WEAPON_ITEMS[k] === brGun && brGun !== 'sniper' && brGun !== 'rpg')) continue; // 같은 총은 바꿀 필요 없음
      const d = Math.hypot(it.x - me.x, it.z - me.z);
      if (d < bd && Math.abs(it.y - me.y) < 1.3) { bd = d; best = id; }
    }
  }
  if (best !== swapId) {
    swapId = best;
    els.swap.classList.toggle('show', best !== null);
    if (best !== null) els.swap.textContent = BR_LABEL[WEAPON_ITEMS[ITEM_KINDS[items.get(best).kind]]] + '(으)로 교체' + (PC ? ' [F]' : '');
  }
}

// ---------- 배틀로얄: 자기장 · 미니맵 · 보급품 · 관전 ----------
let zoneWall = null, zoneNext = null, miniBg = null, miniAt = 0;
const supMarks = [];
function setupBr() {
  if (zoneWall) { for (const m of [zoneWall, zoneNext]) { world.remove(m); disposeMesh(m); } zoneWall = zoneNext = null; }
  for (const s of supMarks.splice(0)) { world.remove(s.g); disposeMesh(s.g); }
  miniBg = null;
  if (!brMode) return;
  // (forceSinglePass: 벽은 색이 한 가지이고 깊이를 안 써서, 뒷면 · 앞면을 한 번에 그려도 결과가 같음. 두 번에 나눠 그리던 것을 한 번으로)
  const wallMat = new THREE.MeshBasicMaterial({ color: '#7a5cff', transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, fog: false, forceSinglePass: true });
  zoneWall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 60, 96, 1, true), wallMat);
  zoneWall.position.y = 30; zoneWall.renderOrder = 5;
  const ringMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, fog: false, forceSinglePass: true });
  zoneNext = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 96), ringMat);
  zoneNext.rotation.x = -Math.PI / 2; zoneNext.position.y = 0.06;
  world.add(zoneWall, zoneNext);
  zoneWall.visible = zoneNext.visible = false;
}
function updateZone() {
  if (!brMode || !zn || !zoneWall) return;
  const [cx, cz, r, nx, nz, nr] = zn;
  zoneWall.visible = true; zoneWall.position.x = cx; zoneWall.position.z = cz; zoneWall.scale.set(Math.max(0.5, r), 1, Math.max(0.5, r));
  zoneNext.visible = nr > 0.5 && nr < r - 0.5; zoneNext.position.x = nx; zoneNext.position.z = nz; zoneNext.scale.set(nr, nr, 1);
  if (!els.zonev) return; // 큰 화면 중계
  const outside = me.alive && !ended && Math.hypot(me.x - cx, me.z - cz) > r;
  els.zonev.classList.toggle('on', outside);
}
function drawMini(now) {
  if (!brMode || now - miniAt < 150 || !els.mini) return;
  miniAt = now;
  const c = els.mini, g = c.getContext('2d'), S = c.width, k = S / map.w;
  const X = (x) => (x + map.w / 2) * k, Z = (z) => (z + map.d / 2) * k;
  if (!miniBg) { // 맵 바탕 (한 번만 그림): 풀밭, 강, 건물
    miniBg = document.createElement('canvas'); miniBg.width = miniBg.height = S;
    const b = miniBg.getContext('2d');
    b.fillStyle = '#5b8f3f'; b.fillRect(0, 0, S, S);
    if (map.river) { b.fillStyle = '#3d7fc4'; b.fillRect(X(map.river.x0), 0, (map.river.x1 - map.river.x0) * k, S); }
    for (const d of map.decks || []) { b.fillStyle = '#b08850'; b.fillRect(X(d.x - d.sx / 2), Z(d.z - d.sz / 2), d.sx * k, Math.max(1.5, d.sz * k)); }
    for (const bx of map.boxes) {
      if (bx.kind === 'roof' || bx.kind === 'floor' || bx.kind === 'container' || bx.kind === 'tower') { b.fillStyle = bx.kind === 'container' ? '#9a6b4a' : '#cfc3a8'; b.fillRect(X(bx.x - bx.sx / 2), Z(bx.z - bx.sz / 2), Math.max(1, bx.sx * k), Math.max(1, bx.sz * k)); }
    }
  }
  g.clearRect(0, 0, S, S); g.drawImage(miniBg, 0, 0);
  if (zn) {
    const [cx, cz, r, nx, nz, nr] = zn;
    g.save(); g.fillStyle = 'rgba(110,70,230,.5)'; g.beginPath(); g.rect(0, 0, S, S); g.arc(X(cx), Z(cz), r * k, 0, Math.PI * 2, true); g.fill('evenodd'); g.restore();
    g.strokeStyle = '#d8ccff'; g.lineWidth = 2; g.beginPath(); g.arc(X(cx), Z(cz), r * k, 0, Math.PI * 2); g.stroke();
    if (nr > 0.5 && nr < r - 0.5) { g.strokeStyle = '#fff'; g.setLineDash([5, 4]); g.lineWidth = 1.5; g.beginPath(); g.arc(X(nx), Z(nz), nr * k, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
  }
  for (const sp of brSup) { g.fillStyle = sp[2] > 0 ? '#ffe27a' : '#ffb020'; g.fillRect(X(sp[0]) - 4, Z(sp[1]) - 4, 8, 8); g.strokeStyle = '#000'; g.lineWidth = 1; g.strokeRect(X(sp[0]) - 4, Z(sp[1]) - 4, 8, 8); }
  // 나 (보는 쪽 화살표). 관전 중이면 보고 있는 사람
  const so = !me.alive && killcam !== null ? others.get(killcam) : null;
  const px = so ? so.x : me.x, pz = so ? so.z : me.z, yaw = so ? so.yaw : me.yaw;
  g.save(); g.translate(X(px), Z(pz)); g.rotate(-yaw);
  g.fillStyle = so ? '#9be7ff' : '#ffe27a'; g.strokeStyle = '#000'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 6); g.lineTo(0, 3); g.lineTo(-6, 6); g.closePath(); g.fill(); g.stroke(); g.restore();
}
function renderBrInfo() {
  if (!brMode) return;
  const lines = ['생존 ' + brAlive + '명'];
  if (zn) {
    const t = zn[6], mmss = Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
    if (zn[8] >= 5) lines.push('<span class="warn">마지막 자기장</span>');
    else lines.push(zn[7] ? '<span class="warn">자기장 줄어드는 중 ' + mmss + '</span>' : '다음 자기장 ' + mmss);
    lines.push('밖은 초당 ' + zn[9] + ' 피해');
  }
  const h = lines.join('<br>');
  if (els.brinfo.innerHTML !== h) els.brinfo.innerHTML = h;
}
function supplyParts() {
  const g = new THREE.Group();
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 80, 10, 1, true), new THREE.MeshBasicMaterial({ color: '#ffd23a', transparent: true, opacity: 0.35, depthWrite: false, fog: false }));
  beam.position.y = 40;
  const crate = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.1, 1.4), new THREE.MeshLambertMaterial({ color: '#c33f2f' }));
  const band = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.25, 1.45), new THREE.MeshLambertMaterial({ color: '#ffd23a' }));
  const chute = new THREE.Mesh(new THREE.SphereGeometry(2.2, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#f2f2f2', side: THREE.DoubleSide }));
  chute.position.y = 4.2;
  crate.add(box, band, chute);
  g.add(beam, crate);
  return { g, crate };
}
function supplyMark(x, z, ms) {
  const { g, crate } = supplyParts();
  g.position.set(x, 0, z);
  world.add(g);
  supMarks.push({ g, crate, x, z, landAt: performance.now() + ms, fallMs: ms, gone: 0 });
}
function updateSupplies(now) {
  for (let i = supMarks.length - 1; i >= 0; i--) {
    const s = supMarks[i];
    const left = Math.max(0, s.landAt - now);
    s.crate.position.y = 0.55 + 70 * (left / s.fallMs);
    s.crate.rotation.y = now / 900;
    if (s.gone && now > s.gone) { world.remove(s.g); s.g.traverse((m) => { if (m.geometry) m.geometry.dispose(); if (m.material) m.material.dispose(); }); supMarks.splice(i, 1); }
  }
}
function onSupply(m) {
  if (m.ev === 'drop') {
    supplyMark(m.x, m.z, m.ms || 10000);
    feed('보급품이 떨어지고 있어요! (미니맵 노란 네모)', true);
    SFX.play('alarm');
  } else if (m.ev === 'land') {
    const s = supMarks.find((q) => Math.hypot(q.x - m.x, q.z - m.z) < 1);
    if (s) { s.landAt = 0; s.gone = performance.now() + 1500; }
    const d = Math.hypot(m.x - me.x, m.z - me.z);
    feed('보급품 도착 · ' + Math.round(d) + 'm', true);
  }
}
// 관전: 살아 있는 다른 사람을 차례로
function nextSpectate(step) {
  const alive = [...others.values()].filter((o) => o.hp > 0).map((o) => o.id).sort((a, b) => a - b);
  if (!alive.length) { killcam = null; return; }
  const i = alive.indexOf(killcam);
  killcam = alive[(i + (step || 1) + alive.length) % alive.length];
  const info = playerInfo(killcam);
  els.deadTitle.textContent = brPlace ? brPlace + '위로 탈락 · 관전 중' : '관전 중';
  setText(els.kcTag, '관전 · ' + (info ? info.name : ''));
  els.kcTag.style.display = '';
}

// 번쩍였다가 사라지는 효과. 예전에는 맞을 때마다 화면 배치를 강제로 다시 계산시켜(offsetWidth) 그 순간 폰이 멈칫할 수 있었음.
// 이제는 브라우저의 애니메이션 기능에 맡겨서 게임 진행(화면 그리기·통신 처리)을 막지 않음.
function flashEl(el, from, ms) {
  if (el.animate) {
    if (el._fx) el._fx.cancel();
    el._fx = el.animate([{ opacity: from }, { opacity: 0 }], { duration: ms, easing: 'ease' });
  } else { // 아주 오래된 브라우저
    el.style.transition = 'none'; el.style.opacity = String(from);
    void el.offsetWidth;
    el.style.transition = ''; el.style.opacity = '0';
  }
}

function flashHeal() { vig.heal.v = 1; }

// 여러 층 맵: 지금 몇 층인지 (기둥에 적힌 층 번호와 같은 색)
const FLOOR_COLOR = ['#2b8a57', '#d9661a', '#c2347a'];
let floorShown = null;
function floorNo(y) { let n = 1; for (let i = 1; i < map.floors.length; i++) if (y > map.floors[i] - 0.6) n = i + 1; return n; }
function renderFloor() {
  const n = map && map.floors ? floorNo(me.y) : 0;
  const t = n ? placeName(n) : '';
  if (t === floorShown) return;
  floorShown = t;
  els.floorv.classList.toggle('on', n > 0);
  if (n) { els.floorv.textContent = t; els.floorv.style.background = n === 1 && (t === map.outName || roomIn && roomIn[6]) ? '#3f5f8a' : FLOOR_COLOR[n - 1]; }
}
// 방이 있는 맵(학교)은 '2층 · 도서관', 건물 밖은 '운동장', 나머지는 '2층'. 문턱에서 이름이 깜빡이지 않게 방은 0.3m 들어가야 바뀜
let roomIn = null;
function placeName(n) {
  if (!map.rooms) return n + '층';
  const at = (r, m) => r[5] === n - 1 && me.x > r[1] + m && me.x < r[2] - m && me.z > r[3] + m && me.z < r[4] - m;
  if (!roomIn || !map.rooms.includes(roomIn) || !at(roomIn, -0.3) || map.rooms.some((r) => r !== roomIn && at(r, 0.3))) roomIn = map.rooms.find((r) => at(r, 0)) || null;
  return roomIn ? (roomIn[6] ? '' : n + '층 · ') + roomIn[0] : n === 1 ? map.outName : n + '층';
}

function renderHp() {
  els.hpFill.style.width = Math.max(0, me.hp) + '%';
  els.hpFill.style.background = me.hp > 50 ? '#3ddc5b' : me.hp > 25 ? '#ffc21a' : '#ff3d3c';
  els.hpNum.innerHTML = String(Math.max(0, me.hp)) + (me.shield > 0 ? '<small>+' + me.shield + '</small>' : '');
  els.shbar.classList.toggle('on', me.shield > 0);
  els.shFill.style.width = (me.shield / 50 * 100) + '%';
}

function sortedPlayers() {
  return api.snap().players.filter((p) => !p.bot || p.ai).sort((a, b) => (brMode ? (a.place || 99) - (b.place || 99) : 0) || (b.score || 0) - (a.score || 0)); // 훈련장 표적만 뺌 · 배틀로얄은 등수 순
}

function renderTeams(ts, site) {
  const target = api.snap().target || 2000;
  const sig = ts[0] + '|' + ts[1] + '|' + target;
  if (sig !== teamSig) { // 점수가 바뀔 때만 다시 그림 (위치 소식마다 다시 쓰지 않음)
    teamSig = sig;
    els.tb.textContent = String(ts[0]); els.tr.textContent = String(ts[1]);
    els.tb.style.color = TEAM_COLOR.blue; els.tr.style.color = TEAM_COLOR.red;
    els.fb.style.width = Math.min(100, (ts[0] / target) * 100) + '%'; els.fb.style.background = TEAM_COLOR.blue;
    els.fr.style.width = Math.min(100, (ts[1] / target) * 100) + '%'; els.fr.style.background = TEAM_COLOR.red;
  }
  if (site !== siteShown) {
    siteShown = site;
    els.siteText.textContent = site < 0 ? '거점 없음 · 킬 100점' : (map.site && map.site.y ? floorNo(map.site.y) + '층 ' : '') + (SITE_TEXT[site] || ''); // -1: 거점 없는 팀전
    els.siteText.style.color = site <= 0 ? '#fff' : SITE_COLOR[site];
    if (siteMesh) siteMesh.material.color.set(SITE_COLOR[site] || SITE_COLOR[0]);
  }
}

function renderBoard() {
  if (!els.board) return;
  els.board.textContent = '';
  if (!trainMode) return; // 순위는 결과 화면에서만 보여 줌 (안 보이는 표를 처치마다 만들지 않음)
  // 훈련장: 순위 대신 내 사격 기록
  const acc = stats.shots ? Math.round((stats.hits / stats.shots) * 100) : 0;
  const rows = [['명중률', acc + '%'], ['명중 / 발사', stats.hits + ' / ' + stats.shots], ['헤드샷', stats.hs], ['처치', stats.kills]];
  for (const [k, v] of rows) {
    const row = document.createElement('div'); row.className = 'row';
    const nm = document.createElement('span'); nm.textContent = k;
    const sc = document.createElement('b'); sc.textContent = String(v);
    row.append(nm, sc);
    els.board.appendChild(row);
  }
}

const TIER_COLOR = { 브론즈: '#d08b57', 실버: '#c9cfdb', 골드: '#ffc21a', 플래티넘: '#4fe0c8', 다이아: '#8fb4ff', 마스터: '#d29bff' };
const emblemSvg = (t, size, opt) => (window.tierSvg ? window.tierSvg(t, size, opt) : '');
const tierLevel = (t) => (window.TIER_LEVEL && !String(t).startsWith('배치') ? window.TIER_LEVEL[t] || 0 : 0);
let promoShown = null;
function tierColor(t) { return TIER_COLOR[t] || '#9a9cae'; }
function deltaText(d) { return d == null ? '' : (d > 0 ? '+' : d < 0 ? '−' : '±') + Math.abs(d); }

function renderResult() {
  const my = api.me(), snap = api.snap();
  const list = sortedPlayers();
  const mvp = snap.players.find((p) => p.id === snap.mvp);
  if (teamMode) {
    const won = snap.winner === myTeam;
    els.resultTitle.textContent = won ? '승리!' : '패배';
    els.resultTitle.style.color = TEAM_COLOR[snap.winner] || '#fff';
    const sc = ctfMode && snap.ctf && snap.ctf.score ? snap.ctf.score : snap.teamScore;
    els.resultSub.textContent = (snap.winner === 'blue' ? '블루' : '레드') + ' 팀 승리 · ' + sc.blue + ' : ' + sc.red + (ctfMode && sc.blue === sc.red ? ' (킬 ' + snap.ctf.kills.blue + ' : ' + snap.ctf.kills.red + ')' : '');
  } else {
    const rank = brMode ? ((snap.players.find((p) => my && p.id === my.id) || {}).place || 0) : list.findIndex((p) => my && p.id === my.id) + 1;
    els.resultTitle.textContent = mvp && my && mvp.id === my.id ? (brMode ? '최후의 1인!' : '우승!') : '게임 종료';
    els.resultTitle.style.color = '#fff';
    els.resultSub.textContent = rank ? rank + (brMode ? '위 / ' + snap.players.filter((p) => !p.benched).length + '명' : '등') : '';
  }
  const mine = my && snap.players.find((p) => p.id === my.id);
  if (mine) els.resultSub.textContent += ' · 내 기록 ' + (mine.kills || 0) + '킬 ' + (mine.deaths || 0) + '데스';
  const withBots = snap.players.some((p) => p.ai);
  els.botnote.textContent = withBots ? '🤖 봇과 한 판이라 랭크는 바뀌지 않아요' : '';
  els.solobtns.classList.toggle('on', !!snap.solo); // 혼자 하기: 폰에서 바로 다시 하거나 대기실로
  // 내 랭크 변화: "실버 1032 +32" (배치 중이면 "배치 1/3")
  const rk = mine && mine.rk;
  els.rkline.classList.toggle('on', !!(rk && rk.d != null));
  els.rkline.textContent = '';
  if (rk && rk.d != null) {
    const em = document.createElement('span'); em.className = 'emb'; em.innerHTML = emblemSvg(rk.t, 34);
    const t = document.createElement('span'); t.textContent = rk.t; t.style.color = tierColor(rk.t);
    els.rkline.append(em);
    const r = document.createElement('span'); r.textContent = rk.r + '점';
    const d = document.createElement('span'); d.textContent = deltaText(rk.d); d.className = rk.d > 0 ? 'up' : rk.d < 0 ? 'down' : '';
    els.rkline.append(t, r, d);
  }
  // 승급 · 강등 · 배치 완료 연출 (한 판에 한 번)
  const changed = rk && rk.d != null && rk.pt && rk.pt !== rk.t && !String(rk.t).startsWith('배치');
  const key = changed ? rk.pt + '>' + rk.t + '@' + rk.g : null;
  if (changed && promoShown !== key) {
    promoShown = key;
    const placement = String(rk.pt).startsWith('배치');
    const up = placement || tierLevel(rk.t) > tierLevel(rk.pt);
    els.promo.innerHTML = '';
    const big = document.createElement('div'); big.className = 'pe'; big.innerHTML = emblemSvg(rk.t, 150, { ribbon: rk.t });
    const tx = document.createElement('b'); tx.textContent = placement ? '배치 완료!' : up ? '승급!' : '강등';
    tx.style.color = up ? tierColor(rk.t) : '#ff8a8a';
    const sub = document.createElement('small'); sub.textContent = placement ? rk.t + ' 등급으로 시작해요' : rk.pt + ' → ' + rk.t;
    els.promo.append(big, tx, sub);
    els.promo.className = 'ui promo on' + (up ? ' up' : ' down');
    if (window.SFX) SFX.play(up ? 'fanfare' : 'hurt');
    clearTimeout(els.promo.timer);
    els.promo.timer = setTimeout(() => els.promo.classList.remove('on'), 3800);
  }
  els.rank.textContent = '';
  list.forEach((p, i) => {
    const row = document.createElement('div');
    if (my && p.id === my.id) row.className = 'me';
    const n = document.createElement('b'); n.textContent = String(brMode && p.place ? p.place : i + 1);
    const dot = document.createElement('i'); dot.style.background = dispColor(p);
    const nm = document.createElement('span'); nm.textContent = p.name;
    const kd = document.createElement('small'); kd.textContent = (p.kills || 0) + '킬 ' + (p.deaths || 0) + '데스';
    row.append(n, dot, nm);
    if (mvp && p.id === mvp.id) { const tag = document.createElement('em'); tag.textContent = 'MVP'; row.append(tag); }
    const sc = document.createElement('b'); sc.textContent = brMode ? (p.place ? p.place + '위' : '') : (p.score || 0) + '점';
    row.append(kd, sc);
    if (p.rk && p.rk.d != null) {
      const dl = document.createElement('small'); dl.className = 'dl'; dl.textContent = deltaText(p.rk.d);
      dl.style.color = p.rk.d > 0 ? '#5be38a' : p.rk.d < 0 ? '#ff7a7a' : '';
      row.append(dl);
    }
    els.rank.appendChild(row);
  });
  fitResult();
}
// 결과가 화면에 다 안 들어가면(낮은 가로 화면, 배틀로얄 10명 등) 순위를 두 줄로 촘촘하게
function fitResult() {
  if (!els.result || !ended) return;
  els.result.classList.remove('tight');
  if (els.rank.scrollHeight > els.rank.clientHeight + 1) els.result.classList.add('tight');
  rankMore();
}
function rankMore() { els.rank.classList.toggle('more', els.rank.scrollTop + els.rank.clientHeight < els.rank.scrollHeight - 2); }

function playerInfo(id) { return api.snap().players.find((p) => p.id === id) || null; }

// 체력 바 옆 내 킬/데스
function renderKd() {
  const my = api.me();
  const p = my && playerInfo(my.id);
  if (!els.kd || !p) return;
  const k = (p.kills || 0) + 'K <em>' + (p.deaths || 0) + 'D</em>';
  if (els.kd._k !== k) els.kd.innerHTML = els.kd._k = k;
}

function feed(text, mine, ms) {
  const d = document.createElement('div');
  d.textContent = text;
  if (mine) d.className = 'mine';
  els.feed.appendChild(d);
  while (els.feed.children.length > 3) els.feed.removeChild(els.feed.firstChild);
  setTimeout(() => { if (d.parentNode) d.parentNode.removeChild(d); }, ms || 3200);
}

function setEnded(v) {
  if (v === ended) return;
  ended = v;
  if (v && document.exitPointerLock && locked) document.exitPointerLock();
  setTimeout(renderLock, 0);
  els.result.classList.toggle('on', v);
  if (v) { els.dead.classList.remove('on'); resetInput(); renderResult(); els.timer.textContent = '0:00'; }
  renderInv(); if (els.swap) els.swap.classList.remove('show'); swapId = null; if (els.zonev) els.zonev.classList.remove('on');
  else clearPaint(); // 새 판이 시작되면 물감 자국을 지움
}

function die(killerName, killerId, how) {
  // 위치 소식(체력 0)과 '누가 맞혔다'는 소식은 길이 달라서 순서가 바뀔 수 있음 → 이미 쓰러졌으면 누가 잡았는지만 채움
  const late = !me.alive;
  if (late && (me.killer || !killerName)) return;
  me.killer = killerName || null;
  if (!late) { me.alive = false; scoping = false; deadUntil = performance.now() + RESPAWN_SEC * 1000; }
  killcam = killerId !== undefined && others.has(killerId) ? killerId : null;
  els.deadTitle.textContent = me.falling ? fallText(false) : killerName ? killerName + '에게 당했어요' + (how ? ' · ' + how : '') : '탈락!';
  els.kc.textContent = '';
  els.kcTag.style.display = killcam !== null ? '' : 'none';
  els.dead.classList.add('on');
  if (!late) SFX.play('death');
}

function revive() {
  me.alive = true; me.killer = null;
  killcam = null;
  els.dead.classList.remove('on');
}

// ---------- 서버 메시지 ----------

// 아이템은 자리만 기억해 두고, 그림은 drawItems가 종류마다 한 번에 그림 (배틀로얄은 아이템이 100개 가까이 깔림)
const ITEM_INVIS = ITEM_KINDS.indexOf('invis');
function syncItems(list, rg) {
  if (list) { // 아이템 목록은 바뀌었을 때만 옴
    const seen = new Set();
    for (const [id, kind, x, z, y] of list) {
      seen.add(id);
      if (!items.has(id)) items.set(id, { kind, k: ITEM_KINDS[kind] ? kind : ITEM_INVIS, x, y: y || 0, z });
    }
    for (const id of items.keys()) if (!seen.has(id)) items.delete(id);
  }
  if (brMode) return; // 배틀로얄 RPG는 내 무기 칸으로 따로 셈

  const ground = rg && rg[0] === 0;
  if (ground && !rpgItem) { rpgItem = makeRpgItem(); world.add(rpgItem); }
  if (!ground && rpgItem) { world.remove(rpgItem); disposeMesh(rpgItem); rpgItem = null; }
  if (ground) rpgItem.position.set(rg[1], rg[3] || 0, rg[2]);
  rpgHolder = rg && rg[0] === 1 ? rg[1] : null;
  const my = api.me();
  const mine = rpgHolder !== null && my && rpgHolder === my.id ? rg[2] : 0;
  // 방금 쏜 직후에는 서버 숫자가 한 박자 늦으므로 잠깐 기다렸다가 맞춤
  if (mine !== me.rpg && performance.now() - lastSpecial > 450) {
    if (!me.rpg && sniper && snipeCd > SNIPE_CD) fireCd = Math.min(fireCd, RPG_CD); // 막 주웠음: 저격총의 긴 쿨타임은 RPG까지 묶지 않음 (서버도 같음)
    me.rpg = mine; renderAmmo();
  }
}

function hurtFlash(color) {
  els.splash.style.background = color;
  // 물감 자국 위치는 배치를 다시 계산하지 않는 방식(transform)으로 옮김
  els.splash.style.transform = 'translate(' + Math.round(gw * (0.25 + Math.random() * 0.5)) + 'px,' + Math.round(gh * (0.3 + Math.random() * 0.4)) + 'px) translate(-50%,-50%)';
  vig.hurt.v = 1;
  flashEl(els.splash, 0.65, 1000);
}

function onRocket(m, my) {
  const shooter = playerInfo(m.id);
  const mine = my && m.id === my.id;
  if (!mine) { dropBall(m.pid, m.id); explode(m.e, shooter ? dispColor(shooter) : '#ffb02e', m.n); }
  if (mine && m.boom.some((b) => b[1])) SFX.play('kill');
  if (mine && m.boom.length) { stats.hits++; stats.kills += m.boom.filter((b) => b[1]).length; if (trainMode) renderBoard(); }
  for (const [id, killed, tk] of m.boom) {
    const victim = others.get(id);
    if (victim) victim.flash = 0.2;
    if (mine) { els.cross.classList.add('hit'); hitUntil = performance.now() + 200; }
    const v = playerInfo(id);
    if (my && id === my.id && shooter) { hurtFlash(dispColor(shooter)); SFX.play('hurt'); if (killed) die(shooter.name, shooter.id, 'RPG'); }
    if (killed && v) {
      if (mine) feed(v.name + (tk ? ' 팀킬 (RPG)' : ' 처치! (RPG) +100'), !tk);
      else if (shooter) feed(shooter.name + ' → ' + v.name + (tk ? ' (RPG 팀킬)' : ' (RPG)'), false);
    }
  }
}

function onItem(m, my) {
  const by = m.by !== undefined ? playerInfo(m.by) : null;
  const mine = my && m.by === my.id;
  if (m.k === 'useinvis') {
    if (mine) { feed('투명 2.5초!', true); SFX.play('invis'); }
  } else if (m.k === 'useband') {
    if (mine) { flashHeal(); feed('붕대 +50', true); SFX.play('shield'); }
  } else if (m.k === 'band') {
    if (mine) { feed('붕대 획득 (최대 2개)', true); SFX.play('pickup'); }
  } else if (WEAPON_ITEMS[m.k]) {
    if (mine) { feed(BR_LABEL[WEAPON_ITEMS[m.k]] + ' 획득!' + (m.k === 'sniper' ? ' 10발' : m.k === 'rpgun' ? ' 5발' : ''), true); SFX.play('pickup'); }
  } else if (m.k === 'shield') {
    if (mine) { flashHeal(); feed('보호막 +50', true); SFX.play('shield'); }
  } else if (m.k === 'invis') {
    if (mine) { feed('투명 물약 획득! ' + (PC ? 'E 키' : '👻 버튼') + '로 사용', true); SFX.play('pickup'); }
  } else if (m.k === 'mg') {
    if (mine) { feed('머신건 획득! 100발', true); SFX.play('pickup'); }
  } else if (m.k === 'rpg') {
    if (m.ev === 'spawn') { feed((map && map.rpgName || (ctfMode || !siteOn ? '가운데' : '거점')) + '에 RPG 등장!', true); SFX.play('alarm'); }
    else if (m.ev === 'take') { if (mine) SFX.play('pickup'); }
    if (m.ev === 'take') feed(mine ? 'RPG 획득! ' + (m.n || 5) + '발' : (by ? by.name : '?') + ' RPG 획득', mine);
    else if (m.ev === 'gone' && by && !mine) feed(by.name + '의 RPG가 사라짐', false);
  }
}

function applySpawn(m) {
  me.x = m.x; me.z = m.z; me.yaw = m.yaw; me.pitch = 0; me.spawned = true; me.life = m.l;
  me.hp = 100; me.shield = 0; me.invis = false; me.mag = magSize(); me.reload = 0; fireCd = m.cd ? (m.cd - (performance.now() - (m.at || performance.now()))) / 1000 : 0; // cd: 경기 중에 다시 들어왔을 때 남은 쿨타임(ms)
  if (!brMode) { inv.invis = 0; renderInv(); }
  vig.invis.target = 0; vig.invis.v = 0;
  me.falling = false; me.fallY = 0; me.fallV = 0; me.y = m.y || 0; me.vy = 0; me.viewY = me.y; landDip = 0; // (여러 층 맵은 위층에서 시작하기도 함)
  revive();
  renderAmmo(); renderHp();
}

export function onMessage(m) {
  if (!built || !running) return;
  const my = api.me();
  if (m.t === 'spawn') {
    applySpawn(m);
  } else if (m.t === 'w') {
    const tw = performance.now();
    if (m.tm <= wTm && m.tm > wTm - 3000) return; // 더 새것을 이미 받음 (위치 소식은 뒤바뀌어 올 수 있음. 훨씬 옛날이면 서버를 껐다 켠 것)
    const hole = wGot ? tw - wGot - sendMs() : 0; // 위치 소식이 끊겨 있던 시간 (빠른 길에서는 늦는 대신 사라지므로 이것도 '끊김'으로 셈)
    if (hole > lateMax && hole < 3000) lateMax = hole;
    wTm = m.tm; wGot = tw;
    const seen = new Set();
    const infos = api.snap().players;
    // 이 위치들이 만들어진 서버 시각. 가장 빨리 도착한 소식을 기준으로 서버 시각과 내 시각의 차이를 잡음
    let tm = tw;
    if (typeof m.tm === 'number') {
      tm = m.tm;
      const off = tw - tm;
      if (off < clockOff) { clockOff = off; lateRun = 0; }
      else if (off - clockOff > 1500) { if (++lateRun > 20) { clockOff = off; lateRun = 0; } } // 서버를 껐다 켠 경우 등
      else { lateRun = 0; if (off - clockOff > lateMax) lateMax = off - clockOff; }
    } else clockOff = 0;
    for (const a of m.p) {
      const id = a[0];
      if (my && id === my.id) {
        if (a[13] !== me.life) continue; // 부활 소식(spawn)과 이 소식은 길이 달라서, 부활 직후에 옛 체력(0)이 오거나 부활 소식보다 먼저 올 수 있음 → 같은 목숨 것만 봄
        if (a[5] !== me.hp || (a[6] || 0) !== me.shield) { me.hp = a[5]; me.shield = a[6] || 0; renderHp(); }
        // 탄창은 내 폰이 직접 세고, 오래 쏘지 않았는데 서버와 다르면 서버 숫자에 맞춤
        if (magSize() && performance.now() - lastSpecial > 600 && me.reload <= 0 && !a[9] && (a[8] || 0) !== me.mag) { me.mag = a[8] || 0; renderAmmo(); }
        const inv = !!(a[7] & 1);
        if (inv !== me.invis) { me.invis = inv; vig.invis.target = inv ? 1 : 0; gun.traverse((x) => { if (x.material) { const u = x.material.userData; x.material.transparent = inv || !!u.tr0; x.material.opacity = inv ? Math.min(0.35, u.op0 ?? 1) : (u.op0 ?? 1); } }); }
        if (me.hp <= 0) die(null); // (다시 살아나는 것은 부활 소식으로만)
        continue;
      }
      seen.add(id);
      let o = others.get(id);
      const info = infos.find((p) => p.id === id);
      if (!info) continue;
      if (o && (o.name !== info.name || o.color !== dispColor(info) || o.team !== info.team)) { disposeGroup(o.group); others.delete(id); o = null; }
      if (!o) { o = makeAvatar(info); others.set(id, o); }
      o.hp = a[5]; o.shield = a[6] || 0; o.invis = !!(a[7] & 1); o.safe = !!(a[7] & 2); o.gunCode = a[12];
      takeRow(o, a, tm, tw - clockOff);
    }
    for (const [id, o] of others) if (!seen.has(id)) { disposeGroup(o.group); others.delete(id); }
    if (m.ts) renderTeams(m.ts, m.site || 0);
    if (m.cf) renderCtf(m.cf, m.cs || [0, 0], m.left);
    if (m.br) { bridgeOpen = !!m.br[0]; bridgeLeft = m.br[1]; }
    syncItems(m.it || null, m.rg || null);
    if (m.zn) { zn = m.zn; brAlive = m.al || 0; brSup = m.sp || []; renderBrInfo(); }
    if (typeof m.left === 'number') {
      const s = Math.max(0, m.left);
      setText(els.timer, m.left === -1 ? '연장전' : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'));
      els.timer.classList.toggle('end', m.left === -1 || s <= 10);
    }
  } else if (m.t === 'pong') {
    // 최근 5번(약 1초) 중 가장 짧은 값을 보여 줌: 폰이 잠깐 바빠서 답을 늦게 읽은 경우를 걸러 내고 실제 통신 지연만 남김
    pingBuf.push(Math.max(0, performance.now() - m.c)); if (pingBuf.length > 5) pingBuf.shift();
    pingMs = Math.round(Math.min.apply(null, pingBuf));
  } else if (m.t === 'flag') {
    onFlagMsg(m);
  } else if (m.t === 'fire') {
    onFireMsg(m);
  } else if (m.t === 'shot' && m.k === 'rpg') {
    onRocket(m, my);
  } else if (m.t === 'item') {
    onItem(m, my);
  } else if (m.t === 'inv') {
    inv.invis = m.invis || 0; inv.band = m.band || 0; renderInv();
    if (brMode) setBrGun(m.gun || 'pistol', m.ammo || 0);
  } else if (m.t === 'sup') {
    onSupply(m);
  } else if (m.t === 'out') {
    const v = playerInfo(m.id);
    brAlive = m.left;
    if (my && m.id === my.id) {
      brOut = true; brPlace = m.place;
      els.deadTitle.textContent = m.place + '위로 탈락';
      inv.invis = inv.band = 0; renderInv();
    } else if (v) feed(v.name + ' 탈락 · 남은 ' + m.left + '명', false);
    renderBrInfo();
  } else if (m.t === 'zonek') {
    const v = playerInfo(m.id);
    if (my && m.id === my.id) { die(null); els.deadTitle.textContent = '자기장에 쓰러졌어요'; }
    else if (v) feed(v.name + ' 자기장에 쓰러짐', false);
  } else if (m.t === 'shot') {
    const shooter = playerInfo(m.id);
    const mine = my && m.id === my.id;
    if (!mine && shooter) {
      if (m.sn) {
        spawnTracer(m.o, m.e, dispColor(shooter), m.n);
        const w = where(m.o[0], m.o[2], 1, m.o[1]);
        SFX.play('snipe', w[0], w[1]);
      } else dropBall(m.pid, m.id); // 날아가던 탄환이 누군가에게 맞음
    }
    if (m.dmg) {
      const victim = others.get(m.hit);
      if (victim) victim.flash = 0.12;
      if (mine) {
        els.cross.classList.add('hit'); els.cross.classList.toggle('hs', !!m.hs); hitUntil = performance.now() + (m.hs ? 260 : 140);
        stats.hits++; if (m.hs) stats.hs++; if (m.kill) stats.kills++; if (trainMode) renderBoard();
        SFX.play(m.kill ? 'kill' : m.hs ? 'headshot' : 'hit');
        if (m.kill && m.hs) SFX.play('headshot');
      }
      if (my && m.hit === my.id && shooter) {
        hurtFlash(dispColor(shooter));
        SFX.play('hurt');
        if (m.kill) die(shooter.name, shooter.id, m.hs ? '헤드샷' : '');
      }
    }
    if (m.kill) {
      const v = playerInfo(m.hit);
      const hs = m.hs ? '헤드샷! ' : '';
      if (mine && v) feed(hs + v.name + (m.tk ? ' 팀킬' : ' 처치! +100'), !m.tk);
      else if (shooter && v) feed(shooter.name + ' → ' + v.name + (m.hs ? ' (헤드샷)' : '') + (m.tk ? ' (팀킬)' : ''), false);
    }
  } else if (m.t === 'fall') {
    const v = playerInfo(m.id);
    if (v && !(my && m.id === my.id)) {
      feed(v.name + ' ' + fallText(true), false);
      const o = others.get(m.id);
      if (o) { const w = where(o.x, o.z, 0.8); if (w[2] < 30) SFX.play('fall', w[0], w[1]); }
    }
  } else if (m.t === 'state') {
    renderBoard();
    renderKd();
    setEnded(m.phase === 'result');
    if (ended) renderResult();
  }
}

// ---------- 셰이더 미리 준비 ----------
// 폰은 어떤 재질을 '처음 그리는 순간' 그 재질의 셰이더를 만드느라 잠깐(수십 ms) 멈춤. 예전에는 그게 경기 중에 일어났음:
// 첫 상대가 화면에 들어올 때, 처음 맞을 때(테두리 번쩍임), 첫 탄환 · 폭발 · 로켓 · 저격 궤적 · 아이템 · 보급품이 보일 때, 뒤돌아 처음 보는 벽 …
// 이제 경기 중에 나올 것을 모두 미리 한 번씩(화면 구석 2픽셀에) 그려 둬서, 경기 중에는 새로 만들 일이 없음.
// 맵과 상관없는 것(캐릭터 · 물감 · 로켓 · 아이템 …)은 대기실에서 기다리는 동안(prepare), 맵에 딸린 것은 판을 시작할 때(warmUp) 함.
// 견본(warm)은 계속 들고 있음 → 폭발 · 궤적처럼 생겼다 없어지는 것이 다 사라져도 셰이더가 지워지지 않음 (예전엔 지워졌다가 다음에 또 만들었음)
let warm = null;
const warmHas = {};
function warmSamples(all) {
  if (!warm) { warm = new THREE.Group(); warm.visible = false; scene.add(warm); }
  const add = (key, make) => { if (!warmHas[key]) { warmHas[key] = true; warm.add(make()); } };
  add(lite ? 'char-lite' : 'char', () => makeCharacter({ name: '견본' }, '#ffffff', { lite }).group);
  add('label', () => nameSprite('견본'));
  add('bubble', () => { const B = bubbleParts(); return new THREE.Mesh(B.geo, B.shield); }); // (폭발도 같은 셰이더)
  add('ball', () => new THREE.Mesh(ballGeo, splatMat('#ffffff')));
  add('tracer', () => new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]), new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95 })));
  add('rocket', () => rocketMesh('#ffffff'));
  add('rpg', () => makeRpgItem());
  if (all || teamMode) add('ally', () => allyMarker('견본', 'blue'));
  if (all || brMode) add('supply', () => supplyParts().g);
}
function warmDraw() {
  // 숨겨 둔 것 · 화면 밖에 있는 것 · 아직 0개인 것까지 이번 한 장만 모두 그림
  const undo = [];
  scene.traverse((o) => {
    if (o.userData.tile) return; // 큰 맵의 땅 조각은 지금 선 자리에서 보이는 것만 (먼 조각까지 다 올리면 시작이 길어짐. 셰이더는 같은 것을 씀)
    if (!o.visible) { undo.push(o, 'visible', false); o.visible = true; }
    if (o.frustumCulled) { undo.push(o, 'frustumCulled', true); o.frustumCulled = false; }
    if (o.isInstancedMesh && !o.count) { undo.push(o, 'count', 0); o.count = 1; }
  });
  for (const it of vig.list) it.mesh.visible = true;
  renderer.compile(scene, camera); // 먼저 셰이더를 모두 주문해 두면(폰이 여러 개를 동시에 만듦) 아래에서 하나씩 기다리는 것보다 빨리 끝남
  renderer.setViewport(0, 0, 2, 2); renderer.setScissor(0, 0, 2, 2); renderer.setScissorTest(true);
  renderer.render(scene, camera);
  renderer.autoClear = false; renderer.render(vig.scene, vig.cam); renderer.autoClear = true;
  renderer.setScissorTest(false); renderer.setViewport(0, 0, gw, gh);
  for (let i = 0; i < undo.length; i += 3) undo[i][undo[i + 1]] = undo[i + 2];
  for (const it of vig.list) it.mesh.visible = false;
}
function warmUp() {
  warmSamples(false);
  // 시작하는 자리 · 방향으로 그려야 첫 화면에 보일 땅 조각의 모양 · 무늬가 여기서 올라감 (첫 화면에서 올리면 그때 멈칫함)
  if (me.spawned) { camera.position.set(me.x, map.eye + me.viewY, me.z); camera.rotation.set(me.pitch, me.yaw, 0); }
  cullN = 0; cullChunks();
  if (!lite && others.size) { // 멀리 있을 때 쓰는 모양도 미리 올림 (다들 멀리서 시작함)
    const L = [...others.values()];
    for (const o of L) o.av.animate(0, 0, 0, false, true);
    warmOnly(L.map((o) => o.av.mesh));
    for (const o of L) o.av.animate(0, 0, 0, false, false);
  }
  warmDraw();
}

// ---------- 시작 / 종료 ----------

// 화면 틀 만들기 (한 번만). 대기실의 prepare()와 시작의 start()가 겹쳐 불려도 한 번만 함
let initing = null;
function init() {
  if (!initing) initing = (async () => {
    maps = await (await fetch(new URL('./maps.json', import.meta.url))).json(); // (상대 주소: 게임 서버에서도, 웹의 혼자 연습에서도 같은 폴더)
    buildDom();
    initRenderer();
    bindInput();
    built = true;
  })().catch((e) => { initing = null; throw e; }); // 실패하면 다음에 다시 해 봄
  return initing;
}

// 대기실에서 기다리는 동안 미리 해 두기: 화면 틀을 만들고, 맵과 상관없는 것(캐릭터 · 물감 · 로켓 · 아이템 …)의 셰이더를 만들어 둠.
// 이렇게 안 하면 '시작'을 누른 뒤에 한꺼번에 만드느라 그만큼 늦게 뜸. 판이 이미 시작됐으면 아무것도 안 함 (start가 같은 일을 함)
let prepared = false, ready = false;
export async function prepare() {
  await init();
  if (running || prepared) return;
  prepared = true;
  layout();
  if (!scene.fog) scene.fog = new THREE.Fog(0x000000, 10, 100); // 안개가 있어야 경기 때와 같은 셰이더가 만들어짐 (색 · 거리는 맵을 만들 때 다시 정함)
  warmSamples(true);
  // 주문만 해 두면 폰이 뒤에서 만들고(그동안 대기실 화면은 안 멈춤), 다 되면 한 번 그려서 모양 · 무늬까지 올림
  try { await renderer.compileAsync(scene, camera); } catch (e) { /* 아래에서 그리면서 만들어짐 */ }
  if (running) return;
  warmDraw();
  ready = true;
  if (want) premap(want.id, want.lite);
}

// ---------- 대기실에서 맵 미리 짓기 ----------
// 고른 맵을 대기실에 있는 동안 조금씩(한 번에 7ms) 지어 두고, 셰이더와 무늬까지 그래픽 카드에 올려 둠 → '시작'을 눌러도 화면이 안 멈춤.
// play.html이 맵 · '가벼운 그래픽'이 정해지거나 바뀔 때마다 부름. 이미 지었거나 짓는 중이면 아무것도 안 함
const SLICE_MS = 7;
let job = null, jobTimer = 0, want = null, wantTimer = 0, dressing = null; // dressing: 다 지은 맵에 더할 것 (큰 화면의 바깥 땅)
export function premap(id, light) {
  if (wantTimer && want.id === id && want.lite === !!light) return;
  want = { id, lite: !!light };
  clearTimeout(wantTimer); wantTimer = 0;
  if (!ready || running) return; // prepare가 끝나면 그때 시작함
  const m = maps[id];
  if (!m || (job ? job.map === m && job.lite === want.lite : worldMap === m && worldLite === want.lite)) return;
  dropJob();
  wantTimer = setTimeout(() => { // 맵을 이것저것 눌러 보는 중이면 멈출 때까지 기다림
    wantTimer = 0;
    if (running) return;
    dropJob();
    job = { map: m, lite: want.lite, it: premapSteps(m, want.lite) }; jobTimer = setTimeout(pump, 0);
  }, 700);
}
function* premapSteps(m, light) {
  map = m; lite = light;
  yield* worldSteps();
  yield; dress();
  yield; warmSamples(false); // ('가벼운 그래픽'을 켜고 끄면 캐릭터 셰이더도 다름)
  yield* warmSteps();
}
function dress() { if (dressing && worldMap && !world.userData.dressed) { world.userData.dressed = true; dressing(world, map); } }
function pump() {
  if (!job || running) return;
  const until = performance.now() + SLICE_MS;
  let r;
  try { do r = job.it.next(); while (!r.done && !r.value && performance.now() < until); } catch (e) { console.warn('미리 짓다가 멈춤 (시작할 때 다시 지음)', e); dropJob(); return; }
  if (r.done) job = null; else jobTimer = setTimeout(pump, r.value || 6); // (yield 숫자 = 그만큼(ms) 쉬었다가)
}
function dropJob() { clearTimeout(jobTimer); clearTimeout(wantTimer); wantTimer = 0; if (job) { job.it.return(); job = null; } }
// 지어 둔 맵을 몇 조각씩 아주 작게(2×2점) 그려 봄: 셰이더 만들기 · 그래픽 카드로 보내기가 여기서 끝남
const WARM = 31; // 미리 그릴 것만 고르는 층(layers) 번호
const warmCam = new THREE.PerspectiveCamera(60, 2, 0.05, 260);
warmCam.layers.set(WARM);
function* warmSteps() {
  const list = [], seen = new Set();
  world.updateMatrixWorld(true);
  for (const top of [world, warm]) top.traverse((o) => { if (o.isMesh || o.isLine || o.isPoints || o.isSprite) list.push(o); });
  list.sort((a, b) => a.renderOrder - b.renderOrder); // 그리는 차례대로 (민사고 맵은 맨 먼저 그림자를 찍어 두는 것이 있음)
  for (const o of list) for (const mt of [].concat(o.material)) if (!seen.has(mt)) { seen.add(mt); renderer.compile(o, camera, scene); yield; }
  yield 200; // 셰이더는 그래픽 카드가 따로 만드니 잠깐 기다림
  for (let i = 0; i < 80 && DECO && DECO.pending && DECO.pending(); i++) yield 100; // 아직 받는 중인 그림도
  for (const o of list) {
    if (o.userData.tile) continue; // 큰 맵의 땅 조각은 시작하는 자리에서 보이는 것만 (warmUp)
    warmOnly([o]);
    yield;
  }
}
// 고른 것만 구석 2×2점에 한 번 그림
function warmOnly(list) {
  const undo = [], show = (o) => { if (!o.visible) { o.visible = true; undo.push(() => { o.visible = false; }); } };
  for (const o of list) {
    for (let p = o; p && p !== scene; p = p.parent) show(p);
    const cull = o.frustumCulled, n = o.count;
    o.frustumCulled = false; o.layers.enable(WARM); if (o.isInstancedMesh && !n) o.count = 1;
    undo.push(() => { o.frustumCulled = cull; o.layers.disable(WARM); if (o.isInstancedMesh) o.count = n; });
  }
  renderer.setViewport(0, 0, 2, 2); renderer.setScissor(0, 0, 2, 2); renderer.setScissorTest(true);
  renderer.render(scene, warmCam);
  renderer.setScissorTest(false); renderer.setViewport(0, 0, gw, gh);
  for (const f of undo) f();
}
export async function start(a) {
  api = a;
  if (!api.fast) api.fast = api.send; // 이 파일은 참가한 뒤에 받으므로, 서버를 새로 켜기 전부터 열려 있던 예전 play.html(빠른 길을 모름)과 섞일 수 있음 → 없으면 매 화면 오류가 나서 아무것도 안 그려지고 위치도 안 나감
  await init();
  const snap = api.snap();
  ctfMode = snap.mode === 'ctf';
  teamMode = snap.mode === 'team' || ctfMode; // 팀이 나뉘는 모드 (아군 표시, 팀 색)
  trainMode = snap.mode === 'train';
  stats.shots = stats.hits = stats.hs = stats.kills = 0;
  clockOff = Infinity; lateRun = 0; interpMs = 0; wTm = 0; wGot = 0; nextSend = 0; teamSig = ''; ctfSig = ''; siteShown = null; tapUntil = 0; pingBuf = []; gapMax = 0;
  lateMax = 0; spikePrev = 0; spikeNow = 0; netBadRun = 0; netTold = false; netSentAt = 0;
  resetVignettes(); hiding = false; if (els.hide) els.hide.classList.remove('on');
  ff = !!(snap.settings && snap.settings.ff);
  siteOn = !(snap.settings && snap.settings.site === false); // 거점을 끈 팀전: 거점을 안 그림
  lite = !!(snap.settings && snap.settings.lite);
  weaponMode = snap.weapon || 'normal';
  brMode = snap.mode === 'br';
  sniper = !brMode && weaponMode === 'sniper';
  snipeCd = !brMode && snap.settings && snap.settings.snipeMs ? snap.settings.snipeMs / 1000 : SNIPE_CD; coolShown = false;
  brGun = 'pistol'; brAmmo = 0; brOut = false; brPlace = 0; zn = null; brAlive = 0; brSup = []; swapId = null; inv.invis = inv.band = 0;
  els.shoot.classList.toggle('snipe', sniper);
  scoping = false; fov = 60; camera.fov = 60; camera.updateProjectionMatrix();
  const mine = playerInfo(api.me().id);
  myTeam = mine ? mine.team : null;
  const next = maps[snap.map || (teamMode ? 'team' : 'ffa')];
  for (const [id, o] of others) { disposeGroup(o.group); others.delete(id); }
  map = next;
  if (!buildWorld()) clearPaint();
  setupBr();
  els.mini.classList.toggle('on', brMode); root.classList.toggle('br', brMode); els.brinfo.classList.toggle('on', brMode); els.zonev.classList.remove('on'); els.swap.classList.remove('show');
  renderInv();
  root.hidden = false;
  resetInput();
  layout();
  const my = api.me();
  setGunSkin((my && my.rec && my.rec.skin) || 'default', dispColor(mine));
  if (siteGroup) siteGroup.visible = teamMode && !ctfMode && siteOn;
  els.teams.classList.toggle('on', teamMode && !ctfMode);
  els.ctfbar.classList.toggle('on', ctfMode);
  els.quit.classList.toggle('on', !!snap.solo);
  els.quit.style.top = trainMode ? 'calc(106px + var(--sa-t))' : ''; // 훈련장: 오른쪽 위 명중률 표 밑으로
  els.carry.classList.remove('on');
  setupFlags(snap);
  if (ctfMode) renderCtf(flagState, [snap.ctf.score ? snap.ctf.score.blue : 0, snap.ctf.score ? snap.ctf.score.red : 0], 0);
  els.timer.style.display = (teamMode && !ctfMode) || trainMode || brMode ? 'none' : '';
  els.board.style.display = trainMode ? '' : 'none'; // 순위는 결과 화면에서만
  els.kd.style.display = trainMode ? 'none' : '';
  if (teamMode && !ctfMode) renderTeams([snap.teamScore.blue, snap.teamScore.red], siteOn ? 0 : -1);
  running = true;
  clearTimeout(pingTimer); pingTimer = setTimeout(sendPing, 300);
  ended = false;
  els.result.classList.remove('on');
  els.feed.textContent = '';
  els.timer.textContent = '';
  const sp = api.spawn();
  if (sp) applySpawn(sp);
  renderBoard(); renderAmmo(); renderHp(); renderKd();
  setEnded(snap.phase === 'result');
  if (els.tip) { els.tip.style.opacity = '1'; setTimeout(() => { if (els.tip) els.tip.style.opacity = '0'; }, 6000); }
  if (snap.phase === 'game') SFX.play('start');
  const iv = api.inv && api.inv();
  if (iv && snap.phase === 'game') onMessage(iv); // 화면이 켜지기 전에 받은 소지품·총
  renderLock();
  // 다른 사람들의 캐릭터를 지금 만들어 둠 (예전엔 첫 소식이 올 때 만들어서 경기 첫 화면이 멈칫했음). 첫 소식이 오기 전까지는 안 보임(hp 0)
  if (snap.phase === 'game') for (const p of snap.players) if (p.id !== my.id && !others.has(p.id)) { const o = makeAvatar(p); o.hp = 0; o.group.visible = false; if (teamMode && o.team === myTeam) markAlly(o); others.set(p.id, o); }
  warmUp();
  prepared = ready = true; // (준비가 끝나기 전에 시작했거나 경기 중에 새로고침한 폰도 다음 대기실에서는 맵을 미리 짓게)
  // 선명도 자동 조절: 새 판은 처음부터 다시 잼 (시작하고 2.5초는 건너뜀. 선명도 값 자체는 지난 판에서 찾은 것을 이어 씀)
  qt.n = qt.sum = qt.slow = qt.ok = 0; qt.probe = null; qt.from = null; qt.skip = performance.now() + 2500;
  lastT = performance.now();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(frame);
}

export function stop() {
  running = false;
  clearTimeout(pingTimer);
  cancelAnimationFrame(raf);
  me.spawned = false;
  fsTried = false;
  resetInput();
  for (const [id, o] of others) { disposeGroup(o.group); others.delete(id); }
  removeFlags();
  if (built && world) clearPaint();
  if (root) root.hidden = true;
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
}

// ---------- 큰 화면 3D 중계 (host.html의 caster.js가 씀) ----------
// 맵 · 캐릭터 · 탄환 · 아이템 · 깃발은 폰 게임과 똑같은 그림을 빌려 씀 → 여기서 고치면 중계 화면도 같이 바뀜.
// 조작 · 내 총 · 점수 같은 폰 화면 부분은 켜지 않음. 언제 어디를 찍을지는 모두 caster.js가 정함.
let castSnap = null;
export const stage = {
  get camera() { return camera; },
  get renderer() { return renderer; },
  get scene() { return scene; },
  get world() { return world; },
  get map() { return map; },
  get theme() { return theme(); },
  get shadows() { return shadows; },
  // 한 번만: el 안에 그림판을 만들고, 맵과 상관없는 셰이더를 미리 만들어 둠
  async init(el) {
    maps = await (await fetch(new URL('./maps.json', import.meta.url))).json();
    root = el;
    api = { me: () => null, snap: () => castSnap, send() {} };
    initRenderer();
    for (const g of [gun, mgGun, launcher, pistolGun]) g.visible = false;
    splatSec = 14;
    scene.fog = new THREE.Fog(0x000000, 10, 100);
    this.resize(1280, 720, 1);
    warmSamples(true);
    try { await renderer.compileAsync(scene, camera); } catch (e) { /* 그리면서 만들어짐 */ }
    warmDraw();
    ready = true;
  },
  // 대기실에서 맵을 미리 조금씩 지음 (폰의 premap과 같음). 경기가 돌고 있지 않을 때만 부를 것
  premap(s, decorate) { dressing = decorate; if (s.map) premap(s.map, false); },
  resize(w, h, ratio) {
    gw = Math.max(2, Math.round(w)); gh = Math.max(2, Math.round(h));
    renderer.setDrawingBufferSize(gw, gh, ratio);
    camera.aspect = gw / gh; camera.updateProjectionMatrix();
  },
  // 새 판: 맵과 깃발을 준비. decorate(world)는 맵을 새로 지었을 때만 부름 (중계용 바깥 땅)
  begin(snap, decorate) {
    castSnap = snap;
    ctfMode = snap.mode === 'ctf'; teamMode = snap.mode === 'team' || ctfMode; trainMode = snap.mode === 'train'; brMode = snap.mode === 'br';
    siteOn = !(snap.settings && snap.settings.site === false);
    weaponMode = snap.weapon || 'normal'; sniper = false; lite = false; myTeam = null; zn = null; siteShown = null;
    for (const [id, o] of others) { disposeGroup(o.group); others.delete(id); }
    const next = maps[snap.map || (teamMode ? 'team' : 'ffa')];
    map = next;
    dressing = decorate;
    if (!buildWorld()) this.clearFx();
    dress();
    items.clear();
    setupBr(); setupFlags(snap);
    if (siteGroup) siteGroup.visible = snap.mode === 'team' && siteOn;
    warmSamples(false); warmDraw();
  },
  snap(s) { castSnap = s; },
  // 날아가던 탄환 · 폭발 · 물감을 모두 지움 (다시 보기로 건너뛸 때)
  clearFx() {
    clearPaint();
    for (const b of booms.splice(0)) for (const m of [b.ball, b.ring]) { world.remove(m); m.material.dispose(); }
    for (const t of tracers.splice(0)) { world.remove(t.line); t.line.geometry.dispose(); t.line.material.dispose(); }
  },
  avatar(info) {
    let o = others.get(info.id);
    if (!o) { o = makeAvatar(info); o.hp = 0; o.group.visible = false; others.set(info.id, o); }
    return o;
  },
  guard(o, on, safe) { o.bubble.visible = on; if (on) o.bubble.material = safe ? BUBBLE.safe : BUBBLE.shield; },
  drop(id) { const o = others.get(id); if (o) { disposeGroup(o.group); others.delete(id); } },
  color: (info) => dispColor(info),
  // 그 순간의 맵 상태 (위치 소식 한 장에 실려 온 것): 깃발, 아이템, RPG, 거점, 다리, 자기장
  state(f) {
    if (f.cf && flagObjs) { flagState = f.cf; carriers = new Set(f.cf.filter((q) => q[0] === 1).map((q) => q[3])); }
    if (f.br) { bridgeOpen = !!f.br[0]; bridgeLeft = f.br[1]; }
    if (f.zn) zn = f.zn;
    if (siteMesh && f.site !== undefined && f.site !== siteShown) { siteShown = f.site; siteMesh.material.color.set(SITE_COLOR[f.site] || SITE_COLOR[0]); }
    syncItems(f.it || null, f.rg || null);
  },
  get rpgHolder() { return rpgHolder; },
  get rpgAll() { return weaponMode === 'rpg'; },
  carrying: (id) => carriers.has(id),
  fire: (m) => onFireMsg(m),
  dropBall, explode, tracer: spawnTracer, splat: addSplat, inBush, onGround, rocketMesh,
  supply(m) { if (m.ev === 'drop') supplyMark(m.x, m.z, m.ms || 10000); else { const s = supMarks.find((q) => Math.hypot(q.x - m.x, q.z - m.z) < 1); if (s) { s.landAt = 0; s.gone = performance.now() + 1500; } } },
  cast: castWorld,
  sound(name, x, z, base) { const w = where(x, z, base); SFX.play(name, w[0], w[1]); },
  cut() { cullN = 0; }, // 화면이 다른 곳으로 뛰었음 → 큰 맵의 조각을 바로 다시 고름
  // 움직이는 것들을 dt초만큼 진행 (느린 화면이면 dt가 작음)
  tick(dt, tt) {
    me.yaw = Math.atan2(camera.matrixWorld.elements[8], camera.matrixWorld.elements[10]); // 소리의 좌우를 정하는 데 씀 (where)
    drawItems(tt);
    if (rpgItem) { rpgItem.userData.spin.rotation.y = tt * 1.4; rpgItem.userData.spin.position.y = 0.9 + Math.sin(tt * 2.4) * 0.1; }
    updateBooms(dt);
    if (brMode) { updateZone(); updateSupplies(performance.now()); }
    updateBridges(dt);
    if (DECO) DECO.tick(dt, camera);
    updateFlags(dt, tt * 1000);
    cullChunks();
    updateTracers(dt);
    updateBalls(dt);
  },
  render() { renderer.render(scene, camera); },
};

// 테스트용
export function debug() { return { map, lite, built: !job && !!map && worldMap === map, world, me, api, renderer, scene, camera, avatars: others, shots: stats.shots, interp: Math.round(interpMs), quality, others: others.size, view: [...others.values()].map((o) => [o.id, o.x, o.z, o.yaw, Math.round(o.interp || 0)]), gw, gh, rotated, running, ended, splats: splats.length, balls: balls.length, items: [...items.values()].map((it) => [it.kind, it.x, it.z]), rpgItem: !!rpgItem, rpgHolder, booms: booms.length, site: siteGroup ? siteGroup.visible : null }; }
