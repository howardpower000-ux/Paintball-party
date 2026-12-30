// 사람 흉내와 봇 붙여 보기 (페인트볼): 봇끼리가 아니라 '사람처럼 하는 상대'에게 봇이 얼마나 센지 잼
//  봇끼리만 재면 속기 쉬움(봇은 화면이 안 늦고, 손도 안 떨림). 그래서 진짜 서버(server.js)에 가짜 폰을 붙임:
//   - 봇은 서버 위치보다 조금 늦게 보임 (와이파이 + 폰이 부드럽게 이어 그리는 시간) → 맞힘도 그 화면 기준으로 보고 (진짜 폰과 같음)
//   - 처음 보고 쏘기까지 반응 시간, 눈으로 따라가는 늦음, 손 떨림, 고개 돌리는 빠르기가 있음. 60도 화면(가로 약 100도) 밖은 못 봄
//   - 움직임 · 충돌 · 연사 · 탄환 속도는 폰 game.js와 같은 숫자
//
//  node tools/humancheck.js                      기본: 1:1 개인전, 여러 맵 × 여러 방식
//  node tools/humancheck.js ffa:yard dm:team     고른 것만 (모드 = ffa team dm ctf br, dm은 거점 끈 팀전)
//  LVL=doom       봇 난이도      BOTS=1  봇 수      WEAPON=normal|sniper|mg|rpg      SNIPE_SEC=3  저격전 쿨타임(초)
//  SKILL=pro      good(잘하는 사람) · pro(아주 잘하는 사람) · alien(사람이 아닌 수준, 한계 시험)
//  STYLE=rush,strafe,jig,corner,camp,nest,kite   노는 방식 (쉼표로 여럿. nest = 한 덤불에 계속 숨어 쏨. 배틀로얄은 hide = 끝까지 숨어 있기, 깃발은 flag = 깃발만 노리기도 있음)
//  SECS=120  GAMES=2  SEED=1  JOBS=4  SERVER=예전/server.js  BY=map|style  MATES=1(팀전에서 사람 편 봇 수)
//  POLICY=파일.js  노는 방식을 직접 짜서 붙이기: module.exports = (h, dt) => {…} (아래 STYLES와 같은 모양)
//
//  표: 킬 = 사람이 봇을 잡은 수, 데스 = 사람이 죽은 수, K/D = 킬/데스(낮을수록 봇이 셈), 사람% = 사람 명중률, 봇% = 봇 명중률, 이김 = 점수로 이긴 판
'use strict';
const fs = require('fs');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const { boot } = require('./botcheck.js');

const SKILLS = { // react: 보고 나서 쏘기까지(ms) · lag: 눈으로 따라가는 늦음(ms) · lead: 움직임을 미리 읽는 정도 · noise: 손 떨림(rad) · turn: 고개 돌리는 빠르기(rad/s) · gain: 조준을 끌어오는 빠르기
  good: { react: 260, lag: 150, lead: 0.75, noise: 0.02, turn: 9, gain: 10 },
  pro: { react: 190, lag: 110, lead: 0.9, noise: 0.01, turn: 15, gain: 15 },
  alien: { react: 120, lag: 60, lead: 1, noise: 0.004, turn: 30, gain: 28 },
};
const SPEED = 7, EYE = 1.6, HIT_R = 0.5625, HIT_H = 1.75, HEAD_Y = 1.2;
const CD = { basic: 0.192, mg: 0.07, snipe: 1.1, rpg: 0.85, pistol: 0.26 }, VEL = { basic: 165, mg: 132, rpg: 55, pistol: 165 };
const BR_GUN = { pistol: ['pistol', 12, 1.5], rifle: ['basic', 20, 1.8], sniper: ['snipe', 0, 0], mg: ['mg', 50, 2], rpg: ['rpg', 0, 0] }; // 배틀로얄: 든 총 → [종류, 탄창, 장전 초]
const FRAME = 1000 / 60;
const wrap = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const gauss = () => { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); };
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);

// ---------- 가짜 폰 ----------
class Human {
  constructor(S, ws, opt) {
    Object.assign(this, { S, ws, K: Object.assign({}, SKILLS[opt.skill] || SKILLS.pro, opt.K), up: opt.up, down: opt.down, interp: opt.interp, mem: {}, x: 0, z: 0, y: 0, vy: 0, yaw: 0, pitch: 0, alive: false, cd: 0, mag: 0, reload: 0, shots: [], out: [], snaps: [], lastPos: 0, nx: 0, ny: 0, pid: 1, seen: new Map(), sounds: [], fired: 0, hits: 0, bornAt: 0 });
    this.weapon = { normal: 'basic', mg: 'mg', sniper: 'snipe', rpg: 'rpg' }[opt.weapon];
    this.magSize = { mg: 50, rpg: 5 }[this.weapon] || 0; this.reloadSec = { mg: 2, rpg: 2.5 }[this.weapon] || 0;
    const inbox = this.inbox = [];
    ws.send = (d) => { if (!/"t":"(spawn|fire|shot)"/.test(d)) return; const a = JSON.parse(d); for (const m of Array.isArray(a) ? a : [a]) if (m.t === 'spawn' || m.t === 'fire' || m.t === 'shot') inbox.push([S.now() + this.down, m]); }; // (서버가 여러 소식을 [..]로 묶어 보내기도 함)
    this.fn = {}; for (const f of ['rayWorld', 'walkableAt', 'findPath', 'findCover', 'randomWalkPoint', 'onGround', 'floorY', 'bodyHit', 'inBushS', 'canSee', 'canReach']) this.fn[f] = S.ev(f); this.fn.bushBetween = S.ev("typeof bushBetween === 'function' ? bushBetween : () => false"); // (예전 server.js에는 없음)
    this.players = S.ev('players');
  }
  get now() { return this.S.now(); }
  start() {
    this.MAP = this.S.ev('MAP'); this.self = [...this.players.values()].find((p) => !p.bot);
    const C = 4, g = this.grid = new Map(); // 충돌용 칸
    const boxes = this.MAP.boxes.map((b) => ({ x0: b.x - b.sx / 2, x1: b.x + b.sx / 2, z0: b.z - b.sz / 2, z1: b.z + b.sz / 2, y0: b.y0 || 0, y1: (b.y0 || 0) + b.h }));
    for (const b of boxes) for (let i = Math.floor((b.x0 - 1) / C); i <= Math.floor((b.x1 + 1) / C); i++) for (let j = Math.floor((b.z0 - 1) / C); j <= Math.floor((b.z1 + 1) / C); j++) { const k = i * 1000 + j; if (!g.has(k)) g.set(k, []); g.get(k).push(b); }
    this.C = C; this.br = !!this.MAP.br; this.gun = null; this.snipeCd = this.br ? CD.snipe : (this.S.ev('settings').snipeMs || CD.snipe * 1000) / 1000; // (저격전 쿨타임은 서버 설정)
  }
  near(x, z) { return this.grid.get(Math.floor(x / this.C) * 1000 + Math.floor(z / this.C)) || []; }
  // 폰 collide()와 같은 규칙
  collide(x, z, y) {
    const r = this.MAP.playerR, hx = this.MAP.w / 2 - r, hz = this.MAP.d / 2 - r;
    for (let it = 0; it < 3; it++) {
      x = Math.max(-hx, Math.min(hx, x)); z = Math.max(-hz, Math.min(hz, z));
      for (const b of this.near(x, z)) {
        if (b.y0 >= y + 1.7 || b.y1 <= y + 0.45) continue;
        const cx = Math.max(b.x0, Math.min(b.x1, x)), cz = Math.max(b.z0, Math.min(b.z1, z)), dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        if (d2 > 1e-9) { const d = Math.sqrt(d2); x = cx + dx / d * r; z = cz + dz / d * r; }
        else { const l = x - b.x0, rt = b.x1 - x, t = z - b.z0, bt = b.z1 - z, m = Math.min(l, rt, t, bt); if (m === l) x = b.x0 - r; else if (m === rt) x = b.x1 + r; else if (m === t) z = b.z0 - r; else z = b.z1 + r; }
      }
    }
    return [x, z];
  }
  floorAt(x, z, y) { let best = 0; const r = this.MAP.playerR * 0.6; for (const b of this.near(x, z)) if (b.y1 <= y + 0.46 && b.y1 > best && x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) best = b.y1; return best; }
  // 서버가 박자마다 보내는 위치 소식을 모아 둠
  snap() { const now = this.now, m = new Map(); for (const p of this.players.values()) if (p !== this.self) m.set(p.id, [p.x, p.z, p.y || 0, p.hp, p.safeUntil > now, p.invisUntil > now, p.yaw, p.team]); this.snaps.push([now, m, this.self.hp, this.self.shield || 0]); if (this.snaps.length > 40) this.snaps.shift(); }
  // 지금 화면에 그려진 그 사람의 자리 (back: 그보다 더 전의 화면, ms)
  shown(id, back = 0) {
    const t = this.now - this.down - this.interp - back, s = this.snaps;
    let i = s.length - 1; while (i > 0 && s[i][0] > t) i--;
    const a = s[i], c = s[Math.min(i + 1, s.length - 1)]; if (!a) return null;
    const p = a[1].get(id), q = c[1].get(id); if (!p || !q) return null;
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 2) return { x: q[0], z: q[1], y: q[2], hp: q[3], safe: q[4], invis: q[5], yaw: q[6], team: q[7] };
    const f = c[0] > a[0] ? Math.max(0, Math.min(1, (t - a[0]) / (c[0] - a[0]))) : 1;
    return { x: p[0] + (q[0] - p[0]) * f, z: p[1] + (q[1] - p[1]) * f, y: p[2] + (q[2] - p[2]) * f, hp: q[3], safe: q[4], invis: q[5], yaw: q[6], team: q[7] };
  }
  get hp() { const t = this.now - this.down, s = this.snaps; for (let i = s.length - 1; i >= 0; i--) if (s[i][0] <= t) return s[i][2] + s[i][3]; return 100; }
  enemy(id) { const p = this.S.ev('findPlayer')(id); return p && p !== this.self && (!this.S.ev('teamish')() || p.team !== this.self.team); }
  say(m, extra = 0) { this.out.push([this.now + this.up + extra, m]); }
  // 눈에 보이는지: 몸 한가운데 · 머리 · 양 어깨 중 하나라도 (벽 뒤로 어깨만 나온 것도 보임)
  sees(o) {
    const dx = o.x - this.x, dz = o.z - this.z, d = Math.hypot(dx, dz) || 1;
    if (o.invis && true) return null;
    if (this.fn.inBushS(o.x, o.z, o.y) && d > 3.5) return null; // 덤불 속은 안 보임
    const px = -dz / d * 0.42, pz = dx / d * 0.42;
    for (const [ox, oz, h] of [[0, 0, 1.45], [0, 0, 0.95], [px, pz, 1.4], [-px, -pz, 1.4]]) {
      const e = [this.x, EYE + this.y, this.z], v = [o.x + ox - e[0], o.y + h - e[1], o.z + oz - e[2]], l = Math.hypot(...v);
      if (this.fn.rayWorld(e, v.map((k) => k / l), l, !this.MAP.br) >= l - 0.05 && !this.fn.bushBetween(e, o.x + ox, o.y + h, o.z + oz)) return [o.x + ox, o.y + h, o.z + oz];
    }
    return null;
  }
  // ---- 노는 방식(STYLES)이 쓰는 손 ----
  // 보이는 상대 중 가장 가까운 것 { id, o(화면 자리), d, since(보인 지 ms), at(보이는 곳) }
  target() { let best = null; for (const [id, s] of this.seen) if (!best || s.d < best.d) best = Object.assign({ id }, s); return best; }
  walk(gx, gz, gy = 0) { // 길 찾아 걷기 (0.5초마다 길을 다시 봄). 도착하면 true
    const m = this.mem, key = Math.round(gx) + ',' + Math.round(gz) + ',' + Math.round(gy);
    if (Math.hypot(gx - this.x, gz - this.z) < 0.7 && Math.abs(gy - this.y) < 1.5) { this.move(0, 0); return true; }
    if (m.pk !== key || this.now > m.pt) { m.pk = key; m.pt = this.now + 1500; m.path = this.fn.findPath(this.x, this.z, gx, gz, null, 0, this.y, gy) || []; }
    while (m.path.length && Math.hypot(m.path[0][0] - this.x, m.path[0][1] - this.z) < 0.45) m.path.shift();
    const w = m.path[0] || [gx, gz]; const dx = w[0] - this.x, dz = w[1] - this.z, l = Math.hypot(dx, dz) || 1;
    this.move(dx / l, dz / l); return false;
  }
  move(mx, mz) { this.mx = mx; this.mz = mz; }
  look(yaw, pitch = 0) { this.want = [yaw, pitch, 0]; }
  // 그 상대를 겨눔: 화면에 보이는 자리를 lag만큼 늦게 알아보고, 움직임을 읽어 앞을 겨눔. 돌려주는 값 = 지금 조준이 얼마나 빗나가 보이는지 (m)
  aim(t, part = 'head') {
    const K = this.K, a = this.shown(t.id, K.lag), b = this.shown(t.id, K.lag + 70); if (!a) return 9;
    let vx = 0, vz = 0; if (b) { vx = (a.x - b.x) / 0.07; vz = (a.z - b.z) / 0.07; }
    const d = Math.hypot(a.x - this.x, a.z - this.z) || 1, fl = VEL[this.weapon] ? d / VEL[this.weapon] : 0, T = (K.lag / 1000 + fl) * K.lead;
    let ax = a.x + vx * T, az = a.z + vz * T, ay = a.y + (part === 'head' ? 1.42 : part === 'feet' ? 0.1 : 0.95);
    if (t.at && Math.hypot(t.at[0] - t.o.x, t.at[2] - t.o.z) > 0.2) { ax += t.at[0] - t.o.x; az += t.at[2] - t.o.z; ay = t.at[1]; } else if (t.at && part === 'body' && t.at[1] - t.o.y > 1.2) ay = t.at[1];
    const dx = ax - this.x, dz = az - this.z, h = Math.hypot(dx, dz) || 1;
    this.want = [yawTo(dx, dz), Math.atan2(ay - EYE - this.y, h), 1];
    const e = Math.hypot(wrap(this.want[0] - this.yaw), this.want[1] - this.pitch);
    return Math.tan(Math.min(1.4, e)) * h;
  }
  trigger() { this.pull = true; }
  // ---- 화면 한 장 ----
  step(dt) {
    const S = this.S, now = this.now;
    while (this.inbox.length && this.inbox[0][0] <= now) {
      const m = this.inbox.shift()[1];
      if (m.t === 'spawn') { this.x = m.x; this.z = m.z; this.y = m.y || 0; this.vy = 0; this.yaw = m.yaw; this.pitch = 0; this.alive = true; this.mag = this.magSize; this.reload = 0; this.mem = {}; this.seen.clear(); this.bornAt = now; }
      if (m.t === 'fire' || (m.t === 'shot' && m.sn && m.id !== this.self.id)) { if (this.enemy(m.id)) { const o = this.shown(m.id); if (o) this.sounds.push({ x: o.x, z: o.z, y: o.y, t: now, id: m.id, shot: 1 }); } }
      if (m.t === 'shot' && m.id === this.self.id && m.dmg) this.hits++;
    }
    if (this.alive && this.hp <= 0 && now - this.bornAt > 400) { this.alive = false; }
    this.sounds = this.sounds.filter((s) => now - s.t < 1500);
    if (!this.alive) return;
    if (this.br && this.self.gun !== this.gun) { this.gun = this.self.gun; [this.weapon, this.magSize, this.reloadSec] = BR_GUN[this.gun] || BR_GUN.pistol; this.mag = this.magSize; this.reload = 0; }
    if (this.br && this.self.inv && this.self.inv.band > 0 && this.hp < 60 && !this.seen.size && now > (this.mem.bandT || 0)) { this.mem.bandT = now + 600; this.say({ t: 'use', k: 'band' }); }
    // 보이는 상대
    for (const p of this.players.values()) {
      if (p === this.self || !this.enemy(p.id)) continue;
      const o = this.shown(p.id); if (!o) continue;
      const d = Math.hypot(o.x - this.x, o.z - this.z);
      let at = null;
      if (o.hp > 0 && d < 90 && (Math.abs(wrap(yawTo(o.x - this.x, o.z - this.z) - this.yaw)) < 0.87 || d < 1.5)) at = this.sees(o);
      const s = this.seen.get(p.id);
      if (at) { if (s) { s.o = o; s.d = d; s.at = at; s.last = now; } else this.seen.set(p.id, { o, d, at, from: now, last: now }); } else if (s && now - s.last > 120) { this.lost = { x: s.o.x, z: s.o.z, y: s.o.y, t: now, id: p.id }; this.seen.delete(p.id); }
      if (o.hp > 0 && d < 14) { const q = this.shown(p.id, 60); if (q && Math.hypot(q.x - o.x, q.z - o.z) > 0.15) this.sounds.push({ x: o.x, z: o.z, y: o.y, t: now, id: p.id }); }
    }
    for (const s of this.seen.values()) s.since = now - s.from;
    this.mx = 0; this.mz = 0; this.pull = false; if (this.want) this.want[2] = 0;
    this.policy(this, dt);
    // 고개: 멀리 돌릴 땐 휙, 가까우면 부드럽게 끌어옴 + 손 떨림
    const K = this.K, k = Math.exp(-dt / 0.13), nz = K.noise * (this.weapon === 'snipe' ? 0.5 : 1) * Math.sqrt(1 - k * k);
    const ox = this.nx, oy = this.ny; this.nx = this.nx * k + gauss() * nz; this.ny = this.ny * k + gauss() * nz * 0.7;
    if (this.want) { const e = wrap(this.want[0] - (this.yaw - ox)), f = this.want[1] - (this.pitch - oy), g = 1 - Math.exp(-K.gain * dt), lim = K.turn * dt; this.yaw += Math.max(-lim, Math.min(lim, e * g)); this.pitch += Math.max(-lim, Math.min(lim, f * g)); }
    this.yaw += this.nx - ox; this.pitch = Math.max(-1.25, Math.min(1.25, this.pitch + this.ny - oy));
    // 걷기
    const l = Math.hypot(this.mx, this.mz);
    if (l > 0.05) {
      const s = SPEED * (this.S.ev('carrying')(this.self) ? 0.85 : 1) * dt / Math.max(1, l), [x, z] = this.collide(this.x + this.mx * s, this.z + this.mz * s, this.y);
      if (this.y > 0.05 || this.fn.onGround(x, z)) { this.x = x; this.z = z; } // (사람은 물에 빠지지 않게 조심함)
    }
    const f = this.floorAt(this.x, this.z, this.y);
    if (f >= this.y - 0.01) { this.y = f; this.vy = 0; } else { this.vy -= 22 * dt; this.y = Math.max(f, this.y + this.vy * dt); }
    // 쏘기
    this.cd -= dt; if (this.reload > 0 && (this.reload -= dt) <= 0) { this.reload = 0; this.mag = this.magSize; }
    if (this.pull && this.cd <= 0) this.fire();
    this.fly(dt);
    if (now - this.lastPos >= 31) { this.lastPos = now; const m = { t: 'pos', x: +this.x.toFixed(3), z: +this.z.toFixed(3), yaw: +this.yaw.toFixed(3), pitch: +this.pitch.toFixed(3) }; if (this.y > 0.01) m.y = +this.y.toFixed(2); this.say(m); }
  }
  cast(o, d, max) { // 화면에 보이는 상대 원기둥에 닿는지
    let best = max, hit = null, hy = 0; const a = d[0] * d[0] + d[2] * d[2];
    for (const p of this.players.values()) {
      if (p === this.self || !this.enemy(p.id)) continue; const q = this.shown(p.id); if (!q || q.hp <= 0) continue;
      if (this.MAP.floors && Math.abs(d[1]) > 0.2) { const r = this.S.ev('steepHit')(o, d, q.x, q.y, q.z, HIT_R, HIT_H); if (r && r.t < best) { best = r.t; hit = p.id; hy = r.y; } continue; }
      const fx = o[0] - q.x, fz = o[2] - q.z, b = fx * d[0] + fz * d[2], c = fx * fx + fz * fz - HIT_R * HIT_R, disc = b * b - a * c; if (disc < 0) continue;
      const t = (-b - Math.sqrt(disc)) / a; if (t <= 0 || t >= best) continue; const y = o[1] + d[1] * t - q.y; if (y < 0 || y > HIT_H) continue; best = t; hit = p.id; hy = y;
    }
    return { t: best, id: hit, head: hy >= HEAD_Y };
  }
  vt() { return Math.round(this.now - 1e12 - this.down - this.interp); }
  fire() {
    if (this.magSize) { if (this.reload > 0) return; if (this.mag <= 0) { this.reload = this.reloadSec; return; } this.mag--; if (this.mag <= 0) this.reload = this.reloadSec; }
    const cp = Math.cos(this.pitch), o = [this.x, EYE + this.y, this.z]; let d = [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
    this.fired++; this.cd = (this.weapon === 'snipe' ? this.snipeCd : CD[this.weapon]) + (this.cd > -FRAME / 1000 ? this.cd : 0);
    if (this.weapon === 'snipe') { const w = this.fn.rayWorld(o, d, 140, !this.MAP.br), h = this.cast(o, d, w); this.say({ t: 'shot', o, e: d.map((v, i) => o[i] + v * h.t), n: h.id ? null : [0, 1, 0], hit: h.id, hs: h.head, vt: h.id ? this.vt() : undefined }); return; }
    if (this.weapon === 'mg') { d = d.map((v) => v + (Math.random() - 0.5) * 0.028); const l = Math.hypot(...d); d = d.map((v) => v / l); }
    const pid = this.pid++; this.shots.push({ pid, p: o.slice(), d, left: this.fn.rayWorld(o, d, 140, !this.MAP.br) }); this.say({ t: 'fire', pid, k: this.weapon, o, d });
  }
  fly(dt) {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const b = this.shots[i], seg = Math.min(b.left, VEL[this.weapon] * dt), h = this.cast(b.p, b.d, seg);
      b.p = b.p.map((v, k) => v + b.d[k] * h.t); b.left -= h.t; if (!h.id && b.left > 1e-4) continue;
      const n = h.id ? null : b.d.map((v) => -v);
      if (this.weapon === 'rpg') {
        const hits = []; for (const p of this.players.values()) { if (p === this.self || !this.enemy(p.id) || p.id === h.id) continue; const q = this.shown(p.id); if (q && q.hp > 0 && Math.hypot(q.x - b.p[0], q.z - b.p[2]) <= 2.5 + HIT_R && b.p[1] - q.y > -1 && b.p[1] - q.y < HIT_H + 2.5 && this.S.ev('blastReach')(b.p, b.d, q)) hits.push(p.id); }
        this.say({ t: 'boom', pid: b.pid, e: b.p, n, direct: h.id, hits, vt: this.vt() });
      } else this.say({ t: 'hit', pid: b.pid, e: b.p, n, hit: h.id, hs: h.head, vt: h.id ? this.vt() : undefined });
      this.shots.splice(i, 1);
    }
  }
}

// ---------- 노는 방식 ----------
// 공통: 상대가 안 보일 때 돌아다니기 · 소리 난 쪽 보기, 보이면 겨누고 쏘기
function roam(h, speed = 1) {
  const m = h.mem;
  if (h.br) { // 배틀로얄: 총 줍기 → 붕대 · 보호막 → 다음 원 안쪽으로
    const z = h.S.ev('zone && zoneAt(Date.now())'), zx = z ? z.next.x : 0, zz = z ? z.next.z : 0, zr = z ? z.next.r : 60;
    if (!m.goal || h.now > m.goalT) {
      const w = h.self.inv, list = h.S.ev('items').filter((q) => !(q.y > 0.5) && Math.hypot(q.x - h.x, q.z - h.z) < 60 && (!z || Math.hypot(q.x - z.cx, q.z - z.cz) < z.r - 2) && (h.S.ev('WEAPON_ITEM')[q.kind] ? h.gun === 'pistol' : q.kind === 'band' ? w && w.band < 2 : q.kind === 'shield' ? (h.self.shield || 0) <= 0 : false));
      list.sort((a, c) => Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(c.x - h.x, c.z - h.z));
      m.goal = list.length ? [list[0].x, list[0].z, 0] : h.fn.randomWalkPoint(zx, zz, Math.max(3, zr * 0.6)); m.goalT = h.now + (list.length ? 6000 : 9000);
    }
  }
  if (!m.goal || h.now > m.goalT) { m.goal = h.fn.randomWalkPoint(0, 0, Math.min(h.MAP.w, h.MAP.d) * 0.45); m.goalT = h.now + 9000; }
  if (h.walk(m.goal[0], m.goal[1], m.goal[2] || 0)) m.goal = null;
  const s = h.sounds[h.sounds.length - 1], q = s || (h.lost && h.now - h.lost.t < 2500 ? h.lost : null);
  if (q) h.look(yawTo(q.x - h.x, q.z - h.z), Math.atan2((q.y || 0) - h.y, Math.max(3, Math.hypot(q.x - h.x, q.z - h.z)))); else if (h.mx || h.mz) h.look(yawTo(h.mx, h.mz));
}
function shootAt(h, t, part) {
  const miss = h.aim(t, part || (h.weapon === 'rpg' ? (t.d > 4 && t.d < 16 ? 'feet' : 'body') : 'head')), tol = h.weapon === 'snipe' ? 0.45 : h.weapon === 'rpg' ? 1.2 : 0.9;
  if (t.since >= h.K.react && miss < tol && !t.o.safe) h.trigger();
}
function sway(h, t, lo, hi, push = 0) { // 좌우로 흔들기 (lo~hi ms마다 방향 바꿈), push: 다가가기(+) · 물러나기(-)
  const m = h.mem, dx = (t.o.x - h.x) / (t.d || 1), dz = (t.o.z - h.z) / (t.d || 1);
  if (!m.swayT || h.now > m.swayT) { m.swayT = h.now + lo + Math.random() * (hi - lo); m.sway = -(m.sway || (Math.random() < 0.5 ? 1 : -1)); }
  h.move(-dz * m.sway + dx * push, dx * m.sway + dz * push);
}
const STYLES = {
  rush(h) { const t = h.target(); if (!t) return roam(h); shootAt(h, t); sway(h, t, 350, 900, t.d > 6 ? 0.8 : 0); },              // 보이면 달려들며 쏨
  strafe(h) { const t = h.target(); if (!t) return roam(h); shootAt(h, t); sway(h, t, 250, 650, t.d < 8 ? -0.4 : 0); },            // 거리 두고 좌우로
  jig(h) { const t = h.target(); if (!t) return roam(h); shootAt(h, t); sway(h, t, 110, 260); },                                  // 아주 빠르게 좌우로
  corner(h) { // 모서리에서 나왔다 숨었다
    const m = h.mem, t = h.target();
    if (t && !(m.cov && h.now < m.covT)) { const g = h.fn.findCover({ x: h.x, z: h.z, y: h.y }, t.o.x, t.o.z, 6, t.o.y); m.cov = g; m.covT = h.now + 6000; m.pop = g ? [h.x, h.z, h.y] : null; m.phase = 0; m.phT = h.now + 450; }
    if (m.cov && h.now < m.covT) {
      if (h.now > m.phT) { m.phase ^= 1; m.phT = h.now + (m.phase ? 350 + Math.random() * 400 : 380 + Math.random() * 250); }
      const g = m.phase ? m.cov : m.pop; h.walk(g[0], g[1], g[2] || 0);
      if (t) shootAt(h, t); else if (h.lost) h.look(yawTo(h.lost.x - h.x, h.lost.z - h.z));
      return;
    }
    if (t) { shootAt(h, t); sway(h, t, 250, 600); } else roam(h);
  },
  camp(h) { // 구석에 등을 대고, 트인 쪽을 미리 겨누고 기다림
    const m = h.mem;
    if (h.br) { const z = h.S.ev('zone && zoneAt(Date.now())'); if (h.gun === 'pistol' && h.now - h.bornAt < 25000 && !m.spot) { const t = h.target(); if (t) shootAt(h, t); return roam(h); } if (m.spot && z && Math.hypot(m.spot[0] - z.next.x, m.spot[1] - z.next.z) > z.next.r) m.spot = null; if (!m.spot && z) m.spot = h.fn.randomWalkPoint(z.next.x, z.next.z, Math.max(2, z.next.r * 0.7)); m.yaw = m.yaw || 0; }
    if (!m.spot) { let bs = -1e9; for (let k = 0; k < 60; k++) { const q = h.fn.randomWalkPoint(0, 0, Math.max(h.MAP.w, h.MAP.d) * 0.5); let w = 0, far = 0, yaw = 0; for (let a = 0; a < 12; a++) { const l = h.fn.rayWorld([q[0], 1.2 + (q[2] || 0), q[1]], [-Math.sin(a * 0.5236), 0, -Math.cos(a * 0.5236)], 30); if (l < 2.5) w++; if (l > far) { far = l; yaw = a * 0.5236; } } const s = w + (h.fn.inBushS(q[0], q[1], q[2] || 0) ? 5 : 0) - Math.hypot(q[0] - h.x, q[1] - h.z) * 0.08; if (s > bs) { bs = s; m.spot = q; m.yaw = yaw; } } }
    const t = h.target(), there = h.walk(m.spot[0], m.spot[1], m.spot[2] || 0);
    if (t) { shootAt(h, t); if (there && h.hp < 60) sway(h, t, 200, 500); return; }
    const s = h.sounds[h.sounds.length - 1]; if (s) h.look(yawTo(s.x - h.x, s.z - h.z)); else if (there) h.look(m.yaw); else h.look(yawTo(h.mx, h.mz));
  },
  nest(h) { // 한 덤불에 계속 숨어서 쏨: 판 내내 같은 덤불이고, 죽으면 그 덤불로 되돌아감
    if (h.br) return STYLES.camp(h);
    const B = h.MAP.bushes || [], m = h.mem, t = h.target();
    if (!h.nest) { let bs = -1e9; h.nestSway = Math.random() < 0.5; /* 반은 덤불 안에서도 좌우로 흔들며 쏨 */ for (const b of B) { if (!h.fn.inBushS(b.x, b.z, 0)) continue; let s = Math.random() * 20; for (let a = 0; a < 12; a++) s += Math.min(25, h.fn.rayWorld([b.x, 1.4, b.z], [-Math.sin(a * 0.5236), 0, -Math.cos(a * 0.5236)], 25)) / 4; if (s > bs) { bs = s; h.nest = [b.x, b.z]; } } if (!h.nest) return STYLES.camp(h); }
    const [x, z] = h.nest, there = h.walk(x, z, 0) || h.fn.inBushS(h.x, h.z, h.y) && Math.hypot(x - h.x, z - h.z) < 1;
    if (t) { shootAt(h, t); if (there ? h.nestSway : t.d < 25) sway(h, t, 200, 500); return; }
    const s = h.sounds[h.sounds.length - 1]; if (s) h.look(yawTo(s.x - h.x, s.z - h.z)); else if (!there) h.look(yawTo(h.mx, h.mz)); else if (h.now > (m.scan || 0)) { m.scan = h.now + 900 + Math.random() * 1600; h.look((m.sy = (m.sy === undefined ? yawTo(-h.x, -h.z) : m.sy + (Math.random() - 0.5) * 2.4))); }
  },
  flag(h) { // 깃발만 노림: 집으러 뛰고, 들면 집으로 뜀. 가는 길에 보이면 쏨
    const c = h.S.ev('ctf'), t = h.target(); if (!c) return roam(h);
    const mine = c.flags[h.self.team], f = c.flags[h.self.team === 'blue' ? 'red' : 'blue'], got = f.holder === h.self.id;
    const g = got ? [mine.bx, mine.bz, mine.by || 0] : mine.state === 'dropped' && Math.hypot(mine.x - h.x, mine.z - h.z) < 25 ? [mine.x, mine.z, mine.y || 0] : [f.x, f.z, f.y || 0];
    h.walk(g[0], g[1], g[2]);
    if (t) { shootAt(h, t); if (!got && t.d < 25) { const mx = h.mx, mz = h.mz; sway(h, t, 250, 650); h.move(h.mx + mx * 0.8, h.mz + mz * 0.8); } }
    else { const s = h.sounds[h.sounds.length - 1]; if (s && !got) h.look(yawTo(s.x - h.x, s.z - h.z)); else h.look(yawTo(h.mx, h.mz)); }
  },
  hide(h) { // 배틀로얄: 싸움을 피해 다음 원 안의 외진 자리에 숨어 있다가 마지막에만 싸움
    const m = h.mem, t = h.target(), left = h.S.ev('brAliveN');
    if (h.gun === 'pistol' && !m.spot && h.now - h.bornAt < 25000) { if (t) shootAt(h, t); return roam(h); }
    const z = h.S.ev('zone && zoneAt(Date.now())'), zx = z ? z.next.x : 0, zz = z ? z.next.z : 0, zr = z ? z.next.r : 60;
    if (!m.spot || Math.hypot(m.spot[0] - zx, m.spot[1] - zz) > zr * 0.95) { let bs = -1e9; for (let k = 0; k < 40; k++) { const q = h.fn.randomWalkPoint(zx, zz, Math.max(3, zr * 0.9)); let w = 0; for (let a = 0; a < 12; a++) if (h.fn.rayWorld([q[0], 1.2, q[1]], [-Math.sin(a * 0.5236), 0, -Math.cos(a * 0.5236)], 30) < 3) w++; const s = w + (h.fn.inBushS(q[0], q[1], 0) ? 6 : 0) - Math.hypot(q[0] - h.x, q[1] - h.z) * 0.05; if (s > bs) { bs = s; m.spot = q; } } }
    const there = h.walk(m.spot[0], m.spot[1], 0);
    if (t && (left <= 2 || t.d < 12 || h.hp < 100)) { shootAt(h, t); if (there) sway(h, t, 250, 600); return; }
    const s = h.sounds[h.sounds.length - 1]; if (s) h.look(yawTo(s.x - h.x, s.z - h.z)); else if (!there) h.look(yawTo(h.mx, h.mz));
  },
  kite(h) { // 뒤로 빼면서 쏘고, 다치면 달아나 회복
    const t = h.target(), m = h.mem;
    if (h.hp < 50 && (!m.fleeT || h.now > m.fleeT)) { const q = t ? t.o : h.lost || { x: 0, z: 0 }; let bs = -1; for (let k = 0; k < 20; k++) { const g = h.fn.randomWalkPoint(0, 0, Math.max(h.MAP.w, h.MAP.d) * 0.5), s = Math.hypot(g[0] - q.x, g[1] - q.z); if (s > bs) { bs = s; m.flee = g; } } m.fleeT = h.now + 5000; }
    if (m.flee && h.now < m.fleeT && h.hp < 90) { h.walk(m.flee[0], m.flee[1], m.flee[2] || 0); if (t && t.d < 14) shootAt(h, t); else h.look(yawTo(h.mx, h.mz)); return; }
    if (!t) return roam(h); shootAt(h, t); sway(h, t, 250, 600, t.d < 22 ? -0.9 : 0);
  },
};

// ---------- 한 판 ----------
function play(job) {
  const { file, mode, map, lvl, bots, mates, weapon, secs, seed, skill, style, K } = job, md = mode === 'dm' ? 'team' : mode;
  const S = boot(file, { seed, env: { ROUND_SEC: String(secs), CTF_SEC: String(secs), SNIPE_SEC: process.env.SNIPE_SEC } });
  if (process.env.SK) { const L = S.ev('BOT_LEVELS')[lvl]; L.sk = L.skN = process.env.SK.split(',').map(Number); } // SK=-0.4,-0.1  AI 봇의 솜씨 범위를 바꿔 보기
  const N = { sniper: 'SNIPE_NET', normal: 'RIFLE_NET' }[weapon]; if (N && (S.ev('BOT_LEVELS')[lvl] || {}).nn && !S.ev(`typeof ${N} === 'undefined' ? '예전' : ${N}`)) throw new Error('신경망을 못 읽음 (저격 public/snipenet.js 또는 NET= · 일반 총 public/riflenet.js 또는 RIFLE=)'); // ('예전' = 일반 총을 못 쏘던 때의 server.js: 비슷한 기존 봇이 대신함)
  if (skill && !SKILLS[skill]) throw new Error('없는 솜씨: ' + skill);
  const host = S.sock(); host.got.push = () => 0; host.say({ t: 'host' }); host.say({ t: 'mode', mode: md }); if (map) host.say({ t: 'map', map }); host.say({ t: 'weapon', w: weapon });
  if (mode === 'dm') host.say({ t: 'set', k: 'site', v: false });
  for (const k of ['target', 'killTarget']) host.say({ t: 'set', k, v: 20000 }); host.say({ t: 'set', k: 'ctfTarget', v: 20 });
  const ws = S.sock(); ws.say({ t: 'join', key: 'humancheck-1', name: '사람' });
  host.say({ t: 'bot', op: 'level', level: lvl });
  const me = [...S.ev('players').values()].find((p) => !p.bot); me.team = 'blue';
  for (let i = 0; i < bots; i++) host.say({ t: 'bot', op: 'add', team: 'red' });
  for (let i = 0; i < mates; i++) host.say({ t: 'bot', op: 'add', team: 'blue' });
  const h = new Human(S, ws, { skill, weapon, K, up: job.up, down: job.down, interp: job.interp });
  h.policy = job.policy ? require(path.resolve(job.policy)) : STYLES[style];
  host.say({ t: 'start' }); h.start();
  const R = { mode, map: S.ev('mapKey()'), style, k: 0, d: 0, bs: 0, bh: 0, first: 0, falls: 0 };
  const shot = new Map(), end = S.now() + secs * 1000 - 50; let tk = -1; const B = [...S.ev('players').values()].filter((p) => p.ai && (md === 'ffa' || p.team !== me.team));
  let hpv = 100, dmg = 0;
  if (job.trace) job.trace(S, h, B);
  while (S.now() < end && S.ev('phase') === 'game' && !me.out) {
    const next = S.now() + FRAME;
    while (h.out.length && h.out[0][0] <= next) { const [at, m] = h.out.shift(); if (at > S.now()) S.run(at - S.now(), () => h.snap()); ws.say(m); }
    if (next > S.now()) S.run(next - S.now(), () => h.snap());
    h.step(FRAME / 1000);
    if (h.onFrame) h.onFrame(h);
    for (const p of B) if (p.lastShot && p.lastShot !== shot.get(p)) { shot.set(p, p.lastShot); R.bs++; }
    const hv = me.hp + (me.shield || 0); if (hv < hpv) R.bh++; hpv = hv;
  }
  R.k = me.kills; R.d = me.deaths; R.fired = h.fired; R.hits = h.hits;
  if (md === 'br') { R.place = me.place || S.ev('brAliveN'); R.score = [me.place === 1 || (!me.out && S.ev('brAliveN') <= 1) ? 1 : 0, 0.5]; R.d = me.out ? 1 : 0; }
  else if (md === 'ctf') { const c = S.ev('ctf && ctf.score') || { blue: 0, red: 0 }; R.score = [c.blue, c.red]; if (c.blue === c.red) { R.win = me.kills > me.deaths ? 1 : me.kills < me.deaths ? 0 : 0.5; } } else if (md === 'team') { const c = S.ev('teamScore'); R.score = [c.blue, c.red]; } else R.score = [me.score, Math.max(...B.map((p) => p.score))];
  if (R.win === undefined) R.win = R.score[0] > R.score[1] ? 1 : R.score[0] < R.score[1] ? 0 : 0.5;
  return R;
}

if (!isMainThread && workerData && workerData.humancheck) parentPort.on('message', (job) => { try { parentPort.postMessage({ id: job.id, r: play(job) }); } catch (e) { parentPort.postMessage({ id: job.id, err: e.stack }); } });
else if (require.main === module) main();
module.exports = { play, Human, STYLES, SKILLS, roam, shootAt, sway, yawTo, wrap };

async function main() {
  const env = process.env, file = path.resolve(env.SERVER || path.join(__dirname, '..', 'server.js'));
  const maps = JSON.parse(fs.readFileSync(path.join(path.dirname(file), 'public', 'maps.json'), 'utf8')), combos = [];
  for (const w of process.argv.slice(2).length ? process.argv.slice(2) : ['ffa']) {
    const [mode, id] = w.split(':'), ok = Object.keys(maps).filter((k) => !!maps[k].br === (mode === 'br') && !maps[k].train && (mode === 'br' || (mode === 'ffa' ? maps[k].spawns.all : mode === 'ctf' ? maps[k].spawns.blue : maps[k].site)));
    for (const k of id ? [id] : ok) combos.push({ mode, map: k });
  }
  const styles = env.POLICY ? ['정책'] : (env.STYLE || Object.keys(STYLES).filter((k) => k !== 'hide' && k !== 'flag').join(',')).split(','), jobs = [];
  for (const c of combos) for (const style of styles) for (let g = 0; g < Number(env.GAMES || 2); g++) jobs.push({ id: jobs.length, ...c, file, style, policy: env.POLICY || null, lvl: env.LVL || 'doom', bots: Number(env.BOTS || 1), mates: Number(env.MATES || 0), weapon: env.WEAPON || 'normal', secs: Number(env.SECS || 120), skill: env.SKILL || 'pro', K: env.K ? JSON.parse(env.K) : {}, seed: Number(env.SEED || 1) * 1000 + g + 1, up: Number(env.UP || 6), down: Number(env.DOWN || 6), interp: Number(env.INTERP || 40) });
  const out = []; let errs = 0;
  await new Promise((res) => { let next = 0, done = 0; for (let i = 0; i < Math.min(jobs.length, Number(env.JOBS || 4)); i++) { const w = new Worker(__filename, { workerData: { humancheck: 1 } }), give = () => { if (next < jobs.length) w.postMessage(jobs[next++]); else w.terminate(); }; w.on('message', (m) => { if (m.err) { if (!errs++) console.error(m.err); } else out[m.id] = m.r; if (++done === jobs.length) res(); give(); }); give(); } });
  if (errs) { console.error('오류 난 판', errs); process.exitCode = 1; if (errs === jobs.length) return; }
  const rs = out.filter(Boolean), by = env.BY || (combos.length > 1 && styles.length > 1 ? 'both' : combos.length > 1 ? 'map' : 'style'), rows = {};
  const add = (key, r) => { const o = rows[key] || (rows[key] = { n: 0, 킬: 0, 데스: 0, f: 0, h: 0, bs: 0, bh: 0, w: 0, p: 0, s: [0, 0] }); o.n++; o.킬 += r.k; o.데스 += r.d; o.f += r.fired; o.h += r.hits; o.bs += r.bs; o.bh += r.bh; o.w += r.win; o.p += r.place || 0; o.s[0] += r.score[0]; o.s[1] += r.score[1]; };
  for (const r of rs) { if (by !== 'style') add(r.mode + ':' + r.map, r); if (by !== 'map') add(r.style, r); add('모두', r); }
  const all = rows['모두']; delete rows['모두']; rows['모두'] = all;
  const T = {}; for (const [k, o] of Object.entries(rows)) T[k] = { 판: o.n, 킬: o.킬, 데스: o.데스, 'K/D': +(o.킬 / Math.max(1, o.데스)).toFixed(3), '사람%': +(100 * o.h / Math.max(1, o.f)).toFixed(1), '봇%': +(100 * o.bh / Math.max(1, o.bs)).toFixed(1), 이김: +(o.w / o.n).toFixed(2), ...(o.p ? { 등수: +(o.p / o.n).toFixed(1) } : null), 점수: (o.s[0] / o.n).toFixed(1) + ':' + (o.s[1] / o.n).toFixed(1) };
  console.table(T);
}
