---
name: drawing-an-excalidraw-diagram-in-the-default-browser-from-generated-json
description: "Default way to draw any diagram (architecture, flow, sequence, who-talks-to-whom): an editable Excalidraw diagram on excalidraw.com, drawn without the mouse: generate the scene JSON with a Bun script, inject it over CDP into the tab's localStorage (merge, never clobber), check for clipped labels, export PNG or SVG with headless WebKit. Triggers on: open excalidraw and draw, draw this in excalidraw, excalidraw diagram of the phases, add a new design below in excalidraw, I can't see the excalidraw, save the excalidraw as an image, export excalidraw png."
---

## More triggers

draw a diagram, diagram this, architecture diagram, flow diagram, sequence diagram, big picture diagram, how does it all connect, show me all the components, cursive barely legible text, excalidraw like components, diagram this flow in excalidraw, dark png of the diagram, dark export overwrote the light png, sketch the architecture in excalidraw, redraw it, labels are cut off in excalidraw, how did you draw that, excalidraw export is tiled, Executable doesn't exist webkit

# Drawing an Excalidraw diagram in the default browser from generated JSON

`<skill-dir>` is the folder this `SKILL.md` is in, here and in the other files in this skill's folder: use that folder's absolute path (your client shows it, or it is where you read this file from).

S-T: Excalidraw is a whiteboard web app with a hand-drawn look. Instead of dragging boxes with the mouse, a script writes the drawing as JSON and pushes it into the open tab, so the result stays fully editable by hand afterwards.

Produces a hand-drawn diagram on excalidraw.com (boxes with bound arrows that follow when dragged), a `.excalidraw` file, and a PNG or SVG, all from code.

`S="<skill-dir>"`

Needs [Bun](https://bun.sh). Loading needs a Chromium-family browser with remote debugging on (`--remote-debugging-port=9222`; another port via `CDP_PORT`). Export needs no browser of yours: it downloads its own headless WebKit on first run.

This is the default for every diagram, including ones that are only looked at: keep the `.excalidraw` file so anyone can edit it later, and embed the SVG export (step 5) in a page.

## Do this

1. **Generate.** Write a throwaway generator (`/tmp/<topic>-gen.ts`) using the kit, with an id prefix unique to this drawing:
   ```ts
   import { kit } from "<S>/scene-kit.ts";
   const k = kit("flow-");                     // prefix = this drawing's identity on the canvas
   const a = k.box("a", 40, 120, 200, 80, "Proposal", "#ffec99", 22);
   const b = k.box("b", 285, 120, 200, 80, "Design", "#b2f2bb", 22);
   k.link("ab", a, b);                         // bound arrow
   k.text("t", 40, 20, "Title", 40);
   await k.save("<out-dir>/<what-it-shows>.excalidraw");
   ```
   Lay out in panels with explicit x/y; place a second drawing below the first (y offset), never on top.
2. **Check.** `bun <S>/check-scene-layout.ts <file>.excalidraw` reports clipped text, labels sitting on boxes and overlapping boxes. Fix the generator until it says `clean`.
3. **Load.** `bun <S>/load-into-excalidraw-tab.ts <file>.excalidraw --prefix flow- --zoom 0.55` (updates the tab in the background; add `--focus` only when the user asked to look now).
   Backs up the canvas (`EXCALIDRAW_BACKUP_DIR`, default `~/.excalidraw-canvas-backups`), keeps other drawings, replaces only `flow-*`, scrolls to it, reloads, reads back what persisted. Opens an excalidraw.com tab if none exists.
4. **Verify.** Screenshot the tab (any CDP client) and look at it. Fix clipped or overlapping labels in the generator and rerun step 3. For tall drawings, rerun the loader with a different `--pad` or scroll, and check every panel.
5. **Export.** `bun <S>/export-excalidraw-png.ts <file>.excalidraw <out>.png` (2x scale; a third arg changes it). For a page, embed a vector instead: `bun <S>/export-excalidraw-svg.ts <file>.excalidraw <out>.svg` (fonts inlined, ~150 KB; downsized JPEGs came out blurry). The first run installs playwright and the WebKit build it pins (see below).
6. **Dark mode.** Add `--dark` to the PNG export and give it its own out path: `bun <S>/export-excalidraw-png.ts x.excalidraw x-dark.png --dark`. The script writes exactly the path you pass, so `x.png --dark` overwrites the light PNG. Add `--theme dark` to the loader for the canvas. In an HTML page, swap by OS theme: `<picture><source media="(prefers-color-scheme: dark)" srcset="x-dark.png"><img src="x.png"></picture>`.

## "How does this all connect?": the big-picture diagram

When the user asks how a system works or connects, draw the whole system first; a diagram of one step in the plan got "start over".

1. **List every component** before drawing: people's computers, code hosts, trackers, pipelines, each cloud piece, sign-in, and where someone reads the result.
2. **Check each one's state** in code or the live system: live, built but not running, or not built. Never take it from a plan.
3. **One `k.zone()` per place**, with `k.box()` components inside. Say what a box does in plain words, with the product name in brackets: "Image store (ECR)".
4. **Label every arrow with what flows over it** ("batches of events", "merged changes"), not "calls" or "uses".
5. **Show today vs planned** with `k.status.live|built|missing` plus a fill color, and put a legend at the top.
6. **Check it at the size it will be read.** In an HTML page, embed the SVG, screenshot it in a browser at the normal window width and read every label. Bigger text grows the boxes, so check the arrowheads again after a resize.

In a page, this diagram comes first. Put the plan, tables and asks below it.

## Why it's built this way (friction mined)

- **Don't fetch the JSON from the page.** `fetch('http://127.0.0.1:8765/')` from excalidraw.com failed with `TypeError: Failed to fetch` (private network access block), even with CORS headers. The loader injects from a local Bun script over the CDP websocket (`Runtime.evaluate`) instead; that also keeps a 77 KB scene out of the chat (passing it through a tool call's args would cost ~25k tokens).
- **Reload can undo the write.** The page saves its in-memory scene on unload, which overwrote a fresh load: loading 11 drawings back to back silently lost 3. The loader reads back the prefix count after reload and retries (`persisted: N/M` in its output); load drawings one at a time, never in parallel.
- **localStorage is the load path.** excalidraw.com restores `localStorage.excalidraw` (elements array) and `excalidraw-state` (scrollX/scrollY/zoom) on reload. scrollX/Y are the negated scene coordinates of the top-left corner. Clear `selectedElementIds`, or the reloaded canvas comes up with everything selected.
- **Never clobber.** The user may have edited the canvas by hand. The loader backs up first and merges by id prefix; without a prefix it refuses a non-empty canvas unless `--replace`.
- **Text widths are stored, not measured.** An estimate that's too small clips labels ("ACTION FD", "RCHESTRATO"); one that's too big makes boxes overlap their neighbors. `box()` grows to fit its text, so position siblings from the previous box's actual `x + width`, not fixed columns.
- **Font: Helvetica, 15% larger by default** (`kit(prefix)` = fontFamily 2 at scale 1.15). A user rejected a page over "cursive barely legible text" in its diagram, so the hand-drawn look comes from the strokes only. Don't use Virgil (1), Excalifont (5) or Comic Shanns (8, the old default) unless the user asks; `check-scene-layout.ts` prints `HANDWRITING-FONT` for them. Use 3 (Cascadia) for code and aligned columns. `convert-scene-font.ts` converts to Comic Shanns, so don't use it to fix this: change the generator and rerun.
- **Resize text by regenerating, never by post-processing the scene.** Scaling fonts in a saved scene and growing boxes in place left bound arrows pointing at old edges and pushed labels onto boxes. Change the size in the generator and rerun it.
- **Monospace for aligned columns.** A proportional font can't align a two-column legend; use `fontFamily: 3` and `textAlign: "left"`.
- **Polyline arrows:** use `k.path` (`roundness: null`), or multi-point arrows render as wobbly curves.
- **Dark export is baked into the pixels.** excalidraw.com's dark theme is only a CSS filter, `invert(93%) hue-rotate(180deg)`, on the canvas. `exportWithDarkMode` in 0.18's `exportToBlob` returned a light PNG, so `--dark` applies that same filter to each pixel after `exportToCanvas`. The scene file stays light; keep colors in the light palette.
- **Screenshot export doesn't work.** Resizing the viewport with `Emulation.setDeviceMetricsOverride` and capturing produced a tiled, repeated image with the side panel in it. Importing `@excalidraw/excalidraw` from esm.sh in a background tab hung past 90 s. What worked: Playwright WebKit headless + Excalidraw's own `exportToCanvas` / `exportToSvg` (seconds). Export needs network for esm.sh; `EXCALIDRAW_VERSION` pins the library (default 0.18.0).
- **WebKit build mismatch.** Every playwright release wants a newer WebKit build, so after an update export died with `Executable doesn't exist at .../ms-playwright/webkit-NNNN`. `launch-webkit.ts` (used by both exporters) runs `bun install` when `node_modules` is missing, then this dir's own `playwright install webkit` when the pinned build isn't there, so the build always matches the pin. Set `PLAYWRIGHT_BROWSERS_PATH` to keep that download somewhere else.
- **"I can't see it":** selecting the tab alone didn't help. Rerun with `--focus` (`/json/activate/<id>` + `Page.bringToFront`, plus on macOS `osascript ... activate` of `$CDP_BROWSER_APP` when set); check `document.visibilityState` is `visible`.
- Name output files for what they show. No em dashes in canvas text.

## Related

- `building-a-local-html-visual-explainer`: an HTML page with hand-drawn SVG instead of an editable canvas.
