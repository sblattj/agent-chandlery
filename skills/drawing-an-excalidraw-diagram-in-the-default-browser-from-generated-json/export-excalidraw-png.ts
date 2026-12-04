#!/usr/bin/env bun
// Render a scene to PNG with Excalidraw's own exportToBlob in headless WebKit (never Chrome).
// usage: bun export-excalidraw-png.ts <scene.excalidraw|elements.json> <out.png> [scale=2] [--dark]
// --dark: the same invert(93%) hue-rotate(180deg) filter excalidraw.com's dark theme applies, baked into the pixels.
// First run installs playwright (pinned in package.json) and the WebKit build it wants; see launch-webkit.ts.
import { launchWebkit } from "./launch-webkit.ts";
const argv = process.argv.slice(2), dark = argv.includes("--dark");
const [file, out, scaleArg] = argv.filter(a => a !== "--dark");
if (!file || !out) { console.error("usage: <scene|elements.json> <out.png> [scale]"); process.exit(2); }
const raw = JSON.parse(await Bun.file(file).text());
const els = Array.isArray(raw) ? raw : raw.elements;
const scale = Number(scaleArg ?? 2), ver = process.env.EXCALIDRAW_VERSION ?? "0.18.0";
const b = await launchWebkit();
try {
  const page = await b.newPage();
  await page.goto("https://esm.sh/"); // any https origin; dynamic import of the module needs one
  const b64 = await page.evaluate(async ({ els, scale, ver, dark }) => {
    (window as any).EXCALIDRAW_ASSET_PATH = `https://esm.sh/@excalidraw/excalidraw@${ver}/dist/prod/`;
    const m: any = await import(`https://esm.sh/@excalidraw/excalidraw@${ver}`);
    const canvas: HTMLCanvasElement = await m.exportToCanvas({ elements: els, appState: { exportBackground: true, viewBackgroundColor: "#ffffff" }, files: {}, exportPadding: 40, getDimensions: (w: number, h: number) => ({ width: w * scale, height: h * scale, scale }) });
    if (dark) { // Excalidraw's THEME_FILTER, invert(93%) hue-rotate(180deg), applied per pixel (canvas blobs don't carry CSS filters)
      const ctx = canvas.getContext("2d")!, img = ctx.getImageData(0, 0, canvas.width, canvas.height), d = img.data, a = 0.93;
      const M = [[-0.574, 1.43, 0.144], [0.426, 0.43, 0.144], [0.426, 1.43, -0.856]];
      for (let i = 0; i < d.length; i += 4) {
        const r = a * (255 - d[i]) + (1 - a) * d[i], g = a * (255 - d[i + 1]) + (1 - a) * d[i + 1], b = a * (255 - d[i + 2]) + (1 - a) * d[i + 2];
        d[i] = M[0][0] * r + M[0][1] * g + M[0][2] * b; d[i + 1] = M[1][0] * r + M[1][1] * g + M[1][2] * b; d[i + 2] = M[2][0] * r + M[2][1] * g + M[2][2] * b;
      }
      ctx.putImageData(img, 0, 0);
    }
    const blob: Blob = await new Promise(res => canvas.toBlob(b => res(b!), "image/png"));
    const u = new Uint8Array(await blob.arrayBuffer()); let s = ""; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s);
  }, { els, scale, ver, dark });
  await Bun.write(out, Buffer.from(b64, "base64"));
  console.log("saved", out);
} finally { await b.close(); }
