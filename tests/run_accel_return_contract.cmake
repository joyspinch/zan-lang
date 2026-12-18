if(NOT DEFINED ZANC2 OR NOT DEFINED OUT_EXE)
  message(FATAL_ERROR "ZANC2 and OUT_EXE are required")
endif()

get_filename_component(_root "${CMAKE_CURRENT_LIST_DIR}/.." ABSOLUTE)
get_filename_component(_out_dir "${OUT_EXE}" DIRECTORY)
file(MAKE_DIRECTORY "${_out_dir}")

execute_process(
  COMMAND "${ZANC2}" "${_root}/tests/fixtures/accel_return_contract.zan"
    "${_root}/src/accel/HwBase64.zan" "${_root}/src/accel/HwCrc.zan"
    -O2 -o "${OUT_EXE}"
  WORKING_DIRECTORY "${_root}"
  RESULT_VARIABLE _rc OUTPUT_VARIABLE _out ERROR_VARIABLE _err TIMEOUT 60)
if(NOT "${_rc}" STREQUAL "0")
  message(FATAL_ERROR "Stage2 compile failed (${_rc})\n${_out}\n${_err}")
endif()

foreach(_mode IN ITEMS enabled disabled)
  set(_accel_env --unset=ZAN_NO_HWACCEL)
  if(_mode STREQUAL "disabled")
    set(_accel_env ZAN_NO_HWACCEL=1)
  endif()
  execute_process(
    COMMAND "${CMAKE_COMMAND}" -E env "${_accel_env}" "${OUT_EXE}" "${_mode}"
    WORKING_DIRECTORY "${_root}"
    RESULT_VARIABLE _rc OUTPUT_VARIABLE _out ERROR_VARIABLE _err
    OUTPUT_STRIP_TRAILING_WHITESPACE TIMEOUT 20)
  if(NOT "${_rc}" STREQUAL "0")
    message(FATAL_ERROR "accel_return_contract ${_mode} failed (${_rc})\n${_out}\n${_err}")
  endif()
  message(STATUS "accel_return_contract ${_mode}: ${_out}")
endforeach()
