figma.showUI(__html__, { width: 300, height: 120 });

// ─── Color Utils ───────────────────────────────────────────────────────────────

function hexToRgb(hex) {
  if (!hex) return { r: 0, g: 0, b: 0 };
  hex = String(hex).replace('#', '');
  if (hex.length === 3) {
    hex = hex[0]+hex[0]+hex[1]+hex[1]+hex[2]+hex[2];
  }
  return {
    r: parseInt(hex.substring(0, 2), 16) / 255,
    g: parseInt(hex.substring(2, 4), 16) / 255,
    b: parseInt(hex.substring(4, 6), 16) / 255
  };
}

// ─── Fill Builder ──────────────────────────────────────────────────────────────

function applyFill(node, p) {
  if (p.noFill) { node.fills = []; return; }

  // Gradient fill
  if (p.gradient && p.gradient.stops && p.gradient.stops.length >= 2) {
    var angle = ((p.gradient.angle || 0) - 90) * Math.PI / 180;
    var cos = Math.cos(angle);
    var sin = Math.sin(angle);
    var stops = [];
    for (var i = 0; i < p.gradient.stops.length; i++) {
      var s = p.gradient.stops[i];
      var c = hexToRgb(s.color);
      stops.push({
        position: s.position !== undefined ? s.position : i / (p.gradient.stops.length - 1),
        color: { r: c.r, g: c.g, b: c.b, a: s.opacity !== undefined ? s.opacity : 1 }
      });
    }
    node.fills = [{
      type: 'GRADIENT_LINEAR',
      gradientTransform: [
        [cos, sin, 0.5 - cos * 0.5 - sin * 0.5],
        [-sin, cos, 0.5 + sin * 0.5 - cos * 0.5]
      ],
      gradientStops: stops
    }];
    return;
  }

  // Solid fill
  var colorHex = p.fill || p.hexColor;
  if (colorHex) {
    var rgb = hexToRgb(colorHex);
    var fillOp = p.fillOpacity !== undefined ? p.fillOpacity : 1;
    node.fills = [{ type: 'SOLID', color: rgb, opacity: fillOp }];
  }
}

// ─── Stroke Builder ────────────────────────────────────────────────────────────

function applyStroke(node, p) {
  if (!p.stroke) return;
  var rgb = hexToRgb(p.stroke);
  var sOp = p.strokeOpacity !== undefined ? p.strokeOpacity : 1;
  node.strokes = [{ type: 'SOLID', color: rgb, opacity: sOp }];
  node.strokeWeight = p.strokeWidth || 1;
  node.strokeAlign = p.strokeAlign || 'INSIDE';
}

// ─── Effects Builder ───────────────────────────────────────────────────────────

function applyEffects(node, p) {
  var effects = [];

  // top-level shadow shortcut
  if (p.shadow) {
    var s = p.shadow;
    var sc = hexToRgb(s.color || '#000000');
    effects.push({
      type: 'DROP_SHADOW',
      color: { r: sc.r, g: sc.g, b: sc.b, a: s.opacity !== undefined ? s.opacity : 0.3 },
      offset: { x: s.x || 0, y: s.y !== undefined ? s.y : 4 },
      radius: s.blur !== undefined ? s.blur : 8,
      spread: s.spread || 0,
      visible: true,
      blendMode: 'NORMAL'
    });
  }

  if (p.innerShadow) {
    var s = p.innerShadow;
    var sc = hexToRgb(s.color || '#000000');
    effects.push({
      type: 'INNER_SHADOW',
      color: { r: sc.r, g: sc.g, b: sc.b, a: s.opacity !== undefined ? s.opacity : 0.2 },
      offset: { x: s.x || 0, y: s.y !== undefined ? s.y : 2 },
      radius: s.blur !== undefined ? s.blur : 4,
      spread: s.spread || 0,
      visible: true,
      blendMode: 'NORMAL'
    });
  }

  // effects object
  if (p.effects) {
    var ef = p.effects;
    if (ef.shadow) {
      var s = ef.shadow;
      var sc = hexToRgb(s.color || '#000000');
      effects.push({
        type: 'DROP_SHADOW',
        color: { r: sc.r, g: sc.g, b: sc.b, a: s.opacity !== undefined ? s.opacity : 0.3 },
        offset: { x: s.x || 0, y: s.y !== undefined ? s.y : 4 },
        radius: s.blur !== undefined ? s.blur : 8,
        spread: s.spread || 0,
        visible: true,
        blendMode: 'NORMAL'
      });
    }
    if (ef.innerShadow) {
      var s = ef.innerShadow;
      var sc = hexToRgb(s.color || '#000000');
      effects.push({
        type: 'INNER_SHADOW',
        color: { r: sc.r, g: sc.g, b: sc.b, a: s.opacity !== undefined ? s.opacity : 0.2 },
        offset: { x: s.x || 0, y: s.y !== undefined ? s.y : 2 },
        radius: s.blur !== undefined ? s.blur : 4,
        spread: s.spread || 0,
        visible: true,
        blendMode: 'NORMAL'
      });
    }
    if (ef.blur !== undefined) {
      effects.push({ type: 'LAYER_BLUR', radius: ef.blur, visible: true });
    }
    if (ef.backgroundBlur !== undefined) {
      effects.push({ type: 'BACKGROUND_BLUR', radius: ef.backgroundBlur, visible: true });
    }
  }

  // top-level blur shortcuts
  if (p.blur !== undefined) {
    effects.push({ type: 'LAYER_BLUR', radius: p.blur, visible: true });
  }
  if (p.backgroundBlur !== undefined) {
    effects.push({ type: 'BACKGROUND_BLUR', radius: p.backgroundBlur, visible: true });
  }

  if (effects.length > 0) node.effects = effects;
}

// ─── Common Props ──────────────────────────────────────────────────────────────

function applyCommon(node, p) {
  if (p.opacity !== undefined) node.opacity = p.opacity;
  if (p.name) node.name = p.name;
  if (p.visible !== undefined) node.visible = p.visible;
  applyStroke(node, p);
  applyEffects(node, p);
}

// ─── Element Factories ─────────────────────────────────────────────────────────

function makeRect(p) {
  var rect = figma.createRectangle();
  rect.resize(p.width || 100, p.height || 100);
  rect.x = p.x || 0;
  rect.y = p.y || 0;
  if (p.cornerRadius !== undefined) {
    try { rect.cornerRadius = p.cornerRadius; } catch(e) {}
  }
  if (p.topLeftRadius || p.topRightRadius || p.bottomRightRadius || p.bottomLeftRadius) {
    try {
      rect.topLeftRadius    = p.topLeftRadius    || 0;
      rect.topRightRadius   = p.topRightRadius   || 0;
      rect.bottomRightRadius= p.bottomRightRadius|| 0;
      rect.bottomLeftRadius = p.bottomLeftRadius || 0;
    } catch(e) {}
  }
  applyFill(rect, p);
  applyCommon(rect, p);
  figma.currentPage.appendChild(rect);
  return rect;
}

function makeFrame(p) {
  var frame = figma.createFrame();
  frame.resize(p.width || 100, p.height || 100);
  frame.x = p.x || 0;
  frame.y = p.y || 0;
  if (p.name) frame.name = p.name;
  if (p.cornerRadius !== undefined) {
    try { frame.cornerRadius = p.cornerRadius; } catch(e) {}
  }
  if (p.clipsContent !== undefined) frame.clipsContent = p.clipsContent;
  applyFill(frame, p);
  applyCommon(frame, p);
  figma.currentPage.appendChild(frame);
  return frame;
}

function makeEllipse(p) {
  var el = figma.createEllipse();
  el.resize(p.width || 50, p.height || 50);
  el.x = p.x || 0;
  el.y = p.y || 0;
  applyFill(el, p);
  applyCommon(el, p);
  figma.currentPage.appendChild(el);
  return el;
}

function makeLine(p) {
  var line = figma.createLine();
  line.x = p.x || 0;
  line.y = p.y || 0;
  line.resize(p.width || 100, 0);
  if (p.name) line.name = p.name;
  if (p.opacity !== undefined) line.opacity = p.opacity;
  if (p.stroke) {
    var rgb = hexToRgb(p.stroke);
    line.strokes = [{
      type: 'SOLID',
      color: rgb,
      opacity: p.strokeOpacity !== undefined ? p.strokeOpacity : 1
    }];
    line.strokeWeight = p.strokeWidth || 1;
  } else if (p.hexColor) {
    var rgb = hexToRgb(p.hexColor);
    line.strokes = [{ type: 'SOLID', color: rgb, opacity: 1 }];
    line.strokeWeight = p.strokeWidth || 1;
  }
  figma.currentPage.appendChild(line);
  return line;
}

async function makeText(p) {
  var text = figma.createText();
  var family = p.fontFamily || 'Inter';
  var style   = p.fontStyle  || 'Regular';

  // try requested font, fall back to Inter Regular
  try {
    await figma.loadFontAsync({ family: family, style: style });
  } catch(e) {
    try {
      await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
    } catch(e2) {}
    family = 'Inter';
    style  = 'Regular';
  }

  text.fontName  = { family: family, style: style };
  text.characters = p.content || p.text || '';
  text.x = p.x || 0;
  text.y = p.y || 0;

  if (p.fontSize) text.fontSize = p.fontSize;

  var colorHex = p.color || p.hexColor;
  if (colorHex) {
    var rgb = hexToRgb(colorHex);
    var op  = p.colorOpacity !== undefined ? p.colorOpacity : 1;
    text.fills = [{ type: 'SOLID', color: rgb, opacity: op }];
  }

  try {
    if (p.textAlign) {
      var map = { left:'LEFT', center:'CENTER', right:'RIGHT', justified:'JUSTIFIED' };
      text.textAlignHorizontal = map[p.textAlign] || 'LEFT';
    }
    if (p.letterSpacing !== undefined && p.letterSpacing !== 0) {
      text.letterSpacing = { value: p.letterSpacing, unit: 'PIXELS' };
    }
    if (p.lineHeight) {
      text.lineHeight = { value: p.lineHeight, unit: 'PIXELS' };
    }
    if (p.width) {
      text.textAutoResize = 'HEIGHT';
      text.resize(p.width, text.height);
    }
  } catch(e) {}

  applyCommon(text, p);
  figma.currentPage.appendChild(text);
  return text;
}

// ─── Dispatch single element by type ──────────────────────────────────────────

async function dispatchElement(el) {
  var t = (el.type || 'rectangle').toLowerCase();
  if (t === 'frame')                          return makeFrame(el);
  if (t === 'rectangle' || t === 'rect')      return makeRect(el);
  if (t === 'ellipse'   || t === 'circle')    return makeEllipse(el);
  if (t === 'line'      || t === 'divider')   return makeLine(el);
  if (t === 'text'      || t === 'label')     return await makeText(el);
  return null;
}

// ─── Message Handler ───────────────────────────────────────────────────────────

figma.ui.onmessage = async function(msg) {
  if (msg.type === 'connection-status') {
    if (msg.connected) figma.notify('⚡ MCP Connected', { timeout: 1500 });
    return;
  }

  if (msg.type !== 'mcp-tool-call') return;

  var id     = msg.payload.id;
  var method = msg.payload.method;
  var p      = msg.payload.params || {};
  var result = { id: id, success: false };

  try {
    // ── clear_canvas ──
    if (method === 'clear_canvas') {
      var nodes = figma.currentPage.children.slice();
      for (var i = 0; i < nodes.length; i++) nodes[i].remove();
      result = { id: id, success: true, cleared: nodes.length };
    }

    // ── create_frame ──
    else if (method === 'create_frame') {
      var node = makeFrame(p);
      result = { id: id, success: true, nodeId: node.id };
    }

    // ── create_rectangle ──
    else if (method === 'create_rectangle') {
      var node = makeRect(p);
      result = { id: id, success: true, nodeId: node.id };
    }

    // ── create_text ──
    else if (method === 'create_text') {
      var node = await makeText(p);
      result = { id: id, success: true, nodeId: node.id };
    }

    // ── create_ellipse ──
    else if (method === 'create_ellipse') {
      var node = makeEllipse(p);
      result = { id: id, success: true, nodeId: node.id };
    }

    // ── create_line ──
    else if (method === 'create_line') {
      var node = makeLine(p);
      result = { id: id, success: true, nodeId: node.id };
    }

    // ── batch_create  (THE POWER TOOL) ──
    else if (method === 'batch_create') {
      var elements = p.elements || [];
      var nodeIds  = [];
      var errors   = [];

      // ① Pre-load every unique font needed by text elements (ONE await per family/style)
      var fontMap = {};
      for (var i = 0; i < elements.length; i++) {
        var el = elements[i];
        if (el.type === 'text' || el.type === 'label') {
          var fam = el.fontFamily || 'Inter';
          var sty = el.fontStyle  || 'Regular';
          var fk  = fam + '|' + sty;
          if (!fontMap[fk]) {
            fontMap[fk] = { family: fam, style: sty };
          }
        }
      }
      for (var fk in fontMap) {
        try {
          await figma.loadFontAsync(fontMap[fk]);
        } catch(e) {
          // fall back silently to Inter Regular
          try { await figma.loadFontAsync({ family: 'Inter', style: 'Regular' }); } catch(e2) {}
        }
      }

      // ② Create all elements (fonts are now cached — no async stalls)
      for (var i = 0; i < elements.length; i++) {
        try {
          var node = await dispatchElement(elements[i]);
          if (node) nodeIds.push(node.id);
        } catch(e) {
          errors.push({ index: i, type: elements[i].type, error: e.toString() });
        }
      }
      result = {
        id: id, success: true,
        nodeIds: nodeIds, count: nodeIds.length,
        errors: errors
      };
    }

    else {
      result = { id: id, success: false, error: 'Unknown method: ' + method };
    }

  } catch(err) {
    result = { id: id, success: false, error: err.toString() };
  }

  figma.ui.postMessage({ type: 'mcp-tool-result', result: result });
};
