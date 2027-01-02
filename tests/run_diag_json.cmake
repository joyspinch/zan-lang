cmake_minimum_required(VERSION 3.16)

# S1（docs/ZAN_STANDARD.md §1）：zanc --diag=json 的契约用例。
#   1. stderr 每个非空行都是合法 JSON（纯 JSON Lines，无文本混入）；
#   2. 恰好一条 diagnostic：E0032，位置与 fix-it 与期望一致；
#   3. 末行 summary 的 errors 计数正确；
#   4. 把 fix-it 应用回源码后重新编译必须成功——补丁可机器直接应用。
# 参数：ZANC SRC OUT_EXE FIXED_SRC EXPECT_CODE EXPECT_LINE EXPECT_COL
#       EXPECT_FIX_LINE EXPECT_FIX_COL EXPECT_FIX_TEXT_ASCII
# 补丁文本以 ASCII 码列表传入（';' = 59，"weak " = 119;101;97;107;32）：分号
# 字符本身穿过 add_test/-D 会被当成列表分隔符，-D 还会吃掉尾部空格。
# 可选 ZANC_EXTRA（列表）：两次编译都追加，如 S11 用 --auto-stdlib;--deny-warnings
# 把告警升为错误，并验证补丁应用后告警消失。
foreach(_v ZANC SRC OUT_EXE FIXED_SRC EXPECT_CODE EXPECT_LINE EXPECT_COL
           EXPECT_FIX_LINE EXPECT_FIX_COL EXPECT_FIX_TEXT_ASCII)
  if(NOT DEFINED ${_v})
    message(FATAL_ERROR "${_v} is required")
  endif()
endforeach()
string(ASCII ${EXPECT_FIX_TEXT_ASCII} EXPECT_FIX_TEXT)
get_filename_component(_fixed_dir "${FIXED_SRC}" DIRECTORY)
file(MAKE_DIRECTORY "${_fixed_dir}")

execute_process(
  COMMAND "${ZANC}" "${SRC}" ${ZANC_EXTRA} --diag=json -o "${OUT_EXE}"
  RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err)
if(rc EQUAL 0)
  message(FATAL_ERROR "expected compilation to fail:\n${out}\n${err}")
endif()

string(REPLACE "\r" "" err "${err}")
string(REPLACE ";" "\;" err_escaped "${err}")
string(REPLACE "\n" ";" lines "${err_escaped}")
set(diag_count 0)
set(summary "")
foreach(line IN LISTS lines)
  if(line STREQUAL "")
    continue()
  endif()
  string(JSON kind ERROR_VARIABLE jerr GET "${line}" kind)
  if(jerr)
    message(FATAL_ERROR "stderr line is not JSON (${jerr}): ${line}\n--- full stderr ---\n${err}")
  endif()
  if(kind STREQUAL "diagnostic")
    math(EXPR diag_count "${diag_count} + 1")
    set(diag "${line}")
  elseif(kind STREQUAL "summary")
    set(summary "${line}")
  else()
    message(FATAL_ERROR "unexpected kind '${kind}': ${line}")
  endif()
endforeach()

if(NOT diag_count EQUAL 1)
  message(FATAL_ERROR "expected exactly 1 diagnostic, got ${diag_count}:\n${err}")
endif()
macro(expect_json json expected)
  string(JSON _got GET "${json}" ${ARGN})
  if(NOT _got STREQUAL "${expected}")
    message(FATAL_ERROR "JSON field '${ARGN}' = '${_got}', expected '${expected}':\n${json}")
  endif()
endmacro()
expect_json("${diag}" "error" severity)
expect_json("${diag}" "${EXPECT_CODE}" code)
expect_json("${diag}" "${EXPECT_LINE}" line)
expect_json("${diag}" "${EXPECT_COL}" col)
string(JSON nfix LENGTH "${diag}" fixits)
if(NOT nfix EQUAL 1)
  message(FATAL_ERROR "expected 1 fix-it, got ${nfix}:\n${diag}")
endif()
expect_json("${diag}" "${EXPECT_FIX_LINE}" fixits 0 line)
expect_json("${diag}" "${EXPECT_FIX_COL}" fixits 0 col)
expect_json("${diag}" "0" fixits 0 length)
expect_json("${diag}" "${EXPECT_FIX_TEXT}" fixits 0 text)
if(EXPECT_CODE STREQUAL "W2111")
  expect_json("${diag}" "docs/SPEC.md#spec-arc-07" spec)
  expect_json("${diag}" "tests/conformance/closure_cycle_warning.zan" conformance)
elseif(EXPECT_CODE STREQUAL "E0032")
  expect_json("${diag}" "docs/DIAGNOSTIC_CODES.md#e0032" spec)
  expect_json("${diag}" "tests/diag/diag_json_missing_semicolon.zan" conformance)
else()
  string(JSON _got_spec ERROR_VARIABLE _spec_err GET "${diag}" spec)
  if(_spec_err OR _got_spec STREQUAL "")
    message(FATAL_ERROR "missing non-empty 'spec' link in diagnostic:\n${diag}")
  endif()
endif()
if(summary STREQUAL "")
  message(FATAL_ERROR "missing summary line:\n${err}")
endif()
expect_json("${summary}" "1" errors)

# 按 offset 把补丁应用回源码再编译，必须成功。CMake 的 string() 按字节计，
# 与 JSON 的 offset（0 起、字节）同口径，含 UTF-8 注释也成立。
string(JSON fix_off GET "${diag}" fixits 0 offset)
file(READ "${SRC}" src_text)
set(_adj_off ${fix_off})
if(fix_off GREATER 0)
  file(READ "${SRC}" _src_hex HEX)
  math(EXPR _hex_end "${fix_off} * 2")
  string(SUBSTRING "${_src_hex}" 0 ${_hex_end} _head_hex)
  string(REGEX MATCHALL ".." _head_bytes "${_head_hex}")
  list(FILTER _head_bytes INCLUDE REGEX "^0d$")
  list(LENGTH _head_bytes _cr_count)
  math(EXPR _adj_off "${fix_off} - ${_cr_count}")
endif()
string(SUBSTRING "${src_text}" 0 ${_adj_off} head_text)
string(SUBSTRING "${src_text}" ${_adj_off} -1 tail_text)
file(WRITE "${FIXED_SRC}" "${head_text}${EXPECT_FIX_TEXT}${tail_text}")

execute_process(
  COMMAND "${ZANC}" "${FIXED_SRC}" ${ZANC_EXTRA} --diag=json -o "${OUT_EXE}"
  RESULT_VARIABLE rc2 OUTPUT_VARIABLE out2 ERROR_VARIABLE err2)
if(NOT rc2 EQUAL 0)
  message(FATAL_ERROR "applying the fix-it did not make the source compile:\n${err2}")
endif()
