// 학습장 일꾼 (train.py가 띄움): 표준 입력으로 한 글자를 받을 때마다 한 번 나아감. 숫자는 공유 메모리 파일로 주고받음
//   s: 행동을 읽어서 한 걸음 → 본 것 · 상을 적음    t: 지금까지의 통계를 한 줄 JSON으로    o: 옵션 바꾸기(다음 줄에 JSON)    q: 끝
'use strict';
const fs = require('fs');
const [, , dir, id, seed, layout, opt] = process.argv;
const { Fleet, HEADS } = require(process.env.AI_ENV || './env.js'), F = new Fleet(JSON.parse(layout), Number(seed), { ...JSON.parse(opt || '{}'), priv: 1 }), N = F.N, H = HEADS.length;
const obs = new Float32Array(N * F.X), rew = new Float32Array(N), flag = new Uint8Array(N), act = new Uint8Array(N * H), raw = (a) => Buffer.from(a.buffer), bw = F.own && raw(F.own), bo = raw(obs), br = raw(rew), bf = raw(flag), ba = raw(act);
const open = (n) => fs.openSync(`${dir}/${n}${id}`, 'r+'), fo = open('obs'), fr = open('rew'), fa = open('act'), fw = bw && open('own'), cmd = Buffer.alloc(1), ok = Buffer.from('k');
F.observe(obs); fs.writeSync(fo, bo, 0, bo.length, 0); if (fw) fs.writeSync(fw, bw, 0, bw.length, 0); fs.writeSync(1, ok);
for (;;) {
  let n = 0; try { n = fs.readSync(0, cmd, 0, 1); } catch (e) { if (e.code === 'EAGAIN') continue; throw e; } if (!n) break; const c = String.fromCharCode(cmd[0]);
  if (c === 'q') break;
  if (c === 't') { fs.writeSync(1, JSON.stringify(Object.assign({ vs: F.vs }, F.stat)) + '\n'); F.clear(); continue; }
  fs.readSync(fa, ba, 0, N * H, 0); F.step(act, obs, rew, flag); if (F.o.force || F.o.guess) { let i = 0; for (const w of F.w) for (const q of w.a) { if (q.fnow) ba[i * H + H - 1] |= 128; i++; } fs.writeSync(fa, ba, 0, N * H, 0); } // (시킨 걸음에는 표시)
  if (F.fb) { for (let i = 0; i < N; i++) if (F.fb[i]) for (let h = 0; h < H; h++) ba[i * H + h] |= 128; fs.writeSync(fa, ba, 0, N * H, 0); } // (flagenv.js 걸음마)
  fs.writeSync(fo, bo, 0, bo.length, 0); if (fw) fs.writeSync(fw, bw, 0, bw.length, 0); fs.writeSync(fr, br, 0, br.length, 0); fs.writeSync(fr, bf, 0, N, br.length); fs.writeSync(1, ok);
}
