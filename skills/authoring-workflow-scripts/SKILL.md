---
name: authoring-workflow-scripts
description: "Author, debug, or invoke Workflow tool scripts for multi-agent pipelines and fan-out. Covers model pinning, args size limits, stage return shapes, output files, resume caching, and dry tracing."
---

# Authoring Workflow scripts

The Workflow tool runs deterministic multi-agent orchestration (agent/parallel/pipeline). The agents almost always do their job; what wastes runs is the **plumbing around them**, the shape of what each stage returns and what the final `return` reads. A single shape mismatch discards every agent's output and you don't find out until a 5-minute, million-token run completes with `{}`.

## The #0 trap (cost, MANDATORY): omitted `model:` inherits the session model

Every `agent()` call **must carry an explicit `model:` opt.** An omitted `model:` makes the agent
inherit the main-loop session model, so a session running the most expensive tier silently
runs the ENTIRE fan-out on it. Burned live 2026-06-11: a 13-agent mechanical public-filings pull with no
`model:` opts inherited the session model and consumed ~33% of a day's usage on work Sonnet could have done.

**Before writing any `agent()` call, grade the task on the complexity enum** (keep the canonical copy in your global
instructions file, CLAUDE.md / AGENTS.md):

| Grade | model | Shape of the task |
|---|---|---|
| Judgment over ambiguous evidence against explicit rules; multi-source synthesis; adversarial adjudication; the architecture/money decision | `opus` | The adjudication seat where the money decision is made (e.g. the final kill-pass refuter); adversarial/debate seats; synthesis. |
| Everything else | `sonnet` | Clear instructions, defined output schema, reading/filtering judgment, mechanical pull-filter-format, single lookups. The workhorse. |

Default posture: write the prompt explicit enough (steps, tools, schema, honesty rules) that
**sonnet can run it**. The dry-trace checklist below includes this check.

## The #0.5 trap (safety, MANDATORY in repos with live/mutating tools): every seat prompt carries a SAFETY block

A reviewer seat told to "verify the tool's behavior" WILL run the tool. Burned live 2026-07-21
(a repo with live order tools): an opus reviewer executed a live flatten tool bare "to check it":
it CANCELED all 7 resting orders on a real (test) account before dying on a SIGPIPE, and the same
seat leaked a secret-value PREFIX into its transcript via a `${VAR:-...}` expansion. Every
subsequent seat in that session carried the block below and zero incidents recurred.

For ANY workflow whose repo contains order-placing / state-mutating / deploying tools, paste a
SAFETY block into EVERY seat prompt (impl, reviewer, fixer, reviewers especially):

```
SAFETY (ABSOLUTE):
- NEVER execute <the repo's live tool paths> against the network/live system. Verify behavior ONLY
  via the test suite (mocked) and by reading the code. [If a prior incident exists, cite it, the
  concrete story is what makes seats comply.]
- NEVER print/echo/expand the VALUE of any secret env var (no ${VAR}, no ${VAR:-...}, no sed
  rewrites). Presence checks use ONLY ${#VAR} (length) and ${VAR+DEFINED}. Names and lengths are fine.
```

Corollary for the controller: if a seat DOES touch a live system anyway, verify the blast radius
yourself with independent read-only calls before processing its result, never adopt the seat's own
account of what it mutated.

## The nested-repo trap: isolation:'worktree' roots at the SESSION repo, not the target repo

In a workspace whose session cwd is an umbrella repo with a nested target repo (e.g. `work/` containing
`target-repo/`, gitignored), Workflow `isolation:'worktree'` creates the seat's worktree from the
ORCHESTRATOR's repo root, the seat gets a worktree of the umbrella whose sparse-checkout lists
target-repo paths that do not exist there, and the worktree-isolation guard then blocks every git route
into the real repo (`git -C`, `--git-dir`, `cd &&`), including creating a proper worktree. Three seats
each lost ~25 min to this in one wave; one seat's commit was destroyed with its auto-removed worktree.

Rules:
1. For nested-repo targets, do NOT use `isolation:'worktree'`, instruct the seat to make its own
   worktree via `git -C <target-repo> worktree add ...` (named Agent seats can; Workflow-spawned seats
   are blocked by the guard) or a `git clone --shared <target-repo>` into the scratchpad.
2. Every seat prompt asserts a VERIFY step before work: `git rev-parse --show-toplevel` + `ls` of an
   expected dir, fail loud on mismatch.
3. The orchestrator must treat reported commit SHAs as location-unknown until resolved: `git -C
   <target> cat-file -t <sha>` per candidate repo, fetch from clone paths, and expect auto-removed
   worktrees to have DESTROYED unlanded commits (recover from the seat's journal notes, re-run the seat).

## Standard SHELL block for macOS seat prompts

In one 113-agent review run, ~40 of the 132 mined friction rows were the same four macOS/zsh shell
traps, each one costs a round trip per seat because seats can't read skills. Paste this block into
every seat prompt on a macOS session:

```
SHELL (macOS/zsh, read before your first Bash call):
- Quote grep include globs: grep --include='*.ts' (unquoted aborts under zsh with "no matches found").
- --include is a GREP flag and rg does not take it: rg's equivalent is -g '*.ts'. rg rejects it
  LOUDLY ("unrecognized flag --include"), so the trap is that the error goes to STDERR and any
  2>/dev/null, or a pipe you only read the stdout of, turns it into an empty result that reads as
  "no matches". Never drop stderr on a search; pick the tool, then its flag.
- BSD grep treats \| as a LITERAL pipe. Use grep -E 'a|b' or rg from the first call.
- No GNU timeout on macOS: use perl -e 'alarm shift; exec @ARGV' <secs> <cmd> <args...>.
- Never echo/pass bare ===/==== (zsh parses a leading = as an equals-expansion).
- Short tokens need word boundaries: grep -rnE '\btif\b', "tif" matches inside "notify".
- perl alarm form is EXACTLY: perl -e 'alarm shift; exec @ARGV' <secs> <cmd>, never inline the
  seconds (alarm 300 + a stray 300 arg execs "300" as the command: rc=0, silent, no output).
- rg is recursive by default; -r is its REPLACE flag (rewrites every match, silently corrupting
  output). Use rg -n, never -rn muscle-memory.
- sed -n 'A,Bp' can die on a trailing newline inside the quoted range under zsh; prefer Read
  offset/limit for line ranges.
- echo === / echo ==== dies under zsh (equals-expansion), quote it or use printf.
- Redirecting bun test to a file can yield an EMPTY log with rc=0 in sandboxed seats; run it
  unredirected piped to tail in the SAME command, and never read an empty captured log as "no tests".
```

Round 2 (each burned live 2026-08-10, same session as the four above): a stray literal `300` passed
to the alarm form ran as the command instead of the timeout; `rg -rn` muscle-memory silently rewrote
files instead of searching; `sed -n` died on a trailing newline inside the range; `echo ====` died
under zsh a second time in a different seat; and a redirected `bun test` produced an empty rc=0 log
that read as "no tests" instead of "captured nothing."

## The #1 trap: pipeline stage return-shape mismatch

`pipeline(items, stage1, stage2, …)` passes each stage's return value to the next, and the final element of each item's chain into the results array. **A stage that ends in `return parallel(...)` returns a bare ARRAY**, not the `{key: ...}` object your aggregation expects.

```js
// BUG: stage 2 returns an array; the final aggregation reads r.subsystem / r.verified_actions = undefined → empty output
(audit, s) => {
  if (!audit.candidate_actions.length) return { subsystem: s.key, audit, verified_actions: [] } // object
  return parallel(audit.candidate_actions.map(a => () => verify(a)))                            // ARRAY ← mismatch!
}

// FIX: wrap the fan-out so BOTH branches return the same shape
(audit, s) => {
  if (!audit.candidate_actions.length) return { subsystem: s.key, audit, verified_actions: [] }
  return parallel(audit.candidate_actions.map(a => () => verify(a)))
    .then(verified_actions => ({ subsystem: s.key, audit, verified_actions }))
}
```

**Rule:** every branch of a stage callback must return the *same* object shape, and that shape must match every field the downstream stage / final aggregation reads. When a stage fans out with `parallel()`, append `.then(rows => ({ …, rows }))`.

**Symptom that screams this bug:** the run completes with a big `agent_count` (the agents ran) but the returned object is empty or its arrays are `[]` and keyed objects are missing their keys (e.g. `already_correct: [{"items":[]}]` with no `subsystem` field = the aggregation read `r.subsystem` which was `undefined` because `r` was an array, not your `{subsystem, …}` object). Empty result + high agent count ≠ "found nothing", it's almost always a shape bug.

## The #2 trap: wide fan-out → burst rate-limit → null-fallback masks it

Firing many agents at once (≈>8–10, **especially right after another workflow**) can trip a transient Anthropic API burst limit, `"API Error: Server is temporarily limiting requests (not your usage limit) · Rate limited"`. Every throttled `agent()` returns **`null`** (terminal error after retries) and the whole run finishes in *seconds* with the agents never having done their job.

The real danger isn't the failure, it's that a **default/passthrough branch converts the failure into plausible-looking output.** If a later stage does `const d = prev.dive; if (!d || noChallenge(d)) return <default>`, then a crash-`null` and a genuine "found nothing" take the *same* branch, so a fully-throttled run emits a uniform clean-looking answer (e.g. the identical verdict N times). **N identical results ≠ consensus; it's the fallback firing N times.**

**Rules:**
- **Cap the fan-out width.** `parallel`/`pipeline` cap *concurrency* at ~min(16, cores−2), but that is still wide enough to throttle. For large item-lists, batch them, chunk into ~4–6 and `await` each batch (the await spaces the bursts; there is no `sleep` in scripts):
  ```js
  const out = []
  for (let i = 0; i < items.length; i += 4) {
    out.push(...await pipeline(items.slice(i, i + 4), stage1, stage2))
  }
  ```
- **Make fallbacks crash-aware.** Branch on `d === null` (errored) *before* the "no result needed" branch, so a throttled run is visibly `FAILED`, not silently defaulted to a real-looking verdict.
- **Smell test:** a run that finishes implausibly fast with uniform results, read the `<failures>` block in the completion notification before trusting `result`.

## The #2.5 trap: schema seats can burn their StructuredOutput on a placeholder probe, and shape-only validation lets it through

Burned live 2026-07-05 (a research-brief run): 3 of 18 `schema:` seats did 60-80 tool calls of
real investigation, then called StructuredOutput with **placeholder/test data** ("test summary
sentence for schema validation purposes only"), apparently probing the schema before writing the
real payload. **The first StructuredOutput call is irrevocably accepted as the agent's final answer
and ends its run**, so all the real work was discarded (~510k tokens + a full 3-seat rerun).
Compounding it: the script's null/`dropped` check validated *shape*, and placeholders satisfy the
schema, the run reported `dropped: []` and looked clean. Only eyeballing `resultPreview` strings in
the progress output caught it.

**Rules:**
- **Bake output discipline into EVERY schema-seat prompt**, verbatim: "Call the StructuredOutput
  tool exactly ONCE, at the very END, with your complete REAL findings. NEVER call it with
  placeholder, sample, schema-probe, or test data. Your first StructuredOutput call is irrevocably
  accepted as your final answer and immediately ends your run." (The rerun with this line produced
  clean results on the same 3 seats.)
- **Validate seat outputs semantically, not just for null.** Placeholders pass schemas, add a
  sentinel check before accepting: e.g. `if (r && r.summary && !r.summary.startsWith('test')) keep
  else dropped.push(key)`. Any cheap content-plausibility check (min length, expected keyword)
  beats none.
- **Read the per-agent `resultPreview` strings in the completion output before synthesizing**, a
  200-token skim catches a placeholder/garbage seat that `dropped: []` vouched for.

Two adjacent gotchas from the same run:
- **Oversized structured payloads hit "StructuredOutput retry cap (5) exceeded".** Seats writing
  very long `mechanics`-style strings can fail schema submission repeatedly and die. A BORDERLINE
  payload is rescued by the retry-once wrapper (`tryTwice`), keep it on every schema seat, and keep
  per-field expectations bounded (one detailed field, not five). But **retrying cannot save a return
  that is fundamentally too big**: the seat regenerates the same oversized output and burns all 5
  attempts, and only the FIRST top-level field survives validation each time. When a seat's real
  answer is genuinely large (many rows / verdicts / long quoted strings), do NOT return it through
  the schema at all, have the seat **`Write` the full findings to a JSON file and return only a
  COMPACT summary** via StructuredOutput: a `findings_path`, counts, and prose fields sized per the
  #2.6 trap below, which corrects the numbers this bullet used to recommend (`verdict <=220 chars`,
  `top_findings` items `<=160`). **Those caps are too small and they killed seats.** Read #2.6
  before you copy a number out of this bullet.
  Burned live 2026-08-18 (whosaid README-vs-architecture audit): the opus reconcile seat
  did the analysis correctly but its ~30-verdict, 18,681-token return truncated so only the first
  field survived, failed all 5 retries, and **aborted the whole workflow** (the 4 completed
  ground-truth seats survived via resume cache; the fix, Write-to-file + compact return, cleared it
  on the resume). The model will misdiagnose the size failure as an ENCODING bug, across the 5
  attempts it chased nested-XML, em-dash (U+2014), and `<=`/`->`/`<base>` theories, but the cause is
  payload size, so route it through a file rather than sanitizing characters. Same
  file-plus-compact-return discipline the synthesis rule below applies for CONTEXT, here applied for
  SERIALIZATION.
- **When two seats overlap and disagree, the mechanistic data-flow trace outranks the
  reachability check.** A "verifier" seat confirming a feature is *wired and reachable* can still
  be wrong about it *working* (live case: an API-key path called "implemented" by the verifier was
  structurally broken, the middleware read a context var that is never set at its mount point).
  Resolve load-bearing conflicts by reading the disputed lines yourself before synthesis; don't
  average the two verdicts.

## The #2.6 trap: a `maxLength` on a NARRATIVE field kills seats, and the cap this skill used to recommend is the one that did it

**Sizing a `verdict`/`summary` field at a few hundred characters does not make seats concise. It
makes them die.** The seat has already done the work; the cap only decides whether the work comes
back. An opus adjudicator cannot compress a real verdict into 320 characters, so it burns the
StructuredOutput retry budget (5) trying, and the whole run is lost, after every tool call was
already paid for.

Measured 2026-08-31 (llm-ferry, a 5-seat opencode-plugin verification run, `verdict: { type:
'string', maxLength: 320, description: 'One-paragraph bottom line' }`):

| | |
|---|---|
| Seats that violated the 320 cap at least once | **7 of 7** |
| Seats killed by it (5 retries exhausted) | **4** |
| Seats that recovered | 3, after 1, 2 and 2 retries |
| `verdict` length of the 3 that landed | 291, 306, 318, **out of 320** |
| Longest `key_facts` item of the 3 that landed | 233, 221, 229, **out of 240** |
| `key_facts` / `corrections` arrays at `maxItems` exactly | 2 of 3, and 1 of 3 |
| Independent API/infra errors | **0**, every death was the cap |

The adjudicator seat converged monotonically, 12 schema violations, then 5, then 2, then 2, then
`/verdict` **alone**, and died one field short after 12 minutes of correct investigation. Its
report was recoverable only because the script also made it `Write` a findings file.

**The diagnostic, and the reason this is a rule and not an anecdote: a cap that every SUCCESSFUL
return saturates is a cap that is too small.** 291/306/318 out of 320 is not three seats that
happened to fit; it is three seats writing to the ceiling and truncating meaning to get under it.
If the landed values cluster in the top ~10% of the limit, the limit is shaping the answer, and the
seats that had more to say are the ones you never heard from. Check this on any run that used a
`maxLength`, it is one line over the journal, before you trust the results that did land.

**Rules:**
- **Do not put `maxLength` on a prose field at all.** `verdict`, `summary`, `assessment`,
  `rationale`, `narrative`, `bottom_line`: leave them uncapped and let the file-drop channel carry
  the bulk. The `findings_path` is what bounds the payload; the cap adds nothing but a failure mode.
- **If you must cap prose, floor it at 1200** and make the description say the length is a budget,
  not a target. The two scripts in one local corpus that cap `verdict` at 1200 have never
  produced a violation; the ones at 260 and 320 have.
- **Caps belong on ARRAY LENGTHS (`maxItems`), not on item prose**, `maxItems` bounds the payload
  the same way and a seat can obey it by choosing, which is a judgment it can actually make. When
  items do need a cap, 500+ is the working floor (240 produced 14 violations in this one run).
- **`description` and `maxLength` must not contradict each other.** `'One-paragraph bottom line'`
  with `maxLength: 320` instructs the seat to write something the schema then rejects. If the
  description says paragraph, the cap must permit a paragraph.
- **A dead seat's work is only recoverable through the file channel**, so keep the `Write`-then-
  return-`findings_path` discipline on every schema seat *even when* the compact return looks small
  enough to survive. In this run all five reports (134 KB) were on disk and the whole run was
  salvaged by reading them, while the tool reported the workflow as failed.

## Recon-seat evidence discipline (bake these rules into research/audit seat prompts)

Three seat-claim failure modes from one 2026-07-17/18 session (a wrong "central unresolved bug"
survived a sonnet seat AND the opus critic amplified it; ~8 main-loop tool calls to disprove):

- **Undated log lines near EOF are not "current."** A seat that quotes a log must anchor every
  claim to a timestamp, and when the log has none, date lines by CADENCE ARITHMETIC against known
  commit/deploy times (19 skip-lines × 15-min ticks fit exactly the window between wrapper deploy
  09:41 and key commit 14:40, all pre-fix, none "through shutdown"). Prompt line: "quote the
  timestamp for every log claim; if the log is undated, say UNDATED and give the position-based
  inference explicitly rather than asserting recency."
- **A negative grep is a hypothesis, not a finding.** Seed seats with the suspicious-zero rule:
  "if a search returns nothing where you expected something, re-run with a second pattern/tool and
  report both commands, never report 'X does not exist' from one grep." (Live case: a seat's bad
  search reported "no client for that vendor in the repo"; 46 files reference it.)
- **Throwaway-repo commits: use LITERAL scratchpad paths in the git command.** A now-removed
  bash lint hook's trailer/staging carve-outs recognized a disposable repo only from a literal
  `/tmp`, `/private/tmp`, or `scratchpad` path visible in the same command (`git -C <literal path>
  commit …`); a `$VAR`-held path fell back to the CALL'S CWD, so `git -C "$D" commit` with the seat
  sitting in a worktree got bounced for a session trailer in a repo that will be deleted in a minute
  (burned 2026-08-09 twice, a reviewer's autostash repro, then the fixer's fixture, which
  mis-diagnosed it as "the carve-out doesn't match /private/tmp"; it does, the path just never
  reached it) (that hook was removed 2026-09-29, so this no longer bounces, but a literal path is
  still clearer than a `$VAR` for anyone reading the command later). Bake "literal paths for git
  in throwaway repos" into seat prompts that authorize scratchpad experiments.
- **Map artifact producer→consumer dependencies, not just components.** A seat auditing
  services should state, per service: what FILE/artifact it consumes and which job produces it. A
  component map that omits this shipped a plan that would have re-enabled an entry service whose
  input producer was still disabled, running, healthy, and processing nothing, silently.
- **Type-reachability is not path-reachability.** A claim that "the code can receive UNKNOWN"
  verified only against a type union is unproven, check whether the production implementation can
  actually PRODUCE that value, and check "no timestamp anywhere" claims against a real artifact on
  disk, not the TypeScript type. (One seat's type-only check flipped the recommended fix once a real
  `state.json` was read, 2026-08-10.)
- **Enumerate callers by grepping the SYMBOL, not the guard's call sites.** A reproducer that
  enumerated `assertNotLocked` call sites found 6 of 8 `locked` construction sites and
  missed exactly the two with no explicit `.map(up)`, the strongest test of the invariant. (2026-08-10.)
- **Scope EDITS to owned files, but say explicitly that evidence READING is repo-wide.** Two seats
  nearly missed load-bearing facts (`findCandidates` living in `scripts/discovery/`, wave
  wrappers outside the assigned list) because the prompt's file list read as a reading boundary, not
  just a write boundary. (2026-08-10.)
- **A scope-limited grep returning empty is not a negative result.** A `maxCost` blast-radius sweep
  over `scripts/setup` alone read as "no producers anywhere," while the real producers lived in
  `scripts/intake` and `scripts/submit`. Absence claims need the repo-wide
  `--include='*.ts'` sweep. (2026-08-10.)
- **An adversarial VERIFIER seat must be told it may leave the system under test.** Re-running the
  same tool and getting the same number confirms determinism, not correctness, the tester's arithmetic
  can be wrong in exactly the same direction twice. Give verifier seats explicit permission (and the
  credentials/URLs) to reach the UPSTREAM source of truth: the vendor's own public API via `curl`, the
  raw data file on disk, a from-scratch reimplementation of the computation in python. Measured
  2026-08-21 on a 12-seat MCP deep test: the seat that re-derived `computeMetric()` against the data
  providers' live public endpoints **flipped one tester FAIL to REFUTED** (finding a real but
  lower-severity cause instead) and upgraded a vague SUSPICIOUS into a precisely characterized
  threshold bug. The seats that only re-called the tool could not have done either. Prompt line:
  "where a finding turns on a computed number, verify it against the upstream source, not against a
  second call to the same tool."
- **A boundary-test input must have its length ASSERTED, not eyeballed.** A seat testing an
  `.max(80)` validator hand-wrote a "max-length" string that was actually 78 chars, so the run proved
  nothing about the boundary and the seat only caught it by checking `len()` in python afterward
  (2026-08-21). Prompt line: "construct every boundary input programmatically (`'x' * 81`) and print
  its measured length in the evidence record, never hand-count."
- **Have the orchestrator independently re-run the load-bearing claims after the seats report.** Even
  a clean run (12/12 seats, 0 retries) leaves cross-seat blind spots, because each seat sees only its
  slice. On the 2026-08-21 run the orchestrator's own re-check of two seat findings connected an upstream
  `401` in one seat's output to a provider-health row reading `healthy` in another's, a P0 nobody had
  joined. Budget a handful of main-loop calls for this; it is the cheapest finding in the run.

## The #3 trap: `args` may arrive as a JSON string, not the object you passed

The `args` global is supposed to be the value you passed to Workflow verbatim. Observed live: a structured `args` (an array of draft objects) arrived inside the script as a **JSON string**, so `args.map(...)` / `args.filter(...)` threw `args.map is not a function` and the run died before any agent ran. Whether this bites depends on how the value gets marshalled, so don't assume the shape, **defend against both:**

```js
const input = typeof args === 'string' ? JSON.parse(args) : args
const items = Array.isArray(input) ? input : input.items
```

For SMALL, fixed data the simplest fix is to skip `args` entirely and **inline the data as a script literal** (e.g. `const drafts = [ {...}, {...} ]` at the top of the body), then there's nothing to marshal and the iteration shape is guaranteed. (Burned live: a social-reply verify workflow whose `drafts` array arrived stringified; the fix was to inline the array and re-run via `scriptPath`.) Reserve `args` for values that genuinely vary per-invocation, and `JSON.parse`-guard them when they do.

**Then CHECK THE SHAPE at the top of the script and throw with the argument's name.** If you don't, a wrong value dies deep inside the first loop with an error that doesn't name the argument. Burned 2026-09-30 (prxref): the orchestrator meant to bake a 36 KB wave plan into the script but launched with `args: {"tip0": "1a2b3c4d", "waves": "__FILE__"}`, a leftover placeholder and an 8-character SHA. The run died as `TypeError: undefined is not an object (evaluating 'wave.tasks.map')` at `workflow.js:147`, one wasted launch plus four calls to diagnose. Five lines catch it before any agent starts:

```js
const input = typeof args === 'string' ? JSON.parse(args) : args
if (!Array.isArray(input.waves) || !input.waves.every(w => Array.isArray(w.tasks)))
  throw new Error(`args.waves must be an array of {tasks: [...]}, got ${JSON.stringify(input.waves).slice(0, 80)}`)
if (!/^[0-9a-f]{40}$/.test(input.tip0 || ''))
  throw new Error(`args.tip0 must be a full 40-char SHA, got ${input.tip0}`)
```

**LARGE data (≳20 KB) must not go through `args` at all**, the JSON payload lands verbatim in your context via the tool call, flooding it. Instead, **bake the data into a generated run script on disk** and launch via `scriptPath`: read the committed/canonical script, needle-replace its args-normalization line with the literal, write to `/tmp`, invoke `Workflow({scriptPath})`. (Used live for a 77 KB eval-fixture payload, the runner's `const CASES = _A.cases || []` line was replaced with `const CASES = <literal JSON>` by a small bun script.) The committed script stays args-driven for small invocations; the generated copy is disposable.

```js
// generate-run.ts (bun), bake large data into a disposable run script
const src = await Bun.file('path/to/committed-runner.js').text()
const cases = await Bun.file('path/to/cases.json').text()
await Bun.write('/tmp/run.js', src.replace('const CASES = _A.cases || []', `const CASES = ${cases}`))
```

## The #3.5 trap: a multi-wave implementation script needs a concurrent-writer gate between waves

A script runs its waves back to back, and nothing between them checks whether another session has
shipped the same work in the meantime. Measured 2026-10-01 (prxref, 23
seats). An OpenCode swarm on the same machine released the same nine issues as v0.30.0. Its first push
came at 02:56:08Z, four minutes after this script launched, and PR #78 merged at 02:59Z. Wave 2 was
dispatched after that anyway. Its seats got worktrees from the new origin/main, and every
`git merge --ff-only <integration tip>` failed. Eight seats then ran `reset --hard` and implemented
work that had already shipped. The lost time was all of wave 2 plus the merge and test gates behind it.
The script can run no shell itself, so the gate is a cheap agent() seat, using the default tier and a
schema. Put it before every wave after the first:

```js
const g = await agent(
  `Read-only. Run, in ${args.repo}: git fetch -q origin; git rev-parse origin/main;
   gh pr list --state open --json number,title,headRefName;
   for each of ${JSON.stringify(args.issues)}: gh issue view N --json number,state.
   halt=true if origin/main != ${args.base}, or any listed issue is CLOSED, or an open PR's
   title or branch names one of these issues. Put the raw command output in evidence.`,
  { label: `guard:${wave.name}`, model: 'sonnet',
    schema: { type: 'object', required: ['halt', 'evidence', 'friction'],
      properties: { halt: { type: 'boolean' }, evidence: { type: 'string' },
                    friction: { type: 'string' } } } })
if (g.halt) return { halted_before: wave.name, evidence: g.evidence }
```

Two companions. Run the LOCAL check before launch, because a writer that has not pushed passes every
remote check: list local branches by commit date and look for your issue numbers, run
`git worktree list`, and check other agents' run state (`writing-seat-briefs` 7(g)). And give every
seat brief the 4(z) failure branch: if the ff-only fails, STOP and report BASE-DIVERGED; never reset.

## Seat-scoping and seat-death traps (burned 2026-07-04, 3 dead seats in one 17-agent run)

- **Scope an audit seat to ONE repo / ONE concern.** A single seat asked to audit git history across
  two repos + read prototype files + probe launchd died by CONTEXT EXHAUSTION at ~185k tokens
  (Sonnet's window) after 34 tool calls, commit-body reads across two repos eat the window fast.
  Split by repo or by concern; the seat that "covers everything" covers nothing.
- **Give seats a per-task spec EXTRACT, not a 1000+-line spec (burned 2026-08-09).** A 1,176-line
  milestone spec paginated under the Read cap, so every implementer and reviewer paid two full reads
  before its first real tool call. When a spec exceeds ~600 lines, either hand each seat its own
  task section as a separate file or name the exact line ranges to Read.
- **Honor declared inter-seat dependencies in the dispatch order (burned 2026-08-09).** A milestone
  spec said "T2 must land first, T5 imports a type + array from T2's new file", and the orchestrator
  parallel-dispatched both anyway; the T5 seat burned real time on stub-verification workarounds and
  self-skipping tests to survive the missing dependency. If the spec (or your own task list) declares
  a hard order, gate the dependent seat on the prerequisite's commit landing, a pipeline stage or a
  second batch, and parallel-dispatch only seats that are genuinely independent. Disjoint FILES are
  not enough; check for import/data edges too.
- **WebSearch-heavy opus seats die in batches even at width 3.** Two of three same-batch research
  seats (each running dozens of WebSearch calls) died mid-flight on provider terminal errors
  (transcript ends on a tool_result with no assistant turn = the burst/overload class, NOT a script
  bug). For search-heavy opus seats, batch at 2-3 AND add retry.
- **Retry-once on load-bearing seats, don't let a null feed the synthesis.** `.catch(() => null)`
  keeps the run alive but silently feeds `null` into downstream synthesis prompts, degrading them.
  For any seat whose output a later phase consumes:
  ```js
  const tryTwice = (mk) => mk().catch(() => mk()).catch(() => null)
  // ...
  () => tryTwice(() => agent(PROMPT, OPTS))
  ```
  Or check for nulls BETWEEN phases and re-run the dead seats before launching the synthesis stage;
  a standalone-Agent recovery after the run costs far more than an in-run retry.
- **Schema-valid ≠ substantive, guard against degenerate seat output, not just null (burned
  2026-07-05, a PR-tooling brief run).** A sonnet research seat ran 29 tool calls then returned
  `{"report":"test","unverified":["a","b"]}`, perfectly schema-valid, totally useless, and the
  null-only retry logic waved it through into synthesis. Any seat whose output feeds a later phase
  needs a SUBSTANCE check in the retry predicate, not just truthiness:
  ```js
  const ok = (r) => r && typeof r.report === 'string' && r.report.length > 500
  const seatResult = await agent(PROMPT, OPTS).catch(() => null)
  out[key] = ok(seatResult) ? seatResult : await agent(PROMPT, OPTS).catch(() => null)
  ```
  Tune the threshold to the seat (a research report under ~500 chars is never real work).
- **SCOPED EXCEPTION to named-seats-by-default (if your global instructions file prefers named seats):
  recover a dead/degenerate seat with a one-seat Workflow, NOT a named Agent spawn (burned
  2026-07-05).** This covers RECOVERY only, where the seat you are replacing already proved it will
  not report and pollability is the entire point. A fresh dispatch still passes `name:` and still
  ENDS with the "SendMessage your report to the lead" clause.
  A `Agent(name: "...", ...)` teammate spawn does not appear in `TaskList`, emits no
  trackable task id, and its result-delivery timing is opaque, the recovery seat "ran" for 25+ min
  with no way to poll it, and the gap got closed by hand anyway. Re-running the seat as a tiny
  standalone Workflow (same prompt, same schema) gets you the task notification + journal + .output
  file for free. (Resume-with-cache also works, but the cached degenerate result replays unless you
  perturb that seat's prompt.)
- **For research→synthesize missions, keep the synthesis out of the main context.** Reading N seat
  reports inline (~72k tokens for 9 seats) can burn the main window before writing begins. Have
  seats persist reports to scratchpad files, then add a final workflow stage where writer agents
  read those FILES and draft each deliverable, the main loop reviews drafts instead of ingesting
  raw research. Reserve inline ingestion for when the human-facing synthesis genuinely needs one
  mind over all the material. And when you DO plan to ingest inline, make every seat emit
  dual-density output: the full findings file on disk PLUS a condensed 2-4k-char architect brief in
  its structured return, read the briefs first and drill into full files selectively. Ten seats'
  full files read inline (~305KB) tripped a 277k context-size watch mid-deliverable on 2026-07-14;
  briefs-first would have cost a third of that. When the deliverable is itself WRITTEN IN CHUNKS
  (a multi-task plan, a sectioned doc), interleave: read only the pack(s) the next chunk needs,
  write that chunk to disk, then read the next pack, never front-load all packs before writing
  (re-burned 2026-07-20: 4,300 pack lines bulk-read with the briefs already in hand tripped the
  context-size watch again mid-plan; each written chunk also makes the pending compaction cheaper since
  the deliverable-so-far lives on disk, not in context).
- **`journal.jsonl` `result` records carry no seat labels, but `started` records DO** (corrected
  2026-09-23; see "Mid-run introspection" below). Map a result to its seat by joining on
  `agentId` against the `started` rows, which carry `label` and `phase`.

## Brief-authoring rules (what seat prompts must pin)

- Pin revisions as "X or a descendant, verify ancestry, line numbers may drift": a brief that says
  "HEAD is X" while main advances costs every seat an ancestry-proving call.
- Pre-verify every factual premise in the brief with one cheap command before dispatch (a brief
  asserting "providers.lanes all anthropic" was false, one lane was legitimately fireworks, and two
  seats burned calls disproving it). A false premise in a brief converts seat evidence budget into
  brief-debugging.
- State which vehicle/branch/config a guard applies to when known ("this block runs only for
  mode X"), a one-line scope note redirects the seat before it burns probes.
- Refuter/verifier briefs get a "read-only verdicts may skip the clone/test-setup" carve-out:
  documentation-class findings need no harness.
- Orchestrator-side verification: never head-truncate a git status/porcelain check, `head -2` on
  status hid 27 dirty tracked files for hours in this session (nearly shipped stale state); read the
  full porcelain, count it, then decide.
- Test-lock proofs that also WIDEN a module's export surface can't use naive stash-and-rerun, the
  test file imports the new export, so the reverted source fails at module load (0 pass / 1 fail, no
  behavioral signal). Recipe: apply the export keyword to the reverted source and prove behavior
  second, or write a throwaway parse-level probe test file that avoids the new import entirely (gives
  a clean N-fail/N-pass split); delete the probe before committing. (Two seats independently derived
  this 2026-08-10.) The highest-evidence form found 2026-08-10: back the fixed sources up to `/tmp`,
  keep the new exports in place, and un-fix ONLY the behavior lines via a `bun -e` string-swap script
  that THROWS if any swap anchor is missing, that yields a per-test failure list instead of one
  module-load error.

- Scratch dirs and merge stages (burned 2026-10-01, prxref): a scratch path the brief names
  must be created (`mkdir -p` as step 0, 3 of 23 seats lost a call), and a script that `.slice(0, N)`s
  one stage's free-text notes into the next stage's brief cuts them mid-sentence (4 merge-seat notes
  were truncated). Merge-seat command traps (`| tail` masks a failed merge; `--no-edit` leaves
  `# Conflicts:` under the trailer) live in `writing-seat-briefs` Rule 18; this session never loaded
  this skill, so read that one too.

## Nested `workflow('name')` resolves from the SESSION repo root, so a worktree change is unverifiable

A parent script calling `workflow('some-child-workflow', {...})` resolves that name from the registry
rooted at the **session's** working directory, NOT at any worktree, and NOT relative to the script file
you launched via `scriptPath`. Consequence, burned 2026-07-26 (a private repo's gate-eval command): an eval
harness whose whole job is to replay cases through two production gate workflows **cannot test an
uncommitted edit to those gates made in a git worktree**, it will silently replay the `main` copy and
report a clean pass on code you did not change. The pass is real; it just measured the wrong file.

This collides with any repo whose CLAUDE.md mandates worktrees for all edits. Options, in order:

1. **Merge first, verify second, with an explicit revert plan**, correct when the change is
   low-blast-radius (prompt text, config) and nothing is executing against it (jobs disabled, off-hours).
   Say so in the commit message, and state the revert trigger before you run.
2. **Run the harness's own CLI entry from inside the worktree** if it has one, a runner that computes
   `resolve(import.meta.dir, '../..')` and spawns with `cwd: REPO` *does* pick up the worktree, because
   the child session's root moves with it. Check for this before assuming option 1.
3. Never "verify" by reading the diff and asserting the harness would agree. That is a claim with no verdict.

Whichever you pick, the verdict that matters is **mechanism, not the pass count**: confirm the changed
prompt/logic actually drove the new outcome (quote the seat's reasoning), because a suite with LLM seats
carries run-to-run variance and a single flip back to the expected verdict is also what noise looks like.

## Invocation mechanics: always background, no `run_in_background` param

The Workflow tool **always runs in the background**, there is no `run_in_background` parameter, and passing one fails with `InputValidationError: An unexpected parameter ...` *after* you've already paid to send the script. (Burned live: a 15 KB script had to be resent because of this one bogus param.) If a param-validation error does bounce an inline `script`, don't resend the script, every invocation attempt that parses persists the script to disk, and you can also `Write` it yourself and relaunch via `scriptPath`.

## Parse-checking a script before launch (`bun build` recipe)

Workflow scripts run inside an **async function sandbox**, so top-level `return` and bare `await` are valid there but **invalid as a bare ES module**, a naive `bun build ./script.js` fails with `Top-level return cannot be used inside an ECMAScript module` on a perfectly good script. To syntax-check without launching:

```bash
sed 's/^export const meta/const meta/' script.js \
  | (echo 'async function __wf() {'; cat; echo '}') > /tmp/wf-check.js
bun build /tmp/wf-check.js --outdir /tmp/wf-out
```

Read the output carefully: **"Transpiled file in Nms" means the parse SUCCEEDED**, even if bun then prints an unrelated `ENOENT`-style error writing the output file. Parse errors look like syntax errors with a token/line; write errors after "Transpiled" are noise.

## Reviewer agents that return a full revised object corrupt fields they weren't reasoning about

When a review agent's schema asks for a complete revised copy of its input (`revisedCase`, `revisedDraft`, …), the model **re-generates every field**, including mechanical identifiers it had no opinion on, which come back subtly wrong. Burned live: 2 of 6 opus fixture reviewers mangled `candidate.id` (a short identifier) into a *date* and a *run timestamp* while correctly revising the fields they were actually reviewing. Defenses, strongest first:
1. **Ask for patches, not the full object**, `{path, newValue}` pairs (or `{fieldName: newValue}` for a flat object); apply them mechanically yourself.
2. If you must take a full revision, **mechanically diff it against the draft** and inspect every changed field the reviewer's notes don't mention, an unexplained change to an identifier/enum is corruption, not a fix.
3. Validate identifier formats (symbols, ids, dates) in a downstream test/check so corruption can't ride through silently.

## Cross-output consistency: parallel seats that each report a shared number WILL diverge

When you fan out N seats that each independently produce an artifact citing the **same** fact, a
count, a version, a line number, a node total, they resolve it separately and **drift apart**.
Burned 2026-07-09 authoring 4 architecture docs in one pipeline: one doc said "17 zero-LLM layers",
another said "19"; one cited `routes.ts` as "~30 lines" (trusting a stale `CLAUDE.md` phrase) while
the file is actually 38. Each doc was internally consistent and individually "verified", the drift
only showed under a cross-doc read. Defenses:
1. **Seed the shared facts into every prompt** as ground truth (I seeded node counts, which stayed
   consistent, but NOT layer/tool/line counts, which drifted). Anything a reader would expect to
   match across outputs goes in the shared block, computed once by you before the fan-out.
2. **Instruct seats to verify counts against CODE, never prose.** A `CLAUDE.md`/README number is a
   stale assertion, not ground truth, `wc -l`/`search_graph`/count the dirs. One seat propagated a
   `CLAUDE.md` "~30 lines" over the real 38 because the prompt said "verify against code" but didn't
   say "distrust prose counts specifically".
3. **Run a final cross-output reconciliation** (a cheap pass, or do it yourself in the main loop):
   grep every shared number across all outputs and make them agree with the authoritative source.
   Treat a divergence as the signal that at least one seat is wrong, not just inconsistent.
4. **Live-verify the seeds themselves before fanning out (burned 2026-08-09: 3 of 5 seeded
   "ground truth" facts were stale).** A scoping fan-out was seeded with job state from a 3-week-old
   status doc and a repo count from stale umbrella docs; the synthesis seat spent ~8 calls
   re-verifying and the corrections inverted parts of the plan (the "20 jobs ON" fleet was actually
   0, the "third repo" no longer existed). Rule: before seeding a fact, re-verify it live if it
   costs one command (`launchctl list`, `ls`, `git log -1`); anything sourced from prose/docs is
   seeded WITH its date and an explicit "verify before trusting, check git log since", never as
   bare present-tense fact.

## Pre-run dry-trace (do this BEFORE invoking, 2 min saves a full re-run)

**This checklist applies equally to just INVOKING an existing named workflow** (`Workflow({name, args})`):
you don't need to be authoring a new script for any of these to bite, and step 5 below is the one
most likely to fire on a pure-invocation call.

1. For each `pipeline` stage, write down the literal shape it returns. Confirm stage N+1's params and the final `return`'s field reads match it.
2. Confirm every `.map(... => () => agent(...))` is a **thunk** (`() => agent(...)`), not `agent(...)`, `parallel`/`pipeline` take arrays of functions.
3. Confirm the final `return` only reads fields that exist on the results.
4. `.filter(Boolean)` any `parallel`/`pipeline` output before `.flatMap`/field access (skipped/errored agents resolve to `null`).
5. **Check the size of whatever you're about to pass as `args`.** If it's ≳20KB (a fixture/case bundle,
   a large draft array), it must NOT go through `args` directly (The #3 trap, below), bake it into a
   generated run script on disk and launch via `scriptPath` instead. Before assembling a large payload
   by reading raw files into context, check whether the target script's own args-handling only reads a
   subset of fields (e.g. `id/gate/today/candidate/expected`, not `provenance/caveats/confidence`) and
   trim to just those first, often turns a "must bake to scriptPath" case into a small-enough `args`
   call. (Burned live 2026-08-11: a gate-evals workflow invocation passed a 34KB trimmed `cases` array
   straight through `args`, under the letter of the ≥20KB rule below, which the invoking session had
   not actually opened this skill to check, because the task was "run this workflow", not "write one.")
6. **`grep -n maxLength` your own script and defend every hit.** For each one ask: is this field
   PROSE? If yes, delete the cap or raise it to ≥1200 (The #2.6 trap). A `verdict`/`summary` capped
   in the hundreds is the single cheapest way to lose a whole run, 4 of 7 seats died on one in a
   2026-08-31 run, and the 3 that lived came back at 291/306/318 of 320. This step costs one command
   and it is the only item on this list that kills seats *after* they have finished the work.
7. **Every seat that returns a schema must also `Write` its full findings to a file, and the prompt
   must say so.** That file is the only channel that survives a StructuredOutput death, a retry-cap
   abort, or an oversized payload, and it is what turns "the workflow failed" into "the workflow
   succeeded and the return envelope failed," which are very different mornings.

## Editing the saved script (iterate via Edit + scriptPath, not a full resend)

Every invocation persists the script and returns its path; iterate by `Edit`-ing that file and re-invoking `Workflow({scriptPath})` rather than resending the whole thing. Two hand-edit parse traps, **both abort the entire script with a misleading `"TypeScript syntax"` error pointing at the wrong token/line**, so trust the brace/quote logic over the reported location:
- **Apostrophes inside single-quoted strings.** `'the desk\\'s figure'` ends the string early (`\\` is one literal backslash, then `'` closes the string). Use `\'`, double-quotes/backticks, or just reword to avoid the apostrophe.
- **Brace balance when refactoring a fan-out into named stages + a loop.** Converting `await pipeline(items, s1, s2)` into `const s1 = …; const s2 = …; for (…) await pipeline(batch, s1, s2)` easily leaves a **doubled `}` or an orphaned `)`** (the old `pipeline(` close). Dry-trace braces from each `=> {` to its matching close before re-invoking. (Watched a corrective edit "fix" the comment instead of the extra brace, change the brace, then re-read the tail.)

## Mid-run introspection (reading a LIVE run from the main loop)

The run's transcript dir is the only mid-run window, and it is
sparser than you expect (learned 2026-07-09 extracting a verify shortlist to enrich in parallel).

**Resolve the dir, don't guess it (burned 2026-07-29, 3 failed guesses + a Stop-hook-blocked turn).**
The elided `…/subagents/workflows/wf_*/` above used to be all this section said, and it is not
resolvable at the moment of need, `~/.claude/*/`, `/tmp`, and `/private/tmp/claude-<uid>/…` all
return nothing. It is **session-scoped**, under the project slug AND the session UUID:

```
~/.claude/projects/<project-slug>/<session-uuid>/subagents/workflows/wf_<id>/
```

Never hand-assemble that. One `find` gets it regardless of slug/uuid:

```bash
find ~/.claude/projects -type d -name 'wf_*' -maxdepth 5 2>/dev/null | tail -5     # all runs, newest last
D=$(find ~/.claude/projects -type d -name 'wf_<id-prefix>*' 2>/dev/null | head -1)    # one run by id prefix
```

**ACK at consumption time: `touch "$D/.processed"`.** A watchdog Stop hook (if you run one) flags any run dir idle
>600s that lacks it, including runs you already fully consumed, which then blocks the turn and costs
a diagnostic round-trip. Ack every run the moment you use its results, not only the flagged ones.
(The watchdog's own message contains the absolute path, read it rather than re-deriving.)

- **`journal.jsonl` row shapes (re-measured 2026-09-23):** one `{type: launched}`,
  then `{type: started, key: "v2:<hash>", agentId, label, phase}` per seat start and
  `{type: result, key, agentId, result}` per seat that lands (`result` is the full return value).
  **`started` rows now carry `label` and `phase`**, so the join on `agentId` identifies every seat
  from the journal alone. `log()` lines are still NOT journaled. The seat's `agent-<id>.meta.json`
  carries `description` (the label) too. The older text here said labels were not journaled.
  That was true when it was written and is stale now.
- **A seat transcript's FIRST record is often not the prompt.** Record 0 can be a
  `[Workflow harness, user request]` preamble that relays a user message of the parent
  session. Record 1 is `[Workflow harness, computed task]`, and it holds your brief, indented two
  spaces. A classifier that reads `head -c 400` of the file, or record 0, gets the preamble and matches
  nothing. That happened on 2026-09-23, and the empty result read as "no seats re-ran". Read
  record 1, or grep the whole file for a greppable marker you put in the brief (e.g.
  `ADVERSARIAL SKEPTIC` plus the candidate id). Design for this: if the main loop will want mid-run
  data, embed a marker and the datum in each downstream agent's prompt.
  **CORRECTED 2026-09-27: the relayed message is the latest TYPED message, not an `AskUserQuestion`
  answer, and it tells the seat it WINS over your brief.** In one session,
  record 0 relayed a typed "suggest the re-rank" message while the user's real go-ahead ("fan out …
  cut 0.11.0") had arrived as an AskUserQuestion answer. 4 of 18 seats refused to implement and 7
  more protested. The preamble is not always present: the redo wave, in the same
  session, had none, and only 3 workflows on this machine have ever carried it. The fix is an
  `## Authorization (read first)` block that quotes the answer verbatim in every `agent()` prompt.
  See `writing-seat-briefs` Rule 15.
- **Poll for phase transitions by counting starts**: `grep -c '"type":"started"' journal.jsonl` crossing
  a threshold (e.g. scan=8 seats → verify batch adds 5) is a reliable phase signal. Foreground `sleep` is
  blocked in the Bash tool, run the poll as a `run_in_background` loop using
  `perl -e 'select(undef,undef,undef,3)'` as the delay, exiting when the count crosses; the task
  notification re-invokes you.
- This composes with the liveness rule (in your global instructions file, if you keep one): first `TaskOutput` wait short (~150–180s),
  then check the newest `agent-*.jsonl` mtime before committing to long blocks.

## Reading the result

The task-completion notification truncates large results. The full return value is in the output file under a **`result`** key (the file is `{summary, agentCount, logs, result}`), and `result` may be a JSON string:

```python
top = json.load(open(output_path)); res = top["result"]
if isinstance(res, str): res = json.loads(res)
```

Parse it programmatically (python) rather than eyeballing 600 KB.

- **jq/read `.result.<key>`, never bare `.<key>`.** The output file's top-level keys are
  `summary/agentCount/logs/result/...`, reading `.confirmed` at the top level returns
  all-zeros/nulls that look exactly like an empty run. `jq .result.confirmed`, not `jq .confirmed`.
  (Burned 2026-08-10: one misdiagnosis-risk round trip before catching the missing `.result` nesting.)

## Resume caveats

- Resume with `Workflow({scriptPath, resumeFromRunId})` after editing the script. In theory unchanged `agent()` calls (same prompt+opts) replay from cache.
- **Observed:** editing code *inside* an agent-bearing `pipeline`/`parallel` callback (even if the change is only post-`agent()` wrapping) did **not** cache-hit, it re-ran all agents (full cost again). Budget for a possible full re-run when you touch anything inside a fan-out callback. To maximize cache reuse, put pure aggregation **after the last `agent()` / outside the pipeline** so an edit there doesn't perturb the agent call sites.
- Same script + same args is the only guaranteed 100% cache hit.
- **The cache is keyed on seat COMPLETION, so a run killed mid-flight resumes from nothing.** The
  journal records a `started` row per seat immediately and a `result` row only when the seat lands.
  Measured 2026-08-31 (llm-ferry): the CLI process exited ~5 minutes into a 5-seat parallel run;
  the journal held 5 `started` and 0 `result`, and `resumeFromRunId` correctly re-ran all five from
  scratch. That is the tool behaving as documented, not a bug, but it means **wall-clock progress
  inside a fan-out is worth zero on a restart**, so read `journal.jsonl` before assuming a resume
  will be cheap, and prefer several smaller sequential fan-outs over one long parallel one when the
  session looks unstable.
- **THE SCRATCHPAD DOES NOT SURVIVE THE CLI PROCESS. THE SESSION DIR DOES.** Seat prompts routinely
  say "Read `<scratchpad>/brief.md`", and on a resume that file is gone, so every seat re-reads a
  path that no longer exists and the resume fails for a reason that has nothing to do with the
  workflow. Measured the same run, two locations one restart apart, varying only the path:

  | Path | After the restart |
  |---|---|
  | the session scratchpad (the temp dir your system prompt names) | **empty**, directory freshly recreated, every input file gone |
  | `~/.claude/projects/<slug>/<uuid>/workflows/scripts/<script>.js` | intact, byte-identical |

  So: **stage anything a seat must Read under the session dir**, not the scratchpad, or accept
  that you will rewrite the brief from context before you can resume (which is what happened, and it
  is only recoverable at all because the orchestrator still had the content in context). Cheap
  insurance either way: `cp` the brief and the generated script into the scratchpad *and* keep the
  authoritative copy somewhere durable, and re-`ls` both before invoking `resumeFromRunId`.
- **AN EDIT OUTSIDE EVERY FAN-OUT CALLBACK STILL RE-RAN A DOWNSTREAM STAGE, SO "EDIT ONLY THE TAIL"
  IS NOT A CACHE GUARANTEE.** Measured 2026-09-23 (prxref, 93 seats). The
  resume edit touched only `meta.phases` and the synthesis code after the last `agent()`. The stage-1
  lens calls and the sibling `designs()` calls cache-hit and wrote no new `started` rows. **Every
  stage-2 verifier call missed.** The first 16 in `LENSES` order re-ran live, which is exactly the
  original run's peak concurrency, computed from seat timestamps. The rerun seats' computed-task text
  (record 1) was **byte-identical** to the originals, yet their journal keys differ: 93 distinct
  `started` keys and 0 duplicates. The relayed user request (record 0) did change between the runs.
  But the stage-1 seats got the same changed preamble and still hit the cache, so that alone does not
  explain the miss. 35 sha256 derivations of the key failed to reproduce it. **The mechanism is
  UNTRACED. The leading hypothesis is that a pipeline stage's key depends on something the upstream
  stage produced at run time, such as order or timing. Treat it as a HYPOTHESIS.** Three things are solid:
  - **The tell is the `started` count, within ~30 s.** Record `grep -c '"type":"started"'` before
    `resumeFromRunId` and re-read it after one poll. Here it went 77 → 93 in 30 s, which was 16 live
    seats. The orchestrator's first poll read that as confirmation of a cache hit.
  - **Recovery without paying for the re-run:** kill the resumed run, extract every `result` row
    from the ORIGINAL run's `journal.jsonl` (join to `started` on `agentId` for the label), write them
    to a file under the session dir, and launch a small **synthesis-only** workflow that reads that
    file. That is what saved this run.
  - **Budget a resume as "stage 1 cached, everything downstream re-runs"** until the key is traced.
- **SECOND DATA POINT, 2026-09-30: "DOWNSTREAM" INCLUDES A LATER
  BATCH OF THE SAME STAGE THAT CONSUMES NOTHING UPSTREAM.** The evidence stage ran as
  `for (const batch of [E.slice(0,5), E.slice(5)]) await parallel(batch.map(runEvidence))`. Each
  prompt was only `s.task + COMMON`. The run was TaskStopped after 7 seats had a `result` row: all 5
  of batch 1, and 2 of the 4 in batch 2. The resume edit changed one batch-1 seat's task. On resume,
  the 4 untouched batch-1 seats cache-hit and the edited one re-ran, as expected. **All 4 batch-2
  seats got new keys and re-ran**, including the 2 that had finished. Their computed-task record was
  **byte-identical** to the original's (diffed from the seat transcripts). The one difference: every
  rerun seat had a new record 0, `[Workflow harness, user request]`, which relayed the user message
  that came just before the resume (an unrelated question). The original seats had none. That is
  the same "relayed request changed, first wave still hit" shape as 09-23, so the mechanism is still
  **UNTRACED**. Two practical rules:
  - **Read the `started` count after EACH sequential batch launches**, not once after resume. Here
    the orchestrator read it while batch 1 ran and told the user "the 7 evidence seats that had
    already finished come from cache". 2 of those 7 re-ran.
  - **To correct a fact mid-run, keep shared prompt constants byte-identical, and inject the
    correction as a separate constant (`const CORR`) only into the downstream prompts and the one
    seat that depends on the fact.** That saved the 4 batch-1 hits. A seat that still runs fresh gets
    the user's latest message through the record-0 relay anyway.

## Schema & agent tips

- With `schema:`, the agent is forced to call StructuredOutput and `agent()` returns the validated object, no parsing. Make `additionalProperties:false` and `required` explicit so agents can't silently drop fields you later read.
- Agents are told their final text *is* the return value, so prompt for raw data, not prose.
- `opts.label` + `opts.phase` keep the /workflows progress tree readable; set `phase` explicitly inside `pipeline`/`parallel` stages (the global `phase()` races across concurrent items).
- Adversarial-verify pattern: fan out N skeptics per finding with **distinct lenses** (ownership / already-done / necessity), default each to "kill", and keep a finding only if `confirms >= 1 && kills < quorum`. Diverse lenses catch what N identical refuters miss. **Pass every skeptic the lens's whole finding index and the absolute paths of the sibling seats' artifacts, not just its own finding.** On 2026-09-23, 9 verifier seats spent 1-3 calls each rediscovering one of two things. First, that one finding gated the others (SEC-1's missing CLI wiring made SEC-2..4 unreachable). Second, that a sibling seat's rebased clone was the shipping tree. And **rewrite the reviewer's `falsify` command against the verifier's own scratch dir** before relaying it: 6 seats were handed commands that raised `TypeError` or pointed into another seat's clone. See `writing-seat-briefs` 7(f) and 10(g).
- **The advisor saturates on a wide opus fan-out.** 23 of 76 seats (30%) in that workflow reported the advisor rate-limited at 16 concurrent opus seats, so those seats got no second opinion. If the brief relies on an advisor check, it needs a fallback, such as re-reading its own falsify command before returning. Otherwise stagger the wave.
- **Fan-in has a cap too.** Never route more than ~10 seat outputs into one synthesis seat. Build a tree instead.
- **The tree's ROOT still needs a cap on OUTPUT, not just input: split the final deliverable across parallel section writers.** On 2026-09-23 (prxref) the tree fixed the fan-in, with 7 group synthesizers at about 25 KB each. The final seat then wrote the whole deliverable alone, as four part files of 18, 27, 20 and 11 KB (77 KB in all), one after another, and re-verified between parts. The user's complaint at the ~30-minute mark was "again the final synthesiser is taking over 30 mins". That was the second >30-minute final seat in one session, and the input side was fixed both times. Output length is serial time. A seat writing 77 KB is slow however little it reads. So: (1) have the root seat, or the script, emit only a section plan, which is a list of `{section, which group files it needs, a byte budget of ~15-20 KB}`; (2) fan out one writer seat per section, in parallel, each reading only its own group files; (3) finish with a thin stitch seat, or plain script code, that concatenates the sections and writes the index. Check the script BEFORE launching: any single `agent()` whose expected output is more than ~25 KB is the next 30-minute seat.
- **Dedup keys for findings must NOT include severity, and docs-of-code seats must not run parallel
  to the code seats they document (both burned 2026-08-10).** Severity-in-key let one defect (same
  file:line from two seats at different severities) ride BOTH verification tracks and land in
  `confirmed` AND `refuted` simultaneously, dedup on location alone, keeping the max severity.
  Separately, a parallel docs seat asserted an in-flight dependency's absence as fact, costing ~15
  tool calls plus a post-merge reconcile seat, sequence docs seats after the code merge, or brief
  them explicitly that the dependency is in flight.
- **Adversarial-review economics, cap the finders, or pay for refuting chaff.** Every finding a
  finder emits costs 2+ refuter seats downstream; generous finders (schema `maxItems: 8` × 5 lenses)
  produced 17 findings at a **76% refutation rate** on 2026-07-10, ~26 opus refuters (~3M tokens)
  spent killing weak findings. Set finder `maxItems` to 4–5, and say in the finder prompt: "each
  finding you report costs two adversarial verifier seats, report only findings you would stake the
  severity label on." A healthy kill rate is ~30–50%; above ~70% means the finders are speculating.
- **A gap schema with a single `kind` enum (acceptance / decision / defect) makes the auditor file
  one defect once per kind.** Give each gap a `kinds: string[]` array instead, and tell the auditor
  "one gap per distinct defect; list every kind it violates." Measured 2026-10-01
  (prxref). Four seats separately reported the same duplication: three
  verifiers re-checked the same gaps (#69 G4/G7/G12, #68 G3/G9, #70 G3/G4/G6/G7), and the
  synthesizer merged them by hand. The location-only dedup in the bullet above does not catch
  these, because each duplicate cites the same defect in its own words.

## Workflow agents can't drive the browser, scout live data inline, pass via `args`

Workflow subagents get **Read + WebSearch only**, no cdp-toolkit, no logged-in/authenticated browser, no MCP browser tools. So anything that requires *driving a live or authenticated browser* (profiles on a logged-in social site, a logged-in dashboard, gated pages, a SaaS app behind SSO) a workflow agent simply **cannot** fetch; WebSearch returns only public/cached snippets, usually not the page you actually need. Gather that data **inline first** (cdp in the main loop), then feed it into the workflow via the `args` global or by interpolating it into each agent's prompt. Burned live: a research workflow whose #1 requested input was *profiles on a logged-in social site*; the agents couldn't reach that site, so the profiles had to be pulled inline via cdp and folded into the results afterward. The pattern is **scout (inline cdp) → pass as args → fan out**, not "discover the blind spot mid-run."

## Workflow can't run bash-script-dependent process skills, use the Agent tool directly, even under ultracode

Some process skills (e.g. `superpowers:subagent-driven-development`) build their controller/subagent loop around bash helper scripts run *between* dispatches, `task-brief` to extract one task's text to a file, `review-package` to build a diff file, a progress ledger appended to on disk. Workflow scripts have **no filesystem or Node.js API access** (per the tool's own description), they cannot shell out, cannot read/write files, cannot run these scripts. Trying to force such a skill's loop into a Workflow script silently breaks its file-handoff mechanics; there's no error, just a skill that can't actually run as designed.

Under ultracode the pull is "use Workflow for every substantive task", but that default is for orchestration the *model* controls (agent/parallel/pipeline fan-out). When the process itself is bash-mechanics-driven, stay in the main loop: run the skill's scripts via Bash yourself between `Agent` tool dispatches (sequential, one implementer at a time per that skill's own "never dispatch parallel implementers" rule), exactly as the skill's own examples show. This is a deliberate exception to "always Workflow under ultracode," not an oversight, decide it once per skill before the first dispatch, don't rediscover it mid-run.

## Seat prompts must request the FRICTION block (burned 2026-08-02: 31 seats, zero rows)

Every dispatched seat prompt, workflow agent() seats and named Agent seats alike, ends with: "End your final message with a `### FRICTION` section listing tool/instruction frictions you hit, or `### FRICTION` followed by `none`." A SubagentStop friction-capture hook (if you run one) keys on that delimiter; a session whose prompt templates omit it gets a .blocked file full of bounced seats and ZERO friction rows (31 unrecoverable seats in one session). Bake it into the shared COMMON/DISCIPLINE prompt constant next to the StructuredOutput line.

**Schema-seat corollary (burned 2026-08-09: 5 of 6 schema seats produced NULL friction rows).** The
capture hook reads the seat's FINAL ASSISTANT TEXT (everything after the last bare `### FRICTION`
line); a block written only into the seat's report FILE is invisible to it, each such seat bounces
once, then lands a null row. For `schema:` seats, the prompt must say BOTH: (1) "immediately before
your single StructuredOutput call, write the `### FRICTION` block as ordinary assistant text in that
same final turn"; and (2) "also mirror the same block at the end of your report file", the file
mirror is the orchestrator's hand-recovery channel when capture still misses (it saved all 5 seats'
content on 2026-08-09). Never phrase it as "end the report file with ### FRICTION" alone.
**RE-BURNED 2026-08-18** (a sweep driven by another skill, ~14 null rows): the corollary held here but the
downstream Workflow-based SKILL that was actually driving the run carried only the
generic "end with `### FRICTION`" line in its own seat-orchestration boilerplate, so its schema
seats routed friction through the field and bounced. Lesson: this corollary must be copied into the
boilerplate of EVERY Workflow-based skill whose seats use `schema:`, not left to cross-reference:
a rule the run's own skill doesn't restate is a rule the run won't apply.

**VALIDATED CLEAN 2026-08-21 (12 seats, 12/12 friction rows, 0 nulls, 0 bounces, 0 `.blocked`).** A
12-seat MCP deep test (8 tester seats + 4 adversarial verifiers, 420 tool calls, 13 min) applied this
skill's whole discipline at once, model pinned on every `agent()`, file-plus-compact-return for every
oversized payload, substance checks, `tryTwice`, the SAFETY and SHELL blocks, and the FRICTION block
written as assistant text immediately before the StructuredOutput call, and returned **0 errors, 0
retries, 0 empty results**, with every seat's friction captured. Two things worth not re-litigating:
the file-plus-compact-return shape is what kept 12 large evidence payloads out of the schema entirely,
and the FRICTION-text-before-StructuredOutput ordering is what made the queue complete. This is the
reference run; copy its prompt scaffold rather than re-deriving one.

**RE-BURNED AGAIN 2026-09-01, WORST YET, 41 seats, 41 null rows, and the `.blocked` file went
from 5 ids to 46.** The whole section above was already correct and already written; the run
(41 agents, 2542 records, ~112 min, 8 commits, 0 errors) still produced
**zero** friction rows. Measured, not inferred: 41 of 41 seat transcripts end on a
`StructuredOutput` tool_use, **0 on text**; the generated script contains the string `friction`
**zero** times in 290 lines; and neither workflow-authoring skill was invoked in the session at all
(its only two `Skill` calls were `brainstorming` and `writing-plans`). So the prompt-side remedy was
never reachable, this was a DISCOVERY failure, not a knowledge failure, and re-stating the rule
here a fifth time would not have fired either.

Two things changed as a result, and the second is the one that ends this:

1. **The `Workflow` TOOL used to trigger a skill advisory directly** (a skill-router
   PreToolUse matcher gained `Workflow`, 2026-09-01; that hook has since been removed, so nothing
   injects the rule now and a fan-out only gets it if an authoring skill is opened).
2. **PUT A `friction` FIELD IN EVERY `agent()` OUTPUT SCHEMA. THAT IS NOW THE PRIMARY CHANNEL, AND
   THE TEXT LINE IS THE BACKUP, NOT THE OTHER WAY AROUND.** The friction-capture hook now reads
   a `friction` (or `frictions` / `friction_notes`) key out of the seat's LAST `StructuredOutput`
   call and queues it as a real row. This inverts the reliability argument the corollary above is
   built on: "write the block as assistant text immediately before your StructuredOutput call" is a
   *discipline the seat can forget*, and across four burns (2026-08-02, 08-09, 08-18, 09-01) it has
   been forgotten far more often than it has been kept. A schema field is a *contract the schema
   enforces*, the seat cannot return without it.

   ```js
   // in EVERY agent()'s schema, including implementers and committers -- not just
   // the reporting seats. The seats with the most friction to report are the ones
   // nobody thinks of as reports.
   friction: {
     type: 'string',
     description: 'Anything that wasted your time: a refused command, a wrong path, ' +
                  'a misleading error, a rule you could not follow. Empty string if nothing did.'
   }
   ```

   Leave it UNCAPPED, like every other prose field (see trap #2.6). Keep the
   text-before-StructuredOutput line in the prompt too, it costs nothing and it is what the
   2026-08-21 reference run validated, but do not rely on it alone.

Also worth knowing about the bounce, because it looks like a cost and is not: the hook used to emit
`decision: block` for these seats, and **41 of 41 blocks were no-ops**, every transcript ends at
the `StructuredOutput` tool_result with no further record, and the run journal holds 41 `started`
and 41 `result` entries. Nothing was retried and nothing was lost to the bounce. What it *did* cost
was the ledger: those 41 ids landed in `<session>.blocked`, which a downstream retro skill reads as "an
agent_id's mere presence here IS a bounce signal", so one Workflow run turned an accurate bounce
list into 89% phantoms. The hook no longer blocks a `workflow-subagent` at all (2026-09-01).

**Why rule 2 also belongs in an always-loaded instructions file.** Measured on one session
(2026-09-07, three workflows): of 19 `workflow-subagent`
rows, 14 seats emitted a StructuredOutput and **0 of those 14 schemas declared a `friction` key**,
leaving **13 rows null**; three consecutive retros then spent their Phase 1 doing recovery
archaeology. That session **never loaded this skill across four `Workflow` calls**, which is why the
rule also lives where it is always in context. **Confirmed working 2026-09-07, recounted with code at
the end of the batch:** the first workflow dispatched after the always-loaded rule landed
declared `friction` in **all 7** of its seats' schemas with a non-empty value in
**all 7**, and step 1 of the recovery recipe hit **5 of 5** recovery tickets across two retros,
against **0 of 11** before the rule. The next workflow declared it in both of
its completed seats, and that is how three more rows were recovered. (An earlier "all three / 3 of 3" was
measured mid-workflow and was LOW; a count written into an always-in-context file has to be
recomputed after the last seat lands, not during.)

## Long-run supervision: one liveness check, then END THE TURN (user correction 2026-08-02)

After launching a run: one short TaskOutput (~150-180s) plus a run-dir mtime check, report status and a grounded ETA, then end the turn, the completion notification re-invokes you. Chained 600s TaskOutput blocks hold the user's terminal hostage (interrupted twice live). Peek at journal.jsonl between turns only on a wake signal or a user ask.

## Send the script INLINE (a since-removed orchestrator guard hook's file caps used to force this)

Workflow(script:) needs no Write tool call and the harness persists the script anyway (the tool result returns the path for later Edit + scriptPath iteration). Per-seat inputs that would have been injected as JSON literals go in a file the seats Read themselves.

## See also

- The Workflow tool description (canonical patterns: pipeline-by-default, barrier-only-when-cross-item, loop-until-dry, completeness-critic).
- `dispatching-parallel-agents`, when to reach for orchestration vs a single agent.
- `boil-the-ocean`, the quality bar the fan-out is meant to hit.
