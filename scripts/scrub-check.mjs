#!/usr/bin/env node
// Public-repo leak gate with generic patterns only: personal home paths, tracker ids, emails, tokens,
// em dashes. Org- or person-specific terms never belong here; they live in a local, untracked list:
// SCRUB_EXTRA, else SCRUB_BLOCKLIST, else ~/.config/scrub/blocklist.txt when it exists. Same format as
// leak_lint.py and the scrub-check helper: # comment, re:<regex> (case-insensitive, (?-i:...) allowed),
// a bare literal (word-bounded at word-char ends), allow:<regex> (a hit inside an allow match is not a hit).
// A list hit prints file:line (list line N), never the term. An entry that can match fewer than 3 chars is
// skipped with a stderr 'SHORT list line N' warning that never prints it.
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
// Shortest string a regex source can match, as Python's sre getwidth()[0] counts it: anchors, \b and lookarounds
// are zero-width, a backreference counts its group. A list entry under MIN_WIDTH is skipped (min 3, as in
// leak_lint.py and the scrub-check helper), so a 2-letter term can't flag ordinary text.
const MIN_WIDTH = 3;
function minWidth(src) {
  let i = 0, ngroup = 0;
  const groups = {};
  const alt = () => {
    let best = seq();
    while (src[i] === "|") { i++; best = Math.min(best, seq()); }
    return best;
  };
  const seq = () => {
    let w = 0;
    while (i < src.length && src[i] !== "|" && src[i] !== ")") {
      let a = atom();
      const q = src[i];
      if (q === "*" || q === "?") { a = 0; i++; }
      else if (q === "+") { i++; }
      else if (q === "{") {
        const m = /^\{(\d+)(,\d*)?\}/.exec(src.slice(i));
        if (m) { a *= Number(m[1]); i += m[0].length; }
      }
      if (src[i] === "?" && /[*+?}]/.test(src[i - 1] || "")) i++; // lazy
      w += a;
    }
    return w;
  };
  const atom = () => {
    const c = src[i];
    if (c === "(") {
      i++;
      let zero = false, id = null;
      if (src[i] !== "?") id = String(++ngroup);
      else {
        const look = /^\?(=|!|<=|<!)/.exec(src.slice(i));
        const named = /^\?<[A-Za-z_$][\w$]*>/.exec(src.slice(i));
        const mods = /^\?[a-zA-Z]*(-[a-zA-Z]*)?:/.exec(src.slice(i));
        if (look) { zero = true; i += look[0].length; }
        else if (named) { id = String(++ngroup); groups["<" + named[0].slice(2, -1)] = id; i += named[0].length; }
        else if (mods) i += mods[0].length;
      }
      const w = alt();
      i++; // ")"
      if (id) groups[id] = w;
      return zero ? 0 : w;
    }
    if (c === "[") {
      i++;
      if (src[i] === "^") i++;
      if (src[i] === "]") i++;
      while (i < src.length && src[i] !== "]") i += src[i] === "\\" ? 2 : 1;
      i++;
      return 1;
    }
    if (c === "^" || c === "$") { i++; return 0; }
    if (c === "\\") {
      const n = src[i + 1];
      if (n === "b" || n === "B") { i += 2; return 0; }
      if (/[1-9]/.test(n)) { const m = /^\\(\d+)/.exec(src.slice(i)); i += m[0].length; return groups[m[1]] || 0; }
      if (n === "k" && src[i + 2] === "<") { const e = src.indexOf(">", i); const id = groups[src.slice(i + 2, e)]; i = e + 1; return groups[id] || 0; }
      const m = /^\\(x[0-9a-fA-F]{2}|u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|c[A-Za-z]|[pP]\{[^}]*\}|.)/su.exec(src.slice(i));
      i += m ? m[0].length : 1;
      return 1;
    }
    i += String.fromCodePoint(src.codePointAt(i)).length;
    return 1;
  };
  return alt();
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
    const r = compile(src, n, BAD);
    if (r && minWidth(src) < MIN_WIDTH) console.error(`SHORT list line ${n}: can match fewer than ${MIN_WIDTH} chars, skipped`);
    else if (r) TERMS.push([n, r]);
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
