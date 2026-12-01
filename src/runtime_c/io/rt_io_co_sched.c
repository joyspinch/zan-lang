/* rt_io_co_sched.c: M:N 协程调度引擎、工作线程池与时间片监控实现 */
/* 跨平台原语 shim 已自包含（rt_io_posix_compat.c），不再依赖拼接巧合。 */
/* UNITY-ORDER: after io/rt_io_posix_compat.c */
/* UNITY-ORDER: after io/rt_io_co_pool.c —— 调度引擎消费 co_pool 的文件级
 * static（co_self 等） */

#if defined(_WIN32) || defined(__linux__) || defined(__APPLE__)
int zan_co_poll(void) {
  zan_co_worker_t *w = co_self();
  if (!w)
    return 0;
  if ((++w->poll_tick & (ZAN_POLL_GATE - 1)) != 0)
    return 0;
  long long q = zan_co_quantum_ms();
  if (q <= 0)
    return 0;
  long long now = zan_co_precise_us();
  if (w->slice_start_us <= 0) {
    w->slice_start_us = now;
    return 0;
  }
  return (now - w->slice_start_us >= q * 1000) ? 1 : 0;
}

static void co_stats_dump(void);

/* ---- 非 worker 线程的根驱动等待（zan_co_sched_run_until） ----
 *
 * 主线程 / 同步代码 await 一个 async 调用时，子协程交给 worker 跑，调用线程
 * 只能等 DONE。曾用 Sleep(0)×512 + Sleep(1) 轮询：子协程几微秒就跑完，
 * 等待者却要睡满 1ms 才看见——同步上下文里每个 await 固定 ~1ms。
 *
 * 现在：等待者短暂自旋后登记 g_co_ext_waiters 并阻塞在条件变量上；co_run
 * 每跑完一步，若有登记的等待者就广播一次（DONE 只在协程步内发布，而协程步
 * 都经 co_run 执行）。等待者被唤醒后自己复查 DONE。没有等待者时 co_run 只
 * 多一次原子读。
 *
 * 次序：完成方"发布 DONE → 读 g_co_ext_waiters"之间隔着 g_co_running 的
 * 全屏障 RMW，等待方"g_co_ext_waiters++（seq_cst）→ 持锁读 DONE"，两边必有
 * 一方看见对方；限时等待只作兜底，不承担正确性。
 *
 * 只唤醒等的那一帧：服务端主线程整个生命期都挂在这里等根任务，原先每个协程
 * 步都要拿 g_co_ext_mx 广播一次（还把主线程叫醒复查），多 worker 在这把锁上
 * 排队。等待方在登记 waiters **之前**把 done 指针写进槽位；done 是被等帧帧头
 * 第 4 个字段（ASYNC_FRAME_DONE），co_run 跑完帧 F 的一步后只在某个槽位的
 * done 落在 [F, F+SPAN) 时才广播——只比地址、不解引用（等待方可能已返回并
 * 释放帧）。DONE 只在该帧自己的步内发布，所以不会漏；槽位满时退回逢步广播。 */
static volatile LONG g_co_ext_waiters;
#define ZAN_CO_EXT_SLOTS     8
#define ZAN_CO_EXT_DONE_SPAN 64
static const volatile int *volatile g_co_ext_slot[ZAN_CO_EXT_SLOTS];
static volatile LONG g_co_ext_overflow;
#if defined(_WIN32)
static SRWLOCK            g_co_ext_lock = SRWLOCK_INIT;
static CONDITION_VARIABLE g_co_ext_cv   = CONDITION_VARIABLE_INIT;
#define co_cpu_relax() YieldProcessor()
#else
static pthread_mutex_t g_co_ext_mx = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t  g_co_ext_cv = PTHREAD_COND_INITIALIZER;
#if defined(__aarch64__) || defined(__arm__)
#define co_cpu_relax() __asm__ __volatile__("yield" ::: "memory")
#elif defined(__x86_64__) || defined(__i386__)
#define co_cpu_relax() __builtin_ia32_pause()
#else
#define co_cpu_relax() __asm__ __volatile__("" ::: "memory")
#endif
#endif

static void co_ext_wake(const void *frame) {
    if (__atomic_load_n(&g_co_ext_waiters, __ATOMIC_SEQ_CST) <= 0) return;
    if (__atomic_load_n(&g_co_ext_overflow, __ATOMIC_SEQ_CST) <= 0) {
        int hit = 0;
        for (int i = 0; i < ZAN_CO_EXT_SLOTS && !hit; i++) {
            const volatile int *d = __atomic_load_n(&g_co_ext_slot[i], __ATOMIC_SEQ_CST);
            hit = d && (uintptr_t)d - (uintptr_t)frame < ZAN_CO_EXT_DONE_SPAN;
        }
        if (!hit) return;
    }
#if defined(_WIN32)
    AcquireSRWLockExclusive(&g_co_ext_lock);
    WakeAllConditionVariable(&g_co_ext_cv);
    ReleaseSRWLockExclusive(&g_co_ext_lock);
#else
    pthread_mutex_lock(&g_co_ext_mx);
    pthread_cond_broadcast(&g_co_ext_cv);
    pthread_mutex_unlock(&g_co_ext_mx);
#endif
}

#define ZAN_CO_EXT_SPIN      2048
#define ZAN_CO_EXT_BACKSTOP_MS 20

static void co_ext_wait(const volatile int *done) {
    for (int i = 0; i < ZAN_CO_EXT_SPIN; i++) {
        if (__atomic_load_n(done, __ATOMIC_ACQUIRE) != 0) return;
        co_cpu_relax();
    }
    int slot = -1;
    for (int i = 0; i < ZAN_CO_EXT_SLOTS; i++) {
        const volatile int *empty = NULL;
        if (__atomic_compare_exchange_n(&g_co_ext_slot[i], &empty, done, 0,
                                        __ATOMIC_SEQ_CST, __ATOMIC_SEQ_CST)) {
            slot = i;
            break;
        }
    }
    if (slot < 0) __atomic_add_fetch(&g_co_ext_overflow, 1, __ATOMIC_SEQ_CST);
    __atomic_add_fetch(&g_co_ext_waiters, 1, __ATOMIC_SEQ_CST);
#if defined(_WIN32)
    AcquireSRWLockExclusive(&g_co_ext_lock);
    while (__atomic_load_n(done, __ATOMIC_SEQ_CST) == 0)
        SleepConditionVariableSRW(&g_co_ext_cv, &g_co_ext_lock,
                                  ZAN_CO_EXT_BACKSTOP_MS, 0);
    ReleaseSRWLockExclusive(&g_co_ext_lock);
#else
    pthread_mutex_lock(&g_co_ext_mx);
    while (__atomic_load_n(done, __ATOMIC_SEQ_CST) == 0) {
#if defined(__APPLE__)
        struct timespec rel = { 0, ZAN_CO_EXT_BACKSTOP_MS * 1000000L };
        pthread_cond_timedwait_relative_np(&g_co_ext_cv, &g_co_ext_mx, &rel);
#else
        struct timespec ts;
        clock_gettime(CLOCK_REALTIME, &ts);
        ts.tv_nsec += ZAN_CO_EXT_BACKSTOP_MS * 1000000L;
        if (ts.tv_nsec >= 1000000000L) { ts.tv_sec++; ts.tv_nsec -= 1000000000L; }
        pthread_cond_timedwait(&g_co_ext_cv, &g_co_ext_mx, &ts);
#endif
    }
    pthread_mutex_unlock(&g_co_ext_mx);
#endif
    __atomic_sub_fetch(&g_co_ext_waiters, 1, __ATOMIC_SEQ_CST);
    if (slot >= 0) __atomic_store_n(&g_co_ext_slot[slot], NULL, __ATOMIC_SEQ_CST);
    else __atomic_sub_fetch(&g_co_ext_overflow, 1, __ATOMIC_SEQ_CST);
}

void zan_co_sched_init(void) {
  if (!g_co_inited) {
    InitializeCriticalSection(&g_co_lock);
    InitializeCriticalSection(&g_inj_lock);
    atexit(co_stats_dump);
    g_co_inited = 1;
  }
  int nw = co_worker_count();
  if (nw > g_wk_cap) {
    if (g_wk) {
      for (int i = 0; i < g_wk_cap; i++)
        DeleteCriticalSection(&g_wk[i].queue_lock);
      free(g_wk);
    }
    g_wk = (zan_co_worker_t *)calloc((size_t)nw, sizeof(zan_co_worker_t));
    if (!g_wk)
      zan_rt_fatal("oom", "co_sched: worker table alloc failed");
    for (int i = 0; i < nw; i++)
      InitializeCriticalSection(&g_wk[i].queue_lock);
    g_wk_cap = nw;
  }
  g_co_workers = nw;
  g_rq_head = g_rq_tail = NULL;
  zan_timer_runtime_reset();
  zan_timer_set_ready_hook(zan_co_ready);
  g_co_running = 0;
  g_co_parked = 0;
  g_co_searching = 0;
  InterlockedExchange(&g_co_stop, 0);
  InterlockedExchange(&g_co_pool_live, 0);
  __atomic_store_n(&g_co_pool_gen, 0, __ATOMIC_RELEASE);
  g_io_shards_live = 0;
  g_timer_owner = 0;
  g_timer_pumped_us = 0;
  g_timer_next_ms = -1;
  EnterCriticalSection(&g_inj_lock);
  while (g_inj_head) {
    zan_co_node *n = g_inj_head;
    g_inj_head = n->next;
    n->next = g_inj_free;
    g_inj_free = n;
  }
  g_inj_tail = NULL;
  g_inj_len = 0;
  g_inj_push_ext = 0;
  LeaveCriticalSection(&g_inj_lock);
  for (int i = 0; i < g_co_workers; i++) {
    zan_co_worker_t *w = &g_wk[i];
    w->head = w->tail = 0;
    __atomic_store_n(&w->lifo_full, 0, __ATOMIC_RELEASE);
    w->lifo_budget = ZAN_LIFO_BUDGET;
    w->index = i;
    w->searching = 0;
    w->parked = 0;
    w->tick = 0;
    w->rng = 0x9e3779b9u ^ (unsigned)(i * 2654435761u);
    memset(&w->st, 0, sizeof(w->st));
    w->cnt_act = 0;
    w->cnt_out = 0;
  }
  g_co_cnt_ext.act = 0;
  g_co_cnt_ext.out = 0;
  memset((void *)g_co_nonempty, 0, sizeof(g_co_nonempty));
}

static int co_search_begin(zan_co_worker_t *w) {
  if (w->searching)
    return 1;
  LONG s = co_load(&g_co_searching);
  if (2 * s >= g_co_workers)
    return 0;
  InterlockedIncrement(&g_co_searching);
  w->searching = 1;
  return 1;
}

static void co_search_end(zan_co_worker_t *w, int found) {
  if (!w->searching)
    return;
  w->searching = 0;
  if (InterlockedDecrement(&g_co_searching) == 0 && found)
    co_notify();
}

static int co_steal(zan_co_worker_t *w, zan_co_task *out) {
  if (g_co_workers <= 1)
    return 0;
  if (!co_any_nonempty_other(w->index) && co_load(&g_inj_len) <= 0)
    return 0;
  if (!co_search_begin(w))
    return 0;
  for (int round = 0; round < ZAN_STEAL_ROUNDS; round++) {
    int start = (int)(co_rand(w) % (unsigned)g_co_workers);
    for (int k = 0; k < g_co_workers; k++) {
      int idx = (start + k) % g_co_workers;
      if (idx == w->index)
        continue;
      if (lq_steal(&g_wk[idx], w, out))
        return 1;
    }
    if (inj_pop(out))
      return 1;
  }
  return 0;
}

static void co_poll_io(zan_co_worker_t *w, long long timeout_ms, int parked);

static int co_next_task(zan_co_worker_t *w, zan_co_task *out) {
  int global_tick = ++w->tick % ZAN_GLOBAL_TICK == 0;
  /* Local work can stay runnable indefinitely. Poll its IO shard on the
   * same cadence as the global queue, including during nested dispatch. */
  if (global_tick && zan_io_has_pending())
    co_poll_io(w, 0, 0);
  if (global_tick && co_load(&g_inj_len) > 0) {
    zan_co_task batch[ZAN_INJ_BATCH];
    int n = inj_pop_batch(batch, ZAN_INJ_BATCH);
    if (n > 0) {
      w->lifo_budget = ZAN_LIFO_BUDGET;
      w->st.inj_pop += (unsigned long long)n;
      if (n > 1)
        lq_push_batch(w, batch + 1, (long long)(n - 1));
      *out = batch[0];
      return 1;
    }
  }
  if (__atomic_load_n(&w->lifo_full, __ATOMIC_ACQUIRE)) {
    if (w->lifo_budget > 0) {
      *out = w->lifo;
      __atomic_store_n(&w->lifo_full, 0, __ATOMIC_RELEASE);
      w->lifo_budget--;
      w->st.lifo_hit++;
      return 1;
    }
    lq_push(w, w->lifo);
    __atomic_store_n(&w->lifo_full, 0, __ATOMIC_RELEASE);
    w->st.lifo_demote++;
  }
  w->lifo_budget = ZAN_LIFO_BUDGET;
  if (lq_pop(w, out)) {
    w->st.lq_pop++;
    return 1;
  }
  if (inj_pop(out)) {
    w->st.inj_pop++;
    return 1;
  }
  if (co_steal(w, out)) {
    w->st.steal_ok++;
    return 1;
  }
  w->st.steal_fail++;
  return 0;
}

static int co_has_runnable(void) {
  if (co_load(&g_inj_len) > 0)
    return 1;
  for (int i = 0; i < g_co_workers; i++) {
    zan_co_worker_t *w = &g_wk[i];
    if (__atomic_load_n(&w->lifo_full, __ATOMIC_ACQUIRE))
      return 1;
    if (__atomic_load_n(&w->tail, __ATOMIC_ACQUIRE) !=
        __atomic_load_n(&w->head, __ATOMIC_ACQUIRE))
      return 1;
  }
  return 0;
}

static long long co_pump_timers(void);

static void co_retire_dead_frame(void *frame, long long sched_bits) {
  if (sched_bits & CO_FAST_DEAD) {
    zan_co_frame_prefix_t *pfx = (zan_co_frame_prefix_t *)frame - 1;
    if (pfx->magic != ZAN_CO_FRAME_MAGIC)
      abort();
    if ((pfx->class_idx & 0x80000000U) == 0U) {
      co_frame_recycle(frame);
    } else {
      zan_task_retire(frame, co_frame_recycle);
    }
    return;
  }
  zan_task_retire(frame, free);
}

static void co_run(zan_co_worker_t *w, zan_co_task *t) {
  zan_co_fhdr *h = co_hdr(t->frame);
  long long s = __atomic_load_n(&h->sched, __ATOMIC_ACQUIRE);
  for (;;) {
    if (s & CO_DEAD) {
      co_retire_dead_frame(t->frame, s);
      co_cnt_add(w, +1, -1);
      return;
    }
    long long n = (s & ~(CO_QUEUED | CO_NOTIFIED | CO_SELFQ)) | CO_RUNNING;
    if (__atomic_compare_exchange_n(&h->sched, &s, n, 0, __ATOMIC_ACQ_REL,
                                    __ATOMIC_ACQUIRE))
      break;
  }
  InterlockedIncrement(&g_co_running);
  w->st.ran++;
  co_trace("run", t->frame);
  if ((w->st.ran & 31u) == 0 && zan_timer_pending() > 0)
    co_pump_timers();
  /* 嵌套运行要保住外层的 cur 与 slice_start_us。 */
  void *prev_cur = w->cur;
  long long prev_slice = w->slice_start_us;
  w->slice_start_us = 0;
  w->cur = t->frame;
  zan_task_run_profiled(t->frame, t->step);
  w->cur = prev_cur;
  w->slice_start_us = prev_slice;
  co_trace("done", t->frame);
  for (;;) {
    s = __atomic_load_n(&h->sched, __ATOMIC_ACQUIRE);
    if (s & CO_DEAD) {
      co_retire_dead_frame(t->frame, s);
      break;
    }
    if (s & CO_NOTIFIED) {
      zan_co_step_t step = __atomic_load_n(&h->pending, __ATOMIC_RELAXED);
      int selfq = (s & CO_SELFQ) != 0;
      if (!__atomic_compare_exchange_n(&h->sched, &s, CO_QUEUED, 0,
                                       __ATOMIC_ACQ_REL, __ATOMIC_ACQUIRE))
        continue;
      if (selfq) {
        zan_co_task rq;
        rq.frame = t->frame;
        rq.step = step ? step : t->step;
        co_cnt_add(w, +1, +1);
        lq_push(w, rq);
        w->st.selfq++;
      } else {
        co_submit(t->frame, step ? step : t->step);
      }
      break;
    }
    if (__atomic_compare_exchange_n(&h->sched, &s, 0LL, 0, __ATOMIC_ACQ_REL,
                                    __ATOMIC_ACQUIRE))
      break;
  }
  InterlockedDecrement(&g_co_running);
  co_ext_wake(t->frame);
  co_cnt_add(w, +1, -1);
}

/* 派发到期定时器并返回下一截止剩余毫秒数 */
static long long co_pump_timers_now(void) {
  if (InterlockedCompareExchange(&g_timer_owner, 1, 0) != 0) {
    long long live = zan_timer_next_timeout();
    if (live > 0)
      return live;
    long long cached = __atomic_load_n(&g_timer_next_ms, __ATOMIC_ACQUIRE);
    return (cached <= 0) ? 1 : cached;
  }
  InterlockedIncrement(&g_co_running);
  zan_timer_dispatch_due();
  long long next = zan_timer_next_timeout();
  __atomic_store_n(&g_timer_next_ms, next, __ATOMIC_RELEASE);
  __atomic_store_n(&g_timer_pumped_us, zan_co_precise_us(), __ATOMIC_RELEASE);
  InterlockedDecrement(&g_co_running);
  InterlockedExchange(&g_timer_owner, 0);
  return next;
}

static long long co_pump_timers(void) {
  long long now = zan_co_precise_us();
  if (now - __atomic_load_n(&g_timer_pumped_us, __ATOMIC_ACQUIRE) >= 1000)
    return co_pump_timers_now();
  long long cached = __atomic_load_n(&g_timer_next_ms, __ATOMIC_ACQUIRE);
  return (cached == 0) ? 1 : cached;
}

/* Poll the worker's own shard. Only a caller that published a park may
 * remove it. IO completions still publish ready work before dropping owners. */
static void co_poll_io(zan_co_worker_t *w, long long timeout_ms, int parked) {
  if (timeout_ms > 0x7FFFFFFF)
    timeout_ms = 0x7FFFFFFF;
  DWORD to = (timeout_ms < 0) ? INFINITE : (DWORD)timeout_ms;
#if defined(_WIN32)
  OVERLAPPED_ENTRY entries[64];
  ULONG removed = 0;
  if (g_blocking_wake_lost && InterlockedExchange(&g_blocking_wake_lost, 0)) {
    if (parked) {
      co_park_end(w);
      parked = 0;
    }
    dns_drain();
    to = 0;
  }
  BOOL ok = GetQueuedCompletionStatusEx(io_shard(co_worker_shard(w->index)),
                                        entries, 64, &removed, to, FALSE);
  if (parked)
    co_park_end(w);
  if (!ok) {
    dns_timeout_scan();
    rto_timeout_scan();
    dns_drain();
    return;
  }
  zan_co_task_t ready_batch[64];
  int16_t comp_shards[64];
  size_t ready_count = 0;
  size_t completed_count = 0;
  for (ULONG i = 0; i < removed; i++) {
    if (entries[i].lpOverlapped == NULL) {
      if (entries[i].lpCompletionKey != ZAN_WAKE_KEY) {
        dns_drain();
      }
      continue;
    }
    zan_io_op_t *op =
        CONTAINING_RECORD(entries[i].lpOverlapped, zan_io_op_t, ov);
    void *co = op->co;
    zan_co_step_t step = op->step;
    int16_t op_shard = op->shard;
    IOTRACE("poll_op op=%p kind=%d bytes=%lu status=%llu", (void *)op, op->kind,
            (unsigned long)entries[i].dwNumberOfBytesTransferred,
            (unsigned long long)entries[i].Internal);
    io_complete_op(op, entries[i].dwNumberOfBytesTransferred,
                   entries[i].Internal);
    op_free(op);
    comp_shards[completed_count++] = op_shard;
    if (step && co) {
      ready_batch[ready_count].frame = co;
      ready_batch[ready_count].step = step;
      ready_count++;
    }
  }
  if (ready_count > 0) {
    zan_co_ready_batch(ready_batch, ready_count);
  }
  /* Pending IO owns scheduler liveness until ready publication. A different
   * worker can otherwise stop the pool in the dequeue-to-enqueue gap. Only
   * the captured count is used here: consumers may already rearm/free frames.
   */
  for (size_t k = 0; k < completed_count; k++) {
    IO_CNT_DEC_SHARD(comp_shards[k]);
  }
  if (!parked) {
    /* A steady completion stream must still advance pending deadlines. */
    if (g_blocking_inflight > 0)
      dns_timeout_scan();
    if (io_has_pending_shards())
      rto_timeout_scan();
  }
#else
  STRACE("w%d waitio enter to=%lld haspend=%d", w->index, (long long)to,
         zan_io_has_pending());
  /* 停泊在本分片的 poll fd 上（wake fd 已登记其中），没有登记的 I/O 时也
   * 一样——co_notify 写 wake fd 才能把它叫醒。分片未开（poll fd 无效）时
   * 退回定时睡眠，免得 kevent/epoll_wait 立即失败空转。 */
  int shard = io_thread_shard();
  int polled;
  if (parked && g_ioshard[shard].poll_fd >= 0) {
    g_io_fast_budget = ZAN_IO_FAST_BURST;
    polled = io_poll_shard_ex(shard, to == INFINITE ? -1 : (int64_t)to, 1);
  } else {
    polled = zan_io_pump_timeout(to == INFINITE ? -1 : (int64_t)to);
  }
  if (parked)
    co_park_end(w);
  STRACE("w%d waitio ret=%d", w->index, polled);
  if (polled < 0) {
    dns_timeout_scan();
    zan_io_shard_t *psh = &g_ioshard[io_thread_shard()];
    shard_lock(psh);
    rto_timeout_scan(psh);
    shard_unlock(psh);
    dns_drain();
  } else if (!parked && g_blocking_inflight > 0) {
    dns_timeout_scan();
  }
#endif
}

static void co_wait_io(zan_co_worker_t *w, long long timeout_ms) {
  co_poll_io(w, timeout_ms, 1);
}

static int co_all_idle(void) {
  if (co_cnt_outstanding() != 0 || co_load(&g_co_running) != 0 ||
      zan_io_has_pending() || zan_timer_pending() != 0)
    return 0;
  int idle;
  EnterCriticalSection(&g_co_lock);
  idle = !(zan_timer_pending() != 0 || co_cnt_outstanding() != 0 ||
           co_load(&g_co_running) != 0 || zan_io_has_pending() ||
           co_has_runnable());
  LeaveCriticalSection(&g_co_lock);
  return idle;
}

static void co_pool_retire(zan_co_worker_t *w);

#if defined(_WIN32)
static volatile LONG g_co_timeperiod_done = 0;
static void co_timeperiod_raise(void) {
  if (InterlockedExchange(&g_co_timeperiod_done, 1))
    return;
  HMODULE mm = LoadLibraryA("winmm.dll");
  if (!mm)
    return;
  ULONG(WINAPI * begin)(UINT) =
      (ULONG(WINAPI *)(UINT))(void *)GetProcAddress(mm, "timeBeginPeriod");
  if (begin)
    begin(1);
}
#else
static void co_timeperiod_raise(void) {}
#endif

/* 跑掉当前 worker 队列里就绪的任务。
 *
 * 同步等待期间（zan_co_sync_sleep）必须做这件事：派发到期定时器只是把
 * 协程标记成"就绪"并入队，没人执行它它就不会跑。单 worker 下唯一的
 * worker 正卡在同步等待里，所以等待者自己得顶上 worker 的活。
 *
 * 每轮限批，跑完回到等待循环检查同步等待的截止时间。
 */
static void co_run_ready_tasks(void) {
  zan_co_worker_t *w = co_self();
  if (!w)
    return;
  for (int i = 0; i < 64; i++) {
    zan_co_task t;
    int found = co_next_task(w, &t);
    co_search_end(w, found);
    if (!found)
      return;
    co_run(w, &t);
  }
}

/* 同步上下文里的定时等待：等 ms 毫秒，期间**继续派发到期定时器**。
 *
 * 背景（A470）：编译器把非 async 方法里的 `await Task.Delay(ms)` 降级成
 * 同步休眠。原来的实现是裸的 Sleep / poll——**整段占住调用线程**：
 * 单 worker 下，这段时间里其它协程的定时器要等它结束才能被派发。
 * 实测：主协程同步睡 500ms，另一个协程 200ms 的定时器到 531ms 才到期
 * （应 200ms）。
 *
 * 修法：把一次长睡拆成**按下一个定时器截止时间切片**的等待，每片醒来
 * 做两件事：派发到期定时器，再把被唤醒的协程跑起来。于是 200ms 的定时器
 * 在 200ms 准时到期，500ms 的同步等待本身也照样等到 500ms。
 *
 * 实测（单 worker）：一个协程在 async 内部同步睡 500ms，另一个协程
 * 200ms 的定时器从 503ms（改前）回到 204ms（改后）。
 *
 * 派发用 zan_timer_dispatch_due_wait（rt_timer.c）：它对 delay 定时器调
 * ready 钩子把协程唤醒，跨线程安全。
 */
void zan_co_sync_sleep(long long ms) {
  if (ms <= 0)
    return;
  long long deadline = zan_co_precise_us() + ms * 1000;
  for (;;) {
    /* 1) 派发到期定时器——同步等待期间，别的协程的定时器照样按时
     * 被唤醒。用 _wait 变体：别的线程正在派发时**等它结束**再派
     *（普通版会跳过，跳过就等于没修）。 */
    zan_timer_dispatch_due_wait();

    /* 2) **把被唤醒的协程跑起来**——这一步不能少。派发只是把协程
     * 标记成"就绪"并入队；没人去执行它，它照样不会跑。单 worker
     * 下唯一的 worker 正卡在这次同步等待里，所以这里要自己顶上
     * worker 的活：取一个就绪任务跑起来。
     * 多 worker 时这段是多余的（别的 worker 会跑），但跑掉也无害——
     * 协程本来就要有人跑。 */
    co_run_ready_tasks();

    long long remain_us = deadline - zan_co_precise_us();
    if (remain_us <= 0)
      return;

    /* 3) 下一个定时器的截止：睡到它为止，醒来后先把它派发掉再继续
     * 睡。没有定时器时（next < 0）就一路睡到 deadline。 */
    long long next_ms = zan_timer_next_timeout();
    long long slice_ms = (remain_us + 999) / 1000;
    if (next_ms >= 0 && next_ms < slice_ms)
      slice_ms = next_ms;
    if (slice_ms <= 0)
      slice_ms = 1;
    /* zan_io_pump_timeout 内部把超时夹在 int32 范围内，这里同理。 */
    if (slice_ms > 0x7FFFFFFF)
      slice_ms = 0x7FFFFFFF;

    zan_io_pump_timeout(slice_ms);
  }
}

static void co_worker(int worker) {
  co_timeperiod_raise();
  zan_co_worker_t *w = &g_wk[worker];
  __atomic_store_n(&w->bg_gen,
                   __atomic_load_n(&g_co_pool_gen, __ATOMIC_ACQUIRE),
                   __ATOMIC_RELEASE);
  t_co_self = w;
  LONG idle_seen = -1;
  long long idle_since_us = 0;
  for (;;) {
    if (co_load(&g_co_stop))
      break;
    /* 队列繁忙时持续推进到期定时器 */
    if (zan_timer_pending() > 0)
      co_pump_timers();
    zan_co_task t;
    if (co_next_task(w, &t)) {
      co_search_end(w, 1);
      idle_seen = -1;
      co_run(w, &t);
      continue;
    }
    long long tnext = co_pump_timers_now();
    if (co_next_task(w, &t)) {
      co_search_end(w, 1);
      idle_seen = -1;
      co_run(w, &t);
      continue;
    }
    co_search_end(w, 0);
    if (co_all_idle()) {
      LONG seq = co_cnt_activity();
      long long now_us = zan_co_precise_us();
      /* 判停要求整整 1ms 无活动：下面的停泊可被唤醒（含残留的 wake
       * 字节），提前醒来不能算作"观察满一个窗口"。 */
      if (idle_seen == seq && now_us - idle_since_us >= 1000) {
        InterlockedExchange(&g_co_stop, 1);
        for (int i = 0; i < g_co_workers; i++)
          co_wake_shard(co_worker_shard(i));
        break;
      }
      if (idle_seen != seq) {
        idle_seen = seq;
        idle_since_us = now_us;
      }
      /* 观察窗口也要可唤醒：裸 Sleep(1) 期间 worker 不算停泊，外部线程
       * 此刻提交的任务没人叫醒，只能等这 1ms 睡完（同步上下文里连续
       * await 时每次都撞上）。 */
      co_park_begin(w);
      if (co_has_runnable())
        co_park_end(w);
      else
        co_wait_io(w, 1);
      continue;
    }
    idle_seen = -1;
    long long to;
    if (tnext >= 0)
      to = tnext;
    else if (zan_io_has_pending())
      to = 1000;
    else
      to = 50;
    if (g_blocking_inflight > 0) {
      long long dw = dns_wait_ms(-1);
      if (dw >= 0 && dw < to)
        to = dw;
    }
#if defined(_WIN32)
    {
      long long rw = rto_wait_ms(-1);
      if (rw >= 0 && rw < to)
        to = rw;
    }
#endif
    co_park_begin(w);
    w->st.park++;
    long long tnow = zan_timer_next_timeout();
    if (tnow >= 0 && tnow < to)
      to = tnow;
    if (co_load(&g_co_stop) || tnow == 0 || co_has_runnable()) {
      co_park_end(w);
      STRACE("w%d park-skip tnow=%lld runnable=%d", w->index, tnow,
             co_has_runnable());
      continue;
    }
#if !defined(_WIN32)
    int dead_cnt = (int)g_io_dead_count;
#else
    int dead_cnt = -1;
#endif
    STRACE("w%d park to=%lld tnext=%lld io=%d blk=%d dead=%d parked=%d stop=%d",
           w->index, to, tnext, (int)g_io_count, (int)g_blocking_inflight,
           dead_cnt, (int)g_co_parked, (int)g_co_stop);
    co_wait_io(w, to);
  }
  t_co_self = NULL;
  co_pool_retire(w);
}

static void co_stats_dump(void) {
  const char *e = getenv("ZAN_CO_STATS");
  if (!e || !*e || e[0] == '0')
    return;
  zan_co_stats_t tot;
  memset(&tot, 0, sizeof(tot));
  for (int i = 0; i < g_co_workers; i++) {
    zan_co_stats_t *s = &g_wk[i].st;
    fprintf(stderr,
            "COSTAT worker=%d ran=%llu lifo_put=%llu lifo_hit=%llu "
            "lifo_demote=%llu lq_push=%llu lq_pop=%llu spill=%llu "
            "inj_push=%llu inj_pop=%llu steal_ok=%llu steal_fail=%llu "
            "park=%llu wake_post=%llu selfq=%llu\n",
            i, s->ran, s->lifo_put, s->lifo_hit, s->lifo_demote, s->lq_push,
            s->lq_pop, s->spill, s->inj_push, s->inj_pop, s->steal_ok,
            s->steal_fail, s->park, s->wake_post, s->selfq);
    tot.ran += s->ran;
    tot.lifo_put += s->lifo_put;
    tot.lifo_hit += s->lifo_hit;
    tot.lifo_demote += s->lifo_demote;
    tot.lq_push += s->lq_push;
    tot.lq_pop += s->lq_pop;
    tot.spill += s->spill;
    tot.inj_push += s->inj_push;
    tot.inj_pop += s->inj_pop;
    tot.steal_ok += s->steal_ok;
    tot.steal_fail += s->steal_fail;
    tot.park += s->park;
    tot.wake_post += s->wake_post;
    tot.selfq += s->selfq;
  }
  fprintf(
      stderr,
      "COSTAT total workers=%d shards=%d ran=%llu lifo_put=%llu lifo_hit=%llu "
      "lifo_demote=%llu lq_push=%llu lq_pop=%llu spill=%llu "
      "inj_push=%llu inj_pop=%llu steal_ok=%llu steal_fail=%llu "
      "park=%llu wake_post=%llu selfq=%llu inj_push_ext=%ld sync_inline=%ld\n",
      g_co_workers, (int)g_shards, tot.ran, tot.lifo_put, tot.lifo_hit,
      tot.lifo_demote, tot.lq_push, tot.lq_pop, tot.spill, tot.inj_push,
      tot.inj_pop, tot.steal_ok, tot.steal_fail, tot.park, tot.wake_post,
      tot.selfq, (long)g_inj_push_ext, (long)g_sync_inline);
  fflush(stderr);
}

/* Same optional compiler-provided EH teardown as rt_sync_thread.c.
 * MSVC COFF rejects two __attribute__((weak)) definitions in separate .obj
 * files (LNK1227: conflicting .weak.__zan_eh_release.default.* names);
 * targets that link both rt_io and rt_sync under MSVC pass
 * -DZAN_IO_NO_WEAK_EH_RELEASE so rt_sync_thread.c owns the weak fallback. */
#if defined(ZAN_IO_NO_WEAK_EH_RELEASE)
extern void __zan_eh_release(void);
#elif defined(__GNUC__) || defined(__clang__)
__attribute__((weak)) void __zan_eh_release(void) {}
#else
void __zan_eh_release(void) {}
#endif

static DWORD WINAPI co_worker_thunk(LPVOID p) {
  co_worker((int)(uintptr_t)p);
  /* Only owned native threads detach. Foreground worker 0 runs on the
   * caller's thread and must preserve its enclosing EH state. */
  __zan_eh_release();
  return 0;
}

/* 启动后台工作线程池（进程单例） */
static void co_pool_start_background(void) {
  zan_io_init();
  InterlockedExchange(&g_co_stop, 0);
  g_co_workers = co_worker_count();
  int w = g_co_workers;
  if (!g_io_shards_live) {
    io_shards_start(w);
    g_io_shards_live = 1;
  }
  int next_gen = __atomic_load_n(&g_co_pool_gen, __ATOMIC_ACQUIRE) + 1;
  __atomic_store_n(&g_co_pool_gen, next_gen, __ATOMIC_RELEASE);
  g_co_pool_out = w;
  co_trace("start", NULL);
  int made = 0;
  for (int i = 0; i < w; i++) {
    __atomic_store_n(&g_wk[i].bg_gen, next_gen, __ATOMIC_RELEASE);
#if defined(_WIN32)
    HANDLE th =
        CreateThread(NULL, 0, co_worker_thunk, (LPVOID)(uintptr_t)i, 0, NULL);
    if (th) {
      CloseHandle(th);
      made++;
    }
#else
    pthread_t th;
    if (pthread_create(&th, NULL, (void *(*)(void *))co_worker_thunk,
                       (void *)(uintptr_t)i) == 0) {
      pthread_detach(th);
      made++;
    }
#endif
  }
  /* 只扣掉没建成的名额，不能整体改写成 made：先建成的 worker 可能已经
   * 判空闲并 retire 扣过一次，改写会把计数抬高，最后一个 retire 永远等
   * 不到 0——池子标着 live 却一个线程都没有，之后注入的任务无人认领。 */
  if (made < w && InterlockedExchangeAdd(&g_co_pool_out, -(LONG)(w - made)) ==
                     (LONG)(w - made)) {
    EnterCriticalSection(&g_inj_lock);
    InterlockedExchange(&g_co_pool_live, 0);
    LeaveCriticalSection(&g_inj_lock);
  }
}

static void co_pool_retire(zan_co_worker_t *w) {
  co_frame_pool_flush_tls();
#if defined(_WIN32) && defined(ZAN_CO_DRIVER)
  io_op_pool_flush_tls();
#endif
  int pool_gen = __atomic_load_n(&g_co_pool_gen, __ATOMIC_ACQUIRE);
  if (__atomic_load_n(&w->bg_gen, __ATOMIC_ACQUIRE) != pool_gen ||
      pool_gen == 0) {
    return;
  }
  co_trace("retire", w);
  if (InterlockedDecrement(&g_co_pool_out) != 0) {
    return;
  }
  EnterCriticalSection(&g_inj_lock);
  if (co_load(&g_inj_len) > 0) {
    LeaveCriticalSection(&g_inj_lock);
    co_pool_start_background();
    return;
  }
  InterlockedExchange(&g_co_pool_live, 0);
  LeaveCriticalSection(&g_inj_lock);
}

static void co_pool_ensure(void) {
  if (co_load(&g_co_pool_live) || co_load(&g_co_pool_fg))
    return;
  if (InterlockedCompareExchange(&g_co_pool_live, 1, 0) == 0) {
    co_pool_start_background();
  }
}

void zan_co_sched_run(void) {
  if (co_load(&g_co_pool_live) ||
      InterlockedCompareExchange(&g_co_pool_fg, 1, 0) != 0) {
    for (;;) {
      LONG activity = co_cnt_activity();
      int busy = zan_io_has_pending() || zan_timer_pending() > 0 ||
                 InterlockedCompareExchange(&g_co_running, 0, 0) > 0 ||
                 co_cnt_outstanding() > 0;
      if (!busy && activity == co_cnt_activity())
        break;
      Sleep(1);
      static __thread DWORD stuck_since = 0;
      DWORD nowk = GetTickCount();
      if (stuck_since == 0) {
        stuck_since = nowk;
        continue;
      }
      if (nowk - stuck_since > 3000) {
        co_trace_dump(zan_co_live_count());
        stuck_since = nowk;
      }
    }
    return;
  }
  zan_io_init();
  g_co_workers = co_worker_count();
  int w = g_co_workers;
  InterlockedExchange(&g_co_stop, 0);
  io_shards_start(w);

#if defined(_WIN32)
  HANDLE th[ZAN_CO_MAXW];
  int nt = 0;
  for (int i = 1; i < w; i++) {
    th[nt] =
        CreateThread(NULL, 0, co_worker_thunk, (LPVOID)(uintptr_t)i, 0, NULL);
    if (th[nt])
      nt++;
  }
  co_worker(0);
  for (int i = 0; i < nt; i++) {
    WaitForSingleObject(th[i], INFINITE);
    CloseHandle(th[i]);
  }
#else
  pthread_t th[ZAN_CO_MAXW];
  int nt = 0;
  for (int i = 1; i < w; i++) {
    if (pthread_create(&th[nt], NULL, (void *(*)(void *))co_worker_thunk,
                       (void *)(uintptr_t)i) == 0) {
      nt++;
    }
  }
  co_worker(0);
  for (int i = 0; i < nt; i++) {
    pthread_join(th[i], NULL);
  }
#endif
  if (InterlockedCompareExchange(&g_co_pool_live, 1, 0) != 0) {
    return;
  }
  InterlockedExchange(&g_co_pool_fg, 0);
  if (!co_all_idle() || g_inj_len > 0) {
    InterlockedExchange(&g_co_pool_live, 0);
    co_pool_ensure();
    return;
  }
  co_stats_dump();
  zan_io_shutdown();
  InterlockedExchange(&g_co_pool_live, 0);
  if (g_inj_len > 0 || !co_all_idle())
    co_pool_ensure();
}

void zan_co_sched_run_until(const volatile int *done) {
  if ((co_load(&g_co_pool_live) || co_load(&g_co_pool_fg)) && done != NULL) {
    /* A synchronous await on a worker must drive its own LIFO slot,
     * timers and IO shard. The outer frame is still running throughout. */
    zan_co_worker_t *w = co_self();
    if (w) {
      while (__atomic_load_n(done, __ATOMIC_ACQUIRE) == 0) {
        if (zan_timer_pending() > 0)
          co_pump_timers();
        if (__atomic_load_n(done, __ATOMIC_ACQUIRE) != 0)
          break;
        zan_co_task t;
        int found = co_next_task(w, &t);
        co_search_end(w, found);
        if (found) {
          co_run(w, &t);
        } else if (zan_io_has_pending()) {
          /* Another worker can set done without an IO packet. */
          co_poll_io(w, 1, 0);
        } else {
          Sleep(1);
        }
      }
      return;
    }
    co_ext_wait(done);
    return;
  }
  (void)done;
  zan_co_sched_run();
}

size_t zan_co_pending(void) {
  size_t n = (size_t)(g_inj_len > 0 ? g_inj_len : 0);
  for (int i = 0; i < g_co_workers; i++) {
    zan_co_worker_t *w = &g_wk[i];
    long long h = __atomic_load_n(&w->head, __ATOMIC_ACQUIRE);
    long long t = __atomic_load_n(&w->tail, __ATOMIC_ACQUIRE);
    if (t > h)
      n += (size_t)(t - h);
    if (__atomic_load_n(&w->lifo_full, __ATOMIC_ACQUIRE))
      n++;
  }
  return n;
}
#else

void zan_co_sched_init(void) {
  g_rq_head = g_rq_tail = NULL;
  zan_timer_runtime_reset();
  zan_timer_set_ready_hook(zan_co_ready);
}

void zan_co_ready(void *frame, zan_co_step_t step) {
  if (!step)
    return;
  zan_co_node *n = (zan_co_node *)malloc(sizeof(*n));
  if (!n) {
    step(frame);
    return;
  }
  n->next = NULL;
  n->frame = frame;
  n->step = step;
  if (g_rq_tail)
    g_rq_tail->next = n;
  else
    g_rq_head = n;
  g_rq_tail = n;
}

void zan_co_ready_batch(const zan_co_task_t *tasks, size_t count) {
  if (!tasks || count == 0)
    return;
  for (size_t i = 0; i < count; i++) {
    zan_co_ready(tasks[i].frame, tasks[i].step);
  }
}

void zan_co_delay(long long ms, void *frame, zan_co_step_t step) {
  zan_timer_delay(ms, frame, step);
}

void *__zan_co_frame_alloc(size_t size) { return calloc(1, size ? size : 1); }

void __zan_co_frame_free(void *frame) {
  if (frame)
    zan_task_retire(frame, free);
}

void *__zan_co_frame_alloc_fast(size_t size) { return calloc(1, size ? size : 1); }

void __zan_co_frame_free_fast(void *frame) {
  if (frame)
    zan_task_retire(frame, free);
}

size_t zan_co_pending(void) {
  size_t n = 0;
  for (zan_co_node *p = g_rq_head; p; p = p->next)
    n++;
  return n;
}

void zan_co_sched_run_until(const volatile int *done) {
  for (;;) {
    while (g_rq_head) {
      if (done && __atomic_load_n(done, __ATOMIC_ACQUIRE) != 0)
        return;
      zan_co_node *n = g_rq_head;
      g_rq_head = n->next;
      if (!g_rq_head)
        g_rq_tail = NULL;
      void *frame = n->frame;
      zan_co_step_t step = n->step;
      free(n);
      step(frame);
    }
    if (done && __atomic_load_n(done, __ATOMIC_ACQUIRE) != 0)
      return;
    long long timeout = zan_timer_next_timeout();
    if (timeout >= 0) {
      if (timeout > 0) {
        zan_io_pump_timeout(timeout);
        continue;
      }
      zan_timer_dispatch_due();
      continue;
    }
    if (zan_io_pump() > 0)
      continue;
    return;
  }
}

void zan_co_sched_run(void) { zan_co_sched_run_until(NULL); }
#endif /* _WIN32 */
