/* rt_timer_defer.c: B-ID78 深树级联析构的延迟释放队列
 *
 * 随 rt_timer.o 进入所有 hosted 链接路径（rt_timer.c 末尾 #include）。曾在
 * rt_mem.c——该对象只在 --fast-alloc 且非 Apple 的链接里存在，macOS 拿到 IR
 * 的同步弱兜底（zan_rt_defer_push 直接调用释放函数），5000 层链表释放爆栈。
 * wasm/bare 不编入，仍走 IR 弱兜底。节点用普通 malloc/free：--wrap 下导向
 * 小对象分配器，分配器不回调释放路径，不会重入。 */

/* ---------- B-ID78 深树级联析构防护：线程局部延迟释放栈 ----------
 * 对象树深链（数千层链表/树）经 release 函数递归下钻会耗尽线程栈。
 * 编译器在 zan_rt_release_dyn 里对类释放深度按线程计数，超过阈值把
 * (释放函数, 对象) 交到本队列，最外层出口或进程退出时迭代排空。
 * 队列完全线程局部（与 IR 侧 @zan.arc.defer.head 一致）：
 *   - 零全局锁竞争、零跨线程偷排空；
 *   - 内联 64 槽位快路径零 malloc/free，深树溢出按 64 槽整块分配（分配次数降 64 倍）；
 *   - 排空循环天然迭代化，dtor 内再触发深链 push 安全重入。 */

#define ZAN_DEFER_CHUNK_CAP 64

typedef struct zan_defer_item {
    void (*fn)(void *);
    void *obj;
} zan_defer_item;

typedef struct zan_defer_chunk {
    struct zan_defer_chunk *prev;
    size_t count;
    zan_defer_item items[ZAN_DEFER_CHUNK_CAP];
} zan_defer_chunk;

static _Thread_local zan_defer_chunk t_defer_inline;
static _Thread_local zan_defer_chunk *t_defer_top;
static _Thread_local size_t t_defer_total;
static int g_defer_exit_hooked;

void zan_rt_defer_drain(void);

static void zan_rt_defer_at_exit(void) {
    zan_rt_defer_drain();
}

void zan_rt_defer_push(void *fn, void *obj) {
    if (!t_defer_top) {
        t_defer_inline.prev = NULL;
        t_defer_inline.count = 0;
        t_defer_top = &t_defer_inline;
    }
    if (t_defer_top->count == ZAN_DEFER_CHUNK_CAP) {
        zan_defer_chunk *chunk = (zan_defer_chunk *)malloc(sizeof(*chunk));
        if (!chunk) {
            /* 块分配失败：退回同步释放，宁可冒栈深风险也不丢释放 */
            ((void (*)(void *))fn)(obj);
            return;
        }
        chunk->prev = t_defer_top;
        chunk->count = 0;
        t_defer_top = chunk;
    }
    if (!__atomic_load_n(&g_defer_exit_hooked, __ATOMIC_RELAXED)) {
        if (__atomic_exchange_n(&g_defer_exit_hooked, 1, __ATOMIC_ACQ_REL) == 0) {
            atexit(zan_rt_defer_at_exit);
        }
    }
    zan_defer_item *slot = &t_defer_top->items[t_defer_top->count++];
    slot->fn = (void (*)(void *))fn;
    slot->obj = obj;
    t_defer_total++;
}

int zan_rt_defer_pending(void) {
    return t_defer_total > 0;
}

void zan_rt_defer_drain(void) {
    while (t_defer_total > 0) {
        zan_defer_chunk *top = t_defer_top;
        while (top && top->count == 0) {
            zan_defer_chunk *prev = top->prev;
            if (top != &t_defer_inline) {
                free(top);
            }
            top = prev;
        }
        t_defer_top = top;
        if (!top) {
            t_defer_total = 0;
            return;
        }
        zan_defer_item item = top->items[--top->count];
        t_defer_total--;
        if (top->count == 0 && top != &t_defer_inline) {
            t_defer_top = top->prev;
            free(top);
        }
        /* dtor 内再 push 只写当前线程的 t_defer_top，天然无锁安全重入 */
        item.fn(item.obj);
    }
}

