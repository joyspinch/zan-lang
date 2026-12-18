# Zan.Net

Pure-Zan networking, extracted from the standard library (`stdlib/System/Net`)
with namespaces preserved — `using Zan.Net;` and friends keep working with
zero source changes; zanc resolves the namespaces across the stdlib and
package source roots automatically.

For browser WebSocket clients, configure `WssServer.AllowOrigin("https://app.example")`
before starting the server. Repeat the call for each trusted origin. Once
configured, requests with a missing or unmatched Origin receive HTTP 403.
With no list configured, native clients can still connect without Origin.

## One-shot HTTP requests

```zan
using Zan.Net.Http.Simple;

string text = Http.Get("https://example.com/");
string result = await Http.PostJsonAsync("https://example.com/items", "{}");
```

`Get`, `PostJson` and `Post(url, body, contentType)` return the response text
for any HTTP status. Each also has an `Async` version. For the status and
headers use `using var response = await Http.SendAsync("GET", url)`.
Use `HttpClient` for a reusable connection pool. `SendBytesAsync`
returns an exact-length byte array for binary bodies, including embedded zeros.
Responses without a body, such as HTTP 204, can have a null `bodyBytes`.

The helpers initialize sockets, apply bounded gzip and deflate decoding, and
use `ExternalCallPolicy.Default().Redirects(5)` unless you supply a policy.
The default requires public HTTPS. For local development import `Zan.Net.External`
and pass `ExternalCallPolicy.Default().AllowLocalHttp()` as the final argument
with a loopback URL such as `http://127.0.0.1:8080/`. Set `Redirects` explicitly
on a custom policy if needed. `ExternalTarget.RequestPath()` preserves the
original path and query as sent on the wire.

Verified HTTPS on port 443 supports system TUN proxies that map DNS names
to `198.18.0.0/15`. TLS still checks the original host. IP literals, cleartext
HTTP and connections with certificate verification disabled get no mapping
exception. `ExternalCallPolicy.Default().DenyFakeIp()` disables this behavior.
Use `AllowFakeIpForHttps("api.example.com")` to restrict it to one DNS name.
HTTP clients and SDK timeout overrides preserve both settings.

### Typed JSON

`using Zan.Net.Http.Typed;` includes the text helpers and adds JSON mapping.
Use this import alone for both sets of helpers.

```zan
using Zan.Net.Http.Typed;

class Item { public string Name; }
class Program {
    static async Task Main() {
        var item = await Http.GetJsonAsync<Item>("https://example.com/items/1");
        var saved = await Http.PostJsonAsync<Item, Item>("https://example.com/items", item);
    }
}
```

Both methods accept an optional `ExternalCallPolicy` followed by an optional
`CancellationToken`. The same redirect and decoding limits apply. A non-2xx
status throws `HttpRequestException` before JSON parsing. Cancellation is
checked before sending and before decoding. Use the policy's time limits to
bound an in-flight network operation.

## DNS address cache

`Zan.Net.Sockets.DnsCache` stores up to 256 host/port pairs for 60 seconds.
A new write refreshes the entry's place in expiry order. Lookups preserve the
original deadline. `Store` takes a private copy of whole 32-byte address records.
`Lookup` returns the number of complete records copied and leaves any partial
trailing space in the destination untouched. `Invalidate` removes one pair.

## Contents (namespace → what lives there)

- `Zan.Net` — root types: `IPAddress.zan` (DNS/endpoint helpers), `NetworkInterface`,
  `Ping`, `ServerBanner`, the `Worker`/`WorkerMqtt`/`WorkerSse`/`WorkerWs`
  background-worker family
- `Zan.Net.Sockets` — `TcpClient`, `TcpListener`, `UdpClient`
- `Zan.Net.Tls` — the managed TLS stack (record layer, handshake, trust,
  policy) riding on the sockets above; consumers: Zan.Data drivers (MySQL
  TLS), AppUpdate, Commercial, redis/sqlserver TLS paths
- `Zan.Net.Http` + `.Client` + `.Download` + `.Proxy` — HTTP/1.1 and
  HTTP/2 client (`HttpClient`, `CookieJar`, `SseSink`), download jobs, the
  reverse proxy/forwarder with tunnel support
- `Zan.Net.Https` — HTTPS server plumbing
- `Zan.Net.WebSocket` + `.Secure` — WS and WSS client/server
- `Zan.Net.Sse` — server-sent events server side
- `Zan.Net.Mqtt`, `Zan.Net.Coap`, `Zan.Net.Modbus`, `Zan.Net.Ntp`,
  `Zan.Net.Sip`, `Zan.Net.WebDav` — application protocols
- `Zan.Net.External` — adapters to OS/native network facilities

## Consumers

Zan.Mvc (HTTP server), Zan.Data drivers (socket transport for MySQL/Postgres/
SqlServer/TDengine/Firebird), Zan.AppUpdate, Zan.Commercial, and any program spelling `using Zan.Net.*`.

## Worker and WebSocket server callback failures

`Worker.CallbackFailureCount()` returns the number of failures reported by that
worker, including failures in protocol entry points. The count is cumulative
across connections. The worker writes the operation, exception category and count
to standard error for the first four failures and then at powers of two. It omits
payloads and exception messages. Thrown strings also increment the counter
and appear as `NonException`. Track changes in the counter to detect repeated
failures between sampled log entries.

Standalone `WebSocketServer` and `WssServer` expose `CallbackFailureCount()`
per server instance with the same sampling policy. A failed connect callback
ends that connection. A failed close callback still releases its slot. Once a
complete message has been assembled, a failed message callback skips the
automatic reply and the loop can read the next message. Protocol errors still
close the connection. If the session state is unusable, call `conn.Abort()`
from the context callback. Frames already sent by a callback cannot be undone.

A failed UDP callback drops that datagram. TCP and WebSocket worker message
callbacks skip the reply for the failed input and can receive the next message.
Failed connection setup closes that connection. A raw connection callback owns
its socket and must arrange cleanup, including when it transfers ownership.
An HTTP handler can return a client error for invalid input. An unhandled
handler exception produces a generic server error. No callback is retried
automatically. Roll back any partial application changes before returning.

## HTTP connection pool lifecycle

`HttpConnectionPool.ActiveCount()` includes both checked-out channels and permits
for connections being opened. Each permit must be completed by returning its
channel or by calling `ReleasePermit()` once if opening fails. `SetLimits` wakes
waiters when capacity grows. Reducing capacity discards excess idle channels
first and lets in-flight requests finish.

`CloseAll()` drains idle channels while preserving the count of in-flight work.
Channels created before the drain are discarded on return. The pool remains
usable. `Dispose()` permanently stops new rentals and wakes queued callers.

## WebSocket close lifecycle

WS and WSS clients share send serialization, frame/message handling and transport
ownership. `CloseNow` stops admission and shuts down immediately, then retains the
physical descriptor until admitted sends and receives have exited. Final disposal
can therefore finish after `CloseNow` returns. This protects readiness waits from
socket-handle reuse. A raw `WsReader` whose socket is owned by its caller requires
the same lifetime discipline from that owner.

`WsReader.SetMaxLen` counts payload bytes. Frame headers and masking keys do
not consume the message budget. Reader capacity requests beyond that budget
plus 65,536 bytes of receive slack throw before copying. After consuming a large
frame, readers with capacity above 256 KiB shrink to 64 KiB as soon as the unread
suffix fits. The temporary read buffer is allocated on demand.

`WsAssembler` accepts string frames and byte slices. It copies mutable slices on
admission, reuses immutable single-frame strings, and shares the assembled text
between validation and delivery. `Complete()` and `CompleteBytes()` release
assembly buffers larger than 64 KiB.

## Notes

- Pure Zan; the only native interaction is via the runtime's socket syscalls —
  no native driver bundles.
- `RandomNumberGenerator` deliberately stays in the stdlib root (namespace
  `System`): `Guid` needs it and `using System;` must not drag crypto files in.
