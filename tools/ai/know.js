// 맵 경험 모으기: 봇끼리 많이 붙여서, 어느 자리에 서 있을 때 상대가 어느 쪽에서 나타났는지를 적는다.
//   node tools/ai/know.js 신경망.js 씨앗 초 '{옵션}' '[[1,1],[2,2]]' 나올파일.csv   (여러 씨앗 · 옵션으로 돌린 뒤 know.py로 표를 만듦)
// 줄 하나 = 맵, 모드, 팀, 내 x z y, 상대 x z y, 1(나타남) 또는 0(그냥 서 있던 자리), 상대가 부활하고 지난 ms, 마지막으로 본 지 ms, 짐작이 있었나, 짐작 x z
const fs = require('fs'), { Fleet, Brain, NOBS, clock } = require('./env.js');
const [, , net, seed, secs, opt, lay, file] = process.argv;
const F = new Fleet(JSON.parse(lay), Number(seed), JSON.parse(opt || '{}')), run = Brain.loadNet(require(require('path').resolve(net)));
const N = F.N, X = F.X, obs = new Float32Array(N * X), rew = new Float32Array(N), flag = new Uint8Array(N), act = new Uint8Array(N * 3);
const out = [0, 0, 0], one = new Float32Array(NOBS), U = F.w[0].snipe.unsure, rows = [], seen = new WeakMap(), born = new WeakMap();
const r2 = (v) => Math.round((v || 0) * 100) / 100, FRESH = 250; // 부활하자마자 보인 것은 길이 아니라 부활 자리라서 뺌
F.observe(obs);
for (let k = 0; k < secs * 10; k++) {
  let i = 0;
  for (const w of F.w) {
    for (const t of w.players.values()) { const b = born.get(t); if (t.hp > 0) { if (!b) born.set(t, clock.now); } else if (b) born.delete(t); }
    for (const q of w.a) {
      const p = q.p, s = p.b.sn, me = born.get(p); one.set(obs.subarray(i * X, i * X + NOBS)); run(one, out, s ? U(s, clock.now) : 1); act.set(out, i * 3);
      let on = seen.get(q); if (!on) seen.set(q, on = new Map());
      if (p.hp > 0 && s && me) {
        const at = [w.map, w.mode, p.team === 'red' ? 1 : 0, r2(p.x), r2(p.z), r2(p.y)];
        if ((k + i * 7) % 20 === 0) rows.push([...at, '', '', '', 0].join(',')); // 2초에 한 번은 서 있던 자리도
        for (const t of w.players.values()) {
          if (t === p || !w.foe(p, t)) continue;
          const see = t.hp > 0 && w.canSee(p.x, p.z, t.x, t.z, 1.2 + (t.y || 0), p.y || 0), c = see ? (on.get(t.id) || 0) + 1 : 0; on.set(t.id, c); if (c !== 1) continue;
          const b = born.get(t) || clock.now, e = s.en.get(t.id); if (clock.now - me <= FRESH || clock.now - b <= FRESH) continue;
          rows.push([...at, r2(t.x), r2(t.z), r2(t.y), 1, clock.now - b, e && e.at > 0 && e.life === t.life ? clock.now - e.at : -1, s.slots[0] ? 1 : 0, s.hz ? r2(s.hz[0]) : '', s.hz ? r2(s.hz[1]) : ''].join(','));
        }
      } else on.clear();
      i++;
    }
  }
  F.step(act, obs, rew, flag);
}
fs.writeFileSync(file, rows.join('\n') + '\n');
