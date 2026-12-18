# Check the optimized caller without assuming a particular ISA or vector width.
execute_process(
  COMMAND "${ZANC}" "${SRC}" --auto-stdlib -O2 --emit-ir
  OUTPUT_VARIABLE _ir ERROR_VARIABLE _err RESULT_VARIABLE _rc WORKING_DIRECTORY "${WORKDIR}")
if(NOT _rc EQUAL 0)
  message(FATAL_ERROR "LINQ IR compilation failed (${_rc})\n${_err}")
endif()

string(REGEX MATCH "define[^\n]*_Program_Main\\(" _entry "${_ir}")
if(NOT _entry)
  message(FATAL_ERROR "Missing Program.Main in optimized LINQ IR")
endif()
string(FIND "${_ir}" "${_entry}" _start)
string(SUBSTRING "${_ir}" ${_start} -1 _tail)
string(FIND "${_tail}" "\n}" _end)
if(_end LESS 0)
  message(FATAL_ERROR "Incomplete Program.Main in optimized LINQ IR")
endif()
string(SUBSTRING "${_tail}" 0 ${_end} _main)
if(_main MATCHES "_Program_(IsEven|Twice)")
  message(FATAL_ERROR "LINQ reduction still references the small callback ${CMAKE_MATCH_1}")
endif()
# KeepOdd must reach late inlining as a resolved delegate, but stay a call.
# Otherwise the test can pass simply because the main inliner folded both leaves.
if(NOT _main MATCHES "call [^\n]*_Program_KeepOdd\\([^\n]*!zan\\.delegate")
  message(FATAL_ERROR "Expected a marked delegate call to the NoInline predicate KeepOdd")
endif()
