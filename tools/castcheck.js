// 큰 화면 3D 중계 검사 (페인트볼): 봇 경기를 녹화해서 caster.js로 틀어 보고, 카메라가 제 할 일을 하는지 숫자로
//  서버 + 봇으로 경기를 하며 큰 화면이 받는 소식을 녹화 → 크로미움에서 가짜 시계로 빨리 틀면서 장면마다 잼
//
//  node tools/castcheck.js                         기본 맵 몇 개 (맵마다 함께 돌림)
//  node tools/castcheck.js blossom rooftop:sniper  고른 맵만 (maps.json의 id, 뒤에 :mg :sniper :rpg로 전투)
//  MODE=ffa|team|ctf|br  BOTS=6  LVL=hard  SECS=40(한 판 길이)
//  SHOTS=폴더   킬 순간과 다시 보기 장면을 사진으로 저장 (맵마다 12장)
//  준비: playwright 필요 (게임 자체에는 필요 없어서 package.json에는 없음) → npm i --no-save playwright && npx playwright install chromium
//
//  표 읽는 법
//   킬 / 둘 다 / 한쪽 : 중계에 나온 킬 수 / 그 순간 잡은 사람과 잡힌 사람이 다 보인 수 / 적어도 한 사람이 보인 수
//                       (거의 같은 때 다른 곳에서 난 킬은 어쩔 수 없이 놓침)
//   주인공 보임       : 찍고 있는 사람이 가려지지 않고 화면 안에 있던 시간의 비율
//   늦음(m)           : 화면에 보인 사람의 자리와 그 순간 진짜 자리의 차이 (가운데 값). 클수록 엿봐도 소용없음
//   새어 나감         : 부시에 숨어 있고 요즘 싸운 적도 없는 사람이 화면에 그려진 횟수. 0이어야 함
//   그리기            : 한 장의 그리기 명령 수 / 삼각형 수 (가장 많을 때)
'use strict';
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const DIR = path.resolve(__dirname, '..');
const WebSocket = require(path.join(DIR, 'node_modules', 'ws'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LVL = process.env.LVL || 'hard', SECS = Number(process.env.SECS || 40), SHOTS = process.env.SHOTS || '';
const DEFAULT = ['team', 'yard', 'factory', 'blossom', 'rooftop:sniper', 'bridge:rpg', 'kmla', 'minjok'];
const PAGE = '<!DOCTYPE html><style>body{margin:0;overflow:hidden}#cast{position:absolute;inset:0}</style><div id="cast" class="cast"></div><script>window.SFX={play(){},unlock(){}}</script>';

// 1) 봇 경기를 하며 큰 화면이 받는 소식을 [받은 시각, 소식]으로 모음
function record(port, mode, map, weapon) {
  return new Promise((done, fail) => {
    const ws = new WebSocket('ws://127.0.0.1:' + port + '/ws'), rec = [], send = (m) => ws.send(JSON.stringify(m));
    const limit = setTimeout(() => end(), (SECS + 60) * 1000); // 배틀로얄은 끝날 때까지 기다리지 않음
    const end = () => { clearTimeout(limit); ws.close(); done(rec); };
    ws.on('error', fail);
    ws.on('open', () => {
      send({ t: 'host' }); send({ t: 'mode', mode }); send({ t: 'map', map }); send({ t: 'weapon', w: weapon });
      const n = Number(process.env.BOTS || 0) || (mode === 'br' ? 10 : 6);
      for (let i = 0; i < n; i++) send({ t: 'bot', op: 'add', lvl: LVL });
      setTimeout(() => send({ t: 'start' }), 300);
    });
    ws.on('message', (d) => {
      const m = JSON.parse(d);
      if (!rec.length && !(m.t === 'state' && m.phase === 'game')) return;
      rec.push([performance.now(), m]);
      if (m.t === 'state' && m.phase === 'result' && !end.on) { end.on = true; setTimeout(end, 300); }
    });
  });
}

// 2) 브라우저 안: 녹화를 가짜 시계로 틀기
function setup() {
  let clock = 1000;
  window.requestAnimationFrame = () => 0;
  performance.now = () => clock;
  return import('/caster.js').then(async (C) => {
    await C.init(document.getElementById('cast'), { pin: true });
    const D = C.debug, S = D.stage, v = S.camera.position.clone();
    const seen = (x, y, z) => { // 화면 안에 있고 가려지지 않았는지
      const p = S.camera.position; v.set(x, y, z).project(S.camera);
      return v.z < 1 && Math.abs(v.x) < 0.97 && Math.abs(v.y) < 0.97 && !D.occ.blocked(p.x, p.y, p.z, x, y, z, 0.6);
    };
    const R = window.R = { kills: 0, both: 0, one: 0, steps: 0, star: 0, late: [], leak: 0, calls: 0, tris: 0, cuts: 0, reel: [], over: false };
    let rec = null, i = 0, t0 = 0, ended = 0, final = false, n = 0;
    window.load = (r) => { rec = r; t0 = clock + 100 - r[0][0]; clock += 100; C.begin(r[0][1], clock); i = 1; };
    const measure = () => {
      const T = D.tape, now = D.head, acts = D.story.acts, q = D.shot;
      R.steps++; R.cuts = D.cuts;
      const s = q && q.id != null && T.sample(q.id, now, {});
      if (!q || q.id == null || (s && seen(s.x, s.y + 1.3, s.z))) R.star++;
      let hit = false;
      for (const k of acts) if (k.k === 'kill' && !k.tk && !k.counted && k.t <= now) {
        k.counted = hit = true;
        const [a, b] = [k.by, k.to].map((id) => { const o = T.sample(id, k.t, {}); return seen(o.x, o.y + 1.3, o.z); });
        R.kills++; if (a && b) R.both++; if (a || b) R.one++;
      }
      if (n % 6 === 0) for (const p of D.snap.players) {
        const row = T.row(p.id, now), o = T.sample(p.id, now, {});
        if (!row || row[5] <= 0 || !o || !D.seenNow.has(p.id) || !seen(o.x, o.y + 1.3, o.z)) continue;
        const real = T.tracks.get(p.id).at(-1);
        R.late.push(Math.hypot(o.x - real.x, o.z - real.z));
        if (S.inBush(o.x, o.z) && !(row[7] & 1) && !acts.some((a) => (a.by === p.id || a.to === p.id) && a.t > now - 2600)) R.leak++;
      }
      return hit;
    };
    // 사진 찍을 만한 순간이 올 때까지 (또는 끝까지) 진행
    window.run = (shots) => {
      while (!R.over && n < 60000) {
        n++; clock += 33;
        while (i < rec.length && rec[i][0] + t0 <= clock) { const [t, m] = rec[i++]; C.push(m, t + t0); if (m.t === 'state' && m.phase === 'result') ended = ended || t + t0; }
        if (i >= rec.length && !ended) ended = clock;
        if (ended && !final && clock >= ended + C.DELAY) { final = true; C.finale(() => { R.over = true; }); }
        const draw = n % 90 === 0;
        C.step(clock, draw);
        if (draw) { const r = S.renderer.info.render; R.calls = Math.max(R.calls, r.calls); R.tris = Math.max(R.tris, r.triangles); }
        const hit = D.mode === 'live' && measure(), clip = D.mode === 'reel' && D.clip ? D.clip.label + (D.clip.pass ? ' (느리게)' : '') : '';
        if (clip && R.reel[R.reel.length - 1] !== clip) R.reel.push(clip);
        if (shots && (hit || (clip && n % 40 === 0))) { for (let k = 0; k < 6; k++) { n++; clock += 33; C.step(clock, k === 5); } return true; }
      }
      return false;
    };
  });
}

async function one(name, port) {
  const { chromium } = require('playwright');
  const [map, weapon = 'normal'] = name.split(':');
  const M = JSON.parse(fs.readFileSync(path.join(DIR, 'public', 'maps.json'), 'utf8'))[map];
  if (!M) throw new Error('모르는 맵: ' + map);
  const mode = process.env.MODE || (M.br ? 'br' : map === 'team' ? 'team' : 'ffa');
  const env = Object.assign({}, process.env, { PORT: String(port), NO_OPEN: '1', RECORDS_FILE: '/tmp/cast-rec-' + port + '.json', ROUND_SEC: String(SECS), CTF_SEC: String(SECS), TEAM_TARGET: '1000', TEAM_KILL_TARGET: '1000' });
  const srv = spawn('node', ['server.js'], { cwd: DIR, env, stdio: ['ignore', 'ignore', 'inherit'] });
  let browser = null;
  try {
    await sleep(800);
    const rec = await record(port, mode, map, weapon);
    browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.route('**/castcheck', (r) => r.fulfill({ contentType: 'text/html', body: PAGE }));
    await page.goto('http://127.0.0.1:' + port + '/castcheck');
    await page.evaluate(setup);
    await page.evaluate((r) => window.load(r), rec);
    if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
    let k = 0;
    while (await page.evaluate((s) => window.run(s), !!SHOTS && k < 12)) await page.screenshot({ path: path.join(SHOTS, map + '-' + String(++k).padStart(2, '0') + '.jpg'), type: 'jpeg', quality: 85 });
    const r = await page.evaluate(() => window.R);
    r.late.sort((a, b) => a - b);
    const pc = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '-');
    console.log('== ' + name + ' (' + mode + ', ' + Math.round((rec[rec.length - 1][0] - rec[0][0]) / 1000) + '초)\n 킬 ' + r.kills + ' · 둘 다 ' + r.both + ' (' + pc(r.both, r.kills) + ') · 한쪽 ' + r.one + ' (' + pc(r.one, r.kills) + ') · 주인공 보임 ' + pc(r.star, r.steps) + ' · 화면 바꿈 ' + r.cuts
      + '번\n 늦음 ' + (r.late.length ? r.late[r.late.length >> 1].toFixed(1) : '-') + 'm · 새어 나감 ' + r.leak + ' · 그리기 ' + r.calls + ' / ' + r.tris + ' · 끝난 뒤: ' + (r.reel.join(', ') || '없음') + (errs.length ? '\n 오류: ' + errs.join(' | ') : ''));
    if (r.leak || errs.length) process.exitCode = 1;
  } finally { if (browser) await browser.close(); srv.kill(); }
}

(async () => {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT;
  let port = 3400 + Math.floor(Math.random() * 400);
  for (let i = 0; i < names.length; i += 3) await Promise.all(names.slice(i, i + 3).map((n) => one(n, port++).catch((e) => { console.error('== ' + n + ' 실패: ' + e.message); process.exitCode = 1; })));
})();
