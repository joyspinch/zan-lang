// Open-addressing int64 hash map (C has no standard container; linear probing, tombstones).
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
typedef struct { int64_t *keys, *vals; uint8_t *st; size_t cap, count, used; } Map;
static size_t h(int64_t k) { uint64_t x = (uint64_t)k * 0x9E3779B97F4A7C15ULL; return (size_t)(x >> 17); }
static void init(Map *m, size_t cap) { m->cap = cap; m->count = m->used = 0; m->keys = malloc(cap * 8); m->vals = malloc(cap * 8); m->st = calloc(cap, 1); }
static void put(Map *m, int64_t k, int64_t v);
static void grow(Map *m) {
  Map o = *m; init(m, o.cap * 2);
  for (size_t i = 0; i < o.cap; i++) if (o.st[i] == 1) put(m, o.keys[i], o.vals[i]);
  free(o.keys); free(o.vals); free(o.st);
}
static int64_t *find(Map *m, int64_t k) {
  size_t mask = m->cap - 1, i = h(k) & mask;
  while (m->st[i]) { if (m->st[i] == 1 && m->keys[i] == k) return &m->vals[i]; i = (i + 1) & mask; }
  return NULL;
}
static void put(Map *m, int64_t k, int64_t v) {
  int64_t *p = find(m, k); if (p) { *p = v; return; }
  if ((m->used + 1) * 4 > m->cap * 3) grow(m);
  size_t mask = m->cap - 1, i = h(k) & mask;
  while (m->st[i] == 1) i = (i + 1) & mask;
  if (m->st[i] == 0) m->used++;
  m->st[i] = 1; m->keys[i] = k; m->vals[i] = v; m->count++;
}
static void del(Map *m, int64_t k) {
  size_t mask = m->cap - 1, i = h(k) & mask;
  while (m->st[i]) { if (m->st[i] == 1 && m->keys[i] == k) { m->st[i] = 2; m->count--; return; } i = (i + 1) & mask; }
}
int main(int argc, char **argv) {
  int n = argc > 1 ? atoi(argv[1]) : 100000;
  Map m; init(&m, 16);
  uint32_t x = 2463534242u;
  for (int i = 0; i < n; i++) {
    x ^= x << 13; x ^= x >> 17; x ^= x << 5;
    int64_t key = x % (uint32_t)(n * 2);
    int64_t *p = find(&m, key);
    if (p) *p += i; else put(&m, key, i);
  }
  int64_t sum = 0, hits = 0;
  for (int64_t k = 0; k < n * 2LL; k++) { int64_t *p = find(&m, k); if (p) { sum += *p; hits++; } }
  for (int64_t k = 0; k < n * 2LL; k += 2) del(&m, k);
  printf("%zu %lld %lld\n", m.count, (long long)hits, (long long)sum);
  return 0;
}
