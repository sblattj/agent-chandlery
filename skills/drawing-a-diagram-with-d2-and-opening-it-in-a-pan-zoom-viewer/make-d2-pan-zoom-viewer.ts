// Writes a self-contained pan/zoom viewer HTML per SVG, with the SVG inlined (works from file://, no CDN, no fetch).
// usage: bun make-d2-pan-zoom-viewer.ts <in.svg>... [--out-dir DIR]   (default: next to each SVG, <name>.viewer.html)
import { basename, dirname, join } from "node:path";
const args = process.argv.slice(2);
const oi = args.indexOf("--out-dir");
const outDir = oi >= 0 ? args.splice(oi, 2)[1] : null;
if (!args.length) { console.error("usage: bun make-d2-pan-zoom-viewer.ts <in.svg>... [--out-dir DIR]"); process.exit(2); }
const tpl = await Bun.file(join(import.meta.dir, "d2-pan-zoom-viewer.template.html")).text();
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
for (const inp of args) {
  const raw = await Bun.file(inp).text();
  const svg = raw.replace(/^﻿?\s*<\?xml[^>]*\?>\s*/, "").replace(/<!DOCTYPE[^>]*>\s*/i, "");
  if (!/^<svg[\s>]/.test(svg)) { console.error(`skip ${inp}: does not start with <svg>`); continue; }
  const name = basename(inp);
  const out = join(outDir ?? dirname(inp), name.replace(/\.svg$/i, "") + ".viewer.html");
  // function replacers, so "$&" or "$1" inside the SVG is never treated as a replacement pattern
  const html = tpl.replace("__TITLE__", () => esc(name.replace(/\.svg$/i, "")) + " (pan and zoom)")
    .replace("__NAME__", () => esc(name)).replace("__SVG__", () => svg);
  await Bun.write(out, html);
  console.log(`wrote ${out} (${html.length} bytes)`);
}
