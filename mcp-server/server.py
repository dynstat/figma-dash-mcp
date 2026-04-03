"""
Figma MCP Server — Fixed Edition
─────────────────────────────────
KEY FIX: Futures are created on the FastMCP asyncio loop (main thread).
The aiohttp result handler runs on a *different* loop (background thread).
We store a reference to the MCP loop and use call_soon_threadsafe() to
resolve futures from the HTTP thread — the only correct cross-thread approach.

STARTUP FIX: Auto-kill any stale process holding port 8769 so the server
always starts cleanly after IDE reloads.
"""

import asyncio
import logging
import os
import subprocess
import sys
import time
import uuid
from typing import Dict, List, Optional

from aiohttp import web
from mcp.server.fastmcp import FastMCP

# ── Logging ────────────────────────────────────────────────────────────────────
logging.basicConfig(level=logging.INFO, stream=sys.stderr)
log = logging.getLogger("figma-mcp")

# ── State ──────────────────────────────────────────────────────────────────────
mcp = FastMCP("figma-mcp")

pending_commands: list = []                        # commands → Figma plugin
pending_requests: Dict[str, asyncio.Future] = {}  # id → Future

# Reference to the FastMCP event loop (main thread).
# Set on first tool call; used by HTTP thread to resolve futures safely.
_mcp_loop: Optional[asyncio.AbstractEventLoop] = None

RESULT_TIMEOUT = 120.0
HTTP_PORT      = 8769

CORS = {
    "Access-Control-Allow-Origin":  "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
}

# ── HTTP handlers (run on background HTTP loop) ────────────────────────────────

async def handle_poll(request: web.Request) -> web.Response:
    cmds = list(pending_commands)
    pending_commands.clear()
    return web.json_response(cmds, headers=CORS)

async def handle_result(request: web.Request) -> web.Response:
    try:
        data = await request.json()
    except Exception:
        return web.json_response({"ok": False}, headers=CORS)

    req_id = data.get("id")
    if req_id and req_id in pending_requests:
        fut = pending_requests.pop(req_id)
        if not fut.done() and _mcp_loop is not None:
            # ✅ CRITICAL: schedule set_result on the loop that OWNS the future
            _mcp_loop.call_soon_threadsafe(fut.set_result, data)

    return web.json_response({"ok": True}, headers=CORS)

async def handle_options(request: web.Request) -> web.Response:
    return web.Response(headers=CORS)

# ── Bridge ─────────────────────────────────────────────────────────────────────

async def send_to_figma(method: str, params: dict) -> dict:
    global _mcp_loop
    req_id = str(uuid.uuid4())

    loop = asyncio.get_running_loop()
    _mcp_loop = loop                         # capture for HTTP thread

    future = loop.create_future()
    pending_requests[req_id] = future
    pending_commands.append({"id": req_id, "method": method, "params": params})

    # batch_create can take longer (font loads + many elements)
    timeout = 300.0 if method == "batch_create" else RESULT_TIMEOUT

    log.info(f"→ Figma: {method}")
    try:
        result = await asyncio.wait_for(asyncio.shield(future), timeout=timeout)
        log.info(f"← Figma: {method} ✓")
        return result
    except asyncio.TimeoutError:
        pending_requests.pop(req_id, None)
        raise Exception(f"Figma timed out on '{method}' — is the plugin open?")

# ── MCP Tools ──────────────────────────────────────────────────────────────────

@mcp.tool()
async def clear_canvas() -> dict:
    """Remove ALL elements from the current Figma page (clean slate)."""
    return await send_to_figma("clear_canvas", {})


@mcp.tool()
async def create_frame(
    name: str = "Frame", x: int = 0, y: int = 0,
    width: int = 800, height: int = 600,
    hexColor: str = "#FFFFFF", fillOpacity: float = 1.0, opacity: float = 1.0,
    cornerRadius: int = 0,
    stroke: Optional[str] = None, strokeWidth: int = 1, strokeOpacity: float = 1.0,
    shadow: Optional[dict] = None, blur: Optional[float] = None,
    gradient: Optional[dict] = None, clipsContent: bool = True,
) -> dict:
    """
    Create a Figma Frame (artboard/container).

    Args:
        name, x, y, width, height: basics
        hexColor: fill hex e.g. '#0D1117'
        fillOpacity: 0–1 (use 0.05–0.15 for glass panes)
        cornerRadius: rounded corners px
        stroke/strokeWidth/strokeOpacity: border
        shadow: {color, x, y, blur, spread, opacity}
        blur: layer blur radius
        gradient: {angle:0-360, stops:[{color,position,opacity}]}
    """
    p: dict = dict(name=name, x=x, y=y, width=width, height=height,
                   hexColor=hexColor, fillOpacity=fillOpacity, opacity=opacity,
                   cornerRadius=cornerRadius, clipsContent=clipsContent)
    if stroke:   p.update(stroke=stroke, strokeWidth=strokeWidth, strokeOpacity=strokeOpacity)
    if shadow:   p["shadow"]   = shadow
    if blur:     p["blur"]     = blur
    if gradient: p["gradient"] = gradient
    return await send_to_figma("create_frame", p)


@mcp.tool()
async def create_rectangle(
    x: int = 0, y: int = 0, width: int = 100, height: int = 100,
    hexColor: str = "#FF0000", fillOpacity: float = 1.0, opacity: float = 1.0,
    cornerRadius: int = 0,
    stroke: Optional[str] = None, strokeWidth: int = 1, strokeOpacity: float = 1.0,
    shadow: Optional[dict] = None, innerShadow: Optional[dict] = None,
    blur: Optional[float] = None, backgroundBlur: Optional[float] = None,
    gradient: Optional[dict] = None, noFill: bool = False,
    name: str = "Rectangle",
) -> dict:
    """
    Create a styled rectangle. Full glassmorphism support.

    Glassmorphism recipe:
      hexColor='#FFFFFF', fillOpacity=0.08, cornerRadius=16,
      stroke='#FFFFFF', strokeOpacity=0.15, strokeWidth=1,
      backgroundBlur=20,
      shadow={color:'#000',x:0,y:8,blur:32,spread:0,opacity:0.4}
    """
    p: dict = dict(x=x, y=y, width=width, height=height, hexColor=hexColor,
                   fillOpacity=fillOpacity, opacity=opacity, cornerRadius=cornerRadius,
                   noFill=noFill, name=name)
    if stroke:      p.update(stroke=stroke, strokeWidth=strokeWidth, strokeOpacity=strokeOpacity)
    if shadow:      p["shadow"]          = shadow
    if innerShadow: p["innerShadow"]     = innerShadow
    if blur:        p["blur"]            = blur
    if backgroundBlur: p["backgroundBlur"] = backgroundBlur
    if gradient:    p["gradient"]        = gradient
    return await send_to_figma("create_rectangle", p)


@mcp.tool()
async def create_text(
    content: str = "Text", x: int = 0, y: int = 0,
    hexColor: str = "#FFFFFF", fontSize: int = 16, fontStyle: str = "Regular",
    opacity: float = 1.0, textAlign: str = "left",
    letterSpacing: float = 0, lineHeight: Optional[float] = None,
    width: Optional[int] = None, name: str = "Text",
) -> dict:
    """
    Create a text node with full typography control.

    fontStyle: 'Regular'|'Medium'|'SemiBold'|'Bold'|'ExtraBold'|'Light'
    fontSize: 10-14 captions, 16-20 body, 24-48 headings, 56-96 hero
    letterSpacing: 1-4 for uppercase labels
    """
    p: dict = dict(content=content, x=x, y=y, hexColor=hexColor,
                   fontSize=fontSize, fontStyle=fontStyle, opacity=opacity,
                   textAlign=textAlign, letterSpacing=letterSpacing, name=name)
    if lineHeight: p["lineHeight"] = lineHeight
    if width:      p["width"]      = width
    return await send_to_figma("create_text", p)


@mcp.tool()
async def create_ellipse(
    x: int = 0, y: int = 0, width: int = 50, height: int = 50,
    hexColor: str = "#FF0000", fillOpacity: float = 1.0, opacity: float = 1.0,
    stroke: Optional[str] = None, strokeWidth: int = 1, strokeOpacity: float = 1.0,
    shadow: Optional[dict] = None, gradient: Optional[dict] = None,
    noFill: bool = False, name: str = "Ellipse",
) -> dict:
    """Create a circle or ellipse. Equal width/height = perfect circle."""
    p: dict = dict(x=x, y=y, width=width, height=height, hexColor=hexColor,
                   fillOpacity=fillOpacity, opacity=opacity, noFill=noFill, name=name)
    if stroke:   p.update(stroke=stroke, strokeWidth=strokeWidth, strokeOpacity=strokeOpacity)
    if shadow:   p["shadow"]   = shadow
    if gradient: p["gradient"] = gradient
    return await send_to_figma("create_ellipse", p)


@mcp.tool()
async def create_line(
    x: int = 0, y: int = 0, width: int = 200,
    stroke: str = "#FFFFFF", strokeWidth: int = 1, strokeOpacity: float = 0.15,
    opacity: float = 1.0, name: str = "Line",
) -> dict:
    """Create a horizontal divider line."""
    return await send_to_figma("create_line", dict(
        x=x, y=y, width=width, stroke=stroke,
        strokeWidth=strokeWidth, strokeOpacity=strokeOpacity,
        opacity=opacity, name=name))


@mcp.tool()
async def batch_create(elements: List[dict]) -> dict:
    """
    Create MULTIPLE Figma elements in a SINGLE round-trip.
    THIS IS THE PRIMARY TOOL — always prefer this over individual calls.

    Each element dict needs a 'type' key.
    Supported types: "frame"|"rectangle"|"rect"|"ellipse"|"circle"|"text"|"line"

    ── Shape properties ───────────────────────────────────────────────────────
      fill / hexColor   hex       solid fill  e.g. "#1A1D2E"
      fillOpacity       0–1       use 0.05–0.15 for glass
      noFill            bool      transparent (e.g. donut rings)
      gradient          dict      {angle, stops:[{color,position,opacity}]}
      cornerRadius      int       rounded corners px
      stroke            hex       border color
      strokeWidth       int       border px
      strokeOpacity     0–1       subtle border e.g. 0.12
      opacity           0–1       node opacity

    ── Effects ────────────────────────────────────────────────────────────────
      shadow        {color,x,y,blur,spread,opacity}  drop shadow
      innerShadow   {color,x,y,blur,spread,opacity}  inner shadow
      blur          float   layer blur
      backgroundBlur float  frosted glass blur (combine with fillOpacity<1)

    ── Text properties ────────────────────────────────────────────────────────
      content / text   string    text
      color / hexColor hex       text color
      fontSize         int       px
      fontStyle        string    Regular|Medium|SemiBold|Bold|ExtraBold|Light
      textAlign        string    left|center|right
      letterSpacing    float     px (1–4 for uppercase labels)
      lineHeight       float     px

    ── Glassmorphism card recipe ───────────────────────────────────────────────
    {
      "type":"rectangle", "fill":"#FFFFFF", "fillOpacity":0.08,
      "cornerRadius":16, "stroke":"#FFFFFF", "strokeOpacity":0.12,
      "backgroundBlur":20,
      "shadow":{"color":"#000","x":0,"y":8,"blur":32,"spread":0,"opacity":0.4}
    }

    Returns: {success, nodeIds, count, errors}
    """
    return await send_to_figma("batch_create", {"elements": elements})


# ── HTTP server ────────────────────────────────────────────────────────────────

async def run_http_server():
    app = web.Application()
    app.router.add_get("/poll",              handle_poll)
    app.router.add_post("/result",           handle_result)
    app.router.add_route("OPTIONS", "/poll", handle_options)
    app.router.add_route("OPTIONS", "/result", handle_options)

    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "localhost", HTTP_PORT)
    await site.start()
    log.info(f"HTTP bridge → http://localhost:{HTTP_PORT}")
    await asyncio.Future()   # run forever


def free_port(port: int) -> None:
    """Kill any process currently listening on `port` (Windows)."""
    try:
        result = subprocess.run(
            ["netstat", "-ano"], capture_output=True, text=True, timeout=5
        )
        my_pid = os.getpid()
        for line in result.stdout.splitlines():
            if f":{port}" in line and ("LISTENING" in line or "ESTABLISHED" in line):
                parts = line.split()
                try:
                    pid = int(parts[-1])
                    if pid != my_pid and pid > 0:
                        subprocess.run(
                            ["taskkill", "/F", "/PID", str(pid)],
                            capture_output=True, timeout=5
                        )
                        log.info(f"Freed port {port} — killed PID {pid}")
                        time.sleep(0.5)   # let the OS release the socket
                except (ValueError, IndexError):
                    pass
    except Exception as e:
        log.warning(f"free_port({port}) failed: {e}")


def start_servers():
    import threading

    # ── Kill any stale server holding our port ─────────────────────────────
    free_port(HTTP_PORT)

    http_loop = asyncio.new_event_loop()

    def _http_thread():
        asyncio.set_event_loop(http_loop)
        http_loop.run_until_complete(run_http_server())

    t = threading.Thread(target=_http_thread, daemon=True)
    t.start()

    # Give the HTTP server a moment to bind before MCP starts
    time.sleep(0.8)
    log.info("Starting FastMCP (stdio)…")
    mcp.run(transport="stdio")


if __name__ == "__main__":
    start_servers()

