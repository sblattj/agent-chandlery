// Excalidraw scene helpers. Import from a generator script:
//   import { kit } from "<this skill dir>/scene-kit.ts";
//   const k = kit("n-"); const a = k.box("a", 40, 40, 200, 80, "Hello", "#a5d8ff"); ... await k.save("out.excalidraw");
// Give each drawing its own id prefix so the loader can replace it without touching others.
// font: 2 Helvetica (default: handwriting-style labels were hard to read), 6 Nunito, 3 Cascadia for code.
// Avoid 1 Virgil, 5 Excalifont and 8 Comic Shanns unless asked; check-scene-layout.ts flags them.
// scale: every font size is multiplied by it (1.15 default: slightly larger text reads better in dense boxes).
// Boxes grow to fit, so lay siblings out from the previous box's x + width, never fixed columns.
export function kit(prefix = "d-", font = 2, scale = 1.15) {
  const S = (fs: number) => Math.round(fs * scale);
  let seed = Math.floor(Math.random() * 1e6);
  const els: any[] = [];
  const base = (o: any) => ({ angle: 0, strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: seed++, version: 1, versionNonce: seed * 7, isDeleted: false, boundElements: [], updated: Date.now(), link: null, locked: false, ...o, id: prefix + o.id });
  // Width estimate: too small clips labels (Excalidraw keeps the stored width), too big makes fat boxes.
  // These factors matched Excalifont (fontFamily 5) and Cascadia (3) well.
  // Comic Shanns is monospaced at 0.55em (measured with canvas measureText); Cascadia 0.6.
  const tw = (t: string, fs: number, ff = font) => Math.max(...t.split("\n").map(l => [...l].reduce((s, c) => s + (ff === 8 ? 0.55 : ff === 3 ? 0.6 : c >= "A" && c <= "Z" ? 0.72 : c === " " ? 0.35 : 0.56), 0))) * fs + 8;
  const text = (id: string, x: number, y: number, t: string, fs = 20, o: any = {}) => {
    if (!o.containerId) fs = S(fs);
    const e = base({ id, type: "text", x, y, width: tw(t, fs, o.fontFamily ?? font), height: t.split("\n").length * fs * 1.25, text: t, originalText: t, fontSize: fs, fontFamily: font, textAlign: "left", verticalAlign: "top", containerId: null, autoResize: true, lineHeight: 1.25, ...o });
    els.push(e); return e;
  };
  // Box grows to fit its text; pass { textAlign: "left", fontFamily: 3 } for code, { strokeStyle: "dashed" } for "proposed".
  const box = (id: string, x: number, y: number, w: number, h: number, t: string, bg = "#ffffff", fs = 18, o: any = {}) => {
    fs = S(fs);
    const ww = tw(t, fs, o.fontFamily ?? font), th = t.split("\n").length * fs * 1.25;
    w = Math.max(w, ww + 24); h = Math.max(h, th + 20);
    const { fontFamily, textAlign, ...ro } = o;
    const r = base({ id, type: "rectangle", x, y, width: w, height: h, backgroundColor: bg, roundness: { type: 3 }, boundElements: [{ type: "text", id: prefix + id + "-t" }], ...ro });
    els.push(r);
    const ta = textAlign ?? "center";
    text(id + "-t", ta === "left" ? x + 12 : x + (w - ww) / 2, y + (h - th) / 2, t, fs, { containerId: r.id, textAlign: ta, verticalAlign: "middle", width: ww, fontFamily: fontFamily ?? font });
    return r;
  };
  // Bound arrow; side "h" = right edge to left edge, "v" = bottom to top. Arrows follow when boxes are dragged.
  const link = (id: string, a: any, b: any, side: "h" | "v" = "h", o: any = {}) => {
    const [x1, y1, x2, y2] = side === "h" ? [a.x + a.width, a.y + a.height / 2, b.x, b.y + b.height / 2] : [a.x + a.width / 2, a.y + a.height, b.x + b.width / 2, b.y];
    const e = base({ id, type: "arrow", x: x1, y: y1, width: x2 - x1, height: y2 - y1, points: [[0, 0], [x2 - x1, y2 - y1]], startBinding: { elementId: a.id, focus: 0, gap: 4 }, endBinding: { elementId: b.id, focus: 0, gap: 4 }, startArrowhead: null, endArrowhead: "arrow", roundness: { type: 2 }, elbowed: false, ...o });
    a.boundElements.push({ type: "arrow", id: e.id }); b.boundElements.push({ type: "arrow", id: e.id });
    els.push(e); return e;
  };
  // Unbound polyline arrow (loops, back-edges). Points are absolute; roundness null keeps corners square.
  const path = (id: string, pts: [number, number][], o: any = {}) => {
    const [x0, y0] = pts[0];
    const e = base({ id, type: "arrow", x: x0, y: y0, width: Math.max(...pts.map(p => p[0])) - Math.min(...pts.map(p => p[0])), height: Math.max(...pts.map(p => p[1])) - Math.min(...pts.map(p => p[1])), points: pts.map(([x, y]) => [x - x0, y - y0]), startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: "arrow", roundness: null, elbowed: false, ...o });
    els.push(e); return e;
  };
  // Labelled area that holds boxes ("GitHub", "AWS"). Draw it before its boxes; the layout check skips it.
  const zone = (id: string, x: number, y: number, w: number, h: number, t: string, bg = "#f1f3f5") => {
    const e = base({ id, type: "rectangle", x, y, width: w, height: h, backgroundColor: bg, strokeColor: "#868e96", strokeWidth: 1, roundness: { type: 3 }, customData: { zone: true } });
    els.push(e); text(id + "-title", x + 22, y + 14, t, 24); return e;
  };
  // Spread into box()/link()/path() options: dashed amber = built but not running, dashed red = not built.
  const status = { live: {}, built: { strokeStyle: "dashed", strokeColor: "#b35c00" }, missing: { strokeStyle: "dashed", strokeColor: "#c92a2a" } };
  const save = async (path: string) => {
    await Bun.write(path, JSON.stringify({ type: "excalidraw", version: 2, source: "https://excalidraw.com", elements: els, appState: { viewBackgroundColor: "#ffffff", gridSize: null }, files: {} }, null, 2));
    return els.length;
  };
  return { els, base, tw, text, box, link, path, zone, status, save };
}
