# ---- Policy: components own their drawing, examples only use them ----
# A gauge drawn a second time inside a demo drifts from the component the moment
# the component is fixed -- so the arc/sector primitives a dial is made of are
# banned outside stdlib (games excepted; they render their own scene).
add_test(NAME policy_no_widget_drawing
  COMMAND ${CMAKE_COMMAND} -DROOT=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_no_widget_drawing.cmake)

add_test(NAME policy_gallery_coverage
  COMMAND ${CMAKE_COMMAND} -DROOT=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_gallery_coverage.cmake)

# ---- Policy: a CSS comment body must not contain `*/` ----
# Comments do not nest, so a `*/` inside one ends it early and the remaining
# prose glues itself onto the next rule's first selector -- which is how the
# `input` base rule silently vanished (no border, no field background) while
# `textarea`/`select` in the same selector list kept theirs.
add_test(NAME policy_css_comment_hygiene
  COMMAND ${CMAKE_COMMAND} -DROOT=${CMAKE_SOURCE_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_css_comment_hygiene.cmake)
set_tests_properties(policy_css_comment_hygiene PROPERTIES
  LABELS "full;standard;smoke;gui")

# ---- Runtime diagnostics: parser must not hang/OOM on malformed input ----
add_test(NAME diag_no_runaway
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/bad_member.zan --dump-ast)
set_tests_properties(diag_no_runaway PROPERTIES TIMEOUT 20)

# A property called as a method (`list.Count()`) must be a compile error, not a
# silent constant 0.
add_test(NAME diag_property_call
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/property_call.zan
    -o ${CMAKE_BINARY_DIR}/cases/diag_property_call${_exe_ext})
set_tests_properties(diag_property_call PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# A fully-qualified call whose whole name path is unknown (`Foo.Bar.Baz.Quux`)
# must be a compile error, not a silent no-op. The single-segment check that
# catches `X.Method()` used to miss the deeper path.
add_test(NAME diag_fully_qualified_unresolved
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/fully_qualified_unresolved.zan
    -o ${CMAKE_BINARY_DIR}/cases/diag_fully_qualified_unresolved${_exe_ext})
set_tests_properties(diag_fully_qualified_unresolved PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# A fully-qualified call whose *namespace prefix* is wrong
# (`System.Whatever.Encoding`, while Encoding lives in System.Text) must be a
# compile error. The resolver used to fall back to the last path segment and
# bind the `using`-imported class of the same name: no diagnostic, a mismatched
# return type, and a 0xC0000005 access violation at run time.
add_test(NAME diag_qualified_name_wrong_namespace
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/qualified_name_wrong_namespace.zan
    --auto-stdlib
    -o ${CMAKE_BINARY_DIR}/cases/diag_qualified_name_wrong_namespace${_exe_ext})
set_tests_properties(diag_qualified_name_wrong_namespace PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# A write to a getter-only property (no setter) -- plain `=`, `+=`, `++`, or an
# object-initializer entry -- must be a compile error, not a silent store into
# the backing slot that a custom getter never reads back.
add_test(NAME diag_readonly_property_write
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/readonly_property_write.zan
    -o ${CMAKE_BINARY_DIR}/cases/diag_readonly_property_write${_exe_ext})
set_tests_properties(diag_readonly_property_write PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# The same initializer check must cover the factory-continuation shape
# (`Maker.New() { ... }`), whose members are named without a receiver scope:
# the unknown member and the getter-only write both used to pass silently.
add_test(NAME diag_factory_initializer_member
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/factory_initializer_member.zan
    -o ${CMAKE_BINARY_DIR}/cases/diag_factory_initializer_member${_exe_ext})
set_tests_properties(diag_factory_initializer_member PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

add_test(NAME diag_factory_initializer_readonly
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/factory_initializer_readonly.zan
    -o ${CMAKE_BINARY_DIR}/cases/diag_factory_initializer_readonly${_exe_ext})
set_tests_properties(diag_factory_initializer_readonly PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# An `init` accessor is a setter restricted to object initialization; a plain
# `obj.Prop = v` after construction must be a compile error.
# An instance `extern` method (missing `static`) must be a compile error at
# the declaration, not an LLVM verification failure ("Invalid bitcast" /
# wrong argument count) with no usable diagnostic.
add_test(NAME diag_extern_instance_method
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/extern_instance_method.zan
    -o ${CMAKE_BINARY_DIR}/cases/diag_extern_instance_method${_exe_ext})
set_tests_properties(diag_extern_instance_method PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

add_test(NAME diag_init_only_write
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/init_only_write.zan
    -o ${CMAKE_BINARY_DIR}/cases/diag_init_only_write${_exe_ext})
set_tests_properties(diag_init_only_write PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)


# A shared table column wider than the runtime's ceiling is refused where it is
# declared: at run time Create() would merely answer false and the program would
# carry on without the table.
add_test(NAME diag_shared_table_column_width
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/shared_table_column_width.zan
    --auto-stdlib
    -o ${CMAKE_BINARY_DIR}/cases/diag_shared_table_column_width${_exe_ext})
set_tests_properties(diag_shared_table_column_width PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# A [NoRuntime] method may not use anything that calls into the managed
# runtime; allocation is the headline case.
add_test(NAME diag_no_runtime_alloc
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/no_runtime_alloc.zan
    -o ${CMAKE_BINARY_DIR}/cases/diag_no_runtime_alloc${_exe_ext})
set_tests_properties(diag_no_runtime_alloc PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# ...and irgen must not slip ARC calls into its body either.
add_test(NAME diag_no_runtime_arc COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/no_runtime_arc.zan
  -DWORKDIR=${CMAKE_BINARY_DIR}
  -P ${CMAKE_SOURCE_DIR}/tests/run_no_runtime_ir.cmake)
set_tests_properties(diag_no_runtime_arc PROPERTIES TIMEOUT 60)

# Readonly `in` borrow parameters must forbid mutation, mutating methods,
# forwarding to `ref`/`out`, and `return ref` escape.
add_test(NAME diag_borrow_in_readonly_mut
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/borrow_in_readonly_mut.zan
    --auto-stdlib
    -o ${CMAKE_BINARY_DIR}/cases/diag_borrow_in_readonly_mut${_exe_ext})
set_tests_properties(diag_borrow_in_readonly_mut PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# Readonly `in` borrow parameters must forbid moving ~Copyable out, use-after-move,
# async methods, and lambda capture.
add_test(NAME diag_borrow_in_ownership
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/borrow_in_ownership.zan
    --auto-stdlib
    -o ${CMAKE_BINARY_DIR}/cases/diag_borrow_in_ownership${_exe_ext})
set_tests_properties(diag_borrow_in_ownership PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# Readonly `in` call sites must enforce modifier compatibility, definite
# assignment, and non-conflicting overloads.
add_test(NAME diag_borrow_in_call
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/borrow_in_call.zan
    --auto-stdlib
    -o ${CMAKE_BINARY_DIR}/cases/diag_borrow_in_call${_exe_ext})
set_tests_properties(diag_borrow_in_call PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# Readonly struct instance methods and `ref readonly` returns/locals must
# enforce non-mutation, readonly receiver calls, no mutable ref escape, and
# no ~Copyable move or lambda capture.
add_test(NAME diag_borrow_readonly_method_ref
  COMMAND ${_zanc2_tool_compiler} ${CMAKE_SOURCE_DIR}/tests/diag/borrow_readonly_method_ref_diag.zan
    --auto-stdlib
    -o ${CMAKE_BINARY_DIR}/cases/diag_borrow_readonly_method_ref${_exe_ext})
set_tests_properties(diag_borrow_readonly_method_ref PROPERTIES
  WILL_FAIL TRUE TIMEOUT 60)

# Exercise the pure Zan frontend and require an error for each operation in the fixtures.
set(_borrow_in_readonly_mut_lines 16 17 18 19 20 21 22 23 26 27)
set(_borrow_in_ownership_lines 14 15 17 23 30 33)
set(_borrow_in_call_lines 7 11 12 13 16 18)
set(_borrow_readonly_method_ref_diag_lines
  8 11 14 17 20 22 36 37 64 69 74 78 90 91 92 93 94 95
  99 100 101 102 103 104 107 108 112 113 114 117)
foreach(_borrow_case IN ITEMS borrow_in_readonly_mut borrow_in_ownership
    borrow_in_call borrow_readonly_method_ref_diag)
  add_test(NAME diag_zanc2_${_borrow_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_stage2_exe}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/${_borrow_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_zanc2_${_borrow_case}${_exe_ext}
      "-DZANC_ARGS=--auto-stdlib;--check-only"
      "-DEXPECT_REGEX=error: \\[(S011[04]|E310[0-9])\\]"
      "-DEXPECT_ERROR_LINES=${_${_borrow_case}_lines}"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_zanc2_${_borrow_case} PROPERTIES TIMEOUT 60 LABELS stage2)
endforeach()

# Constructor arguments must reject `null` for value types (primitive/struct/enum).
add_test(NAME diag_ctor_null_value_arg
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/ctor_null_value_arg.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_ctor_null_value_arg${_exe_ext}
    "-DEXPECT_REGEX=\\[(E2018|S0110)\\]"
    -DEXPECT_ERROR_COUNT=3
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_ctor_null_value_arg PROPERTIES TIMEOUT 60)

# List<T> element access in plain loops avoids dynamic slot-width tag checks.
add_test(NAME codegen_list_width_hoist
  COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/list_width_hoist.zan
  -DWORKDIR=${CMAKE_BINARY_DIR}
  -P ${CMAKE_SOURCE_DIR}/tests/run_list_width_hoist_ir.cmake)
set_tests_properties(codegen_list_width_hoist PROPERTIES TIMEOUT 120)

# Late cleanup of resolved delegate calls requires LLVMRunPassesOnFunction.

# Apple arm64 reads per-thread runtime state (allocator cache, EH/ARC block) straight from the
# pthread TSD slot instead of calling pthread_getspecific or a Mach-O thread_local accessor.
add_test(NAME codegen_darwin_tsd
  COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/codegen/darwin_tsd.zan
  -DWORKDIR=${CMAKE_BINARY_DIR}
  -P ${CMAKE_SOURCE_DIR}/tests/run_darwin_tsd_ir.cmake)
set_tests_properties(codegen_darwin_tsd PROPERTIES TIMEOUT 120)

# A pointer-width native handle must never be implicitly truncated into a
# fixed 32-bit int. Exercise every conversion boundary independently so a new
# lowering path cannot bypass the source-language diagnostic.
foreach(_nint_boundary initializer assignment argument return expr_return async_return lambda_return generic_return)
  if(_nint_boundary STREQUAL "initializer")
    set(_nint_expect "\\[S0110\\] cannot assign value of type .nint. to variable")
  elseif(_nint_boundary STREQUAL "assignment")
    set(_nint_expect "\\[S0110\\] cannot assign value of type .nint. to target of type .int.")
  elseif(_nint_boundary STREQUAL "argument")
    set(_nint_expect "\\[S0114\\] no matching overload for .Take.")
  elseif(_nint_boundary STREQUAL "lambda_return")
    set(_nint_expect "\\[S0110\\] cannot assign value of type .\\(nint\\) -> nint.")
  else()
    set(_nint_expect "\\[S0111\\] cannot return value of type .nint. from method returning .int.")
  endif()
  add_test(NAME diag_nint_to_int_${_nint_boundary}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/nint_to_int_${_nint_boundary}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_nint_to_int_${_nint_boundary}${_exe_ext}
      "-DEXPECT_REGEX=${_nint_expect}"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_nint_to_int_${_nint_boundary} PROPERTIES TIMEOUT 60)
endforeach()

foreach(_field_init_kind static instance generic)
  add_test(NAME diag_field_initializer_narrowing_${_field_init_kind}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/field_initializer_narrowing_${_field_init_kind}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_field_initializer_narrowing_${_field_init_kind}${_exe_ext}
      "-DEXPECT_REGEX=\\[S0110\\] cannot initialize field .bad. of type .* with value of type .nint."
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_field_initializer_narrowing_${_field_init_kind}
    PROPERTIES TIMEOUT 60)
endforeach()

# A readonly field is writable only from a constructor of its declaring type.
# It used to parse and then be assignable from anywhere.
foreach(_ro_case method outside)
  add_test(NAME diag_readonly_assign_${_ro_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/readonly_assign_${_ro_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_readonly_assign_${_ro_case}${_exe_ext}
      "-DEXPECT_REGEX=cannot assign to readonly field"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_readonly_assign_${_ro_case} PROPERTIES TIMEOUT 60)
endforeach()

# Typed-ORM queries must reject literal/column type mismatches at compile
# time. dbgen used to lower `p.num == "abc"` / `p.name == 123` to a bound
# parameter of the wrong shape, silently running a type-coerced comparison;
# after GenDb's removal the checker misses these inside open-generic lambda
# bodies (member types only exist after specialization), so irgen emits
# E2045 instead of letting a mismatched ICmp reach LLVM verify.
if(ZAN_BUILD_SDK)
foreach(_mismatch int_string string_int)
  add_test(NAME diag_orm_where_${_mismatch}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/orm_where_${_mismatch}.zan
      "-DZANC_ARGS=--auto-stdlib"
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_orm_where_${_mismatch}${_exe_ext}
      "-DEXPECT_REGEX=\\[S0116\\] cannot compare"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_orm_where_${_mismatch} PROPERTIES TIMEOUT 60)
endforeach()

add_test(NAME diag_orm_set_string_int
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/orm_set_string_int.zan
    "-DZANC_ARGS=--auto-stdlib"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_orm_set_string_int${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .Set."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_orm_set_string_int PROPERTIES TIMEOUT 60)
endif()

# An enum member access naming a member that does not exist must be a compile
# error: irgen used to fold it to the constant 0, hiding stale references.
add_test(NAME diag_enum_unknown_member
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/enum_unknown_member.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_enum_unknown_member${_exe_ext}
    "-DEXPECT_REGEX=\\[S0108\\] type .DiagEnumMember.Kind. has no member .NoSuchMember."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_enum_unknown_member PROPERTIES TIMEOUT 60)

# A conditional's branches must share a common type (identical, implicitly
# convertible, or a common base class). The checker used to type it as the
# then branch alone, so `cond ? new A() : 123` only failed as a sourceless
# LLVM verification error when the ternary PHI mixed a pointer and an integer.
add_test(NAME diag_conditional_branch_mismatch
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/conditional_branch_mismatch.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_conditional_branch_mismatch${_exe_ext}
    "-DEXPECT_REGEX=\\[S0117\\] incompatible ternary branch types"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_conditional_branch_mismatch PROPERTIES TIMEOUT 60)

# A return value / assignment RHS must be implicitly convertible to the
# declared target type: the checker used to compare nothing, so
# `string F() { return 123; }` compiled and then dereferenced 123 as a string
# pointer at runtime. The check runs where the checker can resolve the target
# (declared return type, this.field / static field assignments).
add_test(NAME diag_return_type_mismatch
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/return_type_mismatch.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_return_type_mismatch${_exe_ext}
    "-DEXPECT_REGEX=\\[S0111\\] cannot return value of type .int. from method returning .string."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_return_type_mismatch PROPERTIES TIMEOUT 60)

# Task.Run(lambda/Action) produces a task WITHOUT a result: the action frame is
# released by the completion path. Declaring that handle as Task<T> and reading
# .Result/.Wait() made the same frame be released twice (completion path + user
# side) -- a runtime double free that aborted the process. The checker now types
# Task.Run/Spawn by argument shape, so the misuse is a compile-time error.
add_test(NAME diag_task_run_action_result_type
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/task_run_action_result_type.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_task_run_action_result_type${_exe_ext}
    "-DEXPECT_REGEX=\\[S0110\\] cannot assign value of type .Task. to variable .t. of type .Task<int>."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_task_run_action_result_type PROPERTIES TIMEOUT 60)
foreach(_task_method_case IN ITEMS params result)
  add_test(NAME diag_task_run_method_group_${_task_method_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/task_run_method_group_${_task_method_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_task_run_method_group_${_task_method_case}${_exe_ext}
      "-DEXPECT_REGEX=\\[(E2023|S0114|S0110)\\].*(Task.Run delegate must|no matching overload for .Run.|cannot assign value)"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_task_run_method_group_${_task_method_case} PROPERTIES TIMEOUT 60)
endforeach()

foreach(_task_binding_case IN ITEMS no_this type_instance value_static spawn_signature hidden_result)
  add_test(NAME diag_task_method_group_${_task_binding_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/task_method_group_${_task_binding_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_task_method_group_${_task_binding_case}${_exe_ext}
      "-DEXPECT_REGEX=\\[(E2023|E2088|S0105|S0114|S0110)\\].*(Task.(Run|Spawn) delegate must|static method|instance member|instance method|no matching overload|cannot assign)"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_task_method_group_${_task_binding_case} PROPERTIES TIMEOUT 60)
endforeach()

# An unknown type named in a `where` constraint used to be silently ignored,
# so the generic instantiation proceeded as if the constraint did not exist.
add_test(NAME diag_generic_constraint_unknown
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/generic_constraint_unknown.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_generic_constraint_unknown${_exe_ext}
    "-DEXPECT_REGEX=\\[S0010\\] unknown type .NoSuchConstraint."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_generic_constraint_unknown PROPERTIES TIMEOUT 60)

add_test(NAME diag_generic_new_constraint_no_default_ctor
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/generic_new_constraint_no_default_ctor.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_generic_new_constraint_no_default_ctor${_exe_ext}
    "-DEXPECT_REGEX=must have a public parameterless constructor to satisfy 'new\\(\\)' constraint"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_generic_new_constraint_no_default_ctor PROPERTIES TIMEOUT 60)

# sealed used to parse and vanish: deriving from a `sealed class` compiled
# with zero diagnostics. C# makes sealed a hard derivation barrier (CS0709).
add_test(NAME diag_sealed_derive
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/sealed_derive.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_sealed_derive${_exe_ext}
    "-DEXPECT_REGEX=\\[S0005\\] cannot inherit from sealed class .Base."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_sealed_derive PROPERTIES TIMEOUT 60)

# The null-receiver guard used to be order-blind: a `x == null` test AFTER
# the offending member access counted as a guard. Only preceding tests do.
add_test(NAME diag_null_guard_after_use
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/null_guard_after_use.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_null_guard_after_use${_exe_ext}
    "-DEXPECT_REGEX=can return null; accessing 'Name' on its result"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_null_guard_after_use PROPERTIES TIMEOUT 60)

# Lock traversal preserves both preceding-guard order and nullable returns.
foreach(_lock_null_case unguarded after_use later_body later_header locked_result locked_direct)
  add_test(NAME diag_null_guard_lock_${_lock_null_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/null_guard_lock.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_null_guard_lock_${_lock_null_case}${_exe_ext}
      "-DZANC_ARGS=--no-packages;-D${_lock_null_case}"
      "-DEXPECT_REGEX=can return null; accessing 'Name' on its result"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_null_guard_lock_${_lock_null_case} PROPERTIES TIMEOUT 60)
endforeach()

# Generic type arguments are invariant: List<int> is not a List<Box>, even
# though both erase to the same object pointer in IR. Passing a mismatched
# container used to compile and then dereference the elements as the wrong
# type at runtime (the A45 crash), so both the call-argument and the
# assignment/initializer paths must reject it.
foreach(_invariant_case arg assign)
  add_test(NAME diag_generic_invariant_${_invariant_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/generic_invariant_${_invariant_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_generic_invariant_${_invariant_case}${_exe_ext}
      "-DEXPECT_REGEX=\\[(S0114|S0110)\\] (no matching overload for .Take.|cannot assign value)"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_generic_invariant_${_invariant_case} PROPERTIES TIMEOUT 60)
endforeach()

add_test(NAME diag_host_generic_invariant_return
  COMMAND ${CMAKE_COMMAND} -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/host_generic_invariant_return.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_host_generic_invariant_return${_exe_ext}
    "-DEXPECT_REGEX=\\[S0111\\] cannot return value of type .HostInvariantBox<int>. from method returning .HostInvariantBox<string>."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_host_generic_invariant_return PROPERTIES TIMEOUT 60)

# Member access on a builtin scalar type must fail at compile time.
# Lowering the invalid access to zero can cause a runtime null dereference.
add_test(NAME diag_scalar_member_access
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/scalar_member_access.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_scalar_member_access${_exe_ext}
    "-DEXPECT_REGEX=type 'string' has no member 'path'"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_scalar_member_access PROPERTIES TIMEOUT 60)

add_test(NAME diag_string_join_wrong_arg_type
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/string_join_wrong_arg_type.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_string_join_wrong_arg_type${_exe_ext}
    "-DEXPECT_REGEX=error: \\[S0114\\] no matching overload for .Join. with 2 argument\\(s\\)"
    "-DEXPECT_ERROR_LINES=11;12"
    -DEXPECT_ERROR_COUNT=2
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_string_join_wrong_arg_type PROPERTIES TIMEOUT 60)

# Reading `obj.name` where the class (or its base chain) declares no such
# member must be a compile error: irgen used to fold the read to the constant
# 0, so a renamed or deleted field kept compiling and produced a wrong number
# or a null-pointer crash at runtime. Only the assignment side was diagnosed.
foreach(_member_read_case class_member_read class_member_read_inherited)
  add_test(NAME diag_${_member_read_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/${_member_read_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_${_member_read_case}${_exe_ext}
      "-DEXPECT_REGEX=has no member"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_${_member_read_case} PROPERTIES TIMEOUT 60)
endforeach()

# Assigning through a name nothing declares (`app.field = v` left behind when a
# static factory became a constructor) dropped the store without a diagnostic,
# while the same name read in a value position was already an error.
set(_undeclared_member_compiler ${_zanc2_tool_compiler})
if(ZAN_BOOTSTRAP_SEED)
  set(_undeclared_member_compiler "${_zanc2_stage2_exe}")
endif()
add_test(NAME diag_undeclared_member_target
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_undeclared_member_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/undeclared_member_target.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_undeclared_member_target${_exe_ext}
    "-DEXPECT_REGEX=undeclared identifier"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_undeclared_member_target PROPERTIES TIMEOUT 60)
if(ZAN_BOOTSTRAP_SEED)
  set_property(TEST diag_undeclared_member_target APPEND PROPERTY LABELS stage2)
endif()

# An unresolved static factory at the head of a method chain must be a compile
# error: the unclaimed outer call never emitted its receiver, so the missing
# method went unreported and the chain crashed at runtime.
add_test(NAME diag_unresolved_static_chain
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/unresolved_static_chain.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_unresolved_static_chain${_exe_ext}
    "-DEXPECT_REGEX=\\[S0114\\] no matching overload for .Create. with 0 argument\\(s\\)"
    "-DEXPECT_ERROR_COUNT=1"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_unresolved_static_chain PROPERTIES TIMEOUT 60)

# 索引器下标类型不匹配：读路径曾放行到 irgen，把 string 指针当下标送进
# 边界检查，LLVM 校验拒绝（"GEP indexes must be integers"），编译崩溃且
# 无可用诊断；写路径曾静默 fallback 到读重载继续降调用。
add_test(NAME diag_index_wrong_type
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/index_wrong_type.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_index_wrong_type${_exe_ext}
    "-DEXPECT_REGEX=\\[S0118\\] cannot apply indexing to type .([^.']*\.)?Bag."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_index_wrong_type PROPERTIES TIMEOUT 60)

# 保留字不能当名字用。旧路径只报 "expected variable name" / "expected
# member name after '.'" 这类通用消息，还跟着一串级联报错，把真正的原因
# 盖住了；现在应直接点名是哪个保留字。
add_test(NAME diag_reserved_word_as_local_name
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/reserved_word_as_local_name.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_reserved_word_as_local_name${_exe_ext}
    "-DEXPECT_REGEX=\\[E0032\\] expected .;. after expression statement, found base"
    -DEXPECT_ERROR_COUNT=1
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_reserved_word_as_local_name PROPERTIES TIMEOUT 60)

add_test(NAME diag_reserved_word_as_member_name
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/reserved_word_as_member_name.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_reserved_word_as_member_name${_exe_ext}
    "-DEXPECT_REGEX=\\[P0002\\] expected identifier after .\.."
    -DEXPECT_ERROR_COUNT=1
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_reserved_word_as_member_name PROPERTIES TIMEOUT 60)

add_test(NAME diag_reserved_word_as_field_name
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/reserved_word_as_field_name.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_reserved_word_as_field_name${_exe_ext}
    "-DEXPECT_REGEX=\\[P0002\\] expected identifier for member declaration"
    -DEXPECT_ERROR_COUNT=1
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_reserved_word_as_field_name PROPERTIES TIMEOUT 60)
add_test(NAME diag_index_write_wrong_type
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/index_write_wrong_type.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_index_write_wrong_type${_exe_ext}
    "-DEXPECT_REGEX=\\[S0118\\] cannot apply indexing to type .([^.']*\.)?Bag."
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_index_write_wrong_type PROPERTIES TIMEOUT 60)

foreach(_case index_wrong_type index_write_wrong_type)
  add_test(NAME diag_zanc2_${_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_stage2_exe}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/${_case}.zan
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_zanc2_${_case}${_exe_ext}
      -DZANC_ARGS=--check-only
      "-DEXPECT_REGEX=S0118.*cannot apply indexing to type '([^']*\\.)?Bag'"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_zanc2_${_case} PROPERTIES TIMEOUT 60 LABELS stage2)
endforeach()



# B-ID91：表达式位置的语法错误只许一条诊断——parser 错误节点是 AST_ERROR_EXPR
# 毒化节点（不再伪造 int 常量 0），收尾符留给外层消费，checker 对其静默。
add_test(NAME diag_syntax_error_no_cascade
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/syntax_error_no_cascade.zan
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_syntax_error_no_cascade${_exe_ext}
    "-DEXPECT_REGEX=\\[P0020\\] unexpected token ; in expression"
    "-DEXPECT_REGEX_NOT=expected ';'|cannot access member|has no member"
    "-DEXPECT_ERROR_COUNT=1"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_syntax_error_no_cascade PROPERTIES TIMEOUT 60)

# S16 cross-thread sharing (SendableChecker): under --strict-sendable every non-Sendable
# hand-off is E3107 at exactly these lines; the Sendable hand-offs in between stay silent.
add_test(NAME diag_sendable_cross_thread
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/sendable_cross_thread.zan
    "-DZANC_ARGS=--auto-stdlib;--strict-sendable"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_sendable_cross_thread${_exe_ext}
    "-DEXPECT_REGEX=error: \\[E3107\\]"
    "-DEXPECT_ERROR_LINES=19;29;33;35;46;49;55;57;60;63;65;66"
    "-DEXPECT_ERROR_COUNT=12"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_sendable_cross_thread PROPERTIES TIMEOUT 60)

# S16/S19 extended SendableChecker coverage (delegates, generic type parameters, cross-await UI).
add_test(NAME diag_sendable_delegate_generic_await
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/sendable_delegate_generic_await.zan
    "-DZANC_ARGS=--auto-stdlib;--strict-sendable;--no-strict-null;--check-only"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_sendable_delegate_generic_await${_exe_ext}
    "-DEXPECT_REGEX=error: \\[E310[79]\\]"
    "-DEXPECT_ERROR_LINES=23;32;40;44;48"
    "-DEXPECT_ERROR_COUNT=5"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_sendable_delegate_generic_await PROPERTIES TIMEOUT 60)

if(ZAN_BUILD_SDK)
# S19 UI thread ownership inference (SendableChecker): accessing Zan.Gui.Control or its
# subclasses inside a background thread body emits E3109 under --strict-sendable (W2211 by
# default), unless dispatched back via Dispatcher.Post / App.Post.
add_test(NAME diag_ui_thread_ownership
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/ui_thread_ownership.zan
    "-DZANC_ARGS=--auto-stdlib;--strict-sendable"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_ui_thread_ownership${_exe_ext}
    "-DEXPECT_REGEX=error: \\[E3109\\]"
    "-DEXPECT_ERROR_LINES=9;12;24;26;30;32"
    "-DEXPECT_ERROR_COUNT=6"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_ui_thread_ownership PROPERTIES TIMEOUT 60)
endif()

# The same arithmetic sites must be diagnosed in check-only and full compilation.
foreach(_mode IN ITEMS default opt_out publish strict)
  set(_arith_args --auto-stdlib)
  if(_mode STREQUAL "strict")
    list(APPEND _arith_args --strict-arithmetic)
  else()
    list(APPEND _arith_args --check-only)
    if(_mode STREQUAL "opt_out")
      list(APPEND _arith_args --no-strict-arithmetic --release)
    elseif(_mode STREQUAL "publish")
      list(APPEND _arith_args --publish)
    endif()
  endif()
  foreach(_kind IN ITEMS risk handlers)
    set(_case diag_arithmetic_${_kind}_${_mode})
    set(_arith_src ${CMAKE_SOURCE_DIR}/tests/diag/arithmetic_${_kind}.zan)
    if(_kind STREQUAL "risk")
      set(_errors "6;7;10;11;12;13;14;15;28;29;33;34;35;36;45")
      set(_warnings "6;7;10;11;12;13;14;15;26;28;29;33;34;35;36;45")
    else()
      set(_errors "7;8;9;10;11;12;19;22;23;24;25;27;30;32;34;36")
      set(_warnings "7;8;9;10;11;12;13;14;15;16;17;18;19;20;21;22;22;23;24;25;26;27;28;30;31;32;33;34;36;37")
    endif()
    if(_mode STREQUAL "default" OR _mode STREQUAL "publish" OR _mode STREQUAL "strict")
      list(LENGTH _errors _arith_count)
      add_test(NAME ${_case} COMMAND ${CMAKE_COMMAND}
        -DZANC=${_zanc2_tool_compiler} -DSRC=${_arith_src}
        "-DZANC_ARGS=${_arith_args}" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/${_case}${_exe_ext}
        "-DEXPECT_REGEX=error: \\[E3111\\]" "-DEXPECT_ERROR_LINES=${_errors}" -DEXPECT_ERROR_COUNT=${_arith_count}
        -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
    else()
      add_test(NAME ${_case} COMMAND ${CMAKE_COMMAND}
        -DZANC=${_zanc2_tool_compiler} -DSRC=${_arith_src}
        "-DZANC_ARGS=${_arith_args}" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/${_case}${_exe_ext}
        "-DEXPECT_REGEX=warning: \\[W2213\\]" "-DEXPECT_WARN_LINES=${_warnings}"
        -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
    endif()
    set_tests_properties(${_case} PROPERTIES TIMEOUT 60)
  endforeach()
endforeach()
set(_discarded_lines "6;7;8;13;14;23;24;26;27;37;41;45;49;56;59;60;61;63;74;77;84;85")
list(LENGTH _discarded_lines _discarded_count)
foreach(_mode IN ITEMS default opt_out strict publish release)
  set(_case diag_discarded_task_${_mode})
  set(_args --auto-stdlib --check-only -ferror-limit=0)
  if(_mode STREQUAL "default")
    set(_case diag_discarded_task)
    list(APPEND _args --no-strict-sendable)
  elseif(_mode STREQUAL "opt_out")
    list(APPEND _args --no-strict-tasks --no-strict-sendable --release)
  elseif(_mode STREQUAL "strict")
    list(APPEND _args --strict-tasks --no-strict-sendable)
  else()
    list(APPEND _args --${_mode} --no-strict-sendable)
  endif()
  if(_mode STREQUAL "opt_out")
    add_test(NAME ${_case} COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/discarded_task.zan
      "-DZANC_ARGS=${_args}" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/${_case}${_exe_ext}
      "-DEXPECT_REGEX=warning: \\[W2214\\]" "-DEXPECT_WARN_LINES=${_discarded_lines}"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
  else()
    add_test(NAME ${_case} COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/discarded_task.zan
      "-DZANC_ARGS=${_args}" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/${_case}${_exe_ext}
      "-DEXPECT_REGEX=error: \\[E3114\\]" "-DEXPECT_ERROR_LINES=${_discarded_lines}" -DEXPECT_ERROR_COUNT=${_discarded_count}
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  endif()
  set_tests_properties(${_case} PROPERTIES TIMEOUT 60)
endforeach()

# A helper may throw while creating the task, while waiting for a parameter,
# or through its returned task. Check both propagation and call-site isolation.
foreach(_kind IN ITEMS forward_parse forward_string batch_parse batch_string handle_parse handle_string)
  if(_kind MATCHES "_parse$")
    set(_task_error E3110)
    set(_task_warning W2212)
  else()
    set(_task_error E3112)
    set(_task_warning W2215)
  endif()
  if(_kind STREQUAL "forward_parse")
    set(_task_errors "6;9;11;24;26;28;35")
    set(_task_warnings "6;9;11;24;26;28;29;30;35")
  elseif(_kind STREQUAL "forward_string")
    set(_task_errors "3;5;6;9")
    set(_task_warnings "3;5;6;8;9")
  elseif(_kind STREQUAL "batch_parse")
    set(_task_errors "5;6;7;8;31")
    set(_task_warnings "5;6;7;8;10;11;12;13;14;15;31")
  elseif(_kind STREQUAL "batch_string")
    set(_task_errors "5;7;9")
    set(_task_warnings "5;7;9;10")
  elseif(_kind STREQUAL "handle_parse")
    set(_task_errors "5;6;8;10;13;44")
    set(_task_warnings "5;6;8;9;10;11;12;13;14;44")
  else()
    set(_task_errors "5;8")
    set(_task_warnings "5;7;8")
  endif()
  list(LENGTH _task_errors _task_count)
  set(_discarded_sites "")
  if(_kind STREQUAL "handle_parse")
    set(_discarded_sites "19;34;42;52")
  elseif(_kind STREQUAL "handle_string")
    set(_discarded_sites "15;18")
  endif()
  list(LENGTH _discarded_sites _additional)
  math(EXPR _task_count "${_task_count} + ${_additional}")
  set(_case diag_task_${_kind})
  set(_task_src ${CMAKE_SOURCE_DIR}/tests/diag/task_${_kind}.zan)
  add_test(NAME ${_case} COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler} -DSRC=${_task_src}
    "-DZANC_ARGS=--auto-stdlib;--no-strict-parse;--no-strict-string-throws;--no-strict-tasks;--check-only" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/${_case}${_exe_ext}
    "-DEXPECT_REGEX=warning: \\[${_task_warning}\\]" "-DEXPECT_WARN_LINES=${_task_warnings}"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
  add_test(NAME ${_case}_publish COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler} -DSRC=${_task_src}
    "-DZANC_ARGS=--auto-stdlib;--publish;--check-only" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/${_case}_publish${_exe_ext}
    "-DEXPECT_REGEX=error: \\[${_task_error}\\]" "-DEXPECT_ERROR_LINES=${_task_errors}" -DEXPECT_ERROR_COUNT=${_task_count}
    "-DEXPECT_EXTRA_CODE=E3114" "-DEXPECT_EXTRA_LINES=${_discarded_sites}"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(${_case} ${_case}_publish PROPERTIES TIMEOUT 60)
endforeach()

foreach(_mode IN ITEMS default opt_out strict publish)
  set(_case diag_string_throw_risk_${_mode})
  set(_args --auto-stdlib --check-only)
  if(_mode STREQUAL "default")
    set(_case diag_string_throw_risk)
    list(APPEND _args --no-strict-parse)
  elseif(_mode STREQUAL "opt_out")
    list(APPEND _args --no-strict-string-throws --no-strict-tasks --release)
  elseif(_mode STREQUAL "strict")
    list(APPEND _args --strict-string-throws --no-strict-tasks --no-strict-parse)
  else()
    list(APPEND _args --publish --no-strict-parse)
  endif()
  if(_mode STREQUAL "default" OR _mode STREQUAL "publish" OR _mode STREQUAL "strict")
    set(_string_count 10)
    set(_discarded_sites "")
    if(_mode STREQUAL "default" OR _mode STREQUAL "publish")
      set(_string_count 11)
      set(_discarded_sites 28)
    endif()
    add_test(NAME ${_case} COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/string_throw_risk.zan
      "-DZANC_ARGS=${_args}" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/${_case}${_exe_ext}
      "-DEXPECT_REGEX=error: \\[E3112\\]" "-DEXPECT_ERROR_LINES=3;8;9;23;33;36;37;39;41;44" -DEXPECT_ERROR_COUNT=${_string_count}
      "-DEXPECT_EXTRA_CODE=E3114" "-DEXPECT_EXTRA_LINES=${_discarded_sites}"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  else()
    add_test(NAME ${_case} COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/string_throw_risk.zan
      "-DZANC_ARGS=${_args}" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/${_case}${_exe_ext}
      "-DEXPECT_REGEX=warning: \\[W2215\\]" "-DEXPECT_WARN_LINES=3;8;9;13;23;33;36;37;39;41;42;43;44"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
  endif()
  set_tests_properties(${_case} PROPERTIES TIMEOUT 60)
endforeach()

# Include more than one batch of thrown classes and check every location.
foreach(_mode IN ITEMS default opt_out publish strict)
  set(_args --auto-stdlib --check-only)
  if(_mode STREQUAL "default")
    list(APPEND _args --no-strict-parse --no-strict-string-throws)
  elseif(_mode STREQUAL "opt_out")
    list(APPEND _args --no-strict-throws --release)
  elseif(_mode STREQUAL "publish")
    list(APPEND _args --publish --no-strict-parse --no-strict-string-throws)
  elseif(_mode STREQUAL "strict")
    list(APPEND _args --strict-throws --no-strict-parse --no-strict-string-throws)
  endif()
  set(_case diag_object_throw_risk_${_mode})
  if(_mode STREQUAL "default" OR _mode STREQUAL "publish" OR _mode STREQUAL "strict")
    add_test(NAME ${_case} COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/object_throw_risk.zan
      "-DZANC_ARGS=${_args}" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/${_case}${_exe_ext}
      "-DEXPECT_REGEX=error: \\[E3113\\]" "-DEXPECT_ERROR_LINES=6;9;12;13;16;23;25;26;30;31;39;45;58;61;62" -DEXPECT_ERROR_COUNT=15
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  else()
    add_test(NAME ${_case} COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/object_throw_risk.zan
      "-DZANC_ARGS=${_args}" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/${_case}${_exe_ext}
      "-DEXPECT_REGEX=warning: \\[W2216\\]" "-DEXPECT_WARN_LINES=6;9;12;13;16;23;25;26;30;31;32;39;45;58;61;62"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
  endif()
  set_tests_properties(${_case} PROPERTIES TIMEOUT 60)
endforeach()

# Task-returning delegates can fail during invocation or at the subsequent wait.
add_test(NAME diag_async_callback_risk COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/async_callback_risk.zan
  "-DZANC_ARGS=--auto-stdlib;--no-strict-parse;--no-strict-string-throws;--no-strict-throws;--no-strict-tasks;--check-only" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_async_callback_risk${_exe_ext}
  "-DEXPECT_REGEX=warning: \\[W221[256]\\]" "-DEXPECT_WARN_LINES=5;6;8;10;11;13;15;16;17"
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
add_test(NAME diag_async_callback_risk_publish COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/async_callback_risk.zan
  "-DZANC_ARGS=--auto-stdlib;--check-only;--publish" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_async_callback_risk_publish${_exe_ext}
  "-DEXPECT_REGEX=error: \\[E311[023]\\]" "-DEXPECT_ERROR_LINES=5;6;8;10;11;13;15" -DEXPECT_ERROR_COUNT=7
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_async_callback_risk diag_async_callback_risk_publish PROPERTIES TIMEOUT 60)

# Rebinding a delegate leaves earlier tasks and saved aliases intact.
add_test(NAME diag_callback_rebind COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/callback_rebind.zan
  "-DZANC_ARGS=--auto-stdlib;--no-strict-parse;--no-strict-string-throws;--no-strict-throws;--no-strict-tasks;--check-only" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_callback_rebind${_exe_ext}
  "-DEXPECT_REGEX=warning: \\[W221[256]\\]" "-DEXPECT_WARN_LINES=4;5;6;8;9;10;11;27;32;35;37;42;63;64;65;68;69"
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
add_test(NAME diag_callback_rebind_publish COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/callback_rebind.zan
  "-DZANC_ARGS=--auto-stdlib;--check-only;--publish" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_callback_rebind_publish${_exe_ext}
  "-DEXPECT_REGEX=error: \\[E311[023]\\]" "-DEXPECT_ERROR_LINES=4;5;6;8;9;27;32;35;37;42;63;64;65;68;69" -DEXPECT_ERROR_COUNT=15
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_callback_rebind diag_callback_rebind_publish PROPERTIES TIMEOUT 60)

# Resolve known interface and virtual receivers before propagating task and callback failures.
add_test(NAME diag_dispatch_risk COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/dispatch_risk.zan
  "-DZANC_ARGS=--auto-stdlib;--no-strict-parse;--no-strict-string-throws;--no-strict-throws;--no-strict-tasks;--check-only" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_dispatch_risk${_exe_ext}
  "-DEXPECT_REGEX=warning: \\[W221[256]\\]" "-DEXPECT_WARN_LINES=9;10;13;17;25;30;34;72;74"
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
add_test(NAME diag_dispatch_risk_publish COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/dispatch_risk.zan
  "-DZANC_ARGS=--auto-stdlib;--check-only;--publish" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_dispatch_risk_publish${_exe_ext}
  "-DEXPECT_REGEX=error: \\[E311[023]\\]" "-DEXPECT_ERROR_LINES=9;10;13;17;25;34;72;74" -DEXPECT_ERROR_COUNT=8
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_dispatch_risk diag_dispatch_risk_publish PROPERTIES TIMEOUT 60)

# Keep receiver implementations and exception handlers separate across calls and relays.
add_test(NAME diag_dispatch_argument COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/dispatch_argument.zan
  "-DZANC_ARGS=--auto-stdlib;--no-strict-parse;--no-strict-string-throws;--no-strict-throws;--no-strict-tasks;--check-only" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_dispatch_argument${_exe_ext}
  "-DEXPECT_REGEX=warning: \\[W221[256]\\]" "-DEXPECT_WARN_LINES=8;9;17;25;28;29;32;83;94;102"
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
add_test(NAME diag_dispatch_argument_publish COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/dispatch_argument.zan
  "-DZANC_ARGS=--auto-stdlib;--check-only;--publish" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_dispatch_argument_publish${_exe_ext}
  "-DEXPECT_REGEX=error: \\[E311[023]\\]" "-DEXPECT_ERROR_LINES=8;9;17;25;28;29;83;94;102" -DEXPECT_ERROR_COUNT=9
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_dispatch_argument diag_dispatch_argument_publish PROPERTIES TIMEOUT 60)

# Field bindings belong to the constructed instance, including saved methods and pending tasks.
add_test(NAME diag_dispatch_field COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/dispatch_field.zan
  "-DZANC_ARGS=--auto-stdlib;--no-strict-parse;--no-strict-string-throws;--no-strict-throws;--no-strict-tasks;--check-only" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_dispatch_field${_exe_ext}
  "-DEXPECT_REGEX=warning: \\[W221[256]\\]" "-DEXPECT_WARN_LINES=8;9;16;17;20;28;54;96;97;100"
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
add_test(NAME diag_dispatch_field_publish COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/dispatch_field.zan
  "-DZANC_ARGS=--auto-stdlib;--check-only;--publish" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_dispatch_field_publish${_exe_ext}
  "-DEXPECT_REGEX=error: \\[E311[023]\\]" "-DEXPECT_ERROR_LINES=8;9;16;17;20;54;96;97;100" -DEXPECT_ERROR_COUNT=9
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_dispatch_field diag_dispatch_field_publish PROPERTIES TIMEOUT 60)

add_test(NAME diag_dispatch_factory COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/dispatch_factory.zan
  "-DZANC_ARGS=--auto-stdlib;--no-strict-parse;--no-strict-string-throws;--no-strict-throws;--no-strict-tasks;--check-only" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_dispatch_factory${_exe_ext}
  "-DEXPECT_REGEX=warning: \\[W221[256]\\]" "-DEXPECT_WARN_LINES=8;9;12;16;17;41"
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
add_test(NAME diag_dispatch_factory_publish COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/dispatch_factory.zan
  "-DZANC_ARGS=--auto-stdlib;--check-only;--publish" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_dispatch_factory_publish${_exe_ext}
  "-DEXPECT_REGEX=error: \\[E311[023]\\]" "-DEXPECT_ERROR_LINES=8;9;12;16;17;41" -DEXPECT_ERROR_COUNT=6
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_dispatch_factory diag_dispatch_factory_publish PROPERTIES TIMEOUT 60)

add_test(NAME diag_dispatch_property COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/dispatch_property.zan
  "-DZANC_ARGS=--auto-stdlib;--no-strict-parse;--no-strict-string-throws;--no-strict-throws;--no-strict-tasks;--check-only" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_dispatch_property${_exe_ext}
  "-DEXPECT_REGEX=warning: \\[W221[256]\\]" "-DEXPECT_WARN_LINES=5;6;9;10;17;18;27"
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
add_test(NAME diag_dispatch_property_publish COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/dispatch_property.zan
  "-DZANC_ARGS=--auto-stdlib;--check-only;--publish" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_dispatch_property_publish${_exe_ext}
  "-DEXPECT_REGEX=error: \\[E311[023]\\]" "-DEXPECT_ERROR_LINES=5;6;9;10;17;18;27" -DEXPECT_ERROR_COUNT=7
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_dispatch_property diag_dispatch_property_publish PROPERTIES TIMEOUT 60)

add_test(NAME diag_dispatch_indexer COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/dispatch_indexer.zan
  "-DZANC_ARGS=--auto-stdlib;--no-strict-parse;--no-strict-string-throws;--no-strict-throws;--no-strict-tasks;--check-only" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_dispatch_indexer${_exe_ext}
  "-DEXPECT_REGEX=warning: \\[W221[2456]\\]" "-DEXPECT_WARN_LINES=92;93;94;95;96;5;6;9;10;16;20;22;26;34;37;48;49;53;117;120;123;126"
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
add_test(NAME diag_dispatch_indexer_publish COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/dispatch_indexer.zan
  "-DZANC_ARGS=--auto-stdlib;--check-only;--publish" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_dispatch_indexer_publish${_exe_ext}
  "-DEXPECT_REGEX=error: \\[E311[0234]\\]" "-DEXPECT_ERROR_LINES=92;93;94;95;96;5;6;9;10;16;20;22;26;34;37;48;49;53;117;120;123;126" -DEXPECT_ERROR_COUNT=22
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_dispatch_indexer diag_dispatch_indexer_publish PROPERTIES TIMEOUT 60)

# A void delegate has no way to return a task to its observer.
add_test(NAME diag_task_void_delegate COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/task_void_delegate.zan
  "-DZANC_ARGS=--auto-stdlib;--check-only" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_task_void_delegate${_exe_ext}
  "-DEXPECT_REGEX=error: \\[S011[04]\\]" "-DEXPECT_ERROR_LINES=9;10;11;12;13;14;15;16;21;22" -DEXPECT_ERROR_COUNT=10
  -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_task_void_delegate PROPERTIES TIMEOUT 60)

# Parse failures on a direct path to Main block publishing. Deferred callbacks
# stay warnings. Check the exact locations, including safe calls between risks.
foreach(_mode IN ITEMS default opt_out publish strict)
  set(_parse_args --auto-stdlib --check-only)
  if(_mode STREQUAL "opt_out")
    list(APPEND _parse_args --publish --no-strict-parse)
  elseif(_mode STREQUAL "publish")
    list(APPEND _parse_args --publish)
  elseif(_mode STREQUAL "strict")
    list(APPEND _parse_args --strict-parse)
  endif()
  set(_case diag_callback_parse_${_mode})
  if(_mode STREQUAL "default" OR _mode STREQUAL "publish" OR _mode STREQUAL "strict")
    add_test(NAME ${_case} COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/callback_parse.zan
      "-DZANC_ARGS=${_parse_args}" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/${_case}${_exe_ext}
      "-DEXPECT_REGEX=error: \\[E3110\\]" "-DEXPECT_ERROR_LINES=23;30;32;33;35;39;40;42;51;52;54;55;57;64;67" -DEXPECT_ERROR_COUNT=15
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  else()
    add_test(NAME ${_case} COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/callback_parse.zan
      "-DZANC_ARGS=${_parse_args}" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/${_case}${_exe_ext}
      "-DEXPECT_REGEX=warning: \\[W2212\\]" "-DEXPECT_WARN_LINES=23;30;32;33;35;37;38;39;40;42;51;52;54;55;57;64;67"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
  endif()
  set_tests_properties(${_case} PROPERTIES TIMEOUT 60)
  set(_case diag_parse_risk_${_mode})
  if(_mode STREQUAL "default" OR _mode STREQUAL "publish" OR _mode STREQUAL "strict")
    add_test(NAME ${_case} COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/parse_risk.zan
      "-DZANC_ARGS=${_parse_args}" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/${_case}${_exe_ext}
      "-DEXPECT_REGEX=error: \\[E3110\\]"
      "-DEXPECT_ERROR_LINES=5;10;12;15;31;32;33;34;35;36;39;40;41;50;63;71;73;74" -DEXPECT_ERROR_COUNT=18
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  else()
    add_test(NAME ${_case} COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/parse_risk.zan
      "-DZANC_ARGS=${_parse_args}" -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/${_case}${_exe_ext}
      "-DEXPECT_REGEX=warning: \\[W2212\\]"
      "-DEXPECT_WARN_LINES=5;10;12;15;17;31;32;33;34;35;36;39;40;41;46;50;63;71;73;74;76;77"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
  endif()
  set_tests_properties(${_case} PROPERTIES TIMEOUT 60)
endforeach()

# S8 nullable-reference flow (NullFlowChecker + TypeChecker S0202/S0203): strict by default
# (including `-g` debug builds) turning every nullable-flow violation into E3108; explicit
# `--no-strict-null` downgrades to S0203 warnings. Guarded / `!` / `T?`-target / `?.` uses stay silent.
add_test(NAME diag_null_flow_default
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/null_flow.zan
    "-DZANC_ARGS=--auto-stdlib;--check-only"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_null_flow_default${_exe_ext}
    "-DEXPECT_REGEX=error: \\[E3108\\]"
    "-DEXPECT_ERROR_LINES=10;22;26;32;37;38;40;41;42;56;60;64;68;72;78;84;88;92;97"
    "-DEXPECT_ERROR_COUNT=19"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_null_flow_default PROPERTIES TIMEOUT 60)
add_test(NAME diag_null_flow_debug
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/null_flow.zan
    "-DZANC_ARGS=-g;--auto-stdlib;--check-only"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_null_flow_debug${_exe_ext}
    "-DEXPECT_REGEX=error: \\[E3108\\]"
    "-DEXPECT_ERROR_LINES=10;22;26;32;37;38;40;41;42;56;60;64;68;72;78;84;88;92;97"
    "-DEXPECT_ERROR_COUNT=19"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_null_flow_debug PROPERTIES TIMEOUT 60)
add_test(NAME diag_null_flow_strict
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/null_flow.zan
    "-DZANC_ARGS=--auto-stdlib;--strict-null"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_null_flow_strict${_exe_ext}
    "-DEXPECT_REGEX=error: \\[E3108\\]"
    "-DEXPECT_ERROR_LINES=10;22;26;32;37;38;40;41;42;56;60;64;68;72;78;84;88;92;97"
    "-DEXPECT_ERROR_COUNT=19"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_null_flow_strict PROPERTIES TIMEOUT 60)

# Production/publish must not ship nullable-flow or cross-thread-sharing diagnostics as
# warnings. The explicit --no-strict-* flags remain the documented migration escape.
add_test(NAME diag_null_flow_publish
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/null_flow.zan
    "-DZANC_ARGS=--auto-stdlib;--publish;--check-only"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_null_flow_publish${_exe_ext}
    "-DEXPECT_REGEX=error: \\[E3108\\]"
    "-DEXPECT_ERROR_LINES=10;22;26;32;37;38;40;41;42;56;60;64;68;72;78;84;88;92;97"
    "-DEXPECT_ERROR_COUNT=19"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_null_flow_publish PROPERTIES TIMEOUT 60)
add_test(NAME diag_sendable_publish
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/sendable_cross_thread.zan
    "-DZANC_ARGS=--auto-stdlib;--publish;--check-only"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_sendable_publish${_exe_ext}
    "-DEXPECT_REGEX=error: \\[E3107\\]"
    "-DEXPECT_ERROR_LINES=19;29;33;35;46;49;55;57;60;63;65;66"
    "-DEXPECT_ERROR_COUNT=12"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_sendable_publish PROPERTIES TIMEOUT 60)
add_test(NAME diag_null_flow_publish_optout
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/null_flow.zan
    "-DZANC_ARGS=--auto-stdlib;--publish;--no-strict-null;--check-only"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_null_flow_publish_optout${_exe_ext}
    "-DEXPECT_REGEX=warning: \\[S0203\\]"
    "-DEXPECT_WARN_LINES=22;32;37;40;56;60;64;68;72;78;84;88;92;97"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
set_tests_properties(diag_null_flow_publish_optout PROPERTIES TIMEOUT 60)

# S8 stdlib nullable return annotations (StreamReader/Guid/TimeZoneInfo/ProfileSession/ServiceProvider/DateTime/ProcessSpawn/PosixRule/Convert/ExclusiveFileWriter/Buffer/Marshal).
add_test(NAME diag_null_flow_stdlib_default
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/null_flow_stdlib.zan
    "-DZANC_ARGS=--auto-stdlib;--check-only"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_null_flow_stdlib_default${_exe_ext}
    "-DEXPECT_REGEX=error: \\[E3108\\]"
    "-DEXPECT_ERROR_LINES=12;20;23;31;34;41;48;55;62;69;72;79;86;93;100"
    "-DEXPECT_ERROR_COUNT=15"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_null_flow_stdlib_default PROPERTIES TIMEOUT 60)
add_test(NAME diag_null_flow_stdlib_strict
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/null_flow_stdlib.zan
    "-DZANC_ARGS=--auto-stdlib;--strict-null;--check-only"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_null_flow_stdlib_strict${_exe_ext}
    "-DEXPECT_REGEX=error: \\[E3108\\]"
    "-DEXPECT_ERROR_LINES=12;20;23;31;34;41;48;55;62;69;72;79;86;93;100"
    "-DEXPECT_ERROR_COUNT=15"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_null_flow_stdlib_strict PROPERTIES TIMEOUT 60)

# Default-on compile-time performance & bloat lints (PerfLintChecker: W2217-W2220, W2240, W2248-W2257).
# Enabled in both default and `-g` debug builds; suppressed in `--strictness learn`.
add_test(NAME diag_perf_lint_default
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/perf_lint.zan
    "-DZANC_ARGS=--auto-stdlib;--check-only"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_perf_lint_default${_exe_ext}
    "-DEXPECT_REGEX=warning: \\[(W221[789]|W2220|W2240|W224[89]|W225[1-8])\\]"
    "-DEXPECT_WARN_LINES=11;17;22;25;30;33;36;39;42;42;45;48;52;56;62;63;64;74;80"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
set_tests_properties(diag_perf_lint_default PROPERTIES TIMEOUT 60)
add_test(NAME diag_perf_lint_debug
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/perf_lint.zan
    "-DZANC_ARGS=-g;--auto-stdlib;--check-only"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_perf_lint_debug${_exe_ext}
    "-DEXPECT_REGEX=warning: \\[(W221[789]|W2220|W2240|W224[89]|W225[1-8])\\]"
    "-DEXPECT_WARN_LINES=11;17;22;25;30;33;36;39;42;42;45;48;52;56;62;63;64;74;80"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
set_tests_properties(diag_perf_lint_debug PROPERTIES TIMEOUT 60)
add_test(NAME diag_perf_lint_learn
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/perf_lint.zan
    "-DZANC_ARGS=--strictness;learn;--auto-stdlib;--check-only"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_perf_lint_learn${_exe_ext}
    "-DEXPECT_REGEX=warning: \\[(W221[789]|W2220|W2240|W224[89]|W225[1-8])\\]"
    "-DEXPECT_WARN_LINES="
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
set_tests_properties(diag_perf_lint_learn PROPERTIES TIMEOUT 60)
add_test(NAME diag_perf_lint_async
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/perf_lint_async.zan
    "-DZANC_ARGS=--auto-stdlib;--check-only"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_perf_lint_async${_exe_ext}
    "-DEXPECT_REGEX=warning: \\[W2250\\]"
    "-DEXPECT_WARN_LINES=8;13"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_warning.cmake)
set_tests_properties(diag_perf_lint_async PROPERTIES TIMEOUT 60)

# Compound TypeError in expected delegate return (e.g. Task<MissingType> / MissingType[])
# must not overwrite the lambda body's inferred return type (731e661b).
add_test(NAME diag_lambda_compound_error_return
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/lambda_compound_error_return.zan
    "-DZANC_ARGS=--auto-stdlib;--check-only"
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_lambda_compound_error_return${_exe_ext}
    "-DEXPECT_REGEX=error: \\[S0110\\] cannot assign value of type '\\(\\) -> int\\[\\]' to variable 'ma' of type 'Diag\\.MakeArray'"
    "-DEXPECT_ERROR_LINES=11"
    "-DEXPECT_EXTRA_CODE=S0010"
    "-DEXPECT_EXTRA_LINES=5;6"
    "-DEXPECT_ERROR_COUNT=3"
    -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
set_tests_properties(diag_lambda_compound_error_return PROPERTIES TIMEOUT 60)

# Source-level type and interface regressions: reject malformed inheritance,
# mixed comparisons, invalid reference/delegate assignments, local mismatches,
# narrowing conversions, and incomplete interface contracts before IR emission.
set(_new_diag_cases
  cyclic_inheritance
  mixed_comparison
  unrelated_reference_assignment
  delegate_invalid_assignment
  local_assignment_type_mismatch
  float_to_int_narrowing
  integer_narrowing
  interface_missing_method
  interface_bad_signature
  interface_assoc_bad_signature
  unrelated_argument_type
  call_not_callable
  expression_nesting_depth
  return_call_type_mismatch
  await_type_conversion
  ctor_interface_arg_mismatch
  call_interface_arg_mismatch
  abstract_not_implemented
  abstract_instantiation
  async_call_without_await)
if(ZAN_BUILD_SDK)
  list(APPEND _new_diag_cases expr_tree_untranslatable)
endif()
foreach(_case ${_new_diag_cases})
  set(_diag_extra_args "")
  if(_case STREQUAL cyclic_inheritance)
    set(_diag_regex "\\[S0002\\] circular inheritance detected involving 'B'")
  elseif(_case STREQUAL expr_tree_untranslatable)
    set(_diag_extra_args "-DZANC_ARGS=--auto-stdlib")
    set(_diag_regex "\\[E3103\\] expression tree lambda: outer variables cannot be captured")
  elseif(_case STREQUAL ctor_interface_arg_mismatch)
    set(_diag_regex "\\[E2018\\] no constructor of 'CategoryDao' takes 1 argument\\(s\\)")
  elseif(_case STREQUAL call_interface_arg_mismatch)
    set(_diag_regex "\\[S0114\\] no matching overload for 'Take' with 1 argument\\(s\\)")
  elseif(_case STREQUAL mixed_comparison)
    set(_diag_regex "\\[S0116\\] relational comparison requires numeric or pointer operands")
  elseif(_case STREQUAL unrelated_reference_assignment)
    set(_diag_regex "\\[S0110\\] cannot assign value of type 'B' to variable 'a' of type 'A'")
  elseif(_case STREQUAL delegate_invalid_assignment)
    set(_diag_regex "\\[S0110\\] cannot assign value of type 'int' to variable 'h' of type 'Handler'")
  elseif(_case STREQUAL local_assignment_type_mismatch)
    set(_diag_regex "\\[S0110\\] cannot assign value of type 'string' to target of type 'int'")
  elseif(_case STREQUAL return_call_type_mismatch)
    set(_diag_regex "\\[S0111\\] cannot return value of type 'string' from method returning 'int'")
  elseif(_case STREQUAL await_type_conversion)
    set(_diag_regex "\\[S0110\\] cannot assign value of type 'long' to variable 's' of type 'Box'")
  elseif(_case STREQUAL unrelated_argument_type)
    set(_diag_regex "\\[S0114\\] no matching overload for 'Paint' with 1 argument\\(s\\)")
  elseif(_case STREQUAL call_not_callable)
    set(_diag_regex "\\[S0115\\] value of type 'int' is not callable")
  elseif(_case STREQUAL expression_nesting_depth)
    set(_diag_regex "\\[P0046\\] expression nesting depth limit exceeded")
  elseif(_case STREQUAL interface_assoc_bad_signature)
    set(_diag_regex "\\[E1015\\] type 'Wrong' does not implement interface method 'ISink.Put'")
  elseif(_case STREQUAL interface_missing_method OR
         _case STREQUAL interface_bad_signature)
    set(_diag_regex "does not implement interface method")
  elseif(_case STREQUAL abstract_not_implemented)
    set(_diag_regex "does not implement abstract method")
  elseif(_case STREQUAL abstract_instantiation)
    set(_diag_regex "\\[S0119\\] cannot instantiate abstract type or interface 'Shape'")
  elseif(_case STREQUAL async_call_without_await)
    set(_diag_regex "\\[E2116\\] async call returns 'Task<int>' but 'int' was expected; missing 'await'")
  else()
    set(_diag_regex "\\[S0110\\] cannot assign value of type '(double|int)' to variable")
  endif()
  add_test(NAME diag_${_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/diag/${_case}.zan
      ${_diag_extra_args}
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/diag_${_case}${_exe_ext}
      "-DEXPECT_REGEX=${_diag_regex}"
      -P ${CMAKE_SOURCE_DIR}/tests/run_compile_error.cmake)
  set_tests_properties(diag_${_case} PROPERTIES TIMEOUT 60)
endforeach()

set(_stage2_runtime_error_cases
    cast_invalid_downcast checked_overflow div_zero
    list_removeat_oob list_insert_oob member_list_field_oob
    substring_start_oob substring_window_oob span_window_oob span_negative_length)
foreach(_runtime_case IN ITEMS
    array_oob
    checked_overflow
    div_zero
    negative_array_length
    list_removeat_oob
    list_insert_oob
    member_list_field_oob
    substring_start_oob
    substring_window_oob
    span_window_oob
    span_negative_length
    member_array_field_oob
    cast_invalid_downcast)
  set(_runtime_exit 70)
  if(_runtime_case STREQUAL list_removeat_oob OR
     _runtime_case STREQUAL list_insert_oob OR
     _runtime_case STREQUAL member_list_field_oob)
    set(_runtime_regex "list index out of bounds")
  elseif(_runtime_case STREQUAL checked_overflow)
    set(_runtime_regex "integer overflow in checked operation")
  elseif(_runtime_case STREQUAL div_zero)
    set(_runtime_regex "division by zero")
  elseif(_runtime_case STREQUAL negative_array_length)
    set(_runtime_regex "negative array length")
  elseif(_runtime_case STREQUAL span_window_oob)
    set(_runtime_regex "span range out of bounds")
  elseif(_runtime_case STREQUAL span_negative_length)
    set(_runtime_regex "negative span length")
  elseif(_runtime_case STREQUAL substring_start_oob)
    set(_runtime_regex "substring index out of bounds")
  elseif(_runtime_case STREQUAL substring_window_oob)
    set(_runtime_regex "substring range out of bounds")
  elseif(_runtime_case STREQUAL cast_invalid_downcast)
    # B-ID163③: out-of-try invalid downcast throws InvalidCastException and
    # terminates as an unhandled exception (exit 1, not the guard-hard 70).
    set(_runtime_regex "InvalidCastException")
    set(_runtime_exit 1)
  else()
    set(_runtime_regex "array index out of bounds")
  endif()
  set(_runtime_error_args
    "-DSRC=${CMAKE_SOURCE_DIR}/tests/runtime/${_runtime_case}.zan"
    "-DEXPECT_REGEX=${_runtime_regex}"
    "-DEXPECT_EXIT=${_runtime_exit}"
    -P "${CMAKE_SOURCE_DIR}/tests/run_runtime_error.cmake")
  add_test(NAME runtime_${_runtime_case}
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/runtime_${_runtime_case}${_exe_ext}
      ${_runtime_error_args})
  set_tests_properties(runtime_${_runtime_case} PROPERTIES TIMEOUT 60)
  if(_stage2_conformance AND _runtime_case IN_LIST _stage2_runtime_error_cases)
    add_test(NAME runtime_${_runtime_case}_stage2
      COMMAND ${CMAKE_COMMAND}
        "-DZANC=${_zanc2_stage2_exe}"
        "-DOUT_EXE=${CMAKE_BINARY_DIR}/cases/runtime_${_runtime_case}_stage2${_exe_ext}"
        ${_runtime_error_args})
    set_tests_properties(runtime_${_runtime_case}_stage2 PROPERTIES TIMEOUT 60 LABELS stage2)
  endif()
endforeach()

# --strict-runtime (audit D7-family): the flag must bake fail-fast into the
# binary itself — the same div-zero program exits 70 with NO ZAN_RT_HARD env
# var when compiled with the flag (STRICT=1 runs the harness without setting
# it), while the plain runtime_div_zero case above keeps pinning the env-var
# contract on the default (soft) build.
if(EXISTS "${CMAKE_SOURCE_DIR}/tests/runtime/strict_div_zero.zan")
  set(_strict_div_zero_args
    "-DSRC=${CMAKE_SOURCE_DIR}/tests/runtime/strict_div_zero.zan"
    "-DEXPECT_REGEX=division by zero"
    -DSTRICT=1
    -P "${CMAKE_SOURCE_DIR}/tests/run_runtime_error.cmake")
  add_test(NAME runtime_strict_div_zero
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      "-DOUT_EXE=${CMAKE_BINARY_DIR}/cases/runtime_strict_div_zero${_exe_ext}"
      ${_strict_div_zero_args})
  set_tests_properties(runtime_strict_div_zero PROPERTIES TIMEOUT 60)
  if(_stage2_conformance)
    add_test(NAME runtime_strict_div_zero_stage2
      COMMAND ${CMAKE_COMMAND}
        "-DZANC=${_zanc2_stage2_exe}"
        "-DOUT_EXE=${CMAKE_BINARY_DIR}/cases/runtime_strict_div_zero_stage2${_exe_ext}"
        ${_strict_div_zero_args})
    set_tests_properties(runtime_strict_div_zero_stage2 PROPERTIES TIMEOUT 60 LABELS stage2)
  endif()
  add_test(NAME runtime_learn_soft_fail_div_zero
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      "-DZANC_ARGS=--strictness;learn"
      "-DSRC=${CMAKE_SOURCE_DIR}/tests/runtime/strict_div_zero.zan"
      "-DOUT_EXE=${CMAKE_BINARY_DIR}/cases/runtime_learn_soft_fail_div_zero${_exe_ext}"
      "-DEXPECT_REGEX=division by zero"
      -DEXPECT_EXIT=0
      -P "${CMAKE_SOURCE_DIR}/tests/run_runtime_error.cmake")
  set_tests_properties(runtime_learn_soft_fail_div_zero PROPERTIES TIMEOUT 60)
  add_test(NAME runtime_learn_publish_fail_fast_oob
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      "-DZANC_ARGS=--strictness;learn;--publish"
      "-DSRC=${CMAKE_SOURCE_DIR}/tests/runtime/dynamic_array_oob.zan"
      "-DOUT_EXE=${CMAKE_BINARY_DIR}/cases/runtime_learn_publish_fail_fast_oob${_exe_ext}"
      "-DEXPECT_REGEX=array index out of bounds"
      -DEXPECT_EXIT=70
      -P "${CMAKE_SOURCE_DIR}/tests/run_runtime_error.cmake")
  set_tests_properties(runtime_learn_publish_fail_fast_oob PROPERTIES TIMEOUT 60)
  add_test(NAME runtime_learn_release_fail_fast_oob
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      "-DZANC_ARGS=--strictness;learn;--release"
      "-DSRC=${CMAKE_SOURCE_DIR}/tests/runtime/dynamic_array_oob.zan"
      "-DOUT_EXE=${CMAKE_BINARY_DIR}/cases/runtime_learn_release_fail_fast_oob${_exe_ext}"
      "-DEXPECT_REGEX=array index out of bounds"
      -DEXPECT_EXIT=70
      -P "${CMAKE_SOURCE_DIR}/tests/run_runtime_error.cmake")
  set_tests_properties(runtime_learn_release_fail_fast_oob PROPERTIES TIMEOUT 60)
endif()

# ---- Golden compiler regression tests ----
# Freeze the lexer token stream and parse tree for a set of hermetic (stdlib-free)
# .zan inputs so any lexer/parser/AST regression is caught in CI on every
# platform. IR is verified structurally (required @symbol defines present)
# rather than by exact text, to stay robust across LLVM versions/targets.
# Regenerate goldens with: cmake -DZANC=<zanc> -P tests/golden/update_golden.cmake
set(_golden_dir ${CMAKE_SOURCE_DIR}/tests/golden)
file(GLOB _golden_cases RELATIVE ${_golden_dir}/cases ${_golden_dir}/cases/*.zan)
foreach(_case ${_golden_cases})
  string(REGEX REPLACE "\\.zan$" "" _gname ${_case})
  add_test(NAME golden_${_gname}_tokens COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler} -DMODE=tokens
    -DSRC=${_golden_dir}/cases/${_case}
    -DEXPECTED=${_golden_dir}/expected/${_gname}.tokens
    -DWORKDIR=${CMAKE_BINARY_DIR}
    -P ${_golden_dir}/run_golden.cmake)
  add_test(NAME golden_${_gname}_ast COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler} -DMODE=ast
    -DSRC=${_golden_dir}/cases/${_case}
    -DEXPECTED=${_golden_dir}/expected/${_gname}.ast
    -DWORKDIR=${CMAKE_BINARY_DIR}
    -P ${_golden_dir}/run_golden.cmake)
  if(EXISTS ${_golden_dir}/expected/${_gname}.ir-contains)
    add_test(NAME golden_${_gname}_ir COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler} -DMODE=ir
      -DSRC=${_golden_dir}/cases/${_case}
      -DEXPECTED=${_golden_dir}/expected/${_gname}.ir-contains
      -DWORKDIR=${CMAKE_BINARY_DIR}
      -P ${_golden_dir}/run_golden.cmake)
  endif()
endforeach()


# ---- Struct-by-value FFI ABI: the C signature per target ----
# Cross targets only need the LLVM backends zanc already registers; nothing is
# linked, so these run everywhere the compiler builds.
foreach(_abi_target win-x64 linux-x64 linux-arm64 macos-arm64)
  add_test(NAME abi_signatures_${_abi_target} COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/abi/struct_abi.zan
    -DTARGET=${_abi_target}
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/abi/expected/${_abi_target}.decls
    -DWORKDIR=${CMAKE_BINARY_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_abi_case.cmake)
  set_tests_properties(abi_signatures_${_abi_target} PROPERTIES TIMEOUT 120)
endforeach()

# ---- Sub-`int` FFI promotion: signext / zeroext per target ----
# C promotes anything narrower than `int` at the boundary and leaves the work
# to the caller, so the shapes are pinned per target like the struct cases.
foreach(_abi_target win-x64 linux-x64 linux-arm64 macos-arm64)
  add_test(NAME abi_int_ext_${_abi_target} COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/abi/int_ext.zan
    -DTARGET=${_abi_target}
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/abi/expected/int-ext.decls
    -DWORKDIR=${CMAKE_BINARY_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_abi_case.cmake)
  set_tests_properties(abi_int_ext_${_abi_target} PROPERTIES TIMEOUT 120)
endforeach()

# ---- Bare-metal riscv32 (ESP32-C3): object emission ----
# Registered only when the linked LLVM carries the RISCV backend (same
# criterion as ZAN_HAVE_LLVM_RISCV above): mozbuild-style distributions omit
# it, so there the target errors cleanly and the test simply does not exist.
# Nothing is linked -- the check is the ELF32/RISC-V header of the object.
if("RISCV" IN_LIST LLVM_TARGETS_TO_BUILD)
  add_test(NAME cross_riscv32_object COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/riscv32/bare.zan
    -DOUT=${CMAKE_BINARY_DIR}/riscv32_bare.o
    -DWORKDIR=${CMAKE_BINARY_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_riscv32_object.cmake)
  set_tests_properties(cross_riscv32_object PROPERTIES TIMEOUT 120)
endif()

# ---- --publish string de-obfuscation: startup constructor registration ----
# The constructor that un-scrambles string literals must be registered the way
# the target's startup path actually walks, or a published binary prints pure
# garbage (ELF needs .init_array; llvm.global_ctors lowers to a dead legacy
# .ctors there). Nothing is linked, so these run wherever the compiler builds.
foreach(_obf_case linux-x64:init_array linux-arm64:init_array
                  win-x64:global_ctors macos-arm64:global_ctors)
  string(REPLACE ":" ";" _obf_parts ${_obf_case})
  list(GET _obf_parts 0 _obf_target)
  list(GET _obf_parts 1 _obf_kind)
  add_test(NAME publish_obf_ctor_${_obf_target} COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/publish/obf_ctor.zan
    -DTARGET=${_obf_target}
    -DKIND=${_obf_kind}
    -DWORKDIR=${CMAKE_BINARY_DIR}
    -P ${CMAKE_SOURCE_DIR}/tests/run_publish_obf_ctor.cmake)
  set_tests_properties(publish_obf_ctor_${_obf_target} PROPERTIES TIMEOUT 180)
endforeach()

if(WIN32 OR CMAKE_SYSTEM_NAME STREQUAL "Linux")
  add_test(NAME conformance_publish_main_args COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/main_args.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/main_args.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_publish_main_args${_exe_ext}
    -P ${CMAKE_SOURCE_DIR}/tests/run_publish_main_args.cmake)
  set_tests_properties(conformance_publish_main_args PROPERTIES TIMEOUT 120
    LABELS "smoke;standard;full")
endif()

# ---- --publish over-release net (A52-5) ----
# --publish keeps the rc<=0 check of the ARC guard as a fail-soft net: the
# report prints once and execution continues (an over-release only leaks).
# This case pins the net's silence contract on a correct program -- including
# borrowed-extern traffic, where a release would read a non-refcount slot:
# exit 0, golden output intact, and no net report anywhere. Firing behavior
# (report + continue) is pinned by the hand-run injection probe in TASKS.md.
add_test(NAME conformance_arc_net_publish COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/arc_net_publish.zan
  -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/arc_net_publish.out
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_arc_net_publish${_exe_ext}
  -P ${CMAKE_SOURCE_DIR}/tests/run_arcnet.cmake)
set_tests_properties(conformance_arc_net_publish PROPERTIES TIMEOUT 120)

# A named structure field must reference its type, without nesting its definition.
add_test(NAME conformance_shard_struct_field COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/shard_struct_field.zan
  -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/shard_struct_field.out
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_shard_struct_field${_exe_ext}
  -DWORKDIR=${CMAKE_BINARY_DIR}/test-out/shard-struct-field
  -P ${CMAKE_SOURCE_DIR}/tests/run_shard_struct_field.cmake)
set_tests_properties(conformance_shard_struct_field PROPERTIES TIMEOUT 180)

# ---- --embed deflate compression ----
# A 1200-byte repetitive asset bakes raw-deflate (embedres.c embed_maybe_compress)
# with the len sign bit set and decodes lazily on first read; a 96-byte one
# stays raw. The runner also fails the test if the asset's plaintext survives
# in the image, and runs the program from a directory without the assets so
# the reads exercise the embedded copies, not the disk fallback.
add_test(NAME conformance_embed_compress COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/embed_compress.zan
  -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/embed_compress.out
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_embed_compress${_exe_ext}
  -DWORKDIR=${CMAKE_BINARY_DIR}
  -P ${CMAKE_SOURCE_DIR}/tests/run_embed_compress.cmake)
set_tests_properties(conformance_embed_compress PROPERTIES TIMEOUT 180)

add_test(NAME conformance_embed_rodata COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/embed_rodata.zan
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_embed_rodata${_exe_ext}
  -DWORKDIR=${CMAKE_BINARY_DIR}/test-out
  -P ${CMAKE_SOURCE_DIR}/tests/run_embed_rodata.cmake)
set_tests_properties(conformance_embed_rodata PROPERTIES TIMEOUT 180)

add_test(NAME conformance_reflect_create_instance_pruning COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/reflect_create_instance_pruning.zan
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_reflect_create_instance_pruning${_exe_ext}
  -DWORKDIR=${CMAKE_BINARY_DIR}/test-out
  -P ${CMAKE_SOURCE_DIR}/tests/run_reflect_create_instance_pruning.cmake)
set_tests_properties(conformance_reflect_create_instance_pruning PROPERTIES TIMEOUT 180)

add_test(NAME conformance_reflect_closed_dispatch_attr COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/reflect_closed_dispatch_attr.zan
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_reflect_closed_dispatch_attr${_exe_ext}
  -DWORKDIR=${CMAKE_BINARY_DIR}/test-out
  -P ${CMAKE_SOURCE_DIR}/tests/run_reflect_closed_dispatch_attr.cmake)
set_tests_properties(conformance_reflect_closed_dispatch_attr PROPERTIES TIMEOUT 180)

add_test(NAME conformance_embed_first_read_concurrent COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/embed_first_read_concurrent/Program.zan
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_embed_first_read_concurrent${_exe_ext}
  -DWORKDIR=${CMAKE_BINARY_DIR}/test-out
  -P ${CMAKE_SOURCE_DIR}/tests/run_embed_first_read_concurrent.cmake)
set_tests_properties(conformance_embed_first_read_concurrent PROPERTIES TIMEOUT 300)

# ---- publish-time design html auto-embed ----
# A project whose source carries the " : Form" window-class token gets its src/*.html
# discovered and encrypted into the publish image automatically (no
# --embed). The runner stages a mini project, fails if the design's
# plaintext survives in the exe, and runs it from a directory without
# src/ so the read exercises the embedded copy. An html under the skipped
# src/docs subtree must stay out (EmbeddedNames count).
add_test(NAME conformance_publish_design_embed COMMAND ${CMAKE_COMMAND}
  -DZANC=${_zanc2_tool_compiler}
  -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/publish_design_embed.zan
  -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/conformance/publish_design_embed.out
  -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/conf_publish_design_embed${_exe_ext}
  -DWORKDIR=${CMAKE_BINARY_DIR}
  -P ${CMAKE_SOURCE_DIR}/tests/run_publish_design_embed.cmake)
set_tests_properties(conformance_publish_design_embed PROPERTIES TIMEOUT 180)

# ---- Published-size budgets (docs/archive/embedded_runtime_assessment.md) ----
# A minimal --publish build must stay small: a reintroduced fixed static
# table or a cross link that lost --gc-sections trips these. Ceilings are
# ~1.5x the measured baselines (host win-x64 publish: text 44.3 KB / file
# 89 KB; linux-x64 cross publish: text 60.5 KB / file 73 KB) so LLVM-version
# drift does not false-fail; raise a budget only alongside the doc.
set(_size_src ${CMAKE_SOURCE_DIR}/tests/size/hello_budget.zan)
set(_size_dir ${CMAKE_BINARY_DIR}/size_budget)
file(MAKE_DIRECTORY ${_size_dir})
set(_size_tool "")
if(LLVM_TOOLS_BINARY_DIR AND EXISTS ${LLVM_TOOLS_BINARY_DIR}/llvm-size${CMAKE_EXECUTABLE_SUFFIX})
  set(_size_tool ${LLVM_TOOLS_BINARY_DIR}/llvm-size${CMAKE_EXECUTABLE_SUFFIX})
endif()
if(_size_tool)
  add_test(NAME size_budget_publish_host COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler} -DSRC=${_size_src}
    -DOUT=${_size_dir}/hello_host
    -DSIZE_TOOL=${_size_tool}
    -DMAX_TEXT=300000 -DMAX_FILE=368000
    -DWORKDIR=${_size_dir}
    -P ${CMAKE_SOURCE_DIR}/tests/run_size_budget.cmake)
  set_tests_properties(size_budget_publish_host PROPERTIES TIMEOUT 240 LABELS "full;standard;smoke")
  # GUI publish probe (Form + AOT document + default skins): the GUI defaults are
  # all-on, so this is the only test that notices a newly pulled-in GUI widget
  # tree or runtime branch. Baseline with --no-icon: text 4.15 MB / file 6.03 MB;
  # ceilings carry ~25% headroom. It is heavier than hello_budget, so it does not
  # run in smoke.
if(ZAN_BUILD_SDK)
  add_test(NAME size_budget_publish_gui_host COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler} -DSRC=${CMAKE_SOURCE_DIR}/tests/size/gui_budget/src/App.zan
    -DOUT=${_size_dir}/gui_host
    -DSIZE_TOOL=${_size_tool}
    -DMAX_TEXT=5200000 -DMAX_FILE=7550000
    -DWORKDIR=${_size_dir}
    -P ${CMAKE_SOURCE_DIR}/tests/run_size_budget.cmake)
  set_tests_properties(size_budget_publish_gui_host PROPERTIES TIMEOUT 420 LABELS "full;standard")
endif()
  if(WIN32)
    add_test(NAME icon_publish_windows_host COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSIZE_TOOL=${_size_tool}
      -DICON_PNG=${CMAKE_SOURCE_DIR}/assets/zan_ios_icon.png
      -DWORKDIR=${CMAKE_BINARY_DIR}/icon_publish_budget
      -P ${CMAKE_SOURCE_DIR}/tests/run_icon_publish.cmake)
    set_tests_properties(icon_publish_windows_host PROPERTIES TIMEOUT 120 LABELS "full;standard;smoke")
  endif()
  add_test(NAME size_budget_publish_linux_x64 COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler} -DSRC=${_size_src}
    -DOUT=${_size_dir}/hello_linux_x64
    -DTARGET=linux-x64
    -DSIZE_TOOL=${_size_tool}
    -DMAX_TEXT=284000 -DMAX_FILE=332000
    -DWORKDIR=${_size_dir}
    -P ${CMAKE_SOURCE_DIR}/tests/run_size_budget.cmake)
  set_tests_properties(size_budget_publish_linux_x64 PROPERTIES TIMEOUT 240 LABELS "full;standard;smoke")
  # macOS default (non-publish) build: ld64 links whole runtime objects, so
  # hello was 176 KB until the host link got -dead_strip and main stopped
  # calling zan_co_sched_init when nothing async is reachable (now ~58 KB,
  # __text ~13 KB). The forbidden symbols are the M:N scheduler and timer
  # dispatch: either one back in a hello means an always-on reference
  # regressed, even when the page-rounded file size does not move.
  if(APPLE AND EXISTS ${LLVM_TOOLS_BINARY_DIR}/llvm-nm)
    add_test(NAME size_budget_dev_macos COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler} -DSRC=${_size_src}
      -DOUT=${_size_dir}/hello_dev_macos
      -DPUBLISH=OFF
      -DSIZE_TOOL=${_size_tool}
      -DNM_TOOL=${LLVM_TOOLS_BINARY_DIR}/llvm-nm
      "-DFORBID_SYMBOLS=_co_worker\;_io_poll_shard_ex\;_zan_timer_dispatch_due"
      -DMAX_TEXT=26000 -DMAX_FILE=90000
      -DWORKDIR=${_size_dir}
      -P ${CMAKE_SOURCE_DIR}/tests/run_size_budget.cmake)
    set_tests_properties(size_budget_dev_macos PROPERTIES TIMEOUT 240 LABELS "full;standard;smoke")
  endif()
else()
  message(STATUS "llvm-size not found beside LLVM; published-size budget tests skipped")
endif()

foreach(_failure_case parser pipeline early shard)
  add_test(NAME compiler_failure_protocol_${_failure_case}
    COMMAND ${CMAKE_COMMAND} -DZANC=${_zanc2_tool_compiler}
      -DWORK=${CMAKE_BINARY_DIR}/cases/compiler_failure_protocol_${_failure_case}
      -DCASE=${_failure_case}
      -P ${CMAKE_SOURCE_DIR}/tests/run_compiler_failure_protocol.cmake)
  set_tests_properties(compiler_failure_protocol_${_failure_case} PROPERTIES
    TIMEOUT 120 LABELS "full;standard;smoke")
endforeach()

add_test(NAME policy_release_quality_gate
  COMMAND ${CMAKE_COMMAND}
    -DGATE=${CMAKE_SOURCE_DIR}/scripts/release_quality_gate.cmake
    -DTEST_DIR=${CMAKE_BINARY_DIR}/test-out/release-gate-fixture
    -P ${CMAKE_SOURCE_DIR}/tests/release_quality_gate_test.cmake)
set_tests_properties(policy_release_quality_gate PROPERTIES
  TIMEOUT 180 LABELS "full;standard;smoke")

# ---- DAP integration test (real gdb-backed debug session) ----
add_executable(dap_integration_test
    tests/dap/dap_integration_test.c
)
set_target_properties(dap_integration_test PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED YES
)
if(WIN32)
    target_compile_definitions(dap_integration_test PRIVATE _CRT_SECURE_NO_WARNINGS)
endif()
# The debug target is compiled with `zanc -g` at build time (same custom
# command pattern as zanfmt) so the harness runs directly as the ctest
# command and can propagate its skip code.
set(_dap_dbg ${CMAKE_BINARY_DIR}/dbgtarget${_exe_ext})
add_custom_command(OUTPUT ${_dap_dbg}
    COMMAND "${_zanc2_tool_compiler}" ${CMAKE_SOURCE_DIR}/tests/dap/dbgtarget.zan
            -g --auto-stdlib ${_zanc2_tool_rt_flags} -o ${_dap_dbg}
    DEPENDS ${_zanc2_tool_rt_deps} ${CMAKE_SOURCE_DIR}/tests/dap/dbgtarget.zan)
# The target cannot be called `dbgtarget`: on platforms with no executable
# suffix that collides with the custom command's output file (see the zanfmt
# comment above).
add_custom_target(dap_debug_target ALL DEPENDS ${_dap_dbg})
if(_zanc2_tool_target_deps)
  add_dependencies(dap_debug_target ${_zanc2_tool_target_deps})
endif()
# Second target for the pause / hit-count / logpoint scenarios: one function
# burns CPU for a few seconds so `pause` has a real window, and a loop with a
# known crossing count anchors the hit-count assertion.
set(_dap_burn ${CMAKE_BINARY_DIR}/dbgtarget_burn${_exe_ext})
add_custom_command(OUTPUT ${_dap_burn}
    COMMAND "${_zanc2_tool_compiler}" ${CMAKE_SOURCE_DIR}/tests/dap/dbgtarget_burn.zan
            -g --auto-stdlib ${_zanc2_tool_rt_flags} -o ${_dap_burn}
    DEPENDS ${_zanc2_tool_rt_deps} ${CMAKE_SOURCE_DIR}/tests/dap/dbgtarget_burn.zan)
add_custom_target(dap_debug_burn_target ALL DEPENDS ${_dap_burn})
if(_zanc2_tool_target_deps)
  add_dependencies(dap_debug_burn_target ${_zanc2_tool_target_deps})
endif()
# The harness FAILS unless a real gdb debug session happens; environments
# without gdb must opt out via ZAN_ALLOW_SKIP_DAP=1, which exits 77. CTest
# then reports the run as "skipped" (not "passed") via SKIP_RETURN_CODE.
set(_register_dap_integration TRUE)
if(APPLE)
  find_program(_zan_macos_gdb NAMES gdb)
  if(NOT _zan_macos_gdb AND NOT DEFINED ENV{ZAN_GDB} AND NOT DEFINED ENV{ZAN_GDB_EXE} AND NOT DEFINED ENV{ZAN_LLDB_DAP})
    set(_register_dap_integration FALSE)
  endif()
endif()
if(_register_dap_integration)
  add_test(NAME dap_integration
    COMMAND dap_integration_test ${_zan_dap_exe} ${_dap_dbg}
                                ${CMAKE_SOURCE_DIR}/tests/dap/dbgtarget.zan
                                ${_dap_burn}
                                ${CMAKE_SOURCE_DIR}/tests/dap/dbgtarget_burn.zan)
  set_tests_properties(dap_integration PROPERTIES SKIP_RETURN_CODE 77 TIMEOUT 300)
endif()

find_package(Python3 COMPONENTS Interpreter QUIET)
if(Python3_Interpreter_FOUND)
  if(WIN32 AND CMAKE_SYSTEM_PROCESSOR MATCHES "^(AMD64|amd64|x86_64|x64)$")
    find_program(ZAN_DISPATCH_CLANG NAMES clang
      HINTS "${LLVM_TOOLS_BINARY_DIR}" "${LLVM_DIR}/../../../bin")
    find_program(ZAN_DISPATCH_LLD NAMES ld.lld
      HINTS "${LLVM_TOOLS_BINARY_DIR}" "${LLVM_DIR}/../../../bin")
    if(ZAN_DISPATCH_CLANG AND ZAN_DISPATCH_LLD)
    set(_dispatch_cases await_extern_dispatch)
    if(ZAN_BUILD_SDK)
      list(APPEND _dispatch_cases socket_dispatch)
    endif()
    foreach(_dispatch_case IN LISTS _dispatch_cases)
        add_test(NAME case_${_dispatch_case}
          COMMAND "${Python3_EXECUTABLE}" -I -B
            "${CMAKE_SOURCE_DIR}/tests/runtime/run_await_extern_dispatch.py" ${_dispatch_case}
            --zanc ${_zanc2_tool_compiler} --cc "${ZAN_RT_IO_CC}"
            --clang "${ZAN_DISPATCH_CLANG}" --lld "${ZAN_DISPATCH_LLD}"
            --out-exe "${CMAKE_BINARY_DIR}/cases/case_${_dispatch_case}${_exe_ext}")
        set_tests_properties(case_${_dispatch_case} PROPERTIES TIMEOUT 160 LABELS "standard;runtime")
      endforeach()
    endif()
  endif()
  if(WIN32 AND CMAKE_SIZEOF_VOID_P EQUAL 8)
    find_program(ZAN_SHARD_GC_CLANG NAMES clang
      HINTS "${LLVM_TOOLS_BINARY_DIR}" "${LLVM_DIR}/../../../bin")
    find_program(ZAN_SHARD_GC_NM NAMES llvm-nm
      HINTS "${LLVM_TOOLS_BINARY_DIR}" "${LLVM_DIR}/../../../bin")
    if(ZAN_SHARD_GC_CLANG AND ZAN_SHARD_GC_NM)
      get_filename_component(_shard_gc_tools "${ZAN_SHARD_GC_NM}" DIRECTORY)
      add_test(NAME conformance_shard_function_sections
        COMMAND ${Python3_EXECUTABLE} -I -B -X utf8
          ${CMAKE_SOURCE_DIR}/tests/test_shard_function_sections.py
          --zanc ${_zanc2_tool_compiler} --cc ${ZAN_SHARD_GC_CLANG}
          --llvm-tools ${_shard_gc_tools}
          --out ${CMAKE_BINARY_DIR}/cases/conf_shard_function_sections${_exe_ext}
          --log ${CMAKE_BINARY_DIR}/test-out/shard-function-sections.log)
      set_tests_properties(conformance_shard_function_sections PROPERTIES
        TIMEOUT 180 LABELS "compiler;publish;size")
    endif()
  endif()
  add_test(NAME publish_dead_hook_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/publish_dead_hook.zan
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_publish_dead_hook_ir.cmake)
  set_tests_properties(publish_dead_hook_ir PROPERTIES TIMEOUT 120)
  add_test(NAME publish_extern_instance_origins_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_publish_extern_instance_origins_ir.cmake)
  set_tests_properties(publish_extern_instance_origins_ir PROPERTIES TIMEOUT 120)
  foreach(_hook_case publish_reflect_metadata_hook publish_interface_candidates)
    add_test(NAME ${_hook_case}_ir
      COMMAND ${CMAKE_COMMAND}
        -DZANC=${_zanc2_tool_compiler}
        -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/${_hook_case}.zan
        -DWORKDIR=${CMAKE_SOURCE_DIR}
        -P ${CMAKE_SOURCE_DIR}/tests/run_publish_dead_hook_ir.cmake)
    set_tests_properties(${_hook_case}_ir PROPERTIES TIMEOUT 120)
  endforeach()
  add_test(NAME publish_reflect_ctor_demand_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DSRC=${CMAKE_SOURCE_DIR}/tests/conformance/publish_reflect_ctor_demand_metadata.zan
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_publish_reflect_ctor_demand_ir.cmake)
  set_tests_properties(publish_reflect_ctor_demand_ir PROPERTIES TIMEOUT 120)
  add_test(NAME publish_reflect_invoke_demand_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_publish_reflect_invoke_demand_ir.cmake)
  set_tests_properties(publish_reflect_invoke_demand_ir PROPERTIES TIMEOUT 120)
  add_test(NAME publish_reflect_signature_demand_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_publish_reflect_signature_demand_ir.cmake)
  set_tests_properties(publish_reflect_signature_demand_ir PROPERTIES TIMEOUT 120)
  add_test(NAME publish_virtual_slot_demand_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_publish_virtual_slot_demand_ir.cmake)
  set_tests_properties(publish_virtual_slot_demand_ir PROPERTIES TIMEOUT 120)
  # Physical compact reflection ABI is a zanc2 contract (ReflectCodegen.Compact.zan).
  add_test(NAME publish_reflect_compact_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -DOUT_DIR=${CMAKE_BINARY_DIR}/test-out
      -P ${CMAKE_SOURCE_DIR}/tests/run_publish_reflect_compact_ir.cmake)
  set_tests_properties(publish_reflect_compact_ir PROPERTIES TIMEOUT 120)
  add_test(NAME publish_static_init_demand_ir
    COMMAND ${CMAKE_COMMAND}
      -DZANC=${_zanc2_tool_compiler}
      -DWORKDIR=${CMAKE_SOURCE_DIR}
      -P ${CMAKE_SOURCE_DIR}/tests/run_publish_static_init_demand_ir.cmake)
  set_tests_properties(publish_static_init_demand_ir PROPERTIES TIMEOUT 120)
  # S3（docs/ZAN_STANDARD.md §1）：zanc --emit-deps 记下真实依赖，scripts/affected.py
  # 据此把改动文件映射到用例（det 孪生跳过、原生源码只报不猜、超预算不给命令）。
  add_test(NAME affected_selection
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_affected.py
      --zanc ${_zanc2_tool_compiler} --root ${CMAKE_SOURCE_DIR}
      --work ${CMAKE_BINARY_DIR}/test-out/affected)
  set_tests_properties(affected_selection PROPERTIES TIMEOUT 300)
if(ZAN_BUILD_SDK)
  # S5（docs/ZAN_STANDARD.md §1）：原生 zan-check（src/check/ZanCheck.zan）——编译
  # 诊断 + 泄漏门禁（+ ui/replay 占位）合成单份 JSON 报告，含超时路径。
  add_test(NAME zan_check_report
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_zan_check.py
      --zanc ${_zanc2_tool_compiler} --root ${CMAKE_SOURCE_DIR}
      --exe ${CMAKE_BINARY_DIR}/zan-check${_exe_ext} --drivers ${CMAKE_BINARY_DIR})
  set_tests_properties(zan_check_report PROPERTIES TIMEOUT 600)
endif()
  # S2（docs/ZAN_STANDARD.md §1）：zanc --query——分配、捕获、可能抛出、能力、调用者。
  add_test(NAME query_symbol_facts
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_query.py
      --zanc ${_zanc2_tool_compiler} --root ${CMAKE_SOURCE_DIR})
  set_tests_properties(query_symbol_facts PROPERTIES TIMEOUT 300)
  # docs/BUILD_CACHE.md 阶段 1：LLVM 后端记忆化——重复构建两表命中且产物逐字节相同，
  # 关闭开关/改源码/改 -O/坏条目/切分代码生成都不返回陈旧目标码。
  add_test(NAME compiler_publish_concurrent
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_publish_compiler.py
      ${CMAKE_BINARY_DIR}/test-out ${_zanc2_tool_compiler} ${CMAKE_BINARY_DIR}/cases/compiler_publish_concurrent${_exe_ext})
  set_tests_properties(compiler_publish_concurrent PROPERTIES TIMEOUT 60)
  add_test(NAME build_cache_memo
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_build_cache.py
      --zanc ${_zanc2_tool_compiler} --work ${CMAKE_BINARY_DIR}/test-out/build-cache)
  set_tests_properties(build_cache_memo PROPERTIES TIMEOUT 300)
  # Phase 4.4: hot ARC atomic-counter profiling (--arc-profile) & native profiler
  # flamegraph symbol mapping (--publish --split-debug + sample/atos / .debug).
  add_test(NAME profiler_symbols
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_profiler_symbols.py
      --zanc ${_zanc2_tool_compiler} --work ${CMAKE_BINARY_DIR}/test-out/profiler-symbols)
  set_tests_properties(profiler_symbols PROPERTIES TIMEOUT 240)
  # S1（docs/ZAN_STANDARD.md §1）：拼写建议（E2085/E2084/E1005）与
  # '=' → '=='（E2073）的 fix-it 应用回源码后必须能编译；同样近的两个候选不给补丁。
  add_test(NAME diag_fixits_apply
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_diag_fixits.py
      --zanc ${_zanc2_tool_compiler} --root ${CMAKE_SOURCE_DIR}
      --work ${CMAKE_BINARY_DIR}/test-out/diag-fixits)
  set_tests_properties(diag_fixits_apply PROPERTIES TIMEOUT 600)
  # P2 验收（ZAN_STANDARD §8）：从 GUI 模板生成工程后通过 zan-check
  # 的 ui 步（S22，三档 DPI）。每个模板编两次，约一小时，只进 full 档。
if(ZAN_BUILD_SDK)
  add_test(NAME template_ui_check
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_templates_check.py
      --family gui
      --zanc ${_zanc2_tool_compiler} --check ${CMAKE_BINARY_DIR}/zan-check${_exe_ext}
      --drivers ${CMAKE_BINARY_DIR} --root ${CMAKE_SOURCE_DIR}
      --work ${CMAKE_BINARY_DIR}/test-out/template-ui)
  set_tests_properties(template_ui_check PROPERTIES TIMEOUT 7200 LABELS "full")
  # P3 验收（ZAN_STANDARD §8）：全部 templates/game 带回放回归用例（replays/*.replay），
  # zan-check replay 步重放一致、机器人模糊（3 种子 × 2000 帧）不违反 [Invariant]。
  add_test(NAME template_game_replay
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_templates_check.py
      --family game
      --zanc ${_zanc2_tool_compiler} --check ${CMAKE_BINARY_DIR}/zan-check${_exe_ext}
      --drivers ${CMAKE_BINARY_DIR} --root ${CMAKE_SOURCE_DIR}
      --work ${CMAKE_BINARY_DIR}/test-out/template-replay)
  set_tests_properties(template_game_replay PROPERTIES TIMEOUT 7200 LABELS "full")
endif()
  add_test(NAME embed_resource_owner
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_embed_resource_owner.py
      --zanc ${_zanc2_tool_compiler} --root ${CMAKE_SOURCE_DIR}
      --out ${CMAKE_BINARY_DIR}/cases/embed_resource_owner${_exe_ext}
      --work ${CMAKE_BINARY_DIR}/test-out/embed-resource-owner)
  set_tests_properties(embed_resource_owner PROPERTIES TIMEOUT 240)
  add_test(NAME reflection_constant_pool_publish
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_refl_constant_pool.py
      --zanc ${_zanc2_tool_compiler}
      --src ${CMAKE_SOURCE_DIR}/tests/fixtures/refl_constant_pool.zan
      --work ${CMAKE_BINARY_DIR}/test-out/reflection-constant-pool)
  set_tests_properties(reflection_constant_pool_publish PROPERTIES TIMEOUT 240)
  add_test(NAME frame_log_parser
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_frame_log_parser.py
      --output ${CMAKE_BINARY_DIR}/test-out/frame-log-parser)
  set_tests_properties(frame_log_parser PROPERTIES TIMEOUT 60 LABELS "gui;perf;parser")
  add_test(NAME ir_fingerprint_protocol
    COMMAND ${Python3_EXECUTABLE} -I ${CMAKE_SOURCE_DIR}/tests/test_normalize_ir.py -v)
  set_tests_properties(ir_fingerprint_protocol PROPERTIES TIMEOUT 30)
  add_test(NAME spec_anchors_protocol
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_spec_anchors.py)
  set_tests_properties(spec_anchors_protocol PROPERTIES TIMEOUT 30)
  add_test(NAME cross_platform_matrix_protocol
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_cross_platform_matrix.py)
  set_tests_properties(cross_platform_matrix_protocol PROPERTIES TIMEOUT 30)
  add_test(NAME fuzz_mutate_protocol
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_fuzz_mutate.py)
  set_tests_properties(fuzz_mutate_protocol PROPERTIES TIMEOUT 30)
  add_test(NAME release_source_manifest_protocol
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_release_source_manifest.py
      --gate ${CMAKE_SOURCE_DIR}/scripts/release_quality_gate.cmake
      --test-dir ${CMAKE_BINARY_DIR}/test-out/release-source-manifest-protocol
      --cmake ${CMAKE_COMMAND})
  set_tests_properties(release_source_manifest_protocol PROPERTIES TIMEOUT 240)
  add_test(NAME zanc2_fixedpoint_protocol
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_zanc2_fixedpoint.py)
  set_tests_properties(zanc2_fixedpoint_protocol PROPERTIES TIMEOUT 60)
  add_test(NAME sdk_stage_contract
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_sdk_stage.py)
  # Windows exercises multiple Git fixtures and PowerShell staging processes.
  set_tests_properties(sdk_stage_contract PROPERTIES TIMEOUT 600)
  add_test(NAME lsp_diag_external_types
    COMMAND ${Python3_EXECUTABLE} -I ${CMAKE_SOURCE_DIR}/tests/lsp/run_lsp_diag_suppress_test.py
      --exe ${_zan_lsp_exe})
  set_tests_properties(lsp_diag_external_types PROPERTIES TIMEOUT 150)
  add_test(NAME lsp_queue_order
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/lsp/run_lsp_queue_test.py
      --exe ${_zan_lsp_exe})
  set_tests_properties(lsp_queue_order PROPERTIES TIMEOUT 120)
  # S1（docs/ZAN_STANDARD.md §1）：编译器 fix-it 经 diagnostic.data 下发、codeAction
  # 给出 quickfix（标题取 "did you mean" 的建议名，WorkspaceEdit 精确替换）。
  add_test(NAME lsp_diag_fixit_quickfix
    COMMAND ${Python3_EXECUTABLE} -I ${CMAKE_SOURCE_DIR}/tests/lsp/run_lsp_fixit_test.py
      --exe ${_zan_lsp_exe})
  set_tests_properties(lsp_diag_fixit_quickfix PROPERTIES TIMEOUT 150)
endif()

# ---- zanfmt (lexer-backed code formatter reusing Zan.Compiler.{Base,Frontend}) ----
file(GLOB _zanfmt_srcs CONFIGURE_DEPENDS
    "${CMAKE_SOURCE_DIR}/src/fmt/*.zan"
)
file(GLOB_RECURSE _zanfmt_compiler_srcs CONFIGURE_DEPENDS
    "${CMAKE_SOURCE_DIR}/src/compiler/Base/*.zan"
    "${CMAKE_SOURCE_DIR}/src/compiler/Frontend/*.zan"
)
list(APPEND _zanfmt_srcs ${_zanfmt_compiler_srcs})
list(SORT _zanfmt_srcs)
set(_zanfmt_exe ${CMAKE_BINARY_DIR}/zanfmt${_exe_ext})
add_custom_command(OUTPUT ${_zanfmt_exe}
    COMMAND "${_zanc2_tool_compiler}" ${_zanfmt_srcs}
            --no-packages --auto-stdlib --stdlib-path "${CMAKE_SOURCE_DIR}/stdlib" ${_zanc2_tool_rt_flags} -O2 -o ${_zanfmt_exe}
    DEPENDS ${_zanc2_tool_rt_deps} ${_zanfmt_srcs}
    COMMENT "Building lexer-backed zanfmt from Zan source")
# The target cannot be called `zanfmt`: on platforms with no executable suffix
# that is also the name of the file the custom command writes, and Ninja then
# has two rules generating `zanfmt` ("multiple rules generate zanfmt", which
# stops generation before any target builds).
add_custom_target(zanfmt_tool ALL DEPENDS ${_zanfmt_exe})
if(_zanc2_tool_target_deps)
  add_dependencies(zanfmt_tool ${_zanc2_tool_target_deps})
endif()

# ---- zan (S21 unified CLI facade: build/publish/run/test/bench/new/pkg/check/fmt/doc/upgrade) ----
set(_zan_cli_src "${CMAKE_SOURCE_DIR}/src/cli/ZanCli.zan")
set(_zan_cli_exe "${CMAKE_BINARY_DIR}/zan${_exe_ext}")
add_custom_command(OUTPUT ${_zan_cli_exe}
    COMMAND "${_zanc2_tool_compiler}" "${_zan_cli_src}"
            --no-packages --auto-stdlib --stdlib-path "${CMAKE_SOURCE_DIR}/stdlib" ${_zanc2_tool_rt_flags} -O2 -o ${_zan_cli_exe}
    DEPENDS ${_zanc2_tool_rt_deps} "${_zan_cli_src}" "${CMAKE_SOURCE_DIR}/stdlib/System/ZanVersion.zan"
    COMMENT "Building unified zan CLI from Zan source")
add_custom_target(zan_cli_tool ALL DEPENDS ${_zan_cli_exe})
if(_zanc2_tool_target_deps)
  add_dependencies(zan_cli_tool ${_zanc2_tool_target_deps})
endif()

add_test(NAME tool_zanfmt
  COMMAND ${CMAKE_COMMAND}
    -DZANFMT=${_zanfmt_exe}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/fmt/messy.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/fmt/messy.expected
    -DWORKFILE=${CMAKE_BINARY_DIR}/zanfmt_work.zan
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanfmt.cmake)

add_test(NAME tool_zanfmt_tokens
  COMMAND ${CMAKE_COMMAND}
    -DZANFMT=${_zanfmt_exe}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/fmt/tokens.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/fmt/tokens.expected
    -DWORKFILE=${CMAKE_BINARY_DIR}/zanfmt_tokens_work.zan
    -P ${CMAKE_SOURCE_DIR}/tests/run_zanfmt.cmake)

if(ZAN_BUILD_SDK)
# ---- zandoc (AST-backed documentation generator reusing Zan.Compiler.{Base,Frontend}) ----
file(GLOB _zandoc_srcs CONFIGURE_DEPENDS
    "${CMAKE_SOURCE_DIR}/src/doc/*.zan"
)
file(GLOB_RECURSE _zandoc_compiler_srcs CONFIGURE_DEPENDS
    "${CMAKE_SOURCE_DIR}/src/compiler/Base/*.zan"
    "${CMAKE_SOURCE_DIR}/src/compiler/Frontend/*.zan"
)
list(APPEND _zandoc_srcs ${_zandoc_compiler_srcs})
list(SORT _zandoc_srcs)
set(_zandoc_exe ${CMAKE_BINARY_DIR}/zandoc${_exe_ext})
add_custom_command(OUTPUT ${_zandoc_exe}
    COMMAND "${_zanc2_tool_compiler}" ${_zandoc_srcs}
            --auto-stdlib --stdlib-path "${CMAKE_SOURCE_DIR}/stdlib" ${_zanc2_tool_rt_flags} -O2 -o ${_zandoc_exe}
    DEPENDS ${_zanc2_tool_rt_deps} ${_zandoc_srcs}
    COMMENT "Building AST-backed zandoc from Zan source")
add_custom_target(zandoc_tool ALL DEPENDS ${_zandoc_exe})
if(_zanc2_tool_target_deps)
  add_dependencies(zandoc_tool ${_zanc2_tool_target_deps})
endif()

# ---- zan-check (S5 one-command check report reusing Zan.Compiler.{Base,Frontend}) ----
# 编译诊断（--diag=json）+ 运行期泄漏门禁合成单份 JSON 报告；随工具链发布，
# 不依赖 Python。契约用例 zan_check_report（tests/test_zan_check.py）。
file(GLOB _zancheck_srcs CONFIGURE_DEPENDS
    "${CMAKE_SOURCE_DIR}/src/check/*.zan"
)
file(GLOB_RECURSE _zancheck_compiler_srcs CONFIGURE_DEPENDS
    "${CMAKE_SOURCE_DIR}/src/compiler/Base/*.zan"
    "${CMAKE_SOURCE_DIR}/src/compiler/Frontend/*.zan"
)
list(APPEND _zancheck_srcs ${_zancheck_compiler_srcs})
list(SORT _zancheck_srcs)
set(_zancheck_exe ${CMAKE_BINARY_DIR}/zan-check${_exe_ext})
add_custom_command(OUTPUT ${_zancheck_exe}
    COMMAND "${_zanc2_tool_compiler}" ${_zancheck_srcs}
            --auto-stdlib --stdlib-path "${CMAKE_SOURCE_DIR}/stdlib" --package-project ${CMAKE_SOURCE_DIR} ${_zanc2_tool_rt_flags} -O2 -o ${_zancheck_exe}
    DEPENDS ${_zanc2_tool_rt_deps} ${_zancheck_srcs}
    COMMENT "Building AST-backed zan-check from Zan source")
add_custom_target(zancheck_tool ALL DEPENDS ${_zancheck_exe})
if(_zanc2_tool_target_deps)
  add_dependencies(zancheck_tool ${_zanc2_tool_target_deps})
endif()

# ---- GenIndex (project semantic index, written in Zan) ----
# The .zanmap index is what AI clients query instead of reading source, so its
# shape is a contract: this case pins route/entity/manifest fields against a
# trimmed, committed `--gen-meta` document.
add_test(NAME tool_genindex
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/index/genindex_case.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/index/genindex.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/tool_genindex${_exe_ext}
    "-DZANC_ARGS=${CMAKE_SOURCE_DIR}/tools/shared/semantic_index/SemanticIndex.zan;${CMAKE_SOURCE_DIR}/tools/shared/semantic_index/IndexedField.zan"
    -DSTDLIB_STAMP=${_stdlib_stamp}
    "-DRUN_ARGS=${CMAKE_SOURCE_DIR}/tests/index/keys.meta.json;${CMAKE_BINARY_DIR}/genindex_out"
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(tool_genindex PROPERTIES TIMEOUT 120)

# ---- RepoMap (.zanmap call graph) ----
# Builds tools/repomap and indexes a fixture into its own scratch dir, so the
# check never depends on a hand-generated, git-ignored repo-root .zanmap.
add_test(NAME tool_repomap_owner_member
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DTOOL_DIR=${CMAKE_SOURCE_DIR}/tools/repomap
    -DFIXTURE=${CMAKE_SOURCE_DIR}/tests/repomap/owner_member
    -DEXPECT_FILE=${CMAKE_SOURCE_DIR}/tests/repomap/owner_member/expect.txt
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/tool_repomap_owner_member${_exe_ext}
    -DWORKDIR=${CMAKE_BINARY_DIR}/test-out/repomap_owner_member
    -P ${CMAKE_SOURCE_DIR}/tests/run_repomap_case.cmake)
set_tests_properties(tool_repomap_owner_member PROPERTIES TIMEOUT 120)

add_test(NAME tool_zandoc
  COMMAND ${CMAKE_COMMAND}
    -DZANDOC=${_zandoc_exe}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/doc/sample.zan
    -DEXPECTED_MD=${CMAKE_SOURCE_DIR}/tests/doc/sample.md
    -DEXPECTED_HTML=${CMAKE_SOURCE_DIR}/tests/doc/sample.html
    -DOUTFILE=${CMAKE_BINARY_DIR}/zandoc_out.md
    -P ${CMAKE_SOURCE_DIR}/tests/run_zandoc.cmake)
endif()

if(Python3_Interpreter_FOUND)
  add_test(NAME policy_diag_codes_sync
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/scripts/gen_diag_codes.py --check)
  set_tests_properties(policy_diag_codes_sync PROPERTIES TIMEOUT 30 LABELS "full;standard;smoke")

  add_test(NAME policy_readme_examples
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_readme_examples.py
      --zanc ${_zanc2_tool_compiler} --root ${CMAKE_SOURCE_DIR}
      --work ${CMAKE_BINARY_DIR}/test-out/readme-examples)
  set_tests_properties(policy_readme_examples PROPERTIES TIMEOUT 120 LABELS "full;standard;smoke")

  add_test(NAME policy_release_version_sync
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/scripts/check_release_version.py
      --repo ${CMAKE_SOURCE_DIR})
  set_tests_properties(policy_release_version_sync PROPERTIES TIMEOUT 30 LABELS "full;standard;smoke")

  add_test(NAME policy_production_conformance
    COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/scripts/run_production_conformance_matrix.py
      --zanc ${_zanc2_tool_compiler} --root ${CMAKE_SOURCE_DIR}
      --work ${CMAKE_BINARY_DIR}/test-out/production-conformance)
  set_tests_properties(policy_production_conformance PROPERTIES TIMEOUT 300 LABELS "full;standard")
endif()

if(Python3_Interpreter_FOUND)
  if(ZAN_BUILD_SDK)
    add_test(NAME tool_mcp_process_governance
      COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/mcp_process_governance.py
        --zanc ${_zanc2_tool_compiler}
        --exe ${CMAKE_BINARY_DIR}/cases/tool_mcp_process_governance${_exe_ext}
        --root ${CMAKE_SOURCE_DIR}
        --work ${CMAKE_BINARY_DIR}/test-out)
    set_tests_properties(tool_mcp_process_governance PROPERTIES TIMEOUT 180)

    add_test(NAME tool_zan_model_cli
      COMMAND ${Python3_EXECUTABLE} -I -B -X utf8 ${CMAKE_SOURCE_DIR}/tests/test_zan_model_cli.py
        --zanc ${_zanc2_tool_compiler}
        --exe ${CMAKE_BINARY_DIR}/cases/tool_zan_model_cli${_exe_ext}
        --root ${CMAKE_SOURCE_DIR}
        --work ${CMAKE_BINARY_DIR}/test-out)
    set_tests_properties(tool_zan_model_cli PROPERTIES TIMEOUT 240)
  endif()

  add_test(NAME tool_zanc_diagnostics_jsonl
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/run_zanc_diagnostics.py
      ${_zanc2_tool_compiler})
  set_tests_properties(tool_zanc_diagnostics_jsonl PROPERTIES TIMEOUT 120)

  add_test(NAME tool_zanc_semantic_refs
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/run_zanc_semantic_refs.py
      --zanc ${_zanc2_tool_compiler})
  set_tests_properties(tool_zanc_semantic_refs PROPERTIES TIMEOUT 240)

  add_test(NAME unit_empty_first_unit_desugar
    COMMAND ${Python3_EXECUTABLE} -I -B ${CMAKE_SOURCE_DIR}/tests/test_empty_first_unit.py
      --zanc ${_zanc2_tool_compiler} --root ${CMAKE_SOURCE_DIR})
  set_tests_properties(unit_empty_first_unit_desugar PROPERTIES TIMEOUT 120)
endif()

# ---- ProcessSpawn (live-process pipe primitives, B-ID202) ----
# Exercises interactive pipes and exit status on Windows and POSIX.
add_test(NAME unit_process_spawn
  COMMAND ${CMAKE_COMMAND}
    -DZANC=${_zanc2_tool_compiler}
    -DSRC=${CMAKE_SOURCE_DIR}/tests/unit/process_spawn_case.zan
    -DEXPECTED=${CMAKE_SOURCE_DIR}/tests/unit/process_spawn.out
    -DOUT_EXE=${CMAKE_BINARY_DIR}/cases/unit_process_spawn${_exe_ext}
    -DSTDLIB_STAMP=${_stdlib_stamp}
    -P ${CMAKE_SOURCE_DIR}/tests/run_case.cmake)
set_tests_properties(unit_process_spawn PROPERTIES TIMEOUT 120)

# ---- Test tiers -------------------------------------------------------------
# The suite is thousands of tests because every conformance program is also
# built for determinism and leak checking; running all of it for a one-line
# change is minutes of waiting for nothing. Each test therefore carries a tier
# label so a run can be scoped to the work at hand:
#
#   ctest -L smoke      compiler gates only: goldens, diagnostics, ABI,
#                       runtimes, tools -- opt-in sanity check
#                       (bare runs are refused by scripts/test.ps1's
#                        hit-budget guard)
#   ctest -L standard   smoke + every conformance program + library emission
#                       -- release gate / CI only; do NOT run during routine dev
#   ctest -L full       everything, including the determinism and leakcheck
#                       twins and self-hosting -- final release gate / CI only
#                       (~10.6 CPU-hours measured)
#
# Counts drift as cases are added; `ctest -N -L <tier>` is the live number.
# Labels are derived from the test names so new tests are classified the moment
# they are added, without touching the add_test() calls above.
get_property(_all_tests DIRECTORY PROPERTY TESTS)
foreach(_t ${_all_tests})
  set(_labels "full")
  if(_t MATCHES "^(golden_|diag_|abi_|cross_|runtime_|tool_|policy_|unit_)")
    list(APPEND _labels "standard" "smoke")
  elseif(_t MATCHES "^case_det_")
    # The determinism lens costs two compiles per case: full tier only.
  elseif(_t MATCHES "^(conformance_|emit_lib_|dap_|case_)")
    list(APPEND _labels "standard")
  endif()
  if(_stage2_conformance AND _t IN_LIST _stage2_conformance_tests)
    list(APPEND _labels stage2)
    if(ZAN_CTEST_STAGE2_CONFORMANCE AND _t IN_LIST _stage2_smoke_cases)
      list(APPEND _labels smoke)
    endif()
  endif()
  set_property(TEST ${_t} APPEND PROPERTY LABELS ${_labels})
  # Cases that drive the real desktop (tray icon, screen capture, UI
  # automation, mouse/keyboard, clipboard) contend for one machine-wide
  # resource, so they pass alone and fail at random under -j. One shared lock
  # serializes them against each other without serializing the suite.
  if(_t MATCHES "(win_tray|win_screen|win_automation|win_device|input_mouse|input_keyboard|input_background|clipboard)")
    set_property(TEST ${_t} APPEND PROPERTY RESOURCE_LOCK desktop)
  endif()
endforeach()

