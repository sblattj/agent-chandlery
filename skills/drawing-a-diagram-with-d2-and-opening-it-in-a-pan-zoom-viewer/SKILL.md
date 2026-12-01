---
name: drawing-a-diagram-with-d2-and-opening-it-in-a-pan-zoom-viewer
description: "Default way to draw any diagram (architecture, flow, sequence, who-talks-to-whom, a step animation): write D2 text, render it with the d2 CLI (hand-drawn sketch mode, ELK or dagre layout, tooltips with file:LINE, links), then wrap the SVG in a self-contained pan/zoom viewer page that opens from file://. Triggers on: draw a diagram, diagram this, architecture diagram, flow chart, d2, sketch mode, make it pannable, miro like, blow it up, zoom into the diagram, animate the flow, mp4 of the diagram."
---

## More triggers

d2 diagram, d2lang, render d2, d2 sketch, big diagram I can pan, pan and zoom, viewer for this svg, diagram with tooltips and links, step through the flow, animated svg, gif of the flow, d2 mcp

# Drawing a diagram with D2 and opening it in a pan/zoom viewer

S-T: D2 is a small text language for boxes and arrows. You write `api -> db: reads` and it does the layout, sketchy pen look included. The viewer is one HTML file you can drag and zoom like a whiteboard.

`S=${CLAUDE_SKILL_DIR:-${SKILL_DIR:-~/.claude/skills/drawing-a-diagram-with-d2-and-opening-it-in-a-pan-zoom-viewer}}`

Use D2 by default. Use Excalidraw only when someone will hand-edit the canvas afterwards; Mermaid only inside Markdown that GitHub renders; hand-written inline SVG for small figures inside an explainer page (`building-a-local-html-visual-explainer`).

## Do this

1. **Write `<what-it-shows>.d2`** in a local output folder (not the repo unless asked). Start with:
   ```d2
   vars: { d2-config: { sketch: true; layout-engine: elk } }
   direction: down
   classes: { svc: { style: { fill: "#d0ebff"; stroke: "#1c7ed6"; border-radius: 8 } } }
   api: "API\nhandles /orders" { class: svc; tooltip: "src/api.ts:42 (createOrder)"; link: "https://github.com/<owner>/<repo>/blob/<sha>/src/api.ts#L42" }
   db: "Orders DB" { shape: cylinder }
   api -> db: insert
   ```
   Containers (`group: { a; b }`), `shape: person|cylinder|queue`, `icon: <url>` (fetched and inlined at compile), `near: top-center` for a title. Every tooltip or link that names code is a claim: cite `file:LINE` at a pinned SHA and check it.
2. **Render:** `d2 validate <file>.d2`, then `d2 <file>.d2 <file>.svg` (install: `brew install d2` or the release binary; v0.10.1 at writing). Compiles in milliseconds; `d2 -w <file>.d2` live-reloads in a browser while you iterate. Read the PNG or a screenshot before handing it over.
3. **Viewer:** `bun $S/make-d2-pan-zoom-viewer.ts <file>.svg [more.svg ...] [--out-dir DIR]` writes `<name>.viewer.html` next to each SVG: the SVG inlined, drag to pan, wheel or pinch to zoom at the cursor, Fit / 100% / +/-, keys `+ - 0 1` and arrows, a minimap, D2 tooltips as instant hover tips, links open in a new tab, and a click that ends a drag never follows a link. It also opens any other SVG by file picker or drop. Open it in a Chromium-based browser (macOS: `open -g -a <Browser> <file>.viewer.html` keeps it in the background).
4. **Verify** in a browser you can drive over CDP (e.g. cdp-toolkit): screenshot at Fit and zoomed in, hover one box for its tooltip, 0 console errors. `window.__viewer` exposes `{vb, scale, fit, setScale, pan}` for scripted checks.

## Other outputs

- **PNG / PDF / PPTX:** same command with that extension. D2 turns tooltips into a numbered footnote list in a PNG. (First raster export may fetch a headless browser; UNVERIFIED on a clean machine.)
- **Step animation:** add a `steps: { 1: {...} 2: {...} }` block that changes `style.opacity` / `style.fill`, then `d2 --animate-interval=1600 x.d2 x.mp4` (or `.gif`, `.webm`, animated `.svg`). `--video-size=WxH` for video.
- **Themes:** `--theme <id>` and `--dark-theme <id>`; `d2 themes` lists them. Explicit `style.fill` values ignore dark mode.

## Why it's built this way (friction mined)

- **The viewer inlines the SVG.** A single viewer that loads `?src=other.svg` can't work from file://: Chromium blocks fetching a local file from a local page. Generate one viewer per SVG, or use the picker / drop (FileReader, no fetch).
- **Pan/zoom rewrites the SVG `viewBox`,** not a CSS transform, so the diagram is redrawn as vectors and stays sharp at every zoom.
- **Tooltips:** D2 puts each tooltip in a `<title>`, which browsers show only after a delay. The viewer moves it to `data-tip` and shows its own tip at once.
- **Drag vs click:** a move over 4 px marks a drag, and a capture-phase click listener cancels the click so a pan that starts on a linked box doesn't navigate.
- **Layout:** ELK made a tall, narrow board (about 1:2.4) and once stacked two labels; dagre fixed that pair but crossed lines and dropped labels onto lines on a bigger board. Try both (`--layout elk|dagre`) and look; `direction: right` runs wide.
- **Sketch-mode animated SVG is broken in Chromium** (v0.10.1, seen in Helium): boxes not restyled in a step turn solid black and edge lines vanish. Use plain mode for animated SVG; sketch MP4 and GIF render fine.
- **Big boards:** a 15,000 x 12,000 board is unreadable as an `<img>`; that is what the viewer is for. Testing it from a background CDP tab (cdp-toolkit): `take_screenshot` resizes the viewport (fires pointerleave/resize), `dispatch_mouse` has no wheel, and a hidden tab gets no trusted keys and opens no `_blank` popups, so script the wheel and keys with synthetic events and test one link with `target=_self`.

## MCP

`d2 mcp` is D2's own MCP server (tools: guide, check, lint_motion, render, storyboard). Register it with `claude mcp add -s user d2 -- d2 mcp`. Measured with context-diet: about +250 start tokens per session, since its tool schemas load only on use. `guide` returns the language guide for the installed version, worth calling before a first diagram; `render` hands back a PNG to look at. Without it, the CLI plus this skill still cover writing, validating and rendering. `--root <dir>` enables local file reads.

## Related

- `building-a-local-html-visual-explainer`: explainer pages; embed a D2 SVG there or link its viewer.
- Name files for what they show (`checkout-retry-flow.d2`), never for who they are for.
