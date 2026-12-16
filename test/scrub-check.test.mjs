import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const SCRUB = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "scrub-check.mjs");

// Decoys are built at runtime, so their text is never in the repo; no real list is read.
const one = "Ж"; // 1-char literal, no word bounds
const two = "q" + "z"; // 2-char literal, word-bounded
const rx2 = "k8" + "v?"; // re: shortest match is 2 chars
const ref2 = "(j)" + "\\1"; // re: a backreference doubles a 1-char group: 2 chars
const long = "zorb" + "quent78"; // controls: shortest match 3 or more
const rx3 = "w8" + "?x7";
const ref4 = "(mn)" + "\\1";

function scrub(listLines, draft) {
  const d = mkdtempSync(join(tmpdir(), "chandlery-scrub-"));
  mkdirSync(join(d, "tree"));
  writeFileSync(join(d, "list.txt"), ["# decoy list", ...listLines].join("\n") + "\n");
  writeFileSync(join(d, "tree", "draft.md"), draft);
  const r = spawnSync(process.execPath, [SCRUB, join(d, "tree")],
    { encoding: "utf8", env: { PATH: process.env.PATH, HOME: d, SCRUB_EXTRA: join(d, "list.txt") } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

test("scrub-check.mjs refuses list entries that can match fewer than 3 chars, by line number only", () => {
  // the draft holds every short decoy as a whole word, so an entry that is still used would hit
  const r = scrub([one, two, `re:${rx2}`, `re:${ref2}`, long], `a ${one} b\nsee ${two} here\nk8v and k8\njj\n`);
  for (const n of [2, 3, 4, 5]) {
    assert.match(r.err, new RegExp(`SHORT list line ${n}: can match fewer than 3 chars, skipped`), `line ${n} refused\n${r.err}`);
    assert.doesNotMatch(r.out, new RegExp(`\\(list line ${n}\\)`), `line ${n} not used to scan`);
  }
  assert.doesNotMatch(r.err, /SHORT list line 6/, "the 3+ char entry stays");
  assert.equal(r.code, 0, `no hits once short entries are out\n${r.out}`);
  assert.match(r.out, /local list 1 terms 0 allow/);
  const all = r.out + r.err;
  assert.ok(!all.includes(one) && !all.includes("k8v") && !new RegExp(`\\b${two}\\b`, "i").test(all), "no entry text printed");
});

test("scrub-check.mjs still flags 3+ char entries (control)", () => {
  const r = scrub([long, `re:${rx3}`, `re:${ref4}`], `one ${long} two\nthree wx7 four\nmnmn\n`);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /draft\.md:1 \(list line 2\)/);
  assert.match(r.out, /draft\.md:2 \(list line 3\)/);
  assert.match(r.out, /draft\.md:3 \(list line 4\)/);
  assert.doesNotMatch(r.err, /SHORT/);
});
