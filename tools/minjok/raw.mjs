// 정우가 준 캠퍼스 3D 파일(민사고-캠퍼스-3D)에서 뽑아 둔 숫자를 읽어 '마당 좌표'의 삼각형으로: u = 동북동, y = 높이(해발 589m = 0), w = 남남동. 1 = 1m, 크기는 원본 그대로
// 자료는 저장소에 없음(110MB): 프로젝트 파일의 kart-kmla/campus-raw. 다른 곳에 두었으면 RAW=폴더 로 알려 줄 것
import fs from 'node:fs';
export const DIR = [process.env.RAW, '/mnt/project-files/kart-kmla/campus-raw'].find((d) => d && fs.existsSync(d + '/scene.json'));
if (!DIR) { console.error('원본에서 뽑은 자료(scene.json)가 없음. RAW=폴더 로 알려 줄 것'); process.exit(1); }
export const S = JSON.parse(fs.readFileSync(DIR + '/scene.json', 'utf8'));
const bins = {}, TY = { Float32Array, Uint16Array, Uint32Array, Uint8Array, Int16Array };
export const arr = (o) => { const b = bins[o.f] ??= (() => { const q = fs.readFileSync(`${DIR}/bin/${o.f}.bin`); return q.buffer.slice(q.byteOffset, q.byteOffset + q.byteLength); })(); return new TY[o.t](b, o.o, o.n); };
const mul = (a, b) => { const r = new Array(16); for (let c = 0; c < 4; c++) for (let w = 0; w < 4; w++) r[c * 4 + w] = a[w] * b[c * 4] + a[4 + w] * b[c * 4 + 1] + a[8 + w] * b[c * 4 + 2] + a[12 + w] * b[c * 4 + 3]; return r; };
export const ANG = .5410520681182421, C = Math.cos(ANG), Sn = Math.sin(ANG), O = [79.47, -82.12], LV = 39; // 채들이 돌아간 각, 마당의 원점(원본의 동 · 북 m), 마당 높이
export const toU = (x, y, z) => { const dE = x - O[0], dN = -z - O[1]; return [dE * C + dN * Sn, y - LV, dE * Sn - dN * C]; };
// 삼각형 하나씩 f(tag, 재질 번호, p[9], n[9], c[9], uv[6]). tag: 원본 그룹 이름, 없으면 x번호, 같은 모양을 여러 번 찍은 것은 i번호
function mesh(m, mw, tint, tag, f, keep) {
  const g = S.geo[m.g], P = arr(g.a.position), N = g.a.normal && arr(g.a.normal), c = g.a.color, Cc = c && arr(c), cs = c ? c.s : 3, U = g.a.uv && arr(g.a.uv), I = g.i ? arr(g.i) : null, n = I ? I.length : P.length / 3, a = mw, T = tint || [1, 1, 1];
  const det = a[0] * (a[5] * a[10] - a[6] * a[9]) - a[4] * (a[1] * a[10] - a[2] * a[9]) + a[8] * (a[1] * a[6] - a[2] * a[5]), nm = [a[5] * a[10] - a[6] * a[9], a[6] * a[8] - a[4] * a[10], a[4] * a[9] - a[5] * a[8], a[2] * a[9] - a[1] * a[10], a[0] * a[10] - a[2] * a[8], a[1] * a[8] - a[0] * a[9], a[1] * a[6] - a[2] * a[5], a[2] * a[4] - a[0] * a[6], a[0] * a[5] - a[1] * a[4]].map((v) => v / det), flip = det < 0;
  for (const [s, e, mt] of m.groups && m.m.length > 1 ? m.groups.map((q) => [q.start, q.start + q.count, m.m[q.materialIndex]]) : [[0, n, m.m[0]]]) for (let t = s; t + 2 < e; t += 3) {
    const id = (flip ? [0, 2, 1] : [0, 1, 2]).map((q) => (I ? I[t + q] : t + q)), p = id.flatMap((i) => { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; return toU(a[0] * x + a[4] * y + a[8] * z + a[12], a[1] * x + a[5] * y + a[9] * z + a[13], a[2] * x + a[6] * y + a[10] * z + a[14]); });
    if (!keep((p[0] + p[3] + p[6]) / 3, (p[2] + p[5] + p[8]) / 3)) continue;
    const nn = id.flatMap((i) => { if (!N) return [0, 1, 0]; const x = N[i * 3], y = N[i * 3 + 1], z = N[i * 3 + 2], X = nm[0] * x + nm[3] * y + nm[6] * z, Y = nm[1] * x + nm[4] * y + nm[7] * z, Z = nm[2] * x + nm[5] * y + nm[8] * z, l = Math.hypot(X, Y, Z) || 1; return [(X * C - Z * Sn) / l, Y / l, (X * Sn + Z * C) / l]; });
    f(tag, mt, p, nn, id.flatMap((i) => (Cc ? [Cc[i * cs] * T[0], Cc[i * cs + 1] * T[1], Cc[i * cs + 2] * T[2]] : T)), id.flatMap((i) => (U ? [U[i * 2], U[i * 2 + 1]] : [0, 0])));
  }
}
export function each(f, keep) {
  S.meshes.forEach((m, i) => { if (!m.m) return; const mt = S.mat[m.m[0]]; if (mt.type === 'ShaderMaterial' || [67, 68, 69].includes(mt.id)) return; mesh(m, m.mw, null, mt.id === 63 ? 'ground' : m.path.split('/')[0] || 'x' + i, f, keep); });
  S.inst.forEach((m, i) => { if (!m.m || !m.count) return; const im = arr(m.im), ic = m.ic && arr(m.ic); for (let q = 0; q < m.count; q++) { const w = mul(m.mw, [...im.subarray(q * 16, q * 16 + 16)]), p = toU(w[12], w[13], w[14]); if (keep(p[0], p[2])) mesh(m, w, ic && [ic[q * 3], ic[q * 3 + 1], ic[q * 3 + 2]], 'i' + i, f, () => true); } });
}
