# Zan.Net

Pure-Zan networking, extracted from the standard library (`stdlib/System/Net`)
with namespaces preserved — `using Zan.Net;` and friends keep working with
zero source changes; zanc resolves the namespaces across the stdlib and
package source roots automatically.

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

## WebSocket close lifecycle

WS and WSS clients share send serialization, frame/message handling and transport
ownership. `CloseNow` stops admission and shuts down immediately, then retains the
physical descriptor until admitted sends and receives have exited. Final disposal
can therefore finish after `CloseNow` returns. This protects readiness waits from
socket-handle reuse. A raw `WsReader` whose socket is owned by its caller requires
the same lifetime discipline from that owner.

Reader capacity requests beyond the frame budget plus 65,536 bytes of receive
slack throw before copying; they are not silently clamped.

## Notes

- Pure Zan; the only native interaction is via the runtime's socket syscalls —
  no native driver bundles.
- `RandomNumberGenerator` deliberately stays in the stdlib root (namespace
  `System`): `Guid` needs it and `using System;` must not drag crypto files in.
