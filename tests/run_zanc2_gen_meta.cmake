# zanc2 --gen-meta <json> (with the --no-pkg-gen/--no-pullin-filter/--gen-meta-bodies switches
# zan-mvc passes): exits 0 after writing the Stage0 declarations.json schema, without linking.
#   -DZANC2=<zanc2> -DSRC=<case.zan> -DOUT_DIR=<dir>
if(NOT ZANC2 OR NOT SRC OR NOT OUT_DIR)
  message(FATAL_ERROR "ZANC2, SRC and OUT_DIR are required")
endif()
file(MAKE_DIRECTORY "${OUT_DIR}")
set(_meta "${OUT_DIR}/zanc2_gen_meta.json")
set(_exe "${OUT_DIR}/zanc2_gen_meta_exe")
file(REMOVE "${_meta}" "${_exe}")
execute_process(
  COMMAND "${ZANC2}" "${SRC}" --auto-stdlib -o "${_exe}"
    --no-pkg-gen --no-pullin-filter --gen-meta-bodies --gen-meta "${_meta}"
  RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 300)
if(NOT rc EQUAL 0)
  message(FATAL_ERROR "zanc2 --gen-meta failed (rc=${rc}):\n${outp}\n${errp}")
endif()
if(NOT EXISTS "${_meta}")
  message(FATAL_ERROR "--gen-meta wrote no metadata")
endif()
if(EXISTS "${_exe}")
  message(FATAL_ERROR "--gen-meta must exit before codegen/link, but ${_exe} was produced")
endif()
file(READ "${_meta}" _json)
foreach(_needle IN ITEMS
    "\"version\":1"
    "\"name\":\"Orders\""
    "\"ns\":\"MetaProbe\""
    "\"name\":\"List\""
    "/orders/list"
    "HttpGet"
    "\"from_stdlib\":false")
  string(FIND "${_json}" "${_needle}" _pos)
  if(_pos EQUAL -1)
    message(FATAL_ERROR "declarations.json lacks ${_needle}:\n${_json}")
  endif()
endforeach()
message(STATUS "OK: zanc2 --gen-meta")

# --no-pkg-gen suppresses execution, not classification in declaration metadata.
# Use a directory outside packages/ so the fallback path heuristic cannot mask
# generator discovery. Only the package's own tools/ tree is excluded.
set(_pkg "${OUT_DIR}/meta_generator_probe")
file(MAKE_DIRECTORY "${_pkg}/src/Nested/tools" "${_pkg}/tools/Probe")
file(WRITE "${_pkg}/zan.pkg" "name = \"MetaFixture\"\ngenerator = \"unavailable-test-tool\"\n")
function(check_generator_metadata _dir _expected)
  set(_path "${_pkg}/${_dir}/Input.zan")
  file(WRITE "${_path}" "namespace MetaFixture;\npublic class Probe {}\n")
  set(_output "${_pkg}/${_dir}/metadata.json")
  file(REMOVE "${_output}")
  execute_process(COMMAND "${ZANC2}" "${_path}" --no-pkg-gen --gen-meta "${_output}" ${ARGN}
    RESULT_VARIABLE rc OUTPUT_VARIABLE outp ERROR_VARIABLE errp TIMEOUT 30)
  if(NOT "${rc}" STREQUAL "0")
    message(FATAL_ERROR "${_dir}: metadata failed: ${outp}${errp}")
  endif()
  file(READ "${_output}" _json)
  string(FIND "${_json}" "\"from_package\":${_expected}" _found)
  if(_found EQUAL -1)
    message(FATAL_ERROR "${_dir} ${ARGN}: expected from_package=${_expected}: ${_json}")
  endif()
endfunction()

check_generator_metadata(tools/Probe false)
check_generator_metadata(tools/Probe false --search-root "${_pkg}/src")
check_generator_metadata(src/Nested/tools true)

# Implicit discovery stops at the nearest manifest and at eight directories.
# An explicit root can still select a more distant package or its parent.
set(_deep "src/a/b/c/d/e/f/g")
file(MAKE_DIRECTORY "${_pkg}/${_deep}" "${_pkg}/src/Inner/Child" "${_pkg}/src/Inner/Json/Child")
file(WRITE "${_pkg}/src/Inner/zan.pkg" "name = \"Inner\"\n")
file(WRITE "${_pkg}/src/Inner/Json/zan.json" "{\"name\":\"Json\",\"generator\":\"metadata-only\"}")
check_generator_metadata("${_deep}" false)
check_generator_metadata("${_deep}" true --search-root "${_pkg}/src")
check_generator_metadata(src/Inner/Child false)
check_generator_metadata(src/Inner/Child true --search-root "${_pkg}")
check_generator_metadata(src/Inner/Json/Child true)
