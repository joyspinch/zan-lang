#!/usr/bin/env python3
"""
End-to-end productization gate for Zan server templates, HttpServer multi-worker
startup, and pure-TCP HTTP code-trimming regression check.

Covers:
  1. HttpServer Workers(1) and Workers(2) real startup + HTTP 200 + teardown
  2. Pure-TCP ProtocolServer -Oz code size & zero Zan_Net_Http_/WorkerHttp symbols
  3. server-http      template: scaffold -> build -> start -> health + full CRUD -> stop
  4. server-tcp       template: scaffold -> build -> start -> coalesced PING/ECHO + QUIT -> stop
  5. server-ws        template: scaffold -> build -> start -> /health + / + RFC6455 WS echo -> stop
  6. server-licensing template: scaffold -> build -> start -> login + Products/Devices CRUD -> stop
  7. server-iot       template: scaffold -> build -> start -> /health + login + /admin/iot/summary -> stop
  8. server-collab    template: scaffold -> build -> start -> login + WMS/ECBI/OA CRUD + RelTo/Toggle -> stop
"""

import argparse
import base64
from contextlib import contextmanager
import hashlib
import http.client
import json
import os
from pathlib import Path
import shutil
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import test_all_templates as tpl  # noqa: E402


def find_free_port(*, high: bool = False) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if high:
            # Exercise the Worker boundary where port + 10000 cannot fit in uint16.
            for port in range(65535, 55535, -1):
                try:
                    s.bind(("127.0.0.1", port))
                    return port
                except OSError:
                    continue
            raise RuntimeError("no free high TCP port for the multi-worker test")
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def build_env() -> dict:
    env = os.environ.copy()
    llvm_bin = "/Users/qq/.homebrew/opt/llvm/bin"
    llvm_lib = "/Users/qq/.homebrew/opt/llvm/lib"
    if os.path.isdir(llvm_bin) and llvm_bin not in env.get("PATH", ""):
        env["PATH"] = llvm_bin + ":" + env.get("PATH", "")
    if os.path.isdir(llvm_lib) and llvm_lib not in env.get("DYLD_LIBRARY_PATH", ""):
        cur = env.get("DYLD_LIBRARY_PATH", "")
        env["DYLD_LIBRARY_PATH"] = llvm_lib + (":" + cur if cur else "")
    return env


def connect_when_ready(port: int, proc: subprocess.Popen, timeout_s: float = 10.0) -> socket.socket:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            out, err = proc.communicate(timeout=2)
            raise RuntimeError(
                f"server exited early (rc={proc.returncode})\nstdout:\n{out}\nstderr:\n{err}"
            )
        try:
            return socket.create_connection(("127.0.0.1", port), timeout=0.2)
        except OSError:
            time.sleep(0.05)
    raise TimeoutError(f"port {port} did not open within {timeout_s}s")


def wait_port_open(port: int, proc: subprocess.Popen, timeout_s: float = 10.0) -> None:
    connect_when_ready(port, proc, timeout_s).close()


def stop_process_group(proc: subprocess.Popen) -> None:
    if proc.poll() is not None:
        return
    try:
        os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
    except ProcessLookupError:
        return
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
        except ProcessLookupError:
            pass
        proc.wait(timeout=3)


def http_req(port: int, method: str, path: str, body: str = "", headers: dict | None = None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        hdrs = dict(headers or {})
        if body and "Content-Type" not in hdrs:
            hdrs["Content-Type"] = "application/json"
        conn.request(method, path, body=body.encode("utf-8") if body else None, headers=hdrs)
        resp = conn.getresponse()
        raw = resp.read().decode("utf-8", errors="replace")
        return resp.status, dict(resp.getheaders()), raw
    finally:
        conn.close()


def compile_zan(zanc: str, pkg_dir: str, src: str, out: str, extra_args: list[str], env: dict):
    cmd = [zanc, src, "--auto-stdlib", "--pkg-dir", pkg_dir, "-o", out] + extra_args
    res = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=300)
    if res.returncode != 0:
        raise RuntimeError(f"compile failed ({res.returncode}):\n{res.stderr}\n{res.stdout}")


def test_http_server_workers(zanc: str, pkg_dir: str, tmp: str, env: dict):
    src = os.path.join(tmp, "min_http_workers.zan")
    exe = os.path.join(tmp, "min_http_workers")
    with open(src, "w", encoding="utf-8") as fh:
        fh.write(
            """using System;
using Zan.Net.Http;

public class Program {
    static async HttpResponse Handle(HttpRequest req) {
        if (req.path == "/ping") {
            return HttpResponse.Ok("pong-http");
        }
        return HttpResponse.NotFound();
    }

    static async int Run() {
        int port = 0;
        int.TryParse(Environment.GetEnvironmentVariable("PORT"), out port);
        int workers = 1;
        int.TryParse(Environment.GetEnvironmentVariable("WORKERS"), out workers);
        using (HttpServer server = new HttpServer("127.0.0.1", port)) {
            server.Workers(workers);
            server.OnRequest(Program.Handle);
            await server.Start();
        }
        return 0;
    }

    static void Main() {
        int _r = await Run();
    }
}
"""
        )
    compile_zan(zanc, pkg_dir, src, exe, ["-O0"], env)

    for workers in (1, 2):
        port = find_free_port(high=workers == 2)
        run_env = env.copy()
        run_env.pop("ZAN_CTL_PORT", None)
        run_env["PORT"] = str(port)
        run_env["WORKERS"] = str(workers)
        proc = subprocess.Popen(
            [exe],
            env=run_env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            start_new_session=True,
        )
        try:
            wait_port_open(port, proc, timeout_s=10.0)
            for _ in range(4):
                status, _, body = http_req(port, "GET", "/ping")
                assert status == 200 and body == "pong-http", (
                    f"HttpServer Workers({workers}) expected 200/pong-http, got {status}/{body!r}"
                )
            if workers > 1:
                records = list(Path(tmp).glob("zan-worker-*.ctl"))
                assert len(records) == 1, "expected one master control port record"
                control = int(records[0].read_text(encoding="utf-8").split()[0])
                assert 1024 <= control <= 65535 and control != port, f"invalid control port {control}"
        finally:
            stop_process_group(proc)
    print("[PASS] HttpServer Workers(1) and Workers(2) E2E")


def test_pure_tcp_trimming(zanc: str, pkg_dir: str, tmp: str, env: dict):
    src = os.path.join(tmp, "min_tcp_line.zan")
    obj = os.path.join(tmp, "min_tcp_line.o")
    with open(src, "w", encoding="utf-8") as fh:
        fh.write(
            """using System;
using Zan.Net;
using Zan.Web.Protocols;

public class Program {
    static async string OnMsg(Connection conn, string line) {
        return line;
    }
    static async int Run() {
        ProtocolServer s = new ProtocolServer()
            .AddProtocol("127.0.0.1", 0, new LineProtocol(), Program.OnMsg);
        int _r = await s.Run();
        return 0;
    }
    static void Main() {
        int _r = await Run();
    }
}
"""
        )
    compile_zan(zanc, pkg_dir, src, obj, ["-Oz", "--emit", "obj"], env)
    nm = subprocess.run(["nm", obj], capture_output=True, text=True, check=True)
    bad = [
        line for line in nm.stdout.splitlines()
        if ("Zan_Net_Http_" in line or "WorkerHttp" in line) and not line.strip().startswith("U ")
    ]
    assert not bad, f"pure TCP object pulled in HTTP symbols:\n" + "\n".join(bad[:10])
    size_cmd = ["size", "-m", obj] if sys.platform == "darwin" else ["size", "-A", obj]
    sz = subprocess.run(size_cmd, capture_output=True, text=True, check=True)
    text_bytes = None
    for line in sz.stdout.splitlines():
        if "__text):" in line or "Section __text:" in line:
            parts = line.split(":")
            if len(parts) >= 2:
                val = parts[1].strip().split()[0]
                if val.isdigit():
                    text_bytes = int(val)
                    break
        elif line.startswith(".text"):
            parts = line.split()
            if len(parts) >= 2 and parts[1].isdigit():
                text_bytes = int(parts[1])
                break
    assert text_bytes is not None and text_bytes < 260000, f"unexpected pure-TCP __text size: {text_bytes}"
    print(f"[PASS] Pure-TCP -Oz trimming verified (0 HTTP symbols, __text={text_bytes} B)")


def build_template(rel: str, zanc: str, pkg_dir: str, work_root: str, env: dict):
    tpl.ZANC = zanc
    src_dir = os.path.join(ROOT, "templates", rel)
    out_dir = os.path.join(work_root, rel.replace("/", "_"))
    with open(os.path.join(src_dir, "zan.proj"), encoding="utf-8") as fh:
        proj_text = fh.read()
    tpl.scaffold(src_dir, out_dir, tpl.manifest_value(proj_text, "type") == "gui")
    cmd, artifact = tpl.build_command(proj_text, out_dir)
    # Force local split packages so we test uncommitted/latest package fixes too.
    if "--pkg-dir" not in cmd:
        cmd += ["--pkg-dir", pkg_dir]
    cmd.append("-O0")
    res = subprocess.run(cmd, cwd=out_dir, env=env, capture_output=True, text=True, timeout=300)
    if res.returncode != 0:
        raise RuntimeError(f"template {rel} build failed:\n{res.stderr}\n{res.stdout}")
    return out_dir, artifact


def test_server_http_template(zanc: str, pkg_dir: str, tmp: str, env: dict):
    out_dir, exe = build_template("server/server-http", zanc, pkg_dir, tmp, env)
    port = find_free_port()
    run_env = env.copy()
    run_env["HOST"] = "127.0.0.1"
    run_env["PORT"] = str(port)
    proc = subprocess.Popen(
        [exe],
        cwd=out_dir,
        env=run_env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        start_new_session=True,
    )
    try:
        wait_port_open(port, proc, timeout_s=10.0)
        st, _, body = http_req(port, "GET", "/health")
        assert st == 200 and '"ok"' in body, f"health failed: {st} {body!r}"

        st, hdrs, body = http_req(port, "POST", "/api/todos", json.dumps({"title": "买牛奶"}))
        assert st == 201, f"create failed: {st} {body!r}"
        loc = {k.lower(): v for k, v in hdrs.items()}.get("location", "")
        assert loc.startswith("/api/todos/"), f"unexpected Location header: {loc!r}"

        st, _, body = http_req(port, "GET", loc)
        assert st == 200 and json.loads(body)["title"] == "买牛奶", f"get failed: {st} {body!r}"

        st, _, body = http_req(
            port, "PUT", loc, json.dumps({"title": "买全脂牛奶", "done": True})
        )
        updated = json.loads(body) if st == 200 else {}
        assert st == 200 and updated.get("title") == "买全脂牛奶" and updated.get("done") is True, (
            f"update failed: {st} {body!r}"
        )

        st, _, body = http_req(port, "DELETE", loc)
        assert st == 204, f"delete failed: {st} {body!r}"

        st, _, body = http_req(port, "GET", loc)
        assert st == 404, f"post-delete get expected 404, got {st} {body!r}"

        # UTF-8 char-count boundary & initial done=true contract
        st, _, body = http_req(port, "POST", "/api/todos", json.dumps({"title": "汉" * 200, "done": True}))
        created_cn = json.loads(body) if st == 201 else {}
        assert st == 201 and created_cn.get("done") is True, (
            f"200 Chinese chars + done=true failed: {st} {body!r}"
        )
        st, _, body = http_req(port, "POST", "/api/todos", json.dumps({"title": "汉" * 201}))
        assert st == 400, f"201 Chinese chars expected 400, got {st} {body!r}"
        st, _, body = http_req(port, "POST", "/api/todos", json.dumps({"title": "a" * 200}))
        assert st == 201, f"200 ASCII chars expected 201, got {st} {body!r}"
    finally:
        stop_process_group(proc)
    print("[PASS] server-http template E2E (health + CRUD 201/200/200/204/404 + UTF-8 200/201 + done=true)")


def test_server_tcp_template(zanc: str, pkg_dir: str, tmp: str, env: dict):
    out_dir, exe = build_template("server/server-tcp", zanc, pkg_dir, tmp, env)
    port = find_free_port()
    run_env = env.copy()
    run_env["HOST"] = "127.0.0.1"
    run_env["PORT"] = str(port)
    proc = subprocess.Popen(
        [exe],
        cwd=out_dir,
        env=run_env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        start_new_session=True,
    )
    try:
        # The first connection joins the chat. Closing a readiness probe would
        # broadcast its join/leave messages into the command stream under test.
        with connect_when_ready(port, proc) as s, s.makefile("rb") as f:
            s.settimeout(5)
            welcome = f.readline().decode("utf-8", errors="replace").strip()
            assert "HELP" in welcome, f"unexpected TCP welcome: {welcome!r}"
            s.sendall(b"PING\nECHO hello\n")
            r1 = f.readline().decode("utf-8", errors="replace").strip()
            r2 = f.readline().decode("utf-8", errors="replace").strip()
            assert r1 == "PONG" and r2 == "hello", f"unexpected TCP replies: {r1!r}, {r2!r}"
            s.sendall(b"QUIT\n")
            bye = f.readline().rstrip(b"\r\n")
            assert bye == b"BYE", f"unexpected TCP quit reply: {bye!r}"
    finally:
        stop_process_group(proc)
    print("[PASS] server-tcp template E2E (welcome + coalesced PING/ECHO + QUIT)")


def ws_send_text(sock: socket.socket, text: str) -> None:
    payload = text.encode("utf-8")
    mask = b"\x12\x34\x56\x78"
    header = bytearray([0x81])
    n = len(payload)
    if n < 126:
        header.append(0x80 | n)
    else:
        header.append(0x80 | 126)
        header.extend(struct.pack("!H", n))
    masked = bytes(payload[i] ^ mask[i % 4] for i in range(n))
    sock.sendall(bytes(header) + mask + masked)


def ws_recv_text(sock: socket.socket) -> str:
    def recv_exact(n: int) -> bytes:
        buf = bytearray()
        while len(buf) < n:
            chunk = sock.recv(n - len(buf))
            if not chunk:
                raise EOFError("websocket closed")
            buf.extend(chunk)
        return bytes(buf)

    b1, b2 = recv_exact(2)
    length = b2 & 0x7F
    if length == 126:
        length = struct.unpack("!H", recv_exact(2))[0]
    elif length == 127:
        length = struct.unpack("!Q", recv_exact(8))[0]
    data = recv_exact(length)
    return data.decode("utf-8", errors="replace")


def test_server_ws_template(zanc: str, pkg_dir: str, tmp: str, env: dict):
    out_dir, exe = build_template("server/server-ws", zanc, pkg_dir, tmp, env)
    port = find_free_port()
    cfg_path = os.path.join(out_dir, "config", "app.json")
    with open(cfg_path, encoding="utf-8") as fh:
        cfg = json.load(fh)
    cfg["server"]["port"] = port
    with open(cfg_path, "w", encoding="utf-8") as fh:
        json.dump(cfg, fh)

    proc = subprocess.Popen(
        [exe],
        cwd=out_dir,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        start_new_session=True,
    )
    try:
        wait_port_open(port, proc, timeout_s=10.0)
        st, _, body = http_req(port, "GET", "/health")
        assert st == 200 and '"ok"' in body, f"ws /health failed: {st} {body!r}"
        st, _, _ = http_req(port, "GET", "/")
        assert st == 200, f"ws / failed: {st}"

        # RFC 6455 WebSocket upgrade & chat roundtrip
        key = base64.b64encode(b"0123456789abcdef").decode("ascii")
        expected_accept = base64.b64encode(
            hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode("ascii")).digest()
        ).decode("ascii")
        with socket.create_connection(("127.0.0.1", port), timeout=5) as s:
            s.settimeout(5.0)
            req = (
                f"GET / HTTP/1.1\r\n"
                f"Host: 127.0.0.1:{port}\r\n"
                f"Upgrade: websocket\r\n"
                f"Connection: Upgrade\r\n"
                f"Sec-WebSocket-Key: {key}\r\n"
                f"Sec-WebSocket-Version: 13\r\n\r\n"
            )
            s.sendall(req.encode("ascii"))
            raw = b""
            while b"\r\n\r\n" not in raw:
                chunk = s.recv(4096)
                if not chunk:
                    raise RuntimeError("ws handshake closed")
                raw += chunk
            head = raw.split(b"\r\n\r\n", 1)[0].decode("ascii", errors="replace")
            assert "101 " in head and expected_accept in head, f"bad WS handshake:\n{head}"

            # Send a chat message and verify broadcast frame contains it.
            ws_send_text(s, json.dumps({"type": "say", "text": "hello ws gate"}))
            seen = []
            deadline = time.monotonic() + 3.0
            found = False
            while time.monotonic() < deadline:
                try:
                    msg = ws_recv_text(s)
                    seen.append(msg)
                    if "hello ws gate" in msg:
                        found = True
                        break
                except (socket.timeout, EOFError):
                    break
            assert found, f"did not receive echoed WS chat frame; seen={seen!r}"
    finally:
        stop_process_group(proc)
    print("[PASS] server-ws template E2E (/health + / + RFC6455 WS upgrade & chat)")


class MvcAdminClient:
    def __init__(self, port: int):
        self.port = port
        self.origin = "http" + "://127.0.0.1:" + str(port)
        self.cookies: dict[str, str] = {}

    def req(self, method: str, path: str, body=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            headers = {"Host": f"127.0.0.1:{self.port}", "Origin": self.origin}
            if self.cookies:
                headers["Cookie"] = "; ".join(f"{k}={v}" for k, v in self.cookies.items())
            if "csrf_token" in self.cookies:
                headers["X-CSRF-Token"] = self.cookies["csrf_token"]
            data = None
            if body is not None:
                data = json.dumps(body, ensure_ascii=False).encode("utf-8")
                headers["Content-Type"] = "application/json"
            conn.request(method, path, body=data, headers=headers)
            resp = conn.getresponse()
            raw = resp.read().decode("utf-8", errors="replace")
            for k, v in resp.getheaders():
                if k.lower() == "set-cookie":
                    pair = v.split(";", 1)[0]
                    if "=" in pair:
                        ck, cv = pair.split("=", 1)
                        self.cookies[ck.strip()] = cv.strip()
            try:
                parsed = json.loads(raw)
            except Exception:
                parsed = raw
            return resp.status, parsed
        finally:
            conn.close()

    def login(self, password: str = "TestPass123!@#"):
        st, j = self.req("POST", "/admin/login/submit", {"username": "admin", "password": password})
        assert st == 200 and isinstance(j, dict) and j.get("code") in (0, "0", "0000"), (
            f"admin login failed: {st} {j}"
        )


@contextmanager
def mvc_template(exe: str, cwd: str, db_path: str, base_env: dict, extra_env: dict | None = None):
    port = find_free_port()
    run_env = base_env.copy()
    run_env.update({
        # Keep the temporary SQLite database and listener in the test process
        # group. Multi-process startup is covered separately by Workers(2).
        "ZAN_WORKERS": "1",
        "ZAN_NO_BG": "1",
        "ZAN_HOST": "127.0.0.1",
        "ZAN_PORT": str(port),
        "ZAN_BOOTSTRAP_ADMIN_PASSWORD": "TestPass123!@#",
        "ZAN_DB_DRIVER": "sqlite",
        "ZAN_DB_DSN": db_path,
    })
    if extra_env:
        run_env.update(extra_env)
    proc = subprocess.Popen(
        [exe],
        cwd=cwd,
        env=run_env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        start_new_session=True,
    )
    try:
        wait_port_open(port, proc, timeout_s=15.0)
        yield port
    finally:
        stop_process_group(proc)


def test_server_licensing_template(zanc: str, pkg_dir: str, tmp: str, env: dict):
    out_dir, exe = build_template("server/server-licensing", zanc, pkg_dir, tmp, env)
    with mvc_template(exe, out_dir, os.path.join(tmp, "licensing.db"), env) as port:
        cli = MvcAdminClient(port)
        cli.login()

        # Products CrudScreenController: save, unique check, list, OpsToggle, delete
        st, j = cli.req("POST", "/admin/lic/products/save", {
            "productId": "gate-app", "name": "Gate App", "note": "e2e", "status": "1"
        })
        assert st == 200, f"licensing product save failed: {st} {j}"
        st, j = cli.req("POST", "/admin/lic/products/save", {
            "productId": "gate-app", "name": "Dup App", "status": "1"
        })
        assert st == 400, f"licensing product unique check expected 400: {st} {j}"
        st, j = cli.req("POST", "/admin/lic/products/list", {"kw": "gate-app", "page": 1, "limit": 20})
        assert st == 200 and len(j["data"]["data"]) == 1, f"licensing product list failed: {st} {j}"
        pid = int(j["data"]["data"][0]["id"])
        assert j["data"]["data"][0]["status"] == "1"
        st, j = cli.req("POST", "/admin/lic/products/field", {"id": pid, "field": "status", "value": "~"})
        assert st == 200, f"licensing product toggle failed: {st} {j}"
        st, j = cli.req("POST", "/admin/lic/products/list", {"kw": "gate-app", "page": 1, "limit": 20})
        assert j["data"]["data"][0]["status"] == "0", f"licensing product status not toggled: {j}"
        st, j = cli.req("POST", "/admin/lic/products/delete", {"id": pid})
        assert st == 200, f"licensing product delete failed: {st} {j}"

        # Devices CrudScreenController: conf lookup + list + seats
        st, j = cli.req("PUT", "/admin/lic/devices/conf")
        assert st == 200, f"licensing devices conf failed: {st} {j}"
        st, j = cli.req("POST", "/admin/lic/devices/list", {"page": 1, "limit": 20})
        assert st == 200, f"licensing devices list failed: {st} {j}"
        st, j = cli.req("GET", "/admin/lic/devices/seats")
        assert st == 200, f"licensing devices seats failed: {st} {j}"
    print("[PASS] server-licensing template E2E (login + Products CRUD/Unique/Toggle + Devices)")


def test_server_iot_template(zanc: str, pkg_dir: str, tmp: str, env: dict):
    out_dir, exe = build_template("server/server-iot", zanc, pkg_dir, tmp, env)
    mqtt_port = find_free_port()
    with mvc_template(
        exe, out_dir, os.path.join(tmp, "iot.db"), env,
        extra_env={"MQTT_HOST": "127.0.0.1", "MQTT_PORT": str(mqtt_port)},
    ) as port:
        st, _, body = http_req(port, "GET", "/iot/metrics")
        assert st == 200, f"iot /iot/metrics failed: {st} {body!r}"
        cli = MvcAdminClient(port)
        cli.login()
        st, j = cli.req("GET", "/admin/iot/summary")
        assert st == 200 and isinstance(j, dict) and "data" in j, f"iot summary failed: {st} {j}"
    print("[PASS] server-iot template E2E (/iot/metrics + login + /admin/iot/summary)")


def test_server_collab_template(zanc: str, pkg_dir: str, tmp: str, env: dict):
    out_dir, exe = build_template("server/server-collab", zanc, pkg_dir, tmp, env)
    with mvc_template(exe, out_dir, os.path.join(tmp, "collab.db"), env) as port:
        cli = MvcAdminClient(port)
        cli.login()

        # Warehouses: save, kw search, toggle, NoDelete
        st, j = cli.req("POST", "/admin/wms/warehouses/save", {
            "name": "门禁一号仓", "code": "WH-G1", "location": "上海", "status": "1"
        })
        assert st == 200, f"collab warehouse save failed: {st} {j}"
        st, j = cli.req("POST", "/admin/wms/warehouses/list", {"kw": "门禁", "page": 1, "limit": 20})
        wh_id = int(j["data"]["data"][0]["id"])
        st, j = cli.req("POST", "/admin/wms/warehouses/field", {"id": wh_id, "field": "status", "value": "~"})
        assert st == 200, f"collab warehouse toggle failed: {st} {j}"
        st, j = cli.req("POST", "/admin/wms/warehouses/delete", {"id": wh_id})
        assert st == 400, f"collab warehouse NoDelete expected 400: {st} {j}"

        # Platforms + Shops: Lookup + RelTo backfill + toggle
        st, j = cli.req("POST", "/admin/ecbi/platforms/save", {"name": "门禁平台", "code": "gate", "status": "1"})
        assert st == 200, f"collab platform save failed: {st} {j}"
        st, j = cli.req("POST", "/admin/ecbi/platforms/list", {"page": 1, "limit": 20})
        plat_id = int(j["data"]["data"][-1]["id"])
        st, j = cli.req("POST", "/admin/ecbi/shops/save", {"name": "门禁店铺", "platformId": str(plat_id)})
        assert st == 200, f"collab shop save failed: {st} {j}"
        st, j = cli.req("POST", "/admin/ecbi/shops/list", {"page": 1, "limit": 20})
        shop_row = j["data"]["data"][-1]
        assert shop_row["platform"] == "门禁平台" and shop_row["status"] == "1", f"collab shop RelTo failed: {shop_row}"

        # Spaces: save, OnRows docCount, delete
        st, j = cli.req("POST", "/admin/oa/spaces/save", {"name": "门禁空间", "description": "e2e"})
        assert st == 200, f"collab space save failed: {st} {j}"
        st, j = cli.req("POST", "/admin/oa/spaces/list", {"page": 1, "limit": 20})
        sp_row = j["data"]["data"][-1]
        assert sp_row["docCount"] == "0", f"collab space docCount failed: {sp_row}"
        st, j = cli.req("POST", "/admin/oa/spaces/delete", {"id": int(sp_row["id"])})
        assert st == 200, f"collab space delete failed: {st} {j}"
    print("[PASS] server-collab template E2E (login + WMS/ECBI/OA CrudScreen + RelTo/Toggle)")


def main() -> int:
    ap = argparse.ArgumentParser()
    default_pkg_dir = os.path.abspath(os.path.join(ROOT, "..", "zan-packages-split"))
    if not os.path.isdir(default_pkg_dir):
        default_pkg_dir = os.path.join(ROOT, "packages")
    ap.add_argument("--zanc", default=os.path.join(ROOT, "build", "zanc"))
    ap.add_argument("--pkg-dir", default=default_pkg_dir)
    opts = ap.parse_args()

    env = build_env()
    probe_dir = os.path.join(ROOT, "build", "_probe")
    os.makedirs(probe_dir, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix="zan_server_e2e_", dir=probe_dir)
    env["TMPDIR"] = tmp
    try:
        test_http_server_workers(opts.zanc, opts.pkg_dir, tmp, env)
        test_pure_tcp_trimming(opts.zanc, opts.pkg_dir, tmp, env)
        test_server_http_template(opts.zanc, opts.pkg_dir, tmp, env)
        test_server_tcp_template(opts.zanc, opts.pkg_dir, tmp, env)
        test_server_ws_template(opts.zanc, opts.pkg_dir, tmp, env)
        test_server_licensing_template(opts.zanc, opts.pkg_dir, tmp, env)
        test_server_iot_template(opts.zanc, opts.pkg_dir, tmp, env)
        test_server_collab_template(opts.zanc, opts.pkg_dir, tmp, env)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print("\nALL SERVER E2E GATES PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
