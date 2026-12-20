# S7 Package/project capability manifest inference & --publish / --check-capabilities gate (S0133).
if(NOT DEFINED ZANC2 OR NOT DEFINED CAP_DIR OR NOT DEFINED OUT_DIR)
  message(FATAL_ERROR "ZANC2, CAP_DIR and OUT_DIR are required")
endif()

file(MAKE_DIRECTORY "${OUT_DIR}")

function(zanc2_cap_run mode_flag work_dir src_file out_exe rc_var log_var)
  if("${out_exe}" STREQUAL "")
    execute_process(
      COMMAND "${ZANC2}" "${src_file}" --auto-stdlib "${mode_flag}" --check-only
      WORKING_DIRECTORY "${work_dir}"
      RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
  else()
    execute_process(
      COMMAND "${ZANC2}" "${src_file}" --auto-stdlib "${mode_flag}" -O2 -o "${out_exe}"
      WORKING_DIRECTORY "${work_dir}"
      RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
  endif()
  set(${rc_var} "${rc}" PARENT_SCOPE)
  set(${log_var} "${outp}\n${errp}" PARENT_SCOPE)
endfunction()

# 1. Clean project declaring capabilities = ["File"] must pass --check-capabilities and --publish.
set(_ok_dir "${CAP_DIR}/ok_proj")
zanc2_cap_run("--check-capabilities" "${_ok_dir}" "${_ok_dir}/Main.zan" "" rc log)
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "[S7] ok_proj --check-capabilities --check-only failed (rc=${rc}):\n${log}")
endif()
if("${log}" MATCHES "S0133")
  message(FATAL_ERROR "[S7] ok_proj must not emit S0133:\n${log}")
endif()

set(_ok_exe "${OUT_DIR}/capabilities_ok.exe")
zanc2_cap_run("--publish" "${_ok_dir}" "${_ok_dir}/Main.zan" "${_ok_exe}" rc log)
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "[S7] ok_proj --publish failed (rc=${rc}):\n${log}")
endif()
if("${log}" MATCHES "S0133")
  message(FATAL_ERROR "[S7] ok_proj --publish must not emit S0133:\n${log}")
endif()

execute_process(
  COMMAND "${_ok_exe}"
  WORKING_DIRECTORY "${_ok_dir}"
  RESULT_VARIABLE run_rc OUTPUT_VARIABLE run_out ERROR_VARIABLE run_err TIMEOUT 60)
if(NOT "${run_rc}" STREQUAL "0")
  message(FATAL_ERROR "[S7] ok_proj runtime failed (rc=${run_rc}):\n${run_out}\n${run_err}")
endif()
if(NOT "${run_out}" MATCHES "CAP_OK 1")
  message(FATAL_ERROR "[S7] unexpected output from ok_proj:\n${run_out}\n${run_err}")
endif()

# 2. Entry project declaring only ["File"] while calling Process.Run transitively must fail with S0133.
set(_err_proj_dir "${CAP_DIR}/err_proj")
zanc2_cap_run("--check-capabilities" "${_err_proj_dir}" "${_err_proj_dir}/Main.zan" "" rc log)
if("${rc}" STREQUAL "0")
  message(FATAL_ERROR "[S7] err_proj --check-capabilities must fail with S0133:\n${log}")
endif()
foreach(_pat "S0133" "Process" "zan\\.proj")
  if(NOT "${log}" MATCHES "${_pat}")
    message(FATAL_ERROR "[S7] err_proj --check-capabilities missing '${_pat}':\n${log}")
  endif()
endforeach()

set(_err_proj_exe "${OUT_DIR}/capabilities_err_proj.exe")
zanc2_cap_run("--publish" "${_err_proj_dir}" "${_err_proj_dir}/Main.zan" "${_err_proj_exe}" rc log)
if("${rc}" STREQUAL "0")
  message(FATAL_ERROR "[S7] err_proj --publish must fail with S0133:\n${log}")
endif()
if(NOT "${log}" MATCHES "S0133")
  message(FATAL_ERROR "[S7] err_proj --publish missing S0133:\n${log}")
endif()

# 3. Dependency package declaring capabilities = [] while sneaking NativeMemory must fail with S0133
#    even when root zan.proj declares ["Process", "Native"].
set(_err_pkg_dir "${CAP_DIR}/err_pkg")
zanc2_cap_run("--check-capabilities" "${_err_pkg_dir}" "${_err_pkg_dir}/Main.zan" "" rc log)
if("${rc}" STREQUAL "0")
  message(FATAL_ERROR "[S7] err_pkg --check-capabilities must fail with S0133:\n${log}")
endif()
foreach(_pat "S0133" "Native" "PkgEvil" "zan\\.pkg")
  if(NOT "${log}" MATCHES "${_pat}")
    message(FATAL_ERROR "[S7] err_pkg --check-capabilities missing '${_pat}':\n${log}")
  endif()
endforeach()

set(_err_pkg_exe "${OUT_DIR}/capabilities_err_pkg.exe")
zanc2_cap_run("--publish" "${_err_pkg_dir}" "${_err_pkg_dir}/Main.zan" "${_err_pkg_exe}" rc log)
if("${rc}" STREQUAL "0")
  message(FATAL_ERROR "[S7] err_pkg --publish must fail with S0133:\n${log}")
endif()
if(NOT "${log}" MATCHES "S0133")
  message(FATAL_ERROR "[S7] err_pkg --publish missing S0133:\n${log}")
endif()

# 4. Entry manifest without capabilities must fail even though no loaded manifest declares one.
set(_missing_root_dir "${CAP_DIR}/missing_root")
zanc2_cap_run("--check-capabilities" "${_missing_root_dir}" "${_missing_root_dir}/Main.zan" "" rc log)
if("${rc}" STREQUAL "0")
  message(FATAL_ERROR "[S7] missing_root --check-capabilities must fail:\n${log}")
endif()
foreach(_pat "S0133" "capabilities" "zan\\.proj" "File")
  if(NOT "${log}" MATCHES "${_pat}")
    message(FATAL_ERROR "[S7] missing_root --check-capabilities missing '${_pat}':\n${log}")
  endif()
endforeach()

# 5. A dependency without a capabilities field is still authorized by the entry project;
#    its inferred File capability cannot bypass an empty entry declaration.
set(_missing_pkg_dir "${CAP_DIR}/missing_pkg")
zanc2_cap_run("--check-capabilities" "${_missing_pkg_dir}" "${_missing_pkg_dir}/Main.zan" "" rc log)
if("${rc}" STREQUAL "0")
  message(FATAL_ERROR "[S7] missing_pkg --check-capabilities must fail:\n${log}")
endif()
foreach(_pat "S0133" "File" "zan\\.proj")
  if(NOT "${log}" MATCHES "${_pat}")
    message(FATAL_ERROR "[S7] missing_pkg --check-capabilities missing '${_pat}':\n${log}")
  endif()
endforeach()

# 6. Passing a pure dependency package before the entry file must not misattribute
#    capabilities to method index 0 (TryGetValue out-default bug), and pure IEEE-754
#    scalar bitcasts (BitConverter.DoubleToInt64Bits / NativeMemory.AsI64) must not
#    require the Native capability.
set(_order_dir "${CAP_DIR}/order_bitcast_proj")
execute_process(
  COMMAND "${ZANC2}" "${_order_dir}/packages/PkgPure/src/PkgPure.zan" "${_order_dir}/Main.zan"
          --auto-stdlib --check-capabilities --check-only
  WORKING_DIRECTORY "${_order_dir}"
  RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
set(log "${outp}\n${errp}")
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "[S7] order_bitcast_proj --check-capabilities failed (rc=${rc}):\n${log}")
endif()
if("${log}" MATCHES "S0133")
  message(FATAL_ERROR "[S7] order_bitcast_proj must not emit S0133:\n${log}")
endif()

# 7. Downstream virtual/interface overrides in another package (PkgPlug) must not
#    bleed capabilities back into an upstream pure framework package (PkgFw), while
#    still being enforced on PkgPlug and the entry zan.proj.
set(_virt_dir "${CAP_DIR}/virt_downstream_proj")
execute_process(
  COMMAND "${ZANC2}" "${_virt_dir}/packages/PkgFw/src/PkgFw.zan"
          "${_virt_dir}/packages/PkgPlug/src/PkgPlug.zan"
          "${_virt_dir}/Main.zan"
          --auto-stdlib --check-capabilities --check-only
  WORKING_DIRECTORY "${_virt_dir}"
  RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
set(log "${outp}\n${errp}")
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "[S7] virt_downstream_proj --check-capabilities failed (rc=${rc}):\n${log}")
endif()
if("${log}" MATCHES "S0133")
  message(FATAL_ERROR "[S7] virt_downstream_proj must not emit S0133:\n${log}")
endif()

# 8. App directory containing both zan.proj (declaring capabilities) and zan.pkg
#    (declaring only [dependencies], as in all shipped project templates) must
#    resolve zan.proj rather than letting zan.pkg shadow it.
set(_dual_dir "${CAP_DIR}/dual_manifest_proj")
zanc2_cap_run("--check-capabilities" "${_dual_dir}" "${_dual_dir}/Main.zan" "" rc log)
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "[S7] dual_manifest_proj --check-capabilities failed (rc=${rc}):\n${log}")
endif()
if("${log}" MATCHES "S0133")
  message(FATAL_ERROR "[S7] dual_manifest_proj must not emit S0133:\n${log}")
endif()

# 9. Using bounds-checked System.Buffer primitives (BlockCopy/Fill/IndexOf/CopyString/GetString/Crc32C)
#    must NOT require the Native capability, so pure managed packages stay capabilities = [].
set(_buf_pure_dir "${CAP_DIR}/buffer_pure_proj")
zanc2_cap_run("--check-capabilities" "${_buf_pure_dir}" "${_buf_pure_dir}/Main.zan" "" rc log)
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "[S7] buffer_pure_proj --check-capabilities failed (rc=${rc}):\n${log}")
endif()
if("${log}" MATCHES "S0133")
  message(FATAL_ERROR "[S7] buffer_pure_proj must not emit S0133:\n${log}")
endif()

# 10. A non-stdlib package calling NativeMemory.Copy directly must NOT poison
#     the shared stdlib NativeMemory.Copy method and transitively infect an
#     unrelated pure package calling System.Buffer.CopyString / Array.Copy.
set(_buf_poison_dir "${CAP_DIR}/buffer_no_stdlib_poison")
execute_process(
  COMMAND "${ZANC2}"
          "${_buf_poison_dir}/pure_pkg/PureHelper.zan"
          "${_buf_poison_dir}/raw_pkg/RawHelper.zan"
          "${_buf_poison_dir}/Main.zan"
          --auto-stdlib --check-capabilities --check-only
  WORKING_DIRECTORY "${_buf_poison_dir}"
  RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
set(log "${outp}\n${errp}")
if(NOT "${rc}" STREQUAL "0")
  message(FATAL_ERROR "[S7] buffer_no_stdlib_poison --check-capabilities failed (rc=${rc}):\n${log}")
endif()
if("${log}" MATCHES "S0133")
  message(FATAL_ERROR "[S7] buffer_no_stdlib_poison must not emit S0133:\n${log}")
endif()

message(STATUS "S7 capability manifest inference & --publish gate verified")
