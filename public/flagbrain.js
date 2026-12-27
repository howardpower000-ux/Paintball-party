// 깃발 뺏기 AI 봇의 머리 (저격전): 몸(눈 · 귀 · 손)은 snipebrain.js 그대로 쓰고, 여기서는 '판 전체'를 봄
//
//  보는 것  두 깃발이 어디에 어떤 상태인지 · 점수 · 남은 시간 · 우리 편이 어디서 무엇을 하는지 · 몇 명이 쓰러져 있는지 (모두 폰 화면에 나오는 것)
//  고르는 것 snipebrain의 셋(걷기 · 보기 · 단추)에 '맡을 일'(GOALS)을 하나 더. 1초마다, 또는 깃발에 일이 생기면 바로 다시 고름
//           걷기에는 '길 따라 곧장 가기'(9번)가 하나 더 있음
//  정해 놓은 작전은 없음. 언제 공격하고 언제 지킬지는 tools/ai/flagenv.js에서 3:3으로 수없이 붙어 보며 배움 (public/flagnet.js)
//
// 실제로 어디로 걸어갈지(맡을 일 → 자리)는 server.js의 flagGoal
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(require('./snipebrain.js')); else root.FlagBrain = make(root.SnipeBrain); })(typeof self !== 'undefined' ? self : this, (Snipe) => {
  'use strict';
  const { hypot, min, max, sin, cos, exp } = Math, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  // att 상대 깃발로(들었으면 우리 기지로, 우리 편이 들었으면 곁에서 지킴) · attL/attR 왼쪽 · 오른쪽으로 돌아서 · def 우리 깃발(지키기 · 되찾기 · 도둑 쫓기) · cut 가운데서 막기(도둑이 갈 길목)
  // hunt 상대 찾아다니기 · item 아이템 · camp 상대 기지 둘레에서 기다리기
  const GOAL = { att: 0, attL: 1, attR: 2, def: 3, cut: 4, hunt: 5, item: 6, camp: 7 }, GOALS = 8;
  const RUN = Snipe.HEADS[0];   // 걷기 '길 따라 곧장'의 번호
  const HEADS = [Snipe.HEADS[0] + 1, Snipe.HEADS[1], Snipe.HEADS[2], GOALS];
  const EVERY = 10;             // 몇 번 생각할 때마다 맡을 일을 다시 고르는지 (0.1초 × 10)
  const MATES = 2, MATE_N = 6 + GOALS, FLAG_N = 4 + GOALS + 20 + 12 + 6 + 5 + MATES * MATE_N + 8;
  const TICK = Snipe.NOBS, NOBS = Snipe.NOBS + FLAG_N; // TICK: '지금 맡을 일을 고르는 때'인지가 적히는 칸

  function create(G) { // G.flags() → { mine, theirs, … } (server.js)
    function see(p, now, o, i0) {
      const s = p.b && p.b.sn, C = G.ctf(p), alive = p.hp > 0 && !!s && s.life === p.life; // (학습장은 쓰러져 있을 때도 부름)
      let i = i0;
      const y = p.yaw || 0, sy = sin(y), cy = cos(y), rel = (dx, dz) => { const l = hypot(dx, dz) || 1; o[i++] = (cy * dx - sy * dz) / l; o[i++] = (-sy * dx - cy * dz) / l; };
      const sig = C.sig, tick = alive && (s.gsig !== sig || s.gn >= EVERY); if (alive) { s.gt = tick; s.gn++; }
      o[i++] = tick ? 1 : 0; o[i++] = alive && s.act[0] === RUN ? 1 : 0; o[i++] = alive ? min(2, s.gn / EVERY) : 0; o[i++] = alive ? 0 : 0.2 + max(0, (p.respawnAt || 0) - now) / 5000;
      for (let k = 0; k < GOALS; k++) o[i++] = alive && s.gl === k ? 1 : 0;
      for (const [f, own] of [[C.theirs, 0], [C.mine, 1]]) {
        const dx = f.x - p.x, dz = f.z - p.z, d = hypot(dx, dz);
        o[i++] = f.state === 'base' ? 1 : 0; o[i++] = f.state === 'carried' ? 1 : 0; o[i++] = f.state === 'dropped' ? 1 : 0; rel(dx, dz); o[i++] = min(3, d / 30); o[i++] = exp(-d / 5); o[i++] = clamp((f.y - (p.y || 0)) / 3, -2, 2);
        o[i++] = f.state === 'dropped' ? clamp(1 - (now - f.dropAt) / 10000, 0, 1) : 0; o[i++] = own ? C.mineAt : C.theirsAt; // 자리에서 얼마나 옮겨졌는지 (0 제자리 ~ 1 득점할 곳)
      }
      const m = C.mine, t = C.theirs, home = C.dist(m, p.x, p.z, p.y), away = C.dist(t, p.x, p.z, p.y);
      o[i++] = t.holder === p.id ? 1 : 0; o[i++] = t.holder && t.holder !== p.id ? 1 : 0; rel(m.bx - p.x, m.bz - p.z); o[i++] = min(3, home / 40); o[i++] = exp(-home / 5); rel(t.bx - p.x, t.bz - p.z); o[i++] = min(3, away / 40);
      o[i++] = m.state === 'carried' ? min(3, C.dist(t, m.x, m.z, m.y) / 40) : 0; o[i++] = m.state === 'carried' ? clamp((C.dist(t, m.x, m.z, m.y) / 0.85 - away) / 20, -2, 2) : 0; o[i++] = t.state === 'carried' ? min(3, C.dist(m, t.x, t.z, t.y) / 40) : 0;
      o[i++] = C.my / C.target; o[i++] = C.their / C.target; o[i++] = clamp((C.my - C.their) / 3, -1, 1); o[i++] = clamp(C.left / 60, 0, 5) / 2; o[i++] = C.sudden ? 1 : 0; o[i++] = min(2, C.target / 5);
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
      let r = 0; for (const q of L) if (q.id < p.id) r++; o[i++] = r / 2; let wl = 0; if (alive && s.way) { let x = p.x, z = p.z; for (let k = s.wi; k < s.way.length; k++) { wl += hypot(s.way[k][0] - x, s.way[k][1] - z); x = s.way[k][0]; z = s.way[k][1]; } } o[i++] = min(3, wl / 40); o[i++] = C.span / 80; o[i++] = p.team === 'red' ? 1 : -1;
      return i - i0;
    }
    function choose(s, g) { if (!s.gt) return; s.gt = false; if (g !== s.gl) { s.gl = g; s.wayAt = 0; } s.gn = 0; s.gsig = G.sig(); } // 맡을 일을 고름 (고르는 때가 아니면 하던 일 그대로)
    return { see, choose };
  }
  const loadNet = (N) => { const f = Snipe.loadNet(N, HEADS, [NOBS]); if (f) f.fw = N.fw || 1; return f; }; // fw: 얼마나 망설일지 (1 배운 그대로, 작을수록 가장 좋다고 보는 것만)
  return { GOAL, GOALS, RUN, HEADS, FLAG_N, NOBS, TICK, create, loadNet };
});
