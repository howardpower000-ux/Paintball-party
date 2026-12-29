# 싸우는 신경망이 보는 것이 늘었을 때(snipebrain.js의 NOBS), 깃발 작전 신경망을 그대로 이어 쓰기: 새 칸을 '안 봄'(무게 0)으로 끼워 넣음
#   python3 tools/ai/flaggrow.py 옛NOBS public/flagnet.js            게임에 들어가는 파일을 고침
#   python3 tools/ai/flaggrow.py 옛NOBS 학습저장본.npz 새저장본.npz     flagtrain.py에서 이어 배울 때
import base64, json, os, subprocess, sys
import numpy as np
old, src = int(sys.argv[1]), sys.argv[2]; out = sys.argv[3] if len(sys.argv) > 3 else src; here = os.path.dirname(os.path.abspath(__file__))
n = int(subprocess.check_output(['node', '-e', f"console.log(require('{here}/../../public/snipebrain.js').NOBS)"])) - old; assert n > 0, '늘어난 것이 없음'
if src.endswith('.js'):
    t = open(src).read(); a, b = t.index('{"'), t.rindex('}') + 1; N = json.loads(t[a:b]); L = N['L'][0]
    w = np.frombuffer(base64.b64decode(L['w']), np.int8).reshape(L['n'], L['m']); L['w'] = base64.b64encode(np.insert(w, [old] * n, 0, 0).tobytes()).decode(); L['n'] += n
    for D, k in ((L, 's'), (N, 'mean'), (N, 'inv')): D[k] = D[k][:old] + [0] * n + D[k][old:]
    open(out, 'w').write(t[:a] + json.dumps(N, separators=(',', ':'), ensure_ascii=False) + t[b:])
else:
    z = dict(np.load(src))
    for k in ('pi0w', 'v0w'): z[k] = np.insert(z[k], [old] * n, 0, 0)
    for k, v in (('n_mean', 0.), ('n_var', 1.)): z[k] = np.insert(z[k], [old] * n, v)
    np.savez(out, **z)
print(f'{old} → {old + n}', out)
