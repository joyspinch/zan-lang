"""Exercise dispatch, cancellation, document revisions and clean disconnects."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from pathlib import Path
import queue
import socket
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from run_lsp_fixit_test import frame, reader


def message(method, params, **fields):
    return frame(dict(jsonrpc="2.0", method=method, params=params, **fields))


def exercise(incoming, stream):
    def send(data):
        stream.write(data)
        stream.flush()

    send(message("initialize", {"capabilities": {}}, id=1))
    assert incoming.get(timeout=20)["id"] == 1
    uri = "file:///tmp/zan_queue_test.zan"
    send(message("initialized", {}) + message("textDocument/didOpen", {
        "textDocument": dict(uri=uri, languageId="zan", version=1, text="class A {}")}))
    data = bytearray()
    for i in range(2, 258):
        if i <= 32:
            data += message("textDocument/didChange", {
                "textDocument": dict(uri=uri, version=i),
                "contentChanges": [{"text": "class A%d {}" % i}]})
        data += message("test/unknown", {}, id=i)
        if i % 3 == 0:
            data += message("$/cancelRequest", {"id": i})
    send(data)

    version = 0
    expected = 2
    cancelled = 0
    while expected < 258 or version < 32:
        msg = incoming.get(timeout=30)
        if msg.get("method") == "textDocument/publishDiagnostics":
            params = msg["params"]
            assert params["uri"] == uri and version <= params["version"] <= 32, msg
            version = params["version"]
            continue
        if "id" not in msg:
            continue
        assert msg["id"] == expected, msg
        code = msg["error"]["code"]
        # A request can already have completed before cancellation arrives.
        assert code == -32601 or (expected % 3 == 0 and code == -32800), msg
        cancelled += code == -32800
        expected += 1
    send(message("shutdown", {}, id=258))
    while True:
        msg = incoming.get(timeout=15)
        if "id" in msg:
            assert msg["id"] == 258 and "result" in msg, msg
            break
        if msg.get("method") == "textDocument/publishDiagnostics":
            assert msg["params"]["version"] == 32, msg
    send(message("exit", {}))
    print(f"responses=256 cancelled={cancelled} version={version}")


def run(exe, tcp):
    command = [exe, "--port", "0"] if tcp else [exe]
    with ExitStack() as stack:
        proc = stack.enter_context(subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE))
        source, target = proc.stdout, proc.stdin
        if tcp:
            port = int(proc.stdout.readline().strip().split(b":")[-1])
            sock = stack.enter_context(socket.create_connection(("127.0.0.1", port), timeout=35))
            source = stack.enter_context(sock.makefile("rb"))
            target = stack.enter_context(sock.makefile("wb"))
        incoming = queue.Queue()
        pool = stack.enter_context(ThreadPoolExecutor(max_workers=1))
        done = pool.submit(reader, source, incoming)
        try:
            exercise(incoming, target)
            assert proc.wait(timeout=10) == 0
            # Connection reset on TCP must fail this test even if all replies arrived.
            done.result(timeout=5)
        finally:
            if proc.poll() is None:
                proc.kill()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True)
    args = parser.parse_args()
    run(args.exe, False)
    run(args.exe, True)


if __name__ == "__main__":
    main()
