// 학습장에서 신경망을 빨리 돌리기: loadNet(snipebrain.js)과 똑같이 쓰지만 계산은 C++ (fastnet.cc, 서너 배 넘게 빠름). g++가 없으면 원래 것을 그대로 씀
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process'), Snipe = require('../../public/snipebrain.js');
let C = null; try {
  const src = path.join(__dirname, 'fastnet.cc'), out = path.join(os.tmpdir(), `fastnet-${Math.floor(fs.statSync(src).mtimeMs)}-${process.version}.node`);
  if (!fs.existsSync(out)) { const t = `${out}.${process.pid}.tmp`; execFileSync('g++', ['-O3', '-march=native', '-ffast-math', '-shared', '-fPIC', '-I' + path.join(path.dirname(path.dirname(process.execPath)), 'include', 'node'), src, '-o', t], { stdio: 'ignore' }); fs.renameSync(t, out); }
  C = require(out);
} catch { C = null; }
function fast(N, heads, sizes) {
  const js = Snipe.loadNet(N, heads, sizes); if (!js || !C || process.env.SLOWNET) return js;
  const raw = []; for (const l of N.L) { const w8 = new Int8Array(Uint8Array.from(Buffer.from(l.w, 'base64')).buffer), w = new Float32Array(l.n * l.m); for (let i = 0; i < l.n; i++) for (let j = 0; j < l.m; j++) w[i * l.m + j] = w8[i * l.m + j] * l.s[i]; raw.push(l.n, l.m, w, Float32Array.from(l.b)); }
  const h = C.make(Float32Array.from(N.mean), Float32Array.from(N.inv), raw), y = new Float32Array(N.L[N.L.length - 1].m), hs = heads || Snipe.HEADS;
  const pick = (a, n, temp) => { let m = -1e9, s = 0; for (let k = 0; k < n; k++) if (y[a + k] > m) m = y[a + k]; for (let k = 0; k < n; k++) s += Math.exp((y[a + k] - m) / temp); let r = Math.random() * s; for (let k = 0; k < n; k++) { r -= Math.exp((y[a + k] - m) / temp); if (r <= 0) return k; } return n - 1; };
  const run = (o, out, waver = 1) => { C.run(h, o, y); let a = 0; for (let k = 0; k < hs.length; k++) { out[k] = pick(a, hs[k], waver); a += hs[k]; } }; run.old = js.old; run.lite = js.lite; run.bare = js.bare; run.n = js.n; run.y = y; return run;
}
module.exports = { fast, native: !!C };
if (require.main === module) { // 두 계산이 같은지 · 얼마나 빠른지
  const N = require('../../public/snipenet.js'), a = fast(N), n = N.mean.length, o = Float32Array.from({ length: n }, () => Math.random() * 2 - 1), out = [0, 0, 0]; console.log('C++', !!C);
  for (const [k, f] of [['C++', a], ['JS', Snipe.loadNet(N)]]) { const h = {}; const t = process.hrtime.bigint(); for (let i = 0; i < 20000; i++) { f(o, out); h[out[0]] = (h[out[0]] || 0) + 1; } console.log(k, Number(process.hrtime.bigint() - t) / 20000 / 1000, '마이크로초', JSON.stringify(h)); }
}
