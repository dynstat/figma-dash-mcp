import asyncio
import websockets

async def test():
    for p in [8761, 8765]:
        try:
            async with websockets.connect(f'ws://localhost:{p}') as ws:
                print(f'Connected to {p}')
        except Exception as e:
            print(f'Failed {p}: {e}')

asyncio.run(test())
