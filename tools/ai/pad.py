# 채점하는 신경망(v)이 보는 칸만 뒤에 늘림 (판단하는 신경망은 그대로). 저격전 저장본을 깃발 뺏기 싸움 학습장(flagfight.js)에서 이어 배울 때
#   python3 tools/ai/pad.py 저격전.npz 새것.npz
import json, os, subprocess, sys
import numpy as np
here = os.path.dirname(os.path.abspath(__file__)); z = dict(np.load(sys.argv[1])); X = json.loads(subprocess.check_output(['node', '-e', f"const B=require('{here}/flagfight.js');console.log(B.NOBS+B.NPRIV)"])); n = X - z['v0w'].shape[0]
z['v0w'] = np.concatenate([z['v0w'], np.zeros((n, z['v0w'].shape[1]), np.float32)]); z['n_mean'] = np.concatenate([z['n_mean'], np.zeros(n)]); z['n_var'] = np.concatenate([z['n_var'], np.ones(n)])
np.savez(sys.argv[2], **z); print(sys.argv[2], z['pi0w'].shape, z['v0w'].shape)
