# 봇이 보는 것 · 고르는 것이 늘었을 때, 전에 배운 신경망(.npz)의 실력을 그대로 두고 새 칸만 끼워 넣음 (그다음 train.py --from으로 이어서 배움)
#   python3 tools/ai/grow.py 옛것.npz 새것.npz [덤불 보기의 처음 세기(-4쯤)]
import sys
import numpy as np
z = dict(np.load(sys.argv[1])); bias = float(sys.argv[3]) if len(sys.argv) > 3 else -4.0
def ins(at): # at = [(옛 번호 앞에, 몇 칸)]
    pos = np.repeat([a for a, _ in at], [n for _, n in at])
    for k in ('pi0w', 'v0w'): z[k] = np.insert(z[k], pos, 0.0, axis=0).astype(np.float32) # (v0w 뒤쪽에 더 붙어 있는 '상대의 진짜 자리' 칸은 저절로 밀림)
    z['n_mean'] = np.insert(z['n_mean'], pos, 0.0); z['n_var'] = np.insert(z['n_var'], pos, 1.0)
if z['pi0w'].shape[0] == 195: # 2026-12-26 덤불: 입력 195 → 227, 보기 11 → 12
    ins([(57, 1), (195, 31)]); last = max(int(k[2]) for k in z if k.startswith('pi')); w, b = z[f'pi{last}w'], z[f'pi{last}b']
    z[f'pi{last}w'] = np.insert(w, 20, 0.0, axis=1).astype(np.float32); z[f'pi{last}b'] = np.insert(b, 20, bias).astype(np.float32)
if z['pi0w'].shape[0] == 227: # 같은 날: 흔드는 박자 두 칸. 따라가는 손(16번 칸)의 방향이 거꾸로였던 것을 고쳤으니, 뜻이 이어지게 그 칸도 뒤집음
    ins([(227, 2)])
    for k in ('pi0w', 'v0w'): z[k][16] *= -1
    z['n_mean'][16] *= -1
if z['pi0w'].shape[0] == 229: # 같은 날 저녁: 숨어 있는 것으로 아는 상대인지(상대마다 한 칸) · 그 덤불에서 얼마나 당했는지(덤불마다 한 칸)
    ins([(112, 1), (132, 1), (152, 1), (206, 1), (216, 1), (226, 1)])
if z['pi0w'].shape[0] == 235: # 2026-12-27: 안 보이는 상대가 어디쯤 있을지 짐작 (15칸)
    ins([(235, 15)])
if z['pi0w'].shape[0] == 250: # 2026-12-28: 쓰러진 상대가 언제 어디서 부활할지 (8칸) · 의심스러운 자리의 눈에서 벗어나는 쪽 (17칸)
    ins([(250, 25)])
if z['pi0w'].shape[0] == 275: # 같은 날 낮: 맵 경험 (23칸)
    ins([(275, 23)])
assert z['pi0w'].shape[0] == 298, '모르는 모양'
np.savez(sys.argv[2], **z); print(sys.argv[2], z['pi0w'].shape, z['v0w'].shape)
