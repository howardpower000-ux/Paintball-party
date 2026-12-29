// 깃발 뺏기 AI 봇의 머리 (저격전): 몸(눈 · 귀 · 손)과 싸우는 법은 snipebrain.js · snipenet.js 그대로 쓰고, 여기서는 '판 전체'를 보고 작전만 고름
//
//  보는 것  싸우는 신경망이 보는 것 모두 + 두 깃발이 어디에 어떤 상태인지 · 점수 · 남은 시간 · 우리 편이 어디서 무엇을 하는지 · 몇 명이 쓰러져 있는지 · 어느 맵인지 (모두 폰 화면에 나오는 것)
//  고르는 것 맡을 일(GOAL) 아홉 가지: 2초마다, 또는 깃발에 일이 생기면 바로 · 걸음새(GAIT) 다섯 가지: 0.5초마다
//  정해 놓은 작전은 하나뿐(아래 DASH: 트인 맵에서 상대가 거의 다 쓰러진 틈에 깃발로 뛰기). 언제 공격하고 언제 지킬지는 tools/ai/flagenv.js에서 3:3으로 수없이 붙어 보며 배움 (public/flagnet.js)
//
// 실제로 어디로 걸어갈지(맡을 일 → 자리)는 server.js의 flagGoal
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(require('./snipebrain.js')); else root.FlagBrain = make(root.SnipeBrain); })(typeof self !== 'undefined' ? self : this, (Snipe) => {
  'use strict';
  const { hypot, min, max, sin, cos, exp } = Math, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  // att 상대 깃발로(들었으면 우리 기지로, 우리 편이 들었으면 곁에서 지킴) · attL/attR 왼쪽 · 오른쪽으로 돌아서(우리 편이 들었으면 앞장서기 · 뒤 막기) · def 우리 깃발(지키기 · 되찾기 · 도둑 쫓기)
  // cut 가운데서 막기(도둑이 갈 길목) · hunt 상대 찾아다니기 · item 아이템 · camp 상대 기지 둘레에서 기다리기 · mate 가까운 우리 편 곁에 붙어 다니기
  const GOAL = { att: 0, attL: 1, attR: 2, def: 3, cut: 4, hunt: 5, item: 6, camp: 7, mate: 8 }, GOALS = 9;
  // auto 상대가 안 보일 때만 길 따라 달림 · rush 상대가 보여도 달리면서 쏨 · slow 싸우는 신경망이 알아서 걸음(모서리마다 살피며) · wait 자리까지 달려가서는 자리를 잡고 기다림 · seek 알아서 걷되 상대를 찾아 나섬
  const GAIT = { auto: 0, rush: 1, slow: 2, wait: 3, seek: 4 }, GAITS = 5, HEADS = [GOALS, GAITS];
  const EVERY = 5, HOLD = 4; // 싸우는 판단(0.1초) 몇 번마다 걸음새를 다시 고르는지 · 그것 몇 번마다 맡을 일을 다시 고르는지 (너무 자주 바꾸면 이것도 저것도 아니게 됨)
  const MAPS = ['team', 'yard', 'maze', 'factory', 'ice', 'bridge', 'rooftop', 'blossom', 'highrise', 'school', 'kmla', 'minjok']; // 어느 맵인지: 맵마다 통하는 작전이 다름 (순서를 바꾸지 말 것. 여기 없는 새 맵은 모두 0이라, 어느 맵에서나 통하는 작전으로 함)
  const MATES = 2, MATE_N = 6 + GOALS, FLAG_N = 4 + GOALS + GAITS + 20 + 12 + 7 + 5 + MATES * MATE_N + 8 + MAPS.length, NOBS = Snipe.NOBS + FLAG_N, TICK = Snipe.NOBS; // TICK: 지금이 맡을 일을 고르는 때인지가 적히는 칸

  // 틈이 나면 깃발로 뛰기: 저격전은 한 발에 쓰러져서, 트인 맵에서는 킬만 하는 것이 이기기에 가장 좋음. 그래서 배우게만 두면 깃발을 아예 안 가지러 감(득점도 0:0)
  // → 상대 셋 가운데 둘 넘게 쓰러져 있으면 부활하기 전에 다 같이 뜀. 얼음 호수 · 움직이는 다리 · 벚꽃 정원은 뛰어도 깃발까지 거의 못 가고 이기는 판만 줄어서 뺌
  const DASH = new Set(['team', 'yard', 'factory', 'rooftop']);

  function create(G) { // G.ctf(p) → 두 깃발 · 점수 · 시간 (server.js flagView)
    function see(p, now, o, i0) {
      const s = p.b && p.b.sn, C = G.ctf(p), alive = p.hp > 0 && !!s && s.life === p.life; let i = i0; // (학습장은 쓰러져 있을 때도 부름)
      const y = p.yaw || 0, sy = sin(y), cy = cos(y), rel = (dx, dz) => { const l = hypot(dx, dz) || 1; o[i++] = (cy * dx - sy * dz) / l; o[i++] = (-sy * dx - cy * dz) / l; };
      const tick = alive && (s.gk >= HOLD || s.gsig !== C.sig); if (alive) { s.gt = tick; s.gs = C.sig; }
      o[i++] = tick ? 1 : 0; o[i++] = alive ? min(1, s.gk / HOLD) : 0; o[i++] = alive ? 1 : 0; o[i++] = alive ? 0 : 0.2 + max(0, (p.respawnAt || 0) - now) / 5000;
      for (let k = 0; k < GOALS; k++) o[i++] = alive && s.gl === k ? 1 : 0; for (let k = 0; k < GAITS; k++) o[i++] = alive && s.gg === k ? 1 : 0;
      for (const [f, own] of [[C.theirs, 0], [C.mine, 1]]) {
        const dx = f.x - p.x, dz = f.z - p.z, d = hypot(dx, dz);
        o[i++] = f.state === 'base' ? 1 : 0; o[i++] = f.state === 'carried' ? 1 : 0; o[i++] = f.state === 'dropped' ? 1 : 0; rel(dx, dz); o[i++] = min(3, d / 30); o[i++] = exp(-d / 5); o[i++] = clamp((f.y - (p.y || 0)) / 3, -2, 2);
        o[i++] = f.state === 'dropped' ? clamp(1 - (now - f.dropAt) / 10000, 0, 1) : 0; o[i++] = own ? C.mineAt : C.theirsAt; // 자리에서 얼마나 옮겨졌는지 (0 제자리 ~ 1 득점할 곳)
      }
      const m = C.mine, t = C.theirs, home = C.dist(m, p.x, p.z, p.y), away = C.dist(t, p.x, p.z, p.y);
      o[i++] = t.holder === p.id ? 1 : 0; o[i++] = t.holder && t.holder !== p.id ? 1 : 0; rel(m.bx - p.x, m.bz - p.z); o[i++] = min(3, home / 40); o[i++] = exp(-home / 5); rel(t.bx - p.x, t.bz - p.z); o[i++] = min(3, away / 40);
      o[i++] = m.state === 'carried' ? min(3, C.dist(t, m.x, m.z, m.y) / 40) : 0; o[i++] = m.state === 'carried' ? clamp((C.dist(t, m.x, m.z, m.y) / 0.85 - away) / 20, -2, 2) : 0; o[i++] = t.state === 'carried' ? min(3, C.dist(m, t.x, t.z, t.y) / 40) : 0;
      o[i++] = C.my / C.target; o[i++] = C.their / C.target; o[i++] = clamp((C.my - C.their) / 3, -1, 1); o[i++] = clamp(C.lead / 8, -1.5, 1.5); /* 점수가 같으면 킬이 많은 편이 이김 */ o[i++] = clamp(C.left / 60, 0, 5) / 2; o[i++] = C.sudden ? 1 : 0; o[i++] = min(2, C.target / 5);
      let a = 0, n = 0, fa = 0, fn = 0, soon = 9; const L = [];
      for (const q of G.players.values()) { if (!q.connected || q.benched) continue; if (G.isEnemy(p, q)) { fn++; if (q.hp > 0) fa++; else soon = min(soon, max(0, (q.respawnAt || 0) - now) / 1000); } else { n++; if (q.hp > 0) a++; if (q !== p) L.push(q); } }
      o[i++] = a / 3; o[i++] = n / 3; o[i++] = fa / 3; o[i++] = fn / 3; o[i++] = soon < 9 ? 1 - soon / 5 : 0;
      L.sort((u, v) => ((u.id - p.id + 1e6) % 1e6) - ((v.id - p.id + 1e6) % 1e6));
      for (let k = 0; k < MATES; k++) {
        const q = L[k]; if (!q) { for (let j = 0; j < MATE_N; j++) o[i++] = 0; continue; }
        const dx = q.x - p.x, dz = q.z - p.z, on = q.hp > 0, z = q.b && q.b.sn; o[i++] = 1; o[i++] = on ? 1 : 0; rel(on ? dx : 0, on ? dz : 0); o[i++] = on ? min(3, hypot(dx, dz) / 30) : 0; o[i++] = t.holder === q.id ? 1 : 0; for (let j = 0; j < GOALS; j++) o[i++] = on && z && z.fl && z.gl === j ? 1 : 0;
      }
      let it = null, id = 60; for (const q of C.items) if (q.kind === 'shield') { const d = hypot(q.x - p.x, q.z - p.z) + Math.abs((q.y || 0) - (p.y || 0)) * 3; if (d < id) { id = d; it = q; } }
      o[i++] = it ? 1 : 0; rel(it ? it.x - p.x : 0, it ? it.z - p.z : 0); o[i++] = it ? exp(-id / 10) : 0;
      let r = 0; for (const q of L) if (q.id < p.id) r++; o[i++] = r / 2; let wl = 0; if (alive && s.way) { let x = p.x, z = p.z; for (let k = s.wi; k < s.way.length; k++) { wl += hypot(s.way[k][0] - x, s.way[k][1] - z); x = s.way[k][0]; z = s.way[k][1]; } } o[i++] = min(3, wl / 40); o[i++] = C.span / 80; o[i++] = p.team === 'red' ? 1 : -1; for (const m of MAPS) o[i++] = m === C.map ? 1 : 0;
      return i - i0;
    }
    function dash(p) { const C = G.ctf(p); if (!DASH.has(C.map) || C.theirs.state === 'carried') return false; let on = 0, n = 0; for (const q of G.players.values()) if (q.connected && !q.benched && G.isEnemy(p, q)) { n++; if (q.hp > 0) on++; } return n > on && on <= Math.floor(n / 3); }
    function choose(p, g, gait) { const s = p.b.sn, d = dash(p); if (d) { g = GOAL.att; gait = GAIT.rush; if (s.gl !== g) s.gt = true; } if (s.gt) { if (g !== s.gl) { s.gl = g; s.wayAt = 0; } s.gk = 0; s.gsig = s.gs; s.gt = false; } s.gk++; s.gg = gait; s.gn = 0; return d; }
    const buf = new Float32Array(NOBS), out = [0, 0];
    function think(p, now, o) { // 싸우는 판단을 할 때마다 부름 (o = 싸우는 신경망이 보는 것)
      const s = p.b.sn, f = G.net(p); if (!f || s.gn++ < EVERY) return; buf.set(o); see(p, now, buf, Snipe.NOBS); f(buf, out, f.fw); choose(p, out[0], out[1]); s.gn = 1;
    }
    return { see, choose, think };
  }
  const loadNet = (N) => { const f = Snipe.loadNet(N, HEADS, [NOBS]); if (f) f.fw = N.fw || 1; return f; }; // fw: 얼마나 망설일지 (1 배운 그대로, 작을수록 가장 좋다고 보는 것만)
  return { GOAL, GOALS, GAIT, GAITS, HEADS, FLAG_N, NOBS, EVERY, TICK, create, loadNet };
});
