// 버벅임 재기 (페인트볼): 폰 화면이 한 장을 그리는 데 드는 일을 맵마다 재서 표로
//  서버 + 봇들 + 진짜 폰 화면(크로미움 한 대)을 띄우고, 폰 화면 안에서 숫자를 읽음
//
//  node tools/perfcheck.js                    기본 맵 몇 개
//  node tools/perfcheck.js blossom br         고른 맵만 (maps.json의 id)
//  MODE=ffa|team|ctf|br  BOTS=5(안 주면 꽉 차게)  LVL=hard  WEAPON=normal|mg|sniper|rpg  SECS=12(재는 시간)
//  SLOW=4       폰처럼 느린 CPU 흉내 (배수)
//  LOBBY=12000  시작을 누르기 전에 대기실에서 기다리는 시간(ms). 이동안 폰이 맵을 미리 지음 (짧게 주면 못 지은 만큼 시작할 때 멈춤)
//  SERVER_DIR=다른 폴더  → 그 폴더의 판을 잼 (예전 판과 비교)
//  LITE=1       큰 화면 설정의 '가벼운 그래픽'을 켜고 잼
//  OUT=파일.json 결과를 파일로도
//  준비: playwright 필요 (게임 자체에는 필요 없어서 package.json에는 없음) → npm i --no-save playwright && npx playwright install chromium
//
//  표 읽는 법
//   calls / tris      : 한 장을 그릴 때 그리기 명령 수 / 삼각형 수 (맵 곳곳 · 여덟 방향에서 본 평균과 최대)
//   crowd calls/tris  : 다른 사람 모두가 눈앞에 모였을 때 (가장 무거운 순간)
//   jsAvg / jsP95 / jsMax : 한 장마다 폰의 계산 시간(ms). 16.7ms를 넘으면 초당 60장을 못 지킴
//   hitch             : 한 장이 33ms(두 장 몫) 넘게 걸린 횟수 (재는 동안) → 화면이 '덜컥'한 횟수
//   first             : 판이 시작되고 첫 5초 동안 가장 오래 걸린 한 장(ms) → 시작할 때 멈칫
//   시작까지          : 시작을 누르고 화면이 나올 때까지(ms) · 그 사이 가장 길게 멈춘 시간
//   PIN=0             : 선명도 자동 조절을 그대로 둠 (기본은 고정: 이 컴퓨터가 느려서 선명도가 내려가면 판마다 조건이 달라짐)
//   draw              : 계산 없이 그리기만 끝날 때까지 기다린 시간(ms, 이 컴퓨터의 소프트웨어 그리기라서 폰과 값은 다르고, 앞뒤 비교용)
//   progs / geos / tex: 셰이더 · 모양 · 무늬 개수 (재는 동안 늘어나면 그 순간 멈칫함 → progsGrew)
//   top               : 계산 시간을 많이 쓴 함수들 (재는 동안의 비율 %)
'use strict';
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const DIR = path.resolve(process.env.SERVER_DIR || path.join(__dirname, '..'));
const WebSocket = require(path.join(__dirname, '..', 'node_modules', 'ws'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MODE = process.env.MODE || '';
const BOTS = Number(process.env.BOTS || 0), LVL = process.env.LVL || 'hard', WEAPON = process.env.WEAPON || '';
const SECS = Number(process.env.SECS || 12), SLOW = Number(process.env.SLOW || 1), LOBBY = Number(process.env.LOBBY || 12000);
const DEFAULT = ['ffa', 'team', 'yard', 'maze', 'factory', 'ice', 'bridge', 'blossom', 'rooftop', 'school', 'kmla', 'minjok', 'br'];

// 폰 화면 안에서 도는 계측기 (페이지가 뜨기 전에 넣음)
function probe(pin) {
  const P = window.__perf = { on: false, frames: [], first: [], t0: 0, cb: null, paused: false, calls: [], tris: [], progs: [], long: [], fake: 0 };
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((t) => {
    if (P.paused) { P.cb = cb; return; }
    // pin: 게임에는 '늘 초당 60장'이라고 알려 줌 → 이 컴퓨터가 느려서 선명도 자동 조절이 내려가는 일이 없음 (판마다 같은 조건으로 재려고)
    if (pin) { P.fake = P.fake ? P.fake + 1000 / 60 : t; t = P.fake; }
    const a = performance.now(); cb(t); const ms = performance.now() - a;
    if (P.startAt && a - P.startAt < 5000) P.first.push(ms);
    if (P.on) P.frames.push(ms);
  });
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) P.long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ entryTypes: ['longtask'] }); } catch (e) { /* 없는 브라우저 */ }
  P.hook = () => { // 게임이 만들어진 뒤: 그리기 명령 수를 장마다 적음
    const d = window.__game.debug(), r = d.renderer, orig = r.render.bind(r);
    P.startAt = performance.now();
    r.render = (s, c) => { orig(s, c); if (s === d.scene && P.on) { P.calls.push(r.info.render.calls); P.tris.push(r.info.render.triangles); P.progs.push(r.info.programs.length); } };
    P.orig = orig;
  };
}

async function one(map, port) {
  const { chromium } = require('playwright');
  const env = Object.assign({}, process.env, { PORT: String(port), NO_OPEN: '1', RECORDS_FILE: '/tmp/perf-rec-' + port + '.json', ROUND_SEC: '900', TEAM_TARGET: '99999', TEAM_KILL_TARGET: '99999', CTF_SEC: '900', CTF_TARGET: '99', PP_PROF: '1' });
  const srv = spawn('node', ['server.js'], { cwd: DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const ticks = [];
  srv.stdout.on('data', (d) => { const m = /tick avg ([\d.]+)ms max ([\d.]+)ms/.exec(String(d)); if (m) ticks.push([+m[1], +m[2]]); });
  srv.stderr.on('data', (d) => process.stderr.write(d));
  let browser = null;
  try {
    await sleep(900);
    const maps = JSON.parse(fs.readFileSync(path.join(DIR, 'public', 'maps.json'), 'utf8'));
    const M = maps[map];
    if (!M) throw new Error('모르는 맵: ' + map);
    const mode = MODE || (M.br ? 'br' : 'ffa');
    const host = new WebSocket('ws://127.0.0.1:' + port + '/ws');
    await new Promise((r, j) => { host.on('open', r); host.on('error', j); });
    const hs = (m) => host.send(JSON.stringify(m));
    hs({ t: 'host' }); hs({ t: 'mode', mode }); hs({ t: 'map', map });
    if (WEAPON) hs({ t: 'weapon', w: WEAPON });
    if (process.env.LITE) hs({ t: 'set', k: 'lite', v: true });
    const nb = BOTS || (mode === 'br' ? 9 : 5); // 자리가 꽉 차게 (개인전·팀전 6명, 배틀로얄 10명)
    for (let i = 0; i < nb; i++) hs({ t: 'bot', op: 'add', lvl: LVL });
    browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await page.addInitScript(probe, process.env.PIN !== '0');
    await page.goto('http://127.0.0.1:' + port + '/');
    const cdp = await ctx.newCDPSession(page);
    if (SLOW > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW });
    await page.fill('#name', '재는폰');
    await page.click('#go');
    await sleep(LOBBY); // 대기실에서 기다리는 시간 (실제로도 몇 초는 기다림. 그동안 게임이 미리 준비해 두는 것이 있음)
    const tStart = Date.now();
    hs({ t: 'start' });
    await page.waitForFunction(() => window.__game && window.__game.debug().renderer, null, { timeout: 30000 });
    await page.evaluate(() => window.__perf.hook());
    await page.waitForFunction(() => window.__game.debug().running && window.__game.debug().me.spawned, null, { timeout: 30000 });
    const startMs = Date.now() - tStart;
    await sleep(5200); // 시작 직후 5초 (first)

    // 1) 평소 경기: 가까운 상대 쪽을 보면서 SECS초 동안 계산 시간 · 그리기 명령 수
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 250 });
    await cdp.send('Profiler.start');
    await page.evaluate(() => { const P = window.__perf; P.frames = []; P.calls = []; P.tris = []; P.progs = []; P.on = true; });
    const until = Date.now() + SECS * 1000;
    while (Date.now() < until) {
      await page.evaluate(() => {
        const d = window.__game.debug(), me = d.me; let best = null;
        for (const v of d.view) { const dist = Math.hypot(v[1] - me.x, v[2] - me.z); if (!best || dist < best.dist) best = { dist, x: v[1], z: v[2] }; }
        if (best && me.alive) { me.yaw = Math.atan2(-(best.x - me.x), -(best.z - me.z)); me.pitch = -0.04; }
      });
      await sleep(300);
    }
    const play = await page.evaluate(() => { const P = window.__perf; P.on = false; return { frames: P.frames, calls: P.calls, tris: P.tris, progs: P.progs, first: P.first, long: P.long, startAt: P.startAt }; });
    const prof = (await cdp.send('Profiler.stop')).profile;

    // 2) 멈춰 놓고: 맵 곳곳 · 여덟 방향에서 한 장씩 그려 봄 (그리기 명령 수 · 삼각형 수 · 그리기 끝날 때까지 시간)
    const still = await page.evaluate(async ({ w, d, eye }) => {
      const P = window.__perf, g = window.__game.debug(), r = g.renderer, sc = g.scene, gl = r.getContext();
      P.paused = true;
      await new Promise((res) => setTimeout(res, 120));
      const cam = sc.children.find((c) => c.isCamera);
      const keep = { p: cam.position.clone(), q: cam.quaternion.clone() };
      const avatars = sc.children.filter((c) => c.isGroup && c.children.some((k) => k.isSprite) && c.children.some((k) => k.isGroup || k.isMesh) && !c.children.some((k) => k.geometry && k.geometry.type === 'CylinderGeometry'));
      const calls = [], tris = [], draw = [];
      const px1 = new Uint8Array(4); // 한 점을 읽어 오면 그리기가 다 끝날 때까지 기다림
      const shot = () => { const a = performance.now(); P.orig(sc, cam); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px1); const ms = performance.now() - a; calls.push(r.info.render.calls); tris.push(r.info.render.triangles); draw.push(ms); };
      const nx = Math.max(2, Math.min(6, Math.round(w / 22))), nz = Math.max(2, Math.min(6, Math.round(d / 22)));
      for (let pass = 0; pass < 2; pass++) { // 첫 바퀴는 버림 (처음 보이는 것들을 준비하는 시간이 섞임)
        calls.length = tris.length = draw.length = 0;
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) for (let k = 0; k < 8; k++) {
          cam.position.set(-w / 2 + (i + 0.5) * w / nx, eye, -d / 2 + (j + 0.5) * d / nz);
          cam.rotation.set(-0.04, k * Math.PI / 4, 0);
          cam.updateMatrixWorld(true);
          shot();
        }
      }
      const stat = (a) => ({ avg: a.reduce((x, y) => x + y, 0) / a.length, max: Math.max(...a) });
      const world = { calls: stat(calls), tris: stat(tris), draw: stat(draw) };
      // 모두가 눈앞에 모였을 때: 다른 사람들을 내 앞 6~14m에 부채꼴로 세움
      const spot = (i, n) => { const ang = (i - (n - 1) / 2) * 0.11, dist = 6 + (i % 3) * 4; return [-Math.sin(ang) * dist, -Math.cos(ang) * dist]; };
      let crowdN = 0, undo = () => {};
      if (g.avatars && P.cb) {
        // 지금 판: 게임이 기억하는 자리를 고쳐 놓고 한 장을 제대로 돌림 (가까운 모양 · 그림자 · 자세까지 실제 경기처럼)
        const list = [...g.avatars.values()], me = g.me, was = { x: me.x, z: me.z, yaw: me.yaw, pitch: me.pitch, alive: me.alive }, bufs = list.map((o) => o.buf.slice());
        me.x = 0; me.z = 0; me.yaw = 0; me.pitch = -0.04; me.alive = true; // (쓰러져 있으면 카메라가 딴 데를 봐서 값이 작게 나옴)
        list.forEach((o, i) => { const [x, z] = spot(i, list.length); o.buf.length = 0; o.buf.push({ t: 0, x, z, y: 0, yaw: Math.PI, pitch: 0 }); o.cx = o.cz = o.cy = o.cyaw = o.cpitch = 0; o.hp = Math.max(o.hp, 1); o.invis = false; });
        const cb = P.cb; P.cb = null; cb(P.fake ? (P.fake += 1000 / 60) : performance.now());
        crowdN = list.length;
        undo = () => { list.forEach((o, i) => { o.buf.length = 0; o.buf.push(...bufs[i]); }); Object.assign(me, was); };
      } else {
        // 예전 판(SERVER_DIR): 캐릭터 묶음을 직접 옮김
        cam.position.set(0, eye, 0); cam.rotation.set(-0.04, 0, 0); cam.updateMatrixWorld(true);
        const old = avatars.map((a) => [a.position.clone(), a.visible]);
        avatars.forEach((a, i) => { const [x, z] = spot(i, avatars.length); a.position.set(x, 0, z); a.visible = true; a.updateMatrixWorld(true); });
        crowdN = avatars.length;
        undo = () => avatars.forEach((a, i) => { a.position.copy(old[i][0]); a.visible = old[i][1]; });
      }
      calls.length = tris.length = draw.length = 0;
      shot(); calls.length = tris.length = draw.length = 0;
      for (let k = 0; k < 6; k++) shot();
      const crowd = { calls: stat(calls), tris: stat(tris), draw: stat(draw), n: crowdN };
      undo();
      cam.position.copy(keep.p); cam.quaternion.copy(keep.q);
      const mem = r.info.memory;
      const out = { world, crowd, progs: r.info.programs.length, geos: mem.geometries, tex: mem.textures, ratio: r.getPixelRatio(), quality: g.quality, px: Math.round(gl.drawingBufferWidth * gl.drawingBufferHeight) };
      P.paused = false; if (P.cb) { const cb = P.cb; P.cb = null; requestAnimationFrame(cb); }
      return out;
    }, { w: M.w, d: M.d, eye: M.eye || 1.6 });

    const fr = play.frames.slice().sort((a, b) => a - b), q = (p) => fr[Math.min(fr.length - 1, Math.floor(fr.length * p))] || 0;
    const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
    const res = {
      map, mode, bots: nb,
      calls: Math.round(still.world.calls.avg), callsMax: still.world.calls.max, tris: Math.round(still.world.tris.avg), trisMax: still.world.tris.max,
      crowdCalls: Math.round(still.crowd.calls.avg), crowdTris: Math.round(still.crowd.tris.avg), crowdN: still.crowd.n,
      playCalls: Math.round(avg(play.calls)), playTris: Math.round(avg(play.tris)),
      jsAvg: +avg(play.frames).toFixed(2), jsP95: +q(0.95).toFixed(2), jsMax: +(fr[fr.length - 1] || 0).toFixed(1), hitch: play.frames.filter((x) => x > 33).length, frames: play.frames.length,
      first: +Math.max(0, ...play.first).toFixed(1), startMs, longStart: Math.max(0, ...play.long.filter((l) => l[0] < play.startAt + 5000).map((l) => l[1])), longPlay: play.long.filter((l) => l[0] >= play.startAt + 5000).map((l) => l[1]),
      draw: +still.world.draw.avg.toFixed(2), drawMax: +still.world.draw.max.toFixed(1), crowdDraw: +still.crowd.draw.avg.toFixed(2),
      progs: still.progs, progsGrew: play.progs.length ? play.progs[play.progs.length - 1] - play.progs[0] : 0, geos: still.geos, tex: still.tex, px: still.px, quality: still.quality,
      tickAvg: +avg(ticks.map((t) => t[0])).toFixed(2), tickMax: +Math.max(0, ...ticks.map((t) => t[1])).toFixed(1),
      top: topFns(prof), errs: errs.slice(0, 5),
    };
    host.close();
    return res;
  } finally {
    if (browser) await browser.close().catch(() => {});
    srv.kill();
  }
}

// 계산 시간을 많이 쓴 함수 (자기 몫만)
function topFns(prof) {
  const self = new Map(), byId = new Map(prof.nodes.map((n) => [n.id, n]));
  const dts = prof.timeDeltas || []; let total = 0, idle = 0;
  prof.samples.forEach((id, i) => {
    const n = byId.get(id), dt = dts[i] || 0, f = n.callFrame;
    total += dt;
    if (f.functionName === '(idle)' || f.functionName === '(program)') { idle += dt; return; }
    const file = (f.url || '').split('/').pop().split('?')[0];
    const key = (f.functionName || '(익명)') + (file ? ' ' + file + ':' + (f.lineNumber + 1) : '');
    self.set(key, (self.get(key) || 0) + dt);
  });
  const busy = total - idle;
  const list = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => [k, +(v / busy * 100).toFixed(1)]);
  return { busyPct: +(busy / total * 100).toFixed(1), list };
}

(async () => {
  const names = process.argv.slice(2);
  const list = names.length ? names : DEFAULT;
  const out = [];
  let port = 4300 + Math.floor(Math.random() * 400);
  for (const map of list) {
    try { const r = await one(map, port++); out.push(r); print(r); } catch (e) { console.error(map, '실패:', e.message); }
  }
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out, null, 1));
  process.exit(0);
})();

function print(r) {
  console.log(`\n== ${r.map} (${r.mode}, 봇 ${r.bots}) ==`);
  console.log(` 그리기 명령 ${r.calls} (최대 ${r.callsMax}) · 삼각형 ${r.tris} (최대 ${r.trisMax}) · 모두 모였을 때 ${r.crowdCalls} / ${r.crowdTris} (${r.crowdN}명) · 경기 중 평균 ${r.playCalls} / ${r.playTris}`);
  console.log(` 계산 ${r.jsAvg}ms (95% ${r.jsP95} · 최대 ${r.jsMax}) · 덜컥 ${r.hitch}/${r.frames}장 · 시작 5초 최대 ${r.first}ms · 시작까지 ${r.startMs}ms (가장 긴 멈춤 ${r.longStart}ms)`);
  console.log(` 그리기만 ${r.draw}ms (최대 ${r.drawMax}) · 모였을 때 ${r.crowdDraw}ms · 점 ${r.px} · 선명도 ${r.quality}`);
  console.log(` 셰이더 ${r.progs} (재는 동안 +${r.progsGrew}) · 모양 ${r.geos} · 무늬 ${r.tex} · 서버 박자 ${r.tickAvg}ms (최대 ${r.tickMax})`);
  console.log(' 많이 쓴 함수(' + r.top.busyPct + '% 바쁨): ' + r.top.list.slice(0, 8).map(([k, v]) => k + ' ' + v + '%').join(' | '));
  if (r.errs.length) console.log(' 오류:', r.errs);
}
