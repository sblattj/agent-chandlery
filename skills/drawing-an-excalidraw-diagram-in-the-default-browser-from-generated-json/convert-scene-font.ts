#!/usr/bin/env bun
// usage: bun convert-scene-font.ts <in.excalidraw> <out.excalidraw>
// Switch a scene's text to Comic Shanns (fontFamily 8, monospace 0.55em) and refit widths.
const [inp, out] = process.argv.slice(2);
const s = JSON.parse(await Bun.file(inp).text());
const byId = new Map(s.elements.map((e: any) => [e.id, e]));
const W = (t: string, fs: number) => Math.max(...t.split("\n").map(l => [...l].length)) * fs * 0.55 + 8;
const grow: string[] = [], wider: string[] = [];
for (const e of s.elements) {
  if (e.type !== "text") continue;
  const nw = W(e.text, e.fontSize), ow = e.width;
  e.fontFamily = 8; e.width = nw;
  const c = e.containerId && byId.get(e.containerId);
  if (c) {
    if (nw + 24 > c.width) { const fs = Math.floor(e.fontSize * (c.width - 32) / (nw - 8)); grow.push(`${c.id} font ${e.fontSize} -> ${fs} :: ${e.text.split("\n")[0].slice(0, 40)}`); e.fontSize = fs; e.width = W(e.text, fs); }
    const nw2 = e.width, th = e.text.split("\n").length * e.fontSize * 1.25; e.height = th; e.y = c.y + (c.height - th) / 2;
    e.x = e.textAlign === "left" ? c.x + 12 : c.x + (c.width - nw2) / 2; continue;
    e.x = e.textAlign === "left" ? c.x + 12 : c.x + (c.width - nw) / 2;
  } else {
    if (e.textAlign === "center") e.x += (ow - nw) / 2;
    else if (e.textAlign === "right") e.x += ow - nw;
    if (nw > ow * 1.08 && nw - ow > 15) wider.push(`${e.id} +${Math.round(nw - ow)}px :: ${e.text.split("\n")[0].slice(0, 50)}`);
  }
}
await Bun.write(out, JSON.stringify(s, null, 2));
console.log(`${inp.split("/").pop()}: containers too small ${grow.length}, free text wider ${wider.length}`);
grow.forEach(g => console.log("  GROW", g)); wider.forEach(g => console.log("  WIDER", g));
