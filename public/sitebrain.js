// 거점 있는 팀전 AI 봇의 머리 (저격전): 깃발 뺏기의 flagbrain.js와 같은 짜임. 싸우는 법은 snipebrain.js · snipenet.js 그대로 쓰고, 여기서는 '판 전체'를 보고 작전만 고름
//
//  보는 것  싸우는 신경망이 보는 것 모두 + 거점이 어디 있고 지금 누가 차지했는지 · 점수 · 우리 편이 어디서 무엇을 하는지 · 몇 명이 쓰러져 있는지 · 어느 맵인지 (모두 폰 화면에 나오는 것)
//  고르는 것 맡을 일(GOAL) 열 가지: 2초마다, 또는 누가 쓰러지거나 부활하면 바로 · 걸음새(GAIT) 다섯 가지: 0.5초마다
//  정해 놓은 작전은 없음. 언제 거점에 들어가고 언제 밖에서 노릴지는 tools/ai/siteenv.js에서 3:3으로 수없이 붙어 보며 배움 (public/sitenet.js)
//
// 실제로 어디로 걸어갈지(맡을 일 → 자리)는 server.js의 siteTact
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(require('./snipebrain.js')); else root.SiteBrain = make(root.SnipeBrain); })(typeof self !== 'undefined' ? self : this, (Snipe) => {
  'use strict';
  const { hypot, min, max, sin, cos, exp } = Math, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  // in 거점 안에 서기 · inL/inR 왼쪽 · 오른쪽으로 돌아서 들어가기 · near 우리 쪽에서 거점을 지켜보기 · far 상대 쪽에서 거점을 지켜보기 · cut 상대가 거점으로 오는 길목 노리기
  // back 우리 쪽 길목에서 기다리기 · hunt 상대 찾아다니기 · item 아이템 · mate 가까운 우리 편 곁에 붙어 다니기
  const GOAL = { in: 0, inL: 1, inR: 2, near: 3, far: 4, cut: 5, back: 6, hunt: 7, item: 8, mate: 9 }, GOALS = 10;
  const GAIT = { auto: 0, rush: 1, slow: 2, wait: 3, seek: 4 }, GAITS = 5, HEADS = [GOALS, GAITS]; // 걸음새: flagbrain.js와 같음
  const EVERY = 5, HOLD = 4;
  const MAPS = ['team', 'yard', 'maze', 'factory', 'ice', 'bridge', 'rooftop', 'blossom', 'highrise', 'school', 'kmla', 'minjok']; // (순서를 바꾸지 말 것. 새 맵은 모두 0)
  const MATES = 2, MATE_N = 7 + GOALS, SITE_N = 4 + GOALS + GAITS + 12 + 8 + 8 + 6 + MATES * MATE_N + 4 + 4 + MAPS.length, NOBS = Snipe.NOBS + SITE_N, TICK = Snipe.NOBS; // TICK: 지금이 맡을 일을 고르는 때인지가 적히는 칸

  function create(G) { // G.view(p) → 거점 · 점수 (server.js siteView)
    function see(p, now, o, i0) {
      const s = p.b && p.b.sn, C = G.view(p), alive = p.hp > 0 && !!s && s.life === p.life; let i = i0; // (학습장은 쓰러져 있을 때도 부름)
      const y = p.yaw || 0, sy = sin(y), cy = cos(y), rel = (dx, dz) => { const l = hypot(dx, dz) || 1; o[i++] = (cy * dx - sy * dz) / l; o[i++] = (-sy * dx - cy * dz) / l; };
      let a = 0, n = 0, fa = 0, fn = 0, soon = 9; const L = [];
      for (const q of G.players.values()) { if (!q.connected || q.benched) continue; if (G.isEnemy(p, q)) { fn++; if (q.hp > 0) fa++; else soon = min(soon, max(0, (q.respawnAt || 0) - now) / 1000); } else { n++; if (q.hp > 0) a++; if (q !== p) L.push(q); } }
      const sig = fa * 10 + a, tick = alive && (s.gk >= HOLD || s.gsig !== sig); if (alive) { s.gt = tick; s.gs = sig; }
      o[i++] = tick ? 1 : 0; o[i++] = alive ? min(1, s.gk / HOLD) : 0; o[i++] = alive ? 1 : 0; o[i++] = alive ? 0 : 0.2 + max(0, (p.respawnAt || 0) - now) / 5000;
      for (let k = 0; k < GOALS; k++) o[i++] = alive && s.gl === k ? 1 : 0; for (let k = 0; k < GAITS; k++) o[i++] = alive && s.gg === k ? 1 : 0;
      const dx = C.x - p.x, dz = C.z - p.z, d = hypot(dx, dz), walk = C.dist('site', p.x, p.z, p.y);
      rel(dx, dz); o[i++] = min(3, d / 30); o[i++] = exp(-d / 6); o[i++] = clamp((C.y - (p.y || 0)) / 3, -2, 2); o[i++] = min(3, walk / 40); o[i++] = C.in(p) ? 1 : 0; o[i++] = C.state === 1 ? 1 : 0; o[i++] = C.state === 2 ? 1 : 0; o[i++] = C.state === 3 ? 1 : 0;
      let inn = 0; for (const q of L) if (q.hp > 0 && C.in(q)) inn++; o[i++] = inn / 2; o[i++] = alive && s.way ? 1 : 0;
      rel(C.home[0] - p.x, C.home[1] - p.z); o[i++] = min(3, C.dist('home', p.x, p.z, p.y) / 40); rel(C.away[0] - p.x, C.away[1] - p.z); const away = C.dist('away', p.x, p.z, p.y); o[i++] = min(3, away / 40); o[i++] = C.span / 80; o[i++] = p.team === 'red' ? 1 : -1;
      const my = C.my / C.target, their = C.their / C.target; o[i++] = my; o[i++] = their; o[i++] = clamp((C.my - C.their) / 1000, -1.5, 1.5); o[i++] = exp((C.my - C.target) / 200); o[i++] = exp((C.their - C.target) / 200); o[i++] = min(2, C.target / 2000); o[i++] = clamp((C.my - C.their) / 300, -1, 1); o[i++] = C.my >= C.their ? 1 : 0;
      o[i++] = a / 3; o[i++] = n / 3; o[i++] = fa / 3; o[i++] = fn / 3; o[i++] = soon < 9 ? 1 - soon / 5 : 0; o[i++] = fa ? 0 : 1;
      L.sort((u, v) => ((u.id - p.id + 1e6) % 1e6) - ((v.id - p.id + 1e6) % 1e6));
      for (let k = 0; k < MATES; k++) {
        const q = L[k]; if (!q) { for (let j = 0; j < MATE_N; j++) o[i++] = 0; continue; }
        const x = q.x - p.x, z = q.z - p.z, on = q.hp > 0, w = q.b && q.b.sn; o[i++] = 1; o[i++] = on ? 1 : 0; rel(on ? x : 0, on ? z : 0); o[i++] = on ? min(3, hypot(x, z) / 30) : 0; o[i++] = on && C.in(q) ? 1 : 0; o[i++] = on ? min(3, hypot(C.x - q.x, C.z - q.z) / 30) : 0; for (let j = 0; j < GOALS; j++) o[i++] = on && w && w.fl && w.gl === j ? 1 : 0;
      }
      let it = null, id = 60; for (const q of C.items) if (q.kind === 'shield') { const e = hypot(q.x - p.x, q.z - p.z) + Math.abs((q.y || 0) - (p.y || 0)) * 3; if (e < id) { id = e; it = q; } }
      o[i++] = it ? 1 : 0; rel(it ? it.x - p.x : 0, it ? it.z - p.z : 0); o[i++] = it ? exp(-id / 10) : 0;
      let r = 0; for (const q of L) if (q.id < p.id) r++; o[i++] = r / 2; let wl = 0; if (alive && s.way) { let x = p.x, z = p.z; for (let k = s.wi; k < s.way.length; k++) { wl += hypot(s.way[k][0] - x, s.way[k][1] - z); x = s.way[k][0]; z = s.way[k][1]; } } o[i++] = min(3, wl / 40); o[i++] = alive && s.hold ? 1 : 0; o[i++] = clamp((away - walk) / 40, -1.5, 1.5);
      for (const m of MAPS) o[i++] = m === C.map ? 1 : 0;
      return i - i0;
    }
    function choose(p, g, gait) { const s = p.b.sn; if (s.gt) { if (g !== s.gl) { s.gl = g; s.wayAt = 0; } s.gk = 0; s.gsig = s.gs; s.gt = false; } s.gk++; s.gg = gait; s.gn = 0; }
    const buf = new Float32Array(NOBS), out = [0, 0];
    function think(p, now, o) { const s = p.b.sn, f = G.net(p); if (!f || s.gn++ < EVERY) return; buf.set(o); see(p, now, buf, Snipe.NOBS); f(buf, out, f.fw); choose(p, out[0], out[1]); s.gn = 1; } // 싸우는 판단을 할 때마다 부름 (o = 싸우는 신경망이 보는 것)
    return { see, choose, think };
  }
  const loadNet = (N) => { const f = Snipe.loadNet(N, HEADS, [NOBS]); if (f) f.fw = N.fw || 1; return f; }; // fw: 얼마나 망설일지 (1 배운 그대로, 작을수록 가장 좋다고 보는 것만)
  return { GOAL, GOALS, GAIT, GAITS, HEADS, SITE_N, NOBS, EVERY, TICK, create, loadNet };
});
