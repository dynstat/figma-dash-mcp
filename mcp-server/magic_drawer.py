import asyncio
import websockets
import json

async def handler(websocket):
    print("Figma connected to MAGIC port 8769!")
    
    # 1. Red Frame
    await websocket.send(json.dumps({
        "id": "1",
        "method": "create_frame",
        "params": {"name": "Red Frame", "width": 500, "height": 500, "hexColor": "#FF0000", "x": 0, "y": 0}
    }))
    
    # 2. Blue Rectangle
    await websocket.send(json.dumps({
        "id": "2",
        "method": "create_rectangle",
        "params": {"width": 200, "height": 200, "hexColor": "#0000FF", "x": 150, "y": 150}
    }))
    
    # 3. Text
    await websocket.send(json.dumps({
        "id": "3",
        "method": "create_text",
        "params": {"content": "Hello from AI!", "hexColor": "#FFFFFF", "x": 200, "y": 250}
    }))
    
    print("Done drawing!")
    # Keep alive so plugin doesn't spam disconnects
    while True:
        await websocket.recv()

async def main():
    async with websockets.serve(handler, "localhost", 8769):
        print("Magic server listening on 8769...")
        await asyncio.Future()

asyncio.run(main())
