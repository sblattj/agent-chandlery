#!/usr/bin/env bun
// Render a scene to a self-contained SVG (vector, fonts inlined and subset) with Excalidraw's exportToSvg
// in headless WebKit. Crisp at any zoom; usually far smaller than a 2x PNG. Same setup as export-excalidraw-png.ts.
// usage: bun export-excalidraw-svg.ts <scene.excalidraw|elements.json> <out.svg>
import { launchWebkit } from "./launch-webkit.ts";
const [file, out] = process.argv.slice(2);
if (!file || !out) { console.error("usage: <scene|elements.json> <out.svg>"); process.exit(2); }
const raw = JSON.parse(await Bun.file(file).text());
const els = Array.isArray(raw) ? raw : raw.elements;
const ver = process.env.EXCALIDRAW_VERSION ?? "0.18.0";
const b = await launchWebkit();
try {
  const page = await b.newPage();
  await page.goto("https://esm.sh/");
  const svg = await page.evaluate(async ({ els, ver }) => {
    (window as any).EXCALIDRAW_ASSET_PATH = `https://esm.sh/@excalidraw/excalidraw@${ver}/dist/prod/`;
    const m: any = await import(`https://esm.sh/@excalidraw/excalidraw@${ver}`);
    const el = await m.exportToSvg({ elements: els, appState: { exportBackground: true, viewBackgroundColor: "#ffffff", exportEmbedScene: false }, files: {}, exportPadding: 40 });
    return el.outerHTML;
  }, { els, ver });
  await Bun.write(out, svg);
  console.log("saved", out, svg.length);
} finally { await b.close(); }
