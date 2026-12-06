/* Linux deterministic nonadjacent-output regression. This TU includes
 * rt_timer.c; do not also link rt_timer.c. */
#include <errno.h>
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include <sys/syscall.h>
#include <unistd.h>
static int force_fallback;
static size_t injected_bytes;
static const uint64_t expected_keys[2] = {
    UINT64_C(0x0123456789abcdef), UINT64_C(0xfedcba9876543210)
};
static long test_getrandom(long number, void *p, size_t bytes, unsigned int flags) {
    if (number != SYS_getrandom) return syscall(number, p, bytes, flags);
    if (force_fallback || bytes != sizeof(expected_keys)) {
        errno = EIO;
        return -1;
    }
    memcpy(p, expected_keys, sizeof(expected_keys));
    injected_bytes = bytes;
    return (long)bytes;
}
static size_t test_fread(void *p, size_t size, size_t count, FILE *f) {
    if (!force_fallback) return 0;
    (void)f;
    size_t bytes = size * count;
    injected_bytes = bytes;
    if (bytes != sizeof(expected_keys)) return 0;
    memcpy(p, expected_keys, sizeof(expected_keys));
    return count;
}
#define syscall test_getrandom
#define fread test_fread
#include "../../src/runtime_c/rt_timer.c"
#undef fread
#undef syscall

static int check_salt_slots(void) {
    struct {
        uint64_t before, first, between[3], second, after;
    } slots;
    memset(&slots, 0xa5, sizeof(slots));
    injected_bytes = 0;
    zan_hash_salt_fill(&slots.first, &slots.second);
    if (injected_bytes != sizeof(expected_keys) ||
        slots.first != expected_keys[0] || slots.second != expected_keys[1] ||
        slots.before != UINT64_C(0xa5a5a5a5a5a5a5a5) ||
        slots.after != UINT64_C(0xa5a5a5a5a5a5a5a5)) return 1;
    for (size_t i = 0; i < 3; i++)
        if (slots.between[i] != UINT64_C(0xa5a5a5a5a5a5a5a5)) return 1;
    return 0;
}

int main(void) {
    if (check_salt_slots()) {
        fputs("FAIL hash salt getrandom path\n", stderr);
        return 1;
    }
    force_fallback = 1;
    if (check_salt_slots()) {
        fputs("FAIL hash salt /dev/urandom fallback\n", stderr);
        return 1;
    }
    puts("PASS hash salt fills separate outputs without overwriting sentinels");
    return 0;
}
