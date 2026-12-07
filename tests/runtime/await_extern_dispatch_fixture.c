/* Native test fixture for await_extern_dispatch.zan and socket_dispatch.zan.
 * Injects blocking-job allocation failure via the pure-Zan runtime OOM hook
 * (zan_rt_oom_arm / zan_rt_oom_pending) with zero Stage0 runtime_c dependency. */
#include <stdint.h>

extern void zan_rt_oom_arm(const char *site, int count);
extern int zan_rt_oom_pending(const char *site);

static int native_calls;

void audit_dispatch_fail_next(void) {
  zan_rt_oom_arm("io.blocking_job", 1);
}
int audit_dispatch_failure_pending(void) {
  return zan_rt_oom_pending("io.blocking_job");
}
int audit_native_calls(void) { return native_calls; }
int audit_native_int(int value) {
  native_calls++;
  return value;
}
intptr_t audit_native_handle(void) {
  native_calls++;
  return (intptr_t)4294967297LL;
}
void audit_native_void(void) { native_calls++; }
