// 저격전 AI 봇: 사람처럼 보고, 사람 손처럼 겨누고, 판단은 스스로 배운 신경망이 함
//
//  눈   폰 화면에 들어오는 것만 봄(좌우 약 100도, 조준경을 켜면 동그란 구멍만). 벽 · 덤불 · 투명 물약에 가리면 안 보임.
//       보이자마자 아는 게 아니라 알아채는 데 시간이 걸리고(화면 끝일수록, 멀수록 오래), 움직임도 0.1초 늦게 읽음
//  귀   총소리(대충 어느 쪽인지)와 14m 안의 발소리
//  기억 쓰러지면 폰의 킬캠처럼 나를 잡은 사람을 부활할 때까지 보고, 어느 덤불에서 자꾸 당했는지 기억함
//       맵 경험: 이 자리에 서 있으면 상대가 주로 어느 쪽에서 나타나는지 앎 (public/snipemap.js. 그 맵을 많이 해 본 사람이 아는 것)
//  손   고개는 화면을 '쓸어서' 돌림: 휙 넘기고(조금 빗나감) → 다시 조금씩 맞춤. 한 번에 쓸 수 있는 거리가 있어서 멀리 돌리려면 손을 뗐다 다시 댐.
//       발사 단추는 폰과 같음: 누르면 조준경, 떼면 발사
//  머리 0.1초마다 신경망이 고름: 어느 쪽으로 걸을지 · 어디를 볼지 · 단추를 누르고 있을지. 정해 놓은 전술은 없음.
//       신경망은 tools/ai/train.py가 이 파일 그대로를 써서 기존 봇들 · 자기 자신과 싸우며 배운 것 (public/snipenet.js)
//
// server.js가 create(G)로 만들어 씀 (G = 서버의 맵 · 길 찾기 · 시야 함수들). 학습장(tools/ai/env.js)도 같은 server.js를 돌림
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.SnipeBrain = make(); })(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  const SPEED = 7, EYE = 1.6, TICK = 1000 / 30;
  const EVERY = 3;            // 몇 박자마다 생각하는지 (박자 0.033초 → 0.1초마다)
  const DELAY = 2;            // 마음먹고 손이 움직이기까지 (박자)
  const LAG = 3;              // 상대의 움직임을 이만큼 늦게 봄 (박자)
  const FOV = 0.89, FOV_UP = 0.52, FOV_SCOPE = 0.145; // 화면에 보이는 좌우 · 위아래 반쪽 각 (폰 가로 화면 약 102도 × 60도 · 조준경 동그라미)
  const ZOOM = 0.4;           // 조준경을 켜면 같은 손놀림에 이만큼만 돌아감 (24도 / 60도)
  const HEAR_SHOT = 45, HEAR_STEP = 14;
  const MEM_MS = 8000, HEARD_MS = 4000, LURK_MS = 45000; // 본 자리 · 소리만 들은 자리 · 숨어서 안 움직이던 상대의 자리를 기억하는 시간
  const NEST_MS = 60000;      // 자꾸 당한 덤불을 잊어 가는 빠르기
  const MOVES = 9;            // 0 멈춤, 1~8 = 보는 쪽 기준 여덟 방향 (1 앞, 3 오른쪽, 5 뒤, 7 왼쪽)
  const LOOK = { hold: 0, foe: 1, foe2: 2, corner: 3, sound: 4, way: 5, l1: 6, r1: 7, l2: 8, r2: 9, back: 10, bush: 11 }, LOOKS = 12; // bush: 덤불 하나를 골라 겨눔 (안에 누가 있는지는 모름)
  const TURN = [0, 0, 0, 0, 0, 0, 0.35, -0.35, 1.1, -1.1, Math.PI, 0];
  const HEADS = [MOVES, LOOKS, 2], NOUT = MOVES + LOOKS + 2;
  const RAYS = 16, LOWS = 8, SLOTS = 3, SLOT_N = 21, SELF_N = 24, WAY_N = 10, HIDE = 8, TEAM_N = 11, BUSHES = 3, BUSH_N = 11, BUSH_FAR = 90, SWAY_N = 2, HUNCH = 24, HUNCH_N = 15, BACK_N = 8 + HIDE * 2 + 1, KNOW_N = 23;
  const FOE_AT = SELF_N + 2 + TEAM_N + NOUT + RAYS + LOWS * 2, HIDE_AT = FOE_AT + SLOTS * SLOT_N + 10 + WAY_N + 7; // 첫 상대 · 숨을 자리 칸이 시작하는 번호
  const NOBS0 = HIDE_AT + HIDE * 2 + 1 + BUSHES * BUSH_N + 1 + SWAY_N, NOBS1 = NOBS0 + HUNCH_N, NOBS2 = NOBS1 + BACK_N, NOBS = NOBS2 + KNOW_N; // NOBS2: 맵 경험(12-28 낮)이 없던 · NOBS0: 짐작(2026-12-27)이 없던, NOBS1: 부활 기다리기(12-28)가 없던 예전 신경망이 보던 것 (학습장의 상대로 아직 씀)
  const { PI, sin, cos, atan2, hypot, min, max, abs, exp, sqrt, floor } = Math;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t;
  const wrap = (d) => d - 2 * PI * Math.round(d / (2 * PI)); // (폰이 이상한 각도를 보내도 멈추지 않게 반복문을 안 씀)
  const yawTo = (dx, dz) => atan2(-dx, -dz);
  const rnd = () => Math.random();
  const gauss = () => { let u = 0; while (!u) u = Math.random(); return sqrt(-2 * Math.log(u)) * cos(2 * PI * Math.random()); };
  const D8 = Array.from({ length: 8 }, (_, k) => [sin(k * PI / 4), cos(k * PI / 4)]); // [오른쪽, 앞]

  // 사람마다 다른 손과 성격. skill 0(서투른 사람) ~ 1(아주 잘하는 사람), 0보다 작으면 손만 더 느리고 부정확해짐(싸우는 방법은 0과 같음). aggr 0(숨어서 기다림) ~ 1(쫓아다님)
  // plan: 신경망에게 알려 주는 솜씨. 진짜 솜씨대로 낮게 알려 주면 질 줄 알고 서서 기다리기만 해서, 게임에서는 쉬운 봇도 고수처럼 나서게 하고 손만 서투르게 둠
  function persona(skill, aggr, plan = skill) {
    return {
      skill, aggr, plan,
      react: lerp(2.1, 0.45, skill),     // 알아채는 데 걸리는 시간 배수 (1 = 화면 가운데 가까이에서 0.2초 + 생각 · 손 0.12초)
      theta: lerp(0.38, 0.055, skill),     // 휙 돌릴 때 빗나가는 정도 (돌린 각에 비례)
      jit: lerp(0.017, 0.0026, skill),    // 손끝이 떨리는 정도 (rad, 조준경에서는 0.4배)
      slow: lerp(1.55, 0.56, skill),       // 손놀림 시간 배수
      stick: lerp(0.115, 0.05, skill),     // 스틱을 가운데에서 끝까지 미는 시간 (초)
      waver: lerp(1, 0.25, clamp(skill, 0, 1)), // 망설임: 1 = 배운 대로 이것저것 섞어 고름, 작을수록 가장 낫다고 믿는 것을 고름. 싸우다 엉뚱한 쪽으로 한 걸음 내딛는 것이 줄어 덜 죽음
      lead: lerp(0.4, 0.95, clamp(skill, 0, 1)), // 탄환이 날아가는 동안 상대가 갈 만큼 앞질러 겨누는 정도 (일반 총)
      roam: lerp(1, 0.6, clamp(skill, 0, 1)),   // 상대가 어디 있는지 모를 때의 망설임: 이때도 뾰족하면 한곳에 서서 기다리기만 하고, 숨어 있는 상대를 안 찾아감
    };
  }

  function newState(p, now, K) {
    return {
      K, t: 0, life: p.life, act: [0, 5, 0], next: null, nextAt: 0, cmd: LOOK.way, tid: 0, tid2: 0, relYaw: 0, side: 1,
      mx: 0, mz: 0, wob: 0, sw: [], trav: 0, swEnd: 0, planAt: 0, py: 0, pp: 0, zoom: 0, scoping: false, scopeAt: 0, pressed: false, fireAt: 0,
      en: new Map(), slots: [null, null, null], snd: null, step: null, way: null, wayAt: 0, wayG: null, wi: 0, foePath: null, foeAt: 0, foeKey: 0, corner: null, open: false,
      vx: 0, vz: 0, still: 0, hold: false, duty: false, free: 0, out: null, oi: 0, ot: 0, pin: 0, px: 0, pz: 0, tx: 0, ty: 0, stuck: 0, bl: null, bs: [], buAt: 0, bk: -1, box: 0, boh: 1, bc: new Map(), probe: 0, probeK: -1, probeNew: 0, probeSus: -1e9, shots: 0, early: 0, seenAny: now, ax: 0, ay: 0, atw: 0, hn: 0, hz: null, old: false, lite: false, bare: false, kn: rnd() < lerp(0.3, 1, clamp(K.skill, 0, 1)), kw: 0, kt: 0, seenDir: new Float64Array(16).fill(-1e9),
      fl: false, gl: 0, gg: 0, gn: 1e9, gk: 1e9, gt: false, gs: '', gsig: '', // fl: 깃발 뺏기 머리(flagbrain.js)를 쓰는지 · gl: 맡은 일 · gg: 걸음새 · gn · gk: 고른 지 얼마나 됐는지
    };
  }

  function create(G) {
    const { players } = G;
    // 일반 총(누르고 있으면 계속 나가고, 탄환이 날아가는 데 시간이 걸리고, 여러 발 맞혀야 잡음)인지. 저격총과 다른 것은 단추 · 앞질러 겨누기 · 보는 칸 둘뿐이고 나머지 몸은 같음
    const auto = () => !!G.auto && G.auto(), gapMs = () => (auto() ? G.autoMs : G.snipeMs()), lastMs = (p) => (auto() ? p.lastShot : p.snipeAt) || 0;
    const flyT = (p, e, K) => (auto() ? hypot(e.x - p.x, e.z - p.z) / G.ballSpeed * (K.lead === undefined ? 0.9 : K.lead) : 0);
    // ---------- 몸: 폰의 collide()와 같은 규칙 ----------
    let X = 0, Z = 0;
    function collide(x, z, y) {
      const g = G.grid(), bx = g.bx, cs = g.cs, r = G.MAP.playerR || 0.4, hx = g.hw - r, hz = g.hd - r;
      for (let it = 0; it < 3; it++) {
        x = clamp(x, -hx, hx); z = clamp(z, -hz, hz);
        const i = floor((x + g.hw) / g.C), j = floor((z + g.hd) / g.C); if (!(i >= 0 && j >= 0 && i < g.nx && j < g.nz)) break;
        const c = j * g.nx + i; let hit = false;
        for (let q = cs[c], e = cs[c + 1]; q < e; q += 6) {
          if (bx[q + 4] >= y + 1.7 || bx[q + 5] <= y + 0.45) continue;
          const x0 = bx[q], x1 = bx[q + 1], z0 = bx[q + 2], z1 = bx[q + 3], cx = clamp(x, x0, x1), cz = clamp(z, z0, z1), dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
          if (d2 >= r * r - 1e-9) continue;
          hit = true;
          if (d2 > 1e-9) { const d = sqrt(d2); x = cx + dx / d * r; z = cz + dz / d * r; }
          else { const l = x - x0, rt = x1 - x, t = z - z0, b = z1 - z, m = min(l, rt, t, b); if (m === l) x = x0 - r; else if (m === rt) x = x1 + r; else if (m === t) z = z0 - r; else z = z1 + r; }
        }
        if (!hit) break;
      }
      X = x; Z = z;
    }
    // 디뎌도 되는 땅인지 (물 · 구멍 · 곧 접힐 다리는 안 디딤)
    function onDeck(x, z) { const ds = G.MAP.decks; if (ds) for (const d of ds) if (d.kind === 'moving' && x >= d.x0 && x <= d.x1 && z >= d.z0 && z <= d.z1) return d; return null; }
    function firm(p, x, z) {
      if (!G.onGround(x, z)) return false;
      if (G.MAP.decks && onDeck(x, z) && !onDeck(p.x, p.z)) return G.bridgeOpen && G.bridgeLeftMs > 2500;
      return true;
    }
    function duty(p, s, now) { // 거점 · 깃발 판에서 맡은 곳으로 가는 중인지. 싸울 상대가 없으면 곧장 가고, 깃발을 들었으면 상대가 보여도 달림 (안 그러면 싸우기만 하고 깃발을 안 집음)
      const T = G.team(p); if (!(T[1] || T[2]) || s.hold || !s.way) return false; if (s.fl && s.gg && !(s.gg === 3 && !posted(p, s))) return s.gg === 1; // (깃발 뺏기 머리는 1 무조건 달리기 · 2 조심조심 · 3 자리까지 달려가서 지키기도 고름)
      return !!T[3] || !s.slots.some((e) => e && (e.on || (e.src && now - e.seen < 1500)));
    }
    const posted = (p, s) => { const g = s.wayG; return s.hold || !!g && hypot(g[0] - p.x, g[1] - p.z) < 4 && abs((g[2] || 0) - (p.y || 0)) < 1.2; }; // 맡은 자리에 다 왔는지
    // 틈에 낀 것 같을 때(길 안내가 벽 너머를 가리키는 자리 등): 진짜 몸으로 갈 수 있는 곳을 가까운 데부터 더듬어, 가장 가까운 트인 자리까지의 길을 찾음
    const RQ = 0.2, RN = 61, rAt = new Int32Array(RN * RN), roomy = (x, z, y) => { for (const [u, v] of D8) { collide(x + u * 0.5, z + v * 0.5, y); if (abs(X - x - u * 0.5) + abs(Z - z - v * 0.5) > 0.01) return false; } return true; };
    function wayOut(p, drop) {
      const list = [[p.x, p.z, p.y || 0, -1, 0]], turn = floor(rnd() * 8), key = (x, z) => { const i = Math.round((x - p.x) / RQ) + 30, j = Math.round((z - p.z) / RQ) + 30; return i >= 0 && j >= 0 && i < RN && j < RN ? j * RN + i : -1; };
      rAt.fill(0); rAt[key(p.x, p.z)] = 1;
      for (let n = 0; n < list.length; n++) {
        const [x, z, y, , l] = list[n];
        if (l > 2.4 && hypot(x - p.x, z - p.z) > 1.2 && roomy(x, z, y)) { const out = []; for (let k = n; k > 0; k = list[k][3]) out.push([list[k][0], list[k][1]]); return out.reverse(); }
        for (let k = 0; k < 8; k++) {
          const [u, v] = D8[(k + turn) % 8]; collide(x + u * RQ, z + v * RQ, y); const nx = X, nz = Z, c = key(nx, nz); if (c < 0 || rAt[c] || !firm(p, nx, nz)) continue;
          const ny = G.MAP.floors && G.floorY ? G.floorY(nx, nz, y) : y; if (ny < y - 0.6 && !drop) continue;
          rAt[c] = 1; list.push([nx, nz, ny, n, l + hypot(nx - x, nz - z)]);
        }
      }
      return null;
    }
    function unpin(p, s, dt, pushing) { // 2m 안에서 벽만 민 시간이 모두 1.6초가 되면 트인 자리로 걸어 나옴
      if (s.out) { s.ot -= dt; while (s.oi < s.out.length && hypot(s.out[s.oi][0] - p.x, s.out[s.oi][1] - p.z) < 0.35) s.oi++; if (s.oi < s.out.length && s.ot > 0) return s.out[s.oi]; s.out = null; s.wayAt = 0; s.pin = 0; return null; }
      if (hypot(p.x - s.px, p.z - s.pz) > 2) { s.px = p.x; s.pz = p.z; s.pin = 0; } else if (pushing) s.pin += dt;
      if (s.pin > 1.6) { s.pin = 0; s.out = wayOut(p, false) || wayOut(p, true); s.oi = 0; s.ot = 3; }
      return null;
    }
    function walk(p, s, dt) {
      const K = s.K, a = s.act[0]; let tx = 0, tz = 0;
      if (a) { tx = D8[a - 1][0]; tz = D8[a - 1][1]; }
      if (s.stuck > 0.8) s.free = 2.5; else if (s.free > 0) s.free -= dt; // 맡은 곳으로 가다 끼면 잠깐 신경망이 알아서 빠져나옴
      const o = unpin(p, s, dt, s.stuck > 0), w0 = !o && s.duty && !(s.free > 0) && s.way && s.way[s.wi], go = o || w0 && ((p.y || 0) - (w0[2] || 0) > 1.2 && hypot(w0[0] - p.x, w0[1] - p.z) < 1.5 ? w0 : ahead(p, s, 1.5)); // (아래층으로 뛰어내리는 곳은 그 자리까지 곧장)
      if (go) { const dx = go[0] - p.x, dz = go[1] - p.z, l = hypot(dx, dz), sy = sin(p.yaw), cy = cos(p.yaw); if (l > (o ? 0.05 : 0.3)) { tx = (cy * dx - sy * dz) / l; tz = (-sy * dx - cy * dz) / l; } }
      if (!tx && !tz && !s.scoping) for (const q of players.values()) if (q !== p && q.hp > 0 && !q.out && !G.isEnemy(p, q) && abs((q.y || 0) - (p.y || 0)) < 1) { const dx = p.x - q.x, dz = p.z - q.z, l = hypot(dx, dz); if (l < 0.9) { const w = l > 0.05 ? atan2(dx, -dz) : p.id, r = w + p.yaw; tx = sin(r) * 0.6; tz = cos(r) * 0.6; break; } } // 서 있을 때 우리 편과 겹쳐 있으면 옆으로 비켜 섬
      const deck = G.MAP.decks && G.bridgeOpen && G.bridgeLeftMs < 2200 ? onDeck(p.x, p.z) : null;
      if (deck) { const k = p.x - deck.x0 < deck.x1 - p.x ? -1 : 1; tx = cos(p.yaw) * k; tz = -sin(p.yaw) * k; } // 곧 접힐 다리 위: 가까운 땅으로 뜀
      const lim = dt / K.stick, dx = tx - s.mx, dz = tz - s.mz, l = hypot(dx, dz);
      if (l <= lim) { s.mx = tx; s.mz = tz; } else { s.mx += dx / l * lim; s.mz += dz / l * lim; }
      s.wob += -s.wob * dt * 2 + gauss() * 0.13 * sqrt(dt); // 엄지가 꼭 여덟 방향으로만 가지는 않음
      const m = hypot(s.mx, s.mz), ox = p.x, oz = p.z;
      if (m > 0.08) {
        const k = SPEED * dt / max(1, m) * (G.carrying(p) ? 0.85 : 1), w = p.yaw + s.wob, sy = sin(w), cy = cos(w);
        let wx = (cy * s.mx - sy * s.mz) * k, wz = (-sy * s.mx - cy * s.mz) * k;
        for (let n = 0; n < 2; n++) {
          collide(p.x + wx / 2, p.z + wz / 2, p.y || 0); let nx = X, nz = Z;
          if (!(p.y > 0.05) && !firm(p, nx + wx, nz + wz)) { // 물가 · 구멍 가장자리: 따라서 미끄러지듯 걷거나 멈춤
            if (firm(p, nx + wx, p.z)) nz = p.z; else if (firm(p, p.x, nz + wz)) nx = p.x; else { nx = p.x; nz = p.z; }
            collide(nx, nz, p.y || 0); nx = X; nz = Z; if (!firm(p, nx, nz) && firm(p, p.x, p.z)) { nx = p.x; nz = p.z; }
          }
          p.x = nx; p.z = nz;
        }
      }
      if (G.MAP.floors) G.settle(p, dt);
      s.vx = (p.x - ox) / dt; s.vz = (p.z - oz) / dt;
      s.stuck = m > 0.5 && hypot(s.vx, s.vz) < 1.5 ? s.stuck + dt : 0;
    }

    // ---------- 눈 · 귀 ----------
    const SPOT = [[0, 1.05], [0, 1.45], [0.42, 1.3], [-0.42, 1.3]]; // 몸 · 머리 · 양 어깨
    // 눈에 보이는 몸의 자리 번호 (없으면 -1). 지난번에 보이던 곳 · 지난번에 가렸던 상자부터 봄
    const EY = [0, 0, 0];
    function spotSeen(p, t, e) {
      const ex = p.x, ey = EYE + (p.y || 0), ez = p.z, dx = t.x - ex, dz = t.z - ez, l = hypot(dx, dz) || 1, sx = -dz / l, sz = dx / l, noTree = !G.MAP.br;
      for (let n = 0; n < 4; n++) {
        const k = (n + e.spot) & 3, q = SPOT[k], x = t.x + sx * q[0] - ex, y = (t.y || 0) + q[1] - ey, z = t.z + sz * q[0] - ez, d = hypot(x, y, z) || 1;
        if (!G.rayBlocked(ex, ey, ez, x / d, y / d, z / d, d, noTree, d - 0.1, e.hint[k])) { EY[0] = ex; EY[1] = ey; EY[2] = ez; if (G.bushBetween(EY, t.x + sx * q[0], (t.y || 0) + q[1], t.z + sz * q[0])) continue; e.spot = k; return k; }
        e.hint[k] = G.rayHit;
      }
      return -1;
    }
    function enemy(s, t) { let e = s.en.get(t.id); if (!e) s.en.set(t.id, e = { id: t.id, p: t, life: -1, aw: 0, rt: 1, on: false, onAt: 0, off: 0, spot: 0, hint: [-1, -1, -1, -1], x: 0, z: 0, y: 0, vx: 0, vz: 0, side: 0, turnAt: 0, leg: 0, at: -1e9, src: 0, shot: -1e9, ang: 0, sx: 0, sz: 0, h: 1.05, keep: 0, lurk: 0, seen: -1e9, find: 0, ox: 0, os: 0, oh: 1.05, g: null, rk: -1, rat: 0, born: -1e9 }); e.p = t; return e; }
    // ---------- 기억: 킬캠 · 자꾸 당한 덤불 ----------
    const byId = (id) => { for (const t of players.values()) if (t.id === id) return t; return null; };
    function bushAt(x, z, y, more) { const B = G.MAP.bushes; if (B && !(y > 1.5)) for (let k = 0; k < B.length; k++) if (hypot(x - B[k].x, z - B[k].z) < B[k].r * 0.85 + (more || 0)) return k; return -1; }
    function nestOf(p, k, now) { const N = p.b.nest, q = N && p.b.nestMap === G.MAP && N.get(k); return q ? q[0] * exp(-(now - q[1]) / NEST_MS) : 0; } // 그 덤불에서 얼마나 당했는지 (1 = 방금 한 번)
    function grudge(p, k, now, w) { if (k < 0) return; if (!p.b.nest || p.b.nestMap !== G.MAP) { p.b.nest = new Map(); p.b.nestMap = G.MAP; } p.b.nest.set(k, [min(3, max(0, nestOf(p, k, now) + w)), now]); }
    function killcam(p, now) { // 쓰러진 동안: 폰 화면은 나를 잡은 사람을 어깨 뒤에서 보여 줌 (그 사람도 쓰러지면 끝)
      const b = p.b; let c = b.cam;
      if (!c || c.n !== p.deaths) { const k = b.hurtBy !== undefined && now - (b.hurtAt || 0) < 400 ? byId(b.hurtBy) : null; c = b.cam = { n: p.deaths, id: k ? k.id : -1, life: k ? k.life : 0, x0: k ? k.x : 0, z0: k ? k.z : 0, x: 0, z: 0, y: 0, t: -1e9 }; if (k && k.hp > 0 && G.isEnemy(p, k)) grudge(p, bushAt(k.x, k.z, k.y), now, 1); }
      const k = c.id >= 0 ? byId(c.id) : null; if (k && k.hp > 0 && k.life === c.life && k.connected) { c.x = k.x; c.z = k.z; c.y = k.y || 0; c.t = now; } else c.id = -1;
    }
    function recall(p, s, now) { // 부활: 킬캠에서 마지막으로 본 자리를 어림해서 앎 (서투를수록 대충)
      const c = p.b.cam, t = c && c.id >= 0 && now - c.t < 300 ? byId(c.id) : null; if (!t || t.hp <= 0 || !G.isEnemy(p, t)) return;
      const e = enemy(s, t), u = clamp(s.K.skill, 0, 1), k = bushAt(c.x, c.z, c.y), m = lerp(1.6, k >= 0 ? 0.4 : 0.6, u); e.life = t.life; e.x = c.x + gauss() * m; e.z = c.z + gauss() * m; if (k >= 0) { const b = G.MAP.bushes[k]; e.x += (b.x - e.x) * 0.4 * u; e.z += (b.z - e.z) * 0.4 * u; } /* 어느 덤불인지는 분명히 봤으니, 어림한 자리를 그 덤불 가운데 쪽으로 당김 */ e.y = c.y; e.vx = e.vz = 0; e.at = now; e.src = 1; e.find = now + lerp(2200, 900, u) * (0.8 + rnd() * 0.6); // (부활하면 여기가 어딘지, 그 덤불이 어느 쪽인지부터 살핌)
      e.lurk = k >= 0 ? 1 : 0; e.keep = k >= 0 || hypot(c.x - c.x0, c.z - c.z0) < 1.5 ? lerp(MEM_MS, LURK_MS, u) : MEM_MS; // (덤불이 아니면 눈으로 보고 없는 것을 아니까 숨은 것으로 치지 않음)
    }
    function nextAt(p, e) { // 못 맞혔으면 그 덤불 안에서 옆으로 조금 다른 곳 (기억한 자리에서 몇 m 옆인지)
      const k = bushAt(e.x, e.z, e.y, 1), b = k >= 0 && G.MAP.bushes[k]; if (!b) return clamp(gauss() * 0.7, -1.5, 1.5);
      const dx = e.x - p.x, dz = e.z - p.z, d = hypot(dx, dz) || 1, at = ((e.z - b.z) * dx - (e.x - b.x) * dz) / d, w = b.r * 0.85 - 0.25; return clamp(at + gauss() * 0.6, -w, w) - at;
    }
    const lurkIn = (s, b, now) => { for (const e of s.en.values()) if (!e.on && e.lurk && now - e.at < e.keep && hypot(e.x - b.x, e.z - b.z) < b.r + 1) return e; return null; };
    function boxIn(p, s, k, now) { // 덤불의 어디를 겨눌지 (한가운데에서 옆으로, 반지름의 몇 배). 숨은 자리를 봤으면 그 둘레
      const b = G.MAP.bushes[k], e = b && lurkIn(s, b, now); if (!e) return gauss() * 0.3;
      const dx = b.x - p.x, dz = b.z - p.z, d = hypot(dx, dz) || 1; return clamp(((e.z - b.z) * dx - (e.x - b.x) * dz) / d / b.r + gauss() * 0.15, -0.8, 0.8);
    }
    function look(p, s, now, dt) {
      const half = lerp(FOV, FOV_SCOPE, s.zoom), high = lerp(FOV_UP, FOV_SCOPE, s.zoom), K = s.K;
      s.seenDir[Math.round(wrap(p.yaw) / (PI / 8)) & 15] = now; if (s.zoom < 0.5) { s.seenDir[Math.round(wrap(p.yaw + 0.39) / (PI / 8)) & 15] = now; s.seenDir[Math.round(wrap(p.yaw - 0.39) / (PI / 8)) & 15] = now; }
      for (const [id, e] of s.en) if (!e.p.connected || e.p.benched || e.p.out || players.get(e.p.key) !== e.p) { e.on = false; s.en.delete(id); } // 나간 사람은 잊음
      for (const t of players.values()) {
        if (t === p || !t.connected || t.benched || t.out || !G.isEnemy(p, t)) continue;
        const e = enemy(s, t);
        if (t.hp <= 0) { if (e.rk !== t.deaths) { e.rk = t.deaths; e.rat = t.respawnAt ? t.respawnAt + gauss() * lerp(900, 250, clamp(K.skill, 0, 1)) : 0; } if (e.on || e.at > 0) { e.on = false; e.aw = 0; e.at = -1e9; e.shot = -1e9; } continue; } // 쓰러진 사람은 잊음 (누가 누구를 잡았는지 화면에 나옴)
        if (e.life !== t.life) { if (e.rk === t.deaths) e.born = now; e.life = t.life; e.on = false; e.aw = 0; e.at = -1e9; e.shot = -1e9; }
        const dx = t.x - p.x, dz = t.z - p.z, d = hypot(dx, dz), ang = abs(wrap(yawTo(dx, dz) - p.yaw)); e.ang = ang;
        let sees = ang < half;
        if (sees) { const up = (t.y || 0) - (p.y || 0) - EYE, hi = atan2(up + 1.7, d), lo = atan2(up, d), pt = p.pitch || 0; if ((pt > hi ? pt - hi : pt < lo ? lo - pt : 0) > high) sees = false; } // 화면 위아래 밖
        if (sees && t.invisUntil > now && !G.carrying(t)) sees = false;
        if (sees && d > 3.5 && now - (t.lastShot || 0) > 1500 && !G.carrying(t) && G.inBushS(t.x, t.z, t.y)) sees = false;
        if (sees && !e.on && e.aw === 0 && ((s.t + t.id) & 1)) continue; // (안 보이던 상대는 두 박자에 한 번만 살핌)
        const k = sees ? spotSeen(p, t, e) : -1;
        if (k >= 0) {
          if (e.aw === 0) e.rt = clamp(exp(gauss() * 0.2), 0.7, 1.7); // 사람은 매번 조금씩 다르게 알아챔
          if (!e.on) {
            const c = ang / (s.zoom > 0.5 ? 0.3 : 0.9), near = now - e.at < 5000 ? 0.75 : 1; // 있을 줄 알던 상대는 빨리 알아챔
            const T = K.react * e.rt * near * (0.2 + 0.2 * min(1, c * c) + 0.16 * clamp((d - 14) / 40, 0, 1)) * (k >= 2 ? 1.25 : 1);
            const T1 = max(T, 0.13 * e.rt); // 아무리 잘하는 사람도 보고 쏘기까지 0.2초쯤은 걸림
            e.aw += dt * (e.aw === 0 ? 1.5 : 1) / T1;
            if (e.aw >= 1) { e.aw = 1; e.on = true; e.onAt = now; e.side = 0; e.leg = 0; e.turnAt = now; if (d > 3.5) grudge(p, bushAt(t.x, t.z, t.y), now, 0.5); }
          }
          e.off = 0;
        } else { e.off += dt; if (e.on) { if (e.off > 0.12) { e.on = false; e.aw = 0.4; } } else if (e.aw > 0) e.aw = max(0, e.aw - dt / 0.5); }
        if (e.on) { // 0.1초 전의 모습으로 자리와 빠르기를 읽음
          const tr = t.trail, n = tr ? tr.length : 0;
          if (n > LAG * 2 + 1) { const a = tr[n - 1 - LAG], b = tr[n - 1 - LAG * 2]; e.vx = (a[0] - b[0]) / (LAG * dt); e.vz = (a[1] - b[1]) / (LAG * dt); e.x = a[0]; e.z = a[1]; } else { e.x = t.x; e.z = t.z; e.vx = e.vz = 0; }
          if (n > LAG && d > 3.5 && !G.carrying(t) && G.inBushS(t.x, t.z, t.y)) { // 덤불 속에서 쏜 사람: 폰에서는 총알이 나온 자리만 보임. 그 뒤에 잎 속에서 옮긴 것은 모름
            let j = n - 1 - LAG; const j0 = max(0, n - 1 - Math.round((now - (t.lastShot || 0)) / TICK)); while (j > j0 && G.inBushS(tr[j][0], tr[j][1], t.y)) j--; e.x = tr[j][0]; e.z = tr[j][1]; e.vx = e.vz = 0; }
          e.y = t.y || 0; e.at = e.seen = now; e.src = 1; e.find = 0; e.ox = 0; e.oh = 1.05; s.seenAny = now; e.lurk = G.inBushS(t.x, t.z, t.y) ? 1 : 0; e.keep = e.lurk ? lerp(MEM_MS, LURK_MS, clamp(K.skill, 0, 1)) : MEM_MS;
          const l = d || 1, lat = (dz * e.vx - dx * e.vz) / l, sd = lat > 1.5 ? 1 : lat < -1.5 ? -1 : 0; if (sd && sd !== e.side) { e.leg = e.side ? now - e.turnAt : 0; e.side = sd; e.turnAt = now; }
          const q = SPOT[e.spot]; e.sx = -dz / l * q[0]; e.sz = dx / l * q[0]; e.h = q[1];
        }
        else if (e.lurk && !(e.aw > 0) && now - e.at > 600 && now - e.at < e.keep && hypot(e.x - p.x, e.z - p.z) < 3 && abs(wrap(yawTo(e.x - p.x, e.z - p.z) - p.yaw)) < half) { e.lurk = 0; e.at = -1e9; const k = bushAt(e.x, e.z, e.y, 1); grudge(p, k, now, -0.5 * nestOf(p, k, now)); } // 숨어 있던 자리를 들여다봤는데 없음
        if (s.fl && !e.on && (s.t + t.id) % 6 === 0 && G.carrying(t)) { e.x = t.x; e.z = t.z; e.y = t.y || 0; e.vx = t.vx || 0; e.vz = t.vz || 0; e.at = now; e.src = 1; e.lurk = 0; e.keep = HEARD_MS; } // 깃발 든 상대: 폰에는 벽 너머로도 깃발 표시가 보임
        // 발소리
        if (!e.on && (s.t + t.id * 3) % 12 === 0 && d < HEAR_STEP && hypot(t.vx || 0, t.vz || 0) > 2.5) heard(p, s, t, now, 0.3, 0.25, 0);
      }
    }
    // 소리: 방향은 대충, 거리는 더 대충. 여러 층 맵에서 몇 층인지는 소리로는 모름 (폰 소리는 크기와 좌우뿐)
    function heard(p, s, t, now, na, nd, shot) {
      const dx = t.x - p.x, dz = t.z - p.z, d = hypot(dx, dz) * exp(gauss() * nd), a = yawTo(dx, dz) + gauss() * na, x = clamp(p.x - sin(a) * d, -G.MAP.w / 2, G.MAP.w / 2), z = clamp(p.z - cos(a) * d, -G.MAP.d / 2, G.MAP.d / 2);
      const F = G.MAP.floors, y = F ? F[floor(rnd() * F.length)] : t.y || 0, e = enemy(s, t), q = { x, z, y, t: now, id: t.id };
      if (shot) { s.snd = q; e.shot = now; } else s.step = q;
      if (!e.on && now - e.at > 700) {
        if (e.lurk && now - e.at < e.keep && e.life === t.life) { const u = e.x - p.x, v = e.z - p.z, l = hypot(u, v); if (abs(wrap(yawTo(u, v) - a)) < 0.45 && d < l * 2 + 3 && l < d * 2 + 3) { e.at = now; return; } } // 숨어 있던 그 자리에서 또 남
        e.x = x; e.z = z; e.y = y; e.vx = e.vz = 0; e.at = now; e.src = 0; e.life = t.life; e.lurk = 0; e.keep = HEARD_MS;
      }
    }
    function hear(p, shooter, now) { // server.js botsHear가 부름 (총소리)
      const s = p.b && p.b.sn; if (!s || p.hp <= 0 || shooter === p) return;
      if (hypot(shooter.x - p.x, shooter.z - p.z) <= HEAR_SHOT) heard(p, s, shooter, now, 0.16, 0.3, 1);
    }

    // ---------- 어디로 갈지: 길은 다른 봇과 같은 길 찾기로 (순찰할 곳 · 가까운 아이템 · 상대를 마지막으로 본 곳) ----------
    function route(p, s, now) {
      const b = p.b, w = s.way;
      if (now >= s.wayAt && !(G.busy() && w)) {
        s.wayAt = now + (s.fl ? 800 : 1500) + rnd() * 700;
        for (const t of G.nav.tiles) if (abs(t.x - p.x) < 6 && abs(t.z - p.z) < 6 && abs((t.y || 0) - (p.y || 0)) < 1.5) b.seen.set(t.id, now);
        b.hold = false; b.roam = false; const e = s.slots[0], g = b.goal = G.goal(p, now, e && e.on ? e.p : null), d = g ? hypot(g[0] - p.x, g[1] - p.z) : 0, up = g ? abs((g[2] || 0) - (p.y || 0)) : 0;
        if (g && d < 1.2 && up < 1.2) { s.way = [[g[0], g[1], g[2] || 0]]; s.wi = 0; s.wayG = g; s.hold = b.hold; s.wayAt = now + 500; if (!b.hold) b.patrol = null; return; }
        const pa = g && G.findPath(p.x, p.z, g[0], g[1], G.routeSpots(p, { wise: 1 }, g, now), b.roam ? 2 : 0, p.y || 0, g[2] || 0);
        if (!pa) { if (g) b.bad = { x: g[0], z: g[1], y: g[2] || 0, until: now + 10000 }; b.goal = null; b.patrol = null; b.post = null; s.way = null; s.wayAt = now + 300; } else { s.way = pa; s.wi = 0; s.wayG = g; s.hold = false; }
      }
      const q = s.way; if (!q) return;
      while (s.wi < q.length && hypot(q[s.wi][0] - p.x, q[s.wi][1] - p.z) < 0.9 && abs((q[s.wi][2] || 0) - (p.y || 0)) < 1.2) s.wi++;
      if (s.wi >= q.length) { s.wi = q.length - 1; if (!s.hold) { b.patrol = null; s.wayAt = min(s.wayAt, now + 60); } }
    }
    function sight(p, x, z, h) { const dx = x - p.x, dy = h - EYE - (p.y || 0), dz = z - p.z, l = hypot(dx, dy, dz) || 1; return !G.rayBlocked(p.x, EYE + (p.y || 0), p.z, dx / l, dy / l, dz / l, l, !G.MAP.br, l - 0.3, -1); }
    function chase(p, s, e, now) { // 상대가 있을 만한 곳까지의 길과, 거기서 나온다면 어느 모서리에서 보일지
      if (now >= s.foeAt || s.foeKey !== e.id || !s.foePath) {
        s.foeAt = now + 900 + rnd() * 300; s.foeKey = e.id;
        s.foePath = G.findPath(p.x, p.z, e.x, e.z, null, 0, p.y || 0, e.y || 0) || [[e.x, e.z, e.y || 0]];
      }
      const q = s.foePath; while (q.length > 1 && hypot(q[0][0] - p.x, q[0][1] - p.z) < 0.9 && abs((q[0][2] || 0) - (p.y || 0)) < 1.2) q.shift();
      s.corner = q[0];
      e.os = 0; let on = sight(p, e.x, e.z, 1.2 + (e.y || 0)); if (!on && e.lurk && !e.on && now - e.at < e.keep) { // 숨은 자리의 한쪽 끝부터 보이면 그쪽을 겨눔 (자리는 어차피 어림이고, 그 사람에게도 내가 벌써 반쯤 보임)
        const dx = e.x - p.x, dz = e.z - p.z, d = hypot(dx, dz) || 1; for (const o of [0.35, -0.35]) if (d > 2 && sight(p, e.x - dz / d * o, e.z + dx / d * o, 1.2 + (e.y || 0))) { on = true; e.os = o; break; }
      }
      if (on) s.corner = [e.x, e.z, e.y || 0]; else for (let k = q.length - 2; k > 0; k--) if (sight(p, q[k][0], q[k][1], 1.2 + (q[k][2] || 0))) { s.corner = q[k]; break; }
      s.open = false; if (e.lurk && !e.on && now - e.at < e.keep && s.corner[0] !== e.x) { // 숨은 자리를 아는데 곧(한두 걸음 뒤) 그 자리가 보일 참인지: 그러면 모서리가 아니라 그 자리를 미리 겨눔
        const r = q[0], l = hypot(r[0] - p.x, r[1] - p.z) || 1, m = min(l, 3.5) / l, see = (x, z) => sight({ x, z, y: p.y }, e.x, e.z, 1.2 + (e.y || 0));
        s.open = see(p.x + (r[0] - p.x) * m, p.z + (r[1] - p.z) * m) || hypot(s.vx, s.vz) > 1 && see(p.x + s.vx * 0.5, p.z + s.vz * 0.5);
      }
    }
    function pickSlots(s, now, p) {
      const L = []; for (const e of s.en.values()) { if (!e.on && now - e.at > e.keep) continue; const d = hypot(e.x - p.x, e.z - p.z); e.w = (e.on ? d * (1 + e.ang) : 45 + d + (now - e.at) / 100) * (e.id === s.tid ? 0.75 : 1); L.push(e); }
      L.sort((a, b) => a.w - b.w); s.slots[0] = L[0] || null; s.slots[1] = L[1] || null; s.slots[2] = L[2] || null;
    }

    // ---------- 덤불: 어디에 있는지는 화면에 보이지만, 안에 누가 있는지는 모름 ----------
    // s.bs = 볼 만한 덤불 셋 (가깝고 앞에 있는 것부터), s.bc = 덤불마다 마지막으로 살펴본 때 (쏴 봤거나 코앞에서 들여다봄)
    function bushes(p, s, now) {
      const B = G.MAP.bushes; s.bs.length = 0; if (!B || !B.length) return;
      if (now >= s.buAt) {
        s.buAt = now + 350 + rnd() * 100; s.bl = [];
        for (let k = 0; k < B.length; k++) {
          const b = B[k], dx = b.x - p.x, dz = b.z - p.z, d = hypot(dx, dz); if (d > BUSH_FAR || d < b.r) continue;
          if (!sight(p, b.x - dx / d * b.r * 0.5, b.z - dz / d * b.r * 0.5, 1.1)) continue;
          if (d < 3.4 && abs(wrap(yawTo(dx, dz) - p.yaw)) < FOV) s.bc.set(k, now);
          s.bl.push({ k, b, w: 0, d: 0, a: 0, nest: 0, hot: false });
        }
      }
      for (const q of s.bl) { const dx = q.b.x - p.x, dz = q.b.z - p.z; q.d = hypot(dx, dz) || 1; q.a = wrap(yawTo(dx, dz) - p.yaw); q.w = (q.d + 6) * (1 + 0.8 * abs(q.a)) * (q.k === s.bk ? 0.7 : 1); q.nest = nestOf(p, q.k, now); q.hot = !!lurkIn(s, q.b, now); q.w *= q.hot ? 0.25 : (q.nest > 0.4 ? 0.5 : 1) * (now - (s.bc.get(q.k) || -1e9) < 15000 ? 3 : 1); }
      s.bl.sort((a, b) => a.w - b.w); for (const q of s.bl) if (q.d > q.b.r && s.bs.push(q) === BUSHES) break;
    }
    function probed(p, s, d, now) { // 방금 쏜 줄이 지나간 덤불은 살펴본 것으로 침
      if (!s.bl) return;
      for (const q of s.bl) { const dx = q.b.x - p.x, dz = q.b.z - p.z, l = hypot(d[0], d[2]) || 1, a = (dx * d[0] + dz * d[2]) / l, c = abs(dx * d[2] - dz * d[0]) / l, h = EYE + (p.y || 0) + d[1] / l * a; if (a > 0 && c < q.b.r * 0.85 && h > 0 && h < 1.8) { s.probe = now; s.probeK = q.k; s.probeNew = now - (s.bc.get(q.k) || -1e9); s.probeSus = q.hot || q.nest > 0.4 ? now : s.probeSus; s.bc.set(q.k, now); } }
    }

    // ---------- 짐작: 안 보이는 상대가 지금 어디쯤 있을지 ----------
    // 상대마다 '여기 있을지도 모른다'는 점을 여러 개 두고, 사람이 걷는 만큼 길을 따라 옮김. 내 눈으로 봤는데 없으면 그 점은 다른 곳으로 옮김.
    // 쓰러졌다 부활한 상대는 부활 자리들에서, 봤거나 소리를 들은 상대는 거기서 다시 시작함 (상대의 진짜 자리는 쓰지 않음)
    const cellAt = (x, z, y) => {
      const N = G.nav, i = floor((x + G.MAP.w / 2) / N.CELL), j = floor((z + G.MAP.d / 2) / N.CELL);
      for (let r = 0; r <= 2; r++) for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) {
        if (max(abs(a), abs(b)) !== r) continue; const u = i + a, v = j + b, k = v * N.W + u; if (u < 0 || v < 0 || u >= N.W || v >= N.D || !N.ok[k]) continue;
        if (!N.multi) { if (N.link[k]) return k; } else { let m = null; for (const n of N.cellN[k]) if (!m || abs(n.y - y) < abs(m.y - y)) m = n; if (m) return m.k; }
      }
      return -1;
    };
    const anyCell = () => { const T = G.nav.tiles, t = T[floor(rnd() * T.length)]; return t ? cellAt(t.x, t.z, t.y || 0) : -1; };
    const spawnCell = (p, t) => { // 쓰러진 상대는 남들에게서 가장 먼 부활 자리에서 다시 나옴 (해 본 사람은 아는 만큼만: 부활 자리 몇 곳을 떠올려 나에게서 가장 먼 곳. 잘하는 사람일수록 여러 곳을 떠올림)
      const S = G.MAP.spawns, L = S && (G.team(p)[0] ? S[t.team] : S.all), n = Math.round(lerp(3, 10, clamp(p.b.sn.K.skill, 0, 1))); let m = null, w = -1; if (L) for (let k = 0; k < n; k++) { const q = L[floor(rnd() * L.length)], d = q ? hypot(q.x - p.x, q.z - p.z) : -1; if (d > w) { w = d; m = q; } }
      return m ? cellAt(m.x, m.z, m.y || 0) : anyCell(); };
    function strollCell(N, g, j) { // 1m쯤 걷기. 웬만하면 가던 쪽으로
      const k = g.P[j];
      if (!N.multi) { const l = N.link[k]; if (!l) return; let d = g.D[j]; if (rnd() < 0.12) d = floor(rnd() * 8); for (let n = 0; n < 8 && !(l & (1 << d)); n++) d = n < 2 ? (d + (n ? 6 : 1)) & 7 : floor(rnd() * 8); if (!(l & (1 << d))) return; g.D[j] = d; g.P[j] = k + [1, 1, 0, -1, -1, -1, 0, 1][d] + [0, 1, 1, 1, 0, -1, -1, -1][d] * N.W; return; }
      const a = N.eS[k], b = N.eS[k + 1]; if (b <= a) return; const h = g.D[j] * PI / 4, n0 = N.nodes[k]; let m = -1, w = -9; for (let q = a; q < b; q++) { const n = N.nodes[N.eT[q]], u = n.x - n0.x, v = n.z - n0.z, c = (u * cos(h) + v * sin(h)) / (hypot(u, v) || 1) + rnd() * 0.5; if (c > w) { w = c; m = N.eT[q]; } }
      if (rnd() < 0.12 || w < 0.3) g.D[j] = floor(rnd() * 8); g.P[j] = m;
    }
    // ---------- 맵 경험 (snipemap.js): 2m 칸마다 상대가 나타나는 쪽 1 · 2등 [방향, 몫, 거리] · 거기 서 있으면 얼마나 자주 들키는지 ----------
    let KN = null, KM = null;
    function known() { // 지금 맵의 표 (맵이 바뀌면 다시 풂)
      if (KM === G.MAP) return KN; KM = G.MAP; const M = G.know && G.know[G.MAP.name]; if (!M) return KN = null;
      return KN = { ...M, b: typeof Buffer !== 'undefined' ? Uint8Array.from(Buffer.from(M.d, 'base64')) : Uint8Array.from(atob(M.d), (c) => c.charCodeAt(0)) };
    }
    const KA = new Float32Array(7);
    function knowAt(x, z, y) { // KA = [방향1, 몫1, 거리1, 방향2, 몫2, 거리2, 들키는 정도]. 모르는 자리면 false
      const M = known(); if (!M) return false; let l = 0; for (let k = 1; k < M.lv.length; k++) if (abs(M.lv[k] - y) < abs(M.lv[l] - y)) l = k;
      const i = Math.round((x - M.x) / M.g), j = Math.round((z - M.z) / M.g); if (i < 0 || j < 0 || i >= M.nx || j >= M.nz) return false;
      const a = ((l * M.nz + j) * M.nx + i) * 5, b = M.b; if (!(b[a + 2] >> 4)) return false;
      KA[0] = b[a] / 128 * PI; KA[1] = (b[a + 2] >> 4) / 15; KA[2] = (b[a + 3] >> 4) * 4 + 2; KA[3] = b[a + 1] / 128 * PI; KA[4] = (b[a + 2] & 15) / 15; KA[5] = (b[a + 3] & 15) * 4 + 2; KA[6] = b[a + 4] / 255; return true;
    }
    const lately = (s, a, now) => exp(-(now - s.seenDir[Math.round(wrap(a) / (PI / 8)) & 15]) / 2000); // 그쪽을 방금 봤는지 (1 = 지금 보는 중)
    // 아는 상대가 없을 때 볼 곳: 잘 나타나는 두 쪽 가운데 요즘 안 본 쪽. 한쪽을 잠깐 지켜보다 다른 쪽으로 (방금까지 알던 상대는 짐작을 따름)
    function watch(p, s, now) {
      if (!s.kn || s.bare || !knowAt(p.x, p.z, p.y || 0)) return; let last = -1e9; for (const e of s.en.values()) if (!e.on && e.p.hp > 0 && e.at > last) last = e.at; if (s.hz && now - last < 3000) return;
      const v = (k) => KA[k * 3 + 1] * (1 - 0.85 * lately(s, KA[k * 3], now)); let k = s.kw; if (KA[4] < 0.1) k = 0; else if (now > s.kt) { const m = v(1) > v(0) ? 1 : 0; if (m !== k) { k = m; s.kt = now + 600; } }
      s.kw = k; const a = KA[k * 3], d = KA[k * 3 + 2]; s.hz = [p.x - sin(a) * d, p.z - cos(a) * d, p.y || 0];
    }
    function hunch(p, s, now) {
      const N = G.nav; if (!N || !N.tiles || !N.tiles.length) return; let m = 0; const back = (e) => e.p.hp <= 0 && e.rat > 0; for (const e of s.en.values()) if (e.p.hp > 0 || back(e)) m++; if (!m) { s.hz = null; return; }
      const n = max(4, floor(HUNCH / m)), half = lerp(FOV, FOV_SCOPE, s.zoom) * 0.95, X = [], Z = [], A = [], Y = [];
      for (const e of s.en.values()) {
        const dead = e.p.hp <= 0; if (dead && !back(e)) continue;
        let g = e.g; if (!g || g.N !== N) { g = e.g = { N, P: new Int32Array(HUNCH), D: new Uint8Array(HUNCH), V: new Uint8Array(HUNCH), n: 0, at: -1e9, life: e.p.life }; for (let j = 0; j < HUNCH; j++) { g.P[j] = anyCell(); g.D[j] = floor(rnd() * 8); } }
        if (g.life !== e.p.life || (dead && g.dk !== e.rk)) { g.life = e.p.life; if (dead) g.dk = e.rk; for (let j = 0; j < HUNCH; j++) g.P[j] = spawnCell(p, e.p); }
        while (g.n < n) { if (g.n) { const q = floor(rnd() * g.n); g.P[g.n] = g.P[q]; g.D[g.n] = floor(rnd() * 8); } g.n++; } g.n = n;
        if (e.on) { g.V.fill(0); continue; }
        if (e.at > g.at && e.at > 0) { const w = e.src ? 0.6 : 3.5; for (let j = 0; j < n; j++) { const c = cellAt(e.x + gauss() * w, e.z + gauss() * w, e.y); if (c >= 0) g.P[j] = c; } g.at = e.at; }
        for (let j = 0; j < n; j++) {
          if (g.P[j] < 0 && (g.P[j] = anyCell()) < 0) { g.V[j] = 0; continue; }
          if (dead) { if (rnd() < 0.3) g.P[j] = spawnCell(p, e.p); } else if (rnd() < (e.lurk ? 0.1 : 0.75)) { strollCell(N, g, j); if (rnd() < 0.6) strollCell(N, g, j); }
          const k = g.P[j], q = N.multi ? N.nodes[k] : null, x = q ? q.x : N.px[k], z = q ? q.z : N.pz[k], y = q ? q.y : 0; g.V[j] = sight(p, x, z, y + 1.2) ? 1 : 0; if (!g.V[j]) continue;
          const a = yawTo(x - p.x, z - p.z);
          if (!dead && abs(wrap(a - p.yaw)) < half && rnd() < 0.7 && !G.inBushS(x, z, y)) { g.V[j] = 0; let c = -1; for (let u = 0; u < 3 && c < 0; u++) { const o = floor(rnd() * n); if (o !== j && !g.V[o]) c = g.P[o]; } g.P[j] = rnd() < 0.8 && c >= 0 ? c : anyCell(); g.D[j] = floor(rnd() * 8); continue; }
          X.push(x); Z.push(z); Y.push(y); A.push(a);
        }
      }
      // 나를 볼 수 있는 점이 가장 많이 몰린 쪽 (보던 쪽이 아직 비슷하면 그대로)
      let bw = 0, bi = -1, hw = 0, hi = -1; const h0 = s.hz ? yawTo(s.hz[0] - p.x, s.hz[1] - p.z) : 0;
      for (let i = 0; i < A.length; i++) { let w = 0; for (let j = 0; j < A.length; j++) if (abs(wrap(A[i] - A[j])) < 0.4) w++; if (w > bw) { bw = w; bi = i; } if (s.hz && w > hw && abs(wrap(A[i] - h0)) < 0.4) { hw = w; hi = i; } }
      if (hi >= 0 && hw >= bw * 0.7) bi = hi; s.hz = bi < 0 ? null : [X[bi], Z[bi], Y[bi]];
    }

    // ---------- 손: 화면을 쓸어 고개 돌리기 ----------
    // 지금 보려는 곳 → s.ax · s.ay(방향) · s.atw(이만큼 가까우면 됐음) · 움직이는 상대면 따라가는 빠르기
    let WY = 0;
    // 숨어 있는 것으로 아는 상대: 안 보여도 기억하는 자리를 정확히 겨눔 (사이에 벽이 없을 때만). 못 맞히면 옆을 조금씩 다르게 쏴 봄
    const lurkAim = (s, e, now) => !!e && !e.on && e.lurk > 0 && now - e.at >= 350 && now >= e.find && now - e.at < e.keep && s.slots[0] === e && !!s.corner && s.corner[0] === e.x && s.corner[1] === e.z;
    function lurkYaw(p, e) { const dx = e.x - p.x, dz = e.z - p.z, d = max(0.8, hypot(dx, dz)); const ox = e.os || e.ox; return [yawTo(dx - dz / d * ox, dz + dx / d * ox), atan2(e.y + e.oh - EYE - (p.y || 0), d), d, dx, dz]; }
    function aimAt(p, s, now) {
      const c = s.cmd; WY = 0; s.atw = 0.07;
      if ((c === LOOK.foe || c === LOOK.corner) && lurkAim(s, s.slots[0], now)) { const q = lurkYaw(p, s.slots[0]), d = q[2]; s.ax = q[0]; s.ay = q[1]; s.atw = 0.3 * atan2(0.56, d); WY = (q[3] * s.vz - q[4] * s.vx) / (d * d) * (d > 2 ? 1 : 0); return true; }
      const foe = c === LOOK.foe ? s.en.get(s.tid) : c === LOOK.foe2 ? s.en.get(s.tid2) : null;
      if (foe && (foe.on || now - foe.at < 350)) {
        const lead = LAG * TICK / 1000 + (now - foe.at) / 1000 + flyT(p, foe, s.K), x = foe.x + foe.vx * lead + foe.sx, z = foe.z + foe.vz * lead + foe.sz, dx = x - p.x, dz = z - p.z, d = max(0.8, hypot(dx, dz));
        const h = foe.h > 1.2 ? foe.h : (foe.p.shield > 0 && s.K.skill > 0.5 ? 1.4 : 1.1);
        s.ax = yawTo(dx, dz); s.ay = atan2(foe.y + h - EYE - (p.y || 0), d); s.atw = 0.42 * atan2(0.56, d);
        const rx = foe.vx - s.vx, rz = foe.vz - s.vz; WY = (dz * rx - dx * rz) / (d * d); // yawTo가 바뀌는 빠르기 (내가 움직이는 것까지)
        return true;
      }
      const bu = c === LOOK.bush && s.bk >= 0 && G.MAP.bushes && G.MAP.bushes[s.bk];
      if (bu && hypot(bu.x - p.x, bu.z - p.z) > bu.r) { // 덤불 속 어림잡은 자리
        const b = bu, dx = b.x - p.x, dz = b.z - p.z, d = hypot(dx, dz), x = dx - dz / d * s.box * b.r, z = dz + dx / d * s.box * b.r;
        s.ax = yawTo(x, z); s.ay = atan2(s.boh - EYE - (p.y || 0), d); s.atw = 0.6 * atan2(0.5, d); WY = (dx * s.vz - dz * s.vx) / (d * d) * (d > 2 ? 1 : 0); return true;
      }
      let q = null; if (c < LOOK.l1 && c !== LOOK.hold) s.atw = 0.07;
      if (foe && s.slots[0] === foe && s.open) { const dx = foe.x - p.x, dz = foe.z - p.z, d = max(0.8, hypot(dx, dz)); s.ax = yawTo(dx, dz); s.ay = atan2(foe.y + foe.oh - EYE - (p.y || 0), d); s.atw = 0.03; WY = (dx * s.vz - dz * s.vx) / (d * d) * (d > 2 ? 1 : 0); return true; }
      if (foe || (c === LOOK.corner && s.corner)) q = c === LOOK.corner || (foe && s.slots[0] === foe) ? s.corner : foe && now - foe.at < max(MEM_MS, foe.keep) ? [foe.x, foe.z, foe.y] : null;
      else if (c === LOOK.sound) { const a = s.snd, b = s.step, v = a && (!b || a.t >= b.t - 700) ? a : b; if (v && now - v.t < 4000 && now - v.t > 150) q = [v.x, v.z, v.y]; else if (s.hz && !s.old) q = s.hz; } // (들은 소리가 없으면 상대가 있을 만한 쪽)
      const way = !q; if (way && c !== LOOK.hold && (c < LOOK.l1 || c === LOOK.bush)) q = ahead(p, s, 7); // 볼 상대가 없으면 가는 쪽 (계단에서도 하늘은 안 봄)
      if (q) { const dx = q[0] - p.x, dz = q[1] - p.z, d = hypot(dx, dz); if (d > 0.7) { s.ax = yawTo(dx, dz); s.ay = G.MAP.floors ? clamp(atan2((q[2] || 0) + 1.2 - EYE - (p.y || 0), max(2, d)), -0.45, way ? 0.22 : 0.5) : 0; if (c === LOOK.corner) { s.atw = 0.03; WY = (dx * s.vz - dz * s.vx) / (d * d) * (d > 2 ? 1 : 0); } return true; } }
      if (c >= LOOK.l1 && c !== LOOK.bush) { s.ax = s.relYaw; s.ay = 0; return true; }
      return false;
    }
    function ahead(p, s, far) { // 가는 길로 far(m) 앞
      const w = s.way; if (!w || s.wi >= w.length) return null;
      let x = p.x, z = p.z, left = far;
      for (let k = s.wi; k < w.length; k++) { const l = hypot(w[k][0] - x, w[k][1] - z); if (l >= left) return [x + (w[k][0] - x) * left / l, z + (w[k][1] - z) * left / l, w[k][2] || 0]; left -= l; x = w[k][0]; z = w[k][1]; }
      return [x, z, w[w.length - 1][2] || 0];
    }
    const ease = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * u * (10 - 15 * u + 6 * u * u));
    function hand(p, s, now, dt) {
      const K = s.K, want = aimAt(p, s, now), z = lerp(1, ZOOM, s.zoom);
      // 따라가기: 옆으로 움직이는 것을 부드럽게 따라 돌림 (조금 늦고, 조금 모자람)
      const wy = want ? clamp(WY, -3, 3) * (0.92 + gauss() * K.theta * 0.35) : 0; s.py += (wy - s.py) * min(1, dt / 0.09);
      const run = min(1, hypot(s.mx, s.mz)), shake = K.jit * z * (0.25 + 0.55 * run), kt = min(1, dt / 0.12), ux = s.tx, uy = s.ty; s.tx += -s.tx * kt + gauss() * shake * sqrt(2 * kt); s.ty += -s.ty * kt + gauss() * shake * 0.6 * sqrt(2 * kt); // 손끝 떨림 (걸으면서 겨누면 더)
      let dy = s.py * dt + s.tx - ux, dp = s.ty - uy, ry = 0, rp = 0;
      for (let k = s.sw.length - 1; k >= 0; k--) {
        const w = s.sw[k], a = ease((now - w.t) / w.T), b = w.u; w.u = a; // (박자가 늦어도 쓸려던 만큼 다 돌아감)
        dy += w.y * (a - b); dp += w.p * (a - b); ry += w.y * (1 - a); rp += w.p * (1 - a);
        if (now - w.t >= w.T) s.sw.splice(k, 1);
      }
      p.yaw = wrap(p.yaw + dy); p.pitch = clamp((p.pitch || 0) + dp, -1.25, 1.25);
      if (!want || now < s.planAt || s.sw.length > 1) return;
      const ey = wrap(s.ax - p.yaw - ry), ep = s.ay - p.pitch - rp, m = hypot(ey, ep);
      if (m <= s.atw) return;
      if (now - s.swEnd > 260) s.trav = 0; // 쉬는 동안 손을 가운데로 다시 옮김
      const a = min(m, 1.55 * z), u = a / m, big = a / z, T = K.slow * (95 + 135 * sqrt(big)) * (0.9 + rnd() * 0.25);
      const j = K.jit * z * (0.55 + 0.45 * run), al = a * (0.96 + gauss() * K.theta * 0.45) + gauss() * j, ac = gauss() * (a * K.theta * 0.16 + j);
      s.sw.push({ t: now, T, u: 0, y: ey / m * al - ep / m * ac, p: ep / m * al + ey / m * ac });
      s.trav += big; s.swEnd = now + T; s.planAt = now + max(100, T * 0.78) + rnd() * 35;
      if (s.trav > 1.6) { s.planAt = s.swEnd + (90 + rnd() * 60) * K.slow; s.trav = 0; } // 화면 끝까지 쓸었으면 손을 뗐다가 다시 댐
    }

    // ---------- 단추: 누르면 조준경, 떼면 발사 ----------
    function trigger(p, s, now, dt) {
      const press = s.act[2] === 1;
      if (auto()) { // 일반 총: 누르고 있는 동안 계속 나감 (박자 사이에 늦은 만큼은 다음 발에서 빼 줌. p.b.fireAt은 방금 쏜 RPG의 쿨타임)
        if (press && !s.pressed) s.scopeAt = now; s.pressed = press; s.scoping = false; s.zoom = 0;
        if (press && now >= max(s.fireAt, p.b.fireAt || 0)) { const cp = cos(p.pitch), d = [-sin(p.yaw) * cp, sin(p.pitch), -cos(p.yaw) * cp]; if (G.shoot(p, now, { o: [p.x, EYE + (p.y || 0), p.z], d })) { s.shots++; s.fireAt = (now - s.fireAt < 60 ? s.fireAt : now) + G.autoMs; probed(p, s, d, now); } }
        return;
      }
      if (press && !s.pressed) { s.scoping = true; s.scopeAt = now; }
      if (!press && s.pressed) {
        s.scoping = false;
        if (now - (p.snipeAt || 0) >= G.snipeMs()) {
          const cp = cos(p.pitch), d = [-sin(p.yaw) * cp, sin(p.pitch), -cos(p.yaw) * cp];
          if (G.shoot(p, now, { o: [p.x, EYE + (p.y || 0), p.z], d })) { s.shots++; const le = s.slots[0], lq = lurkAim(s, le, now) ? lurkYaw(p, le) : null; probed(p, s, d, now); if (lq && abs(wrap(lq[0] - p.yaw)) < 1.5 * atan2(0.56, lq[2])) s.probeSus = now; for (const e of s.en.values()) if (!e.on && e.lurk) { e.ox = nextAt(p, e); e.oh = 0.8 + rnd() * 0.5; } s.box = s.bk >= 0 && G.MAP.bushes ? boxIn(p, s, s.bk, now) : 0; s.boh = 0.9 + rnd() * 0.4; }
        } else s.early++; // 아직 준비가 안 됐는데 뗌
      }
      s.pressed = press;
      s.zoom += ((s.scoping ? 1 : 0) - s.zoom) * (1 - exp(-dt * 18));
    }

    // ---------- 신경망이 보는 것 ----------
    function hideFrom(p, y, ex, ez, ey0, o, i) { // (ex, ez)에 선 사람의 눈에: 여덟 방향으로 1.3m · 2.8m 간 자리와 지금 자리가 보이는지 (1 보임, -1 가려짐, 0 못 가는 곳)
      const ey = EYE + ey0, py = p.y || 0, shown = (x, z) => { const dx = x - ex, dy = py + 1.15 - ey, dz = z - ez, l = hypot(dx, dy, dz) || 1; return !G.rayBlocked(ex, ey, ez, dx / l, dy / l, dz / l, l, true, l - 0.3, -1); };
      for (let r = 0; r < 2; r++) for (let k = 0; k < HIDE; k++) { const a = y - k * PI / 4, R = r ? 2.8 : 1.3, x = p.x - sin(a) * R, z = p.z - cos(a) * R; o[i++] = !G.stand(p, x, z) ? 0 : shown(x, z) ? 1 : -1; }
      o[i++] = shown(p.x, p.z) ? 1 : -1;
    }
    function observe(p, now, o, i0) {
      const s = p.b.sn, K = s.K, y = p.yaw, sy = sin(y), cy = cos(y), py = p.y || 0; let i = i0;
      route(p, s, now); pickSlots(s, now, p); bushes(p, s, now);
      s.duty = duty(p, s, now);
      const e0 = s.slots[0]; s.open = false; if (e0) chase(p, s, e0, now); else s.corner = null;
      const rel = (dx, dz) => { const l = hypot(dx, dz) || 1; o[i++] = (cy * dx - sy * dz) / l; o[i++] = (-sy * dx - cy * dz) / l; }; // [오른쪽, 앞]
      const cool = max(0, lastMs(p) + gapMs() - now) / 1000, gun = auto();
      // 나
      o[i++] = p.hp / 100; o[i++] = (p.shield || 0) / 50; o[i++] = min(3, cool); o[i++] = cool > 0 ? 0 : 1; o[i++] = min(3, gapMs() / 1000);
      o[i++] = s.zoom; o[i++] = s.pressed ? 1 : 0; o[i++] = s.pressed ? min(3, (now - s.scopeAt) / 1000) : 0;
      o[i++] = clamp((p.safeUntil - now) / 1000, 0, 1.5); o[i++] = p.invisUntil > now ? 1 : 0;
      o[i++] = s.mx; o[i++] = s.mz; o[i++] = (cy * s.vx - sy * s.vz) / SPEED; o[i++] = (-sy * s.vx - cy * s.vz) / SPEED;
      let ry = 0, rp = 0; for (const w of s.sw) { const a = 1 - ease((now - w.t) / w.T); ry += w.y * a; rp += w.p * a; }
      o[i++] = clamp(ry, -2, 2); o[i++] = clamp(rp * 4, -2, 2); o[i++] = clamp(s.py, -3, 3); o[i++] = clamp((s.planAt - now) / 200, 0, 1.5); o[i++] = (p.pitch || 0) * 4;
      o[i++] = min(2, (now - (p.lastShot || 0)) / 1000); o[i++] = min(3, (now - s.seenAny) / 2000); o[i++] = min(1, s.stuck); o[i++] = p.b.hurtAt ? exp(-(now - p.b.hurtAt) / 1000) : 0; o[i++] = G.inBushS(p.x, p.z, py) ? 1 : 0;
      // 성격 · 솜씨 · 방금 하던 것
      o[i++] = max(0, K.plan) * 2 - 1; o[i++] = mood(s, now) * 2 - 1;
      const tm = G.team(p); for (let k = 0; k < 5; k++) o[i++] = tm[k]; // 팀 경기 · 거점 · 깃발 뺏기 · 깃발 들었음 · 거점 안
      let al = null, ad = 1e9; if (tm[0]) for (const t of players.values()) if (t !== p && t.hp > 0 && t.connected && !G.isEnemy(p, t)) { const d = hypot(t.x - p.x, t.z - p.z); if (d < ad) { ad = d; al = t; } }
      if (al) { o[i++] = 1; rel(al.x - p.x, al.z - p.z); o[i++] = min(2, ad / 15); } else for (let k = 0; k < 4; k++) o[i++] = 0;
      o[i++] = s.hold ? 1 : 0; o[i++] = min(2, py / 4);
      for (let k = 0; k < NOUT; k++) o[i + k] = 0; o[i + s.act[0]] = 1; o[i + MOVES + s.act[1]] = 1; o[i + MOVES + LOOKS + s.act[2]] = 1; i += NOUT;
      // 둘레: 벽까지의 거리 (눈높이) · 낮은 벽과 물까지의 거리
      for (let k = 0; k < RAYS; k++) { const a = y - k * PI / 8; o[i++] = exp(-G.castWorld(p.x, py + 1.5, p.z, -sin(a), 0, -cos(a), 24, true, -1) / 8); }
      for (let k = 0; k < LOWS; k++) {
        const a = y - k * PI / 4, dx = -sin(a), dz = -cos(a), l = G.castWorld(p.x, py + 0.7, p.z, dx, 0, dz, 6, true, -1); o[i++] = exp(-l / 2);
        let f = 0; if (!(py > 0.05) && G.wet()) for (let r = 0.9; r < 3.2; r += 0.75) if (r < l && !firm(p, p.x + dx * r, p.z + dz * r)) { f = 1 - (r - 0.9) / 3; break; } o[i++] = f;
      }
      // 아는 상대 셋 (보이는 상대 먼저, 그다음 마지막으로 보거나 들은 자리)
      for (let k = 0; k < SLOTS; k++) {
        const e = s.slots[k]; if (!e) { for (let q = 0; q < SLOT_N; q++) o[i++] = 0; continue; }
        const t = e.p, dx = e.x - p.x, dz = e.z - p.z, d = hypot(dx, dz) || 1, age = (now - e.at) / 1000, w = atan2(0.56, max(0.8, d));
        o[i++] = 1; o[i++] = clamp((e.y - py) / 3, -2, 2); o[i++] = e.on ? 1 : 0; o[i++] = e.on ? 0 : min(3, age / 2); o[i++] = e.src; rel(dx, dz); o[i++] = d / 30; o[i++] = exp(-d / 7);
        const vx = e.vx - s.vx, vz = e.vz - s.vz; o[i++] = e.on ? (dx * e.vx + dz * e.vz) / d / SPEED : 0; o[i++] = e.on ? (dz * e.vx - dx * e.vz) / d / SPEED : 0;
        const lead = LAG * TICK / 1000 + flyT(p, e, K), lk = lurkAim(s, e, now), lq = lk ? lurkYaw(p, e) : null, er = wrap((lk ? lq[0] : yawTo(dx + e.vx * lead + e.sx, dz + e.vz * lead + e.sz)) - y), ep = (lk ? lq[1] : atan2(e.y + e.h - EYE - py, d)) - (p.pitch || 0), see = e.on || lk; // (숨은 자리를 아는 상대는 그 자리에서 조준이 얼마나 벗어났는지)
        o[i++] = see ? clamp(er / w, -4, 4) : 0; o[i++] = see ? clamp(ep / (1.2 * w), -3, 3) : 0; o[i++] = see && abs(er) < w && abs(ep) < 1.5 * w ? 1 : 0; o[i++] = e.on ? min(1.5, (now - e.onAt) / 1000) : 0;
        o[i++] = e.on ? cos(wrap(yawTo(-dx, -dz) - (t.yaw || 0))) : 0; o[i++] = e.on && abs(wrap(yawTo(-dx, -dz) - (t.yaw || 0))) < 0.15 ? 1 : 0; // 나를 보고 있는지
        o[i++] = gun ? clamp(2 - G.guessHp(p, t, now) / 50, 0, 2) : clamp((e.shot + G.snipeMs() - now) / 1000, 0, 3); // (일반 총: 내가 얼마나 맞혀 놓은 상대인지) 방금 쐈으면 다음 발까지 남은 시간을 셈
        o[i++] = e.on && t.shield > 0 ? 1 : 0; o[i++] = e.on && now < t.safeUntil ? 1 : 0; o[i++] = e.on || !e.lurk ? 0 : lk ? 1 : k === 0 && s.open && !s.old ? 0.75 : 0.5; // 가만히 숨어 있는 것으로 아는 상대인지 (1 = 그 자리까지 벽이 없음)
      }
      // 소리
      for (const q of [s.snd, s.step]) { const ok = q && now - q.t < 4000 && now - q.t > 150; if (!ok) { for (let k = 0; k < 5; k++) o[i++] = 0; continue; } o[i++] = 1; rel(q.x - p.x, q.z - p.z); o[i++] = hypot(q.x - p.x, q.z - p.z) / 30; o[i++] = (now - q.t) / 2000; }
      // 가는 길
      const w = s.way && s.way[s.wi], q = w && ahead(p, s, 7);
      if (w) { o[i++] = 1; rel(w[0] - p.x, w[1] - p.z); o[i++] = min(1.5, hypot(w[0] - p.x, w[1] - p.z) / 10); rel(q[0] - p.x, q[1] - p.z); const g = s.wayG; o[i++] = min(2, hypot(g[0] - p.x, g[1] - p.z) / 25); o[i++] = s.wi === s.way.length - 1 ? 1 : 0; o[i++] = p.b.patrol && p.b.patrol.g === g ? 0 : 1; o[i++] = clamp(((w[2] || 0) - py) / 3, -1.5, 1.5); } else for (let k = 0; k < WAY_N; k++) o[i++] = 0;
      // 상대에게 가는 길 · 나올 만한 모서리
      if (e0 && s.corner) { const f = s.foePath[0], c = s.corner; o[i++] = 1; rel(f[0] - p.x, f[1] - p.z); rel(c[0] - p.x, c[1] - p.z); o[i++] = hypot(c[0] - p.x, c[1] - p.z) / 30; let L = 0, x = p.x, z = p.z; for (const r of s.foePath) { L += hypot(r[0] - x, r[1] - z); x = r[0]; z = r[1]; } o[i++] = min(2, L / 40); } else for (let k = 0; k < 7; k++) o[i++] = 0;
      // 어느 쪽으로 가면 그 상대 눈에서 벗어나는지 (여덟 방향, 1.3m · 2.8m)
      if (e0) hideFrom(p, y, e0.x, e0.z, e0.y, o, i); else for (let k = 0; k < HIDE * 2 + 1; k++) o[i + k] = 0; i += HIDE * 2 + 1;
      // 덤불 셋: 어디에 있는지 · 조준이 얼마나 벗어났는지 · 언제 살펴봤는지 · 그쪽에서 마지막으로 봤거나(1) 소리가 났는지(0.5) · 거기 숨은 사람에게 얼마나 당했는지
      for (let k = 0; k < BUSHES; k++) {
        const q = s.bs[k]; if (!q) { for (let j = 0; j < BUSH_N; j++) o[i++] = 0; continue; }
        const b = q.b, w = atan2(b.r * 0.7, max(1, q.d)); let clue = 0; for (const e of s.en.values()) if (!e.on && now - e.at < e.keep && hypot(e.x - b.x, e.z - b.z) < b.r + 1.2) clue = max(clue, e.src ? 1 : 0.5);
        o[i++] = 1; rel(b.x - p.x, b.z - p.z); o[i++] = q.d / 30; o[i++] = exp(-q.d / 7); o[i++] = b.r / 2.5; o[i++] = clamp(q.a / w, -4, 4); o[i++] = abs(q.a) < w ? 1 : 0; o[i++] = exp(-(now - (s.bc.get(q.k) || -1e9)) / 10000); o[i++] = clue; o[i++] = min(1.5, q.nest);
      }
      o[i++] = exp(-(now - (s.probe || -1e9)) / 20000);
      // 보이는 상대가 좌우로 흔드는 박자: 방향을 바꾼 지 얼마나 됐는지 · 지난번에 한쪽으로 얼마나 갔는지
      if (e0 && e0.on) { o[i++] = min(3, (now - e0.turnAt) / 400); o[i++] = min(3, e0.leg / 400); } else { o[i++] = 0; o[i++] = 0; }
      // 짐작: 여덟 방향마다 거기서 나를 볼 수 있는 상대가 얼마나 있을 만한지 · 모두 합쳐서 · 가까이(18m)만 · 안 보이는 상대 수 · 가장 의심스러운 쪽
      if (s.hn++ % 3 === 0) hunch(p, s, now); watch(p, s, now);
      const h0 = i; for (let k = 0; k < HUNCH_N; k++) o[h0 + k] = 0; let hid = 0;
      for (const e of s.en.values()) { const g = e.g; if (!g || e.on || !g.n || (e.p.hp <= 0 && !(e.rat > 0))) continue; if (e.p.hp > 0) hid++;
        for (let j = 0; j < g.n; j++) { if (!g.V[j]) continue; const q = g.N.multi ? g.N.nodes[g.P[j]] : null, dx = (q ? q.x : g.N.px[g.P[j]]) - p.x, dz = (q ? q.z : g.N.pz[g.P[j]]) - p.z, k = Math.round(wrap(yawTo(dx, dz) - y) / (PI / 4)) & 7, w = 1 / g.n; o[h0 + k] += w * 2; o[h0 + 8] += w; if (hypot(dx, dz) < 18) o[h0 + 9] += w * 2; } }
      for (let k = 0; k < 10; k++) o[h0 + k] = min(2.5, o[h0 + k]); o[h0 + 10] = min(3, hid) / 2; i = h0 + 11;
      if (s.hz) { o[i++] = 1; rel(s.hz[0] - p.x, s.hz[1] - p.z); o[i++] = hypot(s.hz[0] - p.x, s.hz[1] - p.z) / 30; } else i += 4;
      // 부활 기다리기: 곧 부활할 상대가 있는지 · 얼마나 남았는지 · 거기서 내가 보일지 · 어느 쪽 얼마나 먼지 · 방금 부활한 (아직 못 본) 상대가 있는지 · 쓰러져 있는 수
      let bk = null, nd = 0, nb = -1e9; for (const e of s.en.values()) { if (e.p.hp <= 0 && e.rat > 0) { nd++; if (e.g && (!bk || e.rat < bk.rat)) bk = e; } else if (!e.on && e.p.hp > 0) nb = max(nb, e.born); }
      const b0 = i; for (let k = 0; k < BACK_N; k++) o[b0 + k] = 0; i += BACK_N;
      if (bk) { const g = bk.g; let v = 0, X = 0, Z = 0, n = 0; for (let j = 0; j < g.n; j++) { if (g.P[j] < 0) continue; const q = g.N.multi ? g.N.nodes[g.P[j]] : null, x = q ? q.x : g.N.px[g.P[j]], z = q ? q.z : g.N.pz[g.P[j]]; v += g.V[j]; X += x; Z += z; n++; } if (n) { o[b0] = 1; o[b0 + 1] = clamp((bk.rat - now) / 2500, -0.2, 2); o[b0 + 2] = v / n * 2; const dx = X / n - p.x, dz = Z / n - p.z, l = hypot(dx, dz) || 1; o[b0 + 3] = (cy * dx - sy * dz) / l; o[b0 + 4] = (-sy * dx - cy * dz) / l; o[b0 + 5] = l / 30; } }
      o[b0 + 6] = exp(-(now - nb) / 1500); o[b0 + 7] = min(3, nd) / 2;
      if (!e0 && s.hz && !s.lite) hideFrom(p, y, s.hz[0], s.hz[1], s.hz[2] || 0, o, b0 + 8); // 아는 상대가 없을 때: 가장 의심스러운 자리의 눈에서 벗어나려면 어느 쪽으로 가야 하는지
      // 맵 경험: 여기서 상대가 잘 나타나는 두 쪽(방향 · 몫 · 거리 · 방금 봤는지) · 여기가 얼마나 들키는 자리인지 · 여덟 쪽으로 3m 가면 더 들키는지 · 가는 길 앞에서는 어느 쪽을 봐야 하는지
      const k0 = i; for (let k = 0; k < KNOW_N; k++) o[k0 + k] = 0; i += KNOW_N;
      if (s.kn && !s.bare && knowAt(p.x, p.z, py)) {
        i = k0; o[i++] = 1; for (let k = 0; k < 2; k++) { const a = KA[k * 3]; rel(-sin(a), -cos(a)); o[i++] = KA[k * 3 + 1]; o[i++] = KA[k * 3 + 2] / 30; o[i++] = lately(s, a, now); }
        const here = KA[6]; o[i++] = here * 2; for (let k = 0; k < 8; k++) { const a = y - k * PI / 4; o[i++] = knowAt(p.x - sin(a) * 3, p.z - cos(a) * 3, py) ? (KA[6] - here) * 2 : 0; }
        const f = ahead(p, s, 3.5); if (f && knowAt(f[0], f[1], f[2] || py)) { rel(-sin(KA[0]), -cos(KA[0])); o[i++] = KA[1]; } i = k0 + KNOW_N;
      }
      return i - i0;
    }
    // 신경망이 고른 것 [걷기, 보기, 단추]를 손에 전함 (조금 뒤에 움직임)
    function decide(p, a0, a1, a2) { const s = p.b.sn; s.next = [a0, a1, a2]; s.nextAt = s.t + DELAY; }

    // 박자마다 (0.033초). net이 있으면 스스로 생각함. 학습장에서는 net 없이 부르고 밖에서 decide를 부름
    function think(p, now, dt, net) {
      if (!p.b) p.b = G.newBrain(p, now);
      let s = p.b.sn; if (!s) { s = p.b.sn = newState(p, now, p.sk || (p.sk = persona(0.6, 0.5))); s.fl = !!(G.flagOn && G.flagOn(p)); }
      if (p.hp <= 0 || p.out) { s.dead = true; if (!p.out) killcam(p, now); return; }
      if (s.dead || s.life !== p.life || now - s.lastT > 500) { // 부활했거나, RPG를 들고 다른 봇처럼 움직이다 돌아옴
        const K = p.sk, { bc, probe } = s; s = p.b.sn = newState(p, now, K); s.fl = !!(G.flagOn && G.flagOn(p)); s.bc = bc; s.probe = probe; s.life = p.life; s.side = rnd() < 0.5 ? 1 : -1; p.b.patrol = null; p.b.route = null; recall(p, s, now); }
      s.t++; s.lastT = now;
      if (s.next && s.t >= s.nextAt) { // 마음먹은 것이 손에 닿음
        const a = s.act = s.next; s.next = null; s.cmd = a[1]; s.tid = s.slots[0] ? s.slots[0].id : 0; s.tid2 = s.slots[1] ? s.slots[1].id : 0;
        if (a[1] === LOOK.back) { if (s.relFor !== LOOK.back || now > s.relT) { s.relYaw = wrap(p.yaw + s.side * 2.9); s.relT = now + 700; s.side = -s.side; } } else if (a[1] === LOOK.bush) { const k = s.bs[0] ? s.bs[0].k : -1; if (k !== s.bk) { s.bk = k; s.box = k >= 0 ? boxIn(p, s, k, now) : 0; s.boh = 0.9 + rnd() * 0.4; } } else if (a[1] >= LOOK.l1) s.relYaw = wrap(p.yaw + TURN[a[1]]);
        s.relFor = a[1];
      }
      look(p, s, now, dt); hand(p, s, now, dt); walk(p, s, dt); trigger(p, s, now, dt);
      if (p.inv && p.inv.invis > 0 && !(p.invisUntil > now) && s.slots[0] && s.slots[0].on && rnd() < dt * 1.5) G.useItem(p, 'invis'); // 투명 물약: 상대를 보면 곧 씀
      if (net && s.t % EVERY === p.id % EVERY) { s.old = net.old; s.lite = net.lite; s.bare = net.bare; observe(p, now, buf, 0); if (s.fl) G.flag.think(p, now, buf); net(buf, out3, unsure(s, now)); decide(p, out3[0], out3[1], out3[2]); }
    }
    // 좀이 쑤심: 아무도 못 본 지 오래될수록(8초부터, 18초면 다) 기다리는 성격도 찾아 나섬. 숨어만 있는 상대 앞에서 서로 기다리기만 하지 않게
    function itch(s, now) { return clamp((now - s.seenAny - 8000) / 10000, 0, 1); }
    function mood(s, now) { return s.fl && s.gg > 2 ? s.gg - 3 : lerp(s.K.aggr, 1, itch(s, now)); } // 기다릴지(0) 찾아 나설지(1). 깃발 뺏기 머리는 스스로 고르기도 함 (3 기다림 · 4 찾아 나섬)
    function unsure(s, now) { if (s.fl && s.gg === 3) return s.K.waver; const e = s.slots[0]; return e && (e.on || now - e.at < 6000) ? s.K.waver : lerp(s.K.roam, 1, itch(s, now)); } // 지금 얼마나 망설일지
    const buf = new Float32Array(NOBS), out3 = [0, 0, 0];
    return { think, observe, decide, unsure, itch, hear, lurkAim, lurkYaw };
  }

  // ---------- 신경망 (snipenet.js의 숫자로) ----------
  function loadNet(N, heads = HEADS, sizes = [NOBS, NOBS2, NOBS1, NOBS0]) {
    const n0 = N && N.L && N.mean.length; if (!sizes.includes(n0)) return null;
    const L = N.L.map((l) => {
      const raw = typeof Buffer !== 'undefined' ? Uint8Array.from(Buffer.from(l.w, 'base64')) : Uint8Array.from(atob(l.w), (c) => c.charCodeAt(0)), w8 = new Int8Array(raw.buffer), w = new Float32Array(l.n * l.m);
      for (let i = 0; i < l.n; i++) for (let j = 0; j < l.m; j++) w[i * l.m + j] = w8[i * l.m + j] * l.s[i];
      return { n: l.n, m: l.m, w, b: Float32Array.from(l.b), y: new Float32Array(l.m) };
    });
    const mean = Float32Array.from(N.mean), inv = Float32Array.from(N.inv), x0 = new Float32Array(n0);
    const pick = (y, a, n, temp) => { let m = -1e9, sum = 0; for (let k = 0; k < n; k++) if (y[a + k] > m) m = y[a + k]; for (let k = 0; k < n; k++) sum += exp((y[a + k] - m) / temp); let r = Math.random() * sum; for (let k = 0; k < n; k++) { r -= exp((y[a + k] - m) / temp); if (r <= 0) return k; } return n - 1; };
    const run = (o, out, waver = 1) => {
      for (let k = 0; k < n0; k++) x0[k] = clamp((o[k] - mean[k]) * inv[k], -6, 6);
      let x = x0;
      for (let q = 0; q < L.length; q++) {
        const l = L[q], y = l.y, w = l.w, m = l.m; y.set(l.b);
        for (let i = 0; i < l.n; i++) { const v = x[i]; if (v === 0) continue; const a = i * m; for (let j = 0; j < m; j++) y[j] += v * w[a + j]; }
        if (q < L.length - 1) for (let j = 0; j < m; j++) if (y[j] < 0) y[j] = 0;
        x = y;
      }
      let a = 0; for (let h = 0; h < heads.length; h++) { out[h] = pick(x, a, heads[h], waver); a += heads[h]; }
    };
    run.old = n0 < NOBS1; run.lite = n0 < NOBS2; run.bare = n0 < NOBS; return run;
  }
  return { NOBS, HEADS, EVERY, LOOK, FOE_AT, HIDE_AT, HIDE, persona, create, loadNet };
});
