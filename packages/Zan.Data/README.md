# Zan.Data

Data access for Zan, extracted from the standard library. Namespaces are
unchanged. Make the package visible to zanc through project `packages/`,
`.zan-packages/`, or a toolchain-relative `packages/` store.

PostgreSQL defaults to `sslmode=require`. Only an explicit `sslmode=prefer`
permits a server's `N` reply to select plaintext. `sslmode=disable` skips TLS.
The native synchronous and asynchronous MySQL clients, their pools and the
TDengine REST clients default to TLS. `MySqlSyncConnection.OpenParams`,
`DbConnection.OpenMySQL`, `DbConnection.OpenMariaDB` and `MySqlConnector.Pool`
accept optional `useTls` and `sslCa` arguments. Use a server name matching
the certificate and supply the CA bundle path for a private trust root.
A refused TLS upgrade or a failed certificate check ends the connection
attempt. Only `useTls=false` with no CA allows plaintext and the legacy
ODBC fallback. SQL server disk encryption is configured on the server.

### Encrypted database files

`SqliteConnection.Open(path, password)` uses SQLCipher. Deploy a compatible
SQLCipher 4 provider as the application's `sqlite3` library. The bundled
ordinary SQLite library cannot encrypt databases. On Windows x64 the dynamic
build stages `libsqlite3-0.dll` beside the executable during compilation.
Package the SQLCipher build of that DLL **after** compilation for that app
and include any dependencies and required license notices. A static build
needs SQLCipher at link time. The driver checks `PRAGMA cipher_version` on
the opened handle and rejects password opens with an ordinary provider.
Use the provider's default SQLCipher settings. Supply a nonempty password
and a regular file path. `:memory:` and SQLite URI paths are unsupported for
encrypted opens. Check `IsConnected()` and `GetError()` before use.

```zan
SqliteConnection db = SqliteConnection.Open(path, password);
if (db.IsConnected()) {
    try {
        db.Backup(newBackupPath, backupPassword);
        bool changed = db.ChangePassword(password, newPassword);
    } finally { db.Close(); }
}
```

To migrate an existing plaintext file, open it with `Open(path)` under
SQLCipher and call `Backup(newPath, password)`. This uses `sqlcipher_export`
and verifies the result before publishing the new file. Keep the source
until you confirm the migration. Use an idle connection with no temporary
objects. Close other connections and pools before changing a password, then
recreate pools with the new password. Both `new SqlitePool(path, maxSize,
password)` and `SqliteConnector.Pool(path, maxSize, password)` are supported.
Run `tests/conformance/sqlite_cipher.zan` with each provider to exercise both
the ordinary SQLite refusal and the SQLCipher integration path.
Set `ZAN_TEST_REQUIRE_SQLCIPHER=1` when running the integration binary to fail
if an ordinary SQLite library is accidentally loaded.

On Android, use a separate `--driver-dir` for each ABI. The link input is
`libsqlite3.so`. When the provider has a different ELF SONAME, keep a link
alias at that path and list the actual SONAME file in `sqlite3.bundle` for
APK packaging. For example, SQLitePCLRaw's Android SQLCipher builds use
`libe_sqlcipher.so`. The [Android audit](../../tests/driver_platform/audit.py)
stages these files from a locally supplied AAR or NuGet package. See the
[device checks](../../docs/DRIVER_PLATFORM_AUDIT.md) for commands.

`ZanStore` and `ZanDatabase` implement native AES-256-GCM file encryption.
See [ZanDb encryption and backups](src/Zan/Data/ZanDb/README.md#文件加密与备份)
for key handling, migration and recovery.

### Namespaces

- `Zan.Data` — `DbConnection` / `DbPool` / `DbResult` core, connector and
  executor interfaces, tracing wrapper.
- `Zan.Data.Orm` — ZanSQL ORM. `[DbTable]` models plus
  `db.Select<T>()` fluent queries; entity facades are built from runtime
  reflection (`TypeInfo`), so user code never spells `OrmMeta`/`OrmSelect`
  directly. Navigation is **bidirectional**:
  `Include(p => p.user)` loads the parent for each returned child, and
  `Children(parentId)` / `ChildrenOf(parentTable, parentId)` fetch the
  children of a parent row. The reverse relation derives its foreign key
  (`<navField>Id`) from the child's navigation declaration. `IUnitOfWork`
  also offers **savepoints**
  (`CreateSavepoint` / `RollbackToSavepoint` / `ReleaseSavepoint`, plus async
  twins) so a transaction can carve out a rollback-able sub-section; the
  dialect follows the backend (SQL Server uses `SAVE TRANSACTION`, the Oracle
  family has no `RELEASE`), and savepoint names are validated as identifiers
  because they land in the SQL text.
- Wire-protocol drivers (no ODBC needed): `Zan.Data.MySql`,
  `Zan.Data.Postgres` (pure-Zan PostgreSQL wire protocol; no libpq dependency),
  `Zan.Data.SqlServer` (TDS), `Zan.Data.Sqlite` (embedded),
  `Zan.Data.Firebird`, `Zan.Data.TDengine` (REST), plus the generic
  `OdbcConnector`.
- `Zan.Data.Redis` — client and connection pool.
- `Zan.Data.Search` — BM25 full-text index (`Bm25Index`) and the
  CJK-aware `TextTokenizer`, with JSON state export/import. ZanDb collection
  search and Zan.Ai retrieval build on it. (Moved here from Zan.Text so that
  Zan.Text no longer depends on Zan.Json.)
- `Zan.Data.ZanDb` — embedded pure-Zan document/KV store (no native
  dependencies).
- `Zan.Data.Excel` — Xlsx spreadsheet reader.

Server-shaped code pulls these namespaces on demand exactly as before; a
program that never references them compiles without this package.

### ORM query execution

`QueryBuilder.Where` and `OrWhere` take `SqlInterpolation`. Replace a raw
condition string with `WhereEq("name", name)` or `Where($"name = {name}")`.
Keep data values in the interpolation holes. `Select` and `SelectQuery<T>`
resolve string sort and group keys against the model's column metadata.
Pass a column name and use `OrderByDescending` for descending order.

Prefer expression-tree conditions or bound builder methods such as `WhereEq`
for large tables. An explicit `Func<T, bool>` passed to `Where` runs on the
client before `Skip` and `Take`. For ungrouped client filters, `Count` and
`CountAsync` count matching rows without retaining the entity list. Both
`ToPageResult` variants compute the total and collect the page in one scan.
Each candidate reaches the filter chain once. A page still scans to the end
for its total, even when the requested page is already full. Navigation queries
run afterwards for the returned rows only.

`WExpr`, `SetExpr` and expression aggregates resolve fields against the current
entity while rendering SQL. They leave the input tree unchanged, so different
queries can share a predicate or a subtree. `BindTreeCols` explicitly renames
members in place after resolving the whole tree. Avoid mutating an expression
while a query is reading it.

For SQL expressions, `ExprNode.Const` with a null string compares like
`ExprNode.NullConst()` using `IS NULL` or `IS NOT NULL`. `Contains`, `StartsWith`
and `EndsWith` reject null patterns with `NotSupportedException`. An empty string
is still a valid pattern. The renderer limits nesting to 128 levels below the
root and validation to 65,535 visits after expanding shared subtrees. Invalid
expressions leave existing SQL and parameters intact.

Synchronous executors implementing `IReaderExecutor` stream entity reads.
Direct SQLite connections also stream asynchronous entity lists and ungrouped
client-filtered counts and pages. `FirstAsync`, `AnyAsync` and `Take` can stop
once their window is full. A later row error is only observed if the query
needs that row. The ORM closes the reader before loading related entities,
on early return and on exceptions. Keep callbacks independent of the active
connection and avoid blocking work in predicates.

SQLite offloads the first step. After a slow step or an elapsed time slice
it offloads the next step as well. A single inline step or callback can exceed
the slice. Other async executors, including wrappers that only expose
`IDbExecutor`, continue to use `QueryAsync` and buffer the candidate rows.
Raw `QueryAsync` still returns a complete `DbResult`.

### Grouping and paging

A client `GroupBy` key selector runs as each row passes the filters. Keep
selectors independent of the active connection. A custom `Func<T, string>`
continues to treat a null key as the empty string. With a single direct
string field such as `GroupBy(x => x.label)`, null and empty keys are separate
in client projections. Plain field grouping can still run in SQL. Database
collation rules can differ from client string equality.

For client grouping, `Count` without a delegate `Having` stores only distinct
keys. Without a delegate sort or `Having`, entity queries return the first
matching row per key in input order. `Skip` and `Take` apply to groups.
`Any` can stop at the first distinct key past the offset. `ToPageResult`
scans once for both the page and its total. Async terminals follow the same
rules. Use a deterministic input order when the representative row matters.

Typed aggregate projections, delegate group sorting and delegate `Having`
can retain all matching members. They evaluate against complete groups for a
single direct string field or custom client key. Explicit SQL grouping and
SQL `Having` still run before client callbacks, which only see rows returned
by the database. Navigation loading batches the representatives on the
returned page.

### Scalar aggregates

`Sum`, `Min`, `Max` and `Avg` with an explicit selector delegate compute
one running result. Each matching row reaches the selector immediately after
its `Where` and `Having` callbacks, before the next row is read. Keep these
callbacks independent of the active connection. If a selector throws, the ORM
closes the reader and propagates the error. An executor without reader support
still buffers its `DbResult`, but the ORM builds no second list of entities.

These scalar operations ignore `Skip` and `Take` and return zero for an empty
input. Direct field selectors can run in SQL when there are no client filters.
With client filters they use the same running calculation as explicit delegates.
Prefer SQL predicates and aggregates for large candidate sets.

### Result mapping

Named result columns map by name. Missing fields keep their initial value.
Unnamed columns and case-only changes at the same position still work.
SQLite text values preserve embedded zero bytes across buffered and streaming
reads. SQLite reader booleans follow `DbRow.GetBool`. Nonzero integers are
true. TEXT, REAL and BLOB use the SQLite text representation. Only `1`,
`true`, `True`, `TRUE`, `t` and `T` are true in this form. For example,
REAL `1.0` is false. Use INTEGER for boolean columns.

`Any()` and `AnyAsync()` test the current window. `Take(0)` returns false
without a database call. For SQL predicates, SQLite, MySQL, PostgreSQL,
SQL Server and Oracle can stop after one matching row beyond the offset.
Generic ODBC uses a count fallback. `ToPageResult` and `ToPageResultAsync`
clamp page and page size to at least one. Queries that count separately skip
fetching rows if the page starts beyond the total. Use a stable, unique sort
key when paging through results.

Terminal operations use a snapshot of the query and its bound parameters.
`First`, `ToPageResult` and `ToSeekResult` do not change the original builder.
Async terminals call the executor's async methods for rows, totals and related
entities. Whether the database I/O itself yields depends on the driver.

`SyncStructureAsync<T>()` and the typed `Query<T>()` alias are supported through
`IDbExecutor`. The compiler now distinguishes applicable raw SQL members from
generic extensions and recognizes async extensions when lowering `await`.
The SQLite regression verifies async schema creation, typed queries and raw SQL
queries together.

Delegate conditions on `Update<T>()` and `Delete<T>()` are recorded by `Where`;
they read candidates only when the terminal executes. Synchronous terminals use
`Query`, and async terminals await `QueryAsync`. Multiple delegate conditions
intersect with the bound SQL conditions. Each execution snapshots builder state
and re-evaluates candidates; zero matches produce a false condition. Matched
primary keys remain bound parameters, and composite-key alternatives are grouped
under the existing SQL condition. SQLite entities without a primary key use
`rowid`; other providers require primary-key metadata for delegate mutations.
Missing candidate columns, truncated rows and null keys in matched rows stop
delegate-based mutations before a write. Key ordinals resolve once per result.
The existing 2,000-key-parameter limit applies to single keys, composite keys
and SQLite rowid. Candidate reads and writes use separate statements. Use a
transaction when their consistency matters. Snapshots isolate builder changes.
Captured delegate state can still change during execution.

### Wire receive budgets

The synchronous and asynchronous MySQL readers limit one logical response message
including all continuation payloads to 64 MiB, excluding packet headers and the
array's trailing NUL slot. Login and TLS-upgrade requests advertise the same
budget. Each header is checked before allocating or reading its payload. Oversize
or incomplete messages fail the read and close the session; accumulated prefixes
are never returned as complete packets. The bound applies to one message, not to
the total rows materialized by an entire query.

Redis clients read plain and TLS responses directly into the receive buffer.
When a complete top-level reply leaves at most 16 KiB unread, buffers over
64 KiB shrink to 16 KiB and preserve the unread suffix.

`Notice.Log` now contains the command name and argument count, plus the binary
length for byte commands. For example, a two-key read produces `MGET <args:2>`.
Keys and argument values are omitted. Consumers that parse the previous command
text should update their log format. Physical clients inherit the pool notice
handler when opened. A facade can independently subscribe to its own calls.

Redis RESP lines allow 65,536 content bytes, including the type prefix and
excluding CRLF. Bulk trailers must be CRLF, numeric headers must fit signed
Int64, and arrays allow at most 64 nesting levels. Existing limits remain:
512 MiB per bulk value, 1,048,576 elements per array, and a 1 GiB receive buffer.
Malformed, truncated or overlimit responses close the session and retain a
`protocol error:` for subsequent commands. Ordinary Redis error replies remain
usable responses.

Each root reply also shares a cumulative budget across all nested arrays:
64 MiB of logical payload bytes and 1,048,576 reply nodes by default. Bulk,
simple-string and error values count their wire bytes; integers count eight bytes.
Arrays, scalars and nil each consume one node. Child counts and bulk lengths are
admitted before allocation or payload reads. `SetReplyLimits(maxPayloadBytes,
maxNodes)` configures positive limits before commands; invalid or busy changes
return false. A pooled client applies these limits for each borrowed command and
restores the physical client's previous configuration afterward. Direct pool users
can configure an acquired client. These logical budgets bound payload and node
counts separately; allocator overhead and temporary receive buffers are additional.

### Returning connections

Return a connection exactly once to the pool that lent it. Release claims the
borrow before driver cleanup. A pending rollback still occupies capacity, and
only a successful reset can make that session idle. A duplicate return while
cleanup is pending or the connection is idle has no effect. Never keep using a
reference after return. Once another borrower takes the same object, a stale
reference cannot identify the previous borrow.

Close each SQLite reader before returning the connection. An outstanding reader
causes the pool to discard that connection. `Close` invalidates the connection
immediately. SQLite releases its native handle after the last active statement
is finalized (`sqlite3_close_v2`, SQLite 3.7.14 or later). A reader has a single
consumer. Finish or close it even if the connection was already closed.

SQLite checks the native autocommit state on return, including transactions
started by raw SQL and outermost savepoints. This applies to `SqlitePool`,
`SqliteConnector.Pool` and `DbPool` with a `SqliteConnector`. A synchronous
custom driver can implement `IPoolSessionReset` to reset its session on return.
A false result or an exception evicts the connection. A failed health check
also evicts it, preserving the original exception if close fails too.

### Pool cleanup failures

`DbPool` releases connection accounting even when physical close throws. Closing
it attempts every idle connection, wakes waiters, and then rethrows the first
cleanup exception with its original type. Borrowed connections close when returned.
`WarmupAsync` also releases earlier borrows if acquisition fails and continues
releasing the tail after a return failure, preserving the first exception without
retrying the failed return.
`FirebirdPool` also evicts a session when rollback or replacement-transaction reset
returns false or throws; a connected socket alone does not make that session safe
to reuse.

### Synchronous transaction callbacks

`ZanSql.Transaction` commits when the callback returns normally and rolls back
when the callback throws. With a pool, warm up an idle connection first. During
the callback `ZanSql.Current` on that thread resolves to the same borrowed
facade passed to the overload accepting `IZanSql`. Other threads continue to
use their own context, the configured provider or the default instance.

The unit of work owns the connection. Disposing the borrowed facade detaches it
without closing the connection. Callback exit detaches it automatically, even
on failure. Keep repositories created from this facade and any raw connection
returned by `OpenConnection()` inside the callback. Raw references cannot be
revoked. Finish all work synchronously before returning.

A nested `ZanSql.Transaction` or a new `UnitOfWork` on the same connection
within the callback throws `InvalidOperationException` before issuing `BEGIN`.
For partial rollback, start an explicit `IUnitOfWork` and use its savepoints.

### Savepoint names and rollback

`UnitOfWork` keeps the original spelling of each savepoint. On SQLite and
backends that fold unquoted identifiers, `Batch` and `batch` refer to the same
point. A second create fails before sending SQL. SQL Server compares names
case-sensitively and accepts up to 32 characters. The ORM rejects longer
SQL Server names to prevent truncation. Generic ODBC and DM keep exact matching
because the underlying backend or case settings can vary. Use distinct names
that differ by more than case on these connections.

Rollback keeps the target and removes its descendants. Release removes the
target as well. Deep stacks use a name index. Treat `savepoints` as diagnostic
state and use the savepoint methods for all changes. A failed command leaves
local tracking unchanged. After a commit or rollback attempt, `TransactionScope`
rejects further savepoint operations even when a custom unit of work would
accept them.

### Transaction scope completion

`TransactionScope` makes one commit or rollback attempt. Check the boolean from
`CommitAsync`, `RollbackAsync` and `DisposeAsync`; `false` does not mark a commit
successful. A failed explicit attempt is not retried by `Complete` or disposal.
Repeated asynchronous disposal returns the recorded result and does not repeat
cleanup. A transaction failure takes precedence over a cleanup exception;
cleanup-only exceptions still propagate and leave the recorded result false.
The underlying `IUnitOfWork.Dispose` retains responsibility for its own unfinished
transaction cleanup. A scope is intended for one serialized transaction flow;
these guarantees do not make overlapping operations on it safe.

### Loading parent rows

`Include(c => c.seller)` loads only `seller`, even when `buyer` references the
same table. Chain `Include` calls to load both. Repeating a field has no effect.
The compiler extracts the direct field name. For a field chosen at runtime, use
`IncludeField(name)`. Stored delegates and nested selectors raise
`NotSupportedException`. Unknown, ignored or scalar fields and navigations
without a mapped integer foreign key raise `ArgumentException` before execution.

`Include(c => c.parent)` matches `parentId` or `parentid` to the parent's `id`
field. It preserves signed 64-bit integer keys and queries up to 500 distinct
keys per statement. Children with the same key share the parent instance within
that include. A missing parent leaves the navigation field unchanged.

The parent query uses the entity's table and column mappings, including a mapped
`id`, and quotes identifiers for the current provider. Ignored fields stay
unmapped. SQL `NULL` in a text column remains null, distinct from an empty string.

### Batch writes

A completed `UnitOfWork` rejects further SQL. Disposal detaches an externally
owned connection and leaves it open after successful completion. Keep using
the original connection directly if you need another transaction.

`UpdateBatch` and `UpdateBatchAsync` take a shallow copy of the non-null entity
references before starting the transaction. Each call builds its SQL once and
executes it once per entity, in input order, with independent parameters. Repeated
keys keep their write order. Changes to the input list during execution do not
change the batch. Keep entity fields stable until the call finishes because
values are bound immediately before each write. Entities without a declared
primary key or without any columns to update produce no writes.

`UpdateBatchAsync` rolls back a failed write asynchronously when it owns the
transaction. A false commit result raises `DbException`. A caller-supplied
unit of work retains control of its own commit and rollback.

Automatic inserts reuse the SQL for full chunks within one execution and build
separate SQL for a shorter final chunk. Each chunk has its own bound parameters.
For plain dynamic inserts, `Only` and `Skip` determine the actual column count
used for sizing chunks. Filtered upserts keep the original chunk boundaries so
repeated keys in separate statements stay separate. A later execution picks up
builder changes. Keep the input rows stable until execution finishes because
values are read as each chunk is bound.

Batch insert, update and delete stop on negative failure counts. Drivers that
report successful writes with an unknown count can implement `IRowCountPolicy`
on both the connection and its connector. ODBC uses this for `-1`. The total
is `-1` if any count is unknown or the sum exceeds the range of `int`.
For all-or-nothing inserts or deletes across chunks, use one explicit unit of
work. Earlier chunks can already be committed when using autocommit.

### Migrating from the legacy ORM

Use entity-based `db.Select<T>()`, `db.Insert<T>()`, `db.Update<T>()` and
`db.Delete<T>()` in place of `Model` and its row/query helpers. For a table
known only at runtime, use `DbTable`, `DbSchema` or `QueryBuilder` as needed.
Use `BaseRepository<T>` for application repositories in place of the generic
`Dao<T>`; concrete entity DAOs still work. The `DbExtensions` extension methods
remain the single implementation of the ORM entry points.
