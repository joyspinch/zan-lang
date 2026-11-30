/* rt_sync_wasm */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

typedef int64_t i64;

/* ---- threads ------------------------------------------------------------ */

int32_t zan_thread_start(void *body) {
  if (!body)
    return 0;
  uintptr_t v = (uintptr_t)body;
  void (*fn)(void *);
  void *arg;
  if (v & 1) {
    void *rec = (void *)(v & ~(uintptr_t)1);
    fn = *(void (**)(void *))((char *)rec + 0 * sizeof(void *));
    arg = rec;
  } else {
    fn = (void (*)(void *))body;
    arg = NULL;
  }
  if (!fn)
    return 0;
  fn(arg);
  return 1;
}

int64_t zan_thread_current_id(void) { return 1; }

int32_t zan_parallel_processor_count(void) { return 1; }

void zan_parallel_for(int32_t from, int32_t to, void *body) {
  if (!body || to <= from)
    return;
  uintptr_t v = (uintptr_t)body;
  if (v & 1) {
    void *rec = (void *)(v & ~(uintptr_t)1);
    void (*fn)(void *, int32_t) = *(void (**)(void *, int32_t))rec;
    if (!fn) return;
    for (int32_t i = from; i < to; i++) fn(rec, i);
  } else {
    void (*fn)(int32_t) = (void (*)(int32_t))body;
    for (int32_t i = from; i < to; i++) fn(i);
  }
}

void zan_parallel_for_range(int32_t from, int32_t to, void *body) {
  if (!body || to <= from)
    return;
  uintptr_t v = (uintptr_t)body;
  if (v & 1) {
    void *rec = (void *)(v & ~(uintptr_t)1);
    void (*fn)(void *, int32_t, int32_t) = *(void (**)(void *, int32_t, int32_t))rec;
    if (fn) fn(rec, from, to);
  } else {
    void (*fn)(int32_t, int32_t) = (void (*)(int32_t, int32_t))body;
    fn(from, to);
  }
}

typedef struct {
  i64 value;
} zan_wasm_atomic;

intptr_t zan_atomic_int_create(i64 initial_value) {
  zan_wasm_atomic *a = (zan_wasm_atomic *)malloc(sizeof(*a));
  if (!a)
    return 0;
  a->value = initial_value;
  return (intptr_t)a;
}

void zan_atomic_int_destroy(intptr_t handle) { free((void *)handle); }

i64 zan_atomic_int_load(intptr_t handle) {
  zan_wasm_atomic *a = (zan_wasm_atomic *)handle;
  if (!a)
    return 0;
#if defined(__clang__) || defined(__GNUC__)
  return __atomic_load_n(&a->value, __ATOMIC_SEQ_CST);
#else
  return a->value;
#endif
}

void zan_atomic_int_store(intptr_t handle, i64 value) {
  zan_wasm_atomic *a = (zan_wasm_atomic *)handle;
  if (!a)
    return;
#if defined(__clang__) || defined(__GNUC__)
  __atomic_store_n(&a->value, value, __ATOMIC_SEQ_CST);
#else
  a->value = value;
#endif
}

i64 zan_atomic_int_exchange(intptr_t handle, i64 value) {
  zan_wasm_atomic *a = (zan_wasm_atomic *)handle;
  if (!a)
    return 0;
#if defined(__clang__) || defined(__GNUC__)
  return __atomic_exchange_n(&a->value, value, __ATOMIC_SEQ_CST);
#else
  i64 old = a->value;
  a->value = value;
  return old;
#endif
}

i64 zan_atomic_int_compare_exchange(intptr_t handle, i64 expected, i64 desired) {
  zan_wasm_atomic *a = (zan_wasm_atomic *)handle;
  if (!a)
    return 0;
#if defined(__clang__) || defined(__GNUC__)
  __atomic_compare_exchange_n(&a->value, &expected, desired, 0,
                              __ATOMIC_SEQ_CST, __ATOMIC_SEQ_CST);
  return expected;
#else
  if (a->value == expected) {
    a->value = desired;
    return expected;
  }
  return a->value;
#endif
}

i64 zan_atomic_int_add(intptr_t handle, i64 delta) {
  zan_wasm_atomic *a = (zan_wasm_atomic *)handle;
  if (!a)
    return 0;
#if defined(__clang__) || defined(__GNUC__)
  return __atomic_add_fetch(&a->value, delta, __ATOMIC_SEQ_CST);
#else
  i64 old = a->value;
  a->value = old + delta;
  return old + delta; /* AtomicInt.Add 契约=加后新值：与原生 add_fetch 对齐 */
#endif
}

/* wasm32-wasi 单线程：zan_thread_start 就地同步执行委托，不存在第二个线程来争用，
 * 递归/互斥语义平凡成立，监视器无需任何状态。将来启用 wasm 线程（wasi-threads）时
 * 须换成 rt_sync_thread.c 的分桶瘦锁实现。 */
void zan_monitor_enter(void *obj) { (void)obj; }
void zan_monitor_exit(void *obj) { (void)obj; }

i64 zan_monotonic_us(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (i64)ts.tv_sec * 1000000 + (i64)ts.tv_nsec / 1000;
}

i64 zan_monotonic_ns(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (i64)ts.tv_sec * 1000000000 + (i64)ts.tv_nsec;
}

i64 zan_stopwatch_ticks(void) { return zan_monotonic_ns(); }

i64 zan_stopwatch_frequency(void) { return 1000000000; }

i64 zan_monotonic_ticks(void) { return zan_monotonic_ns(); }

i64 zan_monotonic_frequency(void) { return 1000000000; }

#define ZAN_TABLE_MAX_STRING 1048576

static char g_wasm_shared_string[ZAN_TABLE_MAX_STRING + 1];

i64 zan_shared_table_hash(const char *value) {
  if (!value)
    return 0;
  uint64_t h = 1469598103934665603ull;
  for (const unsigned char *p = (const unsigned char *)value; *p; p++) {
    h ^= *p;
    h *= 1099511628211ull;
  }
  return (i64)(h ? h : 1);
}

intptr_t zan_shared_table_create(const char *name, int32_t capacity,
                                 int32_t key_size, const char *schema) {
  (void)name;
  (void)capacity;
  (void)key_size;
  (void)schema;
  return 0;
}

intptr_t zan_shared_table_create_anon(int32_t capacity, int32_t key_size,
                                      const char *schema) {
  (void)capacity;
  (void)key_size;
  (void)schema;
  return 0;
}

intptr_t zan_shared_table_open(const char *name) {
  (void)name;
  return 0;
}

intptr_t zan_shared_table_attach(i64 os_handle) {
  (void)os_handle;
  return 0;
}

i64 zan_shared_table_handle(intptr_t handle) {
  (void)handle;
  return 0;
}

int32_t zan_shared_table_destroy(intptr_t handle) {
  (void)handle;
  return 0;
}

void zan_shared_table_close(intptr_t handle) { (void)handle; }

int32_t zan_shared_table_set_int(intptr_t handle, const char *key,
                                 const char *column, i64 value) {
  (void)handle;
  (void)key;
  (void)column;
  (void)value;
  return 0;
}

i64 zan_shared_table_get_int(intptr_t handle, const char *key,
                             const char *column) {
  (void)handle;
  (void)key;
  (void)column;
  return 0;
}

int32_t zan_shared_table_try_get_int(intptr_t handle, const char *key,
                                     const char *column, i64 *out_value) {
  (void)handle;
  (void)key;
  (void)column;
  (void)out_value;
  return 0;
}

int32_t zan_shared_table_set_float(intptr_t handle, const char *key,
                                   const char *column, double value) {
  (void)handle;
  (void)key;
  (void)column;
  (void)value;
  return 0;
}

double zan_shared_table_get_float(intptr_t handle, const char *key,
                                  const char *column) {
  (void)handle;
  (void)key;
  (void)column;
  return 0;
}

int32_t zan_shared_table_set_string(intptr_t handle, const char *key,
                                    const char *column, const char *value) {
  (void)handle;
  (void)key;
  (void)column;
  (void)value;
  return 0;
}

const char *zan_shared_table_get_string(intptr_t handle, const char *key,
                                        const char *column) {
  (void)handle;
  (void)key;
  (void)column;
  g_wasm_shared_string[0] = '\0';
  return g_wasm_shared_string;
}

i64 zan_shared_table_increment(intptr_t handle, const char *key,
                               const char *column, i64 delta) {
  (void)handle;
  (void)key;
  (void)column;
  (void)delta;
  return 0;
}

int32_t zan_shared_table_expire(intptr_t handle, const char *key, i64 ttl_ms) {
  (void)handle;
  (void)key;
  (void)ttl_ms;
  return 0;
}

int32_t zan_shared_table_expire_at(intptr_t handle, const char *key,
                                   i64 unix_ms) {
  (void)handle;
  (void)key;
  (void)unix_ms;
  return 0;
}

i64 zan_shared_table_expires_at(intptr_t handle, const char *key) {
  (void)handle;
  (void)key;
  return 0;
}

i64 zan_shared_table_purge_expired(intptr_t handle, i64 now_ms) {
  (void)handle;
  (void)now_ms;
  return 0;
}

int32_t zan_shared_table_rate_allow(intptr_t handle, const char *key,
                                    i64 now_ms, i64 window_ms, i64 limit) {
  (void)handle;
  (void)key;
  (void)now_ms;
  (void)window_ms;
  (void)limit;
  return 0;
}

int32_t zan_shared_table_lock_acquire(intptr_t handle, const char *key,
                                      i64 owner, i64 now_ms, i64 lease_ms) {
  (void)handle;
  (void)key;
  (void)owner;
  (void)now_ms;
  (void)lease_ms;
  return 0;
}

int32_t zan_shared_table_lock_release(intptr_t handle, const char *key,
                                      i64 owner) {
  (void)handle;
  (void)key;
  (void)owner;
  return 0;
}

int32_t zan_shared_table_delete(intptr_t handle, const char *key) {
  (void)handle;
  (void)key;
  return 0;
}

int32_t zan_shared_table_exists(intptr_t handle, const char *key) {
  (void)handle;
  (void)key;
  return 0;
}

i64 zan_shared_table_count(intptr_t handle) {
  (void)handle;
  return 0;
}

void zan_shared_table_clear(intptr_t handle) { (void)handle; }

i64 zan_shared_table_stat(intptr_t handle, int32_t what) {
  (void)handle;
  (void)what;
  return 0;
}

int32_t zan_shared_table_set_int_at(intptr_t handle, i64 key_hash,
                                    const char *column, i64 value) {
  (void)handle;
  (void)key_hash;
  (void)column;
  (void)value;
  return 0;
}

i64 zan_shared_table_get_int_at(intptr_t handle, i64 key_hash,
                                const char *column) {
  (void)handle;
  (void)key_hash;
  (void)column;
  return 0;
}

int32_t zan_shared_table_try_get_int_at(intptr_t handle, i64 key_hash,
                                        const char *column, i64 *out_value) {
  (void)handle;
  (void)key_hash;
  (void)column;
  (void)out_value;
  return 0;
}

i64 zan_shared_table_increment_at(intptr_t handle, i64 key_hash,
                                  const char *column, i64 delta) {
  (void)handle;
  (void)key_hash;
  (void)column;
  (void)delta;
  return 0;
}

i64 zan_shared_table_extreme_at(intptr_t handle, i64 key_hash,
                                const char *column, i64 value,
                                i64 keep_larger) {
  (void)handle;
  (void)key_hash;
  (void)column;
  (void)value;
  (void)keep_larger;
  return 0;
}

int32_t zan_shared_table_set_string_at(intptr_t handle, i64 key_hash,
                                       const char *column, const char *value) {
  (void)handle;
  (void)key_hash;
  (void)column;
  (void)value;
  return 0;
}

const char *zan_shared_table_get_string_at(intptr_t handle, i64 key_hash,
                                           const char *column) {
  (void)handle;
  (void)key_hash;
  (void)column;
  g_wasm_shared_string[0] = '\0';
  return g_wasm_shared_string;
}

int32_t zan_shared_table_match_at(intptr_t handle, i64 key_hash,
                                  const char *column, const char *text) {
  (void)handle;
  (void)key_hash;
  (void)column;
  (void)text;
  return 0;
}

int32_t zan_shared_table_exists_at(intptr_t handle, i64 key_hash) {
  (void)handle;
  (void)key_hash;
  return 0;
}

int32_t zan_shared_table_delete_at(intptr_t handle, i64 key_hash) {
  (void)handle;
  (void)key_hash;
  return 0;
}

i64 zan_gate_new(void) { return 0; }

i64 zan_gate_arm(i64 h) {
  (void)h;
  return 0;
}

i64 zan_gate_prepare(i64 h) {
  (void)h;
  return 0;
}

long long zan_gate_arm_ms(long long h, long long ms) {
  (void)h;
  (void)ms;
  return 0;
}

void zan_gate_signal(i64 h) { (void)h; }

void zan_gate_signal_all(i64 h) { (void)h; }

void zan_gate_free(i64 h) { (void)h; }

void zan_gate_ticket_signal_and_release(i64 h, i64 ticket) {
  (void)h;
  (void)ticket;
}

long long zan_io_socket_send(long long sock, const char *buf, long long len,
                             int flags) {
  (void)sock;
  (void)buf;
  (void)flags;
  return len ? -1 : 0;
}

long long zan_io_socket_recv(long long sock, char *buf, long long len,
                             int flags) {
  (void)sock;
  (void)buf;
  (void)flags;
  return len ? -1 : 0;
}

int zan_io_socket_ready(long long sock, int write_ready) {
  (void)sock;
  (void)write_ready;
  return 0;
}

int zan_io_socket_alive(long long sock) {
  (void)sock;
  return 0;
}

void zan_io_close_notify(long long sock) { (void)sock; }

int zan_io_connect_status(long long sock) {
  (void)sock;
  return -1;
}

const char *zan_io_socket_peer_ip(long long sock) {
  (void)sock;
  g_wasm_shared_string[0] = '\0';
  return g_wasm_shared_string;
}

int zan_io_socket_peer_ip_into(long long sock, char *buf, int cap) {
  (void)sock;
  if (buf && cap > 0)
    buf[0] = '\0';
  return -1;
}

void zan_io_socket_cleanup(void) {}

int32_t zan_io_resolve_ipv4(const char *hostname) {
  (void)hostname;
  return 0;
}

int zan_io_resolve_sa(const char *name, int port, void *buf, int cap) {
  (void)name;
  (void)port;
  (void)buf;
  (void)cap;
  return -1;
}

int zan_io_resolve_all(const char *name, int port, void *buf, int cap) {
  (void)name;
  (void)port;
  (void)buf;
  (void)cap;
  return -1;
}

long long zan_io_resolve_all_async(long long name, int port, long long buf,
                                   int cap) {
  (void)name;
  (void)port;
  (void)buf;
  (void)cap;
  return -1;
}

long long zan_io_connect_sa(long long sock, const void *sa, int len,
                            int timeout_ms) {
  (void)sock;
  (void)sa;
  (void)len;
  (void)timeout_ms;
  return -1;
}

int zan_io_sockaddr_family(const void *sa, int len) {
  (void)sa;
  (void)len;
  return 0;
}

int zan_io_sockaddr_is_safe(const void *sa, int len, int allow_loopback) {
  (void)sa;
  (void)len;
  (void)allow_loopback;
  return 0;
}

int zan_io_sockaddr_is_safe_ex(const void *sa, int len, int allow_loopback,
                               int allow_private) {
  (void)sa;
  (void)len;
  (void)allow_loopback;
  (void)allow_private;
  return 0;
}

const char *zan_io_sockaddr_ip_str(const void *sa) {
  (void)sa;
  g_wasm_shared_string[0] = '\0';
  return g_wasm_shared_string;
}

int zan_io_sockaddr_ip_str_into(int sa, long long buf, int cap) {
  (void)sa;
  if (buf && cap > 0)
    ((char *)(uintptr_t)buf)[0] = '\0';
  return -1;
}

int _setjmp(void *env) {
  (void)env;
  return 0;
}

void *TLS_server_method(void) { return 0; }
void *TLS_client_method(void) { return 0; }

void *SSL_CTX_new(const void *method) {
  (void)method;
  return 0;
}
void SSL_CTX_free(void *ctx) { (void)ctx; }
int SSL_CTX_use_certificate_chain_file(void *ctx, const char *file) {
  (void)ctx;
  (void)file;
  return 0;
}
int SSL_CTX_use_PrivateKey_file(void *ctx, const char *file, int type) {
  (void)ctx;
  (void)file;
  (void)type;
  return 0;
}
int SSL_CTX_check_private_key(const void *ctx) {
  (void)ctx;
  return 0;
}
void SSL_CTX_set_verify(void *ctx, int mode, const void *cb) {
  (void)ctx;
  (void)mode;
  (void)cb;
}
int SSL_CTX_set_default_verify_paths(void *ctx) {
  (void)ctx;
  return 0;
}
int SSL_CTX_load_verify_locations(void *ctx, const char *cafile,
                                  const char *capath) {
  (void)ctx;
  (void)cafile;
  (void)capath;
  return 0;
}
void *SSL_CTX_get_cert_store(const void *ctx) {
  (void)ctx;
  return 0;
}

void *SSL_new(const void *ctx) {
  (void)ctx;
  return 0;
}
void SSL_free(void *ssl) { (void)ssl; }
void SSL_set_bio(void *ssl, void *rbio, void *wbio) {
  (void)ssl;
  (void)rbio;
  (void)wbio;
}
void SSL_set_accept_state(void *ssl) { (void)ssl; }
void SSL_set_connect_state(void *ssl) { (void)ssl; }
int SSL_do_handshake(void *ssl) {
  (void)ssl;
  return -1;
}
int SSL_read(void *ssl, void *buf, int num) {
  (void)ssl;
  (void)buf;
  (void)num;
  return -1;
}
int SSL_write(void *ssl, const void *buf, int num) {
  (void)ssl;
  (void)buf;
  (void)num;
  return -1;
}
int SSL_get_error(const void *ssl, int ret) {
  (void)ssl;
  (void)ret;
  return 1;
}
int SSL_set_verify(void *ssl, int mode, const void *cb) {
  (void)ssl;
  (void)mode;
  (void)cb;
  return 0;
}
int SSL_shutdown(void *ssl) {
  (void)ssl;
  return 0;
}
long SSL_ctrl(void *ssl, int cmd, long larg, void *parg) {
  (void)ssl;
  (void)cmd;
  (void)larg;
  (void)parg;
  return 0;
}
void *SSL_get0_param(void *ssl) {
  (void)ssl;
  return 0;
}
long long SSL_get_verify_result(const void *ssl) {
  (void)ssl;
  return 20; /* X509_V_ERR_APPLICATION_VERIFICATION */
}
void *SSL_get1_peer_certificate(const void *ssl) {
  (void)ssl;
  return 0;
}

long long ERR_get_error(void) { return 0; }
void *d2i_X509(void **px, const unsigned char **pp, long len) {
  (void)px;
  (void)pp;
  (void)len;
  return 0;
}
int X509_STORE_add_cert(void *store, const void *x) {
  (void)store;
  (void)x;
  return 0;
}
void X509_free(void *x) { (void)x; }
const char *X509_get_issuer_name(const void *x) {
  (void)x;
  return "";
}
const char *X509_get_subject_name(const void *x) {
  (void)x;
  return "";
}
int X509_NAME_oneline(const void *name, unsigned char *buf, int size) {
  (void)name;
  if (buf && size > 0)
    buf[0] = '\0';
  return 0;
}
int X509_VERIFY_PARAM_set1_host(void *param, const char *name, long long len) {
  (void)param;
  (void)name;
  (void)len;
  return 0;
}
int X509_VERIFY_PARAM_set1_ip_asc(void *param, const char *ipasc) {
  (void)param;
  (void)ipasc;
  return 0;
}
void X509_VERIFY_PARAM_set_hostflags(void *param, long long flags) {
  (void)param;
  (void)flags;
}
const char *X509_VERIFY_PARAM_get0_name(const void *param) {
  (void)param;
  return "";
}

void *BIO_new(const void *method) {
  (void)method;
  return 0;
}
void *BIO_s_mem(void) { return 0; }
int BIO_write(void *bio, const void *data, int dlen) {
  (void)bio;
  (void)data;
  (void)dlen;
  return -1;
}
int BIO_read(void *bio, void *data, int dlen) {
  (void)bio;
  (void)data;
  (void)dlen;
  return -1;
}
int BIO_ctrl_pending(const void *bio) {
  (void)bio;
  return 0;
}
const void *X509_get_X509_PUBKEY(const void *x) {
  (void)x;
  return 0;
}
int i2d_X509_PUBKEY(const void *pubkey, unsigned char **pp) {
  (void)pubkey;
  (void)pp;
  return 0;
}
void CRYPTO_free(long long p, int file, int line) {
  (void)file;
  (void)line;
  free((void *)(uintptr_t)p);
}

typedef void (*zan_co_step)(void *frame);

static void zan_wasm_co_fail(void *frame, zan_co_step step) {
  if (frame && step)
    step(frame);
}

void zan_io_wait_co(long long fd, int interest, void *frame, zan_co_step step) {
  (void)fd;
  (void)interest;
  zan_wasm_co_fail(frame, step);
}

void zan_io_recv_co(long long fd, void *buf, int len, void *frame,
                    zan_co_step step, long long *out_n) {
  (void)fd;
  (void)buf;
  (void)len;
  if (out_n)
    *out_n = -1;
  zan_wasm_co_fail(frame, step);
}

void zan_io_accept_co(long long fd, void *frame, zan_co_step step,
                      long long *out_sock) {
  (void)fd;
  if (out_sock)
    *out_sock = -1;
  zan_wasm_co_fail(frame, step);
}

void zan_io_resolve_co(const void *name, int port, void *buf, int cap,
                       void *frame, zan_co_step step, int *out_n) {
  (void)name;
  (void)port;
  (void)buf;
  (void)cap;
  if (out_n)
    *out_n = -1;
  zan_wasm_co_fail(frame, step);
}

void zan_io_resolve_sa_co(const void *name, int port, void *buf, int cap,
                          void *frame, zan_co_step step, int *out_len) {
  (void)name;
  (void)port;
  (void)buf;
  (void)cap;
  if (out_len)
    *out_len = -1;
  zan_wasm_co_fail(frame, step);
}

void zan_rt_blocking_co(void *fn, int32_t argc, long long a0, long long a1,
                        long long a2, long long a3, void *frame,
                        zan_co_step step, long long *out) {
  (void)fn;
  (void)argc;
  (void)a0;
  (void)a1;
  (void)a2;
  (void)a3;
  if (out)
    *out = 0;
  zan_wasm_co_fail(frame, step);
}

int system(const char *cmd) {
  (void)cmd;
  return -1;
}

int32_t zan_proc_run_safe(const char *exe, const char **args, int32_t argc) {
  (void)exe;
  (void)args;
  (void)argc;
  return -1;
}

int32_t zan_proc_start_detached_safe(const char *exe, const char **args,
                                     int32_t argc) {
  (void)exe;
  (void)args;
  (void)argc;
  return -1;
}

int32_t zan_proc_capture_safe(const char *exe, const char **args, int32_t argc,
                              char **out_buf, int32_t *out_len,
                              int32_t *exit_code) {
  (void)exe;
  (void)args;
  (void)argc;
  if (out_buf)
    *out_buf = NULL;
  if (out_len)
    *out_len = 0;
  if (exit_code)
    *exit_code = -1;
  return -1;
}

void zan_proc_free_buf(char *buf) {
  if (buf)
    free(buf);
}

long long zan_mmap_create(const char *name, long long size) {
  (void)name;
  (void)size;
  return 0;
}

long long zan_mmap_open(const char *name, long long size) {
  (void)name;
  (void)size;
  return 0;
}

long long zan_mmap_from_file(const char *path, long long size) {
  (void)path;
  (void)size;
  return 0;
}

long long zan_mmap_map(long long handle, long long size) {
  (void)handle;
  (void)size;
  return 0;
}

long long zan_mmap_unmap(long long ptr, long long size) {
  (void)ptr;
  (void)size;
  return 0;
}

long long zan_mmap_flush(long long ptr, long long size) {
  (void)ptr;
  (void)size;
  return 0;
}

long long zan_mmap_close(long long handle) {
  (void)handle;
  return 0;
}

long long zan_mmap_unlink(const char *name) {
  (void)name;
  return 0;
}

void zan_ui_thread_set(void) {}
int32_t zan_ui_thread_check(void) { return 1; }
void zan_ui_thread_assert(const char *msg) { (void)msg; }
