/* main_options.c - 命令行帮助、@argfile 响应档展开与参数路径安全校验 */

void print_usage(void) {
  fprintf(stderr, "Zan Compiler v%s\n", ZAN_VERSION);
  fprintf(stderr, "Usage: zanc <source.zan|dir...> [options]\n\n");
  fprintf(stderr, "Build Modes (two batteries-included defaults):\n");
  fprintf(stderr, "  -g, --debug      Debug build: -O0 + DWARF + leak check + "
                  "ARC guard + runtime checks\n");
  fprintf(stderr, "  --publish        Release build: -Os (tiered minsize + "
                  "mergefunc + ICF), closed-world\n");
  fprintf(stderr, "                   pruning, strip symbols, over-release "
                  "net, runtime checks\n\n");
  fprintf(stderr, "Common Options:\n");
  fprintf(stderr, "  -o <output>      Output path (.dll/.so/.dylib/.a/.lib "
                  "selects library output)\n");
  fprintf(stderr, "  -O0..-O3/-Os/-Oz Override optimization level "
                  "(default: O2; --publish: Os; -g: O0)\n");
  fprintf(stderr, "  --target <name>  Cross-compile target (see --list-targets)\n");
  fprintf(stderr, "  --list-targets   Show available cross-compilation targets\n");
  fprintf(stderr, "  --link-mode <m>  Publish native drivers: shared (default) "
                  "or static (single-file)\n");
  fprintf(stderr, "  --subsystem <s>  Windows PE subsystem: windows (GUI) or "
                  "console\n");
  fprintf(stderr, "  --embed <p[=n]>  Bake a file/directory into executable "
                  "resources (repeatable)\n");
  fprintf(stderr, "  --icon <f>       Embed application icon (Windows exe / "
                  "Android APK / iOS IPA)\n");
  fprintf(stderr, "  --emit-lib       Force library output (no CRT/entry point)\n");
  fprintf(stderr, "  -c, --emit-obj   Compile to object file (.o/.obj) only\n");
  fprintf(stderr, "  --emit-header <file.h>  Emit C11/C++ header for [Export] "
                  "symbols\n");
  fprintf(stderr, "  --emit-apk <f>   Build Android APK (--apk-package / "
                  "--apk-label / --apk-assets)\n");
  fprintf(stderr, "  --emit-ipa <f>   Build iOS IPA (--ipa-bundle-id / "
                  "--ipa-name)\n");
  fprintf(stderr, "  --deny-warnings  Treat compiler warnings as errors "
                  "(--warn-level / --suppress)\n");
  fprintf(stderr, "  --diag <text|json>  Diagnostic format (json = JSON Lines "
                  "with fix-its)\n");
  fprintf(stderr, "  --diagnostics-format=jsonl  Emit machine-readable "
                  "zan-diagnostic-v1 JSONL\n");
  fprintf(stderr, "  --semantic-refs <file> <line> <col>  Emit symbol "
                  "declaration & references JSON\n");
  fprintf(stderr, "  -D<name>[=val]   Define preprocessor symbol\n");
  fprintf(stderr, "  -q, --quiet      Suppress progress lines on stdout\n");
  fprintf(stderr, "  @<file>          Read further arguments from response file\n");
  fprintf(stderr, "  -v, --version    Print version and exit\n");
  fprintf(stderr, "  -h, --help       Show this help and exit\n");
  fprintf(stderr, "  --help-internal  Show fine-grained optimizer, runtime, "
                  "inspect, and bisection flags\n");
}

void print_usage_internal(void) {
  fprintf(stderr, "Zan Compiler v%s -- Advanced & Internal Options\n",
          ZAN_VERSION);
  fprintf(stderr, "  Target / Codegen / Bare-metal:\n");
  fprintf(stderr, "    --freestanding   Bare-metal mode (zero runtime/CRT)\n");
  fprintf(stderr, "    -T, --linker-script <ld>  Link freestanding image with "
                  "custom linker script\n");
  fprintf(stderr, "    -e, --entry <sym>         Entry symbol for freestanding "
                  "bare-metal link\n");
  fprintf(stderr, "    --cpu <name>     Override LLVM target CPU (generic, "
                  "x86-64, native)\n");
  fprintf(stderr, "    --cpu-profile <baseline|avx2>  x86-64 CPU baseline\n");
  fprintf(stderr, "    --features <f>   Override LLVM target features\n");
  fprintf(stderr, "    --code-model <m> default | small | kernel | medium | large\n");
  fprintf(stderr, "    --reloc-model <r> default | static | pic | dynamic-no-pic\n");
  fprintf(stderr, "    --no-red-zone    Disable x86-64 red zone (kernel/ISR)\n");
  fprintf(stderr, "  Runtime / Safety Overrides (normally set by -g / --publish):\n");
  fprintf(stderr, "    --check-leaks / --no-check-leaks    Toggle ARC leak report\n");
  fprintf(stderr, "    --arc-guard / --no-arc-guard        Toggle ARC quarantine / "
                  "over-release net\n");
  fprintf(stderr, "    --runtime-checks / --no-runtime-checks  Toggle bounds / "
                  "div-zero guards\n");
  fprintf(stderr, "    --strict-runtime  Guard failures exit(70)\n");
  fprintf(stderr, "    --checked        Global checked arithmetic (overflow throws)\n");
  fprintf(stderr, "    --fp-contract    Allow fused multiply-add (llvm.fmuladd)\n");
  fprintf(stderr, "    --fast-alloc / --no-fast-alloc      Toggle slab allocator\n");
  fprintf(stderr, "    --strip-symbols  Strip symbols at link time (implied by "
                  "--publish)\n");
  fprintf(stderr, "    --no-icon / --default-icon          Control icon embedding\n");
  fprintf(stderr, "  Stdlib / Linking / Packaging:\n");
  fprintf(stderr, "    --auto-stdlib / --no-stdlib / --stdlib-path <dir>\n");
  fprintf(stderr, "    --no-packages / --no-pkg-gen / --no-pullin-filter\n");
  fprintf(stderr, "    -L<dir> / --libpath <dir> / --link-lib <name> / "
                  "--link-input <f> / --driver-dir <d>\n");
  fprintf(stderr, "    --package-project <dir> / --package-list-missing / "
                  "--package-install <dir> --package-name <n> [--package-scope "
                  "<project|global>] [--package-api <url>]\n");
  fprintf(stderr, "    --apk-package <id> / --apk-label <name> / "
                  "--ipa-bundle-id <id> / --ipa-name <name>\n");
  fprintf(stderr, "  Diagnostics / Inspect / IDE:\n");
  fprintf(stderr, "    --warn-level <none|default|error> / --suppress <list> / "
                  "-ferror-limit=N\n");
  fprintf(stderr, "    --diagnostics-format=<text|jsonl>\n");
  fprintf(stderr, "    --emit-symbols <f> / --summary / --emit-deps <f> / "
                  "--query <sym>\n");
  fprintf(stderr, "    --semantic-refs <file> <line> <col> / --gen-meta <f> "
                  "[--gen-meta-bodies] / --api <sym>\n");
  fprintf(stderr, "  Optimizer / Bisection / Unstable:\n");
  fprintf(stderr, "    -fno-opt-<pass>  Skip pass: early, escape, arc, devirt, "
                  "constfold, dce, inline, shrink\n");
  fprintf(stderr, "    --early-passes=<list> / --opt-pipeline=<text> / "
                  "--codegen-level <0-3> / --shard-opt\n");
  fprintf(stderr, "    --no-build-cache / --time\n");
  fprintf(stderr, "    --dump-tokens / --dump-ast / --emit-ir / --compile-ir "
                  "<in.ll> -o <obj>\n");
  fprintf(stderr, "    --obfuscate-strings / --no-obfuscate-strings\n");
  fprintf(stderr, "    --hide-diagnostics / --emit-site-map <f>\n");
}

typedef struct {
  char **items;
  int count;
  int cap;
} arg_list_t;

static void arg_list_push(arg_list_t *list, char *item) {
  if (list->count == list->cap) {
    list->cap = list->cap ? list->cap * 2 : 32;
    list->items =
        (char **)realloc(list->items, sizeof(char *) * (size_t)list->cap);
    if (!list->items) {
      fprintf(stderr, "error: out of memory expanding arguments\n");
      exit(1);
    }
  }
  list->items[list->count++] = item;
}

static bool expand_arg_file(const char *path, arg_list_t *out, int depth);

static void arg_list_add(arg_list_t *out, const char *token, int depth) {
  if (token[0] == '@' && token[1] != '\0') {
    if (!expand_arg_file(token + 1, out, depth + 1)) {
      exit(1);
    }
    return;
  }
  char *copy = strdup(token);
  if (!copy) {
    fprintf(stderr, "error: out of memory expanding arguments\n");
    exit(1);
  }
  arg_list_push(out, copy);
}

static bool expand_arg_file(const char *path, arg_list_t *out, int depth) {
  if (depth > 8) {
    fprintf(stderr, "error: argument file '%s' nested too deeply\n", path);
    return false;
  }
  FILE *fp = fopen(path, "rb");
  if (!fp) {
    fprintf(stderr, "error: cannot open argument file '%s'\n", path);
    return false;
  }
  fseek(fp, 0, SEEK_END);
  long size = ftell(fp);
  fseek(fp, 0, SEEK_SET);
  if (size < 0) {
    fclose(fp);
    return false;
  }
  char *text = (char *)malloc((size_t)size + 1);
  if (!text) {
    fclose(fp);
    return false;
  }
  size_t got = fread(text, 1, (size_t)size, fp);
  fclose(fp);
  text[got] = '\0';

  char *token = (char *)malloc(got + 1);
  if (!token) {
    free(text);
    return false;
  }
  size_t i = 0;
  if (got >= 3 && (unsigned char)text[0] == 0xEF &&
      (unsigned char)text[1] == 0xBB && (unsigned char)text[2] == 0xBF) {
    i = 3;
  }
  while (i < got) {
    while (i < got && (unsigned char)text[i] <= ' ') {
      i++;
    }
    if (i >= got) {
      break;
    }
    if (text[i] == '#') {
      while (i < got && text[i] != '\n') {
        i++;
      }
      continue;
    }
    size_t n = 0;
    bool quoted = false;
    while (i < got) {
      char c = text[i];
      if (c == '"') {
        quoted = !quoted;
        i++;
        continue;
      }
      if (!quoted && (unsigned char)c <= ' ') {
        break;
      }
      token[n++] = c;
      i++;
    }
    token[n] = '\0';
    if (n > 0) {
      arg_list_add(out, token, depth);
    }
  }
  free(token);
  free(text);
  return true;
}

static void expand_arg_files(int *argc, char ***argv) {
  bool any = false;
  for (int i = 1; i < *argc; i++) {
    if ((*argv)[i][0] == '@' && (*argv)[i][1] != '\0') {
      any = true;
      break;
    }
  }
  if (!any) {
    return;
  }
  arg_list_t out = {NULL, 0, 0};
  arg_list_add(&out, (*argv)[0], 0);
  for (int i = 1; i < *argc; i++) {
    arg_list_add(&out, (*argv)[i], 0);
  }
  arg_list_push(&out, NULL);
  *argc = out.count - 1;
  *argv = out.items;
}

/* 链接器参数值（--link-input / --libpath / -L）的最低限度校验：
 * 主路径走 spawnv 的 argv 数组（无 shell，任何字节都安全）；但无捆绑
 * ld 的回退档与 POSIX 分支仍以引号包裹拼进 system() 命令行——值里出现
 * 双引号会破引号逃逸成命令注入（审计 P1-11）。合法路径不携带双引号
 * （Windows 文件名非法字符；POSIX 上也从未必要——参数经 argv 传递，
 * 空格无需引号包裹），控制字符同理一律拒绝。不做转义：转义层要同时
 * 伺候 cmd 与 /bin/sh 两套规则，漏一条就是注入。 */
bool zan_link_path_is_safe(const char *v) {
  for (const char *p = v; *p; p++) {
    if (*p == '"' || (unsigned char)*p < 0x20) {
      return false;
    }
  }
  return true;
}
