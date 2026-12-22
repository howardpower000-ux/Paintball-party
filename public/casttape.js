// 큰 화면 3D 중계의 '녹화 테이프'와 '명장면 고르기' (그림과 상관없는 계산만. 그리는 쪽은 caster.js)
//
// 서버가 보내는 소식을 받은 시각과 함께 잠깐(KEEP) 모아 둠. 중계는 이 테이프를 몇 초 늦게 틀어 주는 것이라서
//  · 앞으로 몇 초 동안 누가 누구를 잡는지 미리 알고 카메라를 보낼 수 있고
//  · 다시 보기는 테이프의 그 구간을 잘라 두었다가(slice) 다시 틀기만 하면 됨

export const KEEP = 26000;       // 테이프에 남겨 두는 길이 (ms)
export const CHAIN_MS = 5000;    // 같은 사람이 이 시간 안에 또 잡으면 '연속 킬'
const JUMP = 8;                  // 한 번에 이만큼(m) 넘게 옮겨졌으면 순간이동(부활) → 사이를 잇지 않음

const lerp = (a, b, k) => a + (b - a) * k;
const turn = (d) => d - Math.PI * 2 * Math.round(d / (Math.PI * 2)); // 가까운 쪽으로 도는 각도
// 시각 순서로 놓인 목록에서 t보다 늦지 않은 마지막 칸 (없으면 -1)
function lastAt(list, t, key) {
  let lo = 0, hi = list.length - 1, r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (list[m][key] <= t) { r = m; lo = m + 1; } else hi = m - 1; }
  return r;
}

export class Tape {
  constructor() { this.frames = []; this.events = []; this.tracks = new Map(); this.off = Infinity; this.lastW = 0; }

  // 서버 소식 한 통. 위치 소식(w)은 서버 시각을 내 시각으로 바꿔 적어서, 몰려서 도착해도 움직임이 고름
  push(m, now) {
    if (m.t !== 'w') { this.events.push({ t: now, m }); return; }
    const tm = typeof m.tm === 'number' ? m.tm : now;
    this.off = Math.min(this.off + Math.max(0, now - this.lastW) * 0.0003, now - tm);
    this.lastW = now;
    const t = tm + this.off, prev = this.frames[this.frames.length - 1];
    this.frames.push({ t, p: m.p, it: m.it || (prev ? prev.it : null), rg: m.rg || null, br: m.br, cf: m.cf, zn: m.zn, site: m.site });
    for (const a of m.p) {
      let b = this.tracks.get(a[0]);
      if (!b) this.tracks.set(a[0], b = []);
      const last = b[b.length - 1], st = t - (a[10] || 0);
      if (last && st <= last.t) continue; // 같은 위치가 두 번 실려 온 것
      const jump = last && Math.hypot(a[1] - last.x, a[2] - last.z) > JUMP;
      b.push({ t: st, x: a[1], z: a[2], y: a[11] || 0, yaw: a[3], pitch: a[4], seg: last ? last.seg + (jump ? 1 : 0) : 0 });
    }
  }

  trim(before) {
    const cut = (list, key) => { const i = lastAt(list, before, key); if (i > 60) list.splice(0, i); };
    cut(this.frames, 't'); cut(this.events, 't');
    for (const b of this.tracks.values()) cut(b, 't');
  }

  get start() { return this.frames.length ? this.frames[0].t : 0; }
  get end() { return this.frames.length ? this.frames[this.frames.length - 1].t : 0; }

  // t 때의 위치 소식 (없으면 첫 것)
  at(t) { return this.frames[Math.max(0, lastAt(this.frames, t, 't'))] || null; }
  row(id, t) { const f = this.at(t); return f ? f.p.find((a) => a[0] === id) || null : null; }

  // t 때 그 사람의 자리와 시선 (받은 위치 사이는 이어서)
  sample(id, t, out = {}) {
    const b = this.tracks.get(id);
    if (!b || !b.length) return null;
    const i = lastAt(b, t, 't'), a = b[Math.max(0, i)], c = b[Math.max(0, i) + 1];
    out.seg = a.seg;
    if (i < 0 || !c || c.seg !== a.seg) { out.x = a.x; out.z = a.z; out.y = a.y; out.yaw = a.yaw; out.pitch = a.pitch; return out; }
    const k = (t - a.t) / Math.max(1, c.t - a.t);
    out.x = lerp(a.x, c.x, k); out.z = lerp(a.z, c.z, k); out.y = lerp(a.y, c.y, k);
    out.yaw = a.yaw + turn(c.yaw - a.yaw) * k; out.pitch = lerp(a.pitch, c.pitch, k);
    return out;
  }

  // 앞뒤 half(ms)를 고르게 섞은 자리와 시선 → 앞날을 아니까 늦게 따라가지 않으면서 부드러움
  smooth(id, t, half, out = {}) {
    if (!this.sample(id, t, out)) return null;
    const seg = out.seg, yaw0 = out.yaw;
    let n = 0, x = 0, y = 0, z = 0, dy = 0, p = 0;
    for (let i = -3; i <= 3; i++) {
      const s = this.sample(id, t + half * i / 3, _s);
      if (s.seg !== seg) continue;
      n++; x += s.x; y += s.y; z += s.z; dy += turn(s.yaw - yaw0); p += s.pitch;
    }
    if (n) { out.x = x / n; out.y = y / n; out.z = z / n; out.yaw = yaw0 + dy / n; out.pitch = p / n; }
    return out;
  }

  // t0 ~ t1만 잘라 낸 새 테이프 (알맹이는 같이 쓰므로 가벼움)
  slice(t0, t1) {
    const s = new Tape();
    const part = (list) => list.slice(Math.max(0, lastAt(list, t0, 't')), lastAt(list, t1, 't') + 1);
    s.frames = part(this.frames);
    s.events = this.events.filter((e) => e.t >= t0 && e.t <= t1);
    for (const [id, b] of this.tracks) { const q = part(b); if (q.length) s.tracks.set(id, q); }
    return s;
  }
}
const _s = {};

// ---------- 무슨 일이 있었나 · 명장면 고르기 ----------
// acts: 쏨(fire) · 맞힘(hit) · 킬(kill) · 깃발(take · cap) · 빠짐(fall)을 시각과 함께. 카메라가 이걸 보고 갈 곳을 정함
export class Story {
  constructor(tape, info) {
    this.tape = tape; this.info = info; // info(id) → 서버가 준 플레이어 정보
    this.acts = []; this.open = []; this.clips = []; this.lastKill = null; this.lastCap = null; this.killedBy = new Map();
  }
  human(id) { const p = this.info(id); return !!p && !p.ai && !p.bot; }

  push(m, now) {
    const add = (k, by, to, more) => { const a = Object.assign({ t: now, k, by, to }, more); this.acts.push(a); return a; };
    if (m.t === 'fire') add('fire', m.id, null, { d: m.d, pid: m.pid });
    else if (m.t === 'shot' && m.k === 'rpg') {
      for (const [id, killed, tk, direct] of m.boom) {
        add('hit', m.id, id);
        if (killed) this.kill(add('kill', m.id, id, { w: 'rpg', pid: m.pid, e: m.e, tk: !!tk, direct: !!direct }));
      }
    } else if (m.t === 'shot') {
      if (m.sn) add('fire', m.id, null, { o: m.o });
      if (m.dmg) add('hit', m.id, m.hit);
      if (m.kill) this.kill(add('kill', m.id, m.hit, { w: m.sn ? 'snipe' : m.k, pid: m.pid, e: m.e, o: m.o, hs: !!m.hs, tk: !!m.tk }));
    } else if (m.t === 'flag') {
      if (m.ev === 'take') add('take', m.by, null, { team: m.team });
      else if (m.ev === 'cap') { const a = add('cap', m.by, null, { team: m.team }); this.lastCap = a; this.open.push({ kind: 'cap', by: m.by, kills: [], cap: a, last: now, score: 4.5 + (this.human(m.by) ? 1.5 : 0) }); }
    } else if (m.t === 'fall' || m.t === 'zonek') add('fall', m.id, null);
  }

  // 킬 하나의 '볼만함': 헤드샷 · 먼 거리 · 체력이 얼마 안 남았을 때 · 복수 · 깃발 든 사람 잡기 · 연속 킬
  kill(k) {
    const T = this.tape, a = T.sample(k.by, k.t), b = T.sample(k.to, k.t), row = T.row(k.by, k.t), f = T.at(k.t);
    k.dist = a && b ? Math.hypot(a.x - b.x, a.z - b.z) : 0;
    k.low = !!row && row[5] > 0 && row[5] <= 25;
    k.revenge = this.killedBy.get(k.by) === k.to;
    k.carrier = !!(f && f.cf && f.cf.some((q) => q[0] === 1 && q[3] === k.to));
    k.n = 1;
    this.killedBy.set(k.to, k.by);
    if (k.tk || k.by === k.to) return;
    k.score = 1 + (k.hs ? 1.2 : 0) + Math.min(2.2, Math.max(0, k.dist - 16) * 0.09) + (k.low ? 1 : 0) + (k.revenge ? 0.4 : 0) + (k.carrier ? 1.6 : 0) + (k.direct ? 0.9 : 0)
      + (this.human(k.by) ? 1.6 : 0) + (this.human(k.to) ? 0.5 : 0); // 방에 있는 사람이 나오는 장면을 먼저
    this.lastKill = k;
    const c = this.open.find((q) => q.kind === 'kill' && q.by === k.by && k.t - q.last < CHAIN_MS);
    if (c) { c.kills.push(k); c.last = k.t; k.n = c.kills.length; } else this.open.push({ kind: 'kill', by: k.by, kills: [k], last: k.t });
  }

  // 더 이어지지 않는 장면을 잘라 보관 (end = 판이 끝났으니 남은 것도 모두)
  settle(now, end) {
    this.open = this.open.filter((c) => {
      if (!end && now - c.last <= CHAIN_MS + 200) return true;
      const first = c.kills.length ? c.kills[0].t : c.last;
      c.t0 = c.kind === 'cap' ? c.last - 4200 : Math.max(first - 2200, c.last - 7500); c.t1 = c.last + 1700;
      if (c.kills.length) { c.kills = c.kills.filter((k) => k.t > c.t0 + 300); c.score = Math.max(...c.kills.map((k) => k.score)) + 2.2 * (c.kills.length - 1); }
      c.tape = this.tape.slice(c.t0 - 600, c.t1);
      this.clips.push(c);
      this.clips.sort((a, b) => b.score - a.score); this.clips.length = Math.min(this.clips.length, 6);
      return false;
    });
    this.tape.trim(now - KEEP);
    let i = 0; while (i < this.acts.length && this.acts[i].t < now - KEEP) i++;
    if (i > 100) this.acts.splice(0, i);
  }

  // 판이 끝난 순간(now)의 마지막 장면: 깃발 결승 득점이거나, 끝나기 직전의 킬
  final(now) {
    const c = this.lastCap, k = this.lastKill;
    if (c && now - c.t < 1500) return { kind: 'cap', by: c.by, kills: [], cap: c, last: c.t, t0: c.t - 4500, t1: c.t + 1600, tape: this.tape.slice(c.t - 5200, now) };
    if (k && now - k.t < 15000) return { kind: 'kill', by: k.by, kills: [k], last: k.t, t0: k.t - 2400, t1: k.t + 1500, tape: this.tape.slice(k.t - 5000, k.t + 1500) };
    return null;
  }
}
