#!/usr/bin/env node
// Public-repo leak gate with generic patterns only: personal home paths, tracker ids, emails, tokens,
// em dashes. Org- or person-specific terms never belong here; they live in a local, untracked list:
// SCRUB_EXTRA, else SCRUB_BLOCKLIST, else ~/.config/scrub/blocklist.txt when it exists. Same format as
// leak_lint.py and the scrub-check helper: # comment, re:<regex> (case-insensitive, (?-i:...) allowed),
// a bare literal (word-bounded at word-char ends), allow:<regex> (a hit inside an allow match is not a hit).
// A list hit prints file:line (list line N), never the term.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { homedir } from "node:os";

const ROOT = process.argv[2] || process.cwd();
const SKIP = new Set([".git", "node_modules", ".chandlery"]);
const RULES = [
  ["home path", /\/(?:Users|home)\/(?!<|\$|you\b|me\b|name\b|runner\b|user\b|USER\b)[A-Za-z0-9._-]+/],
  ["tracker id", /\bAB#\d{4,}\b|\bPBI[-\s]?\d{3,}\b|\bwork[-\s]?item[-\s]?#?\d{3,}\b/i],
  ["email", /\b[A-Za-z0-9._%+-]+@(?!example\.(?:com|org)|users\.noreply\.github\.com|anthropic\.com)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/],
  ["token", /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9-]{20,}|AKIA[0-9A-Z]{16}|xox[bp]-[A-Za-z0-9-]{10,})\b/],
  ["em dash", /—/],
];
// A whole-term (?-i:...) needs no regex modifier support: compile its body without the i flag (Node < 23).
function compile(src, n, bad) {
  try { return new RegExp(src, "gi"); } catch (e) {
    const m = /^\(\?-i:([\s\S]*)\)$/.exec(src);
    if (m) { try { return new RegExp(m[1], "g"); } catch {} }
    bad.push(n); return null;
  }
}
const LIST = process.env.SCRUB_EXTRA || process.env.SCRUB_BLOCKLIST || join(homedir(), ".config", "scrub", "blocklist.txt");
const TERMS = [], ALLOWS = [], BAD = [];
if (existsSync(LIST)) {
  readFileSync(LIST, "utf8").split("\n").forEach((raw, i) => {
    const l = raw.trim(), n = i + 1;
    if (!l || l.startsWith("#")) return;
    if (l.startsWith("allow:")) { const r = compile(l.slice(6).trim(), n, BAD); if (r) ALLOWS.push(r); return; }
    let src = l.startsWith("re:") ? l.slice(3).trim() : l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (!l.startsWith("re:")) src = (/^\w/.test(l) ? "\\b" : "") + src + (/\w$/.test(l) ? "\\b" : "");
    const r = compile(src, n, BAD); if (r) TERMS.push([n, r]);
  });
}
const listHits = (line) => {
  const spans = ALLOWS.flatMap((a) => [...line.matchAll(a)].map((m) => [m.index, m.index + m[0].length]));
  return TERMS.filter(([, r]) => [...line.matchAll(r)].some((m) => !spans.some(([s, e]) => s <= m.index && m.index + m[0].length <= e))).map(([n]) => n);
};
// SCRUB_ALLOW: comma-separated literals removed before matching (e.g. the repo owner's public handle).
const ALLOW = (process.env.SCRUB_ALLOW || "").split(",").map((s) => s.trim()).filter(Boolean);
const allow = (rel) => rel === "scripts/scrub-check.mjs" || rel.startsWith("test/fixtures/");
const files = [];
(function walk(d) {
  for (const n of readdirSync(d)) {
    if (SKIP.has(n)) continue;
    const p = join(d, n), st = statSync(p);
    if (st.isDirectory()) walk(p); else if (st.size < 2_000_000) files.push(p);
  }
})(ROOT);
let hits = 0;
for (const f of files) {
  const rel = relative(ROOT, f);
  if (allow(rel)) continue;
  const text = readFileSync(f, "utf8");
  if (text.includes("\u0000")) continue;
  text.split("\n").forEach((raw, i) => {
    const line = ALLOW.reduce((l, a) => l.split(a).join(""), raw);
    for (const [label, re] of RULES) {
      const m = re.exec(line);
      if (m) { hits++; console.log(`${rel}:${i + 1}: ${label}: ${m[0]}`); }
    }
    for (const n of listHits(line)) { hits++; console.log(`${rel}:${i + 1} (list line ${n})`); }
  });
}
for (const n of BAD) { hits++; console.log(`BAD list line ${n}: not a valid regex`); }
if (hits) { console.log(`\n${hits} hit(s). Generalize them before pushing.`); process.exit(1); }
console.log(`scrub: ${files.length} files clean${existsSync(LIST) ? `, local list ${TERMS.length} terms ${ALLOWS.length} allow` : ""}`);
