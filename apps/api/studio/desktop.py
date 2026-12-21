"""Private desktop transport. No persistent server credential or browser listener on LAN."""

import asyncio
import os
import socket
import sys
import threading

import uvicorn


def run():
    secret = sys.stdin.buffer.readline().strip()
    if len(secret) != 64:
        raise SystemExit(2)
    from .main import app

    sock = socket.socket()
    try:
        sock.bind(("127.0.0.1", int(sys.argv[1])))
    except OSError:
        sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    expected = f"127.0.0.1:{port}".encode()

    async def private(scope, receive, send):
        if scope["type"] == "http":
            from starlette.responses import PlainTextResponse
            from secrets import compare_digest

            headers = dict(scope["headers"])
            if headers.get(b"host") != expected or not compare_digest(
                headers.get(b"x-reels-local", b""), secret
            ):
                return await PlainTextResponse("Forbidden", 403)(scope, receive, send)
        await app(scope, receive, send)

    server = uvicorn.Server(
        uvicorn.Config(
            private,
            access_log=False,
            ws="none",
            log_level="warning",
            timeout_graceful_shutdown=3,
        )
    )

    pipe = os.dup(0)
    with open(os.devnull, "rb") as null:
        os.dup2(null.fileno(), 0)

    def watch():
        os.read(pipe, 1)
        server.should_exit = True

    threading.Thread(target=watch, daemon=True).start()
    print(port, flush=True)
    # Selector transport handles abrupt closure of outstanding Range/SSE
    # sockets without Proactor's shutdown-on-reset race on Windows 3.10.
    if os.name == "nt":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    asyncio.run(server.serve(sockets=[sock]))


if __name__ == "__main__":
    run()
