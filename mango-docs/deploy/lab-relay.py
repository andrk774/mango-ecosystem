#!/usr/bin/env python3
"""Loopback-only access to Docker's isolated bridge; no dynamic destinations."""
import asyncio

TARGETS = {15433: ('172.31.50.2', 5432), 18081: ('172.31.50.3', 8080), 18082: ('172.31.50.4', 80)}
CAPACITY = asyncio.Semaphore(128)


async def pipe(reader, writer):
    while data := await reader.read(65536):
        writer.write(data)
        await writer.drain()


async def relay(reader, writer, target):
    upstream = None
    try:
        async with CAPACITY:
            remote, upstream = await asyncio.wait_for(asyncio.open_connection(*target), 5)
            tasks = [asyncio.create_task(pipe(reader, upstream)), asyncio.create_task(pipe(remote, writer))]
            _, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in pending:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
    except (OSError, asyncio.TimeoutError):
        pass
    finally:
        writer.close()
        if upstream is not None:
            upstream.close()


async def main():
    servers = []
    for port, target in TARGETS.items():
        async def client(reader, writer, destination=target):
            await relay(reader, writer, destination)
        servers.append(await asyncio.start_server(client, '127.0.0.1', port))
    await asyncio.gather(*(server.serve_forever() for server in servers))


if __name__ == '__main__':
    asyncio.run(main())
