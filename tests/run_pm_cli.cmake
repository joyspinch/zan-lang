# run_pm_cli.cmake: tests zan-pm CLI end-to-end
if(NOT DEFINED ZAN_PM OR NOT DEFINED WORK_DIR)
    message(FATAL_ERROR "ZAN_PM and WORK_DIR must be defined")
endif()

file(REMOVE_RECURSE "${WORK_DIR}")
file(MAKE_DIRECTORY "${WORK_DIR}")

# 1. zan-pm init
execute_process(
    COMMAND "${ZAN_PM}" init SampleApp 1.0.0 --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm init failed (${res}): ${out}\n${err}")
endif()

if(NOT EXISTS "${WORK_DIR}/zan.pkg")
    message(FATAL_ERROR "zan.pkg was not generated")
endif()

# 2. zan-pm add
execute_process(
    COMMAND "${ZAN_PM}" add Zan.Linq "^1.2.0" --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm add failed (${res}): ${out}\n${err}")
endif()

# 3. zan-pm list
execute_process(
    COMMAND "${ZAN_PM}" list --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm list failed (${res}): ${out}\n${err}")
endif()
if(NOT out MATCHES "Zan\\.Linq")
    message(FATAL_ERROR "zan-pm list did not output Zan.Linq: ${out}")
endif()

# 4. zan-pm lock
execute_process(
    COMMAND "${ZAN_PM}" lock --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm lock failed (${res}): ${out}\n${err}")
endif()

if(NOT EXISTS "${WORK_DIR}/zan.lock")
    message(FATAL_ERROR "zan.lock was not generated")
endif()

# 4b. zan-pm restore with zan.pkg
execute_process(
    COMMAND "${ZAN_PM}" restore --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm restore on zan.pkg failed (${res}): ${out}\n${err}")
endif()
if(NOT IS_DIRECTORY "${WORK_DIR}/.zan-packages/Zan.Linq")
    message(FATAL_ERROR "zan-pm restore did not download Zan.Linq into .zan-packages")
endif()

# 5. zan-pm check
execute_process(
    COMMAND "${ZAN_PM}" check --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm check failed (${res}): ${out}\n${err}")
endif()

# 6. zan-pm remove
execute_process(
    COMMAND "${ZAN_PM}" remove Zan.Linq --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm remove failed (${res}): ${out}\n${err}")
endif()

file(REMOVE_RECURSE "${WORK_DIR}")
file(MAKE_DIRECTORY "${WORK_DIR}")

# 7. zan-pm init --json (JSON manifest workflow)
execute_process(
    COMMAND "${ZAN_PM}" init JsonApp 2.0.0 --json --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm init --json failed (${res}): ${out}\n${err}")
endif()

if(NOT EXISTS "${WORK_DIR}/zan.json")
    message(FATAL_ERROR "zan.json was not generated")
endif()

# 8. zan-pm add with zan.json
execute_process(
    COMMAND "${ZAN_PM}" add Zan.Data "^0.2.0" --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm add on zan.json failed (${res}): ${out}\n${err}")
endif()

# 9. zan-pm list with zan.json
execute_process(
    COMMAND "${ZAN_PM}" list --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm list on zan.json failed (${res}): ${out}\n${err}")
endif()
if(NOT out MATCHES "Zan\\.Data")
    message(FATAL_ERROR "zan-pm list did not output Zan.Data: ${out}")
endif()

# 10. zan-pm restore with zan.json
execute_process(
    COMMAND "${ZAN_PM}" restore --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm restore failed (${res}): ${out}\n${err}")
endif()
if(NOT IS_DIRECTORY "${WORK_DIR}/.zan-packages/Zan.Data")
    message(FATAL_ERROR "zan-pm restore did not download Zan.Data into .zan-packages")
endif()

# 11. zan-pm publish with zan.json
execute_process(
    COMMAND "${ZAN_PM}" publish --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm publish failed (${res}): ${out}\n${err}")
endif()

# 12. Test top-level deps array in zan.pkg
file(REMOVE_RECURSE "${WORK_DIR}")
file(MAKE_DIRECTORY "${WORK_DIR}")
file(WRITE "${WORK_DIR}/zan.pkg" "name = \"ArrayDepApp\"\nversion = \"1.0.0\"\ndeps = [\n  \"Zan.Data\",\n  \"Zan.Linq >= 1.0.0\"\n]\n")
execute_process(
    COMMAND "${ZAN_PM}" restore --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm restore with top-level deps array failed (${res}): ${out}\n${err}")
endif()
if(NOT IS_DIRECTORY "${WORK_DIR}/.zan-packages/Zan.Data" OR NOT IS_DIRECTORY "${WORK_DIR}/.zan-packages/Zan.Linq")
    message(FATAL_ERROR "zan-pm restore did not restore packages from top-level deps array")
endif()

# 13. Test zan-pm verify & inspect-zmod on .zmod artifacts
file(WRITE "${WORK_DIR}/bad.zmod" "BADZMOD_HEADER_1234567890")
execute_process(
    COMMAND "${ZAN_PM}" verify "${WORK_DIR}/bad.zmod"
    RESULT_VARIABLE bad_res
    OUTPUT_VARIABLE bad_out
    ERROR_VARIABLE bad_err
)
if(bad_res EQUAL 0)
    message(FATAL_ERROR "zan-pm verify unexpectedly succeeded on invalid .zmod")
endif()

get_filename_component(_pm_bin_dir "${ZAN_PM}" DIRECTORY)
set(_zanc_bin "")
if(EXISTS "${_pm_bin_dir}/zanc2_stage2")
    set(_zanc_bin "${_pm_bin_dir}/zanc2_stage2")
elseif(EXISTS "${_pm_bin_dir}/zanc2")
    set(_zanc_bin "${_pm_bin_dir}/zanc2")
endif()

if(NOT "${_zanc_bin}" STREQUAL "")
    file(WRITE "${WORK_DIR}/pm_zmod_sample.zan" "namespace PmZmodSample;\npublic class Greeter {\n    public static int Value() { return 7; }\n}\n")
    execute_process(
        COMMAND "${_zanc_bin}" --emit-zmod -o "${WORK_DIR}/pm_zmod_sample.zmod" "${WORK_DIR}/pm_zmod_sample.zan"
        RESULT_VARIABLE emit_res
        OUTPUT_VARIABLE emit_out
        ERROR_VARIABLE emit_err
    )
    if(NOT emit_res EQUAL 0)
        message(FATAL_ERROR "zanc --emit-zmod failed (${emit_res}): ${emit_out}\n${emit_err}")
    endif()

    execute_process(
        COMMAND "${ZAN_PM}" verify "${WORK_DIR}/pm_zmod_sample.zmod"
        RESULT_VARIABLE v_res
        OUTPUT_VARIABLE v_out
        ERROR_VARIABLE v_err
    )
    if(NOT v_res EQUAL 0)
        message(FATAL_ERROR "zan-pm verify .zmod failed (${v_res}): ${v_out}\n${v_err}")
    endif()
    if(NOT v_out MATCHES "moduleKey=")
        message(FATAL_ERROR "zan-pm verify .zmod output missing moduleKey: ${v_out}")
    endif()

    execute_process(
        COMMAND "${ZAN_PM}" inspect-zmod "${WORK_DIR}/pm_zmod_sample.zmod"
        RESULT_VARIABLE i_res
        OUTPUT_VARIABLE i_out
        ERROR_VARIABLE i_err
    )
    if(NOT i_res EQUAL 0)
        message(FATAL_ERROR "zan-pm inspect-zmod failed (${i_res}): ${i_out}\n${i_err}")
    endif()
    if(NOT i_out MATCHES "ModuleKey:" OR NOT i_out MATCHES "META:")
        message(FATAL_ERROR "zan-pm inspect-zmod output missing expected fields: ${i_out}")
    endif()
endif()

# Clean up
file(REMOVE_RECURSE "${WORK_DIR}")
message(STATUS "zan-pm CLI test passed successfully")
