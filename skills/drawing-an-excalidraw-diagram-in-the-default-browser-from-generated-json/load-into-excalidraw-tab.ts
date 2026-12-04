#!/usr/bin/env bun
// Put a generated scene into the excalidraw.com tab of a Chromium-family browser with remote debugging on (CDP_PORT, default 9222), then show it.
// usage: bun load-into-excalidraw-tab.ts <scene.excalidraw|elements.json> [--prefix n-] [--zoom 0.6] [--pad 40] [--theme dark|light] [--focus]
// Merges: keeps every canvas element whose id doesn't start with --prefix, replaces the ones that do.
// Without --prefix it refuses a non-empty canvas unless --replace. Backs up the current canvas first (EXCALIDRAW_BACKUP_DIR, default ~/.excalidraw-canvas-backups). Opens the tab if none exists.
const args = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const file = args[0]; if (!file) { console.error("usage: <scene|elements.json> [--prefix p] [--zoom z]"); process.exit(2); }
const port = process.env.CDP_PORT ?? "9222", prefix = opt("--prefix", ""), zoom = Number(opt("--zoom", "0.6")), pad = Number(opt("--pad", "40")), theme = opt("--theme", "");
const raw = JSON.parse(await Bun.file(file).text());
const els = Array.isArray(raw) ? raw : raw.elements;
const minX = Math.min(...els.map((e: any) => e.x)), minY = Math.min(...els.map((e: any) => e.y));
const base = `http://127.0.0.1:${port}`;
const list = async () => (await (await fetch(`${base}/json`)).json()).filter((p: any) => p.type === "page");
let page = (await list()).find((p: any) => p.url.startsWith("https://excalidraw.com"));
if (!page) { page = await (await fetch(`${base}/json/new?https://excalidraw.com`, { method: "PUT" })).json(); await Bun.sleep(4000); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r => (ws.onopen = r));
let n = 0; const pend = new Map<number, (v: any) => void>();
ws.onmessage = m => { const d = JSON.parse(m.data as string); if (d.id) pend.get(d.id)?.(d); };
const call = (method: string, params: any = {}) => new Promise<any>(r => { const id = ++n; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression: string) => (await call("Runtime.evaluate", { expression, returnByValue: true })).result?.result?.value;
const cur = await ev(`localStorage.getItem('excalidraw')`);
const live = JSON.parse(cur || '[]').filter((e: any) => !e.isDeleted).length;
if (!prefix && live > 0 && !args.includes("--replace")) { console.error(`canvas has ${live} elements: pass --prefix <id-prefix> to merge, or --replace to overwrite (backup still taken)`); process.exit(3); }
const bdir = process.env.EXCALIDRAW_BACKUP_DIR ?? `${process.env.HOME}/.excalidraw-canvas-backups`;
await Bun.write(`${bdir}/canvas-${new Date().toISOString().replace(/[:.]/g, "-")}.json`, cur ?? "null");
// Data goes in through Runtime.evaluate from here, not through the chat or a page fetch (see SKILL.md).
// The page saves its in-memory scene on unload, which can overwrite this write (diagrams vanished on the
// next load). So write, reload, read back the prefix count, and retry until it sticks.
let res: any, got = 0, tries = 0;
const want = (els as any[]).filter((e: any) => !e.isDeleted).length;
for (tries = 1; tries <= 4; tries++) {
  res = await ev(`(() => {
  const keep = JSON.parse(localStorage.getItem('excalidraw') || '[]').filter(e => ${JSON.stringify(prefix)} === '' ? false : !e.id.startsWith(${JSON.stringify(prefix)}));
  const all = keep.concat(${JSON.stringify(els)});
  localStorage.setItem('excalidraw', JSON.stringify(all));
  const st = JSON.parse(localStorage.getItem('excalidraw-state') || '{}');
  Object.assign(st, { scrollX: ${-minX + pad}, scrollY: ${-minY + pad + 80}, zoom: { value: ${zoom} }, selectedElementIds: {} }, ${JSON.stringify(theme)} ? { theme: ${JSON.stringify(theme)} } : {});
  localStorage.setItem('excalidraw-state', JSON.stringify(st));
  return [keep.length, all.length];
})()`);
  await call("Page.reload"); await Bun.sleep(3500);
  got = await ev(`JSON.parse(localStorage.getItem('excalidraw') || '[]').filter(e => !e.isDeleted && ${JSON.stringify(prefix)} !== '' && e.id.startsWith(${JSON.stringify(prefix)})).length`) ?? 0;
  if (!prefix || got >= want - 1) break;  // Excalidraw may drop one invalid element on restore
}
if (prefix && got < want - 1) console.error(`warning: only ${got}/${want} ${prefix} elements persisted after ${tries - 1} tries`);
// Raise the tab and the browser only on --focus (the user asked to look now); by default the canvas updates in the background.
if (args.includes("--focus")) {
  await fetch(`${base}/json/activate/${page.id}`); await call("Page.bringToFront");
  // macOS: also raise the app window when CDP_BROWSER_APP names it (e.g. "Chromium").
  if (process.env.CDP_BROWSER_APP && process.platform === "darwin") Bun.spawnSync(["osascript", "-e", `tell application "${process.env.CDP_BROWSER_APP}" to activate`]);
}
console.log(JSON.stringify({ tab: page.id, kept: res?.[0], total: res?.[1], persisted: prefix ? `${got}/${want}` : undefined, tries: Math.min(tries, 4), backup: bdir }));
process.exit(0);
