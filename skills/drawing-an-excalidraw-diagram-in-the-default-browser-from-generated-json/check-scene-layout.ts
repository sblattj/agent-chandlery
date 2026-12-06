#!/usr/bin/env bun
// usage: bun check-scene-layout.ts <scene.excalidraw>  -> CLIP (text wider/taller than its box), LABEL-ON-BOX, OVERLAP, HANDWRITING-FONT; "clean" if none. Badges sitting on box corners are expected.
const s = JSON.parse(await Bun.file(process.argv[2]).text()); const els = s.elements ?? s; const by = new Map(els.map((e: any) => [e.id, e]));
const hit = (a: any, b: any, m = 0) => a.x < b.x + b.width - m && b.x < a.x + a.width - m && a.y < b.y + b.height - m && b.y < a.y + a.height - m;
const shapes = els.filter((e: any) => e.type === "rectangle" && !e.customData?.zone); const out: string[] = [];
const hw = els.filter((e: any) => e.type === "text" && [1, 5, 8].includes(e.fontFamily)).length;
if (hw) out.push(`HANDWRITING-FONT ${hw} text(s) use Virgil, Excalifont or Comic Shanns; use fontFamily 2`);
for (const t of els.filter((e: any) => e.type === "text")) {
  const c = t.containerId && by.get(t.containerId);
  if (c && (t.width + 16 > c.width || t.height + 8 > c.height)) out.push(`CLIP ${c.id} text ${Math.round(t.width)}x${Math.round(t.height)} box ${Math.round(c.width)}x${Math.round(c.height)}`);
  if (!c) for (const r of shapes) if (hit(t, r, 2)) out.push(`LABEL-ON-BOX ${t.id} "${t.text.slice(0, 30)}" x ${r.id}`);
}
for (const a of shapes) for (const b of shapes) if (a.id < b.id && hit(a, b)) out.push(`OVERLAP ${a.id} x ${b.id}`);
console.log(process.argv[2].split("/").pop(), out.length ? "\n  " + out.join("\n  ") : "clean");
