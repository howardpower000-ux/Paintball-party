// 삼각형 더미에 선 쏘기 (그늘 굽기 · 보이는 것과 막히는 것 견주기). P: 자리 9개씩
export class Bvh {
  constructor(P) {
    const n = P.length / 9, id = Uint32Array.from({ length: n }, (_, i) => i), c = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c[i * 3 + k] = (P[i * 9 + k] + P[i * 9 + 3 + k] + P[i * 9 + 6 + k]) / 3;
    this.P = P; this.id = id; this.B = new Float32Array(n * 12 + 12); this.L = new Int32Array(n * 4 + 4); this.k = 0;
    const node = (a, b) => { const q = this.k++, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = a; i < b; i++) for (let v = 0; v < 9; v++) { const x = P[id[i] * 9 + v], k = v % 3; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; } this.B.set([...lo, ...hi], q * 6);
      if (b - a <= 4) { this.L[q * 2] = -a - 1; this.L[q * 2 + 1] = b - a; return q; } const e = hi.map((h, k) => h - lo[k]), ax = e[0] > e[1] && e[0] > e[2] ? 0 : e[2] > e[1] ? 2 : 1, s = id.subarray(a, b).sort((x, y) => c[x * 3 + ax] - c[y * 3 + ax]), m = (a + b) >> 1; void s; node(a, m); this.L[q * 2] = 0; this.L[q * 2 + 1] = node(m, b); return q; };
    if (n) node(0, n); this.st = new Int32Array(96);
  }
  // 가장 가까운 삼각형까지의 거리 (max 안에 없으면 max). hit: 맞은 삼각형 번호
  ray(ox, oy, oz, dx, dy, dz, max) {
    const { B, L, P, id, st } = this, ix = 1 / (dx || 1e-9), iy = 1 / (dy || 1e-9), iz = 1 / (dz || 1e-9); let sp = 0, best = max; this.hit = -1; st[sp++] = 0;
    while (sp) { const q = st[--sp], b = q * 6; let t0 = 0, t1 = best, a = (B[b] - ox) * ix, c = (B[b + 3] - ox) * ix; if (a > c) { const t = a; a = c; c = t; } if (a > t0) t0 = a; if (c < t1) t1 = c; a = (B[b + 1] - oy) * iy; c = (B[b + 4] - oy) * iy; if (a > c) { const t = a; a = c; c = t; } if (a > t0) t0 = a; if (c < t1) t1 = c; a = (B[b + 2] - oz) * iz; c = (B[b + 5] - oz) * iz; if (a > c) { const t = a; a = c; c = t; } if (a > t0) t0 = a; if (c < t1) t1 = c; if (t0 > t1) continue;
      const l = L[q * 2]; if (l === 0) { st[sp++] = L[q * 2 + 1]; st[sp++] = q + 1; continue; }
      for (let i = -l - 1, e = i + L[q * 2 + 1]; i < e; i++) { const p = id[i] * 9, ax = P[p], ay = P[p + 1], az = P[p + 2], ux = P[p + 3] - ax, uy = P[p + 4] - ay, uz = P[p + 5] - az, vx = P[p + 6] - ax, vy = P[p + 7] - ay, vz = P[p + 8] - az, hx = dy * vz - dz * vy, hy = dz * vx - dx * vz, hz = dx * vy - dy * vx, d = ux * hx + uy * hy + uz * hz; if (d > -1e-9 && d < 1e-9) continue;
        const f = 1 / d, sx = ox - ax, sy = oy - ay, sz = oz - az, u = f * (sx * hx + sy * hy + sz * hz); if (u < 0 || u > 1) continue; const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, v = f * (dx * qx + dy * qy + dz * qz); if (v < 0 || u + v > 1) continue; const t = f * (vx * qx + vy * qy + vz * qz); if (t > 1e-4 && t < best) { best = t; this.hit = id[i]; } } }
    return best;
  }
}
