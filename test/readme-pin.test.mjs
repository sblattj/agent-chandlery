// The README's pinned tag is the version being released.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const readme = readFileSync("README.md", "utf8");

test("every npx command and clone in the README names this version's tag", () => {
  const specs = [...readme.matchAll(/github:sblattj\/agent-chandlery(#[\w.-]*\w)?/g)].map((m) => m[1]);
  assert.ok(specs.length > 0);
  assert.deepEqual(specs.filter((t) => t !== `#v${version}`), []);
  const tags = [...readme.matchAll(/(?:--branch |agent-chandlery-|#)v(\d+\.\d+\.\d+(?:-[\w.]*\w)?)/g)].map((m) => m[1]);
  assert.ok(readme.includes(`--branch v${version} `));
  assert.deepEqual([...new Set(tags)], [version]);
  assert.deepEqual([...new Set([...readme.matchAll(/"version": "([^"]+)"/g)].map((m) => m[1]))], [version]);
});

// Interactive zsh does not treat # as a comment by default, so a pasted line runs its comment too.
test("comments in the README's commands hold nothing a shell acts on", () => {
  const install = readme.slice(0, readme.indexOf("## Goal state"));
  const bad = [...install.matchAll(/```bash\n([\s\S]*?)```/g)].flatMap((m) => m[1].split("\n"))
    .filter((line) => /\s#\s.*[;&|()<>*?$`'"]/.test(line));
  assert.deepEqual(bad, []);
});
