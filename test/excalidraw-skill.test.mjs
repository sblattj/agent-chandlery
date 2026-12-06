import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// The excalidraw skill's scripts are Bun TypeScript. CI has no Bun, so these skip there.
const S = resolve("skills/drawing-an-excalidraw-diagram-in-the-default-browser-from-generated-json");
const hasBun = spawnSync("bun", ["--version"]).status === 0;
const bun = (args, cwd) => spawnSync("bun", args, { cwd, encoding: "utf8" });

const gen = (body) => `import { kit } from ${JSON.stringify(join(S, "scene-kit.ts"))};
const k = kit("t-");
${body}
await k.save(process.argv[2]);`;

test("scene-kit generates a scene the layout check calls clean, with bound arrows", { skip: !hasBun && "bun not installed" }, () => {
  const d = mkdtempSync(join(tmpdir(), "excalidraw-skill-"));
  writeFileSync(join(d, "gen.ts"), gen(`const a = k.box("a", 40, 120, 200, 80, "Proposal", "#ffec99", 22);
const b = k.box("b", a.x + a.width + 60, 120, 200, 80, "A much longer design label", "#b2f2bb", 22);
k.link("ab", a, b);
k.text("title", 40, 20, "Title", 40);`));
  const out = join(d, "ok.excalidraw");
  assert.equal(bun(["gen.ts", out], d).status, 0);
  const scene = JSON.parse(readFileSync(out, "utf8"));
  assert.equal(scene.type, "excalidraw");
  assert.ok(scene.elements.every((e) => e.id.startsWith("t-")), "every id carries the prefix");
  const arrow = scene.elements.find((e) => e.id === "t-ab");
  assert.equal(arrow.startBinding.elementId, "t-a");
  assert.equal(arrow.endBinding.elementId, "t-b");
  const b = scene.elements.find((e) => e.id === "t-b"), bt = scene.elements.find((e) => e.id === "t-b-t");
  assert.ok(b.width >= bt.width + 16, "box grew to fit its label");
  const r = bun([join(S, "check-scene-layout.ts"), out], d);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /clean/);
});

test("layout check flags overlapping boxes and a free label sitting on a box", { skip: !hasBun && "bun not installed" }, () => {
  const d = mkdtempSync(join(tmpdir(), "excalidraw-skill-"));
  writeFileSync(join(d, "gen.ts"), gen(`k.box("a", 40, 40, 200, 80, "A");
k.box("b", 100, 60, 200, 80, "B");
k.text("loose", 60, 70, "on top", 16);`));
  const out = join(d, "bad.excalidraw");
  assert.equal(bun(["gen.ts", out], d).status, 0);
  const r = bun([join(S, "check-scene-layout.ts"), out], d);
  assert.match(r.stdout, /OVERLAP t-a x t-b/);
  assert.match(r.stdout, /LABEL-ON-BOX t-loose/);
});

test("zones are not overlaps, the default font is plain, and handwriting fonts are flagged", { skip: !hasBun && "bun not installed" }, () => {
  const d = mkdtempSync(join(tmpdir(), "excalidraw-skill-"));
  const body = `k.zone("z", 20, 20, 600, 260, "Code host");
k.box("a", 50, 110, 200, 80, "Repo", "#ffec99", 18, k.status.built);`;
  writeFileSync(join(d, "gen.ts"), gen(body));
  writeFileSync(join(d, "old.ts"), gen(body).replace('kit("t-")', 'kit("t-", 8)'));
  const out = join(d, "zone.excalidraw"), old = join(d, "old.excalidraw");
  assert.equal(bun(["gen.ts", out], d).status, 0);
  assert.equal(bun(["old.ts", old], d).status, 0);
  assert.match(bun([join(S, "check-scene-layout.ts"), out], d).stdout, /clean/);
  assert.match(bun([join(S, "check-scene-layout.ts"), old], d).stdout, /HANDWRITING-FONT/);
});
