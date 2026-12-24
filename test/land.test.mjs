import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

// LAND_SH points the same tests at another copy of the script (to show a red run against an older one).
const LAND = resolve(process.env.LAND_SH || "skills/landing-an-approved-github-pr-blocked-by-threads/land.sh");
const has = (bin) => spawnSync(bin, ["--version"]).status === 0;
const missing = ["zsh", "jq"].filter((b) => !has(b));
const skip = missing.length && !process.env.CI ? `${missing.join(", ")} not installed` : false;

// A stand-in gh: serves the scenario, logs every call, and counts anything that is not a known read as a write.
const FAKE_GH = `#!/usr/bin/env node
const fs = require("fs"), cp = require("child_process");
const dir = process.env.FAKE_DIR, argv = process.argv.slice(2);
const sc = JSON.parse(fs.readFileSync(dir + "/scenario.json", "utf8"));
const st = fs.existsSync(dir + "/state.json") ? JSON.parse(fs.readFileSync(dir + "/state.json", "utf8")) : { reads: 0, resolved: [], replies: [], merged: false, armed: false };
const save = () => fs.writeFileSync(dir + "/state.json", JSON.stringify(st));
const field = (k) => { const a = argv.find((x) => x.startsWith(k + "=")); return a && a.slice(k.length + 1); };
const query = field("query") || "";
const is = (...w) => w.every((v, i) => argv[i] === v);
let write = true;
if (is("repo", "view") || is("pr", "view")) write = false;
else if (is("api", "graphql")) write = !query.trim().startsWith("query");
else if (argv[0] === "api" && !argv.some((a) => ["-X", "--method", "-F", "-f", "--field", "--raw-field", "--input"].includes(a))) write = false;
else if (argv[0] === "api" && /\\/reviews$/.test(argv[1])) write = false;
fs.appendFileSync(dir + "/calls.jsonl", JSON.stringify({ write, argv }) + "\\n");

const out = (v) => {
  const i = argv.indexOf("--jq");
  const text = typeof v === "string" ? v : JSON.stringify(v);
  if (i < 0) return process.stdout.write(text + "\\n");
  process.stdout.write(cp.execFileSync("jq", ["-r", argv[i + 1]], { input: text }));
};
const slice = (all, size, after) => {
  const from = Number(after || 0), to = Math.min(from + size, all.length);
  return { totalCount: all.length, pageInfo: { hasNextPage: to < all.length, endCursor: String(to) }, nodes: all.slice(from, to) };
};
// Thread state as of the current full read: "when" adds something only from that read on.
const threads = () => (sc.threads || [])
  .filter((t) => (t.from || 1) <= st.reads)
  .map((t) => ({ id: t.id, isResolved: !!t.isResolved || st.resolved.includes(t.id), isOutdated: !!t.isOutdated,
    comments: t.comments.filter((c) => (c.from || 1) <= st.reads).map((c, n) => ({ databaseId: c.id, url: "https://github.com/o/r/pull/1#discussion_r" + c.id, body: c.text, bodyText: c.text, author: { login: c.by } })) }));
const view = () => ({ state: st.merged ? "MERGED" : "OPEN", isDraft: !!sc.draft, mergeable: sc.mergeable || "MERGEABLE",
  mergeStateStatus: sc.mergeState || "CLEAN", reviewDecision: "APPROVED", headRefOid: "abc", baseRefName: "main",
  autoMergeRequest: st.armed || sc.preArmed ? {} : null, author: { login: "me" }, mergeCommit: { oid: "def" }, statusCheckRollup: [] });

if (is("repo", "view")) out({ nameWithOwner: "o/r" });
else if (is("pr", "view")) out(view());
else if (is("pr", "update-branch")) out("updated");
else if (is("pr", "merge")) {
  if (argv.includes("--disable-auto")) { st.armed = false; save(); }
  else if (argv.includes("--auto")) { st.armed = true; save(); }
  else if (sc.refuseDirect) { st.refused = true; save(); process.exit(1); }
  else { st.merged = true; save(); }
} else if (is("api", "user")) out({ login: "me" });
else if (is("api", "graphql") && query.includes("resolveReviewThread")) {
  st.resolved.push(/threadId:"([^"]+)"/.exec(query)[1]); save(); out({ data: {} });
} else if (is("api", "graphql")) {
  const node = query.includes("node(id:");
  if (!node && !field("after")) { st.reads++; save(); }
  const fail = sc.readFail;
  if (fail && st.reads >= (fail.from || 1) && (!fail.on || (fail.on === "comments") === node) && (!fail.later || field("after"))) {
    if (fail.how === "exit") process.exit(1);
    if (fail.how === "empty") process.exit(0);
    if (fail.how === "cut") out('{"data":{"repository":{"pullRequest":{"reviewThreads":{"nodes":[');
    if (fail.how === "errors") out({ data: { repository: { pullRequest: null } }, errors: [{ message: "boom" }] });
    if (fail.how === "short") out({ data: { repository: { pullRequest: { reviewThreads: { totalCount: 3, pageInfo: { hasNextPage: false, endCursor: "0" }, nodes: [] } } } } });
    process.exit(0);
  }
  if (node) {
    const t = threads().find((x) => x.id === field("id"));
    out({ data: { node: { comments: slice(t.comments, sc.commentPage || 100, field("after")) } } });
  } else {
    const all = threads().map((t) => ({ ...t, comments: slice(t.comments, sc.commentPage || 100) }));
    // The script of 0.1.0 asks with --jq and reads only the first page.
    out({ data: { repository: { pullRequest: { reviewThreads: slice(all, sc.threadPage || 100, field("after")) } } } });
  }
} else if (argv[0] === "api" && /\\/replies$/.test(argv[3])) { st.replies.push(argv[3]); save(); out({ html_url: "https://github.com/o/r/reply" }); }
else if (argv[0] === "api" && /\\/reviews$/.test(argv[1])) out([[{ user: { login: "rev" }, state: "APPROVED", submitted_at: "2026-01-01T00:00:00Z" }]]);
else if (argv[0] === "api") out({ allow_squash_merge: true });
else process.exit(64);
`;

const comment = (id, text, by = "rev", from) => ({ id, text, by, from });
const thread = (id, comments, extra = {}) => ({ id, comments, ...extra });
const settled = (id = "T_ok") => thread(id, [comment(100, "nit: rename this"), comment(101, "done", "me")]);

function land(scenario, args = []) {
  const d = mkdtempSync(join(tmpdir(), "chandlery-land-"));
  writeFileSync(join(d, "gh"), FAKE_GH);
  writeFileSync(join(d, "sleep"), "#!/bin/sh\nexit 0\n");
  chmodSync(join(d, "gh"), 0o755);
  chmodSync(join(d, "sleep"), 0o755);
  writeFileSync(join(d, "scenario.json"), JSON.stringify(scenario));
  if (scenario.replies) {
    writeFileSync(join(d, "replies.json"), JSON.stringify(scenario.replies.map((cid) => ({ cid: String(cid), body: "Fixed." }))));
    args = [...args, "--replies", join(d, "replies.json")];
  }
  const r = spawnSync("zsh", ["-f", LAND, "1", "-R", "o/r", "--wait", "0", ...args], {
    encoding: "utf8", timeout: 60000,
    env: { PATH: `${d}:${process.env.PATH}`, HOME: d, FAKE_DIR: d, LOG: join(d, "land.log") },
  });
  const calls = existsSync(join(d, "calls.jsonl")) ? readFileSync(join(d, "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  const writes = calls.filter((c) => c.write).map((c) => c.argv.join(" "));
  return { code: r.status, out: r.stdout + r.stderr, writes };
}

const url = (id) => `https://github.com/o/r/pull/1#discussion_r${id}`;
const held = (r, ...ids) => {
  assert.equal(r.code, 7, r.out);
  assert.deepEqual(r.writes, [], r.out);
  for (const id of ids) assert.ok(r.out.includes(url(id)), `names ${url(id)}\n${r.out}`);
  assert.match(r.out, /resolve the thread/i);
};

test("control: with no hold the script resolves, updates and merges, and the recorder sees each write", { skip }, () => {
  const r = land({ threads: [settled(), thread("T_q", [comment(200, "why?")])], replies: [200], mergeState: "BEHIND" });
  assert.equal(r.code, 0, r.out);
  const all = r.writes.join("\n");
  assert.match(all, /pr update-branch/);
  assert.match(all, /comments\/200\/replies/);
  assert.equal(r.writes.filter((w) => w.includes("resolveReviewThread")).length, 2);
  assert.match(all, /pr merge 1 -R o\/r --squash/);
});

test("your own Hold: thread is not treated as settled", { skip }, () => {
  held(land({ threads: [thread("T_h", [comment(1, "Hold: wait for the migration", "me")])] }), 1);
});

test("a hold stops before update-branch, replies and other threads, and no option overrides it", { skip }, () => {
  const scenario = { threads: [settled(), thread("T_q", [comment(200, "why?")]), thread("T_h", [comment(1, "Hold: not yet")])], replies: [1, 200], mergeState: "BEHIND" };
  held(land(scenario), 1);
  held(land(scenario, ["--resolve-unreplied"]), 1);
  held(land(scenario, ["--dry-run"]), 1);
});

test("a hold is reported even on a conflicting or draft PR", { skip }, () => {
  const threads = [thread("T_h", [comment(1, "Hold: not yet")])];
  held(land({ threads, mergeable: "CONFLICTING" }), 1);
  held(land({ threads, draft: true }), 1);
});

test("capitals and leading white space count, as does an outdated thread", { skip }, () => {
  held(land({ threads: [thread("T_1", [comment(1, "  \n HOLD : no")]), thread("T_2", [comment(2, "hold: no")], { isOutdated: true })] }), 1, 2);
});

test("a later Hold: reply by anyone holds the thread, even with your answer after it", { skip }, () => {
  held(land({ threads: [thread("T_h", [comment(1, "why?"), comment(2, "Hold: until Friday"), comment(3, "ok", "me")])] }), 2);
});

test("a resolved hold is lifted, and hold as a plain word is not one", { skip }, () => {
  const r = land({ threads: [
    thread("T_old", [comment(1, "Hold: done now")], { isResolved: true }),
    thread("T_word", [comment(2, "Holding this: fine"), comment(3, "please hold: no, ship it", "me")]),
  ] });
  assert.equal(r.code, 0, r.out);
  assert.match(r.writes.join("\n"), /pr merge/);
});

test("a hold on the second page of threads or of comments is found", { skip }, () => {
  held(land({ threadPage: 1, threads: [settled("T_a"), settled("T_b"), thread("T_h", [comment(1, "Hold: page three")])] }), 1);
  const filler = [comment(10, "one"), comment(11, "two", "me"), comment(12, "Hold: page three of comments"), comment(13, "ok", "me")];
  held(land({ commentPage: 1, threads: [thread("T_h", filler)] }), 12);
});

test("a failed or cut-off read of the threads stops the script with no writes", { skip }, () => {
  const threads = [settled("T_a"), settled("T_b")];
  const cases = [
    ...["exit", "empty", "cut", "errors", "short"].map((how) => ({ readFail: { how } })),
    { readFail: { how: "exit", later: true }, threadPage: 1 },
    { readFail: { how: "cut", on: "comments" }, commentPage: 1 },
  ];
  for (const c of cases) {
    const r = land({ threads, mergeState: "BEHIND", ...c }, ["--resolve-unreplied"]);
    assert.equal(r.code, 5, `${JSON.stringify(c)}\n${r.out}`);
    assert.deepEqual(r.writes, [], JSON.stringify(c));
    assert.match(r.out, /could not read every review thread/);
  }
});

test("a hold added after the first check stops the merge", { skip }, () => {
  held(land({ threads: [thread("T_h", [comment(1, "Hold: just added")], { from: 2 })] }), 1);
});

test("a hold added to a thread before it is resolved keeps it open", { skip }, () => {
  held(land({ threads: [thread("T_q", [comment(1, "nit"), comment(2, "done", "me"), comment(3, "Hold: one more thing", "rev", 2)])] }), 3);
});

test("a hold added to a thread this run has just resolved still stops the merge", { skip }, () => {
  const r = land({ threads: [thread("T_q", [comment(1, "nit"), comment(2, "done", "me"), comment(3, "Hold: too late?", "rev", 3)])] });
  assert.equal(r.code, 7, r.out);
  assert.ok(!r.writes.some((w) => w.startsWith("pr merge")), r.writes.join("\n"));
});

test("a hold added after the direct merge is refused stops auto-merge from being armed", { skip }, () => {
  const r = land({ refuseDirect: true, threads: [thread("T_h", [comment(1, "Hold: now")], { from: 3 })] });
  assert.equal(r.code, 7, r.out);
  assert.ok(!r.writes.some((w) => w.includes("--auto")), r.writes.join("\n"));
});

test("a hold seen while waiting on auto-merge disarms it", { skip }, () => {
  const r = land({ refuseDirect: true, threads: [thread("T_h", [comment(1, "Hold: now")], { from: 4 })] });
  assert.equal(r.code, 7, r.out);
  assert.match(r.writes.at(-1), /pr merge 1 -R o\/r --disable-auto/, r.writes.join("\n"));
});

test("auto-merge armed before this run is reported, not touched", { skip }, () => {
  const r = land({ preArmed: true, threads: [thread("T_h", [comment(1, "Hold: no")])] });
  held(r, 1);
  assert.match(r.out, /already armed.*--disable-auto/);
});
