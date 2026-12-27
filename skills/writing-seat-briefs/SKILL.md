---
name: writing-seat-briefs
description: Use when writing any subagent dispatch prompt, Workflow agent() brief, seat instructions, or a multi-wave fan-out fact base.
---

# Writing seat briefs

`<skill-dir>` is the folder this `SKILL.md` is in, here and in the other files in this skill's folder: use that folder's absolute path (your client shows it, or it is where you read this file from).

The full measured text of every rule is in `rules/` next to this file. Read a rule's file whenever your brief touches that topic; this file is the checklist, the label index, and the one gate block a claim-gate hook, if you run one, parses.
A brief is a set of claims, and every claim a seat cannot re-derive is one it will re-derive at your expense or act on wrongly.

## Checklist (rules 4-25)

- **4** (`rules/rule-04-facts.md`, 25 KB) Cite the line that implements each fact, as `file:LINE (symbol)`, or mark it UNVERIFIED. Quoted file content, set claims (checked on one member), 'branches from <sha>', schema claims and grep hits are all claims: paste real artifacts and check sets exhaustively.
- **5** (`rules/rule-05-timeouts.md`, 8.3 KB) A command over ~2 min needs the Bash `timeout:` (ms) or `run_in_background`; the brief says which and names the runtime. A `&` job in a non-interactive shell ignores SIGINT.
- **6** (`rules/rule-06-check-design.md`, 22 KB) Check design is a claim: the closing check must be able to see what the seat edits, and must be able to fail (control case). Run every copied command once yourself; confirm a fixture can show the failure before building it; name the unit of any count.
- **7** (`rules/rule-07-fact-base.md`, 11 KB) A fan-out fact base is re-read by later waves, so its summaries lie: link detail, keep each number with its qualifier, brief a refuter with the whole finding index, and check local branches and the remote for another session on the same issues.
- **8** (`rules/rule-08-awk-window.md`, 2.9 KB) An `awk` line window still spills on long lines (truncate columns too), and an `awk` read does not satisfy the Write tool's read gate: use Read.
- **9** (`rules/rule-09-names.md`, 11 KB) Every name in a brief (function, flag, enum member, file section) must exist; check it at the seat's base. Enum order is contract. Shared append-only files (CHANGELOG, enums) need one writer, and wrapper briefs derive params from the wrapped CLI.
- **10** (`rules/rule-10-runs.md`, 18 KB) A 'run this' line claims read-only, green now, and permitted. Give the known baseline (two for a merge), run relayed commands yourself, hand a runnable old tree for red/green, price live-API and full-suite runs, and warn that `uv run` and `gh --comments` misbehave.
- **11** (`rules/rule-11-gated-commands.md`, 14 KB) A refused command kills the whole compound: heredocs in their own call, one command per call. Paste the PER-SEAT block from SKILL.md (from disk, not memory) into every seat brief, plus the HOME= line for CLI smoke tests; quote `echo "=== x ==="` banners. Never `rm -rf $VAR/...`: write a literal path or `"${VAR:?}"` (11(cc)).
- **12** (`rules/rule-12-pointers.md`, 18 KB) A pointer is a claim about the thing pointed at: raw vs trimmed artifact, the base commit not your checkout, tracker acceptance pasted verbatim, generated files vs sources, and the observable confirmed to exist in the stream you named.
- **13** (`rules/rule-13-output-paths.md`, 6.6 KB) Output and scratch paths must be allowed: no REPORT/SUMMARY/FINDINGS/ANALYSIS*.md basenames, scratch under /tmp not in the repo, no writes into a sibling worktree, create scratch dirs before the wave, long tables appended row by row.
- **14** (`rules/rule-14-grain.md`, 2.4 KB) N independent items means N dispatches: at most 5 edit items per light seat, 8 read-only per explore seat, 1 judgment item per standard seat. A numbered list of more than 5 is a defect at any rating.
- **15** (`rules/rule-15-askuserquestion-relay.md`, 2.5 KB) If the go-ahead came via AskUserQuestion, open every Workflow `agent()` prompt with the Authorization block in the rule file, because the harness may relay an older message that 'wins'.
- **16** (`rules/rule-16-paraphrase.md`, 3.8 KB) Point at a rule table, never paraphrase it. Paste reviewer constraints with line numbers (or label them yours), and grep the brief's own code against each constraint before dispatching the reviewer.
- **17** (`rules/rule-17-shared-checkout.md`, 8.1 KB) Seats sharing one checkout: put the ban list (stash, checkout, restore, reset, rebase, push), the literal `Claude-Session-Id:` line (repos that commit in place; PR repos carry none) and a red-proof command in the prompt text itself, not in a file it points to.
- **18** (`rules/rule-18-merge-traps.md`, 3.4 KB) Merge seats: one merge per Bash call and no pipe through tail/head, commit conflicts with `--cleanup=strip`, never slice seat notes, and run the typecheck after merging a shared-type change.
- **19** (`rules/rule-19-redesign.md`, 1.6 KB) After two list-extension fix rounds ('also handle X') the next brief asks for a different design and makes the seat name the class, not the instance.
- **20** (`rules/rule-20-deferred.md`, 0.9 KB) Tell reviewers what is deliberately deferred (for example CHANGELOG belongs to the release step), or every absence is graded a defect.
- **21** (`rules/rule-21-issue-fix.md`, 1.7 KB) An issue-fix brief uses the issue's own failure case as the acceptance check. A seat's 'remaining gap' or 'limitation' is unfinished scope, not a caveat to relay.
- **22** (`rules/rule-22-plan-lifecycle.md`, 5.3 KB) A plan brief names the resource lifecycle (every opened resource has a close, fixtures yield and close) and the malformed inputs the plan's code must test, since the plan seat never runs its own code.
- **23** (`rules/rule-23-docs-sweep.md`, 1.3 KB) A behaviour-changing brief names the docs describing the old behaviour (give the path or a grep sweep), and a 'follow where X flows' pointer says which versions it holds for.
- **24** (`rules/rule-24-web-research.md`, 1.8 KB) Web research: name sources WebFetch cannot read (403, 429, JS-empty pages) and the fallback, and say which source wins a conflict (the primary page, not the aggregator).
- **25** (`rules/rule-25-macos-contracts.md`, 5.0 KB) macOS/zsh facts come from running them once (read -p, setsid, pgrep -E, ps -E, ugrep, empty globs, tsx .mts, strings floods, whence -p, ls ./*). Print key NAMES only via `scripts/keys_only.py`, cited as `<skill-dir>/scripts/keys_only.py`. Freeze cross-seat interfaces before the wave.
- **Worktree traps** (`rules/worktree-traps.md`, 9.4 KB) A seat in another repo gets no `isolation` and makes its worktree in step 0; a fresh worktree has no node_modules (cp -R); read sibling seats by branch, never directory; a worktree branches from origin/<default>, not your HEAD; cite `:LINE (symbol)` with the SHA pinned, never a range.
- **Moved out of hooks** (`rules/moved-out-of-hooks.md`, 0.8 KB) Mutation testing needs a scratch copy or carve-out; a mechanism's name (debounce) is its own claim; a fix directive's 'so that Y' is a hypothesis.

## Index: labels used elsewhere

Every label `N(x)`, `Rule N`, or `§N` resolves to `rules/rule-NN-*.md` (NN = N, two digits; file names are in the checklist). Lettered sub-rules exist in: 4 g-k x-z (4(z) is the worktree base-sha claim); 6 a-m x-z aa-dd; 7 a-h (7(g) other-session check, 7(f) refuter index); 9 a-e x-z aa (9(y) shared append-only file); 10 a-m x (10(g) relayed command, 10(k) `gh --comments`); 11 x-z aa-cc (11(x) isolation gate, 11(aa) `=` banner, 11(cc) `rm -rf $VAR`); 12 a-m (12(e) name the observable); 13 a-f; 14 a-b; 17 a-d (§17 = rule 17, §21 = rule 21). Rule 16 and 4(g)/4(i)/4(y) have 'second/third instance' paragraphs inside the same file. Rules 1-3 (dispatch-prompt boilerplate) live in your global instructions file, not here. Helper script: `scripts/keys_only.py`.

## Gate block

Paste this verbatim into seat briefs (rule 11). A claim-gate hook, if you run one, parses the first fence below that has a PER-SEAT or REFUSED line; keep it the first such fence in this file.

```text
PER-SEAT  gating varies by seat: send the inline form once; if REFUSED, move that one command to a script
REFUSED   any $(...) / $VAR / ~ in an argument, including to say, sed, python3, uv
REFUSED   a for/while loop, a brace group, a quoted '?' argument
REFUSED   the bare word `eval` ANYWHERE in the command, even as a subcommand or inside a python3 -c
          string: `uv run prxref eval mine --help` -> write it into a script file  (prxref seat, 2026-10-03;
          1 seat, 2 refusals, no single-factor control yet)
REFUSED   a heredoc, and a heredoc chained to anything
REFUSED   a `git add <p> && git commit -F <f>` chain, and `for t in <files>; do ...` over test files: one
          command per call (2 isolation-gate seats, 2026-10-04)
REFUSED   rm -rf $VAR/... (any seat, bypass too: built-in "Dangerous rm operation on possibly-empty
          variable path" prompt stalls a background seat) -> a literal path, or rm -rf "${VAR:?}/${K:?}"
          in a script file  (11(cc), 2026-11-30)
REFUSED   cd to a path OUTSIDE the worktree (even for a non-git binary)
REFUSED   ANY inline HOME=... / env HOME=..., even alone: `HOME=/tmp/x /usr/bin/printenv HOME`
          (FOO=/tmp/x runs; the same HOME= line from a script file runs)
          template, Write /tmp/<job>/<seat>/h.zsh:  H=/tmp/<job>/<seat>/home; mkdir -p $H
            HOME=$H <cli> "$@" > /tmp/<job>/<seat>/out.txt 2>&1; print exit=$?
          then run `zsh /tmp/<job>/<seat>/h.zsh <literal args>` and Read out.txt
ALLOWED   cd /absolute/path && <one command>        <- removes the reflex to write a script
REFUSED   git -C <main checkout of THIS repo> …     -> run plain `git log -S… <sha>` from the worktree:
          (a worktree shares the object store and every ref, so nothing needs the main checkout)
ALLOWED   zsh /abs/path/script.zsh <literal args>   <- the escape hatch; path must be LITERAL, and
          NOTHING else on the line (no `> log`, no `; echo $?`, redirect inside the script)
ALLOWED   a single grep -n <pat> /absolute/path, readlink -f, git -C /Users/<you>/<OTHER repo> log
ALLOWED   VAR=$(<cmd>) <one command>   e.g. GH_TOKEN=$(gh auth token --user <acct>) gh pr view N
          (ran 7/7 in one isolated main loop, 2026-10-06; `export VAR=$(...)` was REFUSED there as
          "a value every later program inherits", and HOME= stays refused, see above)
AVOID     npx <bin>                 -> ./node_modules/.bin/<bin>
AVOID     grep --include=*.ts (unquoted) -> --include='*.ts', or rg -t ts
AVOID     git add $P / grep pat $FILES with P a path-list STRING -> zsh does not word-split it (one bad arg);
          write each path literally or use an array: P=(a b); git add "${P[@]}"  (4 seats, 2026-09-30)
AVOID     sed -i '1i\..' / sed -i '' 'Na\' (BSD, backslash-newline) -> refused by the gate AND fragile on macOS;
          use the Edit tool or a python3 replace in a file  (seats D1 + C, 2026-09-30)
AVOID     cat > f with no heredoc (what is left after splitting a refused heredoc off) -> it waits on stdin
          until the 120 s timeout; use the Write tool  (prxref W2:75C, 2026-10-01)
AVOID     echo ====== / echo ===x (unquoted banner) -> zsh kills the line; echo "=== x ===" (11(aa);
          2 seats, 2026-10-08, both non-isolated briefs that carried no block)
SETUP     a fresh worktree has NO node_modules: cp -R <main-checkout>/node_modules . is STEP 1, not a fallback
```
