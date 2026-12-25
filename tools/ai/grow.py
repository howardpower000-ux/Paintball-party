# 봇이 보는 것 · 고르는 것이 늘었을 때, 전에 배운 신경망(.npz)의 실력을 그대로 두고 새 칸만 끼워 넣음 (그다음 train.py --from으로 이어서 배움)
#   python3 tools/ai/grow.py 옛것.npz 새것.npz [새 행동의 처음 세기(-4쯤)]
# 2026-12-26: 덤불 (입력 195 → 227, 보기 11 → 12)
import sys
import numpy as np
z = dict(np.load(sys.argv[1])); bias = float(sys.argv[3]) if len(sys.argv) > 3 else -4.0
IN = [(57, 1), (195, 31)]; OUT = (20, 1) # (옛 번호 앞에, 몇 칸)
assert z['pi0w'].shape[0] == 195, '이미 늘린 신경망이거나 다른 모양'
pos = np.repeat([a for a, _ in IN], [n for _, n in IN])
for k in ('pi0w', 'v0w'): z[k] = np.insert(z[k], pos, 0.0, axis=0).astype(np.float32)
z['n_mean'] = np.insert(z['n_mean'], pos, 0.0); z['n_var'] = np.insert(z['n_var'], pos, 1.0)
last = max(int(k[2]) for k in z if k.startswith('pi')); w, b = z[f'pi{last}w'], z[f'pi{last}b']
z[f'pi{last}w'] = np.insert(w, OUT[0], 0.0, axis=1).astype(np.float32); z[f'pi{last}b'] = np.insert(b, OUT[0], bias).astype(np.float32)
np.savez(sys.argv[2], **z); print(sys.argv[2], z['pi0w'].shape, z[f'pi{last}w'].shape)
