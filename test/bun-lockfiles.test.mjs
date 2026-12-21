import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Bun 1.4 writes lockfileVersion 2 for a new lockfile. Bun 1.3 can't parse that, so
// `bun install --frozen-lockfile` fails there with "lockfile had changes, but lockfile is frozen".
// Version 1 installs on both, and Bun 1.4 keeps it.
const locks = readdirSync("skills").map((s) => join("skills", s, "bun.lock")).filter((f) => existsSync(f));

test("skill lockfiles use a version Bun 1.3 can read", () => {
  assert.ok(locks.length > 0, "found skill lockfiles");
  for (const f of locks) {
    const v = readFileSync(f, "utf8").match(/"lockfileVersion":\s*(\d+)/)?.[1];
    assert.equal(v, "1", `${f}: lockfileVersion ${v}, set it to 1`);
  }
});
