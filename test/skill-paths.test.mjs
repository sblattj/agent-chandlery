// A skill finds its own files next to its SKILL.md, in any client's folder, never in ~/.claude/skills.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, cpSync, chmodSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SKILLS = resolve("skills");
const NAME = "building-a-local-html-visual-explainer";
// Every file under a folder. Hand-rolled: readdirSync's recursive option is unreliable with file types on Node 18.
const walk = (dir) => readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

// The `S=` rule as the skill states it, with <skill-dir> filled in the way the skill says to.
function skillDirVar(dir) {
  const m = /^`?S=([^`\n]+)`?$/m.exec(readFileSync(join(dir, "SKILL.md"), "utf8"));
  assert.ok(m, "SKILL.md states where its scripts are (S=...)");
  return `S=${m[1].replaceAll("<skill-dir>", dir)}`;
}

for (const [client, rel] of [["kiro", ".kiro/skills"], ["codex", ".agents/skills"], ["codex user", ".codex/skills"]]) {
  for (const planted of [false, true]) {
    test(`explainer runs its own scripts in a ${client} folder${planted ? ", not a copy in ~/.claude/skills" : ""}`, () => {
      const home = realpathSync(mkdtempSync(join(tmpdir(), "chandlery home ")));
      const dir = join(home, rel, NAME);
      cpSync(join(SKILLS, NAME), dir, { recursive: true });
      const used = join(home, "claude-copy-used");
      if (planted) {
        const other = join(home, ".claude/skills", NAME);
        mkdirSync(other, { recursive: true });
        writeFileSync(join(other, "sketch.sh"), `#!/usr/bin/env bash\ntouch "${used}"\n`);
        chmodSync(join(other, "sketch.sh"), 0o755);
      }
      const env = { PATH: process.env.PATH, HOME: home, SKETCH_DIR: join(home, "out") };
      const r = spawnSync("bash", ["-c", `${skillDirVar(dir)}\n"$S/sketch.sh" path demo`], { cwd: home, env, encoding: "utf8" });
      assert.ok(!existsSync(used), "ran the copy in ~/.claude/skills");
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout.trim(), join(home, "out", "demo.html"));
    });
  }
}

test("no bundled skill looks for bundled files under ~/.claude/skills", () => {
  const names = readdirSync(SKILLS);
  const own = new RegExp(`\\.claude/skills/(${names.join("|")})(?![\\w-])|SKILL_DIR`);
  const bad = walk(SKILLS)
    .filter((path) => /\.(md|sh|py|ts|js|mjs)$/.test(path))
    .flatMap((path) => readFileSync(path, "utf8").split("\n")
      .flatMap((line, i) => (own.test(line) ? [`${path.slice(SKILLS.length + 1)}:${i + 1}`] : [])));
  assert.deepEqual(bad, []);
});

test("every skill that writes <skill-dir> says what it is", () => {
  for (const name of readdirSync(SKILLS)) {
    const dir = join(SKILLS, name);
    if (!walk(dir).some((p) => p.endsWith(".md") && readFileSync(p, "utf8").includes("<skill-dir>"))) continue;
    assert.match(readFileSync(join(dir, "SKILL.md"), "utf8"), /`<skill-dir>` is the folder this `SKILL\.md` is in/, name);
  }
});

test("a variable holding the skill folder is quoted where it is used, so a folder with a space works", () => {
  for (const name of readdirSync(SKILLS)) {
    const text = readFileSync(join(SKILLS, name, "SKILL.md"), "utf8");
    for (const [, v] of text.matchAll(/\b([A-Z])="<skill-dir>/g)) {
      const bare = text.split("\n").filter((l) => new RegExp(`(?<!")\\$${v}\\b(?!/reference)`).test(l));
      assert.deepEqual(bare, [], `${name}: $${v} unquoted`);
    }
  }
});
