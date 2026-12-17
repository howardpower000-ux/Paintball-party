// 나쁜 와이파이 흉내 내기 (TCP 중계기). 폰 ↔ 서버 사이에 끼어서 소식을 늦추거나 막음. tools/lagcheck.js가 씀
//  node tools/netsim.js '<json>'
//  { target: 서버 포트, seed: 7, stall: {period, dur, jit}, links: [ { port, up: DIR, down: DIR, stall: {period, dur, jit}, stallDir: 'down', after: ms } ] }
//  DIR = { delay, jitter, loss, rec: [min,max], rtoP, rto: [min,max], udp: true }
//  - delay/jitter: 기본 지연 + 들쭉날쭉(ms)
//  - loss: 덩어리 하나가 '사라질' 확률. TCP는 다시 보내 주므로 사라지는 대신 그만큼 늦게 오고(rec, 가끔은 rto만큼 길게), 뒤에 온 것도 줄 서서 기다림
//    (udp: true면 사라진 것은 그냥 없고 뒤의 것은 안 기다림 → '만약 UDP였다면' 비교용)
//  - stall: period마다 dur 동안 막힘 (라디오가 잠깐 딴 데 가 있는 것: 맥 AirDrop, 폰 와이파이 절전 등). 맨 위 stall은 모든 링크가 같이(서버 쪽 와이파이)
//    stallDir을 주면 그 방향만 막힘 (폰이 절전하느라 받는 것만 몰아서 받는 경우는 'down')
//  - after: 연결 뒤 이 시간(ms)까지는 그대로 통과 (처음 내려받기·입장은 정상으로)
//  - seed: 같은 숫자면 매번 같은 순서로 사라지고 늦음 (예전 판과 새 판을 같은 조건으로 비교)
//  웹소켓 연결만 흉내 내고, 파일 내려받기(페이지·그림)는 그대로 통과시킴
'use strict';
const net = require('net');
const cfg = JSON.parse(process.argv[2]);
const now = () => Number(process.hrtime.bigint() / 1000n) / 1000; // ms
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
let seedN = (cfg.seed || 1) * 1000;
const newRng = () => (cfg.seed ? mulberry(seedN++) : Math.random);
const R0 = newRng();
const rnd = (a, b, R) => a + (R || R0)() * (b - a);

function stallClock(s) {
  if (!s || !s.period || !s.dur) return () => 0;
  let wins = [], next = now() + rnd(0, s.period);
  return (t) => { // t가 막힌 구간 안이면 그 구간이 끝나는 시각, 아니면 0
    while (next < t + 5000) { wins.push([next, next + rnd(s.dur * 0.7, s.dur * 1.3)]); next += s.period + rnd(-(s.jit || 0), s.jit || 0); }
    while (wins.length && wins[0][1] < t - 1000) wins.shift();
    for (const w of wins) if (t >= w[0] && t < w[1]) return w[1];
    return 0;
  };
}
const globalStall = stallClock(cfg.stall);
const stats = {};

for (const link of cfg.links) {
  const linkStall = stallClock(link.stall);
  const st = stats[link.port] = { up: { n: 0, lost: 0, held: 0 }, down: { n: 0, lost: 0, held: 0 } };
  net.createServer((c) => {
    c.setNoDelay(true);
    const s = net.connect(cfg.target, '127.0.0.1');
    s.setNoDelay(true);
    let impaired = null; // 첫 요청을 보고 정함: 웹소켓만 흉내, 파일 내려받기는 그대로
    const t0c = now();
    const mk = (dir, dst, m) => {
      const q = []; let last = 0, timer = null; const R = newRng();
      const pump = () => {
        timer = null;
        const t = now();
        while (q.length && q[0][0] <= t + 0.2) { const x = q.shift(); if (!dst.destroyed) dst.write(x[1]); }
        if (q.length) timer = setTimeout(pump, Math.max(0, q[0][0] - now()));
      };
      return (chunk) => {
        if (!impaired) { if (!dst.destroyed) dst.write(chunk); return; }
        const t = now(); let rel = t + (m.delay || 0) + R() * (m.jitter || 0);
        if (link.after && t - t0c < link.after) { if (!dst.destroyed) dst.write(chunk); return; }
        st[dir].n++;
        const e = Math.max(globalStall(rel), (!link.stallDir || link.stallDir === dir) ? linkStall(rel) : 0);
        if (e) { rel = e + R() * 2; st[dir].held++; }
        const lostNow = m.loss && R() < m.loss, rtoNow = R() < (m.rtoP || 0), amt = R();
        if (lostNow) {
          st[dir].lost++;
          if (m.udp) return; // UDP처럼: 사라지면 그냥 없음 (뒤의 것은 안 기다림)
          rel += rtoNow ? (m.rto || [220, 450])[0] + amt * ((m.rto || [220, 450])[1] - (m.rto || [220, 450])[0]) : (m.rec || [50, 120])[0] + amt * ((m.rec || [50, 120])[1] - (m.rec || [50, 120])[0]);
        }
        if (!m.udp && rel < last) rel = last; // 순서대로만 (앞의 것이 늦으면 뒤의 것도 기다림)
        last = rel;
        if (m.udp) { let i = q.length; while (i > 0 && q[i - 1][0] > rel) i--; q.splice(i, 0, [rel, chunk]); if (timer) { clearTimeout(timer); timer = null; } } else
        q.push([rel, chunk]);
        if (!timer) timer = setTimeout(pump, Math.max(0, q[0][0] - now()));
      };
    };
    const up = mk('up', s, link.up || {}), down = mk('down', c, link.down || {});
    c.on('data', (d) => { if (impaired === null) impaired = /upgrade:\s*websocket/i.test(d.toString('latin1')); up(d); });
    s.on('data', down);
    const end = () => { c.destroy(); s.destroy(); };
    c.on('close', end); s.on('close', end); c.on('error', end); s.on('error', end);
  }).listen(link.port, '127.0.0.1');
}
process.on('SIGTERM', () => { console.log(JSON.stringify(stats)); process.exit(0); });
console.log('netsim ready');
