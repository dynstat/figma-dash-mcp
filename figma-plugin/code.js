figma.showUI(__html__, { width: 300, height: 120 });

// ── Plugin version (single source of truth) ────────────────────────────────
var PLUGIN_VERSION = '1.1.0';
figma.ui.postMessage({ type: 'plugin-version', version: PLUGIN_VERSION });


// ─── Color Utilities ───────────────────────────────────────────────────────────

function hexToRgb(hex) {
  if (!hex) return { r: 0, g: 0, b: 0 };
  hex = String(hex).replace('#', '');
  if (hex.length === 3) hex = hex[0]+hex[0]+hex[1]+hex[1]+hex[2]+hex[2];
  return {
    r: parseInt(hex.substring(0, 2), 16) / 255,
    g: parseInt(hex.substring(2, 4), 16) / 255,
    b: parseInt(hex.substring(4, 6), 16) / 255
  };
}

// ─── Fill ─────────────────────────────────────────────────────────────────────

function applyFill(node, p) {
  if (p.noFill) { node.fills = []; return; }

  // Linear gradient
  if (p.gradient && p.gradient.stops && p.gradient.stops.length >= 2) {
    var angle = ((p.gradient.angle || 0) - 90) * Math.PI / 180;
    var cos = Math.cos(angle), sin = Math.sin(angle);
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
        [cos, sin,  0.5 - cos * 0.5 - sin * 0.5],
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
    node.fills = [{ type: 'SOLID', color: rgb, opacity: p.fillOpacity !== undefined ? p.fillOpacity : 1 }];
  }
}

// ─── Stroke ───────────────────────────────────────────────────────────────────

function applyStroke(node, p) {
  if (!p.stroke) return;
  var rgb = hexToRgb(p.stroke);
  node.strokes = [{ type: 'SOLID', color: rgb, opacity: p.strokeOpacity !== undefined ? p.strokeOpacity : 1 }];
  node.strokeWeight = p.strokeWidth || 1;
  node.strokeAlign = p.strokeAlign || 'INSIDE';
}

// ─── Effects ──────────────────────────────────────────────────────────────────

function applyEffects(node, p) {
  var effects = [];

  function addShadow(s, type) {
    var sc = hexToRgb(s.color || '#000000');
    effects.push({
      type: type || 'DROP_SHADOW',
      color: { r: sc.r, g: sc.g, b: sc.b, a: s.opacity !== undefined ? s.opacity : 0.3 },
      offset: { x: s.x || 0, y: s.y !== undefined ? s.y : 4 },
      radius: s.blur !== undefined ? s.blur : 8,
      spread: s.spread || 0,
      visible: true,
      blendMode: 'NORMAL'
    });
  }

  if (p.shadow)      addShadow(p.shadow);
  if (p.innerShadow) addShadow(p.innerShadow, 'INNER_SHADOW');

  if (p.effects) {
    var ef = p.effects;
    if (ef.shadow)      addShadow(ef.shadow);
    if (ef.innerShadow) addShadow(ef.innerShadow, 'INNER_SHADOW');
    if (ef.blur !== undefined)           effects.push({ type: 'LAYER_BLUR',      radius: ef.blur,            visible: true });
    if (ef.backgroundBlur !== undefined) effects.push({ type: 'BACKGROUND_BLUR', radius: ef.backgroundBlur, visible: true });
  }

  if (p.blur !== undefined)            effects.push({ type: 'LAYER_BLUR',      radius: p.blur,            visible: true });
  if (p.backgroundBlur !== undefined)  effects.push({ type: 'BACKGROUND_BLUR', radius: p.backgroundBlur, visible: true });

  if (effects.length) node.effects = effects;
}

// ─── Common Props ─────────────────────────────────────────────────────────────

function applyCommon(node, p) {
  if (p.opacity  !== undefined) node.opacity = p.opacity;
  if (p.visible  !== undefined) node.visible = p.visible;
  if (p.name)                   node.name    = p.name;
  applyStroke(node, p);
  applyEffects(node, p);
}

// ─── Element Factories — all accept an optional `parent` node ─────────────────

function makeRect(p, parent) {
  var rect = figma.createRectangle();
  (parent || figma.currentPage).appendChild(rect);
  rect.resize(p.width || 100, p.height || 100);
  rect.x = p.x || 0;
  rect.y = p.y || 0;
  if (p.cornerRadius !== undefined) {
    try { rect.cornerRadius = p.cornerRadius; } catch(e) {}
  }
  applyFill(rect, p);
  applyCommon(rect, p);
  return rect;
}

function makeFrame(p, parent) {
  var frame = figma.createFrame();
  (parent || figma.currentPage).appendChild(frame);
  frame.resize(p.width || 100, p.height || 100);
  frame.x = p.x || 0;
  frame.y = p.y || 0;
  if (p.name)                   frame.name         = p.name;
  if (p.cornerRadius !== undefined) { try { frame.cornerRadius = p.cornerRadius; } catch(e) {} }
  if (p.clipsContent !== undefined) frame.clipsContent = p.clipsContent;
  applyFill(frame, p);
  applyCommon(frame, p);
  return frame;
}

function makeEllipse(p, parent) {
  var el = figma.createEllipse();
  (parent || figma.currentPage).appendChild(el);
  el.resize(p.width || 50, p.height || 50);
  el.x = p.x || 0;
  el.y = p.y || 0;

  // ── Arc / Donut / Pie segment support ───────────────────────────────────
  // arcStartAngle / arcEndAngle  : degrees, 0 = top (12 o'clock), clockwise
  // arcInnerRadius               : 0 = full pie, 0.5–0.8 = donut thickness
  if (p.arcStartAngle !== undefined || p.arcEndAngle !== undefined || p.arcInnerRadius !== undefined) {
    try {
      var startDeg = p.arcStartAngle !== undefined ? p.arcStartAngle : 0;
      var endDeg   = p.arcEndAngle   !== undefined ? p.arcEndAngle   : 360;
      // Figma arcData uses radians, 0 = right (3 o'clock), counter-clockwise positive
      // We expose degrees where 0 = top (12 o'clock), clockwise — so convert:
      var toFigmaRad = function(deg) { return (deg - 90) * Math.PI / 180; };
      el.arcData = {
        startingAngle: toFigmaRad(startDeg),
        endingAngle:   toFigmaRad(endDeg),
        innerRadius:   p.arcInnerRadius !== undefined ? p.arcInnerRadius : 0
      };
    } catch(e) { /* older plugin API – ignore */ }
  }

  applyFill(el, p);
  applyCommon(el, p);
  return el;
}

function makeLine(p, parent) {
  var line = figma.createLine();
  (parent || figma.currentPage).appendChild(line);
  line.x = p.x || 0;
  line.y = p.y || 0;
  line.resize(p.width || 100, 0);
  var strokeColor = p.stroke || p.hexColor || '#FFFFFF';
  line.strokes = [{ type: 'SOLID', color: hexToRgb(strokeColor), opacity: p.strokeOpacity !== undefined ? p.strokeOpacity : 1 }];
  line.strokeWeight = p.strokeWidth || 1;
  if (p.name)    line.name    = p.name;
  if (p.opacity !== undefined) line.opacity = p.opacity;
  return line;
}

// ─── Vector / SVG path ────────────────────────────────────────────────────────
// pathData: any valid SVG path string (M, L, C, Q, Z, etc.)
// Use for: wavy charts, custom icons, area fills, any curved shape
// Tip: closed paths (ending with Z) get fill; open paths use stroke only

function makeVector(p, parent) {
  var vector = figma.createVector();
  (parent || figma.currentPage).appendChild(vector);
  vector.x = p.x || 0;
  vector.y = p.y || 0;

  var svgData = p.pathData || p.svgPath || p.data || 'M 0 0';
  vector.vectorPaths = [{
    windingRule: p.windingRule || 'NONZERO',
    data: svgData
  }];

  // Resize to explicit dimensions if provided (scales the vector)
  if (p.width && p.height) {
    try { vector.resize(p.width, p.height); } catch(e) {}
  }

  applyFill(vector, p);
  applyCommon(vector, p);
  return vector;
}

async function makeText(p, parent) {
  var text   = figma.createText();
  (parent || figma.currentPage).appendChild(text);

  var family = p.fontFamily || 'Inter';
  var style  = p.fontStyle  || 'Regular';

  try {
    await figma.loadFontAsync({ family: family, style: style });
  } catch(e) {
    try { await figma.loadFontAsync({ family: 'Inter', style: 'Regular' }); } catch(e2) {}
    family = 'Inter'; style = 'Regular';
  }

  text.fontName   = { family: family, style: style };
  text.characters = p.content || p.text || '';
  text.x = p.x || 0;
  text.y = p.y || 0;

  if (p.fontSize) text.fontSize = p.fontSize;

  var colorHex = p.color || p.hexColor;
  if (colorHex) {
    var rgb = hexToRgb(colorHex);
    text.fills = [{ type: 'SOLID', color: rgb, opacity: p.colorOpacity !== undefined ? p.colorOpacity : 1 }];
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
  return text;
}

// ─── Recursive element dispatcher ─────────────────────────────────────────────
// Supports nested `children` arrays in any frame element for full design trees.

async function dispatchElement(el, parent) {
  var t = (el.type || 'rectangle').toLowerCase();
  var node = null;

  if (t === 'frame') {
    node = makeFrame(el, parent);
    // Recursively draw children inside this frame
    if (el.children && el.children.length) {
      for (var i = 0; i < el.children.length; i++) {
        await dispatchElement(el.children[i], node);
      }
    }
  }
  else if (t === 'rectangle' || t === 'rect')              node = makeRect(el, parent);
  else if (t === 'ellipse'   || t === 'circle')            node = makeEllipse(el, parent);
  else if (t === 'line'      || t === 'divider')           node = makeLine(el, parent);
  else if (t === 'text'      || t === 'label')             node = await makeText(el, parent);
  else if (t === 'vector'    || t === 'path' || t === 'svg') node = makeVector(el, parent);

  return node;
}

// ─── Recursive font collector ─────────────────────────────────────────────────

function collectFonts(elements, fontMap) {
  for (var i = 0; i < elements.length; i++) {
    var el = elements[i];
    if (el.type === 'text' || el.type === 'label') {
      var fam = el.fontFamily || 'Inter';
      var sty = el.fontStyle  || 'Regular';
      fontMap[fam + '|' + sty] = { family: fam, style: sty };
    }
    if (el.children && el.children.length) {
      collectFonts(el.children, fontMap);
    }
  }
}

// ─── Message Handler ──────────────────────────────────────────────────────────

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

    // ── clear_canvas ───────────────────────────────────────────────────────
    if (method === 'clear_canvas') {
      var nodes = figma.currentPage.children.slice();
      for (var i = 0; i < nodes.length; i++) nodes[i].remove();
      result = { id: id, success: true, cleared: nodes.length };
    }

    // ── create_frame ───────────────────────────────────────────────────────
    else if (method === 'create_frame') {
      var node = makeFrame(p);
      result = { id: id, success: true, nodeId: node.id };
    }

    // ── create_rectangle ──────────────────────────────────────────────────
    else if (method === 'create_rectangle') {
      var node = makeRect(p);
      result = { id: id, success: true, nodeId: node.id };
    }

    // ── create_text ───────────────────────────────────────────────────────
    else if (method === 'create_text') {
      var node = await makeText(p);
      result = { id: id, success: true, nodeId: node.id };
    }

    // ── create_ellipse ────────────────────────────────────────────────────
    else if (method === 'create_ellipse') {
      var node = makeEllipse(p);
      result = { id: id, success: true, nodeId: node.id };
    }

    // ── create_line ───────────────────────────────────────────────────────
    else if (method === 'create_line') {
      var node = makeLine(p);
      result = { id: id, success: true, nodeId: node.id };
    }

    // ── create_vector ─────────────────────────────────────────────────────
    else if (method === 'create_vector') {
      var node = makeVector(p);
      result = { id: id, success: true, nodeId: node.id };
    }

    // ── batch_create  ──────────────────────────────────────────────────────
    // THE POWER TOOL: one call, any design, supports nested children.
    else if (method === 'batch_create') {
      var elements = p.elements || [];
      var nodeIds  = [];
      var errors   = [];

      // ① Pre-load all unique fonts (recursive, once per family+style)
      var fontMap = {};
      collectFonts(elements, fontMap);
      for (var fk in fontMap) {
        try {
          await figma.loadFontAsync(fontMap[fk]);
        } catch(e) {
          try { await figma.loadFontAsync({ family: 'Inter', style: 'Regular' }); } catch(e2) {}
        }
      }

      // ② Create all elements (fonts cached, children supported)
      for (var i = 0; i < elements.length; i++) {
        try {
          var node = await dispatchElement(elements[i]);
          if (node) nodeIds.push(node.id);
        } catch(e) {
          errors.push({ index: i, type: elements[i].type, error: e.toString() });
        }
      }

      result = { id: id, success: true, nodeIds: nodeIds, count: nodeIds.length, errors: errors };
    }

    else {
      result = { id: id, success: false, error: 'Unknown method: ' + method };
    }

  } catch(err) {
    result = { id: id, success: false, error: err.toString() };
  }

  figma.ui.postMessage({ type: 'mcp-tool-result', result: result });
};
