#!/usr/bin/env python3
"""
End-to-end productization gate for Zan server templates, HttpServer multi-worker
startup, and pure-TCP HTTP code-trimming regression check.

Covers:
  1. HttpServer Workers(1) and Workers(2) real startup + HTTP 200 + teardown
  2. Pure-TCP ProtocolServer -Oz code size & zero Zan_Net_Http_/WorkerHttp symbols
  3. server-http template: scaffold -> build -> start -> health + full CRUD -> stop
  4. server-tcp  template: scaffold -> build -> start -> coalesced PING/ECHO + QUIT -> stop
  5. server-ws   template: scaffold -> build -> start -> /health + / + RFC6455 WS echo -> stop
"""

import argparse
import base64
import hashlib
import http.client
import json
import os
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


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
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


def wait_port_open(port: int, proc: subprocess.Popen, timeout_s: float = 10.0) -> None:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            out, err = proc.communicate(timeout=2)
            raise RuntimeError(
                f"server exited early (rc={proc.returncode})\nstdout:\n{out}\nstderr:\n{err}"
            )
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                return
        except OSError:
            time.sleep(0.05)
    raise TimeoutError(f"port {port} did not open within {timeout_s}s")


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
        HttpServer server = new HttpServer("127.0.0.1", port);
        server.Workers(workers);
        server.OnRequest(Program.Handle);
        await server.Start();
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
        port = find_free_port()
        run_env = env.copy()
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
    sz = subprocess.run(["size", "-m", obj], capture_output=True, text=True, check=True)
    text_bytes = None
    for line in sz.stdout.splitlines():
        if "__text):" in line or "Section __text:" in line:
            parts = line.split(":")
            if len(parts) >= 2:
                val = parts[1].strip().split()[0]
                if val.isdigit():
                    text_bytes = int(val)
                    break
    assert text_bytes is not None and text_bytes < 200000, f"unexpected pure-TCP __text size: {text_bytes}"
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
        wait_port_open(port, proc, timeout_s=10.0)
        with socket.create_connection(("127.0.0.1", port), timeout=5) as s:
            f = s.makefile("rwb", buffering=0)
            welcome = f.readline().decode("utf-8", errors="replace").strip()
            assert "HELP" in welcome, f"unexpected TCP welcome: {welcome!r}"
            s.sendall(b"PING\nECHO hello\n")
            r1 = f.readline().decode("utf-8", errors="replace").strip()
            r2 = f.readline().decode("utf-8", errors="replace").strip()
            assert r1 == "PONG" and r2 == "hello", f"unexpected TCP replies: {r1!r}, {r2!r}"
            s.sendall(b"QUIT\n")
            _bye = f.readline()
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


def main() -> int:
    ap = argparse.ArgumentParser()
    default_pkg_dir = os.path.abspath(os.path.join(ROOT, "..", "zan-packages-split"))
    if not os.path.isdir(default_pkg_dir):
        default_pkg_dir = os.path.join(ROOT, "packages")
    ap.add_argument("--zanc", default=os.path.join(ROOT, "build", "zanc"))
    ap.add_argument("--pkg-dir", default=default_pkg_dir)
    opts = ap.parse_args()

    env = build_env()
    tmp = tempfile.mkdtemp(prefix="zan_server_e2e_")
    try:
        test_http_server_workers(opts.zanc, opts.pkg_dir, tmp, env)
        test_pure_tcp_trimming(opts.zanc, opts.pkg_dir, tmp, env)
        test_server_http_template(opts.zanc, opts.pkg_dir, tmp, env)
        test_server_tcp_template(opts.zanc, opts.pkg_dir, tmp, env)
        test_server_ws_template(opts.zanc, opts.pkg_dir, tmp, env)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print("\nALL SERVER E2E GATES PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
