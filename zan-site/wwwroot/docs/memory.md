# Memory and resource lifetimes

Reviewed **2026-12-09**. Check the installed compiler and runtime when interpreting diagnostics.

## Three lifetime questions

| Question | What to check |
| --- | --- |
| When is managed storage reclaimed? | Strong references to classes, arrays, strings, closures, ADTs and tuples |
| When is an external resource closed? | `Dispose`, `Close` or a `using` scope for files, sockets, connections and handles |
| Is this access still valid? | Ownership, synchronization and lifetime of weak references, views, addresses and callbacks |

A nonzero address does not establish validity. Reclaiming an object does not replace timely handle cleanup.

## ARC and compiler optimizations

The compiler inserts retains and releases as references are stored, passed and dropped. Releasing the last strong reference reclaims storage and releases owned fields. MIR borrow and escape analysis eliminate redundant operations. The compiler can inline common count checks and merge identical destructors.

Object pages use eight-byte granularity. Short strings use compact 12-byte headers and dedicated pages. `NoAllocChecker` checks sensitive paths for heap allocations, and `ArcCycleChecker` warns about common strong cycles.

## Copies and shared references

Assigning a list does not clone it. Both variables see changes to the shared object:

```zan-fragment
List<int> first = new List<int>();
first.Add(1);
List<int> second = first;
second.Add(2);
Console.WriteLine(first.Count); // 2
```

Strings are immutable. Length and indexing operate on UTF-8 bytes, not user-perceived characters.

## Struct fields and container slots

Pure numeric structs need no ARC operations. Copying a struct retains its reference fields. Changing `copy.X` after `Point copy = items[i]` changes the copy. Writing `items[i].X = 42` changes the original slot. Two slots can hold independent struct values that reference the same nested object.

## Null references and nullable values

References can be `null`. The checker rejects unsafe access chains in some cases; the runtime guards null receivers and can raise `NullReferenceException` in `try`. Use checks, `?.` and `??`. Nullable values such as `int?` carry a presence flag. Check `HasValue` before reading `Value`.

## Strong cycles and weak references

Two objects that own one another may never reach zero. Give the relationship one clear ownership direction and use `weak` for the back edge:

```zan-fragment
class Node {
    public int Tag;
    public weak Node Parent;
}
```

A weak edge does not keep its target alive. Read it into a local strong reference and check for null before use.

## Closures and events

A publisher can retain a callback that captures its owner. If the owner retains the publisher, the relationship forms a cycle. Unsubscribe when the relationship ends, avoid unnecessary captures and use a weak back edge where appropriate.

## Leak and cycle diagnostics

Debug builds with `-g` normally enable `--check-leaks` and `--arc-guard`. Trial deletion at exit separates reachable objects from orphan cycles. Follow field names, list indices, dictionary keys or values, and closure capture boxes in each reported chain.

- A report such as `cycle: Node.Next -> List<Node>[0] -> Node` identifies the ownership edges to inspect.
- Set `ZAN_ARC_TRACE=1` with leak checks for allocation, retain and release events with addresses and counts.
- ARC quarantine holds freed blocks to expose early or repeated releases. Publishing keeps lighter over-release checks.

## Resource cleanup with using

Zan rejects user destructors such as `~Type()` with E1016. Close resources through `Dispose()` or `Close()` and use a deterministic scope:

```zan-fragment
class Resource : IDisposable {
    public void Dispose() {
        Console.WriteLine("disposed");
    }
}

using (Resource resource = new Resource()) {
    Console.WriteLine("working");
}
```

## Native buffers and non-owning views

Pair `NativeMemory.Alloc` with `NativeMemory.Free`. A `Span<T>` or `ReadOnlySpan<T>` does not keep storage alive. Do not let a temporary buffer escape into a callback or outlive an async suspension. See [native interop](interop.md).

## Memory metrics

`System.GC` exposes allocation counters, memory trimming with `GC.Collect()` or `TrimMemory()`, cycle detection through `GC.DetectCycles()` and heap snapshots. These diagnostics do not make Zan a tracing GC language.

## Sources

These paths refer to the source repository or SDK, not necessarily the binary distribution.

- `src/compiler/Mir/ArcOptPass.zan`, `ArcNeutralCallPass.zan`, `EscapeAnalysisPass.zan`, `ReturnBorrowPass.zan`
- `src/compiler/Sema/ArcCycleChecker.zan`, `NoAllocChecker.zan`
- `docs/ZANC_CLI.md`, `--check-leaks`, `--arc-guard`, `ZAN_ARC_TRACE=1`
- `tests/conformance/cs_list_aliasing.zan`, `list_struct_field_assign.zan`, `weak_field_lifecycle.zan`, `cs_b02_using.zan`, `using`
- `stdlib/System/Interop/NativeMemory.zan`, `stdlib/System/GC.zan`
