# 诊断编号规范（A382）

每条编译诊断在原文案前加一个稳定编号前缀：`[E0032] expected '%s', got '%s'`。
编号是给工具（IDE/LSP/测试）与人对照文档用的稳定锚点；原文案保持不变。

## 规则（定版）

1. **格式**：`[E1234] ` / `[W1234] ` + 原文案。字母取**升级前**的原始级别
   （warning 即便被 `-Werror` 升级成 error，前缀仍是 W），编号四位零填充十进制。
   纯 Zan 编译器另有自己的家族前缀（`L`/`P`/`S`/`M`/`C`/`D`/`K`/`A`/`W2`），
   前缀是编号的一部分。
2. **分段**：C 宿主（E/W 家族）0001–0999 语法/词法；1000–1999 名字/绑定；
   2000–2999 类型/约束；3000–3999 代码生成/后端；4000–4999 互操作。新诊断取所在段内
   下一个未用号。纯 Zan 家族的号**在家族内唯一**，不套用 C 宿主的段号约定——
   `L0001` 与 `E0001` 是两个不同的码。
3. **一条语义一处一号**：编号键在**消息语义**上，不在触发站点上——同一文案
   的多个触发点共享一个号（如 E0033 保留字、E0056 声明过大）。
4. **编号只加不改**：已发布的号永不复用、永不换语义。文案可以改措辞，
   号不变；golden 期望值随文案一次性重生成。
5. **唯一事实源**：本表是两代编译器全部诊断编号的唯一事实源。
   `scripts/gen_diag_codes.py` 从本表生成纯 Zan 侧注册表
   `src/compiler/Base/DiagCodes.zan`；历史 Stage0 C 侧 `diag_codes.h` 属**冻结 C
   归档**，不再随本表重新生成（重新生成需 `ZAN_ALLOW_STAGE0_C=1` 放行，放行只允许
   自举致命维护用），门禁改为**语义比对**：C 头的编号集合与号值必须与本表 E/W 行
   一致，注释文本不再权威。纯 Zan 侧新增诊断一律用家族前缀，不得占用 E/W 号段
   （E/W 号段是冻结的 C 宿主号段，占用它等于要求改冻结归档）。

## 机制

- 历史 Stage0 C 侧：`zan_diag_emit_code(diag, level, loc, code, fmt, ...)`（`diag.c`）
  在格式化时拼前缀；`zan_diag_emit(...)` 是 code=0（不编号）的便捷入口。
- 捕获模式（LSP）：编号随 `zan_diag_entry_t.code` 结构化携带，前缀只是打印层。
- 前缀计入 512 字节消息缓冲，文案加号后仍受同一上限约束。
- 级别开关（A382②）：`--warn-level none|default|error` 与
  `--suppress=W0003,E0030`（按编号匹配，级别字母可省略）。
- 源内局部抑制（A382③）：`#pragma warning disable 0003, W0030` 从所在行起
  静默指定告警，`#pragma warning restore 0003` 恢复；disable 不带编号 = 通配
  全部告警。区间按 file+line 半开判定，只作用于 WARNING 级；未知 pragma
  静默吞行。自举侧 lexer 同样吞行（其诊断无编号过滤，语义本就分叉）。

## 0001–0999 语法/词法段（本段全部位于 C 前端）

### 词法（冻结 E/W 号段）

| 号  | 级 | 消息 |
|-----|----|------|
| E0001 | E | conditional-compilation nesting too deep (max %d) |
| E0002 | E | #error %s |
| W0003 | W | #warning %s |
| E0004 | E | unterminated multi-line comment |
| E0005 | E | integer literal is too large for 'ulong' |
| E0006 | E | integer literal is too large for 'long' |
| E0007 | E | hexadecimal literal requires at least one digit after '0x' |
| E0008 | E | integer literal is too long |
| E0009 | E | binary literal requires at least one digit after '0b' |
| E0010 | E | octal literal requires digits 0-7 after '0o' |
| E0011 | E | octal literal requires at least one digit after '0o' |
| E0012 | E | exponent requires at least one digit after 'e' |
| E0013 | E | floating-point/decimal literal is too long |
| E0014 | E | '\x' escape requires at least one hex digit |
| E0015 | E | '\u' escape requires %d hex digits |
| E0016 | E | '\%c' escape value 0x%X is a surrogate code point |
| E0017 | E | invalid escape sequence '\%c' |
| E0018 | E | out of memory while lexing string literal |
| E0019 | E | unterminated string literal |
| E0020 | E | unterminated character literal |
| E0021 | E | unterminated interpolated string |
| E0022 | E | interpolated strings nested more than %d deep |
| E0023 | E | interpolation format specifier exceeds %d characters and was truncated |
| E0024 | E | too many closing quotes in raw string literal |
| E0025 | E | insufficient indentation for raw string literal |
| E0026 | E | unterminated raw interpolated string |
| E0027 | E | unterminated verbatim interpolated string |
| E0028 | E | unterminated verbatim string literal |
| E0029 | E | unterminated raw string literal |
| W0030 | W | unterminated #if/#ifdef (missing #endif) |
| E0031 | E | unexpected character '%c' (0x%02x) |

### 语法（冻结 E/W 号段）

| 号  | 级 | 消息 |
|-----|----|------|
| E0032 | E | expected '%s', got '%s' |
| E0033 | E | '%s' is a reserved word and cannot be used as a name here |
| E0034 | E | （动态文案：`parser_diag_expected_name` 兜底，如 expected variable name） |
| E0035 | E | expected type declaration (class, struct, interface, enum, or delegate) |
| E0036 | E | type nesting too deep (max %d) |
| E0037 | E | expected type |
| E0038 | E | array rank specifier is too deep (max 16) |
| E0039 | E | expected 'on' in join clause |
| E0040 | E | expected 'equals' in join clause |
| E0041 | E | expected 'by' in group clause |
| E0042 | E | a group clause without 'into' must be the final clause of the query |
| E0043 | E | expected 'select' in query expression |
| E0044 | E | nameof argument must be an identifier or member access |
| E0045 | E | unexpected token '%s' in expression |
| E0046 | E | expression nesting too deep (max %d) |
| E0047 | E | expression chain too long (max %d operators); split it into statements |
| E0048 | E | statement nesting too deep (max %d) |
| E0049 | E | unsupported tuple deconstruction form |
| E0050 | E | a declaration cannot be used as a single-statement body; enclose it in braces |
| E0051 | E | expected local function body |
| E0052 | E | iterator method '%.*s' must return IEnumerable<T> or List<T> |
| E0053 | E | expected class, struct, interface, or enum |
| E0054 | E | unexpected end of file inside namespace block; missing '}' |
| E0055 | E | unexpected '}' at top level |
| E0056 | E | declaration too large to lower: generated source exceeds %d bytes |
| E0057 | E | event field requires a non-generic delegate type |
| E0058 | E | event type '%.*s' is not a declared delegate |
| E0059 | E | iterator 局部变量约束（动态文案：duplicate local '%.*s' in iterator method / must declare an explicit type 等，多处共用） |
| E0060 | E | iterator method '%.*s' must be static in this release (instance iterators are not synthesized yet) |
| E0061 | E | internal: generic base specialization hit unhandled AST kind %d |

表中 `%s`/`%d` 等为文案里的格式占位符，非文档转义。

### 名字/绑定（冻结 E/W 号段 1000–1999）

| 号  | 级 | 消息 |
|-----|----|------|
| E1000 | E | '%.*s' is declared both as a %s and as a method in '%.*s'; give one of them a different name |
| E1001 | E | duplicate '%.*s' in '%.*s': a %s with this name is already declared |
| E1002 | E | duplicate enum member '%.*s' in '%.*s' |
| E1003 | E | duplicate method '%.*s' in '%.*s': a method with the same parameter types is already declared |
| E1004 | E | duplicate constructor in '%.*s': a constructor with the same parameter types is already declared |
| E1005 | E | undefined type '%.*s' |
| E1006 | E | using the generic type '%.*s' requires %d type arguments (got %d) |
| E1007 | E | the non-generic type '%.*s' cannot be used with type arguments |
| E1008 | E | 'Func' requires at least one type argument (the return type) |
| E1009 | E | type declaration '%.*s' collides with a built-in type name |
| E1010 | E | duplicate type declaration '%.*s' |
| E1011 | E | cyclic inheritance involving '%.*s' |
| E1012 | E | invalid base type |
| E1013 | E | undefined base type '%.*s' |
| E1014 | E | cannot derive from sealed type '%.*s' |
| E1015 | E | type '%.*s' does not implement interface method '%.*s' |
| E1016 | E | destructors ('~%.*s()') are not supported: the ARC runtime has no destructor hook on release -- do deterministic cleanup explicitly (using statement or a Close/Dispose method) instead of relying on '~%.*s()' |
| E1017 | E | enum member '%.*s' value %lld does not fit in 'int' (enum members are 32-bit) |
| E1018 | E | enum member '%.*s' initializer must be an integer constant expression |
| E1019 | E | ambiguous type '%.*s'; qualify it with its namespace |

### 类型/约束（冻结 E/W 号段 2000–2999）

| 号  | 级 | 消息 |
|-----|----|------|
| E2000 | E | %s is not allowed in a [NoRuntime] method |
| W2001 | W | call in a [NoRuntime] method returns an ARC-managed value with an owned +1 reference, but [NoRuntime] emits no ARC; the +1 will not be released and will leak. Move the call out of the [NoRuntime] method or use a non-owning return |
| E2002 | E | '%.*s.%.*s' is private and cannot be accessed from '%.*s' |
| E2003 | E | '%.*s.%.*s' is protected and cannot be accessed from '%.*s' |
| E2004 | E | '%.*s.%.*s' is internal to '%.*s' and cannot be accessed from '%.*s' |
| E2005 | E | cannot assign to indexing expression of ReadOnlySpan |
| E2006 | E | property '%.*s' has no setter and cannot be assigned |
| E2007 | E | property '%.*s' has an init accessor and can only be assigned in an object initializer or a constructor of '%.*s' |
| E2008 | E | cannot assign to readonly field '%.*s' outside a constructor of '%.*s' (also covers mutation of 'in' parameters, 'ref readonly' references, and 'readonly' struct methods) |
| W2009 | W | closure captures 'this' while assigned to a member of 'this'; this creates a potential strong reference cycle under ARC |
| E2010 | E | '%s' must have a public parameterless constructor to satisfy 'new()' constraint for '%.*s' of '%s' |
| E2011 | E | unknown constraint '%.*s' in 'where %.*s : ...' for '%s' |
| E2012 | E | type '%s' does not satisfy constraint '%s' for type parameter '%.*s' of '%s' |
| E2013 | E | extern method '%.*s' must be static; a native function has no receiver, so drop 'extern' or mark it 'static' |
| E2014 | E | weak field '%.*s' inside value-type struct '%.*s' cannot be tracked safely; move it to a class or remove 'weak' |
| E2015 | E | weak field '%.*s' has type '%s'; weak requires an ARC-managed class or interface reference, so use a class/interface type or remove 'weak' |
| E2016 | E | the builtin type '%s' has no constructor -- use literals, casts or the conversion functions |
| E2017 | E | no constructor of '%s' accepts %d arguments |
| E2018 | E | no constructor of '%s' takes %d argument(s); a class that declares constructors has no implicit parameterless one |
| E2019 | E | cannot apply unary '%c' to '%s' |
| E2020 | E | operator cannot be applied to operands of type '%s' and '%s': mixed signed/unsigned comparison needs an explicit cast (C# rules) |
| E2021 | E | cannot convert 'void' to '%s' in %s: no implicit conversion |
| E2022 | E | narrowing conversion from '%s' to '%s' in %s needs an explicit cast (C# rules) |
| E2023 | E | cannot convert '%s' to '%s' in %s: a task started from a lambda/Action carries no result; declare 'Task' (not 'Task<T>') and await it or join with Task.WhenAll/JoinWait |
| E2024 | E | cannot convert '%s' to '%s' in %s: no implicit conversion |
| E2025 | E | cannot convert 'null' to '%s' in argument %d of '%.*s': null cannot be assigned to a value type |
| E2026 | E | type '%s' must have a public parameterless constructor to satisfy 'new()' constraint for type parameter '%.*s' of method '%.*s' |
| E2027 | E | type '%s' does not satisfy constraint '%s' for type parameter '%.*s' of method '%.*s' |
| E2028 | E | '%.*s.%.*s' takes at least %d argument%s, but %d given |
| E2029 | E | no overload of '%.*s.%.*s' takes %d argument%s |
| E2030 | E | '%.*s.%.*s' takes %d argument%s, but %d given |
| E2031 | E | '%.*s.%.*s' takes %d to %d arguments, but %d given |
| E2032 | E | cannot convert 'null' to '%s' in argument %d of '%s.%.*s': no implicit conversion |
| E2033 | E | cannot convert '%s' to '%s' in argument %d of '%s.%.*s': no implicit conversion |
| E2034 | E | cannot use a 'void' value in argument %d of '%.*s': a void call has no result |
| E2035 | E | cannot convert '%s' to '%s' in argument %d of '%.*s': no implicit conversion |
| E2036 | E | cannot use a 'void' value in argument %d of '%s' constructor: a void call has no result |
| E2037 | E | cannot convert '%s' to '%s' in argument %d of '%s' constructor: no implicit conversion |
| E2038 | E | no overload of constructor '%s' matches the given argument types |
| E2039 | E | '%.*s' is a method, not a value; call it as '%.*s()' |
| E2040 | E | cannot concatenate 'string' and '%s' -- convert the operand explicitly (e.g. call .ToStr()/read the field) instead of concatenating the reference |
| E2041 | E | cannot apply operator to 'decimal' and '%s' -- convert explicitly (e.g. Decimal.FromDouble) |
| E2042 | E | delegates are single-cast: '+='/'-=' combination is not supported -- assign directly (`d = h`) or subscribe on a multicast event type (`UiEvent`, `e += h`) |
| E2043 | E | cannot apply operator to '%s' and '%s' |
| E2044 | E | cannot compare '%s' and '%s' -- call .Get() on the binding to compare the bound value |
| E2045 | E | cannot compare '%s' and '%s' |
| E2046 | E | cannot compare '%s' and '%s' with a relational operator: no implicit numeric conversion |
| E2047 | E | cannot apply logical operator to '%s' and '%s': both operands must be bool |
| E2048 | E | cannot apply '?' '?' to '%s' and '%s' |
| E2049 | E | cannot apply unary '!' to '%s': the operand must be a bool |
| E2050 | E | nameof requires a single identifier or member access |
| E2051 | E | cannot use a 'void' value in argument %d: a void call has no result |
| E2052 | E | cannot interpolate '%s' -- convert the operand explicitly instead of formatting the reference |
| E2053 | E | '%.*s' indexer takes %d index%s, but %d given |
| E2054 | E | no '%.*s' indexer takes an index of type '%.*s' |
| E2055 | E | rank-%d array indexed with %d indices |
| E2056 | E | no '%.*s' indexer accepts this assignment |
| E2057 | E | cannot instantiate a type parameter '%s'（checker 拦无 `new()` 约束写法；B-ID163② 起受约束但处于擦除体（类型实参未定）的 `new T()` 在 irgen 兜底处同号响亮硬失败 exit 70——`emit_erased_new_hard_fail`，单态化路径不受影响） |
| E2058 | E | cannot instantiate abstract class '%s' |
| E2059 | E | an array creation with an initializer requires constant dimensions |
| E2060 | E | array initializer has %d element%s but the dimensions describe %lld |
| E2061 | E | '%s' has no member '%.*s' |
| E2062 | E | type '%s' has no Add method for a collection initializer |
| E2063 | E | cannot apply '?:' operator to operands of type '%s' and '%s': neither converts to the other and they share no common type |
| W2064 | W | unreachable switch arm: previous discard arm '_' matches all remaining values |
| E2065 | E | duplicate pattern in switch expression |
| E2066 | E | duplicate discard arm '_' in switch expression |
| W2067 | W | switch expression does not handle enum member '%.*s' of '%.*s'; add missing case or '_' discard arm |
| E2068 | E | 'with' requires a record (class/struct) receiver, not '%s' |
| E2069 | E | '%s' has no field '%.*s' for 'with' |
| E2070 | E | cannot convert '%s' to 'object': value types cannot be boxed (Zan has no boxing facility) |
| E2071 | E | cannot convert '%s' to '%s': no such conversion |
| W2072 | W | returned closure captures 'this' and escapes method scope; ensure the caller does not retain it indefinitely to prevent ARC memory leaks |
| E2073 | E | assignment used as a condition (did you mean '=='? assignment (=) has no boolean value |
| W2074 | W | condition should be bool, got '%s' |
| W2075 | W | switch expression has non-switchable type '%s' |
| W2076 | W | unreachable switch case: previous default/catch-all case matches all remaining values |
| E2077 | E | duplicate case label in switch statement |
| E2078 | E | duplicate default label in switch statement |
| W2079 | W | switch statement does not handle enum member '%.*s' of '%.*s'; add missing case or default label |
| W2080 | W | switch statement on bool does not handle 'true' case; add missing case or default label |
| W2081 | W | switch statement on bool does not handle 'false' case; add missing case or default label |
| E2082 | E | cannot access member '%.*s' on 'null'; null reference dereference faults at runtime |
| E2083 | E | '%.*s' can return null; accessing '%.*s' on its result faults at runtime -- use '?.', or store it and check for null first |
| E2084 | E | type '%.*s.%.*s' %s '%.*s' |
| E2085 | E | '%.*s' %s '%.*s' |
| E2086 | E | enum type '%.*s' has no member '%.*s' |
| E2087 | E | cannot access member '%.*s' directly on nullable type '%s'; access via '.Value' or check '.HasValue' first |
| E2088 | E | '%.*s' is a static field of '%.*s'; qualify it with the type name ('%.*s.%.*s'), not an instance |
| E2089 | E | type '%s' has no member '%.*s' |
| E2090 | E | type '%s' has no method '%.*s' |
| E2091 | E | struct '%.*s' exceeds maximum nesting depth |
| E2092 | E | struct member '%.*s' of type '%.*s' causes a cycle in the struct layout (recursive struct has infinite size) |
| E2093 | E | non-abstract class '%.*s' does not implement abstract method '%.*s' inherited from '%.*s' |
| E2094 | E | an abstract method cannot be static: '%.*s' |
| E2095 | E | an abstract method cannot be async: '%.*s' |
| E2096 | E | class '%.*s' declares an abstract method and must be declared 'abstract' |
| W2097 | W | '%.*s' is declared 'virtual' but hides an inherited virtual with the same name and arity; calls through base-class references will run the base implementation -- use 'override' to replace it |
| E2098 | E | use of unassigned local variable '%.*s' |
| E2099 | E | the out parameter '%.*s' must be assigned before control leaves the method |
| E2100 | E | no parameter named '%.*s' |
| E2101 | E | parameter '%.*s' is already assigned |
| E2102 | E | named arguments must bind to the leading parameters in order |
| E2103 | E | no overload of '%.*s.%.*s' matches argument type(s) |
| E2104 | E | expression is nested too deeply to type (inference recursed %d levels); split it into statements |
| E2105 | E | cannot convert '%s' to '%s' in %s: a value struct and a primitive are unrelated types |
| E2106 | E | cannot convert '%s' to '%s' in %s: value types cannot be boxed into a reference type |
| E2107 | E | cannot convert '%s' to '%s' in %s: a reference type cannot be converted to a value type |
| E2108 | E | cannot convert '%s' to '%s' in %s: generic type arguments are invariant and must match exactly |
| E2109 | E | possible null reference dereference: '%.*s' is a nullable type '%s'; access via '?.' or assert via '!' or check for null first |
| E2110 | E | type '%.*s' cannot be declared abstract with its kind or modifiers |
| W2111 | W | strong reference cycle between classes: %s; ARC cannot free objects linked this way -- mark '%.*s.%.*s' 'weak' |
| E2116 | E | async call '%.*s' used as a value without 'await': write 'await %.*s(...)' |
| E2151 | E | [ModuleInitializer] can only be applied to static parameterless void methods |

> E2022（窄化转换）为跨文件一号的首例：`checker.c` 与 `irgen_expr_core.c`
> 的同文案站点共享同号（规则 3——号键在消息语义上，不在文件或站点上）。

### 代码生成/后端（`src/compiler/` 代码生成单元，冻结 E/W 号段 3000–3999）

| 号  | 级 | 消息 |
|-----|----|------|
| E3000 | E | property getter requires a receiver |
| E3001 | E | property setter requires a receiver |
| E3002 | E | instance method '%.*s' cannot be used as a value here: no receiver is in scope |
| E3003 | E | use of undeclared identifier '%.*s' |
| E3004 | E | type '%s' does not define a unary '%s' operator overload |
| E3005 | E | unary '%s' operator overload of '%s' has no body to call |
| E3006 | E | cannot assign to readonly field '%.*s' outside a constructor of '%.*s' |
| E3007 | E | tuple assignment is not supported; use `var (a, b) = rhs` to declare the names |
| E3008 | E | cannot assign through this indexed expression |
| E3009 | E | '%.*s' has no member '%.*s' |
| E3010 | E | ++/-- requires a numeric operand |
| E3011 | E | cannot apply ++/-- to this expression |
| E3012 | E | Task.Result requires a Task<T> value |
| E3013 | E | type '%s' has no member '%.*s' |
| E3014 | E | instance method group '%.*s' cannot be used as a value |
| E3015 | E | cannot resolve member '%.*s' |
| E3016 | E | orderby key must be int, long, double or string |
| E3017 | E | join key types must match (int, long, double or string) |
| E3018 | E | group key must be int or string |
| E3019 | E | query expression has too many join clauses (max 15) |
| E3020 | E | cannot form a tuple here |
| E3021 | E | tuple element %d has no field in its struct type |
| E3022 | E | object initializer can only continue a call that returns a class instance |
| E3023 | E | anonymous object `new { ... }` is only valid inside a typed ORM query (GroupBy/ToList/ToAggregate) |
| E3024 | E | no constructor of '%.*s' accepts %d argument%s |
| E3025 | E | 'with' requires a record receiver with a synthesized clone |
| E3026 | E | await native extern calls are not supported on wasm32: the blocking runtime requires native worker threads |
| E3027 | E | await native extern calls are only supported inside an async method |
| E3028 | E | await native extern call has %d arguments; at most four scalar arguments are supported (prepare data before suspension and await a handle-only operation) |
| E3029 | E | await native extern call returns '%s', but only int, long, nint, or void can cross a suspension safely; return a scalar handle instead |
| E3030 | E | await native extern argument %d has type '%s'; only integer, nint, bool, and enum scalars are safe across suspension (prepare/bind managed data first, then await a handle-only operation) |
| E3031 | E | cannot lower await native extern call: external function is not available in the generated module |
| E3032 | E | 'await' requires an async lambda |
| E3033 | E | await Gate.Park is only supported inside an async method |
| E3034 | E | await Socket.%s is only supported inside an async method |
| E3035 | E | await Socket.RecvOv is only supported inside an async method |
| E3036 | E | await Socket.RecvToOv is only supported inside an async method |
| E3037 | E | await Socket.AcceptOv is only supported inside an async method |
| E3038 | E | await Socket.ResolveAsync is only supported inside an async method |
| E3039 | E | await Socket.ResolveSockAddr is only supported inside an async method |
| E3040 | E | cannot convert '%s' to 'object': value types cannot be boxed (Zan has no boxing facility) |
| E3041 | E | cannot use 'this' here: %s has no receiver binding |
| E3042 | E | cannot use 'base' here: %s has no receiver binding |
| E3043 | E | cannot capture a ref, out, readonly 'in' parameter, or 'ref'/'ref readonly' local in a lambda |
| E3044 | E | cannot capture parameter '%.*s' of type '%.*s': its runtime ownership is not representable yet |
| E3045 | E | cannot capture parameter '%.*s': unsupported value representation |
| E3046 | E | out of memory collecting the variables this lambda captures |
| E3047 | E | cannot convert %s method '%.*s' to %s delegate '%.*s' |
| E3048 | E | cannot convert '%s' to '%s' in argument: no matching constructor |
| E3049 | E | ref/out argument must be a variable, a field, or an element |
| E3050 | E | unresolved call '%.*s.%.*s': type '%.*s' has no method '%.*s' |
| E3051 | E | Math.%s requires an int or floating-point argument |
| E3052 | E | Task.Run delegate must be a parameterless void body (an Action); pass an async call for results |
| E3053 | E | Task.Run delegate must take no parameters |
| E3054 | E | Console.ErrorWriteLine takes a string: format the value with Convert.ToString first |
| E3055 | E | Math.%s requires numeric arguments |
| E3056 | E | Convert.ToDouble: cannot convert '%.*s' to a number -- pass a string or a numeric value |
| E3057 | E | %.*s.Parse requires a string argument |
| E3058 | E | %.*s.TryParse requires a string argument |
| E3059 | E | Convert.%.*s: cannot convert '%.*s' to a number -- pass a string or a numeric value |
| E3060 | E | Convert.ToString: cannot convert '%s' to a string -- call .ToString() on the value instead |
| E3061 | E | unsupported format specifier '%.*s' for numeric ToString() (supported: D, X, F, E, G, 0/# shapes) |
| E3062 | E | cannot call instance method '%.*s.%.*s' via the type name: call it on an instance |
| E3063 | E | type '%.*s.%.*s' has no member '%.*s' |
| E3064 | E | unresolved call '%.*s': '%.*s' is not a known variable, type, or namespace (is the class imported and registered in the stdlib map?) |
| E3065 | E | unresolved call '%.*s': type '%.*s' has no method '%.*s' |
| E3066 | E | '%s' has no member '%.*s' |
| E3067 | E | '%s.%.*s' is a property, not a method: drop the '()' |
| E3068 | E | this call could not be resolved to any callable (no method, delegate, operator or builtin matches) |
| E3069 | E | cannot capture pattern variable '%.*s' of type '%.*s': its runtime ownership is not representable yet |
| E3070 | E | cannot capture local '%.*s' of type '%.*s': its runtime ownership is not representable yet |
| E3071 | E | cannot capture local '%.*s': unsupported value representation |
| E3072 | E | cannot initialize an array from '%.*s': declare the variable as '%.*s' instead |
| E3073 | E | right-hand side of a deconstruction is not a tuple |
| E3074 | E | case label must be a compile-time constant in an integer switch |
| E3075 | E | internal: async handler id %d exceeds frame handler capacity %d |
| E3076 | E | too many nested try/finally blocks in one function body |
| E3077 | E | out of memory tracking nested catch handlers |
| E3078 | E | foreach: GetEnumerator() returning interface '%.*s' is not supported yet; return the concrete enumerator type so the loop can call MoveNext/Current directly |
| E3079 | E | foreach protocol enumerator missing an async frame slot |
| E3080 | E | too many nested lock/try-finally blocks in one function body |
| E3081 | E | duplicate label '%.*s' in this function |
| E3082 | E | goto '%.*s' jumps into a try/catch/finally or lock block; C# forbids jumping into one -- restructure with break/return |
| E3083 | E | goto '%.*s' leaves (or enters) a scope with owning locals; the abandoned references would leak -- restructure with break/return |
| E3084 | E | goto '%.*s' leaves %d finally/lock region(s) whose exits cannot be run -- restructure with break/return |
| E3085 | E | goto '%.*s' jumps into a finally body |
| E3086 | E | a rethrow (`throw;`) is only valid inside a catch block |
| E3088 | E | no matching %s constructor with %d argument(s) |
| E3089 | E | LLVM function compactor initialization failed: %s |
| E3090 | E | LLVM verification failed%s%s: %s |
| E3091 | E | failed to get target: %s |
| E3092 | E | failed to emit object file: %s |
| E3093 | E | explicit-layout type '%.*s' cannot have virtual methods |
| E3094 | E | field '%.*s' of explicit-layout type '%.*s' needs [FieldOffset(n)] |
| E3095 | E | [FieldOffset(%lu)] on '%.*s' is not %lu-byte aligned |
| E3096 | E | this value struct cannot be a collection element: the slot allocator cannot compute its layout; use a class instead |
| E3097 | E | LLVM function compaction failed: %s |
| E3098 | E | async: an expression with side effects is evaluated before an await in the same expression; assign it to a local first |
| E3099 | E | %s |
| E3100 | E | generic instantiation did not reach a fixed point within %d iterations; the type graph may be recursively dependent or too large. Also the [NoAlloc] contract (Stage0 and zanc2 `NoAllocChecker`): "%s is not allowed in a [NoAlloc] method" (`new` class/array, string concatenation/interpolation, escaping lambda), "[NoAlloc] method cannot call Console.%s" / "non-[NoAlloc] method '%s'" / "allocating stdlib method '%s'", and overrides/implementations of [NoAlloc] methods that drop [NoAlloc] |
| E3101 | E | out of memory recording obfuscated string literals (%d recorded) |
| E3102 | E | entry point 'Main' cannot be declared in a generic class -- move it to a non-generic type (C# parity) |
| E3103 | E | expression tree lambda: …（树 lambda 不可译形状 fail-closed——decimal 字面、不支持的运算符/方法、lambda 参数自身引用、外层变量捕获、非 `x.F` 直接成员访问、LIKE 实参非常量等；见历史 Stage0 C 前端 `irgen_expr_lambda.c`。树 lambda = 显式 `(ExprNode x) => …` / `(Expr&lt;T&gt; x) => …` 单参表达式体，在 irgen emit_lambda_typed 降级为 ExprNode 构造树，静默降级会把 ORM 谓词变成全表扫） |
| E3104 | E | cannot convert a lambda to an async delegate with an incompatible signature |
| E3105 | E | Binding.target is non-owning and cannot reference an owned temporary; keep the target in an owning local or field（显式 target 与自动 Binding 共用借用 ABI；赋值不 retain，也不释放旧借用，owner 必须活过 Get/Set；该 object 槽不提供 tracked weak 自动置 null） |
| E3106 | E | argument %d of '%.*s' must be passed with 'ref'/'out' (or mismatched 'in' modifier) |

### 互操作/运行时契约（冻结 E/W 号段 4000–4999）

| 号  | 级 | 消息 |
|-----|----|------|
| E4000 | E | call to extern '%s' passes a struct by value, which has no C ABI classification for target '%s' |
| E4001 | E | shared table %s width %lld is out of range: a width must be between 1 and %lld bytes |
| E4002 | E | sizeof: type '%s' has no fixed unmanaged size -- only value types (structs, primitives, enums) can be marshaled |

### 纯 Zan 编译器诊断码（`src/compiler/`）

Stage0 C 宿主的 E/W 号段是**冻结**的：历史 Stage0 C 侧 `diag_codes.h` 属冻结 C 归档，
重新生成需要 `ZAN_ALLOW_STAGE0_C=1` 放行，而放行只允许"自举致命维护"用。
纯 Zan 编译器因此走**自己的家族前缀**，号在**家族内**唯一：

| 家族 | 含义 | 归属 |
|------|------|------|
| `E` / `W` | C 宿主各段（段号约定见上） | Stage0 C 宿主（冻结号段） |
| `L` | 词法 | 纯 Zan 编译器 |
| `P` | 语法 | 纯 Zan 编译器 |
| `S` | 名字/绑定/类型 | 纯 Zan 编译器 |
| `M` | MIR 校验 | 纯 Zan 编译器 |
| `C` | 代码生成 | 纯 Zan 编译器 |
| `D` | 驱动 | 纯 Zan 编译器 |
| `K` | 链接 | 纯 Zan 编译器 |
| `A` | AI 规范门（`--strict-ai`） | 纯 Zan 编译器 |
| `W2` | 纯 Zan 侧告警（流安全 / 弧环） | 纯 Zan 编译器 |

纯 Zan 侧唯一复用 C 宿主号的是 `W2111`（强引用环：两代语义一致，纯 Zan 侧把它推广到
N 节点互引，报文为 "mutual strong-reference cycle detected"）；纯 Zan 侧的
"容器中介父子强引用环"另编 `W2209`——**同一号在两代里必须只有一个含义**。

`Z0000` 不是诊断码：它是 JSON 渲染器在诊断**没有编号**时填的占位 `ruleId`。
登记在此只为避免被当成未登记码，生成器与门禁都按名排除它。


| 号 | 级 | 消息 |
|----|----|------|
| A9001 | E | forbidden '__' prefix identifier |
| A9002 | E | source file exceeds the maximum line count |
| A9003 | E | method/constructor/operator exceeds the maximum line count |
| A9004 | E | multiple public types in one file (one file = one public type) |
| A9005 | E | public type or public method must use PascalCase |
| A9006 | E | unused using directive |
| A9007 | E | control-flow nesting depth exceeds 4 levels (use guard clauses / early return) |
| A9008 | E | top-level public type name does not match filename (--strict-ai) |
| A9009 | E | unused local variable (--strict-ai) |
| A9010 | E | unreachable statement after return/throw/break/continue (--strict-ai) |
| A9011 | E | unused private method (--strict-ai) |
| A9012 | E | string-concatenated SQL query or hand-built JSON HTTP response (--strict-ai) |
| C0001 | E | MIR module is null |
| C0002 | E | no codegen output path specified |
| C0003 | E | failed to load LLVM-C library |
| C0004 | E | failed to create LLVM TargetMachine |
| C0005 | E | LLVM module verification failed |
| C0006 | E | LLVM optimization pass pipeline failed |
| C0007 | E | failed to emit object file |
| C0008 | E | failed to write LLVM bitcode file |
| C0012 | E | target CPU profile does not support hardware intrinsic |
| C0020 | E | invalid or missing --embed resource path |
| C0099 | E | internal codegen error |
| D0001 | E | input file or pattern not found |
| D0002 | W | a requested standard library namespace could not be resolved |
| D0003 | W | no .zan files found in directory |
| D0004 | W | search root or package directory does not exist |
| D0005 | E | invalid target specification |
| D0006 | E | --cpu-profile target restriction |
| D0007 | E | unresolved imported namespace(s) |
| D0010 | E | package generator staging failed |
| D0011 | E | package generator could not be located or run |
| D0012 | E | package generator blocked by policy (`ZAN_DISABLE_GENERATORS`, unsafe tool name, or not in `ZAN_ALLOWED_GENERATORS`) |
| D0013 | E | package or protected `.zmod` license verification failed |
| D0020 | W | `--runtime-from-source`: runtime sources not found; the prebuilt runtime is linked |
| D0021 | W | `--runtime-from-source`: a global program type shadows a name the runtime sources use; the prebuilt runtime is linked |
| K0001 | E | native linking failed |
| K0002 | E | mobile or WASM platform packaging failed (`--emit-apk` / `--emit-ipa` / `--emit-hap` / `--wasm-platform`: shell assets, manifest patch, remote asset staging, zip, signing) |
| K0003 | W | packaging produced an artifact with deployment caveats (`--emit-hap` unsigned or missing `ets/modules.abc`; `--wasm-platform` missing `brotli` compression, mini-program > 2 MB / mini-game > 4 MB main package limit, or `--remote-asset` without `--cdn-base`) |
| K0004 | W | a custom or default Windows executable icon could not be embedded |
| K0005 | E | an explicitly requested or project-discovered app icon could not be embedded |
| L0001 | E | unterminated block comment |
| L0002 | E | unterminated literal or escape sequence |
| L0003 | E | invalid escape sequence |
| L0004 | E | invalid exponent in numeric literal |
| L0005 | E | expected digits after numeric radix prefix |
| L0009 | E | unexpected character |
| L0010 | E | unterminated #if preprocessor directive |
| L0011 | E | #elif without matching #if |
| L0012 | E | #elif after #else |
| L0013 | E | #else without matching #if |
| L0014 | E | duplicate #else directive |
| L0015 | E | #endif without matching #if |
| M0001 | E | MIR instruction destination local out of bounds in the basic block |
| M0002 | E | MIR instruction source local out of bounds in the basic block |
| M0003 | E | unreachable basic block |
| M0004 | E | branch target block out of bounds in the basic block |
| M0005 | E | branch condition local out of bounds in the basic block |
| M0006 | E | switch case slice out of bounds in the basic block |
| M0007 | E | MIR Phi instruction must precede non-Phi instructions in the basic block |
| M0008 | E | MIR direct Call/Invoke funcId or MakeClosure closureId out of bounds in the basic block |
| M0009 | E | MIR Phi predecessor block has no outgoing CFG edge to the basic block |
| P0001 | E | expected |
| P0002 | E | expected identifier |
| P0003 | E | expected type declaration after modifiers |
| P0004 | E | expected '>' to close type parameter list |
| P0005 | E | expected 'base' or 'this' in constructor initializer |
| P0006 | E | expected 'get', 'set', or 'init' in property accessor list |
| P0007 | E | expected '>' to close generic type arguments |
| P0010 | E | expected 'case' or 'default' in switch body |
| P0020 | E | unexpected token |
| P0021 | E | expected end of interpolated string expression |
| P0046 | E | expression nesting depth limit exceeded |
| S0001 | E | duplicate type/enum/delegate declaration |
| S0002 | E | circular inheritance detected |
| S0003 | E | circular struct layout involving |
| S0004 | E | class cannot inherit from more than one base class |
| S0005 | E | cannot inherit from sealed class |
| S0006 | E | struct cannot inherit from a class |
| S0007 | E | interface cannot inherit from a class |
| S0008 | E | enum underlying type must be an integer type |
| S0010 | E | unknown type |
| S0100 | W | property getter does not return a value on all code paths |
| S0101 | E | undeclared identifier |
| S0102 | E | undeclared or duplicated local variable/parameter |
| S0103 | E | implicitly typed variable |
| S0104 | E | cannot infer type of variable |
| S0105 | E | cannot access instance member |
| S0106 | E | 'this'/'base' is not valid in this context |
| S0107 | E | type mismatch |
| S0108 | E | type has no such member |
| S0110 | E | type mismatch in assignment, argument, initializer or operator result |
| S0111 | E | accessor or return type mismatch |
| S0112 | E | condition must have type 'bool' |
| S0113 | E | switch case label type does not match switch expression |
| S0114 | E | call site does not match any overload (wrong arity or argument types) |
| S0115 | E | value of type is not valid in this context |
| S0116 | E | operand type is not valid for this operator |
| S0117 | E | incompatible ternary branch types |
| S0118 | E | index must be an integer type |
| S0119 | E | cannot instantiate abstract type or interface |
| S0120 | E | 'break' statement is only valid inside a loop or switch |
| S0121 | E | 'continue' statement is only valid inside a loop |
| S0122 | E | thrown expression must be a reference type |
| S0123 | E | 'lock' target must be a reference type |
| S0124 | E | cannot cast from this type |
| S0125 | E | 'as' operator requires a reference or nullable type |
| S0127 | E | cannot infer type of lambda parameter |
| S0130 | E | the out parameter '%s' must be assigned before control leaves the method |
| S0131 | E | 普通 `lock` 内不能 `await`，异步方法中也不能在锁内使用会挂起的 `Task.Wait()`、`Result` 或 `Result()`。将等待移出锁或改用 `AsyncLock`。 |
| S0132 | E | deterministic mode violation in [Deterministic] context (non-deterministic time/IO/threading/GUI/unseeded-random/platform-libm call or unmarked cross-boundary call) |
| S0133 | E | undeclared capability '%s' or missing entry `capabilities` declaration under --publish/--check-capabilities (derived capabilities must be declared in the owning manifest or the entry project manifest) |
| S0134 | W | dynamic string passed where a context-aware safe interpolation handler (SqlInterpolation / HtmlInterpolation / ArgvInterpolation) overload exists |
| S0135 | E | dynamic string passed where a context-aware safe interpolation handler (SqlInterpolation / HtmlInterpolation / ArgvInterpolation) overload exists (--publish) |
| S0136 | W | A constant command passed to `Process.Run(string)`, `Capture(string)` or `RunCapture(string)` selects a deprecated shell overload. Pass separate arguments to `RunSafe` or `CaptureSafe`. |
| S0201 | W | use of possibly unassigned local variable |
| S0202 | W | dereference of a possibly null value |
| S0203 | W | possible null reference assignment to non-nullable variable（类型检查器：局部初始化；zanc2 `NullFlowChecker`，仅用户代码：`T?` 值流入非空参数/返回值/字段/属性/赋值目标与初始化器，消息形如 "possibly null value flows into non-nullable parameter 'x' of 'M'"） |
| S0204 | W | array index is provably out of bounds |
| S0205 | E | array index is provably out of bounds (--strict-bounds) |
| W2201 | W | use of a potentially uninitialized local variable |
| W2202 | W | definite null dereference |
| W2203 | W | locally created IDisposable resource is not disposed on all exit paths and does not transfer ownership |
| W2204 | W | heap allocation or loop-interior ARC retain/release traffic inside a [FrameHot] method |
| W2205 | W | non-exhaustive switch on enum/ADT/bool type; missing variant(s) without a catch-all arm |
| W2209 | W | collection strong-reference cycle through a container edge; mark the container edge weak |
| W2210 | W | S16 跨线程共享（zanc2 `SendableChecker`，仅检查用户代码）：交给其他线程的值不是 Sendable——`Thread.Start`/`Task.Run`/`Task.Spawn`/`TaskScheduler.RunSafe`/`TaskScheduler.StartBackground` 的 lambda 捕获（含隐式 `this`）、实例方法组接收者，或 `Channel.Write/TryWrite`、`BlockingQueue.Enqueue/EnqueueFor`、`ConcurrentQueue.Enqueue` 的载荷；以及被捕获后在线程体内或交接之后（含跨迭代的循环变量）仍被写的局部变量（数据竞争）。Sendable = 值类型/字符串/枚举（字段递归 Sendable）、深度不可变类（全部实例字段 `readonly` 且 Sendable，所有子类同样）、或标 `[ThreadSafe]` 的类型；数组、`object`、未标注接口不是。fix-it：交接前克隆、改成深度不可变、或标 `[ThreadSafe]` 并内部加锁。`--strict-sendable` 下改发 E3107 |
| W2211 | W | S19 UI thread ownership violation (zanc2 `SendableChecker`): UI state or `[UiThread]` type accessed from a background `Thread.Start`/`Task.Run`/`Task.Spawn` delegate (`--strict-sendable` upgrades to E3109) |
| W2212 | W | 用户代码调用 `Int32/Int64/Single/Double/Boolean/DateTime.Parse(string)` 或 `new Guid(string)`，格式错误或整数溢出可能未被捕获。优先用 `TryParse` 并处理失败。检查直接调用链、同步委托参数、解析方法组、`await`、`Wait()` 和 `Result`，包括可追踪的局部任务、返回任务、任务参数、`WhenAll` 等待的集合成员及 `WhenAny` 等待的任务句柄。独立回调、未确认入口的路径保留告警。 |
| W2213 | W | 可证明整数除数或模数为零，或 `checked` 整数运算溢出。当前函数内有匹配且不重抛的处理器时，严格模式仍保留告警。 |
| W2214 | W | 用户代码直接丢弃任务或 `Task.Spawn` 句柄、将临时任务直接传给 `List<long>.Add`、局部任务或句柄在被覆盖前或作用域内未使用、仅查询完成状态、取消或释放，异常可能无人观察。使用 `await` 并处理失败，或明确交由任务管理者跟踪。 |
| W2215 | W | 抛出的字符串可能逃逸。`catch (Exception)` 无法捕获字符串，改抛异常对象或用 `catch (string)` / 无类型 `catch` 处理。 |
| W2216 | W | 用户代码显式抛出的类对象可能逃出 `Main` 或延后执行的回调。应在请求处理、事件回调或等待任务处捕获相应类型或其基类。 |
| W2217 | W | 循环体内对循环外字符串执行 `+=` 或 `s = s + ...` 会产生 `O(N²)` 临时字符串分配；改用 `StringBuilder` 并在循环外调用 `ToString()`。 |
| W2218 | W | `foreach` 遍历 `Dictionary.Keys` 会额外分配临时键列表；直接遍历字典（`foreach (var kv in dict)`）或配合 `TryGetValue` 避免副本分配。 |
| W2219 | W | 循环体内对同一字符串反复 `s = s.Substring(...)` 会产生 `O(N²)` 切片分配；改用下标游标并在循环结束后切片一次。 |
| W2220 | W | 方法、构造函数或运算符超过 500 行；应拆分为职责单一的小函数以降低维护复杂度。 |
| W2221 | W | 空 `catch` 块静默吞掉异常；请记录、恢复或重新抛出，避免隐藏故障（`--strict-catch` 升级为 E3115）。 |
| W2222 | W | 闭包捕获 `this` 并赋值回自身字段或属性，在 ARC 下形成强引用环（`--strict-cycles` 升级为 E3117）。 |
| W2223 | W | 用户命名空间之间存在循环依赖，破坏包内单向分层 DAG 与可裁剪性（`--strict-arch`/`--strict-ai` 升级为 E3118）。 |
| W2224 | W | 无保护的可变 `static` 字段引入隐藏全局状态与并发竞态；请改为 `const`/`readonly` 或用 `Locked<T>`/`Atomic*`/`[ThreadSafe]` 保护（`--strict-arch`/`--strict-ai` 升级为 E3119）。 |
| W2225 | W | 在 `async` 方法或 `[UiThreadOnly]` 上下文中直接调用同步阻塞 IO/休眠原语，会阻塞事件循环或 UI 线程（`--strict-sendable` 升级为 E3120）。 |
| W2226 | W | 隐式数值窄化转换可能截断高位或丢失小数精度；请使用显式强转或范围校验（`--strict-numeric` 升级为 E3121）。 |
| W2227 | W | 有符号与无符号整数直接混算或比较可能产生隐式回绕；请先显式统一符号类型（`--strict-numeric` 升级为 E3122）。 |
| W2228 | W | 对 `float`/`double` 直接使用 `==` 或 `!=` 比较可能因舍入误差失效；请使用 `Math.Abs(a - b) <= eps` 容差判定（`--strict-float-eq` 升级为 E3124）。 |
| W2229 | W | 源码中包含硬编码 `/tmp/`、本机绝对路径或疑似明文密钥/令牌字面量；请改用环境变量、配置注入或平台临时目录 API（`--strict-secrets` 升级为 E3125）。 |
| W2230 | W | 反射调用的目标类型未标注 `[Reflectable]`，在 `--publish` 闭世界裁剪后可能丢失元数据或方法表（`--strict-reflect` / `--strict-ai` 升级为 E3126）。 |
| W2231 | W | `--publish` 发布构建中检测到裸调试输出（`Console.WriteLine`/`Debug.Print`/`print`）或硬编码调试开关；请改用结构化日志或移除调试残留（`--strict-publish-debug` / `--strict-ai` 升级为 E3127）。 |
| W2232 | W | 在 `lock` 持锁作用域内直接调用同步阻塞 IO 或 `Thread.Sleep`，易引发死锁或线程饥饿；请将阻塞调用移出锁体（默认严格模式升级为 E3128）。 |
| W2233 | W | 向 `Process.Start`/`Run`/`Capture` 传入动态拼接的命令或 shell 串，存在命令注入风险；请改用参数数组重载（默认严格模式升级为 E3129）。 |
| W2234 | W | 向 `File.*` 传入动态拼接的路径且方法内缺少 `Path.GetFullPath`/根目录前缀或 `..` 校验，存在路径穿越风险（`--publish` / `--strict-ai` 升级为 E3130）。 |
| W2235 | W | 检测到不安全的加密/哈希（`MD5`/`SHA1` 用于密码/签名）、弱随机源（`Random` 用于 token/密钥）、禁用 TLS 校验或硬编码非本机明文 `http://` URL（默认或 `--publish` 下升级为 E3131）。 |
| W2236 | W | 局部 `NativeMemory.Alloc` 未配对 `Free` 且未逃逸返回，或局部栈/缓冲指针跨 `await` 传入 FFI（默认严格模式升级为 E3132）。 |
| W2237 | W | 使用未经上限校验的外部/流/参数长度直接分配数组 `new T[len]`，存在 OOM/DoS 风险；请先用 `Math.Clamp`/`Math.Min` 或上限判断约束长度（`--publish` / `--strict-ai` 升级为 E3133）。 |
| W2238 | W | 命名含 `password`/`secret`/`token`/`apikey`/`authorization` 的敏感变量直接输出到日志、控制台或异常消息（默认严格模式升级为 E3134）。 |
| W2239 | W | 循环体内存在隐性 `O(N²)` 或重复开销（`List.Contains`/`IndexOf`/`RemoveAt(0)`、`new Regex(...)` 重复编译、同一 `Dictionary` 连续 `ContainsKey` + 索引查找）；建议改用 `HashSet`/`Queue`、外提正则或使用 `TryGetValue`。 |
| W2240 | W | 体积超过 64 字节的大 `struct` 按值传参、返回或在 `foreach` 中拷贝；建议改用 `in`/`ref`/`ref readonly` 避免大块按值复制。 |
| W2241 | W | `async` 方法体内无 `await`（或仅单句尾调用 `return await ...` 可直接透传 `Task`），白白分配异步状态机。 |
| W2242 | W | 自定义 `struct` 用作 `Dictionary<K,V>` 或 `HashSet<T>` 键类型但未实现 `IEquatable<T>` 且未重写 `GetHashCode`，查找时可能触发装箱或默认反射比较。 |
| W2243 | W | 循环体内重复分配未逃逸的临时缓冲区/集合（`new byte[...]`/`new List<T>()`）或链式字符串转换（`.Trim().ToLower().Split(...)`）；建议在循环外复用缓冲区。 |
| W2244 | W | `static` 集合字段（`Dictionary`/`List`/`HashSet`）在全编译单元中只增不删（有写入但无 `Remove`/`Clear`），长生命周期进程中可能导致内存持续增长。 |
| W2245 | W | 在循环内使用 `stackalloc`（降级模式）或在循环外执行超过 64 KB 的大块常量 `stackalloc`，存在栈溢出风险；请将 `stackalloc` 提到循环外或改用堆/池化缓冲。 |
| W2246 | W | 循环体内存在值类型向 `object`/接口的隐式装箱，每次迭代都会产生堆分配（无需标注 `[NoAlloc]` 全局默认检查）；建议改用泛型约束或具体值类型避免装箱。 |
| W2247 | W | 实例方法或构造函数向外部对象或 `static` 事件订阅了捕获 `this` 的委托（`+=`），但所属类内未找到对应的取消订阅（`-=`），在 ARC 下可能导致对象长期滞留泄漏。 |
| W2248 | W | `foreach` 遍历 `Dictionary.Values` 会分配临时快照列表；建议直接遍历字典并通过键索引或 `TryGetValue` 读取值。 |
| W2249 | W | 循环体内调用 `ToLower()`/`ToUpper()` 后直接用于字符串比较（`==`/`!=`/`.Equals`/`.StartsWith`/`.EndsWith`/`.Contains`），每次迭代都会分配新字符串；建议在循环外归一化或改用 `StringComparison` 忽略大小写比较。 |
| W2250 | W | `async` 方法内直接调用阻塞的 `.Result` 或 `.Wait()`，易导致线程池饥饿或同步上下文死锁；建议改用 `await`。 |
| W2251 | W | `foreach` 直接遍历 `.ToList()` / `.ToArray()` 会为一次性迭代额外分配临时快照集合；若遍历体不修改源集合，建议直接遍历原序列。 |
| W2252 | W | 循环体内调用 `StringBuilder.Append`/`AppendLine` 并传入字符串 `+` 拼接表达式，每次迭代都会额外分配临时字符串再拷贝入缓冲；建议拆分为多次 `Append` 调用。 |
| W2253 | W | 循环体内调用 `Substring(...)` 后直接用于 `==`/`!=` 字符串比较，每次迭代都会分配临时子串；建议改为按索引字符比较或无分配切片/前缀匹配。 |
| W2254 | W | 循环体内调用 `StringBuilder.Append(s.Substring(...))`，每次迭代都会额外分配临时子串再拷贝入缓冲；建议改用 `Append(s, startIndex, length)` 原地切片追加。 |
| W2255 | W | 循环体内调用 `StartsWith`/`EndsWith`/`Contains`/`IndexOf`/`LastIndexOf`/`Split`/`StringBuilder.Append` 或双参 `Replace` 并传入单字符字符串字面量（如 `"a"`）；建议改用 `char` 重载（如 `'a'`）以走单字节快路径。 |
| W2256 | W | 循环体内调用 `StringBuilder.Append(Convert.ToString(x))` 或 `StringBuilder.Append(x.ToString())`（`x` 为数值/布尔/字符等基本类型），会额外分配临时字符串；建议直接调用 `sb.Append(x)` 原地格式化。 |
| W2257 | W | 循环体内将字符串与空字面量 `""` 做 `==`/`!=` 比较；非空字符串建议改用 `.Length == 0` / `.Length > 0`，可空字符串建议改用 `string.IsNullOrEmpty(s)`。 |
| W2258 | W | 调用 `Trim()`/`TrimStart()`/`TrimEnd()` 仅用于判空（`.Length == 0` / `.Length != 0` / `.Length > 0` 或 `== ""` / `!= ""`），会额外分配临时子串；建议改用 `string.IsNullOrWhiteSpace(s)` / `!string.IsNullOrWhiteSpace(s)`。 |
| E3107 | E | W2210 在严格模式（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-sendable` 关闭）下的错误形态：非 Sendable 值跨线程共享 / 被捕获变量交接后仍被写 |
| E3108 | E | 严格空值检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-null` 关闭）在用户代码中拒绝可能为空的引用流入非空目标或被解引用。局部变量和可空参数在 `if` 合流后须在每条可达路径上均非空。支持 `if (x == null) { x = new T(); }`，分支内重新置空或传给可写 `ref` / `out` 后需再次判空。关闭时分别报 S0203、S0202。`stdlib` 与 `packages` 中未标注的参数、字段、属性按 oblivious 处理。 |
| E3109 | E | W2211 under strict sendable checking (default on; disable via `--strictness learn` or `--no-strict-sendable`): UI thread ownership violation from a background thread |
| E3110 | E | 严格解析检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-parse` 关闭）下，W2212 中存在异常可传到 `Main` 的静态调用路径。 |
| E3111 | E | 严格算术检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-arithmetic` 关闭）下，当前函数内不能确认有处理器接住已知的 `DivideByZeroException` 或 `OverflowException`。仅有清理、类型不匹配、过滤条件可能拒绝或重抛后未再捕获时均报错。 |
| E3112 | E | 严格字符串抛出检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-string-throws` 关闭）下，字符串异常可沿静态调用路径（含可追踪的返回任务、任务参数、`WhenAll` 等待的集合成员及 `WhenAny` 等待的任务句柄）传到 `Main`。关闭时为 W2215。 |
| E3113 | E | 严格异常逃逸检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-throws` 关闭）下，显式抛出的类对象存在通往 `Main` 的未处理调用路径。仅能追踪到回调等未知入口时仍为 W2216。 |
| E3114 | E | 严格任务观察检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-tasks` 关闭）下，W2214 所列的丢弃任务、未观察任务和临时句柄风险阻止编译。关闭时保留告警 W2214。 |
| E3115 | E | 严格异常捕获检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-catch` 关闭）下，空 `catch` 块阻止编译。关闭时保留告警 W2221。 |
| E3116 | E | 严格资源释放检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-disposable` 关闭）下，局部创建的 `IDisposable` 未在全部退出路径释放且未转移所有权时阻止编译。关闭时保留告警 W2203。 |
| E3117 | E | 严格 ARC 引用环检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-cycles` 关闭）下，闭包捕获 `this` 并写回自身字段/属性阻止编译。关闭时保留告警 W2222。 |
| E3118 | E | 严格架构边界检查（`--strict-arch` 或 `--strict-ai` 启用）下，用户命名空间循环依赖阻止编译。关闭时保留告警 W2223。 |
| E3119 | E | 严格架构边界检查（`--strict-arch` 或 `--strict-ai` 启用）下，无保护的可变 `static` 字段阻止编译。关闭时保留告警 W2224。 |
| E3120 | E | 严格并发安全检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-sendable` 关闭）下，在 `async` 或 `[UiThreadOnly]` 上下文中直接调用同步阻塞 IO/休眠原语阻止编译。关闭时保留告警 W2225。 |
| E3121 | E | 严格数值安全检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-numeric` 关闭）下，隐式数值窄化转换阻止编译。关闭时保留告警 W2226。 |
| E3122 | E | 严格数值安全检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-numeric` 关闭）下，有符号与无符号整数直接混算或比较阻止编译。关闭时保留告警 W2227。 |
| E3123 | E | 严格枚举穷举检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-switch` 关闭）下，非穷举 `enum`/`ADT`/`bool` `switch` 阻止编译。关闭时保留告警 W2205。 |
| E3124 | E | 严格浮点比较检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-float-eq` 关闭）下，对 `float`/`double` 直接执行 `==`/`!=` 阻止编译。关闭时保留告警 W2228。 |
| E3125 | E | 严格路径与密钥检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-secrets` 关闭）下，硬编码 `/tmp/`、本机绝对路径或疑似明文密钥阻止编译。关闭时保留告警 W2229。 |
| E3126 | E | 严格闭世界反射裁剪检查（`--strict-reflect` 或 `--strict-ai` 启用）下，反射调用的目标类型未标注 `[Reflectable]` 阻止编译。关闭时保留告警 W2230。 |
| E3127 | E | 严格发布调试残留检查（`--publish` 下对 `Debug.Print`/调试开关默认启用，对 `Console.Write*` 在 `--strict-publish-debug` 或 `--strict-ai` 下启用）下，阻止发布构建携带调试残留。关闭时保留告警 W2231。 |
| E3128 | E | 严格锁安全检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-sendable` 关闭）下，在 `lock` 持锁作用域内直接调用同步阻塞 IO 或 `Thread.Sleep` 阻止编译。关闭时保留告警 W2232。 |
| E3129 | E | 严格命令注入检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-secrets` 关闭）下，向 `Process.Start`/`Run`/`Capture` 传入动态拼接命令串阻止编译。关闭时保留告警 W2233。 |
| E3130 | E | 严格路径穿越检查（`--publish` 或 `--strict-ai` 启用）下，向 `File.*` 传入未经规范化/根目录边界校验的动态拼接路径阻止编译。普通开发模式下为告警 W2234。 |
| E3131 | E | 严格加密与传输安全检查（默认对弱加密/弱随机/禁用 TLS 校验启用，对非本机明文 `http://` 在 `--publish` 下启用）下阻止编译。降级时保留告警 W2235。 |
| E3132 | E | 严格非托管内存与 FFI 生命周期检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-disposable` 关闭）下，未配对释放的局部 `NativeMemory.Alloc` 或跨 `await` 传入 FFI 的局部缓冲指针阻止编译。关闭时保留告警 W2236。 |
| E3133 | E | 严格防 OOM 分配检查（`--publish` 或 `--strict-ai` 启用）下，使用未经上限约束的外部/流/参数长度直接分配数组阻止编译。普通开发模式下为告警 W2237。 |
| E3134 | E | 严格敏感信息防泄漏检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-secrets` 关闭）下，将敏感变量直接输出至日志、控制台或异常消息阻止编译。关闭时保留告警 W2238。 |
| E3135 | E | 严格栈分配安全检查（默认与 `--publish`/`--release` 启用，`--strictness learn` 或 `--no-strict-disposable` 关闭）下，禁止在循环体内使用 `stackalloc`（栈帧直到函数返回才回收，极易栈溢出）。关闭时保留告警 W2245。 |
| G0001 | E | `[HtmlView]` 视图引用的外部样式表文件不存在。 |
| G0002 | E | `[HtmlView]` 视图中出现重复的元素 `id` 属性。 |
| G0003 | W | `[HtmlView]` 视图中出现不受支持的 HTML 标签或类名（编译期已忽略）。 |
| G0004 | E | `[HtmlView]` 视图事件属性绑定的处理方法在目标类中未找到。 |
| G0005 | E | `[HtmlView]` 视图数据绑定属性指向的字段或属性在目标类中未找到。 |

### 编译期静态越界诊断为什么是两个号（S0204 / S0205）

`S0204`（W）与 `S0205`（E）是**同一条语义**（编译期可证明的数组下标越界）在**两种
模式**下的两个编号，而不是两条语义：

- 普通构建默认或显式 `--no-strict-bounds`：发 `S0204`，**告警**——编译照常产出二进制，
  程序里的运行期边界检查仍然保留。
- `--strict-bounds` 模式（`--publish` / `--release` 默认）：发 `S0205`，**错误**——编译直接失败。

分成两个号而不是"一个号 + 升级严重性"（C 宿主 `-Werror` 的做法），是为了让编号
登记表 `DiagCodes.IsWarningCode` / `IsErrorCode` 与实际发出的严重性**永远一致**：
`S0204` 永远是告警码，`S0205` 永远是错误码，工具（LSP / 编辑器 / CI）按编号
分流时不需要知道当前编译开了哪个模式。
