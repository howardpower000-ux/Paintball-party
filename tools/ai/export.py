# 학습한 신경망(.npz) → 게임이 읽는 파일(public/snipenet.js). 판단에 쓰는 부분만, 숫자 하나를 1바이트로 줄여서 담음
#   python3 tools/ai/export.py 저장폴더/last.npz [public/snipenet.js] [배수]   배수: 마지막 층에 곱할 수. 학습장 옵션 own으로 배웠으면 그 값(0.5)을 줌   (작전 신경망이면 public/flagnet.js · sitenet.js로. FW=0.5 처럼 주면 게임에서 덜 망설이게)
import base64, json, os, sys
import numpy as np
z = np.load(sys.argv[1]); outs = z[f"pi{max(int(k[2]) for k in z if k.startswith('pi'))}w"].shape[1]; flag = outs < 20 # 고르는 것이 스무 칸이 안 되면 작전 신경망: 14칸 깃발 뺏기(flagbrain.js) · 15칸 거점 팀전(sitebrain.js)
name, what = ('SiteNet', '거점 팀전 AI 봇') if outs == 15 else ('FlagNet', '깃발 뺏기 AI 봇') if flag else ('SnipeNet', '저격전 AI 봇'); out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public', name.lower() + '.js')
if 'rifle' in os.path.basename(out): name, what = 'RifleNet', '일반 총 AI 봇' # 저격전 것과 모양이 같아서 파일 이름으로 가름
L = []; i = 0; N = z['pi0w'].shape[0]; K = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0; r = lambda a: [float(f'{v:.5g}') for v in a]
while f'pi{i}w' in z:
    w, b = z[f'pi{i}w'], z[f'pi{i}b']; k = 1.0 if f'pi{i + 1}w' in z else K; w, b = w * k, b * k; s = np.maximum(np.abs(w).max(1), 1e-9) / 127 # 들어오는 숫자마다 눈금 하나
    L.append(dict(n=int(w.shape[0]), m=int(w.shape[1]), w=base64.b64encode(np.round(w / s[:, None]).astype(np.int8).tobytes()).decode(), s=r(s), b=r(b))); i += 1
d = dict(steps=int(z['steps']), mean=r(z['n_mean'][:N]), inv=r(1 / np.sqrt(np.maximum(z['n_var'][:N], 0.01))), L=L)
if flag and os.environ.get('FW'): d['fw'] = float(os.environ['FW'])
open(out, 'w').write('// ' + what + '의 신경망 (tools/ai/train.py로 학습해서 tools/ai/export.py가 만든 파일. 손으로 고치지 않음)\n(function (root, d) { if (typeof module === \'object\' && module.exports) module.exports = d; else root.' + name + ' = d; })(typeof self !== \'undefined\' ? self : this, ' + json.dumps(d, separators=(',', ':')) + ');\n')
print(out, f'{os.path.getsize(out) / 1024:.0f}KB', f"{d['steps'] / 1e6:.0f}M걸음")
