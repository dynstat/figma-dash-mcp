figma.showUI(__html__, { width: 300, height: 100 });

// Ensure fonts are loaded if we want to create text
let fontsLoaded = false;
async function loadFonts() {
  await figma.loadFontAsync({ family: "Inter", style: "Regular" });
  fontsLoaded = true;
}

figma.ui.onmessage = async msg => {
  if (msg.type === 'connection-status') {
    if (msg.connected) {
      figma.notify('Connected to MCP Server');
    }
  }

  if (msg.type === 'mcp-tool-call') {
    const callId = msg.payload.id;
    const toolName = msg.payload.method;
    const args = msg.payload.params;

    try {
      let result;
      if (toolName === 'create_rectangle') {
        const rect = figma.createRectangle();
        rect.x = args.x || figma.viewport.center.x;
        rect.y = args.y || figma.viewport.center.y;
        rect.resize(args.width || 100, args.height || 100);
        rect.fills = [{ type: 'SOLID', color: parseColor(args.hexColor || '#FF0000') }];
        
        figma.currentPage.appendChild(rect);
        // figma.viewport.scrollAndZoomIntoView([rect]);
        
        result = { success: true, nodeId: rect.id };
      } 
      else if (toolName === 'create_text') {
        if (!fontsLoaded) await loadFonts();
        const text = figma.createText();
        text.characters = args.content || 'Hello World';
        text.x = args.x || figma.viewport.center.x;
        text.y = args.y || figma.viewport.center.y;
        text.fills = [{ type: 'SOLID', color: parseColor(args.hexColor || '#000000') }];
        
        figma.currentPage.appendChild(text);
        
        result = { success: true, nodeId: text.id };
      }
      else if (toolName === 'create_frame') {
        const frame = figma.createFrame();
        frame.x = args.x || figma.viewport.center.x;
        frame.y = args.y || figma.viewport.center.y;
        frame.resize(args.width || 800, args.height || 600);
        frame.name = args.name || "App Frame";
        frame.fills = [{ type: 'SOLID', color: parseColor(args.hexColor || '#FFFFFF') }];
        
        figma.currentPage.appendChild(frame);
        result = { success: true, nodeId: frame.id };
      }
      else {
        result = { success: false, error: 'Unknown tool' };
      }

      // Send result back to MCP via UI
      figma.ui.postMessage({
        type: 'mcp-tool-result',
        result: Object.assign({ id: callId }, result)
      });

    } catch (err) {
      figma.ui.postMessage({
        type: 'mcp-tool-result',
        result: {
          id: callId,
          success: false,
          error: err.message
        }
      });
    }
  }
};

// basic hex color parsing into figma rgb (0-1)
function parseColor(hex) {
  hex = hex.replace(/^#/, '');
  if (hex.length === 3) {
      hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  }
  const num = parseInt(hex, 16);
  return {
      r: ((num >> 16) & 255) / 255,
      g: ((num >> 8) & 255) / 255,
      b: (num & 255) / 255
  };
}
