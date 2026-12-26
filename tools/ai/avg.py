# 저장본 여러 개를 평균 낸 신경망 만들기 (학습 끝 무렵의 저장본끼리만. 따로 배운 것끼리는 안 됨)
#   python3 tools/ai/avg.py 나올.npz 저장본1.npz 저장본2.npz …
import sys
import numpy as np

zs = [np.load(f) for f in sys.argv[2:]]
assert len({tuple(z[k].shape for k in z.files) for z in zs}) == 1, '크기가 다른 저장본이 섞임'
out = {k: np.mean([z[k] for z in zs], 0).astype(zs[0][k].dtype) if zs[0][k].dtype.kind == 'f' else zs[0][k] for k in zs[0].files}
np.savez(sys.argv[1], **out)
print(len(zs), '개 평균', sys.argv[1])
