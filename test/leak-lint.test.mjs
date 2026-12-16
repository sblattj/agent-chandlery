import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const LINT = join(dirname(fileURLToPath(import.meta.url)), "..", "skills", "scrub-and-open-issue", "scripts", "leak_lint.py");

// Decoys are built at runtime, so their text is never in the repo; no real list is read.
const one = "Ж"; // 1-char literal, no word bounds
const two = "q" + "z"; // 2-char literal, word-bounded
const rx2 = "k8" + "v?"; // re: shortest match is 2 chars
const long = "zorb" + "quent77"; // controls: shortest match 3 or more
const rx3 = "w8" + "?x7";

function lint(listLines, draft) {
  const d = mkdtempSync(join(tmpdir(), "chandlery-leak-lint-"));
  writeFileSync(join(d, "list.txt"), ["# decoy list", ...listLines].join("\n") + "\n");
  writeFileSync(join(d, "deny.txt"), "# empty denylist\n");
  writeFileSync(join(d, "draft.md"), draft);
  const r = spawnSync("python3", ["-I", LINT, "--denylist", join(d, "deny.txt"), "--blocklist", join(d, "list.txt"), join(d, "draft.md")],
    { encoding: "utf8", env: { PATH: process.env.PATH, HOME: d } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

test("leak_lint refuses list entries that can match fewer than 3 chars, by line number only", () => {
  // the draft holds every short decoy as a whole word, so an entry that is still used would hit
  const r = lint([one, two, `re:${rx2}`, long], `a ${one} b\nsee ${two} here\nk8v and k8\n`);
  for (const n of [2, 3, 4]) {
    assert.match(r.err, new RegExp(`SHORT blocklist line ${n}: can match fewer than 3 chars, skipped`), `line ${n} refused`);
    assert.doesNotMatch(r.out, new RegExp(`\\[blocklist line ${n}\\]`), `line ${n} not used to scan`);
  }
  assert.doesNotMatch(r.err, /SHORT blocklist line 5/, "the 3+ char entry stays");
  assert.equal(r.code, 0, `no hits once short entries are out\n${r.out}`);
  const all = r.out + r.err;
  assert.ok(!all.includes(one) && !all.includes("k8v") && !new RegExp(`\\b${two}\\b`, "i").test(all), "no entry text printed");
});

test("leak_lint still flags 3+ char entries (control)", () => {
  const r = lint([long, `re:${rx3}`], `one ${long} two\nthree wx7 four\n`);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /:1 \[blocklist line 2\]$/m);
  assert.match(r.out, /:2 \[blocklist line 3\]$/m);
  assert.doesNotMatch(r.err, /SHORT/);
});
