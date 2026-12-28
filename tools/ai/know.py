# 맵 경험 표 만들기: know.js가 적은 기록들 → public/snipemap.js
#   python3 tools/ai/know.py public/snipemap.js 기록1.csv 기록2.csv ...
#   2m 칸마다 5바이트: 상대가 나타나는 쪽 1등 · 2등 방향 | 두 쪽의 몫(4비트씩) | 거리(4m 단위, 4비트씩) | 얼마나 자주 들키는지(2초에 e번이면 255 × (1 - exp(-e)))
import base64, csv, json, sys
import numpy as np
out, *F = sys.argv[1:]; D = {}; G = 2.0; B = 72
ker = np.fft.rfft(np.exp(-0.5 * (np.minimum(np.arange(B), B - np.arange(B)) * 5 / 12.) ** 2)); an = (np.arange(B) + .5) / B * 2 * np.pi - np.pi; wr = lambda a: np.arctan2(np.sin(a), np.cos(a))
for f in F:
    for r in csv.reader(open(f)):
        q = D.setdefault(r[0], ([], [])); on = r[9] == '1'; q[on].append([float(v) for v in (r[3:9] if on else r[3:6])])
R = {}; size = 0
for m, (stay, seen) in sorted(D.items()):
    A, Q = np.array(seen), np.array(stay); x, z, y = A[:, 0], A[:, 1], A[:, 2]; dx, dz = A[:, 3] - x, A[:, 4] - z; d = np.arctan2(-dx, -dz); s = np.hypot(dx, dz); bn = ((d + np.pi) / (2 * np.pi) * B).astype(int) % B
    lv = []
    for v in sorted(set(np.round(Q[:, 2] * 2) / 2)): # 층: 사람이 꽤 서 있던 높이들
        if np.sum(np.abs(Q[:, 2] - v) < .3) > 60 and (not lv or v - lv[-1] > 1.2): lv.append(float(v))
    x0, z0 = np.floor(Q[:, 0].min() / G) * G, np.floor(Q[:, 1].min() / G) * G; nx, nz = int((Q[:, 0].max() - x0) / G) + 2, int((Q[:, 1].max() - z0) / G) + 2; b = bytearray(); full = 0; P = []
    for v in lv:
        q, o = np.abs(y - v) < 1.3, np.abs(Q[:, 2] - v) < 1.3; X, Z, bb, dd, ss, U, V = x[q], z[q], bn[q], d[q], s[q], Q[o, 0], Q[o, 1]
        for j in range(nz):
            for i in range(nx):
                cx, cz = x0 + i * G, z0 + j * G; r2, w = (X - cx) ** 2 + (Z - cz) ** 2, None
                near = ((U - cx) ** 2 + (V - cz) ** 2).min() if len(U) else 1e9
                if near < 9:
                    for h in (1.5, 2.5, 4): # 기록이 모자란 자리는 둘레를 더 넓게 봄
                        w = np.exp(-r2 / (2 * h * h))
                        if w.sum() >= 5: break
                    else: w = w if w.sum() > 1.5 else None
                if w is None: b += bytes(5); continue
                H = np.fft.irfft(np.fft.rfft(np.bincount(bb, weights=w, minlength=B)) * ker, B); c = []
                for _ in range(2):
                    a = an[H.argmax()]; n = np.abs(wr(dd - a)) < .45; t = w[n].sum()
                    if t > 0: a = np.arctan2((w[n] * np.sin(dd[n])).sum(), (w[n] * np.cos(dd[n])).sum()) # 그 무리의 가운데
                    c.append((int(round(a / np.pi * 128)) & 255, min(15, int(round(t / w.sum() * 15))), min(15, max(0, int(round(((w[n] * ss[n]).sum() / max(1e-9, t) - 2) / 4)))))); H = np.where(np.abs(wr(an - a)) < .7, 0, H)
                e = np.exp(-r2 / (2 * 2.0 ** 2)).sum() / (np.exp(-((U - cx) ** 2 + (V - cz) ** 2) / (2 * 2.0 ** 2)).sum() + 2)
                b += bytes([c[0][0], c[1][0], max(1, c[0][1]) << 4 | c[1][1], c[0][2] << 4 | c[1][2], int(255 * (1 - np.exp(-e)))]); full += 1; P.append((c[0][1] / 15, c[1][1] / 15, e))
    R[m] = dict(g=G, x=float(x0), z=float(z0), nx=nx, nz=nz, lv=lv, d=base64.b64encode(bytes(b)).decode()); p = np.array(P).mean(0); size += len(b)
    print(f'{m:9s} 나타남 {len(A):6d} 층 {lv} 칸 {full} 1등 {p[0]:.2f} 2등 {p[1]:.2f} 들킴 {p[2]:.2f}')
open(out, 'w').write('// 맵 경험: 맵마다 이 자리에 서 있으면 상대가 어느 쪽에서 잘 나타나는지 (tools/ai/know.js가 여러 판을 돌려 적고 know.py가 만든 파일. 손으로 고치지 않음)\n(function (root, d) { if (typeof module === \'object\' && module.exports) module.exports = d; else root.SnipeMap = d; })(typeof self !== \'undefined\' ? self : this, ' + json.dumps(R, separators=(',', ':')) + ');\n'); print(out, size // 1024, 'KB')
