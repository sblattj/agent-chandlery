#!/usr/bin/env python3
"""Leak-lint issue text before filing it on a public/personal GitHub repo.

Reports PII / employer / secret hits by line and exits 1 if any are found, so
the caller keeps rewriting until the draft is clean.

Usage:
  leak_lint.py [--denylist PATH] [--blocklist PATH] FILE [FILE ...]

Patterns come from three places:
  - built-in structural detectors (emails, tokens, home paths, ...)
  - reference/denylist.txt next to this script (generic, shareable)
  - the local-only blocklist ~/.config/scrub/blocklist.txt (or $SCRUB_BLOCKLIST)
    holding employer/teammate/internal terms. It is never committed. If it is
    missing the linter warns and runs without it. A blocklist hit prints the
    list's line number, never the term. 'allow:<regex>' lines in either list
    clear a hit that falls inside an allow match. An entry that can match
    fewer than 3 chars is skipped with a 'SHORT <list> line N' warning that
    never prints the entry, so a short term can't flag ordinary text.
"""
from __future__ import annotations
import argparse
import os
import pathlib
import re
import sys

try:
    import re._parser as _sre_parse
except ImportError:  # Python < 3.11
    import sre_parse as _sre_parse

MIN_WIDTH = 3  # list entries that can match fewer chars are refused

HERE = pathlib.Path(__file__).resolve().parent
DEFAULT_DENYLIST = HERE.parent / "reference" / "denylist.txt"
DEFAULT_BLOCKLIST = pathlib.Path(
    os.environ.get("SCRUB_BLOCKLIST", "~/.config/scrub/blocklist.txt")).expanduser()

# Always-on structural detectors. (label, compiled regex)
BUILTIN = [
    ("email", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")),
    ("github-token", re.compile(r"gh[opsu]_[A-Za-z0-9]{20,}")),
    ("aws-access-key", re.compile(r"AKIA[0-9A-Z]{16}")),
    ("private-key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("secret-assignment", re.compile(
        r"(?i)\b(secret|password|passwd|api[_-]?key|access[_-]?token|bearer)\b\s*[:=]\s*\S+")),
    # Spelled so this file does not match its own detectors when linted.
    ("home-path", re.compile(r"/(?:Users|home)/[^/\s]+")),
    ("worktree-or-temp-path", re.compile(
        r"(?:~|/(?:Users)/[^/\s]+)/\.wt/\S+|/private/(?:tmp)/\S+|\bscratch[p]ad\b")),
    ("azure-devops", re.compile(r"(?i)\b(?:dev\.azure\.com|[\w.-]*\.visualstudio\.com)\b")),
]


def load_denylist(path: pathlib.Path, label: str = "denylist"):
    """(patterns, allows). One entry per line: '# comment', 're:<regex>' (case-insensitive), a bare literal
    (word-bounded at a word char), 'allow:<regex>' (a hit inside an allow match is not a hit). For the local
    blocklist the label carries the list's line number, so a hit never needs to quote the private term."""
    pats, allows = [], []
    if not path.exists():
        return pats, allows
    for n, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        lab = f"{label} line {n}" if label == "blocklist" else label
        try:
            if line.startswith("allow:"):
                allows.append(re.compile(line[6:].strip(), re.I))
                continue
            if line.startswith("re:"):
                pat = line[3:].strip()
            else:
                lb = r"\b" if (line[:1].isalnum() or line[:1] == "_") else ""
                rb = r"\b" if (line[-1:].isalnum() or line[-1:] == "_") else ""
                pat = lb + re.escape(line) + rb
            rx = re.compile(pat, re.I)
        except re.error as e:
            print(f"warning: bad regex in {label} line {n}: {e}", file=sys.stderr)
            continue
        if _sre_parse.parse(pat).getwidth()[0] < MIN_WIDTH:
            print(f"warning: SHORT {label} line {n}: can match fewer than {MIN_WIDTH} chars, skipped", file=sys.stderr)
            continue
        pats.append((lab, rx))
    return pats, allows


def scan(text: str, patterns, allows=()):
    seen = set()
    hits = []
    for lineno, line in enumerate(text.splitlines(), 1):
        spans = [m.span() for a in allows for m in a.finditer(line)]
        for label, rx in patterns:
            for m in rx.finditer(line):
                if any(s <= m.start() and m.end() <= e for s, e in spans):
                    continue
                frag = m.group(0)
                key = (lineno, label, frag)
                if key in seen:
                    continue
                seen.add(key)
                hits.append((lineno, label, frag))
    return hits


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("files", nargs="+")
    ap.add_argument("--denylist", default=str(DEFAULT_DENYLIST))
    ap.add_argument("--blocklist", default=str(DEFAULT_BLOCKLIST))
    args = ap.parse_args()

    blocklist = pathlib.Path(args.blocklist).expanduser()
    if not blocklist.exists():
        print(f"warning: local blocklist not found at {blocklist}; employer/teammate "
              "terms are NOT being checked. Create it (one term, re:regex or allow:regex per line) "
              "or set SCRUB_BLOCKLIST.", file=sys.stderr)
    deny, deny_allow = load_denylist(pathlib.Path(args.denylist))
    block, block_allow = load_denylist(blocklist, "blocklist")
    patterns = BUILTIN + deny + block
    allows = deny_allow + block_allow
    total = 0
    for f in args.files:
        p = pathlib.Path(f)
        if not p.exists():
            print(f"error: no such file: {f}", file=sys.stderr)
            return 2
        hits = scan(p.read_text(encoding="utf-8"), patterns, allows)
        for lineno, label, frag in hits:
            if label.startswith("blocklist"):  # never echo a private term into a transcript or log
                print(f"{f}:{lineno} [{label}]")
            else:
                print(f'{f}:{lineno} [{label}] "{frag}"')
        total += len(hits)

    if total:
        print(f"\nFAIL: {total} potential leak(s). Reword and re-run.", file=sys.stderr)
        return 1
    print("clean: no leaks detected")
    return 0


if __name__ == "__main__":
    sys.exit(main())
