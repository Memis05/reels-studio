import argparse
import asyncio
import webbrowser
import uvicorn


class DesktopServer(uvicorn.Server):
    async def startup(self, sockets=None):
        await super().startup(sockets)
        if self.started and self.open_browser:
            await asyncio.to_thread(
                webbrowser.open_new_tab, f"http://127.0.0.1:{self.config.port}/"
            )


def main():
    args = argparse.ArgumentParser()
    args.add_argument("--port", type=int, default=8765)
    args.add_argument("--no-browser", action="store_true")
    settings = args.parse_args()
    server = DesktopServer(
        uvicorn.Config(
            "studio.main:app",
            host="127.0.0.1",
            port=settings.port,
            timeout_graceful_shutdown=4,
        )
    )
    server.open_browser = not settings.no_browser
    server.run()
    if not server.started:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
