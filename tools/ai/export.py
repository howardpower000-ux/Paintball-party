# 학습한 신경망(.npz) → 게임이 읽는 파일(public/snipenet.js). 판단에 쓰는 부분만, 숫자 하나를 1바이트로 줄여서 담음
#   python3 tools/ai/export.py 저장폴더/last.npz [public/snipenet.js]
import base64, json, os, sys
import numpy as np
z = np.load(sys.argv[1]); out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/snipenet.js')
L = []; i = 0; N = z['pi0w'].shape[0]; r = lambda a: [float(f'{v:.5g}') for v in a]
while f'pi{i}w' in z:
    w, b = z[f'pi{i}w'], z[f'pi{i}b']; s = np.maximum(np.abs(w).max(1), 1e-9) / 127 # 들어오는 숫자마다 눈금 하나
    L.append(dict(n=int(w.shape[0]), m=int(w.shape[1]), w=base64.b64encode(np.round(w / s[:, None]).astype(np.int8).tobytes()).decode(), s=r(s), b=r(b))); i += 1
d = dict(steps=int(z['steps']), mean=r(z['n_mean'][:N]), inv=r(1 / np.sqrt(np.maximum(z['n_var'][:N], 0.01))), L=L)
open(out, 'w').write('// 저격전 AI 봇의 신경망 (tools/ai/train.py로 학습해서 tools/ai/export.py가 만든 파일. 손으로 고치지 않음)\n(function (root, d) { if (typeof module === \'object\' && module.exports) module.exports = d; else root.SnipeNet = d; })(typeof self !== \'undefined\' ? self : this, ' + json.dumps(d, separators=(',', ':')) + ');\n')
print(out, f'{os.path.getsize(out) / 1024:.0f}KB', f"{d['steps'] / 1e6:.0f}M걸음")
