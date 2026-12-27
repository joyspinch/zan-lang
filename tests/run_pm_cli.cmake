# Local input fixtures keep package-manager tests offline and independent of SDK releases.
function(make_fixture name version)
  set(dir "${WORK_DIR}/packages/Fixture.${name}")
  file(MAKE_DIRECTORY "${dir}/src")
  file(WRITE "${dir}/zan.pkg" "name = \"Fixture.${name}\"\nversion = \"${version}\"\n")
  file(WRITE "${dir}/src/Item.zan" "namespace Fixture.${name};\npublic class Item {}\n")
endfunction()

# run_pm_cli.cmake: tests zan-pm CLI end-to-end
if(NOT DEFINED ZAN_PM OR NOT DEFINED WORK_DIR)
    message(FATAL_ERROR "ZAN_PM and WORK_DIR must be defined")
endif()

file(REMOVE_RECURSE "${WORK_DIR}")
file(MAKE_DIRECTORY "${WORK_DIR}")
make_fixture(Linq 1.2.0)
make_fixture(Data 0.2.0)
make_fixture(Caching 1.0.0)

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

# Exercise both encoders and an unwritable destination before adding dependencies.
foreach(format IN ITEMS zip tar.gz)
    set(archive "${WORK_DIR}/SampleApp.${format}")
    execute_process(COMMAND "${ZAN_PM}" pack --project "${WORK_DIR}" -o "${archive}"
        RESULT_VARIABLE res OUTPUT_VARIABLE out ERROR_VARIABLE err)
    if(NOT res EQUAL 0 OR NOT EXISTS "${archive}")
        message(FATAL_ERROR "zan-pm pack ${format} failed (${res}): ${out}\n${err}")
    endif()
    file(SHA256 "${archive}" sha)
    if(NOT out MATCHES "${sha}")
        message(FATAL_ERROR "zan-pm pack ${format} returned a different checksum: ${out}")
    endif()
    file(REMOVE "${archive}")
endforeach()
execute_process(COMMAND "${ZAN_PM}" pack --project "${WORK_DIR}" -o "${WORK_DIR}/zan.pkg/blocked.zip"
    RESULT_VARIABLE res OUTPUT_VARIABLE out ERROR_VARIABLE err)
if(NOT res EQUAL 1 OR NOT err MATCHES "failed to write archive")
    message(FATAL_ERROR "zan-pm pack failed to report output error (${res}): ${out}\n${err}")
endif()

# 2. Rewriting dependencies must retain the source namespace contract.
file(READ "${WORK_DIR}/zan.pkg" init_pkg)
file(WRITE "${WORK_DIR}/zan.pkg" "namespace_root = \"Example.Sample\"\nnamespace_layout = \"directory\"\n${init_pkg}")
execute_process(
    COMMAND "${ZAN_PM}" add Fixture.Linq "^1.2.0" --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm add failed (${res}): ${out}\n${err}")
endif()

file(READ "${WORK_DIR}/zan.pkg" updated_pkg)
string(FIND "${updated_pkg}" "namespace_root = \"Example.Sample\"" ns_pos)
if(ns_pos EQUAL -1)
    message(FATAL_ERROR "zan-pm add dropped namespace_root: ${updated_pkg}")
endif()

string(FIND "${updated_pkg}" "namespace_layout = \"directory\"" layout_pos)
if(layout_pos EQUAL -1)
    message(FATAL_ERROR "zan-pm add dropped namespace_layout: ${updated_pkg}")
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
if(NOT out MATCHES "Fixture\\.Linq")
    message(FATAL_ERROR "zan-pm list did not output Fixture.Linq: ${out}")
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

# 4b. A file occupying the installation path must survive a failed directory
# move. Report the package error and clean up the temporary directory.
set(blocker "${WORK_DIR}/.zan-packages/Fixture.Linq")
file(MAKE_DIRECTORY "${WORK_DIR}/.zan-packages")
file(WRITE "${blocker}" "keep")
execute_process(COMMAND "${ZAN_PM}" restore --project "${WORK_DIR}"
    RESULT_VARIABLE res OUTPUT_VARIABLE out ERROR_VARIABLE err)
file(GLOB leftovers "${WORK_DIR}/.zan-packages/.stage-*")
file(READ "${blocker}" contents)
if(res EQUAL 0 OR NOT err MATCHES "failed to materialize package 'Fixture.Linq'" OR leftovers OR NOT contents STREQUAL "keep")
    message(FATAL_ERROR "unexpected restore conflict result (${res}): ${out} ${err} ${leftovers}")
endif()
file(REMOVE "${blocker}")

# 4c. zan-pm restore with zan.pkg
execute_process(
    COMMAND "${ZAN_PM}" restore --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm restore on zan.pkg failed (${res}): ${out}\n${err}")
endif()
if(NOT IS_DIRECTORY "${WORK_DIR}/.zan-packages/Fixture.Linq")
    message(FATAL_ERROR "zan-pm restore did not download Fixture.Linq into .zan-packages")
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
    COMMAND "${ZAN_PM}" remove Fixture.Linq --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm remove failed (${res}): ${out}\n${err}")
endif()

file(REMOVE_RECURSE "${WORK_DIR}")
file(MAKE_DIRECTORY "${WORK_DIR}")
make_fixture(Linq 1.2.0)
make_fixture(Data 0.2.0)
make_fixture(Caching 1.0.0)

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
    COMMAND "${ZAN_PM}" add Fixture.Data "^0.2.0" --project "${WORK_DIR}"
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
if(NOT out MATCHES "Fixture\\.Data")
    message(FATAL_ERROR "zan-pm list did not output Fixture.Data: ${out}")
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
if(NOT IS_DIRECTORY "${WORK_DIR}/.zan-packages/Fixture.Data")
    message(FATAL_ERROR "zan-pm restore did not download Fixture.Data into .zan-packages")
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

# 12. Use independent packages so a transitive dependency cannot mask a
# missing array element. The JSON case above already restores the Fixture.Data tree.
file(REMOVE_RECURSE "${WORK_DIR}")
file(MAKE_DIRECTORY "${WORK_DIR}")
make_fixture(Linq 1.2.0)
make_fixture(Data 0.2.0)
make_fixture(Caching 1.0.0)
file(WRITE "${WORK_DIR}/zan.pkg" "name = \"ArrayDepApp\"\nversion = \"1.0.0\"\ndeps = [\n  \"Fixture.Caching\",\n  \"Fixture.Linq >= 1.0.0\"\n]\n")
execute_process(
    COMMAND "${ZAN_PM}" restore --project "${WORK_DIR}"
    RESULT_VARIABLE res
    OUTPUT_VARIABLE out
    ERROR_VARIABLE err
)
if(NOT res EQUAL 0)
    message(FATAL_ERROR "zan-pm restore with top-level deps array failed (${res}): ${out}\n${err}")
endif()
if(NOT IS_DIRECTORY "${WORK_DIR}/.zan-packages/Fixture.Caching" OR NOT IS_DIRECTORY "${WORK_DIR}/.zan-packages/Fixture.Linq")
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

# 14. Registry index signature verification (P-256 public key pinned from a PEM file).
set(_pm_fixture_dir "${CMAKE_CURRENT_LIST_DIR}/diag/pm_registry")
execute_process(
    COMMAND "${ZAN_PM}" verify-index "${_pm_fixture_dir}/index.json"
            --registry-key "${_pm_fixture_dir}/registry.pub.pem"
    RESULT_VARIABLE sig_res
    OUTPUT_VARIABLE sig_out
    ERROR_VARIABLE sig_err
)
if(NOT sig_res EQUAL 0)
    message(FATAL_ERROR "zan-pm verify-index failed (${sig_res}): ${sig_out}\n${sig_err}")
endif()

# 15. A tampered index must not verify against the same signature.
file(READ "${_pm_fixture_dir}/index.json" _index_text)
string(REPLACE "FixturePkg" "FixturePkgTampered" _tampered_text "${_index_text}")
file(WRITE "${WORK_DIR}/tampered_index.json" "${_tampered_text}")
execute_process(
    COMMAND "${ZAN_PM}" verify-index "${WORK_DIR}/tampered_index.json"
            --registry-key "${_pm_fixture_dir}/registry.pub.pem"
            --signature "${_pm_fixture_dir}/index.json.sig"
    RESULT_VARIABLE bad_sig_res
    OUTPUT_VARIABLE bad_sig_out
    ERROR_VARIABLE bad_sig_err
)
if(bad_sig_res EQUAL 0)
    message(FATAL_ERROR "zan-pm verify-index accepted a tampered index: ${bad_sig_out}\n${bad_sig_err}")
endif()
if(NOT bad_sig_err MATCHES "signature")
    message(FATAL_ERROR "zan-pm verify-index tamper error did not mention signature: ${bad_sig_out}\n${bad_sig_err}")
endif()

# 16. Remote registries must use HTTPS before any network access.
file(MAKE_DIRECTORY "${WORK_DIR}/http_proj")
file(WRITE "${WORK_DIR}/http_proj/zan.pkg" "name = \"HttpProj\"\nversion = \"1.0.0\"\n\n[dependencies]\nFixturePkg = \"^1.0.0\"\n")
execute_process(
    COMMAND "${ZAN_PM}" restore --project "${WORK_DIR}/http_proj"
            --registry "http://127.0.0.1:1/index.json"
            --registry-key "${_pm_fixture_dir}/registry.pub.pem"
    RESULT_VARIABLE http_res
    OUTPUT_VARIABLE http_out
    ERROR_VARIABLE http_err
)
if(http_res EQUAL 0)
    message(FATAL_ERROR "zan-pm accepted an http:// registry: ${http_out}\n${http_err}")
endif()
if(NOT http_err MATCHES "https")
    message(FATAL_ERROR "zan-pm http registry error did not mention https: ${http_out}\n${http_err}")
endif()

# 17. A remote package without a SHA-256 digest must fail before downloading.
file(MAKE_DIRECTORY "${WORK_DIR}/nosha_proj")
file(WRITE "${WORK_DIR}/nosha_proj/zan.pkg" "name = \"NoShaProj\"\nversion = \"1.0.0\"\n\n[dependencies]\nFixturePkg = \"^1.0.0\"\n")
file(WRITE "${WORK_DIR}/nosha_index.json" "{\"packages\":[{\"name\":\"FixturePkg\",\"version\":\"1.0.0\",\"url\":\"https://example.invalid/fixture.tar.gz\"}]}\n")
execute_process(
    COMMAND "${ZAN_PM}" restore --project "${WORK_DIR}/nosha_proj"
            --registry "${WORK_DIR}/nosha_index.json"
    RESULT_VARIABLE nosha_res
    OUTPUT_VARIABLE nosha_out
    ERROR_VARIABLE nosha_err
)
if(nosha_res EQUAL 0)
    message(FATAL_ERROR "zan-pm accepted a package without a SHA-256 digest: ${nosha_out}\n${nosha_err}")
endif()
if(NOT nosha_err MATCHES "SHA-256")
    message(FATAL_ERROR "zan-pm missing-digest error did not mention SHA-256: ${nosha_out}\n${nosha_err}")
endif()

# 18. Compiler version constraint (`zan = "..."`) validation, enforcement, and round-trip.
file(MAKE_DIRECTORY "${WORK_DIR}/zanver_ok")
file(WRITE "${WORK_DIR}/zanver_ok/zan.pkg" "name = \"ZanVerOk\"\nversion = \"1.0.0\"\nzan = \">=0.2.0\"\n")
execute_process(
    COMMAND "${ZAN_PM}" publish --project "${WORK_DIR}/zanver_ok"
    RESULT_VARIABLE zv_ok_res OUTPUT_VARIABLE zv_ok_out ERROR_VARIABLE zv_ok_err
)
if(NOT zv_ok_res EQUAL 0 OR NOT zv_ok_out MATCHES "Zan:      >=0\\.2\\.0")
    message(FATAL_ERROR "zan-pm publish failed for compatible zan constraint (${zv_ok_res}): ${zv_ok_out}\n${zv_ok_err}")
endif()
execute_process(
    COMMAND "${ZAN_PM}" add Fixture.Linq "^1.2.0" --project "${WORK_DIR}/zanver_ok"
    RESULT_VARIABLE zv_add_res OUTPUT_VARIABLE zv_add_out ERROR_VARIABLE zv_add_err
)
file(READ "${WORK_DIR}/zanver_ok/zan.pkg" zv_pkg_text)
if(NOT zv_add_res EQUAL 0 OR NOT zv_pkg_text MATCHES "zan = \">=0\\.2\\.0\"")
    message(FATAL_ERROR "zan-pm add dropped zan constraint: ${zv_pkg_text}")
endif()

file(MAKE_DIRECTORY "${WORK_DIR}/zanver_bad")
file(WRITE "${WORK_DIR}/zanver_bad/zan.pkg" "name = \"ZanVerBad\"\nversion = \"1.0.0\"\nzan = \"^99.0.0\"\n")
execute_process(
    COMMAND "${ZAN_PM}" publish --project "${WORK_DIR}/zanver_bad"
    RESULT_VARIABLE zv_bad_res OUTPUT_VARIABLE zv_bad_out ERROR_VARIABLE zv_bad_err
)
if(zv_bad_res EQUAL 0 OR NOT zv_bad_err MATCHES "requires Zan compiler")
    message(FATAL_ERROR "zan-pm did not reject incompatible zan constraint (${zv_bad_res}): ${zv_bad_out}\n${zv_bad_err}")
endif()

file(MAKE_DIRECTORY "${WORK_DIR}/zanver_inv")
file(WRITE "${WORK_DIR}/zanver_inv/zan.pkg" "name = \"ZanVerInv\"\nversion = \"1.0.0\"\nzan = \"not-a-ver\"\n")
execute_process(
    COMMAND "${ZAN_PM}" publish --project "${WORK_DIR}/zanver_inv"
    RESULT_VARIABLE zv_inv_res OUTPUT_VARIABLE zv_inv_out ERROR_VARIABLE zv_inv_err
)
if(zv_inv_res EQUAL 0 OR NOT zv_inv_err MATCHES "invalid Zan compiler version constraint")
    message(FATAL_ERROR "zan-pm did not reject invalid zan constraint (${zv_inv_res}): ${zv_inv_out}\n${zv_inv_err}")
endif()

# Clean up
file(REMOVE_RECURSE "${WORK_DIR}")
message(STATUS "zan-pm CLI test passed successfully")
