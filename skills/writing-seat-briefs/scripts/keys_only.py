#!/usr/bin/env python3
"""Print a config file's key paths and value TYPES, never its values.

For research seats that must describe a config without leaking secrets.
    python3 -I ~/.claude/skills/writing-seat-briefs/scripts/keys_only.py FILE [FILE...]
JSON, JSONC (// and /* */ comments, trailing commas), TOML. Anything else:
top-level-looking `key:` / `key =` names from each line, values dropped.
"""
import json
import re
import sys


def walk(o, p, out):
    if isinstance(o, dict):
        if not o:
            out.append(f"{p or '.'}  {{}}")
        for k, v in o.items():
            walk(v, f"{p}.{k}", out)
    elif isinstance(o, list):
        out.append(f"{p}  list[{len(o)}]")
        for i, v in enumerate(o[:3]):
            walk(v, f"{p}[{i}]", out)
    else:
        out.append(f"{p}  {type(o).__name__}")


def strip_jsonc(s):
    res, i, n, ins = [], 0, len(s), False
    while i < n:
        c = s[i]
        if ins:
            res.append(c)
            if c == "\\" and i + 1 < n:
                res.append(s[i + 1]); i += 2; continue
            if c == '"':
                ins = False
            i += 1
        elif c == '"':
            ins = True; res.append(c); i += 1
        elif s.startswith("//", i):
            while i < n and s[i] != "\n":
                i += 1
        elif s.startswith("/*", i):
            j = s.find("*/", i + 2); i = n if j < 0 else j + 2
        else:
            res.append(c); i += 1
    return re.sub(r",(\s*[}\]])", r"\1", "".join(res))


def main(path):
    try:
        raw = open(path, encoding="utf-8", errors="replace").read()
    except OSError as e:
        print(f"== {path}\n(unreadable: {type(e).__name__})")
        return
    out = []
    try:
        if path.endswith(".toml"):
            import tomllib
            walk(tomllib.loads(raw), "", out)
        else:
            walk(json.loads(strip_jsonc(raw)), "", out)
    except Exception as e:  # unknown format: key names only, line by line
        out.append(f"(not JSON/TOML: {type(e).__name__}; key names only)")
        for ln, line in enumerate(raw.splitlines(), 1):
            m = re.match(r"^\s*([A-Za-z0-9_.\-\[\]\"']+)\s*[:=]", line)
            if m:
                out.append(f"L{ln} {m.group(1)}")
    print(f"== {path}")
    print("\n".join(out))


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    for p in sys.argv[1:]:
        main(p)
