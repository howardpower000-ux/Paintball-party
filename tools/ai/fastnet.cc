// 학습장용: 신경망 계산만 C++로 (게임에는 안 들어감). tools/ai/fastnet.js가 처음 쓸 때 g++로 만듦. 없으면 그냥 자바스크립트로 돎
#include <node_api.h>
#include <cstring>
#include <vector>
struct L { int n, m; std::vector<float> w, b; };
struct Net { int n0; std::vector<float> mean, inv; std::vector<L> l; float x[2048], y[2048]; };
static float* f32(napi_env e, napi_value v, size_t* n) { void* p; napi_typedarray_type t; napi_value ab; size_t off; napi_get_typedarray_info(e, v, &t, n, &p, &ab, &off); return (float*)p; }
static napi_value make(napi_env e, napi_callback_info i) { // make(mean, inv, [n, m, w, b, …]) → 번호표
  napi_value a[3]; size_t c = 3, n; napi_get_cb_info(e, i, &c, a, nullptr, nullptr); Net* N = new Net(); float* p = f32(e, a[0], &n); N->n0 = n; N->mean.assign(p, p + n); p = f32(e, a[1], &n); N->inv.assign(p, p + n);
  uint32_t len; napi_get_array_length(e, a[2], &len); for (uint32_t k = 0; k < len; k += 4) { napi_value v[4]; for (int j = 0; j < 4; j++) napi_get_element(e, a[2], k + j, &v[j]); L q; napi_get_value_int32(e, v[0], &q.n); napi_get_value_int32(e, v[1], &q.m); p = f32(e, v[2], &n); q.w.assign(p, p + n); p = f32(e, v[3], &n); q.b.assign(p, p + n); N->l.push_back(std::move(q)); }
  napi_value r; napi_create_external(e, N, [](napi_env, void* d, void*) { delete (Net*)d; }, nullptr, &r); return r;
}
static napi_value run(napi_env e, napi_callback_info i) { // run(번호표, 본 것, 나온 것)
  napi_value a[3]; size_t c = 3, n; napi_get_cb_info(e, i, &c, a, nullptr, nullptr); void* d; napi_get_value_external(e, a[0], &d); Net* N = (Net*)d; float *o = f32(e, a[1], &n), *out = f32(e, a[2], &n); float *x = N->x, *y = N->y;
  for (int k = 0; k < N->n0; k++) { float v = (o[k] - N->mean[k]) * N->inv[k]; x[k] = v < -6 ? -6 : v > 6 ? 6 : v; }
  for (size_t q = 0; q < N->l.size(); q++) {
    const L& l = N->l[q]; const int m = l.m; memcpy(y, l.b.data(), m * 4); int k = 0; const float* W = l.w.data();
    int id[2048], nn = 0; for (int j = 0; j < l.n; j++) if (x[j] != 0) id[nn++] = j;
    for (; k + 4 <= nn; k += 4) { const float *w0 = W + id[k] * m, *w1 = W + id[k + 1] * m, *w2 = W + id[k + 2] * m, *w3 = W + id[k + 3] * m; const float a0 = x[id[k]], a1 = x[id[k + 1]], a2 = x[id[k + 2]], a3 = x[id[k + 3]]; for (int j = 0; j < m; j++) y[j] += a0 * w0[j] + a1 * w1[j] + a2 * w2[j] + a3 * w3[j]; }
    for (; k < nn; k++) { const float* w0 = W + id[k] * m; const float a0 = x[id[k]]; for (int j = 0; j < m; j++) y[j] += a0 * w0[j]; }
    if (q + 1 < N->l.size()) for (int j = 0; j < m; j++) y[j] = y[j] < 0 ? 0 : y[j]; float* t = x; x = y; y = t;
  }
  memcpy(out, x, N->l.back().m * 4); return nullptr;
}
static napi_value init(napi_env e, napi_value ex) { napi_value f; napi_create_function(e, "make", 4, make, nullptr, &f); napi_set_named_property(e, ex, "make", f); napi_create_function(e, "run", 3, run, nullptr, &f); napi_set_named_property(e, ex, "run", f); return ex; }
NAPI_MODULE(fastnet, init)
