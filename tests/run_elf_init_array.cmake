# Checks [Init]/[Fini] lowering (MirCodegen.EmitElfInitArraySections) in emitted IR:
# ELF targets put the function pointers in .init_array[.NNNNN] / .fini_array sections
# (kept by llvm.used / llvm.compiler.used) instead of llvm.global_ctors, which LLVM-C
# lowers into .ctors that lld-linked ELF outputs never run; Apple keeps llvm.global_ctors.
file(MAKE_DIRECTORY "${OUT_DIR}")
foreach(_t ohos-arm64 linux-x64 android-arm64 macos-arm64)
  set(_ll "${OUT_DIR}/elf_init_array_${_t}.ll")
  execute_process(
    COMMAND "${ZANC2}" "${SRC}" --target ${_t} -O0 --emit ll -o "${_ll}"
    RESULT_VARIABLE _rc OUTPUT_VARIABLE _out ERROR_VARIABLE _err)
  if(NOT _rc EQUAL 0 OR NOT EXISTS "${_ll}")
    message(FATAL_ERROR "elf_init_array: ${_t} IR emit failed (${_rc})\n${_out}\n${_err}")
  endif()
  file(READ "${_ll}" _ir)
  if(_t STREQUAL "macos-arm64")
    if(NOT _ir MATCHES "@llvm\\.global_ctors = appending" OR _ir MATCHES "section \"\\.init_array")
      message(FATAL_ERROR "elf_init_array: ${_t} must keep llvm.global_ctors")
    endif()
  else()
    if(_ir MATCHES "@llvm\\.global_ctors" OR _ir MATCHES "@llvm\\.global_dtors")
      message(FATAL_ERROR "elf_init_array: ${_t} still emits llvm.global_ctors/dtors (lowered to .ctors)")
    endif()
    if(NOT _ir MATCHES "section \"\\.init_array\\.00100\"" OR NOT _ir MATCHES "section \"\\.init_array\""
       OR NOT _ir MATCHES "section \"\\.fini_array\"")
      message(FATAL_ERROR "elf_init_array: ${_t} lacks .init_array/.fini_array entries")
    endif()
    if(NOT _ir MATCHES "@llvm\\.used = appending" OR NOT _ir MATCHES "@llvm\\.compiler\\.used = appending")
      message(FATAL_ERROR "elf_init_array: ${_t} section arrays are not kept by llvm.used")
    endif()
  endif()
endforeach()
message(STATUS "elf_init_array: ELF targets use .init_array/.fini_array; Apple keeps llvm.global_ctors")
