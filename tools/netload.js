// 와이파이 부담 재기 (페인트볼, 최대 6명): 서버를 켜고 가짜 폰 N대를 붙여 경기를 돌리면서, 폰 한 대가 1초에 주고받는 메시지 수와 바이트를 잼
//  node tools/netload.js [폰 수=6] [잴 초=6]
//  MODE=team|ctf|br 모드 · WEAPON=mg 모두 머신건을 계속 쏨 · BATCH=0 쏘기 소식을 모으지 않고 바로(예전 폰처럼)
//  SERVER_DIR=다른 폴더 → 그 폴더의 server.js로 (예전 판과 비교할 때)
// 메인 화면은 서버와 같은 컴퓨터라 와이파이를 안 타므로 따로 적음. '와이파이 합계'는 폰들이 주고받는 것을 모두 더한 것
// (메시지 하나가 대개 와이파이 패킷 하나. 사람이 많을 때 끊기는 건 바이트보다 패킷 수가 많아서인 경우가 많음)
'use strict';
const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('ws');

const N = Math.min(6, Number(process.argv[2]) || 6), SECS = Number(process.argv[3]) || 6;
const PORT = 3900 + Math.floor(Math.random() * 90);
const SEND_MS = Number(process.env.SEND_MS) || 0; // 0이면 서버가 알려 주는 간격(없으면 33)을 따름
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const srv = spawn(process.execPath, [path.join(process.env.SERVER_DIR || path.join(__dirname, '..'), 'server.js')], {
  env: Object.assign({}, process.env, { PORT: String(PORT), NO_OPEN: '1', RECORDS_FILE: path.join(require('os').tmpdir(), 'pb-netload-' + PORT + '.json') }),
  stdio: ['ignore', 'pipe', 'inherit'],
});
srv.stdout.on('data', () => {});

function counter() { return { inN: 0, inB: 0, outN: 0, outB: 0, kinds: {} }; }
function open(onMsg) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  ws.c = counter(); ws.counting = false;
  const send0 = ws.send.bind(ws);
  ws.sendJ = (m) => { const s = JSON.stringify(m); if (ws.counting) { ws.c.outN++; ws.c.outB += Buffer.byteLength(s); } if (ws.readyState === 1) send0(s); };
  ws.on('message', (raw) => {
    const s = raw.toString(); let m; try { m = JSON.parse(s); } catch { return; }
    const list = Array.isArray(m) ? m : [m]; // 여러 소식을 한 덩어리로 보낸 것도 와이파이로는 한 번
    if (ws.counting) { ws.c.inN++; ws.c.inB += raw.length; for (const x of list) ws.c.kinds[x.t] = (ws.c.kinds[x.t] || 0) + 1; }
    for (const x of list) onMsg(ws, x);
  });
  return new Promise((res, rej) => { ws.on('open', () => res(ws)); ws.on('error', rej); });
}

(async () => {
  let host = null;
  for (let i = 0; i < 50 && !host; i++) { await sleep(100); host = await open(() => {}).catch(() => null); }
  if (!host) { console.log('서버에 붙지 못함'); srv.kill(); process.exit(1); }
  host.sendJ({ t: 'host' });
  const phones = [];
  for (let i = 0; i < N; i++) {
    const ws = await open((w, m) => {
      if (m.t === 'you' && m.id) w.myId = m.id;
      if (m.t === 'w' && !w.car) { const a = m.p.find((q) => q[0] === w.myId); if (a) w.car = { x: a[1], z: a[2], yaw: a[3] }; }
      if (m.t === 'state' && m.net) w.upMs = m.net;
      if (m.t === 'spawn') w.life = m.l;
      if (m.t === 'w') w.off = Math.min(w.off === undefined ? Infinity : w.off, Date.now() - m.tm); // 서버 시계와의 차이 (폰 화면이 하는 것처럼)
    });
    ws.sendJ({ t: 'join', key: 'netload' + PORT + 'x' + i, name: '폰' + (i + 1) });
    phones.push(ws);
  }
  await sleep(400);
  if (process.env.MODE) host.sendJ({ t: 'mode', mode: process.env.MODE });
  if (process.env.WEAPON) host.sendJ({ t: 'weapon', w: process.env.WEAPON }); // mg면 모두가 머신건을 계속 쏨
  await sleep(200);
  host.sendJ({ t: 'start' });
  await sleep(1500);
  // 폰처럼: 내 차 상태를 정해진 간격으로, 지연 재기를 0.17~0.29초마다
  const t0 = Date.now();
  for (const w of phones) {
    const drive = () => {
      if (w.car) {
        const dt = ((w.upMs || SEND_MS || 33)) / 1000, v = 3, k = (Date.now() - t0) / 1000;
        w.car.x += Math.sin(k + w.myId) * v * dt; w.car.z += Math.cos(k * 0.7 + w.myId) * v * dt; w.car.yaw += 0.03;
        w.sendJ({ t: 'pos', x: +w.car.x.toFixed(3), z: +w.car.z.toFixed(3), yaw: +w.car.yaw.toFixed(3), pitch: +(Math.sin(k) * 0.2).toFixed(3), tm: Date.now() - w.off, l: w.life });
      }
      w.dt = setTimeout(drive, w.upMs || SEND_MS || 33);
    };
    // 머신건: 0.05초마다 한 발, 다섯 발에 한 번은 맞힘 소식. 폰처럼 첫 발은 바로, 그 뒤 34ms 안의 것은 모아 한 덩어리로 보냄(BATCH=0이면 늘 바로). 위치에는 붙이지 않음: 위치는 사라져도 되는 빠른 길로 감
    let pid = 1, q = [];
    let qT = 0, qAt = 0; const flushQ = () => { clearTimeout(qT); qT = 0; if (!q.length) return; qAt = Date.now(); const d = q.length === 1 ? q[0] : q; q = []; if (Array.isArray(d)) { if (w.counting) { w.c.outN++; w.c.outB += Buffer.byteLength(JSON.stringify(d)); } if (w.readyState === 1) w.send(JSON.stringify(d)); } else w.sendJ(d); };
    const shoot = () => {
      if (w.car && process.env.WEAPON === 'mg') {
        const id = pid++, f = { t: 'fire', pid: id, k: 'mg', o: [w.car.x, 1.5, w.car.z], d: [Math.sin(w.car.yaw), 0, Math.cos(w.car.yaw)] };
        if (process.env.BATCH === '0') w.sendJ(f); else { q.push(f); if (!qT) qT = setTimeout(flushQ, Math.max(0, qAt + 34 - Date.now())); }
        if (id % 5 === 0) { const h = { t: 'hit', pid: id - 2, e: [w.car.x + 3, 1, w.car.z + 3], n: [0, 1, 0] }; if (process.env.BATCH === '0') w.sendJ(h); else q.push(h); }
      }
      w.st = setTimeout(shoot, 50);
    };
    shoot();
    const ping = () => { w.sendJ({ t: 'ping', c: Date.now() % 100000 }); w.pt = setTimeout(ping, (w.upMs || 33) > 33 ? 450 + Math.random() * 200 : 170 + Math.random() * 120); };
    drive(); ping();
  }
  await sleep(500);
  for (const w of [host, ...phones]) { w.counting = true; w.c = counter(); }
  await sleep(SECS * 1000);
  for (const w of [host, ...phones]) w.counting = false;

  const per = (v) => v / SECS;
  const ph = phones.map((w) => w.c);
  const avg = (k) => per(ph.reduce((a, c) => a + c[k], 0) / ph.length);
  const kinds = {}; for (const c of ph) for (const k in c.kinds) kinds[k] = (kinds[k] || 0) + c.kinds[k];
  const kindStr = Object.keys(kinds).map((k) => `${k} ${(kinds[k] / ph.length / SECS).toFixed(0)}`).join(', ');
  const totN = ph.reduce((a, c) => a + c.inN + c.outN, 0) / SECS, totB = ph.reduce((a, c) => a + c.inB + c.outB, 0) / SECS;
  console.log(`페인트볼(${process.env.MODE || 'ffa'}${process.env.WEAPON ? ' · ' + process.env.WEAPON : ''}) · 폰 ${N}대 · ${SECS}초`);
  console.log(`  폰 한 대가 받음  : ${avg('inN').toFixed(0)}개/초, ${(avg('inB') / 1024).toFixed(1)} KB/초  (${kindStr})`);
  console.log(`  폰 한 대가 보냄  : ${avg('outN').toFixed(0)}개/초, ${(avg('outB') / 1024).toFixed(1)} KB/초`);
  console.log(`  메인 화면이 받음 : ${per(host.c.inN).toFixed(0)}개/초, ${(per(host.c.inB) / 1024).toFixed(1)} KB/초 (같은 컴퓨터, 와이파이 아님)`);
  console.log(`  와이파이 합계    : ${totN.toFixed(0)}개/초, ${(totB / 1024).toFixed(0)} KB/초 (${(totB * 8 / 1e6).toFixed(2)} Mbps)`);
  for (const w of phones) { clearTimeout(w.dt); clearTimeout(w.pt); clearTimeout(w.st); w.close(); }
  host.close(); srv.kill(); process.exit(0);
})();
