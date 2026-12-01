/* rt_wasm */
#include "rt_co.h"
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

typedef long long i64;

int zan_w32_snprintf(char *s, i64 n, const char *fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  int r = vsnprintf(s, (size_t)n, fmt, ap);
  va_end(ap);
  return r;
}

int pthread_mutex_init(void *m, const void *a) {
  (void)m;
  (void)a;
  return 0;
}
int pthread_mutex_lock(void *m) {
  (void)m;
  return 0;
}
int pthread_mutex_unlock(void *m) {
  (void)m;
  return 0;
}
int pthread_mutex_destroy(void *m) {
  (void)m;
  return 0;
}

void longjmp(void *env, int val) {
  (void)env;
  (void)val;
  abort();
}

__attribute__((returns_twice)) int setjmp(void *env) {
  (void)env;
  return 0;
}

/* The single-threaded CPS executor owns these frames. Retire their task
 * registrations before the allocator can reuse their addresses. */
void *__zan_co_frame_alloc(size_t size) { return calloc(1, size ? size : 1); }

void __zan_co_frame_free(void *frame) { zan_task_retire(frame, free); }

static void co_frame_free_prefixed(void *frame) {
  if (frame)
    free((char *)frame - 16);
}

void *__zan_co_frame_alloc_fast(size_t size) {
  size_t req = size ? size : 1;
  if (req > SIZE_MAX - 16)
    return NULL;
  char *raw = (char *)calloc(1, 16 + req);
  if (!raw)
    return NULL;
  *(uint32_t *)raw = 0x5A434F46U;
  void *frame = raw + 16;
  if (zan_task_profile_active()) {
    *(uint32_t *)(raw + 4) = 0x80000000U;
    zan_task_frame_config(frame, (const volatile int *)(raw + 16 + 20),
                          (volatile int *)(raw + 16 + 64));
  }
  return frame;
}

void __zan_co_frame_free_fast(void *frame) {
  if (!frame)
    return;
  uint32_t flags = *(const uint32_t *)((const char *)frame - 12);
  if ((flags & 0x80000000U) == 0U) {
    co_frame_free_prefixed(frame);
  } else {
    zan_task_retire(frame, co_frame_free_prefixed);
  }
}

/* __zan_dict_hash（B-ID80）在 zanrt_timer.o 里（rt_timer.c，全链接路径
 * 无条件对象）——wasm 链接同时拉 timer 与本对象，这里不得重复定义。 */
