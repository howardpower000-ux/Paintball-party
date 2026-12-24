// 딜레이 재기 (페인트볼): 나쁜 와이파이를 흉내 낸 상태에서, 폰 화면에 다른 사람이 실제보다 몇 ms 늦게 그려지는지를 잼
//  서버 + tools/netsim.js(나쁜 와이파이 흉내) + 가짜 폰들(그중 하나가 '움직이는 사람') + 진짜 폰 화면(크로미움 한 대)을 띄움
//  '움직이는 사람'은 위치를 보낼 때 고개 방향 값에 '지금 시각'을 실어 보냄 → 보는 폰 화면에 그려진 방향 값을 읽으면 그 그림이 몇 ms 전 것인지 나옴
//
//  node tools/lagcheck.js                     기본 조건 몇 가지를 재서 표로
//  node tools/lagcheck.js psViewer lossViewer3  고른 조건만 (이름은 아래 SCENARIOS)
//  SECS=20 한 조건을 재는 시간 · PAR=2 동시에 돌리는 수 · SERVER_DIR=다른 폴더 → 그 폴더의 판을 잼 (예전 판과 비교. 그 판 game.js의 debug()에 view가 있어야 함)
//  준비: 크로미움을 띄우는 playwright가 필요함 (게임 자체에는 필요 없어서 package.json에는 없음) →  npm i --no-save playwright && npx playwright install chromium
//
//  표 읽는 법 (모두 ms)
//   lagAvg / lagP95 / lagMax : 다른 사람이 화면에 늦게 보이는 정도 (평균 / 나쁜 5% / 최악)
//   freezePct                : 다른 사람이 멈춰 보인 시간의 비율(%)      jumpsPerMin: 순간이동처럼 튄 횟수(분당)
//   interpAvg                : 폰이 일부러 과거를 그리는 폭 (game.js INTERP_*)
//   netAvg / netP95          : 화면과 상관없이 소식 자체가 폰에 도착하기까지 (와이파이 + 서버 박자)
//   fireAvg / fireP95        : 남이 쏜 소식이 도착하기까지
'use strict';
const { spawn, execFileSync } = require('child_process');
const path = require('path');
const os = require('os');

// ----- 조건 모음. viewer = 보는 폰, mover = 움직이는 사람 폰, rest = 나머지 폰, 맨 위 stall = 서버 컴퓨터 쪽 와이파이 -----
const L1 = { loss: 0.01, rec: [50, 120], rtoP: 0.25, rto: [220, 450] };
const L3 = { loss: 0.03, rec: [50, 120], rtoP: 0.25, rto: [220, 450] };
const J = { delay: 4, jitter: 30 };
const all = (m) => ({ viewer: { up: m, down: m }, mover: { up: m, down: m }, rest: { up: m, down: m } });
const SCENARIOS = {
  clean: { phones: 4 },                                                                        // 좋은 와이파이, 폰 4대
  clean6: { phones: 6 },                                                                       // 좋은 와이파이, 폰 6대
  awdlServer: { phones: 4, stall: { period: 1100, dur: 80, jit: 200 } },                       // 서버 맥이 1초마다 0.08초씩 딴 데 감 (AirDrop)
  awdlServer6: { phones: 6, stall: { period: 1100, dur: 80, jit: 200 } },
  awdlPhone: { phones: 4, viewer: { stall: { period: 1000, dur: 80, jit: 200 } } },            // 보는 폰만 1초마다 0.08초씩 끊김
  awdlMover: { phones: 4, mover: { stall: { period: 1000, dur: 80, jit: 200 } } },             // 상대 폰만 끊김
  jitter: Object.assign({ phones: 4 }, all(J)),                                                // 모두 들쭉날쭉 (0~30ms)
  loss1: Object.assign({ phones: 4 }, all(L1)),                                                // 모두 1%씩 사라짐
  loss3: Object.assign({ phones: 4 }, all(L3)),                                                // 모두 3%씩 사라짐
  loss1x6: Object.assign({ phones: 6 }, all(L1)),
  psViewer: { phones: 4, viewer: { stallDir: 'down', stall: { period: 102, dur: 92, jit: 0 } } },     // 보는 폰이 와이파이 절전: 소식을 0.1초마다 몰아서 받음
  psViewer200: { phones: 4, viewer: { stallDir: 'down', stall: { period: 204, dur: 190, jit: 0 } } }, // 0.2초마다 몰아서
  spikeViewer: { phones: 4, viewer: { stall: { period: 2500, dur: 130, jit: 1500 } } },        // 보는 폰만 1~4초에 한 번 0.13초 끊김
  lossViewer3: { phones: 4, viewer: { up: L3, down: L3 } },                                    // 보는 폰만 3% 사라짐 (공유기에서 멀 때)
  rareRto: { phones: 4, viewer: { down: { loss: 0.004, rtoP: 1, rto: [300, 500] } }, mover: { up: { loss: 0.004, rtoP: 1, rto: [300, 500] } } }, // 드물게 0.3~0.5초 통째로 늦음
  bad: Object.assign({ phones: 6, stall: { period: 1100, dur: 80, jit: 200 } }, all(Object.assign({}, J, L1))), // 다 겹친 최악
  // 진짜 TCP에 패킷 손실 넣기 (리눅스 + root + nft 필요. 중계기 흉내가 아니라 커널이 실제로 다시 보내는 것을 봄)
  real1: { phones: 4, nft: { loss: 1 } },
  real3: { phones: 4, nft: { loss: 3 } },
  real5: { phones: 4, nft: { loss: 5 } },
  realBurst: { phones: 4, nft: { loss: 0, burst: { every: 900, jit: 500, dur: [50, 140] } } },  // 0.4~1.4초마다 0.05~0.14초 동안 통째로 끊김
  realBurst2: { phones: 4, nft: { loss: 1, burst: { every: 500, jit: 300, dur: [40, 200] } } },
};
const DEFAULT = ['clean', 'clean6', 'awdlServer', 'psViewer', 'spikeViewer', 'lossViewer3', 'loss1', 'bad'];

if (process.argv[2] === '--one') one(process.argv[3], JSON.parse(process.argv[4])).catch((e) => { console.error('실패', e); process.exit(1); });
else runner();

// ----- 여러 조건을 차례로 돌려 표로 -----
function runner() {
  const names = process.argv.slice(2);
  const list = names.length ? names : DEFAULT;
  const bad = list.filter((n) => !SCENARIOS[n]);
  if (bad.length) { console.error('모르는 조건: ' + bad.join(', ') + '\n고를 수 있는 것: ' + Object.keys(SCENARIOS).join(' ')); process.exit(1); }
  const dir = path.resolve(process.env.SERVER_DIR || path.join(__dirname, '..'));
  const secs = Number(process.env.SECS) || 20, PAR = Number(process.env.PAR) || 2;
  const res = {};
  let i = 0, running = 0;
  const next = () => {
    while (running < PAR && i < list.length) {
      const name = list[i++]; running++;
      const sc = Object.assign({ name, secs }, SCENARIOS[name]);
      const c = spawn(process.execPath, [__filename, '--one', dir, JSON.stringify(sc)], { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = ''; c.stdout.on('data', (b) => { out += b; }); c.stderr.on('data', (b) => { out += b; });
      c.on('exit', () => { running--; try { res[name] = JSON.parse(out.trim().split('\n').pop()); } catch { res[name] = { err: out.slice(-400) }; } next(); });
    }
    if (running || i < list.length) return;
    const cols = ['lagAvg', 'lagP95', 'lagMax', 'freezePct', 'jumpsPerMin', 'interpAvg', 'netAvg', 'netP95', 'fireAvg', 'fireP95', 'fps'];
    console.log(['조건'.padEnd(12), ...cols.map((c) => c.padStart(12))].join(''));
    for (const n of list) {
      const r = res[n];
      if (r.err) { console.log(n.padEnd(14) + ' 실패: ' + r.err); continue; }
      console.log([n.padEnd(14), ...cols.map((c) => String(r[c]).padStart(12))].join('') + (r.errs && r.errs.length ? '  화면 오류: ' + JSON.stringify(r.errs) : ''));
    }
    if (process.env.OUT) require('fs').writeFileSync(process.env.OUT, JSON.stringify(res, null, 1));
  };
  next();
}

// ----- 조건 하나를 재기 -----
async function one(DIR, SC) {
  const WebSocket = require('ws');
  let chromium;
  try { ({ chromium } = require('playwright')); } catch { console.error('playwright가 없어요 → npm i --no-save playwright && npx playwright install chromium'); process.exit(1); }
  const PHONES = Math.min(6, SC.phones || 4), SECS = SC.secs || 20;
  const PORT = 20000 + Math.floor(Math.random() * 20000);
  const DIRECT = !!SC.nft; // 진짜 TCP에 손실을 넣는 경우: 중계기 없이 바로 붙음
  const VP = DIRECT ? PORT : PORT + 1, MP = DIRECT ? PORT : PORT + 2, OP = DIRECT ? PORT : PORT + 3;
  const TABLE = 'pblag' + PORT;
  const nft = (...args) => { try { execFileSync('nft', args, { stdio: 'pipe' }); } catch (e) { console.error('nft 실패 (리눅스 root에서만 됨)', String(e.stderr || e)); } };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const q = (arr, p) => { if (!arr.length) return NaN; const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : NaN);

  const srv = spawn(process.execPath, [path.join(DIR, 'server.js')], {
    cwd: DIR, stdio: 'ignore',
    env: Object.assign({}, process.env, { PORT: String(PORT), NO_OPEN: '1', ROUND_SEC: '900', RECORDS_FILE: path.join(os.tmpdir(), `pb-lagcheck-${PORT}.json`) }),
  });
  const sim = DIRECT ? null : spawn(process.execPath, [path.join(__dirname, 'netsim.js'), JSON.stringify({
    target: PORT, stall: SC.stall, seed: SC.seed === undefined ? 7 : SC.seed,
    links: [Object.assign({ port: VP }, SC.viewer || {}), Object.assign({ port: MP }, SC.mover || {}), Object.assign({ port: OP }, SC.rest || {})],
  })], { stdio: 'ignore' });
  const cleanup = () => {
    try { srv.kill(); } catch {}
    try { if (sim) sim.kill(); } catch {}
    if (DIRECT) { try { execFileSync('nft', ['delete', 'table', 'inet', TABLE], { stdio: 'pipe' }); } catch {} }
    try { require('fs').unlinkSync(path.join(os.tmpdir(), `pb-lagcheck-${PORT}.json`)); } catch {}
  };
  process.on('exit', cleanup);
  await sleep(900);

  const open = (port) => new Promise((res, rej) => { const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`); ws.on('open', () => res(ws)); ws.on('error', rej); });
  const host = await open(PORT);
  host.on('message', () => {});
  host.send(JSON.stringify({ t: 'host' }));

  // 가짜 폰들 (첫 번째가 움직이는 사람)
  const T0 = Date.now();
  const fakes = [];
  for (let i = 0; i < PHONES - 1; i++) {
    const ws = await open(i === 0 ? MP : OP);
    const f = { ws, i, id: null, net: 33, hp: 100, x: 0, z: 0, off: Infinity, life: undefined, outQ: [], outT: null };
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(raw.toString()); } catch { return; }
      for (const x of Array.isArray(m) ? m : [m]) {
        if (x.t === 'you' && x.id) f.id = x.id;
        if (x.t === 'state' && x.net) f.net = x.net;
        if (x.t === 'spawn') { f.sx = x.x; f.sz = x.z; f.life = x.l; }
        if (x.t === 'w') { f.off = Math.min(f.off, Date.now() - x.tm); const a = x.p.find((r) => r[0] === f.id); if (a) f.hp = a[5]; }
      }
    });
    ws.send(JSON.stringify({ t: 'join', key: `lagcheck${PORT}n${i}`, name: i === 0 ? '무버' : '폰' + i }));
    fakes.push(f);
  }
  const mover = fakes[0];

  // 진짜 폰 화면
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.addInitScript((T0) => { // 폰이 받는 소식을 엿봐서 '도착까지 걸린 시간'을 따로 잼
    window.__T0 = T0; window.__lat = { fire: [], w: [] }; window.__moverId = 0;
    const WS = window.WebSocket;
    window.WebSocket = function (u, p) {
      const ws = p ? new WS(u, p) : new WS(u);
      ws.addEventListener('message', (ev) => {
        let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
        for (const x of Array.isArray(m) ? m : [m]) {
          if (x.t === 'fire' && x.id === window.__moverId) window.__lat.fire.push(Date.now() - T0 - x.o[1] * 1000);
          else if (x.t === 'w') { const a = x.p.find((r) => r[0] === window.__moverId); if (a) window.__lat.w.push(Date.now() - T0 - a[3] * 1000); }
        }
      });
      return ws;
    };
    window.WebSocket.prototype = WS.prototype; window.WebSocket.OPEN = WS.OPEN; window.WebSocket.CLOSED = WS.CLOSED; window.WebSocket.CONNECTING = WS.CONNECTING; window.WebSocket.CLOSING = WS.CLOSING;
  }, T0);
  await page.goto(`http://127.0.0.1:${VP}/?p=v`);
  await page.fill('#name', '보는폰');
  await page.click('#go');
  await sleep(800);
  host.send(JSON.stringify({ t: 'start' }));
  await page.waitForFunction(() => window.__game && window.__game.debug().running && window.__game.debug().me.spawned, null, { timeout: 30000 });
  await page.evaluate((id) => { window.__moverId = id; }, mover.id);

  // 가짜 폰 움직이기: 진짜 폰처럼 서버가 알려 준 간격으로 위치를(언제 있던 자리인지 · 몇 번째 목숨인지와 함께), 쏘기는 따로(첫 발은 바로, 그 뒤 34ms 안의 것은 모아서)
  const startAt = Date.now() + 300;
  for (const f of fakes) {
    const sendNow = (s) => { if (f.ws.readyState === 1) f.ws.send(s); };
    const flush = () => { clearTimeout(f.outT); f.outT = null; if (!f.outQ.length) return; const d = f.outQ.length === 1 ? f.outQ[0] : '[' + f.outQ.join(',') + ']'; f.outQ = []; f.outAt = Date.now(); sendNow(d); };
    f.send = (m) => { const s = JSON.stringify(m); if (m.t === 'fire') { f.outQ.push(s); if (!f.outT) f.outT = setTimeout(flush, Math.max(0, (f.outAt || 0) + 34 - Date.now())); return; } if (f.outQ.length) { f.outQ.push(s); flush(); return; } sendNow(s); };
    const sendPos = (now, m) => { if (Number.isFinite(f.off)) m.tm = now - f.off; m.l = f.life; sendNow(JSON.stringify(m)); };
    let next = startAt + f.i * 7, pid = 1, lastFire = 0;
    const loop = () => {
      const now = Date.now(), tt = (now - T0) / 1000;
      if (f.hp > 0) {
        if (f === mover) { // 초속 7m로 좌우 왕복. 고개 방향(yaw)에 '지금 시각'을 실어 보냄
          const span = 30, ph = (tt * 7) % (span * 2); f.x = -15 + (ph < span ? ph : span * 2 - ph); f.z = 6;
          sendPos(now, { t: 'pos', x: +f.x.toFixed(3), z: +f.z.toFixed(3), yaw: +tt.toFixed(3), pitch: 0 });
          if (now - lastFire > 240) { lastFire = now; f.send({ t: 'fire', pid: pid++, k: 'basic', o: [+f.x.toFixed(2), +(tt % 300).toFixed(3), +f.z.toFixed(2)], d: [0, 0, 1] }); }
        } else {
          f.x = (f.sx || 0) * 0.8 + Math.sin(tt * 0.9 + f.i) * 2; f.z = (f.sz || 0) * 0.8 + Math.cos(tt * 0.7 + f.i) * 2;
          sendPos(now, { t: 'pos', x: +f.x.toFixed(3), z: +f.z.toFixed(3), yaw: +(tt * 0.5).toFixed(3), pitch: 0 });
        }
      }
      next += f.net; if (next < Date.now() - 200) next = Date.now();
      f.timer = setTimeout(loop, Math.max(0, next - Date.now()));
    };
    f.timer = setTimeout(loop, Math.max(0, next - Date.now()));
  }

  if (DIRECT) { // 서버 포트로 오가는 TCP 패킷을 무작위로 버림 (양방향)
    nft('add', 'table', 'inet', TABLE);
    nft('add', 'chain', 'inet', TABLE, 'in', '{ type filter hook input priority 0; }');
    const per = String(Math.round((SC.nft.loss || 0) * 10));
    if (SC.nft.loss) for (const side of ['dport', 'sport']) nft('add', 'rule', 'inet', TABLE, 'in', 'tcp', side, String(PORT), 'numgen', 'random', 'mod', '1000', '<', per, 'drop');
    if (SC.nft.burst) { // 가끔 통째로 끊김 (신호가 약할 때처럼 몰아서 사라짐)
      const B = SC.nft.burst;
      nft('add', 'chain', 'inet', TABLE, 'burst', '{ type filter hook input priority 1; }');
      (async () => {
        for (;;) {
          await sleep(Math.max(50, B.every + (Math.random() * 2 - 1) * (B.jit || 0)));
          for (const side of ['dport', 'sport']) nft('add', 'rule', 'inet', TABLE, 'burst', 'tcp', side, String(PORT), 'drop');
          await sleep(B.dur[0] + Math.random() * (B.dur[1] - B.dur[0]));
          nft('flush', 'chain', 'inet', TABLE, 'burst');
        }
      })();
    }
  }

  // 화면에서 재기: 그릴 때마다 '움직이는 사람'이 몇 ms 전 모습으로 그려졌는지
  await sleep(3000);
  await page.evaluate(() => {
    window.__lat.fire = []; window.__lat.w = [];
    const S = window.__samples = [];
    const tick = () => {
      const v = window.__game.debug().view.find((r) => r[0] === window.__moverId);
      if (v) S.push([performance.now(), Date.now() - window.__T0 - v[3] * 1000, v[4]]);
      window.__raf = requestAnimationFrame(tick);
    };
    window.__raf = requestAnimationFrame(tick);
  });
  await sleep(SECS * 1000);
  const R = await page.evaluate(() => { cancelAnimationFrame(window.__raf); const perf = document.querySelector('#game .perf'); return { S: window.__samples, lat: window.__lat, perf: perf ? perf.textContent : '' }; });
  await browser.close();
  for (const f of fakes) { clearTimeout(f.timer); f.ws.close(); }
  host.close();

  const S = R.S, lag = S.map((s) => s[1]);
  let jump = 0, frames = 0, freezeMs = 0;
  for (let i = 1; i < S.length; i++) {
    const dt = S[i][0] - S[i - 1][0]; if (dt <= 0) continue; frames++;
    const adv = (S[i - 1][1] + dt) - S[i][1]; // 그 사이에 그려진 모습의 시각이 얼마나 나아갔나 (정상이면 dt)
    if (adv < dt * 0.25) freezeMs += dt;      // 거의 안 나아감 = 멈춰 보임
    if (adv > dt * 2.5 + 20) jump++;           // 한꺼번에 많이 나아감 = 튐
  }
  const dur = S.length ? (S[S.length - 1][0] - S[0][0]) / 1000 : 0;
  console.log(JSON.stringify({
    name: SC.name || '', phones: PHONES, fps: +(frames / dur).toFixed(1),
    lagAvg: Math.round(avg(lag)), lagP95: Math.round(q(lag, 0.95)), lagMax: Math.round(Math.max(...lag)),
    freezePct: +(100 * freezeMs / (dur * 1000)).toFixed(1), jumpsPerMin: +(jump / dur * 60).toFixed(1),
    interpAvg: Math.round(avg(S.map((s) => s[2]))),
    netAvg: Math.round(avg(R.lat.w)), netP95: Math.round(q(R.lat.w, 0.95)),
    fireAvg: Math.round(avg(R.lat.fire)), fireP95: Math.round(q(R.lat.fire, 0.95)),
    hud: R.perf, errs: errs.slice(0, 3),
  }));
  cleanup(); process.exit(0);
}
