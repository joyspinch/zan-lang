# Apple arm64: per-thread runtime state is read straight from the thread's pthread TSD slot
# (TPIDRRO_EL0 + key*8), not through a pthread_getspecific call or a Mach-O thread_local
# (a _tlv_get_addr call per access). See src/compiler/Codegen/MirCodegen.DarwinTsd.zan.
# Other targets keep their lowering: no tpidrro_el0 read is emitted for them. The runtime must
# be in the module (--runtime-from-source; executables link it this way by default).

function(_emit_ir target out)
  execute_process(
    COMMAND "${ZANC}" "${SRC}" --auto-stdlib -O2 --runtime-from-source --target ${target} --emit-ir
    OUTPUT_VARIABLE _ir ERROR_VARIABLE _err RESULT_VARIABLE _rc WORKING_DIRECTORY "${WORKDIR}")
  if(NOT _rc EQUAL 0)
    message(FATAL_ERROR "run_darwin_tsd_ir: zanc --target ${target} failed (rc=${_rc})\n${_err}")
  endif()
  set(${out} "${_ir}" PARENT_SCOPE)
endfunction()

_emit_ir(macos-arm64 _mac)
if(NOT _mac MATCHES "llvm\\.read_register\\.i64\\(metadata ![0-9]+\\)")
  message(FATAL_ERROR "run_darwin_tsd_ir: macos-arm64 IR has no llvm.read_register TSD read")
endif()
if(NOT _mac MATCHES "!\\{!\"tpidrro_el0\"\\}")
  message(FATAL_ERROR "run_darwin_tsd_ir: macos-arm64 TSD read is not from tpidrro_el0")
endif()
if(_mac MATCHES "declare[^\n]*@pthread_getspecific\\(")
  message(FATAL_ERROR "run_darwin_tsd_ir: macos-arm64 still calls the external pthread_getspecific")
endif()
if(_mac MATCHES "@zan_eh_tls_cache = ")
  message(FATAL_ERROR "run_darwin_tsd_ir: macos-arm64 EH/ARC block still goes through a thread_local cache")
endif()

_emit_ir(linux-arm64 _linux)
if(_linux MATCHES "tpidrro_el0")
  message(FATAL_ERROR "run_darwin_tsd_ir: linux-arm64 must not read tpidrro_el0")
endif()
message(STATUS "run_darwin_tsd_ir: ok")
