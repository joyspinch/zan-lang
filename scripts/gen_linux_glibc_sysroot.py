#!/usr/bin/env python3
"""Generate minimal, spec-compliant Linux glibc cross-linking sysroots.

Produces toolchain/linux-glibc-x64 and toolchain/linux-glibc-arm64 containing:
  - Scrt1.o          (PIC _start -> __libc_start_main + .init_array runner + __dso_handle)
  - libc.so.6        (ELF64 stub DSO via llvm-ifs)
  - libm.so.6        (ELF64 stub DSO via llvm-ifs)
  - libdl.so.2       (ELF64 stub DSO via llvm-ifs)
  - libpthread.so.0  (ELF64 stub DSO via llvm-ifs)
  - librt.so.1       (ELF64 stub DSO via llvm-ifs)
  - libgcc_s.so.1    (ELF64 stub DSO via llvm-ifs)
"""
import argparse
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]

SCRT1_X64_S = r"""
    .section .text._start, "ax", @progbits
    .globl _start
    .type _start, @function
_start:
    .cfi_startproc
    .cfi_undefined rip
    xorl %ebp, %ebp
    movq %rdx, %r9                  /* rtld_fini */
    popq %rsi                       /* argc */
    movq %rsp, %rdx                 /* argv */
    andq $-16, %rsp                 /* 16-byte stack alignment */
    pushq %rax                      /* alignment padding */
    pushq %rsp                      /* stack_end */
    xorl %r8d, %r8d                 /* fini = NULL */
    leaq __zan_csu_init(%rip), %rcx /* init */
    movq main@GOTPCREL(%rip), %rdi  /* main */
    call __libc_start_main@PLT
    hlt
    .cfi_endproc
    .size _start, . - _start

    .section .note.GNU-stack, "", @progbits
"""

SCRT1_ARM64_S = r"""
    .section .text._start, "ax", @progbits
    .globl _start
    .type _start, @function
_start:
    .cfi_startproc
    .cfi_undefined x30
    mov x29, #0
    mov x30, #0
    mov x5, x0                      /* rtld_fini */
    ldr x1, [sp]                    /* argc */
    add x2, sp, #8                  /* argv */
    mov x6, sp                      /* stack_end */
    adrp x0, :got:main
    ldr  x0, [x0, :got_lo12:main]
    adrp x3, __zan_csu_init
    add  x3, x3, :lo12:__zan_csu_init
    mov x4, #0                      /* fini = NULL */
    bl __libc_start_main
    bl abort
    .cfi_endproc
    .size _start, . - _start

    .section .note.GNU-stack, "", @progbits
"""

CSU_INIT_C = r"""
typedef void (*init_fn_t)(int, char **, char **);
extern init_fn_t __init_array_start[] __attribute__((weak));
extern init_fn_t __init_array_end[] __attribute__((weak));

__attribute__((visibility("hidden")))
void __zan_csu_init(int argc, char **argv, char **envp) {
    if (!__init_array_start || !__init_array_end) {
        return;
    }
    for (init_fn_t *fn = __init_array_start; fn < __init_array_end; ++fn) {
        if (*fn) {
            (*fn)(argc, argv, envp);
        }
    }
}

__attribute__((visibility("hidden")))
void *__dso_handle = (void *)&__dso_handle;
"""

# Standard glibc symbols not present (or named differently) in musl libc.a.
EXTRA_LIBC_FUNCS = {
    "__libc_start_main",
    "__cxa_atexit",
    "__cxa_finalize",
    "__cxa_thread_atexit_impl",
    "__errno_location",
    "__h_errno_location",
    "__res_state",
    "__stack_chk_fail",
    "__sigsetjmp",
    "__ctype_b_loc",
    "__ctype_tolower_loc",
    "__ctype_toupper_loc",
    "__xpg_strerror_r",
    "__xpg_basename",
    "__assert_fail",
    "__isoc99_sscanf",
    "__isoc99_fscanf",
    "__isoc99_scanf",
    "__isoc99_vsscanf",
    "__isoc23_strtol",
    "__isoc23_strtoul",
    "__isoc23_strtoll",
    "__isoc23_strtoull",
    "__memcpy_chk",
    "__memmove_chk",
    "__memset_chk",
    "__snprintf_chk",
    "__vsnprintf_chk",
    "__sprintf_chk",
    "__fprintf_chk",
    "__printf_chk",
    "__xstat",
    "__fxstat",
    "__lxstat",
    "__xstat64",
    "__fxstat64",
    "__lxstat64",
    "backtrace",
    "backtrace_symbols",
    "backtrace_symbols_fd",
    "dl_iterate_phdr",
    "getrandom",
    "getentropy",
    "stat",
    "fstat",
    "lstat",
    "stat64",
    "fstat64",
    "lstat64",
    "fstatat",
    "statx",
    "statfs",
    "fstatfs",
    "statvfs",
    "fstatvfs",
    "accept4",
    "pipe2",
    "dup3",
    "epoll_create",
    "epoll_create1",
    "epoll_ctl",
    "epoll_wait",
    "epoll_pwait",
    "eventfd",
    "eventfd_read",
    "eventfd_write",
    "timerfd_create",
    "timerfd_settime",
    "timerfd_gettime",
    "signalfd",
    "inotify_init",
    "inotify_init1",
    "inotify_add_watch",
    "inotify_rm_watch",
    "memfd_create",
    "copy_file_range",
    "sendfile",
    "splice",
    "tee",
    "prctl",
    "ptrace",
    "process_vm_readv",
    "process_vm_writev",
    "syscall",
    "futimens",
    "utimensat",
    "fgetxattr",
    "fsetxattr",
    "flistxattr",
    "fremovexattr",
    "getxattr",
    "setxattr",
    "listxattr",
    "removexattr",
    "lgetxattr",
    "lsetxattr",
    "llistxattr",
    "lremovexattr",
    "getifaddrs",
    "freeifaddrs",
    "if_nametoindex",
    "if_indextoname",
    "posix_spawn",
    "posix_spawnp",
    "posix_spawn_file_actions_init",
    "posix_spawn_file_actions_destroy",
    "posix_spawn_file_actions_adddup2",
    "posix_spawn_file_actions_addclose",
    "posix_spawn_file_actions_addopen",
    "posix_spawnattr_init",
    "posix_spawnattr_destroy",
    "posix_spawnattr_setflags",
    "posix_spawnattr_setpgroup",
    "posix_spawnattr_setsigmask",
    "posix_spawnattr_setsigdefault",
    "pread64",
    "pwrite64",
    "lseek64",
    "ftruncate64",
    "truncate64",
    "mmap64",
    "open64",
    "openat64",
    "fopen64",
    "fseeko64",
    "ftello64",
    "readdir64",
    "readdir64_r",
    "glob64",
    "globfree64",
    "mkstemp64",
    "mkostemp",
    "mkostemp64",
    "malloc_usable_size",
    "aligned_alloc",
    "memalign",
    "valloc",
    "pvalloc",
    "reallocarray",
    "explicit_bzero",
    "secure_getenv",
    "getauxval",
    "gettid",
    "tgkill",
    "sched_getaffinity",
    "sched_setaffinity",
    "sched_getcpu",
    "gnu_get_libc_version",
}

LIBC_OBJECTS = {
    "stdin": 8,
    "stdout": 8,
    "stderr": 8,
    "environ": 8,
    "__environ": 8,
    "__stack_chk_guard": 8,
    "optarg": 8,
    "optind": 4,
    "opterr": 4,
    "optopt": 4,
    "timezone": 8,
    "daylight": 4,
    "tzname": 16,
    "program_invocation_name": 8,
    "program_invocation_short_name": 8,
    "__progname": 8,
    "__progname_full": 8,
    "in6addr_any": 16,
    "in6addr_loopback": 16,
}

LIBDL_FUNCS = {
    "dlopen",
    "dlsym",
    "dlclose",
    "dlerror",
    "dladdr",
    "dladdr1",
    "dlinfo",
    "dlvsym",
    "dlmopen",
}

LIBRT_FUNCS = {
    "shm_open",
    "shm_unlink",
    "clock_gettime",
    "clock_settime",
    "clock_getres",
    "clock_nanosleep",
    "clock_getcpuclockid",
    "timer_create",
    "timer_delete",
    "timer_settime",
    "timer_gettime",
    "timer_getoverrun",
    "mq_open",
    "mq_close",
    "mq_unlink",
    "mq_send",
    "mq_receive",
    "mq_timedsend",
    "mq_timedreceive",
    "mq_getattr",
    "mq_setattr",
    "mq_notify",
    "aio_read",
    "aio_write",
    "aio_fsync",
    "aio_error",
    "aio_return",
    "aio_cancel",
    "aio_suspend",
    "lio_listio",
}

LIBGCC_S_FUNCS = {
    "_Unwind_Backtrace",
    "_Unwind_GetIP",
    "_Unwind_GetIPInfo",
    "_Unwind_SetIP",
    "_Unwind_GetGR",
    "_Unwind_SetGR",
    "_Unwind_GetCFA",
    "_Unwind_GetLanguageSpecificData",
    "_Unwind_GetRegionStart",
    "_Unwind_GetDataRelBase",
    "_Unwind_GetTextRelBase",
    "_Unwind_RaiseException",
    "_Unwind_Resume",
    "_Unwind_Resume_or_Rethrow",
    "_Unwind_ForcedUnwind",
    "_Unwind_DeleteException",
    "_Unwind_FindEnclosingFunction",
    "__divti3",
    "__udivti3",
    "__modti3",
    "__umodti3",
    "__multi3",
    "__ashlti3",
    "__lshrti3",
    "__ashrti3",
    "__fixsfti",
    "__fixdfti",
    "__fixunssfti",
    "__fixunsdfti",
    "__floattisf",
    "__floattidf",
    "__floatuntisf",
    "__floatuntidf",
    "__addtf3",
    "__subtf3",
    "__multf3",
    "__divtf3",
    "__eqtf2",
    "__netf2",
    "__lttf2",
    "__letf2",
    "__gttf2",
    "__getf2",
    "__unordtf2",
    "__extenddftf2",
    "__extendsftf2",
    "__trunctfdf2",
    "__trunctfsf2",
    "__fixtfsi",
    "__fixtfdi",
    "__fixunstfsi",
    "__fixunstfdi",
    "__floatsitf",
    "__floatditf",
    "__floatunsitf",
    "__floatunditf",
}

LIBSTDCXX_FUNCS = {
    "__gxx_personality_v0",
    "__cxa_begin_catch",
    "__cxa_end_catch",
    "__cxa_rethrow",
    "__cxa_allocate_exception",
    "__cxa_free_exception",
    "__cxa_throw",
    "__cxa_guard_acquire",
    "__cxa_guard_release",
    "__cxa_guard_abort",
    "__cxa_pure_virtual",
    "__cxa_deleted_virtual",
    "__cxa_current_exception_type",
    "__cxa_demangle",
    "_ZSt9terminatev",
    "_ZSt17rethrow_exceptionNSt15__exception_ptr13exception_ptrE",
    "_Znwm",
    "_Znam",
    "_ZdlPv",
    "_ZdlPvm",
    "_ZdaPv",
    "_ZdaPvm",
}

MATH_BASE_NAMES = {
    "acos", "acosh", "asin", "asinh", "atan", "atan2", "atanh",
    "cbrt", "ceil", "copysign", "cos", "cosh", "drem", "erf", "erfc",
    "exp", "exp10", "exp2", "expm1", "fabs", "fdim", "finite", "floor",
    "fma", "fmax", "fmin", "fmod", "frexp", "gamma", "hypot", "ilogb",
    "j0", "j1", "jn", "ldexp", "lgamma", "lgamma_r", "llrint", "llround",
    "log", "log10", "log1p", "log2", "logb", "lrint", "lround", "modf",
    "nan", "nearbyint", "nextafter", "nexttoward", "pow", "pow10",
    "remainder", "remquo", "rint", "round", "scalb", "scalbln", "scalbn",
    "significand", "sin", "sincos", "sinh", "sqrt", "tan", "tanh",
    "tgamma", "trunc", "y0", "y1", "yn",
    "cabs", "cacos", "cacosh", "carg", "casin", "casinh", "catan", "catanh",
    "ccos", "ccosh", "cexp", "cimag", "clog", "conj", "cpow", "cproj",
    "creal", "csin", "csinh", "csqrt", "ctan", "ctanh",
}

LIBM_FUNCS = set()
for _n in MATH_BASE_NAMES:
    LIBM_FUNCS.add(_n)
    LIBM_FUNCS.add(_n + "f")
    LIBM_FUNCS.add(_n + "l")
LIBM_FUNCS.update({
    "feclearexcept", "fegetenv", "fegetexceptflag", "fegetround",
    "feholdexcept", "feraiseexcept", "fesetenv", "fesetexceptflag",
    "fesetround", "fetestexcept", "feupdateenv",
    "__fpclassify", "__fpclassifyf", "__fpclassifyl",
    "__signbit", "__signbitf", "__signbitl",
    "__isnan", "__isnanf", "__isnanl",
    "__isinf", "__isinff", "__isinfl",
    "__finite", "__finitef", "__finitel",
})

# Musl-only internal symbols that must never be exported in glibc stubs.
MUSL_ONLY_PREFIXES = (
    "__musl", "__aio_", "__clock_", "__dls", "__env_", "__expand_heap",
    "__f", "__get_", "__init_", "__libc_", "__lock", "__lctrans",
    "__malloc_", "__map_", "__mmap", "__mremap", "__munmap", "__n",
    "__o", "__p", "__r", "__s", "__t", "__u", "__v", "__w", "__x",
    "___", "_dl", "_Exit_musl",
)

VALID_IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def find_llvm_tool(llvm_bin: Path, name: str) -> str:
    cand = llvm_bin / name
    if cand.is_file():
        return str(cand)
    found = shutil.which(name)
    if found:
        return found
    raise SystemExit(f"missing required LLVM tool: {name}")


def extract_musl_public_symbols(llvm_nm: str, musl_libc_a: Path):
    out = subprocess.check_output(
        [llvm_nm, "-g", "--defined-only", "--format=just-symbols", str(musl_libc_a)],
        text=True,
    )
    funcs = set()
    pthreads = set()
    for line in out.splitlines():
        sym = line.strip()
        if not sym or not VALID_IDENT.match(sym):
            continue
        if sym in LIBC_OBJECTS:
            continue
        if sym.startswith("pthread_") or sym.startswith("sem_") or sym.startswith("thrd_") or sym.startswith("mtx_") or sym.startswith("cnd_") or sym.startswith("tss_"):
            pthreads.add(sym)
            continue
        if sym in LIBM_FUNCS or sym in LIBDL_FUNCS or sym in LIBRT_FUNCS or sym in LIBGCC_S_FUNCS:
            continue
        if sym.startswith("_"):
            # Only keep well-known POSIX _exit / _Exit / _longjmp / _setjmp / _tolower / _toupper
            if sym in ("_exit", "_Exit", "_longjmp", "_setjmp", "_tolower", "_toupper"):
                funcs.add(sym)
            continue
        funcs.add(sym)
    funcs.update(EXTRA_LIBC_FUNCS)
    # Remove any symbols belonging exclusively to another stub DSO
    funcs -= LIBM_FUNCS
    funcs -= LIBDL_FUNCS
    funcs -= LIBGCC_S_FUNCS
    return funcs, pthreads


def write_ifs_and_build_so(
    llvm_ifs: str,
    target_triple: str,
    soname: str,
    funcs: set,
    objects: dict,
    out_so: Path,
    tmp_dir: Path,
):
    ifs_path = tmp_dir / f"{soname}.ifs"
    lines = [
        "--- !ifs-v1",
        "IfsVersion:      3.0",
        f"SoName:          {soname}",
        f"Target:          {target_triple}",
        "Symbols:",
    ]
    for name in sorted(funcs):
        lines.append(f"  - {{ Name: {name}, Type: Func }}")
    for name in sorted(objects):
        size = objects[name]
        lines.append(f"  - {{ Name: {name}, Type: Object, Size: {size} }}")
    lines.append("...")
    ifs_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    subprocess.check_call([
        llvm_ifs,
        "--input-format=IFS",
        f"--output-elf={out_so}",
        str(ifs_path),
    ])


def build_scrt1(clang: str, ld_lld: str, target_triple: str, is_arm64: bool, out_obj: Path, tmp_dir: Path):
    start_s = tmp_dir / "start.S"
    csu_c = tmp_dir / "csu_init.c"
    start_o = tmp_dir / "start.o"
    csu_o = tmp_dir / "csu_init.o"

    start_s.write_text(SCRT1_ARM64_S if is_arm64 else SCRT1_X64_S, encoding="utf-8")
    csu_c.write_text(CSU_INIT_C, encoding="utf-8")

    subprocess.check_call([
        clang, f"--target={target_triple}", "-fPIC", "-O2", "-c", str(start_s), "-o", str(start_o),
    ])
    subprocess.check_call([
        clang, f"--target={target_triple}", "-fPIC", "-O2", "-ffreestanding", "-fno-stack-protector",
        "-c", str(csu_c), "-o", str(csu_o),
    ])
    emu = "aarch64linux" if is_arm64 else "elf_x86_64"
    subprocess.check_call([
        ld_lld, "-m", emu, "-r", str(start_o), str(csu_o), "-o", str(out_obj),
    ])


def generate_arch(llvm_bin: Path, lld_path: str, arch: str):
    is_arm64 = arch == "arm64"
    triple = "aarch64-unknown-linux-gnu" if is_arm64 else "x86_64-unknown-linux-gnu"
    out_dir = ROOT / "toolchain" / (f"linux-glibc-{arch}")
    musl_libc = ROOT / "toolchain" / ("linux-arm64" if is_arm64 else "linux-musl") / "libc.a"
    if not musl_libc.is_file():
        raise SystemExit(f"missing reference musl libc.a: {musl_libc}")

    clang = find_llvm_tool(llvm_bin, "clang")
    llvm_ifs = find_llvm_tool(llvm_bin, "llvm-ifs")
    llvm_nm = find_llvm_tool(llvm_bin, "llvm-nm")

    libc_funcs, pthread_funcs = extract_musl_public_symbols(llvm_nm, musl_libc)
    # Keep clock_gettime/shm_open in librt.so.1 and also allow libc.so.6 to resolve them
    # (on glibc >= 2.17 clock_gettime is in libc.so.6; on glibc >= 2.34 shm_open/pthread/dl are in libc.so.6).
    out_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=f"zan-glibc-{arch}-") as td:
        tmp = Path(td)
        build_scrt1(clang, lld_path, triple, is_arm64, out_dir / "Scrt1.o", tmp)
        write_ifs_and_build_so(llvm_ifs, triple, "libc.so.6", libc_funcs, LIBC_OBJECTS, out_dir / "libc.so.6", tmp)
        write_ifs_and_build_so(llvm_ifs, triple, "libm.so.6", LIBM_FUNCS, {}, out_dir / "libm.so.6", tmp)
        write_ifs_and_build_so(llvm_ifs, triple, "libdl.so.2", LIBDL_FUNCS, {}, out_dir / "libdl.so.2", tmp)
        write_ifs_and_build_so(llvm_ifs, triple, "libpthread.so.0", pthread_funcs, {}, out_dir / "libpthread.so.0", tmp)
        write_ifs_and_build_so(llvm_ifs, triple, "librt.so.1", LIBRT_FUNCS, {}, out_dir / "librt.so.1", tmp)
        write_ifs_and_build_so(llvm_ifs, triple, "libgcc_s.so.1", LIBGCC_S_FUNCS, {}, out_dir / "libgcc_s.so.1", tmp)
        write_ifs_and_build_so(llvm_ifs, triple, "libstdc++.so.6", LIBSTDCXX_FUNCS, {}, out_dir / "libstdc++.so.6", tmp)
    print(f"[glibc-sysroot] generated {out_dir} (libc={len(libc_funcs)} funcs, pthread={len(pthread_funcs)}, libm={len(LIBM_FUNCS)}, libstdc++={len(LIBSTDCXX_FUNCS)})")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--llvm-bin", type=Path, default=Path("/Users/qq/.homebrew/opt/llvm/bin"))
    parser.add_argument("--ld-lld", default="/Users/qq/.homebrew/bin/ld.lld")
    args = parser.parse_args()
    lld = args.ld_lld if Path(args.ld_lld).is_file() else find_llvm_tool(args.llvm_bin, "ld.lld")
    generate_arch(args.llvm_bin, lld, "x64")
    generate_arch(args.llvm_bin, lld, "arm64")


if __name__ == "__main__":
    main()
