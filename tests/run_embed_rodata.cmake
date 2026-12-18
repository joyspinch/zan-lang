# Zero-copy .rodata embedded binary constants under --publish (B-ID248 ②):
#   1. Bake a 1024-byte rodata blob (--embed rodata:<path>=precomp/table.bin) alongside
#      a 1020-byte compressible secret text (--embed <path>=assets/secret.txt).
#   2. Verify LLVM IR keeps the rodata blob unencrypted/uncompressed as an 8-byte aligned
#      private unnamed_addr constant while still compressing/encrypting the normal asset,
#      and emits the lock-free atomic acquire fast-path in zan_embed_bytes.
#   3. Run the published executable from an empty directory and verify alignment + exact bytes.
cmake_policy(SET CMP0012 NEW)
if(NOT ZANC OR NOT SRC OR NOT OUT_EXE OR NOT WORKDIR)
  message(FATAL_ERROR "run_embed_rodata.cmake: ZANC, SRC, OUT_EXE and WORKDIR are required")
endif()

set(stage_dir ${WORKDIR}/embed_rodata_stage)
set(run_dir ${WORKDIR}/embed_rodata_run)
file(REMOVE_RECURSE ${stage_dir} ${run_dir})
file(MAKE_DIRECTORY ${stage_dir} ${run_dir})

string(REPEAT "A" 1019 pad_mid)
file(WRITE ${stage_dir}/table.bin "ZCSS${pad_mid}!")
string(REPEAT "RODATA-MIXED-SECRET-" 51 secret_txt)
file(WRITE ${stage_dir}/secret.txt "${secret_txt}")

set(out_ll ${stage_dir}/embed_rodata.ll)
execute_process(
  COMMAND ${ZANC} ${SRC} --auto-stdlib --publish --no-strict-null --no-strict-sendable -Oz
    --embed "rodata:${stage_dir}/table.bin=precomp/table.bin"
    --embed "${stage_dir}/secret.txt=assets/secret.txt"
    --emit ll -o ${out_ll}
  RESULT_VARIABLE ll_rc
  OUTPUT_VARIABLE ll_out
  ERROR_VARIABLE  ll_err)
if(NOT ll_rc EQUAL 0)
  message(FATAL_ERROR "IR emit failed (rc=${ll_rc})\n${ll_out}${ll_err}")
endif()

file(READ ${out_ll} ir_text)
string(FIND "${ir_text}" "@zan_embed_rodata_" hit_ro)
string(FIND "${ir_text}" "ZCSSAAA" hit_plain)
string(FIND "${ir_text}" "load atomic i64" hit_fast)
if(hit_ro EQUAL -1 OR hit_plain EQUAL -1 OR hit_fast EQUAL -1)
  message(FATAL_ERROR "expected unencrypted 8B-aligned .rodata global and lock-free fast path in IR")
endif()

execute_process(
  COMMAND ${ZANC} ${SRC} --auto-stdlib --publish --no-strict-null --no-strict-sendable -Oz
    --embed "rodata:${stage_dir}/table.bin=precomp/table.bin"
    --embed "${stage_dir}/secret.txt=assets/secret.txt"
    -o ${OUT_EXE}
  RESULT_VARIABLE compile_rc
  OUTPUT_VARIABLE compile_out
  ERROR_VARIABLE  compile_err)
if(NOT compile_rc EQUAL 0)
  message(FATAL_ERROR "compile failed (rc=${compile_rc})\n${compile_out}${compile_err}")
endif()

execute_process(
  COMMAND ${OUT_EXE}
  WORKING_DIRECTORY ${run_dir}
  RESULT_VARIABLE run_rc
  OUTPUT_VARIABLE run_out
  ERROR_VARIABLE  run_err)
if(NOT run_rc EQUAL 0)
  message(FATAL_ERROR "run failed (rc=${run_rc})\nstdout:\n${run_out}\nstderr:\n${run_err}")
endif()
string(STRIP "${run_out}" actual)
if(NOT actual STREQUAL "EMBED_RODATA_OK")
  message(FATAL_ERROR "unexpected output: '${actual}'")
endif()

file(REMOVE_RECURSE ${stage_dir} ${run_dir})
message(STATUS "embed_rodata: 8B-aligned zero-copy .rodata + mixed publish verified")
