#ifndef ZAN_MAIN_OPTIONS_PARSE_H
#define ZAN_MAIN_OPTIONS_PARSE_H

#include "zan.h"
#include "package.h"
#include "optimizer.h"
#include "zan_version.h"
#include <stdbool.h>
#include <stddef.h>

#define ZAN_MAX_PP_DEFINES 1024
#define ZAN_MAX_LINK_INPUTS 1024
#define ZAN_MAX_EMBED_SPECS 1024
#define ZAN_LINK_MAX_LIBS 2048
#define ZAN_LINK_MAX_DIRS 1024

typedef enum {
  ZAN_OPTIONS_OK = 0,   /* Continue compiler execution */
  ZAN_OPTIONS_EXIT = 1, /* Handled an informational / action command cleanly */
  ZAN_OPTIONS_ERROR =
      2 /* Option error occurred, error message already printed */
} zan_options_status_t;

/* Single source of truth for the two user-facing build profiles:
 *   Debug   (-g / --debug): -O0, DWARF, leak checks + ARC guard, runtime checks
 *   Publish (--publish):    -Os tiered size opt, closed-world prune, strip,
 *                           lightweight ARC over-release net, runtime checks
 * Plain builds (neither -g nor --publish) keep -O2 + runtime checks.
 * Explicit CLI flags override individual fields in zan_options_resolve_profile. */
typedef struct zan_build_profile {
  zan_opt_level_t opt_level;
  bool check_leaks;
  bool arc_guard;
  bool arc_net;
  bool runtime_checks;
  bool strip_symbols;
  bool fast_alloc;
  bool debug_forced_o0;
} zan_build_profile_t;

typedef struct zan_options {
  const char *input_file;
  const char **input_files;
  int input_count;
  int input_cap;
  int explicit_input_count;
  const char *output_file;
  bool do_dump_tokens;
  bool do_dump_ast;
  const char *emit_symbols_path;
  bool do_summary;            /* S4 --summary */
  const char *emit_deps_path; /* S3 --emit-deps <file> */
  const char *query_name;     /* S2 --query <symbol> */
  const char *semantic_refs_file;
  uint32_t semantic_refs_line;
  uint32_t semantic_refs_col;
  const char *gen_meta_path;
  bool gen_meta_bodies;
  bool do_emit_ir;
  int check_leaks_opt;
  bool checked_arith;
  bool fp_contract; /* --fp-contract: allow fused multiply-add */
  int arc_guard_opt;
  int runtime_checks_opt;
  bool runtime_checks;
  bool strict_runtime;
  bool publish_mode;
  bool no_pullin_filter; /* --no-pullin-filter；未给时回退 ZAN_NO_PULLIN_FILTER
                          */
  int obfuscate_strings_opt;
  bool hide_diagnostics;
  const char *site_map_path;
  bool strip_symbols;
  int error_limit;
  bool debug_info;
  int fast_alloc_opt;
  const char *stdlib_path;
  bool auto_stdlib;
  bool packages_disabled;
  bool no_pkg_gen;
  bool quiet;
  const char *package_api;
  const char *package_install_dir;
  const char *package_name;
  const char *package_project;
  bool package_list_missing;
  bool do_deny_warnings;
  bool diagnostics_jsonl;
  const char *warn_level_arg;
  const char *suppress_arg;
  const char *diag_format_arg; /* S1 --diag=text|json */
  zan_pkg_scope_t package_scope;
  int opt_level;
  zan_opt_knobs_t opt_knobs;
  int codegen_level; /* --codegen-level <0-3>；-1 未给（回退 ZAN_CODEGEN_LEVEL）
                      */
  bool shard_opt;    /* --shard-opt：非发布模式也对 shard 模块跑 pass 管线 */
  const char *pp_defines[ZAN_MAX_PP_DEFINES];
  int pp_define_count;
  const char *target_name;
  const char *cpu_profile; /* NULL preserves historical target defaults */
  const char *target_cpu_override;
  const char *target_features_override;
  const char *code_model;
  const char *reloc_model;
  bool no_red_zone;
  bool link_static_drivers;
  const char *driver_dir_override;
  const char *link_subsystem;
  const char *icon_path;
  bool no_icon;
  bool default_icon_explicit;
  bool emit_lib;
  bool emit_obj;
  bool lib_shared;
  bool freestanding;
  const char *linker_script;
  const char *entry_symbol;
  const char *emit_header_path;
  const char *apk_path;
  const char *apk_package;
  const char *apk_label;
  const char *apk_assets_dir;
  const char *android_permissions[16];
  int android_permission_count;
  const char *ipa_path;
  const char *ipa_bundle_id;
  const char *ipa_name;
  const char *extra_link_inputs[ZAN_MAX_LINK_INPUTS];
  int extra_link_input_count;
  const char *embed_specs[ZAN_MAX_EMBED_SPECS];
  int embed_spec_count;
  const char *extra_link_libs[ZAN_LINK_MAX_LIBS];
  int extra_link_lib_count;
  const char *extra_lib_paths[ZAN_LINK_MAX_DIRS];
  int extra_lib_path_count;
  char resolved_stdlib_root[1024];

  /* Resolved Debug / Publish / Default profile (populated by zan_options_parse). */
  zan_build_profile_t profile;

  /* Exit code when status != ZAN_OPTIONS_OK */
  int exit_code;
} zan_options_t;

void zan_options_init(zan_options_t *opts);
void zan_options_resolve_profile(zan_options_t *opts);
zan_options_status_t zan_options_parse(int argc, char **argv,
                                       zan_options_t *opts);

/* Shared variables from main.c */
extern char package_project_root[1024];
extern bool g_time_phases;
extern double g_phase_start;
double now_ms(void);

/* Shared helpers defined in main.c and main_options.c */
void print_usage(void);
void print_usage_internal(void);
bool zan_link_path_is_safe(const char *v);
void input_files_push(const char ***files, int *count, int *cap,
                      const char *path);
bool zan_path_is_directory(const char *path);
void zan_collect_dir_sources(const char *dir, const char ***files, int *count,
                             int *cap);
int zan_path_cmp(const void *a, const void *b);
bool zan_dllimport_name_is_safe(const char *name, int len);
int zan_query_api(const char *symbol_query);

#endif /* ZAN_MAIN_OPTIONS_PARSE_H */
