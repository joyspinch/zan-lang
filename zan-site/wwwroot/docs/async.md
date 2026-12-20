# Async, tasks and concurrency

Reviewed **2026-12-09**. Distinguish language-level async calls, task handles, library cancellation and thread synchronization.

## What async and await mean

An `async` method becomes a state machine. It saves arguments and live locals in a frame, suspends while waiting and resumes when ready. A call does not imply a new operating-system thread. Direct `await` produces the declared result type. This complete example prints `42`:

```zan
using System;

class Program {
    static async int ComputeAsync(int x) {
        int result = x * 2;
        return result;
    }

    static void Main() {
        int value = await ComputeAsync(21);
        Console.WriteLine(value);
    }
}
```

Some waits also work in a synchronous `Main`.

## Return types and handles

| Expression | Result |
| --- | --- |
| `await ComputeAsync(...)` | Declared result, propagating child errors |
| `Task.Run(ComputeAsync(...))` | `Task<T>` for a non-void result |
| `Task.Run(WorkAsync(...))` | `Task` for a void call |
| `Task.Run(action)` | `Task` for a parameterless void callback |
| `Task.Spawn(WorkAsync(...))` | Detached `Task` for completion only |

Task handles use an integer representation. Keep the typed `Task` or `Task<T>` where possible and use a `long` handle only when required by a join API.

## Start work before waiting

Start independent operations before consuming the results:

```zan-fragment
Task<int> first = Task.Run(Cube(3));
Task<int> second = Task.Run(Cube(4));
int sum = first.Result + second.Result;
Console.WriteLine(sum);
```

Use `Wait()` and `IsCompleted` for completion without a result. Prefer a suspending wait inside async code to blocking a worker.

## Detached tasks and joins

`Task.Spawn` takes an async call expression, not an arbitrary method group. A detached handle is not a result or exception channel.

- `Task.IsDone(handle)` tests completion.
- `await Task.WhenAll(handles)` waits for all; `await Task.WhenAny(handles)` returns a completed index.
- `TaskJoin.WhenAll`, `WhenAny`, `CancelAll` and `DoneCount` operate on groups of handles.

## Scheduler and workers

Supported 64-bit Windows, Linux and macOS targets use multiple workers. Check [platforms](platforms.md) for other drivers. Configure before starting async work. The runtime first checks `System.Threading.AsyncRuntime.SetWorkers`, then `ZAN_CO_WORKERS`, then the smaller of the logical CPU count and four. It clamps the result to 1–256.

A continuation may resume on another thread. Use the appropriate dispatcher for UI and thread-affine resources. `await Task.Delay(ms)` waits on a timer; `await Task.Yield()` yields voluntarily. Prefer signaling to busy polling. Some async loop back edges have cooperative checks. `ZAN_CO_QUANTUM_MS` defaults to 2; zero disables them. This is not a real-time guarantee and does not turn synchronous loops into yielding loops.

## Await in synchronous methods

Ordinary values evaluate directly. An async child is driven to completion. `Task.Delay` waits synchronously, `Task.JoinWait` takes a synchronous path and `Task.Yield` has no coroutine to yield. `Gate.Park`, socket readiness and some low-level I/O waits require a coroutine frame and are rejected outside it.

## Exceptions and cleanup across suspension

A failed directly awaited child enters the parent’s exception handling at the await point. The frame preserves live references, exception state and cleanup paths through normal completion, failure and cooperative cancellation. Explicitly [close resources](memory.md). Exception transport can differ on wasm32.

## Two cancellation mechanisms

`Task.Cancel(handle)` requests cooperative cancellation along the awaited frame chain. `Task.IsCancellationRequested()` reads the current flag. Cleanup regions still execute. A library `CancellationTokenSource.Cancel()` affects explicitly passed tokens. Methods must check, register or wait on those tokens. Do not assume the two mechanisms are automatically connected.

## Channels and external completion

`System.Threading.Channel<T>` supports bounded and unbounded channels. `TryWrite` and `TryRead` attempt immediate operations; async `Write` and `Read` wait for readiness.

Use `TaskCompletionSource<T>` when the producer and consumer are separate. Consumers await `source.Task`. Producers call `SetResult`, `SetException` or `SetCanceled`. In a race, `TrySet...` reports whether it won; a second `Set...` reports an error. `AttachCancellationToken` explicitly bridges a token. Close resources separately.

## Shared state and synchronization

ARC does not serialize field changes or compound collection operations. Use atomics, locks, gates, semaphores, queues or channels. Verify reentrancy and waiting semantics instead of treating `Mutex` and language `lock` as interchangeable. Keep critical sections short. Do not hold a synchronous lock across a wait or a callback that may reenter your code.

## Sources

These paths refer to the source repository or SDK, not necessarily the binary distribution.

- `tests/conformance/async_await.zan`
- `tests/conformance/async_task_result.zan`, `cs_b15_task.zan`, `task_run_action_handle.zan`
- `src/compiler/Sema/TypeChecker.Builtins.zan`, `src/compiler/Mir/AsyncLowerPass.zan`, `src/compiler/Codegen/AsyncCodegen.zan`, `await`
- `docs/ASYNC_CPS_DESIGN.md`
- `src/runtime/`, `src/runtime_c/io/rt_io_co_pool.c`, `co_worker_count`
- `docs/ZANC_CLI.md`
- `stdlib/System/TaskJoin.zan`, `stdlib/System/Threading/Channel.zan`
- `stdlib/System/Threading/CancellationToken.zan`, `CancellationTokenSource.zan`, `TaskCompletionSource.zan`
- `tests/conformance/async_sync_await_in_co.zan`, `async_sync_delay.zan`, `tests/diag/await_gate_park_outside_async.zan`
