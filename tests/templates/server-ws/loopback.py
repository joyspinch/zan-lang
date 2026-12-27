"""Run from a server-ws project directory in a private Linux network namespace."""
import asyncio
import contextlib
import http.client
import json
import os
import signal
import subprocess
import sys
import time

import websockets


def online():
    conn = http.client.HTTPConnection("127.0.0.1", 8090, timeout=3)
    try:
        conn.request("GET", "/health")
        response = conn.getresponse()
        if response.status != 200:
            raise RuntimeError(f"health status {response.status}")
        return json.loads(response.read())["online"]
    finally:
        conn.close()


async def wait_online(count):
    for _ in range(100):
        try:
            if online() == count:
                return
        except ConnectionRefusedError:
            pass
        await asyncio.sleep(.03)
    raise RuntimeError(f"expected {count} online")


async def receive(ws, kind):
    while True:
        message = json.loads(await ws.recv())
        if message["type"] == kind:
            return message
        if message["type"] in ("error", "chat"):
            raise RuntimeError(f"unexpected {message['type']}")


async def test_chat():
    await wait_online(0)
    url = "ws://127.0.0.1:8090/ws"
    for wave in range(3):
        async with contextlib.AsyncExitStack() as stack:
            peers = []
            for _ in range(8):
                ws = await stack.enter_async_context(websockets.connect(url, close_timeout=1))
                await receive(ws, "welcome")
                peers.append(ws)
                for peer in peers[:-1]:
                    users = await receive(peer, "users")
                    if len(users["users"]) != len(peers):
                        raise RuntimeError("inconsistent online list")
                # A new peer sees the previous messages before the current roster.
                replay = []
                while True:
                    message = json.loads(await ws.recv())
                    if message["type"] == "chat":
                        replay.append(message["text"])
                    if message["type"] == "users":
                        if len(message["users"]) != len(peers):
                            raise RuntimeError("join count mismatch")
                        break
                expected = [f"消息-{wave - 1}-{i}" for i in range(70, 100)] if wave else []
                if replay != expected:
                    raise RuntimeError("history mismatch")
            await wait_online(len(peers))
            await peers[0].send(json.dumps(dict(type="nick", nick="Alice")))
            if (await receive(peers[0], "welcome"))["name"] != "Alice":
                raise RuntimeError("rename failed")
            await peers[1].send(json.dumps(dict(type="nick", nick="ALICE")))
            if "已被占用" not in (await receive(peers[1], "error"))["text"]:
                raise RuntimeError("duplicate nickname was not rejected")
            for key, kind, value, reason in (("nick", "nick", "汉" * 17, "48 字节"),
                                             ("text", "say", "汉" * 667, "2000 字节")):
                message = {"type": kind, key: value}
                await peers[1].send(json.dumps(message, ensure_ascii=False))
                if reason not in (await receive(peers[1], "error"))["text"]:
                    raise RuntimeError(f"expected UTF-8 byte limit for {key}")
            start = time.perf_counter()
            for seq in range(100):
                text = f"消息-{wave}-{seq}"
                await peers[0].send(json.dumps(dict(type="say", text=text), ensure_ascii=False))
                replies = await asyncio.gather(*(receive(peer, "chat") for peer in peers))
                if any(m["from"] != "Alice" or m["text"] != text for m in replies):
                    raise RuntimeError("broadcast mismatch")
            print(f"wave={wave} deliveries=800 elapsed={time.perf_counter() - start:.3f}s", flush=True)
        await wait_online(0)


def main():
    proc = subprocess.Popen([sys.argv[1]], start_new_session=True)
    try:
        asyncio.run(asyncio.wait_for(test_chat(), 60))
        if proc.poll() is not None:
            raise RuntimeError("server exited early")
    finally:
        with contextlib.suppress(ProcessLookupError):
            os.killpg(proc.pid, signal.SIGTERM)
        try:
            proc.wait(timeout=4)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()


if __name__ == "__main__":
    main()
