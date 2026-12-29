// 봇이 보는 화면을 폰 화면처럼 영상으로 찍기 (저격전 개인전)
//   node tools/ai/pov.js 나올파일.mp4      LVL=ai3 VS=hell(나머지 봇) MAP=yard BOTS=4 SECS=40 FROM=5(이때부터 찍음) SEED=1 NET=다른신경망.js FPS=20 WHO=0 · 일반 총은 WEAPON=normal (RIFLE=다른신경망.js)
//   PICK=1 이면 씨앗을 바꿔 가며 킬이 많고 볼 만한 판을 먼저 고름      준비: playwright, ffmpeg
'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), { spawn } = require('child_process'), { boot } = require('../botcheck.js');
const E = process.env, ROOT = path.join(__dirname, '..', '..'), LVL = E.LVL || 'ai3', VS = E.VS || LVL, MAP = E.MAP || 'yard', BOTS = Number(E.BOTS || 4), SECS = Number(E.SECS || 40), FROM = Number(E.FROM || 4), FPS = Number(E.FPS || 20), WHO = Number(E.WHO || 0), W = 960, H = 444;
function record(seed) {
  const S = boot(path.join(ROOT, 'server.js'), { seed, env: { ROUND_SEC: String(SECS + FROM + 2), SNIPE_SEC: E.SNIPE_SEC } }), host = S.sock(), rec = [], me = [];
  if ([LVL, VS].some((l) => (S.ev('BOT_LEVELS')[l] || {}).nn) && !S.ev(E.WEAPON === 'normal' ? 'RIFLE_NET' : 'SNIPE_NET')) throw new Error('신경망을 못 읽음 (public/snipenet.js 또는 NET=)');
  for (const m of [{ t: 'host' }, { t: 'mode', mode: 'ffa' }, { t: 'map', map: MAP }, { t: 'weapon', w: E.WEAPON || 'sniper' }]) host.say(m);
  for (let i = 0; i < BOTS; i++) host.say({ t: 'bot', op: 'add', team: 'blue', lvl: i === WHO ? LVL : VS });
  host.got.push = (d) => { const m = JSON.parse(d); if (rec.length || (m.t === 'state' && m.phase === 'game')) rec.push([S.now() - 1e12, m]); return 0; };
  host.say({ t: 'start' });
  const p = [...S.ev('players').values()][WHO]; let px = p.x, pz = p.z, kills = 0, deaths = 0, dead = 0, still = 0;
  S.run((SECS + FROM) * 1000, () => {
    const s = p.b && p.b.sn, t = S.now() - 1e12, vx = (p.x - px) / 0.231, vz = (p.z - pz) / 0.231, sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), alive = p.hp > 0; px = p.x; pz = p.z;
    const st = s ? [s.mx, s.mz] : Math.hypot(vx, vz) < 1.5 ? [cy * vx - sy * vz, -sy * vx - cy * vz] : [0, 0];
    me.push([t, +p.x.toFixed(3), +(p.y || 0).toFixed(3), +p.z.toFixed(3), +p.yaw.toFixed(4), +(p.pitch || 0).toFixed(4), alive ? 1 : 0, s && alive ? +s.zoom.toFixed(2) : 0, s ? (s.pressed ? 1 : 0) : (t - (p.lastShot - 1e12) < 120 ? 1 : 0), +st[0].toFixed(2), +st[1].toFixed(2), p.lastShot ? p.lastShot - 1e12 : -1e9, p.kills, p.deaths, p.shield || 0]);
    if (t > FROM * 1000) { if (!alive) dead++; if (Math.hypot(vx, vz) < 0.1) still++; }
    kills = p.kills; deaths = p.deaths;
  });
  return { rec, me, id: p.id, kills, deaths, score: kills * 2 - deaths * 1.5 - dead / 60 - still / 200 };
}
const HTML = `<!DOCTYPE html><meta charset=utf8><style>body{margin:0;overflow:hidden;background:#000;font-family:sans-serif;color:#fff}#cast{position:absolute;inset:0}#cast>*:not(:first-child){display:none!important}
.h{position:absolute;text-shadow:0 1px 3px #000c;font-weight:800}#sc{position:absolute;inset:0;background:radial-gradient(circle at 50% 50%,transparent 146px,#000 148px);display:none}#sc:before{content:'';position:absolute;left:50%;top:0;bottom:0;width:1px;background:#000a}#sc:after{content:'';position:absolute;top:50%;left:0;right:0;height:1px;background:#000a}
#x{position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px;border-radius:9px;background:#fff;box-shadow:0 0 3px #000}.pad{position:absolute;border-radius:50%;border:3px solid #fff8;background:#0003}#k{position:absolute;width:44px;height:44px;border-radius:50%;background:#fffc;margin:-22px}#b{right:60px;bottom:50px;width:84px;height:84px;display:grid;place-items:center;font-weight:900}#b.on{background:#ff3d8bdd;transform:scale(.92)}#dead{position:absolute;inset:0;background:#200a;display:none;place-items:center;font-size:30px;font-weight:900}#msg{left:0;right:0;top:92px;text-align:center;font-size:26px;color:#ffe14a}</style>
<div id=cast class=cast></div><div id=sc></div><div id=x></div><div class=pad style="left:46px;bottom:36px;width:116px;height:116px"></div><div id=k></div><div class=pad id=b>${E.WEAPON && E.WEAPON !== 'sniper' ? 'SHOOT' : 'SNIPE'}</div><div class=h id=t style="left:16px;top:12px;font-size:19px"></div><div class=h id=s style="right:16px;top:12px;font-size:19px"></div><div class=h id=msg></div><div id=dead></div><script>window.SFX={play(){},unlock(){}}</script>`;
function setup() {
  let clock = 1000; window.requestAnimationFrame = () => 0; performance.now = () => clock; const $ = (i) => document.getElementById(i);
  return import('/caster.js').then(async (C) => {
    await C.init($('cast'), { pin: true }); const S = C.debug.stage; let rec, me, id, i = 0, t0 = 0, name = '', msgT = -1e9, k0 = 0, j = 0;
    window.load = (r) => { rec = r.rec; me = r.me; id = r.id; name = r.title; t0 = clock + 100 - rec[0][0]; clock += 100; C.begin(rec[0][1], clock); i = 1; k0 = 0; };
    const feed = () => { while (i < rec.length && rec[i][0] + t0 <= clock) { const [t, m] = rec[i++]; if (m.t !== 'state' || m.phase === 'game') C.push(m, t + t0); } };
    window.go = (sec, dt, draw) => { // sec초(경기 시각)까지 진행하고 한 장 그림
      const to = sec * 1000 + rec[0][0] + t0 + C.DELAY; while (clock < to - 1) { clock = Math.min(to, clock + dt); feed(); C.step(clock, false); } if (!draw) return;
      const at = sec * 1000 + rec[0][0]; while (j < me.length - 2 && me[j + 1][0] <= at) j++; const a = me[j], b = me[j + 1], f = Math.max(0, Math.min(1, (at - a[0]) / (b[0] - a[0] || 1))), L = (q) => a[q] + (b[q] - a[q]) * f, hop = Math.hypot(a[1] - b[1], a[3] - b[3]) > 2, c = S.camera, dy = Math.atan2(Math.sin(b[4] - a[4]), Math.cos(b[4] - a[4]));
      const alive = a[6], q = alive || !window.last ? { x: hop ? a[1] : L(1), y: hop ? a[2] : L(2), z: hop ? a[3] : L(3), yaw: hop ? a[4] : a[4] + dy * f, p: L(5) } : window.last; window.last = q;
      const o = S.avatar(C.debug.snap.players.find((p) => p.id === id)); o.group.visible = false; if (o.label) o.label.visible = false; for (const p of C.debug.snap.players) { const v = S.avatar(p); if (v.label) v.label.visible = false; }
      const z = alive ? L(7) : 0; c.position.set(q.x, 1.6 + q.y, q.z); c.rotation.order = 'YXZ'; c.rotation.set(q.p, q.yaw, 0); c.fov = 60 - 36 * z; c.updateProjectionMatrix(); c.updateMatrixWorld(); S.render();
      $('sc').style.display = z > 0.55 ? 'block' : 'none'; $('x').style.display = z > 0.55 || !alive ? 'none' : ''; $('b').className = 'pad' + (alive && a[8] ? ' on' : '');
      $('k').style.left = 107 + a[9] * 48 + 'px'; $('k').style.top = innerHeight - 97 - a[10] * 48 + 'px'; $('t').textContent = name; $('s').textContent = a[12] + '킬 ' + a[13] + '데스'; if (a[12] > k0) { k0 = a[12]; msgT = sec; } $('msg').textContent = sec - msgT < 1.4 ? '잡았다!' : ''; $('dead').style.display = alive ? 'none' : 'grid'; $('dead').textContent = '쓰러짐 · 곧 부활';
    };
  });
}
(async () => {
  const out = process.argv[2] || 'pov.mp4'; let best = null, seed = Number(E.SEED || 1);
  for (let k = 0; k < (E.PICK ? 12 : 1); k++) { const r = record(seed + k); if (!best || r.score > best.score) { best = r; best.seed = seed + k; } }
  console.log(`씨앗 ${best.seed}: ${best.kills}킬 ${best.deaths}데스`); best.title = E.TITLE || LVL;
  const TYPE = { '.js': 'text/javascript', '.json': 'application/json', '.html': 'text/html', '.webp': 'image/webp', '.css': 'text/css' };
  const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; if (u === '/pov') return r.writeHead(200, { 'content-type': 'text/html' }).end(HTML); const f = path.join(ROOT, 'public', path.normalize(u)); fs.readFile(f, (e, d) => (e ? r.writeHead(404).end() : r.writeHead(200, { 'content-type': TYPE[path.extname(f)] || 'application/octet-stream' }).end(d))); }).listen(0);
  const { chromium } = require('playwright'), br = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const page = await br.newPage({ viewport: { width: W, height: H } }); page.on('pageerror', (e) => console.error('오류', String(e))); await page.goto(`http://127.0.0.1:${srv.address().port}/pov`); await page.evaluate(setup); await page.evaluate((r) => window.load(r), best);
    if (E.SHOTS) { fs.mkdirSync(E.SHOTS, { recursive: true }); for (const s of E.AT.split(',').map(Number)) { await page.evaluate((v) => window.go(v, 33, true), s); await page.screenshot({ path: path.join(E.SHOTS, s + '.jpg'), type: 'jpeg', quality: 80 }); } return; }
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '25', '-preset', 'fast', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
    await page.evaluate((v) => window.go(v, 33, false), FROM);
    for (let n = 0; n < SECS * FPS; n++) { await page.evaluate((v) => window.go(v, 50, true), FROM + n / FPS); const b = await page.screenshot({ type: 'jpeg', quality: 82 }); if (!ff.stdin.write(b)) await new Promise((r) => ff.stdin.once('drain', r)); }
    ff.stdin.end(); await new Promise((r) => ff.on('close', r)); console.log(out, Math.round(fs.statSync(out).size / 1024) + 'KB');
  } finally { await br.close(); srv.close(); }
})();
