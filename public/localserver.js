// 혼자 연습(웹)용: 게임 서버(server.js)를 이 기기 안에서 돌리는 일꾼(Web Worker).
//  - 저장소 맨 위의 server.js를 그대로 받아 와서, Node에만 있는 것(http · fs · ws …)을 흉내 낸 것과 함께 실행해요.
//    → 봇 · 모드 · 맵 · 규칙이 진짜 서버와 똑같고, server.js를 고치면 혼자 연습에도 그대로 들어가요.
//  - practice.js의 가짜 WebSocket(LocalSocket)과 postMessage로 소식을 주고받아요.
//      화면 → 일꾼: { t: 'open' | 'msg' | 'close', id, data }
//      일꾼 → 화면: { t: 'open' | 'msg' | 'close', id, data } · 못 켰으면 { t: 'fail', msg }
//  - 화면과 다른 스레드라서 봇 계산(길 찾기 등)이 3D 그리기를 버벅이게 하지 않아요.
//  - 기록 · 랭크 파일은 없음(봇과 하는 판은 원래 랭크가 안 바뀜). 페이지를 새로 열면 처음부터예요.
'use strict';

const DEBUG = /[?&]debug=1/.test(self.location.search);
let wss = null;          // server.js가 만든 WebSocketServer(흉내)
let ready = false;
const waiting = [];      // 서버가 켜지기 전에 온 소식
const socks = new Map(); // id → 서버 쪽 연결

function post(m) { self.postMessage(m); }

// on/emit만 있는 작은 이벤트 도구 (Node의 EventEmitter 대신)
function emitter(obj) {
  const h = {};
  obj.on = (ev, fn) => { (h[ev] || (h[ev] = [])).push(fn); return obj; };
  obj.once = (ev, fn) => obj.on(ev, function once(...a) { h[ev] = h[ev].filter((f) => f !== once); fn(...a); });
  obj.emit = (ev, ...a) => { for (const fn of (h[ev] || []).slice()) fn(...a); return !!(h[ev] && h[ev].length); };
  return obj;
}

// 서버 쪽에서 본 연결 하나 (ws 라이브러리의 WebSocket 대신)
class ServerSocket {
  constructor(id) { emitter(this); this.id = id; this.readyState = 1; this.bufferedAmount = 0; }
  send(data) { if (this.readyState === 1) post({ t: 'msg', id: this.id, data: String(data) }); }
  ping() { Promise.resolve().then(() => this.emit('pong')); } // 같은 기기라 늘 바로 대답
  terminate() { this.close(); }
  close() { // 서버가 끊음
    if (this.readyState !== 1) return;
    gone(this);
    post({ t: 'close', id: this.id });
  }
}
function gone(s) {
  s.readyState = 3;
  socks.delete(s.id);
  if (wss) wss.clients.delete(s);
  s.emit('close');
}

function onPage(m) {
  if (!m || typeof m !== 'object') return;
  if (!ready) { waiting.push(m); return; }
  if (m.t === 'open') {
    const s = new ServerSocket(m.id);
    socks.set(m.id, s);
    wss.clients.add(s);
    post({ t: 'open', id: m.id });
    wss.emit('connection', s, { socket: { remoteAddress: '127.0.0.1' }, headers: {}, url: '/ws' });
  } else if (m.t === 'msg') {
    const s = socks.get(m.id);
    if (s && s.readyState === 1) s.emit('message', String(m.data));
  } else if (m.t === 'close') {
    const s = socks.get(m.id);
    if (s && s.readyState === 1) gone(s);
  }
}
self.onmessage = (e) => onPage(e.data);

// ---------- Node에만 있는 것 흉내 ----------
function noFile() { const e = new Error('ENOENT: 혼자 연습에는 파일이 없어요'); e.code = 'ENOENT'; return e; }
function nodeModules(maps) {
  return {
    http: {
      createServer: () => emitter({ listen() {}, close() {}, address: () => null }), // 주소를 열지 않음 ('listening'도 안 옴)
      get: () => emitter({ setTimeout() {}, destroy() {} }),
    },
    fs: {
      readFileSync() { throw noFile(); },
      readFile(file, cb) { setTimeout(() => cb(noFile()), 0); },
      writeFileSync() {}, mkdirSync() {}, renameSync() {}, existsSync: () => false,
    },
    path: {
      sep: '/',
      join: (...a) => a.filter(Boolean).join('/').replace(/\/+/g, '/'),
      dirname: (p) => String(p).replace(/\/[^/]*$/, '') || '/',
      extname: (p) => (/\.[^./]*$/.exec(String(p)) || [''])[0],
      normalize: (p) => String(p),
    },
    os: { networkInterfaces: () => ({}), hostname: () => 'practice' },
    child_process: { exec() {} },
    perf_hooks: { performance: self.performance },
    ws: { WebSocketServer: class { constructor() { emitter(this); this.clients = new Set(); wss = this; } } },
    'qrcode-generator': () => ({ addData() {}, make() {}, createSvgTag: () => '' }),
    './public/maps.json': maps,
  };
}

// Node의 타이머는 .unref()가 있고, setImmediate가 있음
const wrapTimer = (id) => ({ id, unref() { return this; }, ref() { return this; }, hasRef: () => false, [Symbol.toPrimitive]: () => id });
const unwrap = (t) => (t && typeof t === 'object' ? t.id : t);
const immQ = [], immCh = new MessageChannel();
immCh.port1.onmessage = () => { const fn = immQ.shift(); if (fn) fn(); };
const timers = {
  setInterval: (fn, ms, ...a) => wrapTimer(self.setInterval(fn, ms, ...a)),
  clearInterval: (t) => self.clearInterval(unwrap(t)),
  setTimeout: (fn, ms, ...a) => self.setTimeout(fn, ms, ...a),
  clearTimeout: (t) => self.clearTimeout(unwrap(t)),
  setImmediate: (fn, ...a) => { immQ.push(() => fn(...a)); immCh.port2.postMessage(0); },
};

async function boot() {
  const get = (url) => fetch(url, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(url + ' ' + r.status); return r; });
  const lib = (t, need) => { const m = { exports: {} }; new Function('module', 'require', t)(m, need); return m.exports; }, opt = (f) => get(new URL(f, self.location.href)).then((r) => r.text()).catch(() => undefined);
  const [src, maps, brain, net, flagT, flagN, know, flagF, siteT, siteN, rifle] = await Promise.all([
    get(new URL('../server.js', self.location.href)).then((r) => r.text()),
    get(new URL('maps.json', self.location.href)).then((r) => r.json()),
    get(new URL('snipebrain.js', self.location.href)).then((r) => r.text()).then(lib).catch(() => undefined), // 저격전 AI 봇의 눈 · 손 · 머리
    get(new URL('snipenet.js', self.location.href)).then((r) => r.text()).then(lib).catch(() => undefined), // 배운 신경망 (둘 중 하나라도 못 받으면 AI 봇만 빠짐)
    opt('flagbrain.js'), opt('flagnet.js'), // 깃발 뺏기에서 판 전체를 보는 머리와 그 신경망 (못 받으면 AI 봇이 예전 방식으로 깃발을 함)
    get(new URL('snipemap.js', self.location.href)).then((r) => r.text()).then(lib).catch(() => undefined), // 맵 경험 (못 받아도 돌아감)
    opt('flagfight.js'), // 깃발 뺏기에서 싸우는 신경망 (못 받으면 snipenet.js로)
    opt('sitebrain.js'), opt('sitenet.js'), opt('riflenet.js'), // 거점 있는 팀전도 같은 식 (못 받으면 예전처럼 거점으로 곧장 감)
  ]);
  const mods = nodeModules(maps);
  mods['./public/snipebrain.js'] = brain; mods['./public/snipenet.js'] = net; mods['./public/snipemap.js'] = know;
  try { mods['./public/riflenet.js'] = rifle ? lib(rifle) : undefined; } catch (e) { mods['./public/riflenet.js'] = undefined; } // 일반 총으로 싸우는 신경망 (못 받으면 일반 총에서는 비슷한 기존 봇이 대신함)
  try { if (brain && flagT && flagN) { mods['./public/flagbrain.js'] = lib(flagT, () => brain); mods['./public/flagnet.js'] = lib(flagN); if (flagF) mods['./public/flagfight.js'] = lib(flagF); } } catch (e) { console.warn(e); }
  try { if (brain && siteT && siteN) { mods['./public/sitebrain.js'] = lib(siteT, () => brain); mods['./public/sitenet.js'] = lib(siteN); } } catch (e) { console.warn(e); }
  mods['./public/sitebrain.js'] = mods['./public/sitebrain.js'] || undefined; mods['./public/sitenet.js'] = mods['./public/sitenet.js'] || undefined;
  mods['./public/flagbrain.js'] = mods['./public/flagbrain.js'] || undefined; mods['./public/flagnet.js'] = mods['./public/flagnet.js'] || undefined; mods['./public/flagfight.js'] = mods['./public/flagfight.js'] || undefined;
  const require = (name) => { if (name in mods) return mods[name]; throw new Error('혼자 연습에 없는 모듈: ' + name); };
  const module = { exports: {} };
  const env = {}; // 시험용(debug=1일 때만): 주소의 대문자 이름은 server.js 설정값으로 (예: ROUND_SEC=20, PP_BR_SPEED=4)
  if (DEBUG) new URLSearchParams(self.location.search).forEach((v, k) => { if (/^[A-Z][A-Z0-9_]*$/.test(k)) env[k] = v; });
  const proc = { env, platform: 'browser', argv: [], exit() {}, on() {}, cwd: () => '/' };
  const quiet = { log: DEBUG ? console.log.bind(console) : () => {}, info: () => {}, warn: console.warn.bind(console), error: console.error.bind(console) };
  const names = ['require', 'module', 'exports', '__dirname', '__filename', 'process', 'console', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'setImmediate'];
  const run = new Function(...names, src.replace(/^#!.*/, '') + '\n//# sourceURL=server.js');
  run(require, module, module.exports, '/practice', '/practice/server.js', proc, quiet,
    timers.setInterval, timers.clearInterval, timers.setTimeout, timers.clearTimeout, timers.setImmediate);
  if (!wss) throw new Error('server.js가 WebSocket 서버를 만들지 않았어요');
  ready = true;
  while (waiting.length) onPage(waiting.shift());
}

boot().catch((err) => {
  console.error(err);
  post({ t: 'fail', msg: String((err && err.message) || err) });
});
