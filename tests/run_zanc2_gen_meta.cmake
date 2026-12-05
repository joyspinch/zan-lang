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
