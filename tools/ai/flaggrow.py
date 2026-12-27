# 저격전 신경망(.npz)에서 깃발 뺏기 신경망의 처음 모습을 만듦: 싸우는 법은 그대로 두고, 판 전체를 보는 칸 · '길 따라 곧장' · '맡을 일'을 끼워 넣음
#   python3 tools/ai/flaggrow.py 저격전.npz 깃발처음.npz     (그다음 train.py --env flagenv.js --from 깃발처음.npz --opt '{"teach":1}' 로 걸음마)
# (저격전.npz는 이어 배우기용 = 학습하던 그대로의 것. 마지막 층을 반으로 줄인 게임용을 넣으면 두 배로 망설이며 배움)
import json, os, subprocess, sys
import numpy as np
here = os.path.dirname(os.path.abspath(__file__)); z = dict(np.load(sys.argv[1]))
n0, n1, p0, p1, H0, H1 = json.loads(subprocess.check_output(['node', '-e', f"const a=require('{here}/env.js'),b=require('{here}/flagenv.js');console.log(JSON.stringify([a.NOBS,b.NOBS,a.NPRIV,b.NPRIV,a.HEADS,b.HEADS]))"]))
assert z['pi0w'].shape[0] == n0 and z['v0w'].shape[0] == n0 + p0, (z['pi0w'].shape, z['v0w'].shape)
rs = np.random.default_rng(0); new = lambda n, m: (rs.normal(size=(n, m)) * 0.02).astype(np.float32)
z['pi0w'] = np.concatenate([z['pi0w'], new(n1 - n0, z['pi0w'].shape[1])]); v = z['v0w']; z['v0w'] = np.concatenate([v[:n0], new(n1 - n0, v.shape[1]), v[n0:], new(p1 - p0, v.shape[1])])
for k, fill in (('n_mean', 0.0), ('n_var', 1.0)): q = z[k]; z[k] = np.concatenate([q[:n0], np.full(n1 - n0, fill), q[n0:n0 + p0], np.full(p1 - p0, fill)])
last = max(int(k[2]) for k in z if k.startswith('pi')); w, b = z[f'pi{last}w'], z[f'pi{last}b']; m = H0[0]
z[f'pi{last}w'] = np.concatenate([w[:, :m], np.zeros((w.shape[0], 1)), w[:, m:], np.zeros((w.shape[0], H1[3]))], 1).astype(np.float32); z[f'pi{last}b'] = np.concatenate([b[:m], [-1.0], b[m:], np.zeros(H1[3])]).astype(np.float32)
last = max(int(k[1]) for k in z if k.startswith('v')); z[f'v{last}w'] = z[f'v{last}w'] * 0.2; z['n_rm'] = 0.0; z['n_rs'] = 1.0; z['steps'] = 0
np.savez(sys.argv[2], **z); print(sys.argv[2], z['pi0w'].shape, z['v0w'].shape, z[f'pi{len([k for k in z if k.startswith("pi") and k.endswith("w")]) - 1}w'].shape)
