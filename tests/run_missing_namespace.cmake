# Missing imports must fail both pull-in modes, including metadata-only runs.
if(NOT DEFINED ZANC OR NOT DEFINED WORK OR NOT DEFINED STDLIB)
  message(FATAL_ERROR "ZANC, WORK and STDLIB are required")
endif()
file(MAKE_DIRECTORY "${WORK}/roots/Empty/Path")
file(WRITE "${WORK}/zan.proj" "name=MissingNamespaceRegression\n")
file(WRITE "${WORK}/input.zan"
  "using Zan.CompilerRegression.NoSuchPackage;\nusing Empty.Path;\nusing Missing.Second;\n"
  "using Missing.Second;\nusing Empty.Path;\nusing Zan.CompilerRegression.NoSuchPackage;\n"
  "class Program { static void Main() {} }\n")
foreach(mode filtered unfiltered)
  if(mode STREQUAL "unfiltered")
    set(ENV{ZAN_NO_PULLIN_FILTER} 1)
  else()
    unset(ENV{ZAN_NO_PULLIN_FILTER})
  endif()
  foreach(output metadata executable)
    set(meta "${WORK}/${mode}.json")
    set(exe "${WORK}/${mode}.exe")
    file(REMOVE "${meta}" "${exe}")
    if(output STREQUAL "metadata")
      set(args --gen-meta "${meta}")
    else()
      set(args -o "${exe}")
    endif()
    execute_process(COMMAND "${ZANC}" "${WORK}/input.zan"
      --stdlib-path "${STDLIB}" --auto-stdlib -I "${WORK}/roots" ${args}
      WORKING_DIRECTORY "${WORK}"
      RESULT_VARIABLE rc OUTPUT_VARIABLE out ERROR_VARIABLE err TIMEOUT 30)
    # Report each missing import once in encounter order. Empty.Path exists
    # on disk even though it contributes no declarations.
    string(REGEX MATCHALL "ZANPKG_MISSING namespace=[^ \r\n]+" missing "${err}")
    if(NOT "${rc}" STREQUAL "3" OR
       NOT "${missing}" STREQUAL "ZANPKG_MISSING namespace=Zan/CompilerRegression/NoSuchPackage;ZANPKG_MISSING namespace=Missing/Second" OR
       NOT err MATCHES "error:.*unresolved imported namespace")
      message(FATAL_ERROR "${mode}/${output}: expected missing namespace failure, got ${rc}: ${out}${err}")
    endif()
    if(EXISTS "${meta}" OR EXISTS "${exe}")
      message(FATAL_ERROR "${mode}/${output}: failed import published output")
    endif()
  endforeach()
endforeach()
message(STATUS "missing namespaces fail metadata and executable compilation")
