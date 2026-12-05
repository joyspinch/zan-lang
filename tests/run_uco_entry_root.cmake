# [UnmanagedCallersOnly(EntryPoint=...)] functions are native exports with no call site in
# the program (e.g. android_main, called by android_native_app_glue): MirPrunePass must root
# them like [Export], so the emitted module still defines the entry symbol.
file(MAKE_DIRECTORY "${OUT_DIR}")
set(_ll "${OUT_DIR}/uco_entry_root.ll")
execute_process(
  COMMAND "${ZANC2}" "${SRC}" --auto-stdlib -O0 --emit ll -o "${_ll}"
  RESULT_VARIABLE _rc OUTPUT_VARIABLE _out ERROR_VARIABLE _err)
if(NOT _rc EQUAL 0 OR NOT EXISTS "${_ll}")
  message(FATAL_ERROR "uco_entry_root: IR emit failed (${_rc})\n${_out}\n${_err}")
endif()
file(READ "${_ll}" _ir)
if(NOT _ir MATCHES "define[^\n]*@zan_uco_entry_root_probe\\(")
  message(FATAL_ERROR "uco_entry_root: UnmanagedCallersOnly entry zan_uco_entry_root_probe was pruned")
endif()
message(STATUS "uco_entry_root: UnmanagedCallersOnly entry point kept as a root")
