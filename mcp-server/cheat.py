import asyncio
import websockets
import json

async def mock_figma(port):
    try:
        async with websockets.connect(f"ws://localhost:{port}") as ws:
            print(f"Mock Figma connected to {port}!")
            async for msg in ws:
                data = json.loads(msg)
                print(f"[{port}] Received from MCP: {data}")
                await ws.send(json.dumps({
                    "id": data["id"],
                    "success": True,
                    "nodeId": "mock-node"
                }))
    except Exception as e:
        pass

async def main():
    await asyncio.gather(mock_figma(8761), mock_figma(8765))

asyncio.run(main())
