import asyncio
import json
import logging
import uuid
import sys
from typing import Dict, Any
from aiohttp import web
from aiohttp.web_middlewares import middleware

import websockets
from mcp.server.fastmcp import FastMCP

# Setup logging that doesn't interfere with stdio (which MCP uses)
logging.basicConfig(level=logging.INFO, stream=sys.stderr)
logger = logging.getLogger("figma-mcp")

mcp = FastMCP("figma-server")

# Queue of commands waiting for Figma to pick up
pending_commands: list = []
# Map of request ID → Future to receive the result
pending_requests: Dict[str, asyncio.Future] = {}
# The running event loop (set at startup)
main_loop: asyncio.AbstractEventLoop = None

# ── HTTP handlers ──────────────────────────────────────────────────────────────

async def handle_poll(request):
    """Figma plugin polls this to get pending commands."""
    cmds = list(pending_commands)
    pending_commands.clear()
    resp = web.json_response(cmds)
    resp.headers['Access-Control-Allow-Origin'] = '*'
    return resp

async def handle_result(request):
    """Figma plugin POSTs results back here."""
    data = await request.json()
    req_id = data.get("id")
    if req_id and req_id in pending_requests:
        fut = pending_requests.pop(req_id)
        if not fut.done():
            fut.set_result(data)
    resp = web.json_response({"ok": True})
    resp.headers['Access-Control-Allow-Origin'] = '*'
    return resp

async def handle_options(request):
    """Handle CORS preflight."""
    resp = web.Response()
    resp.headers['Access-Control-Allow-Origin'] = '*'
    resp.headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
    resp.headers['Access-Control-Allow-Headers'] = 'Content-Type'
    return resp

async def send_to_figma(method: str, params: dict):
    req_id = str(uuid.uuid4())
    loop = asyncio.get_running_loop()
    future = loop.create_future()
    pending_requests[req_id] = future

    pending_commands.append({
        "id": req_id,
        "method": method,
        "params": params
    })

    logger.info(f"Queued {method} for Figma, waiting for result...")
    try:
        response = await asyncio.wait_for(future, timeout=30.0)
        return response
    except asyncio.TimeoutError:
        pending_requests.pop(req_id, None)
        raise Exception("Request to Figma timed out — is the plugin open?")

# ── MCP Tools ─────────────────────────────────────────────────────────────────

@mcp.tool()
async def create_rectangle(x: int = 0, y: int = 0, width: int = 100, height: int = 100, hexColor: str = "#FF0000") -> str:
    """Create a rectangle in the active Figma page.
    Args:
        x: X coordinate
        y: Y coordinate
        width: Width of the rectangle
        height: Height of the rectangle
        hexColor: Hex color string e.g. '#FF0000'
    """
    res = await send_to_figma("create_rectangle", {
        "x": x, "y": y, "width": width, "height": height, "hexColor": hexColor
    })
    return f"Rectangle creation status: {res}"

@mcp.tool()
async def create_text(content: str, x: int = 0, y: int = 0, hexColor: str = "#000000") -> str:
    """Create a text node in the active Figma page.
    Args:
        content: The text to display
        x: X coordinate
        y: Y coordinate
        hexColor: Hex color string
    """
    res = await send_to_figma("create_text", {
        "content": content, "x": x, "y": y, "hexColor": hexColor
    })
    return f"Text creation status: {res}"

@mcp.tool()
async def create_frame(name: str = "App Frame", x: int = 0, y: int = 0, width: int = 800, height: int = 600, hexColor: str = "#FFFFFF") -> str:
    """Create a frame in the active Figma page. Use this as a container for designs.
    Args:
        name: Name of the frame
        x: X coordinate
        y: Y coordinate
        width: Width of the frame
        height: Height of the frame
        hexColor: Hex background color string
    """
    res = await send_to_figma("create_frame", {
        "name": name, "x": x, "y": y, "width": width, "height": height, "hexColor": hexColor
    })
    return f"Frame creation status: {res}"

# ── Server startup ─────────────────────────────────────────────────────────────

async def run_http_server():
    app = web.Application()
    app.router.add_get('/poll', handle_poll)
    app.router.add_post('/result', handle_result)
    app.router.add_route('OPTIONS', '/poll', handle_options)
    app.router.add_route('OPTIONS', '/result', handle_options)

    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, 'localhost', 8769)
    await site.start()
    logger.info("HTTP server running on http://localhost:8769")
    await asyncio.Future()  # run forever

def start_servers():
    import threading
    loop = asyncio.new_event_loop()

    def run_http():
        asyncio.set_event_loop(loop)
        loop.run_until_complete(run_http_server())

    thread = threading.Thread(target=run_http, daemon=True)
    thread.start()

    logger.info("Starting MCP server via stdio...")
    mcp.run(transport="stdio")

if __name__ == "__main__":
    start_servers()
