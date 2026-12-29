// 거점 팀전 학습장: 진짜 규칙의 거점 있는 팀전을 처음부터 끝까지 치르며 '작전'(맡을 일 · 걸음새, public/sitebrain.js)을 배움. 싸우는 법은 이미 배운 신경망(public/snipenet.js) 그대로
//   flagenv.js의 틀을 그대로 쓰고 판 · 상 · 본보기만 거점 것으로 바꿈.   python3 tools/ai/flagtrain.py 저장폴더 --env siteenv.js …
'use strict';
const path = require('path'), E = require('./env.js'), F = require('./flagenv.js'), Site = require('../../public/sitebrain.js'), { Brain, clock, HC } = E, { wpick, met } = F, G = Site.GOAL, GAIT = Site.GAIT, MAPS = E.MAPS;
// 상: 점수(킬 100점 · 거점 1초에 25점)를 상대보다 얼마나 더 얻었는지를 한 편이 다 같이 받음 (100점 = 1). 그 점수를 딴 봇은 own만큼 더, 나머지는 그 절반씩 덜 · 죽은 봇도 own만큼 덜 · win 이김
const SW = { win: 4, own: 0.5, kill: 0, die: 0 };
const pick = (l) => l[Math.floor(Math.random() * l.length)], u = (a, b) => a + (b - a) * Math.random();

// 폰을 든 사람들: 한 목숨마다 거점에 들어가 싸우기 · 거점 둘레에서 지켜보기 · 그냥 싸우기 가운데 하나
const fights = ['rush', 'strafe', 'jig', 'corner'];
function human(h, dt) {
  const m = h.mem, s = h.MAP.site; if (!m.job) { m.job = wpick([['in', 5], ['watch', 2.5], ['fight', 2.5]]); m.fight = pick(fights); } if (m.job === 'fight') return HC.STYLES[m.fight](h, dt);
  const t = h.target(), cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2, y = s.y || 0;
  if (!m.post || h.now > m.postT) { m.postT = h.now + u(3000, 9000); m.post = m.job === 'in' ? [u(s.x0 + 0.5, s.x1 - 0.5), u(s.z0 + 0.5, s.z1 - 0.5), y] : h.fn.randomWalkPoint(cx, cz, 16, y); }
  const there = h.walk(m.post[0], m.post[1], m.post[2] || 0); if (t) { HC.shootAt(h, t); if (there || t.d < 14 || Math.random() < 0.02) HC.sway(h, t, 200, 600); return; }
  const q = h.sounds[h.sounds.length - 1]; if (q) h.look(HC.yawTo(q.x - h.x, q.z - h.z)); else if (h.mx || h.mz) h.look(HC.yawTo(h.mx, h.mz)); else { if (h.now > (m.scan || 0)) { m.scan = h.now + u(700, 1800); m.sy = m.job === 'in' ? u(-3.14, 3.14) : HC.yawTo(cx - h.x, cz - h.z) + u(-1.2, 1.2); } h.look(m.sy); }
}

class World extends F.World {
  get B() { return Site; }
  constructor(l, o) {
    super(l, { ...o, maps: ['team'], mapW: null, net: o.net || path.join(__dirname, '..', '..', 'public', 'snipenet.js') }); this.o = o; this.W = { ...SW, ...o.W }; this.mode = 'team';
    this.cfg = this.ev('((map, ms, target) => { mode = "team"; weapon = __GUN__; mapSel.team = map; settings.site = true; settings.target = target; settings.rpg = false; settings.snipeMs = ms; botLevel = "normal"; aiExt = true; for (const k of [...players.keys()]) players.delete(k); phase = "lobby"; })'.replace('__GUN__', JSON.stringify(o.gun || 'sniper'))); // 옵션 gun: "normal"이면 일반 총으로 (net에 일반 총 싸움 신경망을 줄 것)
    this.init = this.ev('((a, b) => { teamScore.blue = a; teamScore.red = b; })'); this.peek = this.ev('(() => ({ phase, teamScore, winner }))'); this.flagger = this.ev('siter'); this.inSite = this.ev('inSite'); this.late = () => {};
    this.maps = Object.keys(MAPS).filter((id) => MAPS[id].site && (!o.maps || o.maps.includes(id)) && this.supports(id, 'team')).flatMap((id) => Array((o.mapW && o.mapW[id]) || 1).fill(id));
  }
  reset(first) {
    const o = this.o; this.air.length = 0; this.map = o.deck ? this.maps[(this.at = (this.at === undefined ? Math.floor(Math.random() * this.maps.length) : this.at + 1)) % this.maps.length] : pick(this.maps);
    this.ms = Math.random() < 0.85 ? 1100 : Math.round(400 * Math.exp(Math.random() * 2.2)); const target = o.target || pick([1000, 1500, 2000, 2000, 2000, 3000]); this.cfg(this.map, this.ms, target);
    const [kind, l] = this.S ? this.foes() : ['self', '자신'], list = [], side = Math.random() < 0.5 ? ['blue', 'red'] : ['red', 'blue']; this.kind = l === '예전' || kind === 'past' ? kind : l; this.side = side[0];
    for (let k = 0; k < this.L; k++) list.push([this.S ? side[0] : side[k % 2], null]); if (this.S) { const mk = this.M && this.foes(); for (let k = 0; k < this.M; k++) list.push([side[0], mk]); for (let k = 0; k < this.S; k++) list.push([side[1], [kind, l]]); }
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    this.a = []; this.bots = [];
    for (const [team, k] of list) {
      const p = this.addAiBot(team, k && k[0] === 'bot' ? k[1] : 'ai3'); p.flagExt = !k && !this.oldWay || !!k && k[0] === 'past';
      if (!k) this.a.push({ p, k: 0, d: 0, still: 0, net: this.net }); else this.bots.push({ p, kind: k[0], l: '사람:달려들기', real: k[0] === 'human', d: 0, net: k[0] === 'past' || k[0] === 'old' ? this.net : null, fnet: k[0] === 'past' ? F.flagNet(k[1], Site) : null });
    }
    for (const b of this.bots) if (b.real) { E.sit(b, this); b.h.policy = human; }
    this.startGame(); for (const b of this.bots) if (b.real) { b.h.start(); b.h.self = b.p; }
    for (const q of this.a) q.p.sk = Brain.persona(o.skill !== undefined ? o.skill : Math.random() < 0.85 ? u(0.85, 1) : u(0, 0.85), Math.random()); for (const b of this.bots) if (b.net) b.p.sk = Brain.persona(u(0.85, 1), Math.random());
    if (!o.even && (first || Math.random() < 0.4)) { const f = () => Math.floor(Math.random() * target * 0.9 / 25) * 25; this.init(f(), f()); }
    for (const q of [...this.a, ...this.bots]) if (!q.real) this.snipe.think(q.p, clock.now, 0.033, null);
    this.c = { score: this.peek().teamScore }; this.sc = { ...this.c.score }; this.mem();
  }
  mem() { this.last = [...this.players.values()].map((p) => [p, p.score, p.deaths]); }
  teach(q) { // 걸음마 때 보고 따라 하는 본보기 → [맡을 일, 걸음새]. 가끔은 아무거나
    const p = q.p; if (q.life !== p.life) { q.life = p.life; q.job = wpick(this.o.teach || [[[G.in, GAIT.slow], 3], [[G.in, GAIT.wait], 3], [[G.near, GAIT.wait], 2], [[G.near, GAIT.slow], 1], [[G.hunt, GAIT.slow], 2], [[G.inL, GAIT.slow], 0.5], [[G.inR, GAIT.slow], 0.5], [[G.cut, GAIT.wait], 0.5]]); }
    if (Math.random() < 0.1) return [Math.floor(Math.random() * Site.GOALS), Math.floor(Math.random() * Site.GAITS)]; let foes = 0; for (const t of this.players.values()) if (t.team !== p.team && t.hp > 0) foes++; if (!foes) return [G.in, GAIT.rush];
    if ((p.shield || 0) <= 0 && this.items().some((i) => i.kind === 'shield' && Math.hypot(i.x - p.x, i.z - p.z) < 9)) return [G.item, GAIT.slow]; return q.job;
  }
}

const SHOW = ['us', 'them', 'site', 'sited'], STAT = ['steps', 'alive', 'kills', 'deaths', 'speed', 'still', 'games', 'pick', 'secs', 'in', ...SHOW].concat(Array.from({ length: Site.GOALS }, (_, k) => 'g' + k), Array.from({ length: Site.GAITS }, (_, k) => 'w' + k));
class Fleet extends F.Fleet {
  get B() { return Site; } get STAT() { return STAT; } make(l, o) { return new World(l, o); }
  before() { return null; }
  team(w) { // 0.1초 동안 딴 점수 → 편 상 (w.R)과 그 점수를 딴 · 죽은 봇의 몫 (w.extra). 편으로는 0이 되게 나눔
    const W = w.W, S = this.stat, c = w.c, mate = (p, v) => { for (const q of w.a) if (q.p.team === p.team) w.extra.set(q.p, (w.extra.get(q.p) || 0) + (q.p === p ? v : -v / 2)); };
    for (const t of ['blue', 'red']) { const n = c.score[t] - w.sc[t]; w.sc[t] = c.score[t]; w.R[t] += n / 100; if (!w.S || t === w.side) S.us += n; if (!w.S || t !== w.side) S.them += n; if (w.S && n) this.tally('점' + w.kind, t === w.side ? n / 100 : 0, t === w.side ? 0 : n / 100); }
    for (const l of w.last) { const [p, s, d] = l, n = p.score - s, m = p.deaths - d; if (n || m) { mate(p, W.own * (n / 100 - m)); if (n > 0 && n < 100) { if (!w.S || p.team === w.side) S.site += n; else S.sited += n; } l[1] = p.score; l[2] = p.deaths; } }
    for (const q of w.a) if (q.p.hp > 0 && w.inSite(q.p)) S.in += 0.2;
  }
}
module.exports = { NPRIV: E.NPRIV + F.FOES * (1 + Site.GOALS), NOBS: Site.NOBS, HEADS: Site.HEADS, TICK: Site.TICK, SHOW, Fleet, World, Brain, Flag: Site, human };
if (require.main === module) { // 빠르기 · 이상한 값 재기: node tools/ai/siteenv.js [짜임] [걸음] [옵션]
  const f = new Fleet(JSON.parse(process.argv[2] || '[[6,0],[3,3],[3,3],[2,3,1],[2,2]]'), 1, { priv: 1, ...JSON.parse(process.argv[4] || '{}') }), n = f.N, H = 2, obs = new Float32Array(n * f.X), rew = new Float32Array(n), flag = new Uint8Array(n), act = new Uint8Array(n * H); f.observe(obs);
  const t = process.hrtime.bigint(), T = Number(process.argv[3] || 600), mx = new Float32Array(f.X), fl = [0, 0, 0, 0, 0]; let bad = 0, sum = 0;
  for (let k = 0; k < T; k++) { for (let i = 0; i < n; i++) if (Math.random() < 0.5) for (let h = 0; h < H; h++) act[i * H + h] = Math.random() * Site.HEADS[h]; f.step(act, obs, rew, flag); for (let i = 0; i < n; i++) { fl[flag[i]]++; sum += rew[i]; } for (let i = 0; i < obs.length; i++) { const v = Math.abs(obs[i]); if (v > mx[i % f.X]) mx[i % f.X] = v; if (!(v < 50)) { bad++; if (bad < 8) console.log('이상한 값', i % f.X, obs[i]); } } }
  const s = Number(process.hrtime.bigint() - t) / 1e9; console.log(`배우는 봇 ${n}, ${Math.round(T * n / s)}걸음/초 (한 걸음 0.5초), 이상한 값 ${bad}, 상 합 ${sum.toFixed(1)}, flag ${fl}`); console.log(JSON.stringify(f.stat), JSON.stringify(f.vs)); console.log('늘 0인 칸', [...mx].map((v, k) => (v ? -1 : k)).filter((k) => k >= 0).join(' '));
}
