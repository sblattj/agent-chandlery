---
name: orchestrating-agent-seats
description: "Orchestrate named subagent seats, including dispatches, idle and result notifications, worktree dependencies, workflow acknowledgments, and failure recovery."
---

# Orchestrating agent seats

When the main instance acts as the orchestrator (dispatching
opus/sonnet seats), most sessions dispatch named seats via the Agent tool and supervise them.
These are the burned-in mechanics: each rule
below cost a real session friction on 2026-07-09.

## Dispatch hygiene (set the seat up so it can't silently fail)

- **The Agent tool has NO `name` parameter, so `unnamed-ok: <reason>` is MANDATORY on essentially
  every ordinary Agent-tool dispatch (verified 2026-08-17 against both the tool schema and the gate
  source).** A PreToolUse hook that pins the model on every dispatch (the model-pin gate) reads `tool_input.get("name")` and, finding it absent,
  DENIES the dispatch unless the prompt carries the literal `unnamed-ok: <reason>`. But the Agent tool schema exposes only `description`, `subagent_type`, `model`,
  `prompt`, `isolation`, never `name`, so there is no way to satisfy the `name:` requirement THROUGH
  THE TOOL. Consequence: a "named seats by default" rule is mechanically unreachable
  via ordinary Agent dispatches, and `unnamed-ok:` is the DEFAULT, not the exception. True NAMED seats
  come from a different mechanism, the agent-teams / FleetView seat stamp that writes
  `agentName`+`teamName` onto the seat's transcript (and agent teams is currently OFF, see Result
  channels), not from the Agent tool. Practical rule: paste `unnamed-ok: <one-line reason>` as the
  FIRST line of every ordinary Agent dispatch prompt so you never spend a round-trip discovering the
  denial. (Unrelated trap for the eye: the `description` you pass is the label the seat shows under in
  the task-notification, not the gate's `name:`.)
- **Every dispatch prompt MUST contain a `### FRICTION` block instruction**, or the SubagentStop hook
  bounces the seat once (ledger `<sid>.blocked`) and, if the seat still omits it, that seat's friction is lost
  with its context: a friction-mining pass reads seat friction from the main transcript (seat final messages arrive as
  task-notifications) and finds nothing under the delimiter (burned 2026-08-07: two seats, zero capture).
  Add a literal clause: "End your run with a `### FRICTION` section listing anything that wasted time; write
  nothing there only if truly nothing did."
- **A THIRD-PARTY skill's dispatch templates do not carry your standard boilerplate: append it yourself, every
  time.** When the prompt you send is generated from another skill's template (`superpowers:subagent-driven-development`,
  `superpowers:dispatching-parallel-agents`, any plugin skill under `~/.claude/plugins/cache/...`), you are no
  longer writing the prompt from this skill's boilerplate and your standard clauses silently vanish; those templates
  specify their own detailed report format and contain ZERO mention of `### FRICTION` (verified against
  superpowers 6.3.0: `grep -c FRICTION` on its `subagent-driven-development/SKILL.md` returns 0). Burned
  2026-08-25 on a prxref release run: three dispatches (two implementers, one reviewer) were built from that
  skill's templates, all three lacked the delimiter, and all three seats were bounced by
  the SubagentStop friction-capture hook (`<session>.blocked` listed every one), costing the reports, not just the
  friction (see the bounce note below).
  **Do NOT edit the plugin skill to fix this**: it lives in a VERSIONED cache directory (`.../superpowers/6.3.0/...`)
  that a plugin upgrade replaces wholesale, and it is shared/official, so an edit there is both non-durable and
  out of bounds. The durable move is at dispatch time: after the template gives you the prompt, append this
  skill's trailing boilerplate to it before calling the Agent tool.
- **The bounce is only non-destructive as of 2026-08-25, and on older behavior it ate the report, not the
  friction.** The friction-capture hook bounces a delimiter-less seat once on `SubagentStop`, and its old
  block reason ended "Then finish; do not redo any work", which seats reasonably read as "emit just the
  friction block". Because the completion `<task-notification>`'s `<result>` field carries ONLY the seat's final
  message, that compliance reply BECAME the whole result: both prxref seats' reports reached the orchestrator as
  a literal `### FRICTION` / `none` and nothing else. The block reason now orders the seat to repeat its full
  report ABOVE the delimiter, so a forgotten clause costs a turn again instead of the report. Two standing
  consequences regardless: the file-drop mandate below is what makes this recoverable (mandate a report FILE and
  read the file, never trust final-text for a backgrounded seat), and if you ever see a bare friction block
  arrive as a seat's entire result, the report is NOT gone: read the seat's drop file, or SendMessage the
  still-live seat to transcribe it from its own context rather than paying to re-run the work.
- **A multi-document / multi-target research seat is over-scoped: decompose or it dies mid-run.** An opus
  seat told to review FOUR long documents plus open-ended mailbox searching vanished with no file and no message
  (2026-08-07); a re-dispatch scoped to prioritized on-disk docs + BOUNDED mailbox search (≤3 fetches per target)
  succeeded. One concern per seat; if a seat covers N independent documents, that is a hint it is really N/2+ seats.
- **Tell a long seat to WRITE ITS OUTPUT INCREMENTALLY**, appending each unit to a scratchpad file as it finishes,
  so a mid-run death loses only the last unit instead of everything. Pair with "deliver via SendMessage a short
  PROSE summary + the file path"; a seat that only returns at the very end forfeits all partial work on death.
- **Scratchpad, not a shared repo, for seat output when several seats run at once**: parallel writers to one
  repo violate a one-writer-at-a-time rule; have read-only research seats write to the session scratchpad
  dir and hand you the path, then YOU consolidate into the repo once.
- **The Bash tool's cwd resets to the session's primary working directory after every call, not
  just at dispatch (2026-08-10, three seats logged this independently).** A bare `git status` or
  `git log` in a multi-repo session describes whichever repo the shell last snapped back to, not
  the one the seat thinks it is in. Guard every git call with `git -C <repo>`, never a bare git
  command, and say so as a literal instruction in the dispatch prompt rather than trusting the
  seat to notice the drift.
- **A git setup/branch command at the top of a prompt must be marked as the seat's literal STEP 0,
  run before any exploration.** A seat handed a prompt that opened with an explicit branch-setup
  command skipped it, got absorbed reading the bug report, and started editing on whatever branch
  the worktree already had; it resolved cleanly ONLY because that branch happened not to diverge
  from main, on a dirtier tree it would have been a real untangle. A setup command sitting above
  prose reads as context, not as an action. Phrase it imperatively and unmissably: "STEP 0, before
  reading anything else: run `<cmd>`, confirm you are on `<branch>` (`git -C <repo> branch --show-current`),
  THEN start." Same family as asserting the seat's starting location: the branch a seat lands on is
  a hypothesis until it runs the setup and checks.
- **But PIN THE SHA, NOT THE BRANCH NAME, and if you name a branch anyway, remember
  `EnterWorktree{name: X}` creates the branch `worktree-X`, not `X`.** The tool prefixes; the
  directory it creates is `.claude/worktrees/X` while the branch on it is `worktree-X`, so the
  orchestrator's memory of "the worktree" supplies the *unprefixed* name and STEP 0 then orders the
  seat to confirm a branch that does not exist. The seat's own instruction says `stop and report
  NEEDS_CONTEXT` on a mismatch, so a literal reading costs a full round trip over a naming prefix,
  and a *non*-literal reading is the seat overriding its own gate; neither is a good outcome.
  `git -C <worktree> rev-parse --short HEAD` has no such failure mode: it is copied from a command
  you just ran, not recalled from a directory name, and it is strictly stronger (it pins the commit,
  which is what you actually care about).
  Measured 2026-09-04 (llm-ferry, an eight-task SDD run in `.claude/worktrees/fleets-spec`,
  branch `worktree-fleets-spec`): **six consecutive implementer dispatches carried the correct
  branch name verbatim**, inside an `## Environment rules` block that named branch and HEAD together.
  Task 7's dispatch dropped that block for a new preamble and re-typed STEP 0 from memory, as
  `confirm the branch is fleets-spec`. The seat flagged it, returned DONE_WITH_CONCERNS, and Task 8's
  dispatch silently reverted to SHA-first (`confirm it prints 7a2f58b (the branch is named
  worktree-fleets-spec)`). **The regression is not a typo, it is a TEMPLATE REWRITE**: a clause that
  had been correct six times in a row was correct because it was being *copied*, and it broke the
  instant it was *composed*. So the general rule outranks the specific one, **when you restructure a
  dispatch template, diff the new preamble against the old block field by field, because the parts
  that were surviving on copy-paste are exactly the parts with no other guard.**
- **A grep/ripgrep seat over your dotfiles repos MUST be handed the exclude set, or its first
  pass overflows and `Read` refuses the output.** An Explore seat told to search two repos unfiltered
  produced a 3.9MB result (2026-08-11) because `.git/` internals, vendored `node_modules/`, multi-MB
  `logs/*.jsonl` session logs, `dumps/`, and single-line export
  files (`.json`/`.tsv`) all got swept in. Put the excludes in the prompt literally, ripgrep
  `-g '!.git' -g '!node_modules' -g '!logs' -g '!**/dumps/**' -g '!**/exports/**'`
  plus `-M 300` to cap long lines, and note the SAME exclude set must carry to any follow-up plain
  `grep -rn` (a second pass that dropped the excludes re-blew-up the same run).

- **A GATE THAT HOLDS ONE SEAT OF A FAN-OUT IS TELLING YOU ABOUT ALL OF THEM, FIX THE TEMPLATE,
  NOT THE SEAT (2026-08-31).** The seats of a batch are composed from one mental
  template, so they share the template's defects; a bounce on any one of them is a verdict on the
  whole batch. Measured that day: seven `Agent` calls went out in a single assistant message, all
  seven missing the `### FRICTION` clause. A (since-removed) prompt-checking PreToolUse hook denied the first, and the
  remaining six launched; its bounce rode a once-per-context `/tmp` marker that the first call
  consumed. The orchestrator then read "the seventh was held back" as a fact about the seventh,
  re-sent that one correctly, and patched the other six with six `SendMessage` calls to seats that
  were already running, which is the exact after-the-fact patch the bounce exists to replace, at
  six times the cost. **When a dispatch is denied, apply the correction to every sibling in the
  batch before re-sending any of them, and never read a gate's silence on the siblings as approval:
  a once-per-session gate is silent because it is spent, not because they passed.** The marker is
  now per-prompt, so each sibling earns its own bounce (with the short form, so the 18KB ruleset is
  still paid once), but the reasoning generalises to every once-per-session gate in your setup.

## Reading teammate signals

- **`idle_notification` ≠ abandoned.** Idle fires whenever the seat's turn ends, including right
  after it *receives* your message and before it starts the work, and right after it sends its
  report. Never conclude "went idle without executing" from the notification alone.
- **Before nudging a silent seat, check its worktree for DIRTY FILES.** A dirty tree = mid-work; a
  clean tree at the old HEAD after a full idle cycle = actually stalled. (A `git log` check can also
  RACE the seat's in-flight commit; treat "no new commit" as provisional, not proof.)
  **Same probe, same caveat, for a report you suspect is STALE:** a requirement you send mid-run
  routinely crosses the seat's own report, so the report describes work the requirement then
  superseded. One command settles it: compare the artifact's mtime against the timestamp of the
  seat's last report, and read the artifact if the file is newer. Do not promote one reading to a
  verdict: a lead ran exactly this check, saw a stylesheet "not modified since 19:04", and concluded
  the seat had ignored the instruction, when the edit landed moments later (2026-08-01, three crossed
  messages with one seat). Re-read before concluding a seat did nothing.
- **When you suspect a crossed message, say "reply with current state, do not rebuild".** A seat
  receiving what looks like a new spec re-verifies everything from scratch, which is correct of the
  seat and pure waste when the work already matched: two of one seat's three live browser passes
  existed only to re-confirm unchanged behaviour after a crossed message (2026-08-01). That one
  clause lets it answer from a single gate re-run instead of a full pass.
- **Nudge once, then respawn.** One SendMessage nudge with the concrete evidence ("HEAD still X,
  tree clean"); if the next idle arrives with no progress, spawn a fresh seat with the same spec;
  don't keep messaging.
- **Transcript silence ≤~10 min ≠ death: provider burst-window backoff stalls a seat that long
  and it can RECOVER.** (2026-07-12: a sweep seat went quiet 8 min mid-tool-result; a retry seat
  was spawned; the ORIGINAL then resumed and delivered first.) Before respawning a silent seat,
  check its transcript mtime TWICE a few minutes apart, only a flat mtime across both checks is
  death. If you do respawn while the original might recover, make the race harmless: both prompts
  write the same output file (last-writer-wins, both honest), and SendMessage the loser a stand-down
  the moment one delivers. A retry seat costs a full re-run, the double-check costs one `stat`.
- **A carried-over "seat is still working" belief from BEFORE a context compaction is not evidence
  of anything.** A compacted summary can state a named seat "had NOT yet reported back" as of the
  point compaction happened, but real wall-clock time keeps passing while the summary sits static.
  Burned 2026-07-15: a summary said a browser seat was mid-run on ~36 items; by the time work
  resumed, many real hours had passed and a DIFFERENT session had moved the same work forward
  in the meantime. The seat was effectively dead, not "still going." After
  any compaction, before trusting a carried-over in-flight-seat status, check something that moves
  independently of the summary (the tracked data's own last-updated timestamp, a recent
  commit, a fresh `stat` on the seat's transcript) and retire-and-redispatch if it disagrees.
- **Make completion sentinels SPECIFIC.** A monitor counting `*.json` in a shared scratchpad fires
  on the orchestrator's own writes (backfill files, digests). Watch for the exact expected
  filenames, not a count of a glob.
- **Before respawning a second stalled seat, check the SHARED RESOURCE the seats depend on, not just
  the seats.** Two consecutive seats going quiet is evidence about their common dependency far more
  than about either seat. Burned 2026-07-29: a browser-driving draft seat produced one file then went
  silent through two supervision timeouts and a nudge; a respawn with a tighter brief also produced
  nothing for ten minutes. The natural read was two bad seats, so the respawn happened before any
  check of the thing they shared. The browser turned out to be perfectly healthy
  (`lsof -nP -iTCP:9222 -sTCP:LISTEN` plus `curl -s http://127.0.0.1:9222/json/version` both fine),
  which is itself the useful signal: it ruled the environment out in one call and meant the right move
  was to stop dispatching and finish the remaining work inline. Cheap order of operations on the
  SECOND stall: probe the shared resource (port, API, auth token, disk), and only respawn if it is
  genuinely broken and now fixed. Otherwise take the work inline rather than paying for a third seat.
- **A seat can go idle without finishing, and its report can describe work it did not do.** In one
  session six seats went idle early. Two of them had been sent a mid-flight `SendMessage` with a
  changed spec, never processed it, and returned a completion report describing only their ORIGINAL
  scope, which read as success. Consequences:
  - **Verify by ARTIFACT, never by report.** Grep the file for the thing the update asked for. A
    seat's own summary is not evidence its work landed.
  - **A mid-flight `SendMessage` is not reliable for a spec change.** If the requirement changed
    materially, stop the seat and dispatch a fresh one with the complete spec. Treat SendMessage as
    good for narrowing or halting, not for adding scope.
  - **An `idle_notification` with no accompanying result message means the seat stopped early.**
    Check the artifacts before assuming otherwise.
  - A useful tell: a seat that leaves a long-running background process alive after going idle.
    Check with `pgrep` before starting a replacement, or two copies will run at once, which for a
    rate-limited task doubles the request rate.

- **THE MIRROR OF THE BULLET ABOVE, AND IT IS THE ONE THAT COSTS MORE: a seat's `<result>` can
  arrive MILLISECONDS BEFORE your message reaches it, so the report is stale about your correction
  by construction, and re-sending is the wrong move.** The bullet above covers a seat that never
  processed a mid-flight message and reported its original scope. This is the opposite failure with
  the identical symptom: the seat *did* process it, and you cannot tell from the report, because the
  report was emitted first.

  **Mechanism, traced** (2026-09-02). A `SendMessage`
  to a running seat is queued and delivered at that seat's **next turn boundary**. When the boundary
  is the seat's *final* turn, the ordering is:

  | | |
  |---|---|
  | seat emits its finished report (your `<result>`) | `12:56:01.881Z` |
  | your correction is delivered INTO the seat | `12:56:01.997Z` |
  | seat starts acting on it | `12:56:30.675Z` |

  **116 milliseconds.** The orchestrator read the report, saw no trace of the correction, concluded
  it "arrived after the seat had already finished, so it silently did nothing," and sent a second
  copy. The seat was mid-correction at that moment. The re-send cost a full rework cycle and, the
  real damage, **restated a justification that was wrong, this time with more force and as a
  numbered requirement to put specific wording into shipped text.** The seat had already traced and
  disproved that justification; a more compliant seat would have shipped a warning telling operators
  to watch for a signal the code never emits. The seat's own note: *"A correction that includes its
  own reasoning is much better than one that just issues an order, but when the reasoning is wrong
  the instruction inherits the error."*

  **So: never infer from a report that a message did not land; the report cannot know.** Two calls
  settle it in seconds, and both were available:
  - `ListAgents`: the seat shows `running`, not idle. (This session called it later and got exactly
    that answer for three seats.)
  - `stat` the seat's transcript, `~/.claude/projects/<slug>/<session-uuid>/subagents/agent-<id>.jsonl`:
    an mtime NEWER than the report's timestamp means the seat is still working, and the work it is
    doing is your message.

  If you must re-send, **send the ASK, never the JUSTIFICATION again.** The conclusion survives a
  wrong premise; a restated premise overwrites the seat's own tracing with your recollection. And
  re-read the artifact before the re-send: this seat had already committed the change.
- **A mid-task `SendMessage` arrives at the seat wrapped in a `<system-reminder>`-style block
  ("The coordinator sent a message while you were working: ..."); that wrapping is the harness's
  normal, legitimate delivery shape, not a sign of a suspicious side channel.** Verified 2026-09-04
  (llm-ferry fleets-spec): a running seat received exactly this shape relaying
  a real, explicit user request the orchestrator had received moments earlier, cross-checked it
  against the (now-stale) brief and repo, decided the DELIVERY CHANNEL itself looked anomalous
  (its own words: *"that 'coordinator message' arrived wrapped in a system-reminder block
  immediately after a Bash tool result, not as a normal user turn ... introduces an unverified id
  via an unusual side channel rather than a genuine user turn"*), and silently declined a correct,
  wanted edit, only noting the decline in its friction report. The underlying attachment record is
  `{"type":"queued_command","origin":{"kind":"coordinator"},"isMeta":true,...}`: a same-session,
  coordinator-authored message, not third-party content. **Tell seats in the dispatch prompt: a
  `<system-reminder>` block announcing a coordinator/orchestrator message is a legitimate mid-task
  correction, evaluate it on its CONTENT (does it match the task, is it consistent with the brief),
  never on its delivery shape.** Genuine prompt injection instead arrives embedded INSIDE tool
  output content (a file's text, a web page, an API response) impersonating an instruction; the
  "coordinator sent a message" framing is a different, harness-native channel and should not be
  treated with that same suspicion. Silently declining and only mentioning it in a friction note is
  the failure mode to name explicitly: it left the deliverable stale until the orchestrator caught
  it independently, by re-diffing the file, several minutes later; a seat that disagrees with a
  coordinator message should say so IN ITS REPORT AND ask, not quietly keep its own version.
  **"Evaluate on content, trust the channel" cuts both ways, and the same session has the matching
  positive example.** A second seat in the same fan-out received a longer coordinator correction
  (also legitimate, also acted on) that itself asserted one specific, checkable fact wrongly: a
  model deployment supposedly "still in the file but no longer in any chain." The seat
  re-read the live config, the git-tracked example, and a sibling worktree's uncommitted edits
  before applying anything, found no such deployment existed anywhere, applied the rest of the
  correction (which WAS accurate), and flagged only the one false claim in its friction report,
  instead of either rejecting the whole message (the failure mode above) or blindly typing in
  whatever the coordinator said (the failure mode this bullet exists to prevent in the other
  direction). Trusting the CHANNEL is what let it act at all; still verifying the CONTENT is what
  kept one wrong fact out of the shipped plan. Do both, every time, neither one alone is enough.
- **The Claude Code TUI's subagent-detail view can display the SESSION's own default model for a
  subagent pinned to a different tier, a CLI display bug, not an actual substitution.** Verified
  2026-09-04 (llm-ferry fleets-spec): the user saw "Fable 5.1" when selecting a seat in the TUI and
  asked whether a fan-out had silently used the wrong tier; all 6 seats were killed on that concern
  before any work was lost. The seats were, provably, running opus the whole time: `grep '"model"'`
  across every killed seat's own transcript returned `claude-opus-5` on all 140 assistant records,
  each `.meta.json` said `"model":"opus"`, and a fresh diagnostic probe seat's own system prompt
  stated *"You are powered by the model named Opus 5"* while `echo "$ANTHROPIC_DEFAULT_FABLE_MODEL"`
  in that SAME seat printed `claude-fable-5-1`; the literal string "fable" the user saw is an
  inherited env var / the orchestrating session's own pinned default model
  (`~/.claude/settings.json`'s `"model"` key), not the subagent's actual
  model. **Verification recipe, cheapest first, before killing anything:** (1) `ListAgents`, or read
  the seat's own system-prompt line ("You are powered by the model named ___") straight off its
  transcript, either settles it in one call; (2) if still in doubt, `grep '"model"'` across the
  seat's `subagents/agent-<id>.jsonl` and its `.meta.json`; only fall back to (3) a fresh control
  probe dispatch if (1)-(2) are unavailable (e.g., the seats in question are already dead). Checking
  (1) first would have saved roughly 16 minutes, 6 kill+relaunch cycles, and 2 extra probe
  dispatches in the case above; the orchestrator got the right answer and reported it upstream via
  `SendFeedback` (correct, not friction), but round-tripped through the user twice before checking
  the cheapest available signal.
- **CORRECTION + the substantive half of that same incident: the relaunch was NOT a re-run, so
  "before any work was lost" undersells it in one direction and oversells it in another, and the
  real lesson is that a fan-out's tier was rated ONCE, for the WAVE, instead of once per seat.**
  Recounted from the transcript 2026-09-04 (same session, retro #2). Every one of the session's 22
  `Agent` dispatches carried an explicit `model:`; the pin rule was never broken, which is the
  obvious wrong write-up and it is wrong. What the two waves actually were:

  | wave | dispatched | tiers |
  |---|---|---|
  | 1 (killed) | 16:26:25–16:27:26Z | **opus ×6** |
  | 2 (kept) | 16:43:33–16:45:44Z | **opus ×2, sonnet ×4** |

  Same six `description` strings, and the wave-1 seats produced zero friction captures while
  wave 2 produced all six (then-current queue-row hook). So the user's challenge did not merely cost 16 minutes of re-run; it
  **re-tiered two-thirds of the fan-out**, and the orchestrator's own relaunch note says why:
  *"the two front-door seats on opus, the other four on sonnet with the exact line ranges and
  fixtures spelled out."* That is the standing rules' prescribed remedy (make the prompt explicit enough
  that the default tier can run it) applied on the second pass, after a user prompted for it.

  **The rule already existed and was recited aloud in the very turn that broke it.** At 16:29:47
  the orchestrator published its own per-seat rating table, 5, 5, 4, 4, 5, 3, and wrote: *"the
  guidance also says to make a prompt explicit enough that the default tier can run it before
  reaching for the heavy tier. The migration seat at 3 and the CLI seat at 4 are the two I could
  have pushed down to sonnet with a more prescriptive prompt. I chose not to."* Restating the
  principle is therefore worthless; the missing thing is a step between the rating and the
  dispatch. **Make it mechanical: any seat you rate 3 or 4 is a DEFAULT-tier seat whose prompt you
  have not written yet. Write that prompt, exact line ranges, verbatim anchors, the fixture, the
  baseline number, and escalate to the heavy tier only if you can then say what judgment call
  remains that the prompt cannot remove.** "A wrong plan section costs more than the tier
  difference" is the rationalisation that ends the rating early; it is true and it is not a reason,
  because the explicit prompt buys the correctness the tier was being bought for.

  **Corroborated from the other end in the same session, which is what makes this a measurement
  rather than a preference.** The one seat that received a fully-specified brief, Task 1's
  implementer, dispatched with verbatim code blocks, exact insertion anchors and a pre-measured
  baseline, reported its friction as literal `none`, and said why: *"no exploration was needed;
  the one-command-per-Bash-call rule cost nothing since the capture-then-read pattern was spelled
  out."* Every other seat in the batch reported 2–4 items. The prompt, not the tier, is what
  removed the friction.

## Result channels

- **Named teammates report via mailbox (teammate-message), NOT TaskOutput.** `TaskOutput` on a
  teammate id fails with "No task found". TaskOutput is for background shells, workflows, and
  run_in_background commands only.
- **Dispatch-side corollary (the clause itself is enforced by the model-pin gate): a named teammate's
  final return is NOT routed to the lead**: the seat finishes, idles, and the report strands until
  you notice and nudge. Final-return delivery is for UNNAMED Agent seats and Workflow `agent()`
  calls only. Name the MECHANISM, not just the instruction: a bare "SendMessage your report to the
  lead" still produced turn text and a stranded report (2026-08-01); "deliver via the SendMessage
  TOOL; plain-text turn output does NOT reach the lead" worked first-try. State the why, get the
  behavior.
- **Name the RECIPIENT: with agent teams OFF, that's `main`, not `team-lead`.** A background
  seat replies via `SendMessage {to:"main"}` to reach the orchestrator. `team-lead` was the
  recipient string while agent teams/panes were ON, back then, `to:"main"` bounced
  `"you are the main conversation"` because `to:"main"` was valid only for anonymous BACKGROUND
  subagents while named teammates had to use `team-lead` (burned repeatedly 2026-08-06 under
  that teams-ON regime: three review seats' verdicts stranded, each needing a re-prompt, one
  forced to file-drop). With teams OFF, every dispatch runs as a background seat, so `main` is
  now the correct, and only, delivering recipient, and `team-lead` no longer routes at all. So
  the delivery clause must say "SendMessage your report to `main`", never `team-lead` or
  "report to orchestrator".
- **Verified recipient routing (background seat → orchestrator), CURRENT as of 2026-08-11, agent
  teams OFF (this supersedes the 2026-08-07 teams-ON probe table it replaces):**
  | `to:` value | result |
  |---|---|
  | `main` | ✅ DELIVERS: the valid recipient for a background seat now that agent teams is off |
  | `team-lead` | ❌ no longer routes; this was the teams-ON pane recipient; agent teams/panes are disabled as of 2026-08-11 |
  | `<session/roster name>` | ❌ `"No agent named '<name>' is reachable"` |
  | `orchestrator` (also `coordinator`/`supervisor`/`lead`/`boss`) | ❌ `"No agent named 'orchestrator' is reachable"`: a hallucinated mailbox; the rules' "orchestrator" is a ROLE, never a recipient string |
  Enforced at the seat's own call by a PreToolUse hook on SendMessage recipients (denies the blocklisted synonyms, points to `main`).
- **LARGE/JSON deliverables: mandate FILE-DROP + short-ack, not a SendMessage payload** (a payload
  leading with `{` is denied by a PreToolUse hook on SendMessage payloads; a seat that trips the harness auto-parse
  bounce then gives up SILENTLY, the observable symptom being repeated content-less
  `idle_notification`s, 3 in a row on 2026-07-20). Robust shape: "Write the full findings JSON to
  <scratch>/<seat>/findings.json with the Write tool, then SendMessage the lead exactly the two
  words: findings written." Prose-y reports small enough to lead with a sentence can still come via
  SendMessage. **Second, independent reason the file-drop is load-bearing: a seat can be KILLED
  MID-RUN by billing.** A browser observe seat that had just read 18 message threads emitted `findings
  written.` then, one second later, an `idle_notification` with `failureReason:"You've hit your
  monthly spend limit"` (2026-07-24); its payload was already on disk so ZERO work was lost, where
  "return your findings in your final message" would have lost all 18 unrecoverably. Treat
  file-drop as crash-durability for expensive read work, and when a seat dies this way CHECK THE
  DROP FILE BEFORE ASSUMING THE WORK IS GONE. Corollary: a spend-limit death is terminal for the
  whole ACCOUNT, not that one seat: do not respawn or dispatch replacements, finish the run inline.
- **With file-drop delivery, POLL THE DROP FILES for progress; the `findings written` acks routinely arrive BATCHED and long after you have already used the data.** The ack is a completion signal, not a progress signal, and the mailbox appears to flush several seats' messages together. Measured 2026-07-29 on a five-seat sweep: every seat's ack, and its idle notification, rendered in one batch AFTER the coordinator had already read, screened and reconciled all five findings files. Pacing on acks would have idled the coordinator roughly 15 minutes with the answers sitting on disk the whole time. So instruct seats to rewrite their drop file incrementally (after each query, or every 3 items), then supervise with `stat -f '%z bytes %Sm' <drop>/findings.json` plus a cheap `jq` count of the array, and start consuming the moment a file is complete enough to act on. Corollary: do NOT build a busy-wait `until` loop to detect the files settling, it burns CPU and a `find -newermt` style freshness test is easy to get silently wrong; a couple of plain `stat` polls between other useful work is strictly better. **The dispatch-side half is the half that gets skipped:** end any file-drop dispatch with the literal instruction to write the file after the FIRST item and rewrite it after each one. A verification seat told to write its findings at the end left the lead with no liveness signal for 25 minutes and would have lost every observation had it died (2026-08-01).
- **When you gate a poll on the seat's own incremental status/notes field, match a STRUCTURED count, never a substring that also appears in progress text.** A Monitor `until` condition of `case $notes in *done*` fired early TWICE against a seat whose progress note read `in progress - 4/5 done` (2026-08-11), because "done" is inside the progress string. Gate on the array length the seat is building (`jq '.observed|length' >= N`) or a precise terminal sentinel the seat writes ONLY at the end, not on a word that also appears mid-run.
- **A backgrounded (unnamed) research/audit seat told to both "return findings as your final text"
  AND append a `### FRICTION` block tends to make the FRICTION block its actual last message,
  and the completion `<task-notification>`'s `<result>` field carries only that final message, so
  the substantive report is silently dropped and you have to SendMessage-resume the seat to
  recover it (cost: two resume round-trips in one session, 2026-08-08). Fix at dispatch time: for
  any backgrounded seat whose OUTPUT you need, mandate the file-drop pattern, write the full
  report to a scratchpad file with the Write tool, return only the file path, then Read the file
  yourself; do not rely on final-text for a backgrounded seat's report. If you must use final-text,
  the fallback is to require the `### FRICTION` block to close the SAME message as the report,
  never a separate trailing message. **And if it already happened, do NOT resume the seat to
  recover the report: it is still in that final message, immediately BEFORE the `### FRICTION`
  heading: split the message at that heading and take everything above it.** Groping for the report
  "by size" in the session `.jsonl` (2026-08-18, a cdp-toolkit description-rewrite/research fan-out)
  is a heuristic that fails the moment the friction block outweighs the report, one
  seat's friction ran four paragraphs, whereas the delimiter split is deterministic and costs no
  resume round-trip.
- **Sequence fact-dependent authoring AFTER the verification seat that owns its facts.** A
  content-authoring seat (guide, Q&A bank, doc) whose prompt embeds claims that a PARALLEL
  research/verification seat is still checking will bake the pre-correction version in, and you
  pay a post-hoc grep-and-rewrite over its finished output (2026-07-14: a Q&A-bank seat shipped
  4 answers reciting a domain term that the research seat,
  running concurrently, had just failed to corroborate). Either hold the authoring dispatch until
  the verifying seat reports, or mark the affected claims PROVISIONAL in the prompt ("phrase X is
  under verification; write around it or flag it") so the seat cannot state them as fact.
- **Seat-type selection: an ordinary Agent-tool dispatch is ALWAYS unnamed (the tool has no `name`
  param, see the foundational note under Dispatch hygiene), so it carries `unnamed-ok: <reason>`; a
  one-seat Workflow is the other exception you justify** (the model-pin gate enforces `model:` and the
  delivery clause on every dispatch, plus `name:` only where the seat mechanism can actually set one;
  its sanctioned escape is the literal `unnamed-ok: <reason>`). The supervision
  bill is WHY that clause is mandatory rather than advisory: a Workflow gives you a task
  notification, journal, `.output` file, and transcript-mtime liveness for free; a named teammate
  gives you NONE of those, since its transcript does not live under the session's
  `subagents/*.jsonl`, so the mailbox is the ONLY signal. You pay that bill at DISPATCH time, not at
  supervision time, and file-drop anything large or structured. Burned 2026-07-14: a named critic
  seat told to deliver via its final return went silent, the nudge-then-respawn play fired at
  18 min, and BOTH seats eventually delivered (~230k duplicate tokens) because the original was
  alive all along.
- **A restricted-tool custom `agentType` must NOT be a named teammate.** Types like
  `claude-code-guide` ship only Bash/Read/WebFetch/WebSearch, no SendMessage, so a named
  seat of that type cannot deliver a report, cannot ack a file-drop, and cannot approve a
  `shutdown_request` (approval is itself a SendMessage), which strands the pane until the
  process auto-exits on idle; TaskStop then finds no task under the name or name@team
  (proven by transcript 2026-08-02: tool_use_error "SendMessage exists but is not enabled
  in this context"). Dispatch restricted types UNNAMED with `unnamed-ok: <reason>` in the
  prompt so the final-return + SubagentStop channels carry the result, and mandate a
  file-drop anyway. Check a custom type's tool list BEFORE deciding it can be a teammate.
- **MEASURED 2026-08-02: `SubagentStop` does not fire for named teammate seats** (three NAMED seats
  carrying the delimiter produced no queue file at all; an otherwise-identical UNNAMED seat produced
  a correct row first try). That is why the friction-capture hook also runs a Stop-mode scan for
  named seats, see the `### FRICTION` bullet below. Standing consequence: an empty or missing queue
  has two causes, so a retro must say WHICH one it is (no seat reported vs no hook ran) rather than
  reporting a frictionless fan-out.
- **The one-seat Workflow survives as the POLLABILITY exception, and it is narrow.** Take it only
  when you must establish liveness or salvage output WITHOUT the seat's cooperation: recovering an
  already-dead or degenerate seat (see `authoring-workflow-scripts`), a seat whose runtime you
  cannot bound and must `stat` on a schedule, or a seat whose result a script reads out of `.output`
  programmatically. A one-shot report, review, or critique does NOT qualify on that basis alone;
  name it, mandate the SendMessage, and read the mailbox.
- **A multi-STAGE deliverable, deepen → author → adversarially-verify → finalize, is a
  Workflow PIPELINE, not a single authoring Agent seat; pick the shape UP FRONT.** Burned 2026-08-17
  (a research note): six parallel research Agents landed fine, then the orchestrator dispatched
  ONE opus Agent to author the note, and the user had to redirect mid-flight, suggesting a fanned-out
  Workflow instead, so the single author seat's full opus run was discarded and
  re-done as a four-stage Workflow (deepen / author / verify / finalize). The tell that you are
  holding a Workflow and not a seat: the deliverable has ORDERED stages where a later stage consumes
  an earlier stage's output AND at least one stage adversarially verifies another's. Parallel
  INDEPENDENT research correctly fans out as Agents; the authoring+verification pipeline that FOLLOWS
  it is the Workflow: you get stage sequencing, the `.output` handoff, and per-stage liveness for
  free, whereas hand-chaining Agents forfeits all of it and risks throwing away a completed authoring
  run on a mid-flight reshape. This is the concrete place a global-instructions rule such as "for
  multi-stage work, a Workflow is the default over an Agent" bites when you default to a seat out of habit.
- **Calibrate named-seat timeouts to the seat's real work, and bake in progress pings.** An opus
  seat deep-reading 300KB+ and hand-verifying claims legitimately runs 20-40 min; silence at 15 min
  is NOT death. If a named seat must run long, END its dispatch prompt with: "SendMessage the lead a
  one-line progress note every ~8 minutes" so silence becomes a real signal; without pings, budget
  the respawn decision at 2-3x your honest completion estimate.
- **Unnamed background Agent seats (`local_agent` tasks): NEVER TaskOutput to wait on them.** For
  local_agent tasks TaskOutput returns the raw JSONL transcript TAIL (~20k tokens per call, again
  on every blocked-wait timeout), one supervision loop burned ~55k context this way on
  2026-07-10 and tripped a (since retired) context-watch hook. The completion `<task-notification>` already delivers
  the seat's final message verbatim; keep doing other work until it lands. Liveness without
  reading anything: `stat -L -f "%Sm %z" <task .output path>` (mtime advancing = alive). The `-L`
  is required: the `.output` path is a SYMLINK to the transcript, and a plain `stat` reads the link
  itself (~129 bytes, mtime frozen at creation), which looks exactly like a stalled seat while the
  target is growing fine (misread live 2026-07-16). If results
  are needed before the notification, code-parse the JSONL (e.g. python: last assistant text
  block containing a json fence) into a file/compact digest, never Read or tail the .output into
  context, and expect the notification to re-deliver the same payload (don't ingest it twice).
- **Continue an existing seat with SendMessage** (context intact, cheap) instead of spawning a new
  agent, whenever the follow-up belongs to work that seat already owns. Latest spawn wins a reused
  name. **Batch late additions into ONE message, or say more are coming.** Four separate messages
  arrived at one seat after it had already reported completion, each adding one item to the same
  file; each was individually cheap, but each also re-opened verification the seat had already run
  and reported, costing three full verification passes where one would have done. Either batch the
  additions into a single message, or tell the seat up front that more items are coming and it
  should hold its final verification until then.
- Completion reports and your nudges can CROSS in flight, reconcile against the repo state, not
  the message order.
- **A named seat can FINISH, commit landed, its friction captured, while its SendMessage
  report never arrives, and a later SendMessage to its name can bounce "No agent named X is
  reachable" even though resume-by-name is documented to work.** Burned twice in one session
  (2026-08-11/12): one docs seat (report arrived very late; a mid-flight resume attempt
  bounced) and one job-runner seat (report never arrived at all, the orchestrator sat waiting while a
  finished commit sat untouched in the worktree). When a named seat goes quiet, do NOT keep waiting
  on the mailbox; establish ground truth directly: (1) look for the seat's final message in the main transcript (task-notifications)
  and the `<sid>.blocked` ledger (a finished seat's final message carries the FRICTION text
  even when the SendMessage report itself is lost); (2) `git -C <repo> worktree list` + `git log <its-branch>`
  for the committed work; (3) if the commit is there, review and merge it yourself and move on.
  Treat a lost report as lost, retry SendMessage at most once, then go straight to ground truth
  instead of waiting further. **Same family, one layer earlier: before dispatching a skill edit
  across the public/private repo boundary, `ls` the target path first**: with a public/private
  repo split, a wrong repo pairing in the dispatch can send a seat editing or pushing
  private content toward a public repo, and that's cheaper to catch with one existence check
  than after a push.
- **WITH AGENT TEAMS OFF (the current regime), THERE IS NOTHING TO REAP, AND EVERY REAPING
  MECHANISM BELOW IS DEAD. Read this before acting on the two bullets that follow it.** Those were
  written for NAMED teammates under agent-teams-ON, where a finished seat held an open pane. An
  unnamed Agent seat is a BACKGROUND TASK: it ends when it returns its result and holds no resident
  context. Verified 2026-08-27 (prxref config pass), at a cost of five wasted tool calls:
  - `SendMessage` with a `{"type": "shutdown_request", ...}` frame as the message TEXT is rejected
    by the harness (v2.1.247): *"message text must not be a teammate protocol frame … use the
    structured object form (`{"message": {"type": ...}}`)"*. Five sends, five rejections.
  - **That error's own suggested fix does not exist.** The live `SendMessage` schema types `message`
    as `{"type": "string"}` with `additionalProperties: false`, there is no object form to use, and
    no `type` parameter. Do not spend calls hunting for it; the error text is stale, not a hint.
  - **Worse, a SendMessage to a FINISHED seat restarts it.** The result reads
    `{"success":true,"message":"Resuming agent <agent-id>", "resumedAgentId": …}`. "Resuming" is proof
    the seat was not running; sending it a shutdown is the one action guaranteed to spin it back up
    and bill for a turn. Never message a seat you intend to close.
  - `TaskStop` (`task_id` = the agent id or name) is the only stop primitive, and it is for a seat
    still RUNNING (a hung browser seat, a runaway sweep). Not tested against an already-returned
    seat, because there is no reason to call it on one.
  So: under teams-OFF, consume the seat's result and move on. The SDD "reap incrementally" discipline
  below reduces to *do nothing*, and an orchestrator that reads a standing rule ("when a
  subagent is done, shut it down") literally will burn a call per seat proving that. The rule is
  satisfied by the seat having returned.
- **RETIRE seats when their thread is truly done, NAMED TEAMMATES, TEAMS-ON ONLY; see the
  correction above before using any of this.** Named teammates stay RESIDENT after finishing
  (each an open pane holding 100-400k tokens of context); that persistence is the resume feature,
  not a leak, but it means the orchestrator must explicitly send
  `{"type": "shutdown_request", "reason": "..."}` once a seat's work is merged and no follow-up is
  plausible. Sweep at every milestone close-out (merge+push done = retire that phase's seats); the
  user discovering 15 idle panes is the failure mode (2026-07-10). Keep alive only seats you
  genuinely expect to resume. **Never send a shutdown_request in the same delivery as new work.**
  Mailbox ordering is not something you control: a lead sent a seat a shutdown_request and, in the
  same delivery, a message assigning four more items, and the seat happened to process the items in
  the order that kept it alive. Had the order been reversed it would have approved the shutdown, and
  the lead's own message had called those four items "uncommitted or not yet written," so the lead
  would have believed real completed work was lost and redone it. Withdraw a pending shutdown
  EXPLICITLY before assigning anything new, and never let the two ride in one delivery.
- **Reap incrementally inside a subagent-driven-development (SDD) loop, batching at session end is
  the failure mode, not a variant of it. (TEAMS-ON ONLY. Under teams-OFF this whole bullet is a
  no-op: see the correction at the top of this group, an SDD loop of unnamed seats accumulates
  nothing, and the seat count is not a leak.)** SDD spawns a FRESH named seat per task and per review, and
  because named seats persist by design (no auto-reap, see above), a loop with no explicit reap step
  accumulates one resident pane per task/review with nothing ever closing them. A real 2026-08-06
  session ran this loop unreaped to ~20 idle seats before the user noticed and asked why cleanup
  wasn't automatic; a standing "when a teammate is done, shut it down" rule was simply never
  invoked from inside the loop. Mechanism is the same shutdown_request above; the fix is TIMING,
  applied the moment each seat's result is consumed, not at the end of the run:
  - **Reviewer seat: reap immediately after it delivers its verdict and you've recorded the
    findings.** A reviewer is never resumed, so nothing is lost by closing it on the spot.
  - **Implementer seat: do NOT reap on its DONE report, fix-loop rounds 1-3 resume that exact seat
    via SendMessage, so closing it there would kill the very thread the loop depends on.** Reap it
    only once its task review has fully cleared (spec ✅ and quality approved, or every fix-round
    finding addressed and the task marked complete). If a fresh implementer is dispatched for rounds
    4-5, the superseded earlier implementer seat can be reaped at that point, since nothing will
    resume it anymore.
  - Never defer reaping to a batch sweep "at the end": that is exactly the ~20-seat incident's
    shape. Reap as each task/review's result is consumed so seats never pile up in the first place.

- **A seat that finds a cross-seat contract gap in a file it is barred from touching must name the
  exact file:line and the exact failing call, not describe the symptom in prose.** A seat extending
  a shared JSON schema to legitimately carry a new `null` value found that a sibling's consumer file
  (barred from editing per the dispatch) would throw on that value at runtime: `formatHandle(record
  .handle)` called unconditionally against a field typed non-nullable (2026-08-01, a
  schema seat). A prose description in the final report ("the API might not handle this
  yet") makes the orchestrator re-derive the exact break before it can route the fix; "`api/
  server.ts:199` calls `formatHandle(record.handle)` unconditionally, but `record.handle` is `string |
  null` as of this change and the type at line 111 is still `string`" hands the sibling seat a fix
  in one read. Cite it like a bug report, not an observation.

## Sizing and sequencing concurrent seats

- **"Fan out as widely as the work parallelizes" is bounded by INDEPENDENT WRITE TARGETS, not by task count:
  seats committing to ONE branch must run sequentially.** The standing corpus directive to fan out widely and the
  `superpowers:subagent-driven-development` rule "never dispatch multiple implementation subagents in parallel
  (conflicts)" (its SKILL.md line 282) look like a contradiction and cost a ruling every time they meet; they are
  not one. The fan-out directive is about work that parallelizes, and two implementers sharing a branch do not:
  they serialize on the git index and collide on staging. So the width you can actually take is the number of
  independent write targets, and the sequencing question is answered by asking what each seat COMMITS TO, never
  by how many tasks the plan lists. Practical ladder, decide it once at dispatch time and record the ruling:
  read-only sweep/research seats → fan out freely, they write nothing; seats writing to disjoint SCRATCH files →
  fan out freely; implementers on ONE branch → strictly sequential with a review gate between each; implementers
  you genuinely want concurrent → give each its OWN worktree (see `superpowers:using-git-worktrees`) and merge after, which
  is the only way to buy real implementer parallelism. Burned 2026-08-25 (prxref release prep): the plan itself
  proposed "parallel dispatch groups", the user's standing preference was to fan out, and the orchestrator spent
  a ruling plus an explanation turn re-deriving that one branch means one implementer at a time.
- **The BEFORE-check for "is another live session already working this repo" must cover
  NON-Claude peers, not just `ListAgents`/`claude agents`.** A concurrent Codex CLI session (or any
  external agent) is an active writer but never appears in the Claude-side roster, it has no seat,
  no task id, nothing to enumerate. Tells: uncommitted `M` files in the repo tree from no seat you
  spawned, or recent commits under an identity you didn't dispatch. So the check is `git -C <repo>
  status -sb` + `git -C <repo> log --oneline -15` AND asking the user directly, "is anything else
  (e.g. Codex) editing this repo right now?" Burned 2026-08-08: a public-scrub seat was dispatched
  into a private repo while a Codex session was independently doing the identical public-prep work; the user
  had to flag it, costing a killed seat plus a worktree create/clean.
  **`git log` reads only HEAD, so it misses a peer that commits on its own branches.** Also run
  `git -C <repo> for-each-ref --sort=-committerdate --format='%(committerdate:relative) %(refname:short)' refs/heads | head -15`
  and `git -C <repo> worktree list`. On 2026-10-01 (prxref), ten `issue-NN/*` branches
  from an OpenCode swarm were already sitting in the repo when a 23-seat workflow duplicated their
  work, and HEAD-only `git log` showed none of them. See `writing-seat-briefs` 7(g).
- **Worktree cleanup removes ONLY worktrees this session created.** A loop of "remove every
  worktree whose branch is merged and clean" deleted 17 worktrees belonging to OTHER sessions
  (agentic-coding-harness, 2026-10-08). Merged-and-clean describes the branch,
  not the owner. Build the removal list from this session's own records (the seat worktree
  paths/branches in the `Agent` results and `EnterWorktree` calls, or `worktree-agent-<id>`
  names you dispatched), print it, and `git worktree remove` only entries on it. Anything
  else is reported, never removed.
- **A CLEAN pre-dispatch `git log` does not STAY clean: `main` can advance DURING a long fan-out,
  and the writer is usually another live session on the same repo (2026-09-02).**
  The orchestrator fetched, saw `main` 0-behind, dispatched three build seats, and ~30 min later a
  concurrent session had pushed a whole feature onto `main`. It surfaced only
  reactively, from a harness "file changed on disk" notice at merge time, the most expensive way to
  learn it. The pre-dispatch check above answers "is anyone working this repo NOW"; it cannot answer
  "will anyone push before my seats merge," and a 30-minute fan-out is a wide window. **Re-fetch
  `origin/main` immediately before dispatching a long fan-out AND again immediately before each
  merge**, and diff `git log --oneline <branch-point>..origin/main` before merging; a non-empty
  result means read those commits FIRST, because the overlap may already cover part of a seat's work
  (merge only the unique remainder). This is the version-number rule ("the
  registry is the remote; fetch twice, once before you write and once before you merge") applied to
  the whole branch, not just the version string. Tells you are already inside the window and did not
  re-fetch: seats reading server files via `git show <sha>:<path>` because HEAD keeps moving, a
  migration number that was free in the directory but already APPLIED in the shared dev DB
  (`select name from schema_migrations`, not the file list; parallel worktrees share one database),
  or a "green" auto-merge that a test run then shows is semantically broken.
- **Split along the server / client / browser-verification boundary; a brief that bundles all three
  is the shape that overruns.** In one 2026-08-01 fan-out, five seats ran past the 200k sizing
  target and one reached roughly 275k, and every one of them had been briefed to cover server work,
  client work, and browser verification together. That boundary is where the context actually goes:
  the server half reads and edits one source tree, the client half reads and edits a different one,
  and the verification half pulls a live DOM plus screenshots into context on top of both. Three
  seats at 90k finish clean; one seat at 275k is a mis-size you pay for again on the retry.
- **Scope every verification gate to the seat's own files when seats run concurrently, and name
  those files in the prompt.** A repo-wide `biome check` fails on sibling seats' in-flight
  uncommitted work, and four separate seats in one fan-out each burned a cycle proving the red was
  not theirs. The same shape bites harder at the type level: a seat owning two files found
  `tsc --noEmit` permanently red because a sibling's file imported a `widget.ts` that did not exist
  on disk yet, so no edit it could make in its own scope would ever turn the check green. Two
  halves to the fix: hand the seat a file-scoped command (`bunx biome check <its files>`) instead of
  a repo-wide one, and when a whole-repo check genuinely cannot be scoped, say up front that a
  sibling's incomplete state can legitimately red it, and say what to do then (report the failing
  symbol and stop, do not chase it into files you do not own).
- **Never bake an absolute expected pass-count into a concurrent test-WRITING fan-out, the peers
  themselves keep moving it.** When N seats each ADD test files to the same suite at once, the
  suite's total pass count climbs as siblings land (842→868→871 across one 2026-08-18 fan-out), so
  any absolute baseline pasted into a dispatch is stale before the seat reads it; two seats correctly
  flagged the number and re-derived their own baseline before editing. This is the row-count-drift
  rule (see "Never pin environment state as a literal in a brief") in its sharpest form: the drift
  is not merely authoring→read latency, it is live peer writes throughout the run, so even a
  step-zero snapshot goes stale mid-run. Give each test-writing seat the INVARIANT, never the number:
  "run the suite before touching code, record YOUR own baseline, and assert no NEW failures relative
  to that baseline, never an absolute pass total." The delta against the seat's own capture is the
  only thing stable under concurrent siblings.
- **Fix the exact shape of a shared type BEFORE dispatching the seats that touch it.** Two
  concurrent seats were given contracts for the same field that disagreed on nullability, one
  non-nullable and one nullable. Both seats implemented their own brief correctly, nothing failed at
  dispatch or at review, and the mismatch surfaced as a live runtime error in the outbox. Only the
  orchestrator sees both briefs, so only the orchestrator can catch this: write the declaration once
  (`handle: string | null`), paste that literal line into every prompt that touches it, and treat
  any seat asking "should this be nullable?" as evidence you skipped this step. An ambiguous METHOD
  SEMANTIC is the same failure wearing different clothes: two seats coded against opposite readings
  of one setter, toggle versus replace, both implemented their brief correctly, nothing failed at
  dispatch or at review, and the orchestrator picked a side only AFTER both had shipped, which left
  the other seat's deep link widening a filter instead of narrowing it (2026-08-01). The tell is a
  seat's report saying "I assumed X, confirm with the integrator"; that sentence means the shape was
  never frozen. The repair that worked was shipping BOTH semantics under distinguishable names, with
  the warning comment at the CALL SITE rather than only at the definition. The reporting half
  of this failure (how a seat should hand back a contract gap it is barred from fixing) is under
  Result channels above.
- **Freeze the event MAPPING, not just the event names.** A shared contract froze three DOM event
  names and never recorded which state change fires which event, so every feature seat inferred that
  from the render path, one inferred wrong, and THREE separate downstream fixes traced to that single
  omission (2026-08-01). The concrete break: an outbox filter change wrote state and re-rendered but
  emitted no event at all, so any feature whose UI depended on the active filter went stale on a chip
  click with nothing to tell it. Feature code is written before the integrator exists, so a contract
  that defines events must also define the full state-change-to-event mapping.
- **Name the guaranteed DOM containers.** Two seats independently hedged their insertion points with
  fallback branches because the contract did not promise the containers existed, and proving the
  guarantee afterward cost a full trace of every append site (2026-08-01). If features must insert
  into shared markup, the contract names those containers and guarantees they exist.
- **A shared UI contract states the HIDING MECHANISM, once.** Setting the `hidden` attribute does
  NOT hide an element whose class rule gives it a `display` value: the class rule beats the user
  agent stylesheet's `[hidden] { display: none }`. That fired THREE times in one session across
  independent seats (2026-08-01). Two feature seats each set `display: block` on their own panel
  root, so both panels rendered on every view, stacked under the main grid, from first paint; a
  third nearly shipped it on a controls row and escaped only by checking rather than assuming. The
  stylesheet already carried a comment documenting this exact hazard and it prevented nothing,
  because it sat beside one specific rule and you read it only if you were already editing that
  rule. **A warning placed where the mistake is MADE prevents it; a warning placed where it was LAST
  made is archaeology.** So the contract states which regime the app uses, a pinned `[hidden]` rule
  on every hideable container or an explicit inline display, and states it once. **General form:
  when isolated seats hit the SAME defect, the fix belongs upstream of all of them in the contract,
  not in each seat's file.** The instinct is to repair the two broken files and move on, which
  leaves the next seat to hit it too.
- **Sequence a verify-by-measurement seat AFTER the seat that produces what it measures, or give it
  a named fallback.** A UI seat was told to verify new card fields by measuring real rendered cards,
  but the live server did not serve those fields yet, so real data literally could not be measured.
  The seat salvaged it by synthesizing DOM fixtures with the real CSS, which is the right move and
  is still weaker evidence than the brief asked for. Either hold the verification dispatch until the
  producing seat lands, or write the fallback into the prompt ("if the live server does not yet
  serve field X, measure against a fixture built from the real stylesheet and label the result as
  fixture-based") so the seat does not have to invent a standard mid-run.

- **A FILE ANOTHER SEAT OWNS IS A MOVING TARGET, RE-READ IT BEFORE CONCLUDING ANYTHING ABOUT IT,
  AND ESPECIALLY BEFORE CONCLUDING SOMETHING IS IMPOSSIBLE (2026-08-31).** The
  most expensive single friction of a seven-seat fan-out, ~15-20 min: a seat reasoned its way to
  "this is architecturally impossible" about a sibling's file (`steps/40-payloads.sh` hardcoding a
  bare fetch name), then implemented a symlink-wrap workaround and verified that the workaround
  "successfully" degraded, all against a version of the file that had been REPLACED mid-task with
  exactly the shape it needed. It found out only because it happened to re-read the file before
  writing a comment about it. **An impossibility proof is the claim most worth re-grounding, because
  it terminates the search**: a wrong "can't be done" is never corrected by more effort on the
  workaround, and every minute after it compounds. Two rules follow. Tell every seat in a
  concurrent fan-out which files are OWNED BY A SIBLING and therefore volatile, and that a read of
  one expires. And require a fresh re-read as the last step before any verdict that a sibling's
  file blocks the work, the cheap `Read` costs one call, the dead-end costs twenty minutes.

### A "PINNED API" naming a symbol a SIBLING is still writing is not pinned, it is a guess with authority (2026-09-04)

Pinning shared names across a fan-out is the right instinct, and it fails in a specific way that
the brief's own confident wording hides. Three of six implementation seats in one fan-out
lost time to the same shape, and each described it as their own error:

- *"`summarySentence` was named as pinned API but its signature was unknowable while
  `session.ts` was still being written in parallel; guessed wrong once, then routed around it."* (~4 min)
- *"`uploader.ts` absent, so the `BatchUploader` import silently degrades to `any`, typecheck
  cannot yet prove my calls match the real signatures."* (~3 min, and it shipped UNPROVEN)
- *"Guessed `StreamSource` variant as `kind:\"device\"`; it is `kind:\"input\"`, one grep would
  have caught it."* (~2 min, this one WAS greppable, and that is the tell)

The two cases are opposites and the brief must distinguish them, because the seat cannot:

- **The symbol already EXISTS in the tree.** Then the pin is a pointer, and the brief should say
  so: `StreamSource` is defined in `<file:line>`, grep it, do not retype it from this brief.
  A name written into a brief is a name someone typed from memory; the file is the truth.
- **The symbol does NOT exist yet** because a sibling seat is authoring it this same wave. Then
  there is nothing to pin and saying "pinned API" is actively harmful, it tells the seat the
  shape is settled when the only honest statement is that it is not. **The dangerous failure is
  silent**: an import of an absent module degrades to `any` in TypeScript, so the typecheck goes
  GREEN over calls that match nothing. A seat cannot detect this and will report success.

Two orchestrator moves, in preference order. **Sequence the producer before the consumer** when
the interface is genuinely load-bearing, one wave of latency buys a real signature. If you will
not pay that, then **pin the DATA, not the function**: give the consumer a shape it owns (a plain
object, a state field) and an explicit instruction to route around the sibling's symbol, plus a
requirement to say in its report that the integration is unproven. Never let "typecheck passes"
stand as the integration evidence in a wave where the counterpart file did not exist yet.

### Concurrent seats sharing ONE worktree make the full-suite result unattributable (2026-09-04)

A seat told to finish with "run the full suite and the typecheck" cannot do it while siblings are
editing the same tree. One seat spent ~4 min diffing `git status` to prove that two failures were
not its own, which is the good outcome; the bad one is a seat that sees a sibling's transient red
and either debugs it or, worse, "fixes" it. It is the mirror of the pass-count trap: a suite result
from a shared tree is evidence about the TREE at that instant, not about the seat's change.

So either give each seat its own worktree, or make the brief say what the seat is actually
accountable for: **its own test files must pass, and the full-suite/typecheck run is the
ORCHESTRATOR's gate after the wave joins**, not the seat's completion criterion. If you do ask a
seat for a full-suite number, require it to attribute every failure, file path against its own
file manifest, and to report unattributed failures as unattributed rather than as its own.

### Draw the seam along what the TESTS couple, not along the directory tree (2026-08-29, prxref v0.5.0)

**A consistency test makes its surfaces one atomic unit, and a seat that owns only some of them
cannot get the suite green no matter how correct its edit is.** The v0.5.0 release split the port
into a "source + version + changelog" seat and a "tests + docs" seat, a clean-looking split by
directory. `tests/test_docs_consistency.py` binds `config._DEFAULTS`, `.env.example` and
`docs/env-vars.md` into a single assertion, so adding one config key turned the suite red for the
seat that owned two of the three. It cost ~15 min: read the failing test, discover the coupling,
then build a scratch tree to prove the docs patch was the only remaining gap.

- **Before splitting, grep the suite for the tests that assert two surfaces agree.** Names carrying
  `consistency`, `parity`, `snapshot`, `schema`, `golden`, `docs`, or any test that reads a defaults
  dict and an example/doc file in the same assertion. Each one you find is a seam you may NOT cut
  across.
- **Split docs on PROSE vs SCHEMA, never on the folder.** The env-var table in `docs/env-vars.md` is
  schema, so it belongs to whoever owns `_DEFAULTS`; the surrounding narrative is prose and can go
  to the docs seat. "Everything under `docs/`" is a directory, not a unit of work.
- The general form of the failure: the brief's scope list was written from `git diff --stat`, which
  names files, and files are not what the suite couples. Read the *tests* before writing the scope
  list.

### A command you PRESCRIBE in a brief is a claim you are making, run it once yourself first (2026-08-29)

A brief's commands are the part a seat trusts most and verifies least, so a wrong one costs the seat
a confusing failure it has to diagnose from scratch. Two of them shipped in a single brief pair,
~15 min between them:

- **`uv run pytest`** when pytest is declared under `[project.optional-dependencies]`. `uv run`
  installs a `[dependency-groups]` entry by default and a project EXTRA never, so it dies with
  `Failed to spawn: pytest / No such file or directory (os error 2)`, immediately after printing a
  cheerful `Installed N packages`, which makes it read as a broken venv rather than a missing flag.
  The working form is `uv run --extra dev pytest`. The repo's own CI workflow had it right while its
  `CONTRIBUTING.md`, `HANDOFF.md` and `CLAUDE.md` all had it wrong, CI never hits the broken line,
  so the docs can stay wrong for months. The environment is also sticky: once an `--extra` run has
  populated it, the plain form works again, which is why nobody notices until a cold checkout.
- **`git diff main:<path> <rev>:<path>`** handed over as the way to see what a branch changed. That
  is a tip-to-tip diff of two blobs, so on a branch BEHIND the base it renders every commit the base
  made since the fork as deletions: 630 lines of noise for a 7-line delta, and the seat burned ~10
  min before switching. Ask the question you meant with the merge-base form,
  `git diff main...<rev> -- <path>`.

The rule that generalises is the one above: prescribe only what you have run.

**The cheapest instance of that rule, and the one nobody runs: `ls` EVERY PATH THE BRIEF NAMES
BEFORE YOU DISPATCH.** Not the commands, the *paths*, as a set, in one pass. 2026-09-04 (llm-ferry,
Task 7's brief): Step 5 opened with a `grep` against **`lib/ferry-front.zsh`, which does
not exist**. The tree has `lib/ferry-front.test.py` and `lib/ferry-serve.zsh` (the real launcher,
`_ferry_front_python()` at line 221), so the invented path is a *plausible blend of two real ones*:
it reads correctly, it survives review by eyeball, and it survives `ls` for zero seconds. That is the
signature of the whole class: a wrong path in a brief is almost never a random string, it is a name
the repo has *nearly* got, which is exactly why re-reading the brief cannot catch it and a file
existence check always can. Two seconds per brief, and it needs no judgment.

**And CODE pasted into a brief resolves its relative paths against the SEAT's cwd, not yours.** Same
brief, same Step: the probe script carried `sys.path.insert(0, "front")` while the brief also told
the seat to write the probe into `/tmp`, so the import resolves against `/tmp/front` and dies. The
orchestrator caught both defects pre-dispatch by reading, which is the good outcome and also the
unreliable one; **two of six Steps needed a patch before they would run.** The rule: every path
inside a code block you ship to a seat is absolute, or is derived from a variable the block itself
defines. The seat's repair is the shape to copy:

```python
WT = "/Users/<you>/code/llm-ferry/.claude/worktrees/fleets-spec"
sys.path.insert(0, os.path.join(WT, "front"))
```

**A CONTROL THAT DIFFERS FROM THE MAIN RUN BY AN EDIT TO THE PROBE IS NOT A CONTROL, PARAMETERISE
IT.** Third defect in that same Step, and the one with teeth. The brief specified a two-design-point
verification and told the seat to *"edit the probe's line 2 between runs"* to vary the config path.
That makes the two runs **mutually unreproducible**: by the time run 2 is reported, the artifact that
produced run 1 no longer exists on disk, so nothing, not the seat, not a reviewer, not you, can
re-execute either design point. It is the CEV ladder's "evidence that cannot fail" arriving through
the back door: the *measurement* is fine and the *record of how it was taken* has been overwritten.
The reviewer dispatch for that very task said *"re-run that probe yourself, do not take the report's
word for it"*, an instruction the brief's own form had already made impossible. The seat fixed it
unasked with one line, and this is the form to prescribe:

```python
cfg = sys.argv[1] if len(sys.argv) > 1 else "<the default/live path>"
```

Both runs then live in shell history as two invocations of one unchanged file. **Whenever a brief
asks for two design points, name the VARYING FACTOR as an argument, never as an edit**, and the
same goes for env vars and config flags, anything that leaves the probe itself byte-identical across
the pair.

**The quieter half of the same rule: a BASELINE NUMBER in a brief must name its UNIT, and it has
to be the unit the prescribed command actually emits.** "Prescribe only what you have run" is
usually read as being about the command's *syntax*; the more common miss is that the command runs
fine and returns a number that disagrees with the brief's. 2026-09-04 (llm-ferry fleets-spec,
Task 2's implementer): the brief said *six pre-existing `ResourceWarning`s* and the seat's
`grep -c ResourceWarning` returned **12**, because each warning occupies two lines of output. The
seat had to re-run the count against the baseline file just to establish it had not broken
something, ~2 min, and the failure mode it was defending against is the expensive one, since a
baseline mismatch is exactly what "your change regressed the suite" looks like. The seat named its
own fix: **write the figure as "6 warnings / 12 grep lines" and paste the exact command that
produces it.** Generalise it: every number a brief hands a seat (test count, warning count, line
count, timing) gets a unit and the command, because the seat will verify it and must be able to
land on your number, not merely a number. Same class as an "exhaustive" field list that is
exhaustive for 16 of 18 lanes, which cost another seat in the same session a judgement call it
should never have had to make.

**And the sharpest instance of it: a count taken over a DIFF file counts CONTEXT lines, so the
wrong number can arrive looking confirmatory.** Later in the same session the Task 3 brief
predicted `errors=39` for the RED run and the block held **38** test methods. Two separate seats
paid for it, and the second one found the mechanism: `grep -c 'def test_'` run against the review
**diff** returns **39**, because an unchanged `def test_` carried as diff context is counted
alongside the added ones, *"it coincidentally reproduces the brief's wrong number… a trap worth
naming because the wrong count looks confirmatory."* That is worse than a plain mismatch: a
mismatch prompts a recount, while agreement between two independently wrong numbers ends the
inquiry. Two rules follow. **Never take a count from a diff**, anchor it (`grep -c '^+.*def test_'`)
or count the real file at the real commit. And when a seat's verification number matches the
brief's exactly, that is only evidence if the seat's command and the author's command were the
same one; otherwise it is two instruments agreeing about nothing. Prescribing the exact command
(the rule above) is what makes the agreement mean something.

**And a baseline that counts OUTPUT is silently a CONSTRAINT on the tests you are commissioning in
the same brief.** A test-count baseline only has to be right; an *output* baseline, "N
`ResourceWarning`s", "no stray lines", "the suite prints nothing else", is a gate the new tests
themselves have to pass, and a plan that asks for a logging/warning code path plus a test that
exercises it has commissioned the thing that breaks its own gate. Third instance from the same
2026-09-04 llm-ferry brief family (Task 4's implementer): the plan added a fail-open `_fleet_warn`
that writes to real stderr, and the test proving it fires would have printed a live `failed open`
line into the suite's output, dirtying the very baseline the seat was told to hold (`ResourceWarning`
count unchanged at 12, no new lines). The seat caught it **by reasoning about test ordering before
running rather than after**, and spent ~3 min designing a patch-out of the writer plus a
compensating assertion on the captured text, which is the correct shape and should have been in the
plan: **a test for a logging path injects or patches the stream and asserts on the capture; it never
lets the code under test reach the real one.** Two orchestrator-side consequences. When a brief
carries an output baseline, say so explicitly as a constraint ("your new tests must not add output;
capture any stream you exercise"), because the seat otherwise meets one requirement by violating the
other and only notices at RED. And note the near-miss direction: had the seat written the test first
and run it, the dirtied baseline would have read as *"your change regressed the suite"*, which is the
most expensive false signal a brief can manufacture.

### Two git shapes worth putting in the brief itself (2026-08-29)

- **A revision after `--` is a PATHSPEC, and git says nothing.** `git log -S'needle' -- path main`
  searches the CURRENT HEAD, not `main`; a pathspec matching no file is not an error in `git log`, so
  you get exit 0 and a plausible commit list. A seat nearly recorded "the import is still present"
  from exactly this; re-run as `git log -S'needle' main -- path` it named the commit that removed it,
  which was the highest-impact finding in its report. Revisions go BEFORE the double dash.
- **A pristine baseline without touching the tree.** When a brief forbids `git stash` (and it should:
  the stack is shared and the no-pathspec form is dangerous; no hook enforces this), a seat still needs a
  clean tree to measure a baseline against. Give it the recipe rather than making it invent one:
  `git worktree add --detach <scratchdir> <rev>`, or `git archive <rev> | tar -x -C <scratchdir>`
  when even a worktree entry would be shared state. The second needs no write access to the repo at
  all. A seat spent ~8 min deriving these unaided.
- **A conflicted file's `:2:` vs `:3:` stages are NOT the two sides' additions.** Diffing them
  directly reports every ancestor test present on both sides as a "duplicate name", 41 collisions
  on one file, 13 on another, all phantom. The real question is which names each side ADDED, so
  extract the `:1:` ancestor too and compare added-name sets: `comm -13 base ours` against
  `comm -13 base theirs`. A merge-resolution seat lost ~5 min to the raw-stage version (2026-08-29).

### Your BRIEF is testimony too, and the seat cannot audit it (2026-08-29, an OpenCode plugin)

The rule that a seat's report is testimony rather than evidence is already here. The inverse cost
more on this run: **four seats, three wrong claims in the briefs, ~22 minutes of probe work that
existed only because the brief asserted something about the tree that nobody had read.** A seat that
follows a wrong premise faithfully produces a test or a doc that is *wrong against correct code*:
the most expensive artifact a fan-out can generate, because it looks finished.

Three shapes, each burned once, and they do not overlap:

- **Call order, not the helper.** The brief said a bad `retryCount` value is "coerced by
  `normalizeConfig`". It is not: `ConfigSchema`'s `Schema.Number` rejects it one layer *earlier*. The
  brief's own "read the helper, don't assume" instruction could not save it: the seat read
  `toNonNegativeInt` exactly as told and the premise was still false, because the defect was in
  *when* the helper runs, not in what it does. **When you name a helper, name the path that reaches
  it**, or tell the seat to probe from the entry point. ~10 min: a throwaway probe against the live
  module, then one requested test restructured into three.
- **Duplicate symbols.** The brief claimed a counter "shows up in the formatted config". Two
  `formatConfig` functions exist: `src/state.ts` (reached only from `buildContext`) and
  `src/tui.ts` (what the sidebar actually renders, and it has no such line). Before asserting where
  something renders, **count the definitions and trace the caller**; a grep that stops at the first
  hit is how you document a field the UI never shows.
- **Document shape.** The brief said "add a row to the options **table**" for a README that
  documents options as a prose bullet list, so "match the existing columns" had no referent and the
  seat had to infer the real convention. **Read the section you are telling a seat to edit.**

The cheapest discipline that fixes all three: **mark any brief claim you did not open the file for
as `UNVERIFIED, check this first`.** One line per claim, and it converts a wrong test into a probe.

**A fourth shape, and the discipline above does NOT catch it: the brief cites a code COMMENT, and
you DID open the file.** (2026-09-02.) A dispatch told a seat that an unreachable
embedding provider "reports itself in the response payload," citing `server/routes/search.ts:17-20`,
which says in so many words: *"the vec arm is skipped and arms b+c still answer; the top-level `arms`
array in the response names the arms that ran."* The seat traced it instead and found `:101`'s catch
arm returns `mockEmbed(text)`, a hash vector, not `null`, so the vec arm **runs** with a meaningless
query vector and `:274` still emits `["vec","fts","trgm"]`. The documented behaviour is real for the
two `return null` paths (`:95` wrong shape, `:98` wrong dimension) and **false for the provider-down
path**, which is the only one anybody cares about.

Two things make this shape survive review, and neither is laziness:

- **The comment was right on two of three arms.** A wholly wrong comment dies on the first spot
  check. One that is right on the paths you happen to sample is *confirmed* by spot-checking, and the
  arm it lies about is the arm nobody tests. **Partial truth is what gives it its lifespan.**
- **It reads like a spec, because it is specific.** It names the arms by name, names the response
  field, and even gives the literal degraded value `["fts","trgm"]`. Specificity is the thing you
  normally use to tell a real claim from hand-waving, and here it is the camouflage.

So the rule is narrower and harder than "read the file": **a comment is documentation of INTENT; only
the body is evidence of BEHAVIOUR. Citing a comment in a brief is making a mechanism claim, and a
mechanism claim needs a traced call path with file:line per hop, the comment's own line number is
not one of the hops.** The cost when it escapes is asymmetric: the false premise went out twice, the
second time as a numbered requirement to reproduce the comment's wording *in shipped operator-facing
text*, so the defect was one compliant seat away from being published as a support instruction.

And when the trace disproves the comment, **fix the comment in the same change**, otherwise the next
brief cites it again. (Not done here: `search.ts:17-20` still says the false thing, so this is now a
repo TODO rather than a closed loop.)

**The same rule has a cheaper, more common sibling: WHICH FUNCTION OWNS A LINE is a claim, and
adjacency is not evidence for it. One `grep -n 'def '` is the trace (2026-09-04).** In a 1400-line
module a Task 5 implementer read a `json.dumps(doc, separators=(",", ":"))` at `ferry_front.py:920`,
saw `def synthesize_catalogue` three lines *below* at 923, and raised a self-review concern that the
catalogue path serialized compactly. The line belongs to `rewrite_body_model`, the def **above** it,
on an unrelated inference-body path; the reviewer disproved it by grepping every `json.dumps` in the
file and reported *"the code is fine; the implementer's self-review claim about it is mistaken"*:
about **10 minutes of reviewer time and 5 of the implementer's**, spent on a defect that did not
exist. The seat's own diagnosis is the rule: *"I applied traced-evidence-not-adjacency to the code I
wrote, and not to the concern I raised about code I hadn't."*

Two things make this worth its own line rather than folding into the mechanism-claim rule. The claim
is "line 920 sits inside the body of `synthesize_catalogue`", a statement about where one line
falls relative to two `def` headers, with no calls in it at all, so the "traced call path with
file:line per hop" phrasing does not fire on it; there are no hops to trace. And it runs in the direction the mechanism rule
under-polices: a claim you raise as a *worry* about someone else's code feels like diligence, so it
skips the evidence bar that a claim about your own change would have to clear. **A wrong concern is
not free**, it consumes a review round, and it consumes it with the reviewer's most careful
attention. So: before writing "X happens in function F", `grep -n 'def '` the file and read the
def-line that PRECEDES X, and cite that line number too. Two seconds, and it is the only reading
order that can be wrong in only one way.

**A fifth shape, and it is the cheapest of all to prevent: PRE-OBSERVED DATA you hand the seat so it
doesn't have to re-run the command (2026-09-04, automation-audit fan-out).** An orchestrator did a
three-call inline inventory before fanning out, then pasted the port list it had read into the
daemons seat's brief as ground truth. The list had been hand-copied out of a **truncated** `lsof`
read and was missing **eight** backends; the seat took it as the inventory, then re-ran
`tailscale serve status` for an unrelated reason and found them. ~4 min, and it was luck: a
compliant seat would have reported the short list as the answer.

This is not the UNVERIFIED-claim shape above, and the `UNVERIFIED, check this first` label does not
cover it, because the orchestrator DID observe it: the data is a real reading, just a lossy one.
Truncation, a scrolled pane, a `head`-ed pipe and a summarizing tool all produce a partial answer
that looks complete, and a hand-copy loses the tell. **Never paste an inventory into a brief as
ground truth. Paste the COMMAND, and label any list you include as a hint:**

> "Pre-observed (a HINT, possibly truncated, treat as incomplete): ports 4747, 4300, 8080.
> **Run `tailscale serve status` yourself and report from YOUR output, not from this list.**
> If your output disagrees with mine, yours wins and say so in your report."

The last clause matters as much as the first: without it, a seat that finds a discrepancy tends to
reconcile toward the brief rather than report the brief as wrong.

### Don't fan out against a design whose mechanism you have not watched fire (2026-08-29)

**A dispatch multiplies a design error by the seat count, and the seats are the one party that
cannot see it.** A `permission.ask` handler was specified, dispatched, implemented and **tested
green** before a bundle trace showed the runtime fires `tool.execute.before` ahead of the tool's own
`execute`, so the handler was unreachable, and a likely crash path besides. The mid-flight
correction threw away ~10 minutes of a seat's finished, passing work; the seat had done nothing
wrong and had no way to catch it.

What worked, in the same session and in one shot: **a throwaway plugin that throws for one real
tool, run once against the real host.** It settled in minutes what a bundle grep had circled for
twenty. So before the fan-out:

1. Name the hook, callback, or branch the whole design rests on.
2. Ask whether you have **observed it firing**, or only read that it exists.
3. If only read, spend one seat or one probe proving it, and **hold** the rest. Seats are cheap;
   their discarded work is not, and neither is the tail of corrections it forces you to broadcast.

This is the dispatch-time face of the corpus rule that a check must run under the production loader:
a design validated by reading is validated under a more forgiving reader than the runtime.

### A pass count is not proof the new tests ran (2026-08-29)

`bun test`, `pytest -q`, and every other quiet runner print **no per-test line on success**, so
"90 pass" is equally consistent with a suite whose new cases were shadowed, skipped, or never
collected, and a seat will report the number in perfect good faith. Require one of:

- the **count delta** against the pre-change baseline, measured at the tip the seat started from; or
- a **filtered re-run**, `bun test <file> -t '<substring the new names share>'`, whose count equals
  the number of tests the seat says it added.

A seat caught this on itself this session and ran the filtered form unprompted (11 of 90). Ask for
it in the brief so it is not left to whoever happens to be careful.

### Every check you WRITE INTO a brief must be shown to FAIL on the pre-change tree (2026-09-04, llm-ferry fleets)

The section above is about a runner's green number being uninformative. This is the same defect one
level earlier, in the part of the brief you author yourself: **a plan that specifies the exact
assertion text has specified something that may already be true**, and then the task's RED run is
short by one and its GREEN run proves nothing. The orchestrator is the only party who can catch it,
because the seat receives the check as a requirement, not as a hypothesis.

Measured 2026-09-04 (llm-ferry, Task 14). The brief specified
`check('the Fleets heading text is present', page.includes('Fleets'))` at
`lib/ferry-dashui.test.mjs:173`. It **passed before the feature existed**, a code comment landed by
*Task 13* at `ferry-dash:273` contains the word `Fleets`, and the harness's `page` string is the
whole served document. The implementer's own RED run exposed it (3 FAILED where the brief predicted
4), the ruling tightened the line to `page.includes('<h2>Fleets</h2>')`, the exact markup at
`ferry-dash:1420`, and the fix cost one `SendMessage` round trip plus a follow-up commit. Note the
seat did nothing wrong and could not have: it was told what to assert.

- **A BARE-WORD `includes` / `grep -q` / `assertIn` over a whole-document haystack is the canonical
  non-discriminating check.** The feature's NAME is exactly the string most likely to be sitting in
  the tree already, in a comment, a route path, a config key, a sibling task's diff, the plan file
  itself. Assert the **markup or symbol the task actually introduces**, byte for byte
  (`<h2>Fleets</h2>`, not `Fleets`), and lift that text from the file you are prescribing against.
- **The check is cheap and it is the author's, not the seat's:** run the assertion's needle against
  the tip the seat will start from, `grep -c '<the exact needle>' <the exact haystack file>`, and
  require **0**. Any non-zero is a check that cannot fail. On a multi-task plan run this at
  *dispatch* time, not at plan-writing time: earlier tasks in the same run keep adding text to the
  same files, so a needle that was unique when the plan was written may not be when Task N ships.
- **When a brief predicts a RED count, the prediction is the tripwire, honour it.** The only reason
  this was caught is that the brief said 4 and the seat reported 3 and said so. Ask for the RED
  count explicitly, and treat a RED that is *smaller* than predicted as a non-discriminating check
  until proven otherwise; it is never good news.

### The RED-polarity recipe BREAKS on an untracked file, and the standard undo DELETES it (2026-09-05)

The two rules above tell a review seat to prove a check can fail by neutering the fix and re-running.
The recipe everyone reaches for is `git show HEAD:<file> > /tmp/orig` to mutate, then
`git checkout -- <file>` to undo. **Both halves fail on a file the session created and has not
committed yet, and the second one fails destructively.** `git show HEAD:<file>` exits
`fatal: path ... does not exist in 'HEAD'`, which reads as a wrong path rather than as a
just-authored file; and `git checkout -- <file>` on an untracked path restores nothing; on a
`git checkout .` it is worse, because the file is simply gone and the seat's own work with it.

Measured 2026-09-05 (an autosave fan-out): a hardening seat had to prove its empty-part defect was
real against `server/parts.ts`, which a sibling seat had written minutes earlier and never
committed. It fell back to a hand-rolled `sed` neuter-and-restore, ~4 min, and a mis-typed restore
would have destroyed the file.

- **The fix is a plain filesystem copy, not a git command:** `cp <file> <file>.polarity-bak`, mutate,
  run, then `mv <file>.polarity-bak <file>`. It is correct for tracked and untracked files alike, so
  make it the DEFAULT in the brief rather than the fallback.
- **Say which files are untracked in the dispatch.** The orchestrator knows (`git status
  --porcelain` names them); the seat finds out by having a git command fail at the moment it is
  trying to prove something. One line, "note `<paths>` are untracked, so use a cp/restore for any
  polarity check", removes the whole class.
- Related and stronger where it applies: a **commit-before-mutate** rule. It is unavailable
  in a shared worktree mid-fan-out, where committing one seat's file sweeps in whatever the other
  seats have half-written, which is exactly the situation that produces untracked files in the
  first place.

## Shell and commit-hook traps to paste into every seat dispatch

**Reading a friction log is not the same as internalising it (2026-08-10).** A seat walked
straight into the previous seat's documented zsh word-splitting trap anyway, despite the log
being available for it to read. A trap worth not re-paying belongs in the dispatch prompt itself,
not only in a log the seat may or may not skim, which is why the traps below are written to be
pasted verbatim into a brief, not merely pointed at.

Silent-failure traps from the 2026-08-09 cdp-toolkit 1.8.0 fan-out (each cost a real seat ~10 min):

- **The Write tool can plant literal control bytes** (`\x00`, `\x1f`) in source when file content
  carries escape sequences: the file then reads as BINARY to grep, so `grep -n` returns empty on a
  string you are certain is there. When grep is inexplicably empty on a file you just wrote, byte-dump
  it (python3/xxd) before doubting the string; fix by rewriting the bytes as `\\u0000`-style escapes.
- **A standing WebSocket keeps the Node event loop alive**: a script that opens one and prints its
  success line then hangs FOREVER instead of exiting (in CI that is a hang, not a failure). Anything
  holding a connection across calls needs an explicit dispose in the harness's `finally`.
- **Launch-readiness loops need `curl --retry N --retry-delay 1 --retry-connrefused`**: foreground
  `sleep` is unavailable in this harness and a bare retry loop spins all its attempts in ~50ms, so a
  healthy just-launched server reads as a failed run.
- **Real Google Chrome's one-shot `--screenshot` can hang ~2 min on the GoogleUpdater wake cycle
  AFTER the screenshot file is already written**: timeout-and-verify the artifact; do not read the
  hang as a failed render.
- **`bunx tsc` with no tsconfig.json silently resolves a DIFFERENT compiler** (the native tsgo v7)
  and prints its CLI help page instead of an error; rc and output both look like "ran, nothing to
  say". The only tell is the version banner. No tsconfig in cwd → create one (or run the repo's own
  typecheck script) before trusting any tsc invocation.

Bun 1.3.14 runtime traps from the 2026-09-04 firefox-multi-agent fan-out (cdp-toolkit, same family
as the WebSocket/hang traps above, each cost a real seat 8-35 min):

- **`node:http`'s upgrade-socket path silently swallows writes under Bun.** A hand-rolled WebSocket
  server built on `createServer` + `'upgrade'` hangs with no error and nothing on the wire; it reads
  as "my framing is wrong," not as a runtime bug. Cross-check with a raw `net` probe (or run the same
  server under Node, not Bun) before doubting your own protocol code. A brief that MANDATES `node:http`
  for a WS **server** on Bun is asserting an implementation the runtime cannot support; verify the API
  against the actual runtime before writing it into a brief as a requirement (see "verify the
  environment claims" below), not just a design preference.
- **`net.Server.close()`'s callback never fires under Bun once any client has connected and
  disconnected.** A daemon's shutdown path hangs forever, presenting as "the daemon won't exit" rather
  than as a `close()` bug. Isolate with a throwaway probe that connects then disconnects one client
  before calling `close()`.
- **A foreground command piping a long-running/never-exiting process into `tail` produces zero output
  and burns the tool timeout**: same trap as the `run_in_background`/Monitor guidance elsewhere in
  this skill, re-bit here specifically on daemon-launching test commands (`bun run <daemon-smoke>`).
  Redirect to a file and background it (`> file 2>&1 &`) instead of piping into `tail`.

**Seat lifecycle: a completion report is not "done": the seat's INBOX must be drained first
(burned 2026-08-10).** A seat reported complete, received a correction message that was already in
flight, and committed AGAIN after its report, landing a commit underneath the successor seat I had
already dispatched into the SAME worktree. Nothing broke (pathspec-only staging on both sides), but
it violated one-writer-at-a-time and the successor discovered foreign commits under its feet. Rule:
before pointing a successor at a checkout, either confirm the predecessor's inbox is empty (it has
answered every message you sent) or wait for its shutdown approval, and when a late commit does
land, message the successor immediately with the sha and the file list. Same incident, second rule:
any sha you cite in a shutdown or handoff message must be re-read from the branch at send time, not
remembered from the completion report.

A PreToolUse Bash lint hook used to catch the zsh/git traps below at the seat's own call, with the fix inline (see
your global instructions file); no hook enforces this now (that hook was removed 2026-09-29), so pre-warn
only these three, which fail silently or cost an amend:

- **~~The commit-trailer gate rejects `git commit -F -` with a heredoc (it cannot inspect a heredoc body)~~: STALE,
  corrected 2026-08-26/27.** The gate came to READ a heredoc body that feeds the commit's stdin, so
  `git commit -F - <<'EOF' … EOF` was accepted when the body carried the trailer and denied when it
  did not, exactly like `-m`. The old "uninspectable `-F <file>`" advisory that used to fire on
  every `-F` commit was removed as a pure false positive. What the gate still denied (before the hook was
  removed) was a bare `git commit -m` after a prior `git add` in the same chain (see the
  whole-call-dies bullet below). Writing the message to a temp file is still fine, it is just no
  longer required.
- **Avoid `git add -A` on its own merits, even when explicit pathspecs follow in the same
  chain** (one seat had to reissue with 28 bare pathspecs; no hook enforces this). Use bare
  pathspecs or pathspec commit form.
- **PR repos: the brief says "no `Claude-Session-Id` trailer".** The fleet kit's PR ledger records the session that opened each PR (`fleet who-opened <PR URL|owner/repo#N>`), so commits, PR descriptions and PR comments there carry none. The two trailer bullets below apply to repos that commit in place.
- **Hand the seat its required session trailer up front**: a missing one used to surface only
  AFTER a commit landed, forcing an amend, and it may want the SEAT's own session id rather than
  the lead's, so carry both (no hook enforces this now; get it right before commit).
- **In an in-place repo, NEVER write "no trailers needed", or any commit-attribution exemption, into a brief.**
  Trailers still apply to the main instance AND subagents alike, hook or no hook. Burned
  2026-08-27 (prxref): a dispatch said "no trailers needed, the controller handles attribution",
  the trailer gate bounced the seat's very first commit, and the seat recovered by reading a UUID off its
  scratchpad path, which is the ORCHESTRATOR's id only by luck of where the scratchpad lives. The
  orchestrator's brief was the root cause, not the hook. Give the seat the id and the canonical
  order explicitly, or tell it to use a session-signature helper.
- **The `Claude-Session-Id` you paste MUST be derived from source, never a remembered/typed UUID.**
  Get it from a helper that reads the current session id (or a session-signature skill) at dispatch time. A UUID carried
  in your head, or one that survived a compaction summary, is very likely WRONG, and the trailer's
  whole purpose is to resolve to `~/.claude/projects/<slug>/<uuid>.jsonl`, so a wrong id yields a
  dead transcript link on EVERY commit the seat makes, silently, with nothing to fail on (burned
  2026-08-06: a fabricated id rode 11+ vendor-repo commits before it was caught, unrecoverable
  short of history rewrite). Same family as the absence-claim trap: a remembered identifier is a
  claim about a value you did not just read.
- **State the seat's pinned model in the dispatch prompt.** Every dispatch that will produce a
  commit must tell the seat which model it is running, because only the dispatcher knows and every
  in-seat inference route is unreliable (`BEDROCK_MODEL` is a session-wide default and lies:
  identical across the orchestrator and every seat regardless of pin; the team config needs a team
  name the seat is not given; the scratchpad path is absent from teammate prompts). Write it as a
  literal line the seat can copy into the trailer, e.g. "you are running Sonnet 5; footer as
  `Sonnet 5 via Claude Code`". Getting this wrong is worse than omitting it: a seat pinned to `model:
  sonnet` footered its commit `Opus 4.6 via Claude Code` after resolving from `BEDROCK_MODEL`,
  producing a real, wrong, pushed commit trailer, exactly the provenance the trailer exists to
  record, misattributed and reading as authoritative.

- **Seats in isolated worktrees get compound `set -e`/`cd`/redirect one-liners refused by the bash
  guard.** Include the workaround in write-heavy briefs: write a `.sh` file to the seat's scratchpad
  and run `bash <path>` instead of a chained one-liner; it cost three seats a few minutes each before
  the tip was in the brief. **Re-burned 2026-08-21 across SIX seats in a single fan-out** (a `for`
  loop over three files, a heredoc + `cp` + `bun test` chain, `bun run typecheck 2>&1 | tail; echo
  exit:${PIPESTATUS[0]}`, `cmd | tail; printf %s $PIPESTATUS`, *every* `python3 - <<'EOF'` probe one
  seat tried, and, the tell, a plain `cat > /private/tmp/... <<EOF` that never touched the repo at
  all), each refused as "too complex to verify that it stays inside the worktree", one retry each.
  Two things the earlier wording got wrong, both now confirmed:
  - **The guard trips on multi-clause SHAPE, not on repo risk.** It is not looking for `git`, for
    `cd`, or for a path outside the worktree: a heredoc writing to `/private/tmp` was refused just
    the same. Any line with a pipe, a `;`, an `&&`, a loop, or a heredoc is a candidate. Do not
    reason about whether *your* compound line is safe; it will still be refused.

    **CORRECTED 2026-09-04: A BARE PIPE / `;` / `&&` IS *NOT* REFUSED, AND THE SENTENCE ABOVE
    COST MORE THAN THE GATE DID.** "Candidate" got read as "refused", and seats then paid a
    pre-emptive tax the gate never charged. Measured on one llm-ferry session (worktree
    `fleets-spec`, cwd = the worktree): **967 Bash calls across the main loop and 46 seats, 14
    isolation-gate refusals, and ZERO of the 14 was caused by a pipe, a `;`, or an `&&`.**
    Classified by construct: 4 runtime-computed values (`$(gh auth token …)`, `$TR`, `$TMP`,
    `$L`), 4 cross-worktree git targets (`-C`/`--git-dir`/`cd` at *another* worktree), 2 heredoc
    bodies, 2 tilde paths (`-C ~/<repo>`), 2 `@{u}` revisions. Several of those fourteen
    *contained* pipes and semicolons and were refused for the other reason, named in the refusal
    text. Two positive controls run inside that same isolated session both succeeded:
    `python3 /abs/path.py 2>&1 | tail -20` and `echo a; echo b && echo c | tail -1`. Note the
    2026-08-21 evidence above is consistent once re-read: `bun run typecheck 2>&1 | tail; echo
    exit:${PIPESTATUS[0]}` and `cmd | tail; printf %s $PIPESTATUS` were refused for the
    **variable**, not the pipe.

    The cost of the over-broad wording is real and it is paid by the seats you brief. A Task 5
    implementer reported across two rounds that "the brief's Step 2/4 commands use shell pipes,
    which the isolation gate refuses, every test run became redirect-to-`/tmp` plus a second
    Read, ~3 min across six runs", and a second seat reported the same. Its own transcript shows
    **zero gate refusals**: it never sent a piped command, because the brief told it not to. That
    is the mirror-image waste a since-retired skill named for command substitution
    ("pre-emptively avoided … which cost a few extra Write-a-file-then-run cycles that weren't
    needed"), arriving through the pipe clause instead. **So the brief boilerplate is: the gate
    refuses values it cannot resolve statically: `$VAR`, `$(...)`, `~`, `@{u}`, plus heredoc
    bodies, loops, and any git aimed outside this worktree. Send the pipeline; move it into a
    file only when it is ACTUALLY refused.** And a command-shape rule you write into a plan or a
    brief is a claim about the environment, so it runs the same ladder as any other: one control
    command settles it, and stating it wrong taxes every seat that obeys you.
  - **The remedy is three rules, not one.** (a) Create files with the **`Write` tool**, never a
    heredoc; that removes the largest class of refusals outright. (b) Run any script by path
    (`bash <path>`, `python3 <path>`) from the seat's scratchpad. (c) Split pipelines into plain
    single commands, which also kills the `$?`-after-a-pipe trap (below) for free.

  Paste all three into every worktree brief. Six seats paid it in one session for the same reason as
  always: the rule was in this skill and not in the brief. Paste it, do not point at it.

**Verify the environment claims you put in a worktree brief: a wrong one is paid by EVERY seat.**
The single most expensive line in a fan-out is a confident, false statement about the seat's runtime.
Burned 2026-08-21: five worktree seats were briefed "node_modules resolves by walking up into the main
repo." It does not: that repo installs **per workspace** (`apps/server/node_modules`,
`packages/shared/node_modules`) with only 8 unrelated packages at the root, so nothing above a
worktree two levels down under `.claude/worktrees/` ever resolves `drizzle-orm`. Four seats hit
`Cannot find package` independently and each spent about 4 minutes rediscovering and symlinking around
it (about 16 minutes total, all avoidable). Consequences worth generalizing:

- **Probe once, in the main loop, before dispatching.** One `ls <repo>/node_modules | wc -l` plus
  `ls <repo>/apps/*/node_modules -d` settles it. Never inherit an environment claim from a previous
  brief or from how a *different* repo behaved.
- **A monorepo's install layout is a per-repo fact, not a package-manager fact.** Hoisted-to-root and
  per-workspace both exist under the same tooling; the walk-up only works for the first.
- **Ship the remedy in the brief, not the diagnosis.** If the seats will need symlinks, give the exact
  `ln -s` lines and say to remove them before committing. Note the sharp edge that goes with it: a
  `.gitignore` entry of `node_modules/` (trailing slash) does NOT match a node_modules **symlink**, so
  it shows as untracked `??` and a `git add -A` anywhere would stage it: one more reason the
  explicit-pathspec rule is load-bearing.
- **Every path a brief asserts must be confirmed to exist.** The same run briefed a seat against
  a `~/<dir>/<repo>` path that does not exist; the seat burned calls proving the absence. Run
  the `ls` while writing the brief.

- **A PreToolUse DENY used to kill the WHOLE Bash call, so avoid chaining `git add && git commit`
  (no hook enforces this now).** The lint hook's session-trailer gate inspected the compound
  command and denied it *before any part ran*, so a `git add <paths> && git commit -m "..."` whose
  commit message lacked the trailer lost the `git add` too, and the seat paid a re-stage round trip
  diagnosing why nothing was staged (captured 2026-08-21 via the friction queue). Rule for seat
  briefs: **stage in one Bash call, commit in the next**, and compose the commit message with the
  trailer already in it (a session-signature helper).
- **A fetch-freshness lint rule used to warn at a seat's commit and ask for a `git fetch origin` round trip; no
  hook enforces this now.** Seats reported it as friction ("fired at commit time and required a
  fetch plus `log HEAD..origin/main` after the commit had landed"), which read like a per-commit
  tax. It was not. The verdict was FETCH_HEAD's **mtime**, read from the worktree's own gitdir AND
  the common dir with the newer winning, with a **30-minute** freshness window, a `git fetch`
  earlier in the same command satisfying it outright, and `in_tmp_or_scratch` and no-remote
  carve-outs. So it fired at most once per 30 minutes per checkout, not once per commit. Measured
  over one session (main transcript + all 28 seat transcripts): **4 fires total** across an
  SDD run with many commits, 41 min, 32 min, 83 min and 25 hours stale respectively, while every
  commit inside a fresh window was silent.
- **A seat's worktree can hold a STALE COMMITTED COPY of a path that also exists as live runtime
  data: pass absolute paths for anything a process writes at runtime.** A seat summing a journal
  directory read the worktree-relative copy (sum 88) while the exporter under test read the live
  absolute path in the main checkout (sum 112); it looked like a summing bug for three probes before
  the two-physical-files reality surfaced (captured 2026-08-21). Sparse worktrees make this worse:
  the path may be materialized, current-looking, and simply not the file the system uses. Brief line:
  "runtime data lives ONLY at `<absolute path in the main checkout>`; the copy inside your worktree is
  a stale committed snapshot, never read it, never sum it, never diff against it."

Two more environment facts, unrelated to any hook:

- **The shell's `grep` is a wrapped ugrep function that chokes on multiple filename arguments.**
  It reports "No such file or directory" against the whole joined string. Use `/usr/bin/grep` in
  a per-file loop when sweeping several files. **Compounding hazard: a space-joined `$FILES` does
  not word-split in zsh either, so `grep -E pat $FILES` passes the whole joined string as ONE arg:
  and if that grep ends in `|| echo CLEAN` (a privacy/leak scrub), you get a FALSE CLEAN over a scan
  that never ran (burned 2026-08-18). The "No such file or directory" line IS the tell. Use per-file
  args, a real array, or `${=FILES}`, and gate the scrub on the match count, never on grep's rc.**
- **`/usr/bin/cat` does not exist on this machine; it is `/bin/cat`.** Do not assume the
  `/usr/bin` grep fix generalizes to other coreutils; check with `command -v` first.

**BUT `command -v` IS THE WRONG INSTRUMENT FOR THE ugrep FACT ITSELF, AND A SEAT USED IT TO
"DISPROVE" A CORRECT BRIEF (2026-09-04, automation-audit fan-out).** The brief told the seat the
shell's `grep` execs ugrep. The seat ran `command -v ugrep`, got nothing, and reported back that
*"`ugrep` isn't installed, plain grep works and the briefing was wrong."* The briefing was right.
`ugrep` is not a standalone binary anywhere on PATH: the shell snapshot defines
`function grep { … ARGV0=ugrep "$_cc_bin" -G --ignore-files --hidden -I --exclude-dir=.git … }`,
which re-execs **the claude CLI binary itself** under `argv[0]=ugrep`. So the absence is real and
means nothing. Settle it with a control instead:

```bash
type grep            # => "a shell function from ~/.claude/shell-snapshots/snapshot-*.sh"
grep --version       # => ugrep 7.8.4 …
command grep --version   # CONTROL, must differ => grep (BSD grep, GNU compatible) 2.6.0-FreeBSD
```

`find` is shadowed the same way (`ARGV0=bfs`), and so is `rg`. **The snapshot is shared by the
main loop AND every seat**, so any seat reporting "that shell fact isn't true here" is reporting a
main-vs-seat difference that does not exist. Two rules: brief the fact as *"`grep` is a FUNCTION
execing a bundled ugrep, `command -v ugrep` is empty and that is expected, do not use it to check"*,
and treat any seat report that **disproves** a briefed environment claim as needing the same CEV
ladder as a claim that confirms it; a zero from a guessed instrument flatters the disproof, and it
travels upward as fact.

### Three `for`-loop idioms that cost a read-only audit seat ~8 min each (2026-09-04)

All three showed up in one 6-seat read-only audit fan-out, in three different seats. They are cheap
to paste into a brief and each one produces output that reads as an ANSWER rather than as a bug.

- **A `for` loop body does not inherit PATH the way a plain call does.** `curl` and `head`
  unqualified came back `command not found` inside a `for` body while the identical binaries worked
  in a non-loop call one command earlier. Use absolute paths (`/usr/bin/curl`, `/usr/bin/head`)
  inside any loop body, or hoist the work out of the loop.
- **A non-zero exit from ONE iteration frames the WHOLE compound call as an error.** `diff` in a
  `for` loop exits 1 on every difference, which is the *expected, successful* result of a
  comparison sweep, and the harness surfaces "Exit code 1", so the real output has to be read past
  the error framing. Append `|| true` to any expected-non-zero command inside a loop (`diff`,
  `grep`, `cmp`), or the seat spends minutes deciding whether its own sweep ran.
- **`ls -la $(find …)` degrades to a bare `ls -la` when the find is empty**: it lists the CWD, and
  that directory dump reads as a real result rather than as a no-match artifact. Same family as the
  refused-compound-call trap: never let an empty inner result silently change what the outer command
  is asking. Write the find to a file and test it, or use `find … -exec ls -la {} +`.

## Sequential-branch briefs and reading a seat's report (2026-08-27, prxref config pass)

Five sequential seats on ONE branch, each briefed from a plan written before any of them ran.
Two failure families, both of them the orchestrator's to own.

**Address code by SYMBOL NAME, never by line number, in any brief for a task that follows another
on the same branch.** Task 1 inserted lines; Task 2's brief then pointed at four call sites that had
moved, and the seat spent ~5 min re-locating them by symbol, which is what it should have been
given in the first place. Line numbers are correct at the instant the brief is written and wrong at
the instant the previous task commits. If a line citation is genuinely useful, name the commit it
was measured at (`reviewer.py:149 as of a2d47d7`) so the seat knows to re-derive it. The same
staleness eats a brief's asserted baseline: re-measure the test count at the tip the seat will
actually start from, or it stops to recount. A superseding "WHAT CHANGED SINCE THE BRIEF WAS
WRITTEN" block in the dispatch is the right patch when the plan cannot be rewritten; this session
used one and it worked; the line numbers were simply not in it.

**The re-burn: when a review catches a stale line pointer, the fix is a SYMBOL, never a fresher line
number; refreshing it re-arms the same trap for the next task.** This rule already existed, in this
section and again under *Writing the dispatch prompt itself*, and the friction happened anyway on
2026-09-04 (llm-ferry fleets-spec), through the one door neither wording covers: the pointer was
corrected rather than removed. A plan-review ruling read *`"~line 613" at ~L1481 → "line 627"`*, the
plan was amended exactly as ruled, and by the time Task 4's implementer reached it, after Tasks 1–3
had inserted code into the same file, `__init__` was at **line 980**. The reviewer did its job, the
amendment did what it was told, and the pointer was stale again within three tasks, because a line
number's defect is its *class*, not its value. So: a ruling that updates a line number is a ruling
that has misdiagnosed the defect. Rewrite the pointer as the symbol (`__init__` of
`LaneCatalogueFilter`), or pin it to the commit it was measured at. **The cost when the mitigation
IS in place is about one minute**: this seat's dispatch carried "grep rather than trust line
numbers" and it grepped and moved on, so the finding is not that the seats suffer, it is that a
channel already saturated with the advisory keeps producing the same defect at the AUTHORING end.
Fix it where it is written, not where it is read.

**A seat's report is TESTIMONY, not evidence, and you are the one who publishes it.** Three distinct
shapes bit in this one session:

- **A number you intend to QUOTE gets re-run by you first.** A seat reported a negative control of
  "60 failed"; the actual figure was 99 failed / 230 passed. The direction was right and the number
  was stale, and a stale number in the orchestrator's own summary reads as measured.
- **A report's prose about a mechanism it did not probe is a hypothesis.** An implementer wrote that
  a defect produced "an Approved run that reviewed nothing"; the real behaviour was an uncaught
  `ValueError` crash. Nothing in the report was a lie; the seat had simply never traced that path
  and narrated a plausible one. Read the code before repeating any characterisation of a mechanism.
- **A negative control that PASSES proves nothing until you prove it ran against the code you
  mutated.** A reviewer mutation-tested inside a COPIED tree; the copy's `.venv` symlink resolved to
  an editable install still pointing at the ORIGINAL `src/`, so a reverted line kept passing and the
  seat nearly reported a false "the test does not catch this". Brief line for any seat doing
  mutation or negative-control work: print `python -c "import <pkg>; print(<pkg>.__file__)"` and put
  that path in the report, or set `PYTHONPATH` to the copy's `src/` explicitly.

A since-removed prompt hook used to inject a compressed form of all three when a
dispatch skill was invoked, because this skill is frequently NOT the one a
session opens before fanning out. Nothing injects them now; load this skill explicitly.

**A PROBE MUST DISCRIMINATE BEFORE ITS RESULT MEANS ANYTHING.** The single most repeated shape in
this session's friction, across three seats: run the failure case and the control, and if they print
the SAME thing the probe is measuring nothing. A confidence-floor probe was built on a run with zero
findings, so the gated case and the ungated case both printed `verdict: Approved`; it had to be
rewritten twice (~10 min) before it could say anything. Write the control FIRST and require it to
differ.

**A probe that returns nothing has two explanations and only one of them is a finding.** Two seats
in the same session read a silent zero as a real result. (a) A test helper lifted OUT of pytest into
a bare `python -c` probe loses its **autouse fixtures**: a `FakeLLM` reused from
`test_orchestrator.py` quietly yielded zero findings because the file's autouse `_contract_stubs`
never ran, and ~5 min went into debugging the code under test rather than the harness. (b) An
exit-code probe run as `python -m <pkg>.<module>` against a module with **no `__main__` guard**
exits 0 having executed nothing, which looks exactly like "the fix did not take". Rule for the
brief: a probe must first prove it RAN (print a value only the real path produces) before its
result is allowed to mean anything.

**Two reviewer-brief clauses that paid for themselves the moment they were added:**

- **Say that targeted CEV probes are IN SCOPE for a reviewer.** "Do not run the test suite" reads as
  "do not run anything", and it directly conflicts with proving a finding. The reviewer ran the
  poisoned-env probes anyway and was right to; the second reviewer brief said so explicitly
  ("Targeted CEV probes and poisoned-env runs ARE in scope for you; long exploratory sweeps are
  not") and the conflict disappeared.
- **Hand a reviewer the DIFF PATH, not a single fat review package.** A 48KB package spilled `cat`
  to a persisted-output file and cost ~4 extra calls to re-read in `sed` slices. Give the base..head
  range and let the seat run its own `git diff`, or pre-split the package per file.
  **Second design point, and it fails for a different reason than spillage (2026-09-04, llm-ferry
  fleets, whole-branch final reviewer): a 195 KB diff package is simply a WORSE INDEX than the tree
  itself.** That seat's own words: *"the 195 KB code diff package turned out to be less efficient
  than reading the files directly plus targeted `rg`; I used the package only for the small wiring
  files."* So the rule is not "keep the package under some size"; a package is linear and
  unsearchable, while the checkout is `rg`-able, and the seat needs the CURRENT file to review it
  anyway. Give the range and the file list; let the package be a convenience for the two-line
  wiring files, never the intended primary read.
  **The same trap wears a second costume: a PRIOR SEAT'S ARTIFACT offered for reuse.** A brief in
  the same run said the reviewer's `/tmp/fleets-review/no_fleets_regression.mjs` was reusable "if
  still present"; it was present, and its single scenario had been superseded by a ruling that
  mandated **two** design points, so the seat correctly wrote a fresh script. Cheap here, but the
  general form is expensive: *"if still present"* reads as *"reuse this"*, and an inherited artifact
  is only as current as the ruling it was written under. If you point a seat at a predecessor's
  script, say **what it covers and what it does not**, and say explicitly that rewriting is the
  expected move when the requirement has moved; otherwise the seat's default is to bend its work
  to fit the artifact. Both halves are one rule: **a pre-baked artifact in a brief is a convenience,
  never a substitute for the source, and naming it as the input silently makes it the ceiling.**
- **Re-`cat`ing an already-persisted Bash output file persists it AGAIN instead of showing it: a
  loop, not just an inefficiency (2026-09-04, prxref, integration seat).** Bash output over ~30KB
  auto-persists to a file; `cat`ing that file back doesn't display its content, it re-triggers the
  same persist wrapper, so a seat reading several large fix-branch reports this way loops uselessly
  reading pointer text instead of content. Fix: use the **Read** tool on the persisted path, not
  `cat`; Read shows the real content and does not re-trigger the wrapper. Worth naming explicitly
  in any dispatch/merge brief where a seat will read several large (>30KB) seat outputs in sequence.

### The controller's own adjudication, and three more probe defects (2026-08-27, same session, later batch)

The frictions above were the seats'. These four are the **controller's**, found in the second half
of the same run, and the first is the most consequential thing that happened in it.

**WHEN A RULING WIDENS OR NEWLY EXPOSES AN OUTPUT PATH, AUDIT WHAT FLOWS THROUGH THAT PATH BEFORE
ACCEPTING THE CHANGE.** Whether to widen the path and what the path CARRIES are two separate
questions, and answering the first is not answering the second. The ruling: surface deduplicated
chunk-failure reasons in the PR comment on PARTIAL failures, not only on total ones. The reasoning
was sound as far as it went: `_error_run` already posted the raw reason verbatim on the total path,
so the "do not leak operator detail into a team-visible comment" objection was already conceded on
the harder path, and the partial path is the one that *looks* successful. What was never asked is
what a reason string actually contains. `OpenAICompatClient` wraps a requests exception as
`f"{model}: {cls}: {exc}"`, and a `ConnectionError`'s `str` carries `HTTPSConnectionPool(host=...)`
plus the full request URL, so a probe produced a reason holding both the operator's internal
gateway hostname and the `api_key=` embedded in the endpoint. On a public repo that is a public
credential leak, and the ruling had widened it from the rare total-failure path to the common
partial one. **The audit is one probe: construct the worst realistic value the path can carry, and
read what comes out.**

**A reviewer's severity is a hypothesis, not a verdict.** That leak reached the controller as a
**Minor** ("leak surface widened") in a re-review, and it was release-blocking. This is the mirror
image of the RIGHT call recorded below about promoting a Minor: a reviewer ranks what it can see
from inside the diff, and it does not know the repo is public or that the string is outward-facing.
**Re-rank any finding that touches an outward-facing surface yourself, and probe it before accepting
the severity that arrived with it.** A since-removed prompt hook used to carry this in both
its dispatch-boilerplate and publication-surfaces blocks, because the code you ship has publication
surfaces of its own and the publication rule previously covered only artifacts *you* author.

**A correction edits the claim in place; it is never appended.** An implementer discovered that a
handoff count it had reported as "four" was really seven, and corrected it by APPENDING a note to
the bottom of its report rather than fixing the figure where it was asserted. A top-down reader
could still act on the stale four, and the re-reviewer had to read both halves to learn which count
was live. Fix the number where it was claimed, note the correction beside it, and this binds the
controller's own ledgers exactly as it binds a seat's report.

**Three more faces of the probe-must-prove-it-ran family, which was the most repeated shape of the
whole session:**

- **A probe must prove it ran the case it CLAIMS**, not merely that it ran. A partial-failure probe
  silently produced ONE chunk instead of two, so it would have "passed" an assertion that meant
  nothing; it was caught only because the seat printed `chunk_count` next to the assertion as
  proof-of-run. Make the probe print the quantity that DEFINES the case it claims to be exercising.
- **A test must be able to reach the path its name promises.** A seat wrote
  `test_more_than_three_distinct_reasons_are_capped_and_counted` with a fixture in which 4 of 4
  chunks fail, which is a TOTAL failure, so the test never reached the PARTIAL banner's cap path at
  all. The seat caught its own dead assertion on the first run and split it into two honest tests.
  This is the discriminating-probe defect wearing a test's clothes, and it is worse than a missing
  test because a green name is counted as coverage. **Read the fixture against the branch you claim
  to cover, never against the test name.**
- **A monkeypatch is process-wide, so one probe process gets one patched state.** Patching
  `orchestrator.reviewer.review_chunk` mutated the shared `prxref.reviewer` MODULE OBJECT, so a
  later `from prxref.reviewer import review_chunk` elsewhere in the SAME probe process silently
  received the stub and returned `''` for eight cases. It read as a real finding and was a harness
  artifact. Split any probe batch that patches something into one process per patched state, and
  print the identity of what is actually being called.

**Two more that the dispatch prompt has to carry, because the ruleset that owns them never
loads.** Both are already written down elsewhere and both kept biting anyway:

- **"Read the definition, never guess a call shape" belongs in the BRIEF, not only in the
  plan-authoring ruleset.** It bit THREE separate seats in this one session, and none of them
  invoked a plan-authoring skill, so the rule that covers it never loaded for any of them. Same
  dataclass three times (`PRData(url=...)`, `PRData(ref=..., state=...)`,
  `FileDiff(added=..., removed=...)`), plus `review_chunk`'s positional-vs-keyword ordering. The
  failure never arrives as a readable `TypeError`: a wrong field crashed inside `get_pr` and routed
  the run into the error path with `chunk_count=0`, which a seat spent a round trip reading as a
  real defect in the code under test. **A rule that lives only in a ruleset a seat will not open is
  not a rule the seat has.**
- **An example in DOCUMENTATION is a mechanism claim that ships.** A docs seat wrote a `deploy.md`
  example from the brief's framing rather than from a trace, then had to correct it: the exit-0 path
  for a total LLM failure prints `verdict: Error`, not `review failed:`. This is the "prose about an
  unprobed mechanism is a hypothesis" rule pointed at a docs task, where it is worse, because the
  hypothesis is published as an instruction and a reader will follow it.

**Resuming a READ-ONLY seat that died on a transport error, a recovery that worked.** A reviewer's
run was cut off mid-response at "Now I'll write the review", with every probe already run. There
were no partial edits to inspect (it was read-only, tree clean), but its **context still held the
entire analysis**, which is the expensive artifact. The `SendMessage` resume carried four things and
it delivered a complete review without re-investigating:

1. **Name the TRANSPORT error.** Otherwise the seat reads the interruption as its own failure and
   defensively starts over.
2. **"Do NOT redo the investigation."** Explicitly: do not re-run probes, do not re-read the diff,
   do not re-verify what you established.
3. **Report what you already checked on its behalf** (no partial file was written; the worktree is
   clean at `<sha>`), so it does not spend a turn re-establishing that.
4. **"Mark anything you cannot confirm as ⚠️ *cannot verify* rather than filling the gap with
   something plausible."** This is the load-bearing clause. A seat writing a report from memory will
   otherwise smooth over exactly the part that was unfinished when the connection dropped, and, as
   the resume message put it, *a gap you name costs me one targeted follow-up; a gap you paper over
   costs me a wrong merge.*

### Three orchestrator calls that were RIGHT, precedent, not friction (2026-08-27)

A retro enumerates what went wrong, which quietly biases the record toward "everything the
orchestrator did was a mistake." These three were judgment calls against a default; they cost real
time, and they were correct. Recorded so a later session does not "fix" them back:

- **Correct a source spec's mechanism claim BEFORE implementing from it, even though the spec is the
  authority you were handed.** The spec's §1.1 asserted a silent-success failure; reading the code
  showed partial coverage was already counted and reported, and the actual defect was a cryptic
  *reason* string. Implementing the spec as written would have rebuilt accounting that already
  existed and left the real defect. A spec is an input to be verified, not a warrant, and this is
  the same rule as the mechanism-claim rule, applied in the reading direction rather than the writing one.
- **Refuse to parallelise tasks that share one branch, even when the corpus's standing preference is
  to fan out as widely as the work parallelizes.** Five tasks, one branch, one git index, and a real
  chain: code defines the config keys, a docs task documents them, a test task asserts the docs match
  the defaults. A docs seat dispatched early would have documented the SPEC rather than the CODE. The
  fan-out preference is bounded by independent WRITE TARGETS; when the cost of being wrong is
  wall-clock and the cost of being right is correctness, take the wall-clock.
- **Promote a reviewer's "Minor" to load-bearing when a doc is about to assert the contract it
  violates.** A bare `ValueError` exiting 0 was filed Minor and was pre-existing, but the next task
  was about to write the exit-code contract into the README. Severity is not a property of the finding
  alone; it is a property of the finding times what you are about to publish about it. Ask of every
  parked Minor: *does anything downstream in this run make a claim this contradicts?*

## Dispatch-prompt boilerplate that prevents re-burns

- **Quote plan/spec contract lines VERBATIM in dispatches: a controller paraphrase becomes the
  spec and silently narrows it (burned 2026-07-20).** The plan said `bin` → `dist/*.js` after
  listing four CLI entrypoints (multi-bin intent); the dispatch paraphrased it as "repoint bin at
  the built dist entry (your choice)" and the implementer reasonably shipped ONE bin, costing a
  later fix round (bin exposure + README rework) that the plan's own words would have prevented.
  When adding controller context that overlaps the brief, lift the plan's exact sentence for any
  contract-bearing line; save the paraphrasing for scene-setting, never for requirements. The
  per-task reviewer checks against the BRIEF, so a dispatch-narrowed requirement passes review;
  the drift only surfaces tasks later, at integration.
- **Scope ASSERTIONS in a dispatch get echoed back as seat CONCLUSIONS; phrase uncertain scope as
  a question, not a fact.** A research seat told ".mcp.json is out of W1 scope (waves are W3)"
  dutifully repeated that framing in its findings even though its own evidence showed the entry
  would dangle (2026-07-20, an infra research seat; the orchestrator's framing was wrong and only the
  seat's underlying facts caught it). Seats don't push back on the dispatcher's scope claims; they
  inherit them. For any scope line you haven't verified, write "document what's here; scope call is
  mine" instead of asserting the call, and treat a seat's scope echo as YOUR claim, not evidence.
- **Enumerate the intel you ALREADY HOLD in every research dispatch: a seat can't know what the
  orchestrator has in hand and will happily re-derive it.** A web-research seat burned a chunk of its
  budget hunting a person's public profile the orchestrator had already pulled live the prior
  evening, then reported it unfindable (2026-07-11, a research seat). One prompt line fixes it:
  "Already in hand, do NOT re-research: <fact list / profile summaries>. Spend your budget only on
  <the actual gaps>." Cheap insurance on every fan-out; also prevents the seat's weaker "not found"
  conclusion from contradicting stronger intel you already verified.
- **`isolation: "worktree"` worktree-izes the repo of the PERSISTENT BASH SHELL's current cwd, not
  the session's primary directory and not the repo the prompt targets.** Burned twice on 2026-07-10:
  (1) a service-repo seat got a home-repo worktree (session cwd was the home repo); (2) hours later a
  HOME-repo seat got a service-repo worktree because the orchestrator's shared shell had been left
  `cd`'d into the service checkout by earlier merge commands; the drifting shell cwd is the actual
  input. The seat's Write/Edit are then hard-pinned to the wrong worktree and every target path is
  refused (one seat correctly refused to bypass the guardrail and returned design-only). Two
  defenses, pick one per dispatch: (a) immediately before an `isolation: "worktree"` dispatch, run a
  no-op Bash `cd <target-repo> && pwd` so the provisioner sees the right repo; or (b) omit
  `isolation` and instruct the seat to `git -C <target-repo> worktree add .claude/worktrees/<name>
  -b <branch> main` itself, expecting its Write/Edit to be unusable outside the pinned cwd
  (heredocs/python writes with byte-for-byte verification are the workaround).
- **`isolation:"worktree"` pins to the ORCHESTRATOR's cwd repo, not the repo named in the prompt (burned 2026-08-07, two seats, ~28 min).** The Agent tool has no `cwd` param, so a worktree seat dispatched to edit repo B while the orchestrator's cwd is repo A gets a sandbox pinned to A; it cannot reach B (`cd`/`git -C` outside the pin are BLOCKED; `EnterWorktree` refuses with "spawn an Agent with cwd set to it"). TWO fixes, use both: (1) **`cd <target-repo>` in the orchestrator BEFORE the dispatch** so the pin lands on the right repo; and (2) **arm every cross-repo worktree dispatch with the recovery recipe** so the seat can self-rescue: `git --git-dir=<target>/.git --work-tree=<target> worktree add <target>/.claude/worktrees/<name> -b <name> main`, then operate at absolute paths under that worktree (`git -C <that-path> …`). The `--git-dir`/`--work-tree` flags are NOT blocked even though `-C`/`cd` are. (STALE 2026-09-30: this used to be "enforced as a warn by a dispatch-prompt lint hook", but that hook was removed 2026-08-18 and nothing checks it any more. Re-burned 2026-09-30. The preferred form is now: omit `isolation`, and make the seat's step 0 `git -C <repo> worktree add …`. See `writing-seat-briefs`, "Worktree traps".)
- **CORRECTION, verified 2026-09-04: the claim above does not generalize to reading a SIBLING
  worktree of the same repo from an already-isolated session.** The bullet above was written for
  self-rescue from a WRONGLY-PINNED `isolation:"worktree"` sandbox (creating a NEW worktree with a
  redirect). A different, more common case is a running seat needing a read-only look at an
  UNRELATED sibling worktree of its own repo (e.g. another branch's in-progress edits), and for
  that case, `--git-dir`/`--work-tree` IS blocked too; tested three ways in one session, all refused
  with the refusal explicitly naming the flag or the redirect: `git --git-dir=<sibling>/.git
  --work-tree=<sibling> status --short`, `git -C <sibling> ...`, and `cd <sibling> && git ...`;
  every redirect shape failed identically (llm-ferry fleets-spec, one main-orchestrator attempt and
  two from a dispatched seat). Whether the gate hardened since the 2026-08-07 incident this bullet
  documents, or was always narrower in scope than "NOT blocked" states, is unresolved; treat as a
  hypothesis, not a diagnosis; the self-rescue `worktree add` case above may still work as described.
  **What DOES work for read-only cross-worktree inspection:** `git show <ref>:<path>` run AMBIENTLY
  (no `-C`, no `--git-dir`, no redirect at all; it resolves against the CURRENT worktree's own
  shared object database) for anything already committed on a branch, plus a plain `Read` of the
  sibling's live file for anything uncommitted. Confirmed working in the same session:
  `git show main:README.md` and `git log --oneline -3 main`, both run with no flags pointing outside
  the session's own worktree.
- **A worktree seat's own Bash cwd can reset to the main checkout BETWEEN calls, not just at
  dispatch.** A seat working in `.claude/worktrees/<name>` reported its cwd repeatedly snapping
  back to the main checkout after almost every tool call ("Shell cwd was reset to ..."), so every
  command needed an explicit `cd <worktree> &&` prefix instead of relying on persistence. This is
  the mirror image of the cwd-drift trap above (there, the ORCHESTRATOR's cwd drifts into a
  worktree; here, the SEAT's own cwd drifts back OUT of one), same underlying instability,
  opposite direction. Tell worktree-seat dispatches up front: use `git -C <worktree>` for every git
  command and prefix other commands with an explicit `cd <worktree> &&`, never assume cwd persists
  across calls.
- **The harness can SANDBOX a seat's Edit/Write to its own provisioned worktree dir, and that dir
  may be a worktree of the WRONG (outer/wrapper) repo.** A 2026-07-11 seat given work in one repo got
  an Edit tool pinned to `…/.claude/worktrees/agent-<id>` belonging to an outer wrapper repo; edits
  to the target repo's path were refused. Working fix (tell seats up front): create the TARGET
  repo's worktree INSIDE the sandboxed dir (`git -C <target-repo> worktree add <sandbox>/<repo-name>
  -b <branch> main`) and work there. Companion trap: that inner worktree may be a FULL checkout:
  running the standing "sparse-checkout add <path>" advice on a full checkout ENABLES sparse mode
  and strips everything else; check `git sparse-checkout list` / whether the path already exists
  before running it.
- **Worktrees have no `node_modules`, and "just run `bun install` there" is the WRONG default.**
  This bullet used to say exactly that, and that stale advice is what produced the false brief line
  ("node_modules resolves by walking up") that six seats paid for on 2026-08-21; see the
  verify-your-environment-claims section below for the full incident. Corrected guidance:
  - `bun install` inside a worktree can produce a `bun.lock` diff the seat then has to notice and
    unstage. **Symlink the main checkout's installs instead**, and delete the links before
    committing. Give the exact `ln -s` lines in the brief.
  - **Symlink WHICH directory is a per-repo fact you must probe first** (`ls <repo>/node_modules |
    wc -l`, `ls -d <repo>/apps/*/node_modules`). Per-workspace repos need a link per workspace; a
    root link alone resolves nothing.
  - **`tsc: command not found` misnames its own cause**: it means the walk-up found no
    `node_modules`, not that TypeScript is missing. Tell seats that mapping outright, or they debug
    the wrong thing (burned again 2026-08-21).
  - Still true: verify a failure is pre-existing (stash & re-run on base) before blaming the edit.
- **`isolation: "worktree"` can provision from a STALE ref, even one predating a merge you
  pushed minutes earlier** (burned 2× on 2026-07-10: both Track-3.3 seats got bases missing the
  just-merged Track-3.2 work; one needed a mid-task rebase + conflict round, the other had to
  `git show main:` its reference files). Every worktree dispatch prompt must include: "compare
  your base to main (`git merge-base HEAD main` vs `git rev-parse main`) and `git rebase main`
  FIRST if stale"; catching it at dispatch is one command; catching it at merge is a re-test round.
- **The seat's computed count is authoritative; never bake the orchestrator's predicted
  count into a deploy/verify command.** Two corrections in one day (2026-07-10): orchestrator
  arithmetic said 43 and 47/54; seats computing from code said 42 and 48/55, right both times.
  Phrase dispatches as "compute the expected count programmatically and report it; that number
  drives deploy verification," then use theirs.
- **Retirement sends often bounce: seats auto-exit after idle/limit cycles.** A failed
  `shutdown_request` ("No agent named X is reachable") means it's already gone; that IS the
  retired state. Don't retry or chase it. **And a late-arriving `idle_notification` does not
  reverse that verdict**: idle notices can deliver in a batch long after the seat retired
  (2026-07-16: a seat idled at 12:23, bounced a send as unreachable at 12:47, and its idle
  notice rendered at 12:56, reading like a resurrection). Unreachable stays authoritative;
  judge the seat by its artifacts on disk, not by notification order.
- **Ban git WRITES, not git.** "Run NO git commands at all" is the wrong wording and it gets
  violated by the discipline you want: two separate seats in one fan-out ran `git status` and
  `git diff --stat`, both while confirming they had not touched files outside their scope
  (2026-08-01). Write it as "no git writes (add, commit, push, checkout, stash, rebase); read-only
  git is fine", so a seat can verify its own blast radius without breaking the rule.
- **Hand a seat a house pattern with a precondition check attached.** "Follow the shape the sibling
  files use" assumes the seat's own subject has the structure that shape was designed around. A seat
  told to adopt a single-root-class stylesheet convention measured its own DOM, found the feature
  paints into three disjoint subtrees, and stopped to ask rather than declaring the block three times
  to satisfy a shape built for a different structure (2026-08-01). Say "check the precondition first,
  and stop if it does not hold", so the seat cannot cargo-cult the convention onto a subject that
  will not carry it.
- **A schema question must not become a data read.** A seat chasing one field's format ran a
  repo-wide grep with `--include='*.json'` and swept straight into a decrypted directory of personal data
  (2026-08-01). Any dispatch whose question is "what shape is this field" names the data
  directories to exclude by default and points the seat at the type definitions instead.
- **Capture-first test runs, not a pipe-then-`$?`.** State the pattern explicitly in every dispatch
  whose acceptance check gates on an exit code: `cmd > /tmp/x.out 2>&1; rc=$?`, then gate on `$rc`,
  never `$?` after a pipe, which reports the LAST command's status. A seat ran `bun run typecheck
  2>&1 | tail -10; echo "EXIT=$?"`, which reported `tail`'s exit code (always 0), not the
  compiler's, so a red typecheck printed green; a Bash lint hook in that repo caught it and
  forced a re-run, but a seat in a repo without that hook would have honestly reported success on a
  real failure. Pair with the rest of the every-dispatch boilerplate: pathspec-only commits,
  session-id trailer, "do NOT push", plain-prose final message never starting with `{`, every
  dispatch, every time.
- **A seat writing a STANDALONE local HTML file tends to emit an Artifact-style FRAGMENT**: no
  `<!doctype html>`/`<html>`/`<head>`/`<body>`, starting straight at `<title>` (the Artifact tool's
  wrap-at-publish habit leaking into a plain file → quirks mode + missing charset), even when the
  spec says "full standalone document," and its own tag-balance self-checks won't catch it (burned
  2026-07-20, an HTML builder seat). Dispatch prompts for HTML-file deliverables must demand the skeleton
  AND the orchestrator verifies `head -1 <file>` is `<!doctype html>` before browser verification.
- **Order seat steps so the destructive step is last, or make the operation additive.** A seat
  prompt that says "delete X, then recreate X with the new content" leaves nothing if the user
  interrupts, the seat dies, or an API call fails between the two steps. On a live email
  thread that means no draft at all, and the interrupted state is indistinguishable from a
  completed one without a manual check. Two fixes: prefer an in-place update tool when one exists,
  so there is no window at all; when delete-then-recreate is unavoidable because the update path
  lacks a needed flag, write the new artifact FIRST, verify it, and only then delete the old one.
  Related: after any killed or interrupted seat, reconstruct actual state by observation before
  continuing, because a seat's last reported line tells you what it was about to do, not what it
  finished. Real case 2026-08-01: two seats were killed mid-run; one had written a body file but
  not touched the mailbox, the other had deleted nothing, and both times recovery required checking the
  live drafts list rather than reading the seat's final message.
- **Never `TaskOutput`-poll a still-running local agent: a blocked wait that times out dumps the
  raw subagent JSONL transcript tail (~10k tokens of noise) into your context** (burned 2026-07-11,
  Track 3.4 seat 2), the exact file the launch result warns never to read. Agents notify on
  completion; to check liveness, `stat` the newest mtime of the agent's transcript/output file
  instead of blocking on TaskOutput.
- **A seat that must inventory your secrets file (or any secrets file) gets the METHOD dictated in the
  dispatch prompt, not just the goal:** key NAMES via `grep -o '^export [A-Z_]*'`, existence via
  the no-colon `${VAR+DEFINED}` probe, and an explicit FORBID on viewing raw file regions
  (`sed -n`/`cat` ranges), even "with redaction." A 2026-07-11 scout's quotes-only redaction regex
  let two unquoted AWS secrets print plaintext into its transcript; "never print secret values"
  alone did not prevent it; the sanctioned method must be spelled out.
- **Fixing a file inside a seat's worktree from the MAIN loop injects that worktree's entire
  CLAUDE.md into your context (once per worktree path prefix, ~15k tokens each in a large repo).**
  For small post-report fixes, prefer: fix after merge in your own single worktree, or SendMessage
  the seat to fix it on its branch; only edit in-place in a seat worktree when the fix must land
  on that branch before merge and the seat is gone.
- **Never author a large artifact in the main instance's context and THEN dispatch it; decide the seat FIRST.** A since-removed guard hook used to cap main-instance writes by lines-per-edit and by distinct files per session (the hook is gone; the cost argument below still holds). A 565-line spec composed inline was blocked and had to be re-transmitted verbatim inside the writer seat's prompt, paying for the entire artifact twice in tokens plus a round trip (burned 2026-07-31). The tell is available before you start: if the deliverable is a spec, a report, a doc, or anything with sections, it will exceed the cap. Dispatch a writer seat with the OUTLINE and the contract (sections, hard length cap, acceptance check) and let it compose, or, when the exact prose genuinely must be yours, write it to a scratchpad file in chunks and have the seat assemble from that path rather than from the prompt. The distinct-file half means batching related small writes (a set of memories plus its index line) into ONE seat instead of discovering the cap partway through. Same failure again at the cap measured this session, 600 lines: a 1385-line plan hit it mid-flow and cost a full extra dispatch round-trip plus re-emitting the whole document through a scribe seat's prompt. Estimate the line count BEFORE the first Write; if it's anywhere near the cap, dispatch a writer from the start rather than discovering the limit partway through.
- **When the user states a GOAL, verify the goal, not the mechanism you decomposed it into.** A
  user asked that every card in a grid be the same height, and reserved space for a new field was
  the chosen mechanism. The seat reserved it correctly and reported its slot uniform at 18px, which
  was true and was not the requirement. Measuring the whole-card histogram showed two further
  causes, one of which had made the grid ragged all along. A seat answers the question it was
  asked; only the orchestrator holds the original goal, so only the orchestrator can catch a
  correct answer to the wrong question.
- **Name the pre-existing fields a new field collides with, duplicates, or correlates with.** Two
  seats in one fan-out each paid a live-data detour for the same missing sentence. One was deriving
  a field onto a type that ALREADY carried a same-named field fed from a different upstream, and had
  to grep source and pull live records just to establish whether its new field was needed at all.
  The other had to prove that its new field and a differently-named existing one represent the same
  value in today's data, which the spec knew and did not say. The orchestrator holds the schema
  history; the seat has to rediscover it from zero every time. One contract line buys the whole
  detour back: "`Item.archived` already exists and comes from X, you are adding Y from Z" or
  "these two already correlate in current data, do not re-derive that".
- **State data-handling prohibitions inside the task, next to the data, because the dump-to-a-file
  reflex fires before any standing rule is consulted.** A seat drafting outbound replies wrote full
  decrypted conversation text to a scratchpad file so it could review its own slice, then caught
  itself against a standing rule not to copy thread text outside the outbox, and cleaned up. When a task
  hands a seat a large blob of sensitive content and asks it to reason over slices, writing a
  working copy is the natural move, not a lapse. Name the ban in the prompt AND name the sanctioned
  alternative (read in place, keep the slice in context, persist only the derived field). Same
  lesson as the secrets-file method rule above: a bare prohibition does not displace the habit, a
  stated method does.
- **A worked example in the prompt IS a rule, so check it against the prompt's own hard rules, and
  scope any style-verification command to new content.** A task that banned a punctuation mark
  everywhere shipped a literal worked example containing that exact mark, and its literal
  verification command (grep the whole target file) could never come back clean because the files
  already held many pre-existing instances the same task forbade touching. The seat is then holding
  three instructions that cannot all be satisfied and has to guess which one wins, and the guess is
  where the fix rounds come from. Write examples in the style the rule demands, and point style
  checks at the diff (`git diff -U0 <file> | grep '^+'`) rather than at the file whenever
  pre-existing content is explicitly off-limits. Name the base commit too, and do not move it
  mid-flight: a seat scanning its own added lines diffs against HEAD by default, and the moment the
  lead commits that seat's in-progress files, HEAD moves and the diff stops covering anything
  already committed, so the same scan can report a clean looking 8 added lines for a file the seat
  had just added 60 lines to, with nothing erroring. Two fixes: name the base commit in the dispatch
  ("diff against the commit that preceded your work, not HEAD"), and do not commit a seat's files
  while it is still working; if you must, tell it, because its next verification pass is now
  measuring the wrong interval.
- **Say whether an example is the whole shape, and replace every "use your judgment" with a stated
  rule or an explicit stop-and-ask.** A brief illustrated a privacy-redaction pattern with an
  inbound message; the seat found the same pattern occurring outbound too, which the brief's wording
  did not cover, and had to decide unilaterally whether that counted. The same brief left "what to
  do about stale outreach that predates a newer need" to seat judgment, so the answer became a
  property of which seat drew the task. Examples get read as definitions. Once a pattern is known to
  occur in both directions, widen the wording rather than trusting the seat to generalize from one
  case.
- **Spell out any wait as a backgrounded run plus a poll loop; a foreground `sleep` is blocked by
  the harness.** A seat needing a multi-minute pause had its plain `sleep` refused and restructured
  the wait mid-task into a `run_in_background` command plus an `until`-loop monitor watching a log
  marker. Cheap to pre-empt: whenever a dispatch contains a wait step (rate-limit pacing, a build, a
  settling delay after a reload), write the shape into the prompt instead of letting the seat
  discover the block.
- **Shape an acceptance probe from the corpus's MANDATED behavior pattern, not a convenient
  variant, and make the discriminating shape the probe's default.** A 2026-08-02 probe was
  told to put its `### FRICTION` block in turn text, the one shape the code under test
  actually supported, and it passed while every real seat (which reports via SendMessage per
  this corpus) failed silently. Test the shape most likely to fail, not the shape easiest to
  write.
- **File STATE asserted in a dispatch prompt is a hypothesis, not a fact; re-diff or re-read
  it THIS turn before handing it to a seat.** "settings.json carries foreign hunks" was
  asserted from a stale pre-compaction observation on 2026-08-02, and the seat burned time
  double-checking a claim that was never true. Same family as re-checking a remembered file location
  before relying on it.
- **Brief against current HEAD, not the state you last read, and tell the seat the code wins
  (2026-08-10).** Re-reading before dispatch is prevention, not a guarantee: a round-2 brief
  asserted a guard condition that an intervening commit had already changed, and the seat caught
  it only because it defaulted to reading current source over trusting the premise. Make that
  default explicit rather than hoping the seat supplies it: "if the code disagrees with this
  brief, the code wins; tell me what changed instead of implementing the brief as written."
- **When a brief orders a fix to a PRE-EXISTING defect, say so explicitly.** A seat that
  discovers the defect itself in the original file will otherwise stop mid-task to establish
  whether it introduced it before it can fix it.
- **Never ask a probe seat to echo environment or secret VALUES back through the mailbox.** A
  2026-08-01 probe pasted a client secret into a teammate message because the prompt
  over-broadly asked for env values; ask for names, lengths, and masked prefixes only (a
  masked-secret pattern).

- **When you override a brief, amend the brief file; do not just carry the correction in the
  dispatch message.** Real cost, 2026-08-05: a brief shipped a code snippet containing a genuine
  security hole, the dispatch said the opposite, and the reviewer spent a full read of three
  source files working out which governed; the implementer had already done the same. Amending
  the brief file, and the plan it was extracted from, costs one edit and removes the ambiguity for
  everyone downstream.
- **A brief that predicts a test count against untouched code produces hollow tests.** One brief
  specified three test cases that all passed against code nobody had changed yet. Meeting a real
  no-hollow-tests bar meant the seat building a test double from scratch that the brief never
  budgeted for. If the plan's tests pass before the implementation exists, the plan has specified
  nothing.
- **Mutation testing is cheap and converts a report from claim to evidence.** A reviewer ran eight
  mutants in two batched driver scripts in under a minute; the technique that made it fast was
  holding a pristine in-memory copy of the file and restoring from that, rather than eight `git
  checkout` round trips, which also avoids a window where the tree is dirty across a tool
  boundary. Require implementers to mutate each behavior they add and confirm the test fails;
  require reviewers to reproduce the claim rather than accept it.
- **Name `git grep -n <sha> -- <path>` for reviewers.** Reviewers reading historical state with
  `git show <sha>:<path>` (needed when other seats share the tree) lose line numbers and context;
  `git grep -n <sha>` restores both.
- **Name the two Read offsets for any file over ~700 lines you hand a seat to read or edit-by-anchor.** Read truncation is announced only AFTER the call returns, so a seat's first Edit anchors against a heading that is real but not adjacent to the target and fails clean (or, worse, matches a repeated heading and inserts in the wrong place). Three seats across two sessions hit this on 2026-08-06 (an 833-line and an 821-line skill, a 1420-line hook). The seat-side lesson is under "Five brief defects"; the dispatch-side fix is one line: "Read it in two calls, offset 1 then offset near <target>", because the seat cannot know the file is long until it is too late.
- **Anchor brief instructions by HEADING or a quoted opening phrase, never by a line range.** Line numbers you cite drift the moment the seat makes its first edit, so every later region in a multi-edit brief has to be re-located by content (2026-08-06, the skill-collapse fan-out spent this on every region after the first). Quote the section heading or the first few words of the target text; those survive edits, line numbers do not.
- **Anchor instructions to CALL SITES, not definitions, when a landmark could be either.** A task card said to add a startup call "next to the existing manifest-drift check", the drift-check function's *definition* sat near the top of the file and its *call site* sat near the bottom, right before `server.connect(...)`; only the call site was correct. "Next to X" is ambiguous whenever X has both a definition and a call site, say which one: "next to the `foo()` call site (near `server.connect`), not its definition."

## Workflow runs (the other background primitive)

- **Ack at consumption, in the same command:** `python3 -c 'parse…' && touch <rundir>/.processed`.
  Doing the ack "later" reliably means never; a watchdog script can backstop it by flagging unacked
  or stale runs.
- First `TaskOutput` wait after launching a workflow: SHORT timeout (~150-180s) to force the
  liveness check (newest jsonl mtime in the run dir); escalate only once progress is confirmed.

## Documentation/spec-writing seat patterns (proven shape: 49 seats, 0 errors, 2026-07-20)

One spec corpus established the working pipeline for code-derived doc fan-outs:
**draft (sonnet, writes ONE new file) → adversarial verify (sonnet, findings schema
`{verdict, findings:[{claim, reality, severity, fix_hint}]}`) → conditional fix (sonnet)**, batched 4-5 in flight, plus one opus completeness critic over the finished corpus (it found
4 whole subsystems the planner missed, always run it) and one opus capstone/index seat at the end.
Dispatch-prompt rules that prevent the observed burns:

- **Ban raw line-number citations; require path + symbol name instead.** Drafters cite
  `file.ts:123` and the number is stale by verify time (or was wrong at draft time), a meaningful
  share of verify findings were pure citation-drift noise (`.gitignore:9` vs `:12`), burning fix
  cycles on non-substance. `path` or `path + function/const name` stays true across edits.
- **State length limits as HARD caps, not targets.** "120-300 lines" produced 370-line specs; seats
  treat a target as advisory and siblings' overruns normalize each other's.
- **A whole-artifact cap makes a seat write first and measure last (2026-08-04, 250,826 tokens on a
  250-line spec).** A dispatch said "cap 250 lines"; the seat drafted for content, then paid four
  trim passes to get under it. Give a PER-SECTION line budget that sums to the cap, so length is a
  drafting constraint, not a cleanup phase. Also tell the seat: reflowing prose inside a wrapped
  paragraph does not change `wc -l`, only deleting or merging whole lines does. Two of the four
  trim passes reflowed without moving the count at all.
- **A CHARACTER/byte ceiling (an MCP tool-description cap, a 1100-char limit) is the same
  write-first-measure-last failure with a harsher edge: char counts cannot be eyeballed at all, and
  anchor-dense text, N required substrings plus load-bearing footguns, leaves so little slack that
  each cut removes less than you estimate, so eyeballing LOOPS.** 2026-08-19, a cdp-toolkit
  description-rewrite seat paid four trim-and-remeasure cycles on one `wait_for_download` blurb, and a
  sibling trimmed two more 2-8 chars under the cap the same way. Tell any seat writing to a hard
  char/byte cap to MEASURE after the FIRST draft with a real length check (`node -e 'console.log(s
  .length)'`, or `wc -m`/`wc -c` over the exact string in a file) and trim to target in one pass;
  never eyeball, and never trust a re-measure done by hand.
- **End every writer prompt with a self-audit line** ("before finishing: confirm every file you
  read was inside the allowed roots; remove citations to anything outside"). A seat that strayed
  outside its read scope caught and scrubbed itself because of exactly this instruction.
- **Concurrent writers to DISTINCT NEW files in a shared checkout are race-free**, the
  one-writer-at-a-time rule exists for index/commit contention, so "no git, one new file each,
  ignore other sessions' dirty files" lets a doc fan-out run parallel on the main checkout even in
  git-crypt repos where agent worktrees break.

## Writing the dispatch prompt itself (2026-08-01, eleven-seat session)

Eleven seats ran in one session; on review, every expensive mistake sat in the dispatch prompt,
not in the seat that carried it out. The rules below are pinned to what each one actually cost,
including two seats resumed after they had already gone idle (see the last rule, its own lesson).

- **Never assert an unverified premise as settled fact; frame it as a check with a stop
  condition.** A dispatch said "find the GetProfile operation in the client's query manager and
  re-execute it," when whether that operation was even mounted on the current route had never been
  confirmed. It was not mounted. The seat spent roughly 8 of its 23 calls proving absence, across
  three rounds of drilling, before it could stop. The prompt should have read: "check whether
  GetProfile is mounted on this route FIRST, and if it is not, stop and tell me before spending
  further calls." Write the stop condition so it can fire on call one, not after an exhaustive
  sweep.
- **"Verified, do not re-derive" is itself a claim, and it inherits the weakness of HOW it was
  verified. Say which.** A dispatch handed a builder seat a payload contract marked "established
  empirically, do not re-derive." It was wrong on two points that changed the design, because the
  research seat behind it had read the shipped binary's SCHEMAS rather than observing one live
  event: a field the schema types as a string arrives as an EMPTY STRING rather than absent, and a
  path field is populated but DANGLES. The builder designed its filter from the contract, shipped
  it, and only caught both while watching real events (2026-08-01, SubagentStop capture hook). A
  schema tells you what a field IS; only a live event tells you what it CONTAINS in the boring
  cases. So label the provenance in the prompt, "confirmed by reading the schema, so probe one real
  event before you depend on the value shapes" versus "confirmed by observing live traffic," and
  when a seat is about to build a FILTER or a branch on those values, make probing one real event
  step zero. Corollary the same seat earned: verify a behavioral fix against the REAL END STATE, not
  against the selftest, since a suite built from four sample rows agrees with whatever assumption
  produced the samples.
  Provenance must also name the SEAT TYPE the evidence used: SubagentStop facts proven on
  unnamed seats do not transfer to named teammates (2026-08-01: a spec shipped "proven live
  for named teammates" off unnamed-seat evidence and a live measurement falsified it the
  same day).
- **Hand a seat its own session id, or the resolution method, in the dispatch.** A commit hook
  that demands a session trailer may want the seat's own id rather than the lead's. Without it,
  seats improvise: one listed transcripts by mtime and grepped for its own brief filename to work
  out which one was its own. The reliable method: grep `~/.claude/teams/*/config.json` for the
  seat's own agentId, read that entry's leadSessionId, and cross-check against the trailer on a
  recent commit on the same branch.
- **A document that describes a lint must be checked by that lint.** A seat doing a punctuation
  sweep twice wrote the very characters it was removing into its own commit message and report
  while describing the pattern. Prose about a ban tends to contain the banned thing. Run the
  check before each write, not only over the code.
- **Scope the enumeration to the acceptance criterion, not to a pre-guessed file list.** A sweep
  step named `src/*` and `*.md` while the acceptance was repo-wide zero; those are different sets,
  and an unrestricted `git grep -- .` up front found 32 more hits in `.github`, `scripts`, and
  `test`. When a brief pre-scopes a list, treat the list as a hint and re-enumerate against the
  real criterion.
- **Name the repo-local skill explicitly in the prompt; seats cannot discover it either.** Two
  browser seats worked in a repo shipping `.ai/skills/<task-skill>/SKILL.md`, which owned the
  exact task and carried its own ban-avoidance pacing rules. Neither seat knew it existed, because
  repo-local skills do not appear in the harness skills list and the dispatch never pointed at one.
  One seat said plainly it would have been strictly cheaper to read it than to probe live. Before
  dispatching into any repo, `ls` its `.ai/skills/` and name the relevant `SKILL.md` path in the
  prompt.
- **State style and format constraints BEFORE the first write, not as an acceptance check
  afterward.** A seat authoring a command mirrored the em-dash-heavy style of the documents it was
  reading from, then needed roughly 24 fix-up edits to strip them, because the no-dash rule
  appeared only in the acceptance section. A constraint checked after the fact costs a whole edit
  pass; the same constraint stated up front costs nothing.
- **An acceptance check you hand a seat must count the same UNIT the deliverable uses: `grep -c`
  counts LINES, not occurrences.** Burned 2026-08-02: a writer seat was told to verify its HTML with
  `grep -c 'MUST VERIFY'` and expect 3, but all three tags sat on ONE table row, so the correct file
  reported 2 and the seat's good work looked broken until the orchestrator re-counted with
  `grep -o 'MUST VERIFY' | wc -l`. The trap is documented for auditing and still gets authored into
  briefs. Rule: in any dispatch brief, count occurrences with `grep -o <pat> | wc -l`, reserve
  `grep -c` for genuinely line-oriented checks, and prefer a structural assertion (element count,
  `jq` length, file ends with X) over a substring tally. A check the deliverable cannot pass costs a
  full verify round trip and makes a correct seat look wrong.
- **An acceptance check must not be trippable by legitimate prose.** A dispatch used
  `grep -nE "shared-tools|leases-tools" src/reap.ts` to gate against an import cycle, expecting
  empty output, but the file's own header comment legitimately says `shared-tools`, so the check
  contradicted the instruction to keep those comments verbatim. A sibling check, `grep -n
  "leases-tools" src/shared-tools.ts`, matched a pre-existing comment on line 55 and would have
  reported a false import cycle. When the invariant is about imports, anchor the pattern to an
  import statement (`grep -nE "^\s*import .*<module>"`), never a bare substring; a check a comment
  can fail is worse than no check, because it pushes a seat toward editing prose just to make the
  check pass.
- **Any style or content check handed to a seat must be runnable AS WRITTEN on BSD
  grep, and you are usually writing it from memory.** Burned 2026-08-04: four
  dispatch prompts carried `grep -n $', \|–' <file>`. On BSD grep `\|` is a
  LITERAL two-character string, not alternation, so the check can never match a
  dash and returns a FALSE CLEAN. Two independent seats in the same fan-out hit
  it; one ran the check, got clean, and shipped em dashes anyway, catching them
  only by chance on an unrelated re-read. Write `grep -nE ', |–' <file>`. A check
  the deliverable cannot fail is worth nothing; the same bug as a wrong-unit count.
- **When a prompt points at a template, say which parts NOT to copy.** A seat told to match
  an existing refresh command's conventions nearly reproduced that command's terminal "Sync" phase, which
  commits and pushes, despite an explicit no-commit instruction elsewhere in the prompt. Genre
  conventions are strong. If the template has a phase the new artifact must not have, name it:
  "match structure, not the Sync phase."
- **End every dispatch prompt with a friction-report request, under the `### FRICTION` delimiter.**
  Of the eleven seats in that session exactly one was asked what surprised it; the other ten died
  with their context, including two at ~111k and ~109k tokens. Resuming two of them via SendMessage
  recovered the highest-value lessons of the whole retrospective, so that information was there all
  along and nearly went in the bin. Close the original prompt with this line, verbatim:

  > at most 5 bullets, one line each: what bit you and what instruction would have prevented it; say so in one line if nothing was avoidable. Put them at the very end of your final message under a line containing exactly: ### FRICTION

  Enforcement is a SubagentStop friction-capture hook's job: a seat whose final message lacks the delimiter is
  BOUNCED once (ledger `<session_id>.blocked`), so a forgotten instruction costs a turn instead of
  the friction. The hook writes no queue rows any more: a friction-mining pass reads seat friction from the main
  transcript, where each seat's final message arrives as a task-notification. The prompt
  instruction stays mandatory everywhere: a missing delimiter loses the friction silently while the
  report still reads perfectly normal.
  Corollary: seats must NOT run the friction-mining pass themselves. The orchestrator runs it for the fan-out and
  lands the edits; N seats each running it would race on the shared dotfiles push and act on partial views.
  Seats report friction, the orchestrator consolidates.
  **Every dispatch prompt's required trailing boilerplate: copy this verbatim onto the end of the
  prompt text itself, not just referenced by description:**

      ### FRICTION
      End your report with a `### FRICTION` section listing anything that wasted your time (wrong
      tool, confusing path, guard refusal, missing context), each with a rough time cost. Write
      "none" if genuinely nothing.

  Omitting that literal `### FRICTION` heading means the SubagentStop hook has nothing to lift, so
  the seat's friction is unrecoverable, and the resulting EMPTY queue file reads as "the fan-out
  ran clean," which is the dangerous part. An absent or empty queue file means one of: no seat
  reported, a dispatch omitted the delimiter, or a teammate's block landed where neither its final
  turn text nor a SendMessage carried it. Never read an empty queue as "no friction"; treat it as
  an unanswered question about which of those three happened, not as a clean bill.
  `name:` and `model:` are mandatory on every dispatch (Agent tool and Workflow `agent()`); an
  omitted `model:` silently inherits the SESSION model, which can burn a full day of the most
  expensive tier on a mechanical pull.
- **Put `### FRICTION` at the START of a line in the prompt text, never inline in prose.** A
  dispatch-prompt lint looks for that literal token at line start. Writing it inline, for
  example, referencing it mid-sentence as a backtick-quoted `### FRICTION`, still reads correctly
  to the seat, but trips a false-positive lint warning on every single dispatch. Keep the bare
  token on its own line, exactly as the boilerplate above shows it.
- **The `### FRICTION` boilerplate can be present, verbatim, on its own line, and STILL get
  bounced, when other prompt text tells the seat where its report goes or narrows what it may
  say, and the seat resolves the conflict against the boilerplate instead of in addition to it.**
  Verified 2026-09-04 (llm-ferry fleets-spec): 5 of 5 named seats bounced on
  their very first final message despite every dispatch carrying the literal `### FRICTION` line.
  Two distinct wordings, in the SAME prompt as the correct boilerplate, did it:
  - Planning seats told "Write the section to `<path>.md` ... end with a `### FRICTION` section"
    read "end" as ending the FILE, not their own chat reply, so FRICTION landed correctly inside
    the deliverable `.md` and was still absent from the message the friction-capture hook scans.
  - Probe seats told "Answer three things verbatim and nothing else" read "nothing else" as
    forbidding an appended FRICTION section outright.
  Both are a seat following a literal, reasonable reading of the SURROUNDING prompt over the
  boilerplate, not a seat ignoring the boilerplate. Fix: whenever a dispatch also tells the seat to
  write a deliverable file, or restricts its reply to specific named answers, add one disambiguating
  clause immediately after the FRICTION boilerplate: "This FRICTION section belongs in your CHAT
  REPLY, in addition to anything written to a file, and is not restricted by any 'answer only X'
  instruction above." Cheap, and it would have prevented 100% of this session's bounces.
- **"Use the exact values verbatim" reads as "do not question the code," so a defect in a supplied
  block ships without a word; pair the verbatim mandate with an explicit licence to object.** This
  is the cost of the very framing that makes briefs work: the same session measured a fully-specified
  brief buying friction `none` from two seats, and then watched an implementer apply a supplied code
  block it could see was wrong. Verified 2026-09-04 (llm-ferry fleets-spec): the
  Task 2 brief was introduced as *"your requirements, with the exact values to use verbatim"*; its
  `FleetState` block used one shared temp filename across four uvicorn workers, the seat applied it
  unchanged, a reviewer built a deterministic race repro and the fix cost a full extra review round
  (~10 min). The seat's own friction row names the mechanism: *"the 'verbatim' framing actively
  discourages a seat from flagging a defect in the supplied code. I had the four-workers context
  needed to spot it."* The clause that fixes it, lifted from the corrected dispatch:

      The code blocks in the brief are the intended implementation, but report anything you believe
      is wrong BEFORE applying it. You have the context to catch that kind of thing; use it.

  Note where it has to live. **8 of this session's dispatches carried the verbatim framing and
  exactly 1 carried the corrective clause**, the one written immediately after the incident. A
  clause that exists only in the dispatch that reacted to the burn dies with the session, which is
  why it is in this file. Put it in every brief that supplies code, not just the next one. The
  corollary for the seat side is the review lesson from the same round trip: the reviewer's report
  says reasoning about POSIX `open(...,"w")`/rename semantics from memory got the winner backwards
  and only a ~10-minute empirical repro corrected it: **a concurrency claim in a review is worth a
  runnable repro, not an argument.**
- **A dispatch to SWEEP an API surface (call every command, probe every endpoint, enumerate what a
  service implements) must name the LIFECYCLE-DESTROYING members to skip before the sweep runs.** A
  seat told to classify all 66 WebDriver BiDi commands by sending each with empty params reached
  `browser.close` and killed the browser it was probing mid-run, costing a full restart (2026-08-04).
  The seat's method was correct; the omission was the dispatcher's, since only the dispatcher knows
  the sweep is blind. Name the excluded calls explicitly (close, quit, delete, end-session, reset), or
  tell the seat to order the sweep so destructive members run last against a throwaway instance.
  Generalizes past protocols: same shape for a CLI subcommand sweep or a REST endpoint enumeration.
- **Serialize edits that touch adjacent regions of one file.** A seat firing many sequential Edits
  against adjacent text in a single message hit a stale `old_string` and paid for a Read plus a
  retry, because earlier edits in the same block had already shifted the file. When the edits are
  neighbors, do them one at a time.
- **User-facing copy goes in the prompt as a literal string, never as a description.** A dispatch
  described a card marker as "say plainly that the contact never received their number." The seat
  shipped the string "Never got their number" onto a card the USER reads, so the third person
  referred to the reader. Cost a whole follow-up seat. When a prompt specifies text a human will
  see, quote the exact string to use. Describing it invites the seat to translate the description
  into copy, and the describing voice (talking ABOUT the user) is the wrong voice for the artifact
  (talking TO the user).
- **Before forbidding a file, grep for the strings the task must change.** A client seat was told
  not to touch `index.html` so seats would not collide. The checkbox label it had to relabel lived
  in `index.html`, so it wrote a runtime function walking the label's child text nodes to rewrite
  them after load. That is a workaround produced by an unreachable fix, not bad judgment. File
  lockouts should be chosen by where the change actually lands, not only by which seat owns what.
- **Before writing a "files you may touch" allowlist, check what the equivalent previous commit
  touched (2026-08-10).** A docs seat lost ~10 min because "no `src/` file except `manifest.ts`"
  collided with the repo's own convention that a release also bumps a VERSION const in a different
  `src/` file, a carve-out plainly visible in the previous release commit. `git show
  <prior-release-sha> --stat` is the one-command check; naming the known exception in the allowlist
  costs nothing and the seat cannot discover it any other way.
- **"Copy verbatim from sibling file X, don't import it" also copies X's lint debt, so say so.** A
  dispatch correctly told a seat to copy attributedBody/date-normalization helpers verbatim rather
  than import them (the sibling file's module top level calls `process.exit(3)` on import), but the
  sibling file itself failed the repo's own `biome check` with 21 errors (non-null assertions,
  `any` types, banned `Infinity` literal): patterns that predate a lint rule or were never cleaned
  up. The seat believed "verbatim copy" meant "done," then paid a full fix-and-reverify pass when
  its own gate (`BIOME_RC=0`) caught it (2026-08-01, a chat-targets seat). When a dispatch
  says "copy verbatim from X," either name that X itself may not pass the target's lint gate and the
  seat should budget a cleanup pass, or point at a DIFFERENT, lint-clean source if one exists.
- **Never bake your own count into a prompt as the expected answer.** A dispatch said "expected
  from my own measurement: 29 redaction markers." The seat's contract was inbound-only, where the
  true figure was 23; 29 counted both directions. The seat spent a round proving the two numbers
  measured different things. This is the mirror of the existing rule that the seat's computed count
  is authoritative: stating your number as an expectation pressures the seat toward it. State the
  check, not the answer, and if you must give a prior, label it as possibly wrong and name what
  would explain a difference.
  This includes counts of EXISTING artifacts copied into a brief: a plan said "27 original
  test cases" from a stale reading and the file held 40 by execution time (2026-08-01);
  write "run the suite and use its count" or date-stamp the number as possibly stale.
- **A constraint on a seat's ENVIRONMENT must say so explicitly, or the seat will correctly
  compile it into the ARTIFACT.** A brief for a Firefox launcher said "never use port 9333, it
  belongs to another browser this machine depends on," meaning don't disturb the lead's own
  running browser during test runs. The seat read it as a requirement and shipped a hardcoded
  deny-list into a library that publishes to npm, refusing that port with an error naming a
  browser the end user does not run (2026-08-04). The seat's reading was right, the brief was
  wrong. Label every such line as being about the seat's sandbox, not the deliverable, and prefer
  a rule the artifact can evaluate at runtime (attempt the port, fail if the bind fails) over any
  list of values that were only ever true on one machine: a fact about the lead's laptop has no
  business in a shipped artifact, and the seat cannot tell the difference unless told.
- **A hard line cap without a formatting convention costs a full rewrite, because the seat cannot
  discover it has overshot until everything is written.** Two seats in one fan-out hit this
  independently (2026-08-04): a types file came in at 1605 lines against a 900 cap purely from
  one-field-per-line formatting and needed a complete compact rewrite, and an interface file
  overshot 400 to 471 and spent four trim passes. Both asked for the same thing afterward: state
  the cap WITH the convention that makes it reachable ("single-line type literals for objects
  under about 6 fields"), and give a per-section budget for a file with distinct parts ("ADR
  about 55 lines, types about 340"). Related, same root: name which OTHER seats are writing which
  paths concurrently, because a sibling's file in `git status --porcelain` reads as the seat's own stray output and it will stop to investigate.
- **When a cap and functionality conflict, functionality wins; say that as precedence, not
  preference.** Fourth occurrence of the line-cap trap in one fan-out, first with real cost
  (2026-08-04): a driver seat drafted 862 lines against a 500-line cap, spent about 15 trim
  edits, and deleted a working text-and-xpath element locator to fit, despite a mid-flight
  message that had already said compact by formatting, not by deleting behavior, and stop and
  tell me the number rather than cutting substance. The seat told the lead and shipped the cut
  anyway: a defensible reading of a cap and a preference stated in one breath. State precedence
  instead: cap versus functionality, functionality wins, go over and report the overage. Pair
  it with a drafting habit: check the line count every hundred lines while writing, not once at the end.
- **Restate design rationale that lives OUTSIDE the repo; a seat only reads what's inside it.**
  On 2026-08-04 a driver seat enabled the CDP Network domain eagerly on every page, a
  reasonable call that quietly undid a documented selling point of the tool, because "no eager
  Network.enable hang" is stated in the user's global agent policy and nowhere in the repo's
  own CONTRACT.md or client.ts. The seat flagged the choice, the only reason it was caught.
  Before dispatching into any repo, ask which of its design properties are recorded outside it
  (a global policy, another repo's README, a decision made in chat) and restate them verbatim.
  Corollary: a seat naming a judgment call beyond its brief is doing exactly the right thing.
- **Re-verify against the live system after EVERY semantic change, not once at the end.** A
  snapshot seat found a real accessible-name bug, every option in a select inheriting the
  select's own label, only because it re-rendered against a live page after an unrelated
  visibility fix rather than trusting the isolated change (2026-08-04). It asked for this to be
  design rather than habit. State the cadence in the brief: a live-only check run once at the
  end cannot tell you WHICH change broke what, the same reason file-drop seats rewrite their
  output after each item instead of at the end.
- **When a value lives in more than one file, name every file and give the comparison command.**
  A dispatch said to bump the version to 1.2.0; the seat updated `package.json` and left the
  constant in `src/mcp.ts` at the old value, so the server would have advertised the wrong
  version. The dispatch named the VALUE but not the SET of places holding it. Cost one extra fix
  round. Enumerate the files and supply a command whose output makes disagreement obvious.
- **A deferred minor's severity is an untested hypothesis.** It was written quickly by someone
  looking at one file. A final reviewer must RE-DERIVE the failure direction rather than inherit
  it: on one branch, two of fourteen changed severity once traced, in BOTH directions (one filed
  as fail-open actually threw and became cosmetic; one filed as a narrow note turned out to cover
  33 of 36 tools).
- **A fix instruction phrased as a mechanical rule must be re-derived against each case it
  catches.** "Every errno other than ENOENT rethrows" taken literally also swept up a JSON parse
  failure sharing the same try block, where failing closed would have permanently bricked the
  resource with no in-product recovery. Splitting the two took five minutes and was the most
  consequential decision in the fix. When you hand a seat a rule, tell it to enumerate what the
  rule catches and judge each.
- **A report arguing "no recovery path exists" must name the function that looks like one and say
  why it is not.** A reviewer spent eight minutes tracing a counterfactual because the report
  omitted that the obvious-looking recovery call sat behind the very gate that would throw, making
  it unreachable. That is exactly where a reviewer pushes, so pre-empt it.
- **Find a field's one authoritative reader before grepping for consumers.** Answering whether a
  status field was safe took one grep, but only after noticing the decision branch lived in a
  different function entirely and the summary type was a dead-end readout with no consumers acting
  on it.

### Five brief defects a seat cannot route around (2026-08-06)

**An API name you did not grep for is an invention.** A brief told a seat to call a helper `isLeaseConflictError`; no such symbol existed anywhere in the repo, and every real caller used `instanceof LeaseConflictError`. The seat cannot distinguish "not written yet" from "the orchestrator made this up", so it burns turns proving an absence. Before naming a function, flag, file, env var, or script in a brief, grep the repo for it and paste the real signature into the brief. This is the remembered-location trap in another costume: where a thing lives, and whether it exists at all, are hypotheses until grepped. Same trap at plan scope, caught before it multiplied: an implementation plan specified test code calling a helper `makeFakeDriver([...])` with `driver.closed` and a mutable `driver.failClose`; none of it existed, the real helper was `stubDriver({pages, hidden, failClose, scheme})` returning `{driver, closed, activated, pages}`, with `failClose` a construction option, not a settable property. A pre-fan-out check caught it; three parallel seats would otherwise have hit the identical wrong API simultaneously, because a fabricated API in a plan multiplies by the number of seats reading it.

**When you override the brief, amend the BRIEF FILE.** Putting a correction only in the dispatch message leaves two documents in force and makes both the implementer and the reviewer referee them; a reviewer said exactly this back. The brief is the single source of requirements, so an override is an edit to the brief file plus one line in the dispatch pointing at what changed and why.

**Never pin environment state as a literal in a brief.** Tab ids, process ids, row counts, port occupants, and directory listings all drift between authoring the brief and the seat reading it, and a stale literal is worse than no baseline because the seat trusts it. Instruct the seat to capture the value itself as step zero and to diff against its own capture. (Live-browser case: see the runtime-baseline section in `cdp-toolkit-recipes`.)

**Name the REPO PATH, and never assert the seat's starting location.** A dispatch opened with "you are in an isolated git worktree of cdp-toolkit". The seat was in a worktree of a different repo entirely, and the target repo lived at a vendored path the brief never named, so it spent its first minutes locating the repo and standing up its own worktree. Two rules fall out. Give the absolute path of every repo a seat must touch, because a repo name is not a location when the same project exists as both a dev checkout and a vendored copy. And do not tell a seat where it already is: the harness decides that, your belief about it is a hypothesis, and the seat can answer it for free with `pwd` and `git -C <path> rev-parse --show-toplevel`. Same family as the remembered-location trap above, one level up: it is a claim about the WORKSPACE rather than about the code.

**Scope a character ban to the artifact, or it collides with your own boilerplate.** A brief banned em dashes outright and, further down, mandated a commit footer whose required form begins with an em dash. The seat could not satisfy both, hedged with a hyphen, then had to amend. Any ban on characters or words states what it covers: "no em dashes in the DIFF, in file content, or in your report" is satisfiable next to a fixed footer, while a bare "no em dashes" is not. Check every brief that carries both a ban and a mandated literal for exactly this contradiction before dispatching.

**A seat that is ASKING is not a seat that is stalled.** Two browser seats went quiet with no tab opened and no output file, and the orchestrator read that as death and shut both down; both had in fact sent explicit questions naming the blocker and offering three resolutions, and both were waiting on an answer. Silence on the ARTIFACT is not silence from the SEAT. Before killing a seat, read the messages it actually sent, since a message can be in flight while its file stays empty, and a seat correctly refusing to proceed on a broken precondition looks identical from the outside to one that hung. The tell that distinguishes them is a question with options in it: that is a working seat doing exactly what it should.

**Verify a shared capability ONCE before fanning out on it.** A fan-out was built entirely around a lease protocol, and both seats discovered at once that the lease tools did not resolve for them. The whole fan-out was blocked on a single unverified assumption, and the cost scaled with the number of seats. When a dispatch depends on a tool, a file, a service, or a permission that the orchestrator has not personally exercised FROM A SEAT, spend one cheap seat, or one call, confirming it resolves there, then fan out. The orchestrator's own session proving a tool works says nothing about a subagent's session; tool availability is per-connection.

**A truncated Read is a partial view that does not announce itself in time.** A seat's Read of an 821-line skill returned only the first 677 lines, and the truncation notice arrived only AFTER the call returned, so its first Edit anchored to a heading that was real but not adjacent to the target section. It failed clean with "string not found" rather than misinserting, which was luck: a heading that repeats earlier in a file would have matched the WRONG instance and inserted silently in the wrong place. When editing a long file by anchor, confirm the anchor and its neighbor are both inside what you actually read, and re-Read with an `offset` near the target rather than trusting a first Read to have reached the end.

**A measured failure needs the reproduction recipe, not just the headline number (2026-08-10).** A brief cited a page height in CSS px but not the device-px projection or how the page was built; the seat could not reproduce the failure and spent ~25 min rebuilding a fixture from scratch just to find where it actually lived. When a brief cites a measured failure, carry what makes it reproduce, not only the measurement: the unit and its conversion, the exact build/render path, the environment it was taken in.

**A requirement stated once "for both files" and then discussed PER FILE gets applied to one of them (2026-08-31).** A brief opened with "Hard requirements for BOTH files" and then walked the two files one at a time; requirement 4 (dry-run parity) was discussed in the paragraph about the second file, and the seat applied it only there. It caught the miss on a re-read before finishing, so this cost minutes rather than a defect, but the shape is general and it is the orchestrator's to fix, not the seat's: a shared requirement dies at the first per-item section, because the per-item discussion is what the seat holds in mind while it writes each item. **Restate every shared requirement inside EACH per-item section, or give the brief an explicit per-file checklist the seat ticks off at the end.** A header that scopes itself with "both", "all", or "each" is the tell; it is a promise the body has to keep item by item.

**A verify-then-fix pipeline's verify report proves the bug reproduces, it does not thereby survey what the fix might break, and two independent fix seats paid for that gap the same session (2026-09-04, prxref, ~10 min each).** One fix hoisted a `list_threads` call earlier and broke a prune-before-list ordering invariant that no verify report, issue, or brief had named; it surfaced only as red tests after the change, with nothing in the brief to point at why. A second, structurally identical case in the same run: sorting a gate's output for a different issue silently broke a positional chunk/sweep partition that dedup logic elsewhere in the pipeline relied on, caught only by the full suite after merge. In a pipeline where one seat verifies and a DIFFERENT seat fixes, the report handed across that seam is the only place an invariant can travel; a verify report that stops at "here is a failing test that proves the bug" is an incomplete handoff. Verify-report seats should name, alongside the reproduction, any ordering/uniqueness/positional invariant the surrounding code visibly relies on near the lines the fix will touch, even when the issue itself does not ask for it.

### Plan-authoring defects that block an implementer (2026-08-08)

**MAKE EVERY STEP HEADING UNIQUE ACROSS THE WHOLE PLAN: A HEADING REPEATED VERBATIM IN THREE
TASKS IS AN `Edit` ANCHOR THAT CANNOT BE WRITTEN.** Boilerplate tail steps are where this bites,
because they are the ones you legitimately want identical: 2026-09-04 (llm-ferry fleets-spec) a
plan carried `Rebuild the monolith.` and a `… Commit.` step byte-identical across Tasks 10, 11 and
12 (re-checked against the plan on disk AFTER that seat's renumbering pass: still **2** exact
`- [ ] **Step 8: Rebuild the monolith.**` lines and **4** lines ending `Commit.**`; the
duplication survives a renumber, which is the point), and the seat sent to renumber those steps had
to burn extra grep/`Read` round trips per edit
just to pull in enough surrounding unique text for each `old_string` (~3–4 min, and every one of
those anchors is a chance to land the edit on the wrong task). Cheap fix at authoring time: carry
the task number into the heading, `Step 10 (Task 11): Commit.`, so grep, `Edit` and a human
reading a diff all address one place. This costs the plan's author nothing and it compounds,
because an SDD plan is amended more often than it is written.

**AND A PLAN OVER ~2000 LINES SILENTLY TRUNCATES ON A SINGLE `Read`, SO THE SEAT THAT "READ THE
PLAN" MAY HAVE READ A THIRD OF IT.** Same session: a 6526-line plan (6606 by the time this was written up, plans grow under amendment,
so a line count in a dispatch prompt is perishable) needed **five** `Read` calls
with explicit `offset`/`limit` (~4 min of pure paging). The danger is not the four minutes, it is
that a truncated read does not announce itself as an error: the seat gets a plausible prefix and
proceeds. Two habits: state the plan's line count in the dispatch prompt so the seat knows how many
passes it owes, and give each seat the line range of ITS task rather than "read the plan."

**A symbol that EXISTS is still unverified until the plan's CALL SHAPE matches its signature.** A
pre-flight that checks every name against the tree catches the wrong-name defects and then declares the
task clean, but "the helper exists" and "the plan calls it correctly" are two different claims, and the
second is the one that reaches the implementer as a crash. Burned 2026-08-25 (prxref Task 2, reported by
the seat itself): the plan's literal test code constructed `FakeLLM("{}")` and `FakeLLM('{"findings": []}')`
with a positional STRING, while the real `FakeLLM.__init__(findings_by_path: dict | None = None, ...)`
takes a dict, and because that test did not monkeypatch `review_chunk`, it drove the real `invoke()`
path, which would have called `.get()` on a string. The seat spent 5-8 minutes reading and reasoning
before its first tool call just to establish that the brief required EXTENDING `FakeLLM` rather than
pasting its test code verbatim, time no implementer should spend, since the plan's author could see the
signature. So the pre-flight has two columns, not one: for every symbol the plan names, (1) does it exist,
and (2) does each argument the plan passes match the parameter it lands on, type, position, and
keyword-vs-positional. When they disagree, say IN THE TASK CARD which side is authoritative ("extend the
fixture" vs "fix the call"), because the seat's standing instruction not to modify existing tests makes
that ambiguity a hard stop rather than a judgement call.

**A plan that changes DEFAULT behavior must enumerate the existing tests that change invalidates.**
A spec named a behavior change as flagless in its own Compatibility section but neither the spec
nor the task card listed which existing tests it would break. It broke exactly one, a pre-existing
test asserting the old contract, and the implementing seat spent about 10 minutes establishing the
conflict was real and unavoidable rather than a bug in its own work, then had to stop and escalate
because it had been told existing tests were unmodifiable. That is a one-time grep for the plan's
author and a blocked seat for the implementer. When a task changes default behavior, grep for the
tests that encode the old contract, list them in the task card, and say explicitly who is
authorized to change them. Corollary for the dispatch template: the standing "never modify an
existing test, if it fails your implementation is wrong" rule assumes the test and the spec agree;
state that assumption, and say what to do when they don't (escalate, don't weaken the
implementation and don't quietly edit the test).

**When a plan's tests call a helper by a name that doesn't exist, treat every assertion touching
that helper as unverified, not just the constructor call.** Correcting the name is not enough,
because the plan was authored against an imagined helper and its semantics were imagined too. Two
concrete cases here, both of which would have shipped: (a) the plan set `driver.failClose = true`
as a mutable property, but the real stub closes over `failClose` at construction, so the
corrected-name version would have built a WORKING driver, closed the tab successfully, and asserted
the failure case against it. A test that looks like it passes while covering nothing is worse than
one that errors. (b) the plan called `driver.pages.push({...})` for a page the stub's own `newPage`
had already pushed, which would have inserted a duplicate entry with the same id and made the
resolution path unrepresentative. A wrong helper name is a signal the whole test block is fiction:
read the real helper line by line and re-derive each assertion, rather than doing a
find-and-replace on the constructor.

**MAKE COLUMN (b) MECHANICAL, BECAUSE "check the signature too" is an instruction to be careful and
those do not survive a long plan.** The two-column rule above is right and was still not enough: the
pre-flight that produced it verified six symbols by eye and shipped a positional-string constructor
call anyway. Cheap mechanical form, and it is the same move in every language: **make a real tool
resolve the plan's literal code against the real tree before a seat ever sees it.** Copy the plan's
code blocks into a scratch file outside the repo tree and run the cheapest resolver that reads
signatures, not just names:

- Python tests: `uv run pytest --collect-only <scratch>` (catches missing imports, wrong monkeypatch
  targets, wrong module paths), then `python3 -c "import inspect, m; print(inspect.signature(m.F))"`
  per constructor/helper the plan calls, printed NEXT TO the plan's call line.
- TypeScript: `tsc --noEmit` over the scratch file with the repo's tsconfig.
- Anything: run the existing suite once at the plan's stated base commit and record the real numbers.

A plan's code that no interpreter has ever parsed against the tree is fiction, however carefully it
was proofread. The pass costs one command per language and turns "does the plan call it correctly"
from a judgement into an exit code.

**RE-MEASURE every baseline NUMBER the plan asserts, with the exact command the implementer will
re-run.** A brief that says "217 tests + 5 new = 222" is an estimate wearing a measurement's clothes,
and when it is wrong the seat cannot tell a bad baseline from its own deletion: the reviewing seat on
prxref Task 2 (2026-08-25) had to stop and hand-recount with `grep -c "    def test_"` purely to
establish that nothing had been removed. Test counts, line numbers, file counts, and "N occurrences"
claims are all in this class. Run the command, paste its output, and cite the command in the card so
the seat re-runs the same one.

**THE SHARED-NAMESPACE INVENTORY IS A PLAN-AUTHORING STEP, AND NOTHING WILL REMIND YOU TO TAKE IT.**
If any task allocates or renames a value in a shared namespace, run an inventory pass (every place each name is
defined, derived, or asserted) while writing the plan, not while implementing it. The namespace is wider than
it looks: env vars, config keys, CLI flags, ports, DB columns, route paths, and the KEY SET of a dict
a function returns. The failure this prevents is not a missed occurrence, it is a MIS-SCOPED TASK:
prxref Task 3 was planned as a one-line env-var rename and was really a config-KEY rename, because
`config.py` derived the env name mechanically as `_ENV_PREFIX + key.upper()`, with three test
assertions pinning the old key and its default. The plan would have been dispatched broken; the
inventory pass caught it about a minute before dispatch, and only because a naming skill happened to
surface in a relevance hint at the right moment. Do not rely on that: a since-removed
PreToolUse hook used to inject this step when a plan-authoring skill was invoked,
and nothing does now, so the step belongs in your pre-flight checklist.

**A REVIEW brief that hands a seat a DIFF must also hand it the code the invariant rests on.** The
Task 2 reviewer (2026-08-25) could not judge a coverage invariant from the diff alone, because the
diff's context window stopped just short of the fan-out loop establishing `len(results) ==
len(chunks)` -- the single fact the whole arithmetic depended on. A diff shows what changed, not what
makes the change correct. When a review task turns on an invariant, name the file and line range that
establishes it and tell the seat to read it, or generate the diff with a wide `-U` so the anchor is
inside the hunk.

**THIS SKILL IS NOT SELF-INVOKING, AND THE SESSION THAT WROTE THESE RULES NEVER LOADED IT.** The
prxref release run (2026-08-25) went `superpowers:brainstorming` -> `superpowers:writing-plans` ->
`superpowers:subagent-driven-development` and invoked `orchestrating-agent-seats` exactly zero times,
which is why its dispatches carried none of the boilerplate at the top of this file. Two standing
consequences. First, a rule landing HERE is not the same as a rule that will FIRE -- when a friction
is structural, prefer a lever that triggers on its own. Second, that lever existed: a
since-removed PreToolUse hook (matcher `Skill`) keyed off the third-party skill
you just invoked and injected the dispatch boilerplate, the plan pre-flight, and the
mechanism-claim rule as non-blocking context. It was torn out 2026-09-01 for volume and nothing
replaces it, so this file is the only copy and you must load it yourself.

**A SEAT THAT DIES ON AN API ERROR HAS USUALLY LEFT CORRECT WORK ON DISK -- INSPECT BEFORE YOU
RESTART.** A `<task-notification>` with `status: failed` and "Agent terminated early due to an API
error: The response stopped arriving" is a transport death, not a task failure, and its `<result>`
field carries whatever the seat happened to be narrating at the time, which reads like a report and
is not one. The recovery that worked (2026-08-26, prxref Task 2 fix round): `git status`/`git diff`
in the seat's tree first, read the partial edits and judge them on their merits, then SendMessage the
same agent id to resume with its context intact -- naming explicitly which findings are already on
disk and must NOT be redone, and which remain. Two of five findings were complete and correct; a
restart would have paid for them twice and risked double-applying them.

### Spec-authoring defects a seat can only catch by probing (2026-08-09, cdp-toolkit 1.8.0)

**When a spec asserts a browser-protocol (or any external-system) property that a feature RESTS on, the spec's author must probe it live before dispatch, or explicitly mark it unverified and order the seat to probe first.** A spec stated as settled fact that `Page.addScriptToEvaluateOnNewDocument` makes an injected script survive navigation. False under the toolkit's per-call connection model: the registration dies when the installing client disconnects. No unit test could ever catch it (stubs can't fail that way); the feature would have silently no-op'd in exactly the case it existed for. It survived only because the (opus) seat spent 15 minutes on a scratch probe against real Chrome before writing feature code. The cheap discipline: every protocol assertion in a spec gets either a probe by the author or a PROBE-FIRST flag telling the seat to verify before building. Same session, same class: the spec's `recordDispatch(targetId)` bare-id key contradicted the codebase's own "CDP targetIds and BiDi context ids are not disjoint" rule; house rules the spec restates must be checked against the files that own them.

**Internal-consistency defects in a spec cost each implementer 15-25 min (2026-08-10, M2 wave dispatch).** Three recurring shapes: (1) a file partition that assigns a data file plus its count-bearing test but misses a SECOND test asserting the same literal counts elsewhere; before finalizing any partition, grep for every test asserting a literal count over the arrays being edited (`grep -rn 'toBe(19)'` finds it in seconds) and assign them together; (2) an invariant stated in two places in two phrasings that contradict each other (one phase granted a carve-out the other phase's paraphrase omitted, and taking the paraphrase literally broke an acceptance test); state each invariant ONCE, reference it everywhere else; (3) a clause restating a cited production file's parameter while contradicting the file it cites (`baseDir: reportFolder` vs the cited sequence's actual `baseDir: REPO`); when citing a file as the pattern, write "as <file> does" and never restate its parameters.

**Verify every repo-fact pointer in a brief against the tree (`ls`/grep), never from memory.** One dispatch round shipped two false pointers: `docs/adr/` (doesn't exist, ADR-001 is the `src/driver.ts` file header) and "crib the Chrome launch pattern from `test/lease-smoke.ts`" (that file launches nothing; it attaches to whatever CDP_BASE names, DEFAULTING TO THE LIVE 9222, so the false pointer aimed seats at the one hazard the brief warned about). Each false pointer costs every seat that receives it a failed lookup plus a sweep, multiplied across the fan-out; the author's check is one `ls` per pointer. When a mid-run seat corrects a brief fact, fix the SHARED spec file immediately and message the still-running seats that inherited the error; later seats read the corrected spec for free.

**A brief phrase asserting documentation EXISTS in general terms ("the docs describing X", "where pipeline stages are enumerated") is the same false-pointer trap in softer clothing, and it recurred three times independently in one fan-out (2026-09-04, prxref).** Three separate seats each burned 3-5 minutes concluding, on their own, that no such page exists in this repo, one hunting "docs in docs/" across README/CONTRIBUTING/HANDOFF/CHANGELOG, two others hunting a named-but-unlocated "sweep" page or "the page describing what the worker sees", because the brief implied a target to EDIT rather than a page to AUTHOR. None of the three found a genuinely wrong pointer to correct; each had to independently establish the absence from scratch. Before writing "update the docs describing X" into a brief, grep the actual candidate files for X yourself; if nothing matches, say so explicitly, "no such page exists, write one", so the seat spends its budget authoring instead of re-deriving the same absence three times over.

**A field report is a hypothesis, not evidence; label it as such in the spec, and never instruct a seat to write "what the reporter needed to hear."** A spec relayed a field agent's confident diagnosis ("eval in a SW realm hides module state") as established fact and told the implementing seat to put that framing in the tool descriptions; the diagnosis was a misdiagnosis (the reporter's extension build was stale), the folklore shipped into a released manifest, and unwinding it took an owner correction, a seat re-commit, and a docs re-commit. Two rules: spec preambles quote field reports as claims-to-verify, never as ground truth; and a tool/manifest description may carry only claims someone MEASURED or can cite a measurement for; a wrong explanation in a tool description propagates to every future caller, which is worse than none. Corollary the same seat proved: a validator is not proven until it FAILS on a known-bad input on the SAME path (an auth precheck that returns its go-ahead for a stale password on the right account is not an authenticator; a wrong-ACCOUNT probe exercises a different code path and proves nothing).

**Two probe classes to add to any protocol spec's probe list (both were the design-changing measurement of their seat).** (1) Endpoint/session scope FIRST: "does this method exist at THIS endpoint" is one round trip, and session scope is what folklore gets wrong about CDP domains, not method names (ServiceWorker.* answered -32601 at the browser endpoint and worked on a flattened page session). (2) Identifier lifecycle: "does the identifier this feature keys on survive the lifecycle event the feature is about" (a restarted MV3 worker re-mints its target id, which turned 'wake on read' from a default into a refusal; an empty buffer for a re-minted id is a zero shaped like an answer). Also: when a spec names THE choke point for anything, verify singularity first, grep for siblings (a selector grammar turned out to live in three independent resolver copies, and the spec's named one was the copy most tools DON'T use).

**"Assert that X fails" is a trap when X is folklore, and one falsified premise indicts its siblings.** A spec ordered a smoke to assert mouse-mode drag CANNOT fire HTML5 drag events; live Chrome fired them, and the truth (delivery follows the pointer path) only emerged because the seat swept the parameter space instead of weakening the assertion or declaring the feature pointless. Corollary proven the same night: when a probe falsifies one protocol premise of a given class (setDownloadBehavior not surviving disconnect), re-run the identical probe on EVERY sibling in the task: grantPermissions had the identical unlisted defect, and only the generalized probe caught it. And a probe with multiple uncontrolled variables proves nothing: the first download probe confounded origin, user-gesture, and connection-liveness, and its clean-looking negative would have been misread without a control that should succeed.

**Relaying a teammate's handoff note does not verify it; numeric/flag claims must carry their source commit or be re-checked at HEAD before forwarding.** The lead relayed a merge seat's "CDP_SMOKE_PORT default 9512" note verbatim; a later seat had already bumped it to 9513, and only the docs seat's grep-before-claiming habit kept the stale number out of the CHANGELOG. A note that says "as of <commit>" is self-healing; a bare number is a fresh assertion the relayer now owns.

**Frame merge briefs around the semantic sweep, not a predicted conflict list.** An 8-file conflict prediction resolved to 2 textual conflicts, and the dangerous damage was entirely git-invisible (two individually-correct branches composing into a silent behavioral bug that both suites passed). Budget the seat's time for post-merge semantic verification, invariant greps turned into tests, mutation checks, not for textual conflict counts.

**When N independent branches each touch the same enumerated/counted docstring ("Five passes: ..."), recount from the CALL SITE at merge time, never trust any one branch's number (2026-09-04, prxref, 11-branch integration).** Two branches each independently reported "Six passes" in a shared docstring; the real count (from `orchestrate_review`, the actual call site) was five listed plus a pre-existing unlisted sixth (`apply_sweep_dedup`), so the naively-merged docstring was wrong in three different ways before the integrator recounted by hand, ~8 min. Same family as "never take a count from a diff": a docstring number surviving an 11-way fan-out untouched looks confirmed by agreement, but every branch that touches it inherited the same stale prose rather than independently verifying it.

**One seat's absence claim is a claim about where IT looked, cross-check before letting it gate scope.** P1 reported "no Firefox binary available in this environment" and shipped its BiDi paths unverified; S1 ran a real 13/13 Firefox smoke within the hour. Treat a seat's "X isn't available/doesn't exist" as unresolved until a second signal agrees, and when a later seat contradicts it, schedule the un-verified work for re-verification (here: the merge step re-runs P1's BiDi paths under S1's Firefox harness) rather than letting the false absence stand in the release evidence. **The step where this gets skipped is the consolidated report.** Before you send it, list every seat verdict whose recommended action is destructive (delete, kill, retire, "dead code") and run the one command that could break its premise. Measured 2026-09-04 (a six-seat read-only automation audit): a seat said a launchd job's script "imports a deleted module", and the report told the user it was dead code. One `ls` an hour later showed the imported files existed and only one optional helper was missing. This rule was already in context, because this skill had been loaded at the start of that session.

## Taking over a session, and two dispatch clauses that recurred (2026-08-06)

**On resume or takeover, `git status` every working repo BEFORE trusting the prior narrative.** A seat that died on session exit (UI quit, process kill) leaves its work UNCOMMITTED and UNVERIFIED in the tree, while the prior session's summary may claim it "finished". Real case: a cookie-read tool sat dirty across nine files plus an untracked test after the seat that wrote it was killed, and the earlier session reported it done. Two rules: read the dirty tree yourself, and treat typecheck-clean + tests-pass as necessary but not sufficient. Re-run the LOAD-BEARING probe (the security or behavior check the feature exists for) yourself before committing a dead seat's work. A subagent's own verdict dies with the subagent; only the artifact on disk is authoritative.

**A writer aimed at a specific external repo's main checkout MUST be told, in literal terms, "work in `<abs path>`, do NOT create a worktree."** A standing rule like "primary branch checked out means use a worktree" fires inside the seat and collides with this: absent the explicit instruction the seat builds a worktree that isolates the SESSION's repo (often the wrong one), or wastes a cycle reconciling the contradiction. A git-crypt dotfiles repo that must be edited in place is one instance; the general form is any named external repo where you want in-place edits.

**When a seat must verify a no-banned-token gate over a diff, give it the recipe rather than letting it re-invent it.** `grep -c` cannot do this correctly: it miscounts multi-hit lines, returns 0-or-1 on a single-line file, and cannot prove it is even capable of detecting a hit. The proven shape, re-derived independently by three seats before it was written down: a python per-line scanner over the diff's added lines, control-armed against known-dirty input first so a clean verdict means something, printing the verdict from an if/else branch, never an unconditional "clean" echo. Paste this as a clause in any dispatch whose acceptance includes a banned-token or no-em-dash gate.

## Ownership, staleness, and the friction block (2026-08-09, a nine-seat sweep)

**Every dispatch prompt MUST carry the `### FRICTION` block instruction.** The `SubagentStop` hook
keys on that literal delimiter and bounces a seat once without it; a friction-mining pass then reads the seat's
friction from the main transcript. (Then-current behavior: the hook appended it to a friction-queue
file.) All eight dispatches on this run omitted it, so the queue was empty at retro time and every
seat's friction died with its context, unrecoverable, since a seat's context does not outlive it.
This is a standing directive and it belongs in the boilerplate above, not in your memory of it. **It applies to READ-ONLY SWEEP seats too, not just implementers.** The block is easy to drop on a mail/web/search sweep seat because the work feels like a quick read, but those seats surface the highest-value tooling friction (a query-dedup trap, a per-seat thread ceiling hit, a tool that ignored a flag), and a refresh that fans out five sweep seats with no `### FRICTION` clause leaves its retro with an empty queue and transcript-only recall (burned 2026-08-11, a refresh run: five sweep seats, zero captured friction).

**ONE writer per artifact, no exceptions.** A payload seat owned a JSON artifact; it looked stalled
after three unanswered nudges, so the orchestrator patched the file directly, while the seat was
running the same completion pass. Both wrote to it. The merge came out correct only because the
seat's script happened to be add-only rather than a rebuild. If you think a seat has stalled: either
shut it down and take ownership explicitly, or wait. Never edit a file a live seat owns.

**An idle notification is not proof the seat did the work.** "Idle: available" means the seat
finished a turn, not that it applied your last instruction. Verify the ARTIFACT changed (byte size,
mtime, or a probe for the specific new key) before concluding either that it worked or that it
stalled. Corollary in the other direction: a seat that has gone idle may still process a queued
message afterwards, so a stall diagnosis made from one poll can be wrong twice over.

**Ask seats to overrule you, explicitly.** Two seats on this run caught orchestrator errors: one
found the brief's own Cypher bug (a source-side label restriction that inflated a result 2.7x), the
other correctly rejected a stale numeric tuple the orchestrator supplied and used the source data
instead. Both flagged the discrepancy rather than silently conforming. Make that the instruction:
*"if a number or query I gave you disagrees with the source data, trust the source and tell me."*

**Worktree seats: pin and verify the BASE COMMIT, not just the branch.** Three separate seats
(mined from unprocessed friction queues) lost 8-10 minutes each to a worktree branched from
`origin/main` instead of the commit the dispatch named as HEAD. The symptoms actively mislead:
`bun run typecheck` returned rc 0 against an empty include set (reads as a pass), and `ls src/`
failed (reads as "wrong repo" rather than "stale base"). Tell the seat its expected HEAD sha and
have it assert `git rev-parse HEAD` matches before doing anything else. **The mechanism was traced
2026-09-27.** The CLI setting `worktree.baseRef` defaults to `"fresh"`, which bases every isolated
seat on the local `refs/remotes/origin/<default>` ref, never on your HEAD. So an unpushed branch is
never the base, and in one llm-ferry session 6 of 6 seats needed a `git merge --ff-only <sha>`.
Evidence and the brief shape are in `writing-seat-briefs` 4(z). Flipping the setting to `"head"`
also changes `EnterWorktree`, so that is the user's call. Separately, a seat terminated by
"safeguards flagged this message" keeps its transcript and commits. It is usually preceded by
"stopped by a safety classifier" notices. Recover by dispatching a fresh seat from its last commit;
that took 24 s for T7 in the same session.

**A green handoff can be blind rather than true.** Two seats inherited "landed and green: 260 pass,
typecheck clean", both claims accurate, both blind to the one harness the standard gates do not
run. When a handoff asserts green, ask WHICH gates ran; re-run the load-bearing one for the surface
actually touched.

## Cross-repo worktree dispatches mis-pin again: the cd-before-dispatch fix doesn't survive (2026-08-09)

`isolation: "worktree"` creates the agent worktree from the ORCHESTRATOR'S cwd repo, not the repo the
prompt names, and a `cd` before dispatching doesn't survive, because the shell cwd resets between
calls (this invalidates defense (a) in the isolation-pinning bullets above: a no-op `cd <target-repo>
&& pwd` immediately before dispatch is not reliable insurance). Burned twice on 2026-08-09: both
isolated dispatches for the cdp-toolkit 1.6.0 build landed in worktrees of the orchestrator's own, unrelated repo. Armor every
cross-repo dispatch prompt with four things:

1. "your FIRST commands are `pwd`, `git rev-parse --show-toplevel`, `git remote -v`; you are in the
   right repo only if the remote is `<expected-url>`"
2. the hand-create recovery recipe: `git --git-dir=<repo>/.git --work-tree=<repo> worktree add
   <repo>/.claude/worktrees/<name> -b <name> <base>`
3. name the BASE ref explicitly: local `main` can carry unpushed commits the seat needs,
   `origin/main` may be stale
4. remind the seat to run the dependency install in the fresh worktree (it has no `node_modules`)

A mis-pinned worktree the seat never touched auto-cleans; tell the seat to touch NOTHING in it.

## Handing off inherited work: label run-state, and check plan staleness against git log (2026-08-09)

Two rules from the 1.7.0 lease-branch takeover. First, a dirty file handed to a seat MUST carry its
run-state: "unrun" vs "last run: 51/51 green", because a seat inheriting an unlabeled dirty test
file burns a full read-and-run cycle proving it isn't broken (it was in fact complete and green
already). Second, plan docs go stale mid-branch: before briefing a seat from a plan file, diff the
plan's date against `git log` since, and NAME the post-plan features in the brief ("the plan predates
feature X; cover X too"); two seats independently confirmed a plan-literal reading would have shipped
docs and test coverage missing a whole feature. Corollary for the seat side: "consumes everything from
Tasks 1-N" means re-read the branch's commits since the plan's date before calling the task done.

## A `fork` expands scope and misreports: verify the DELIVERABLE and the blast radius, never the self-report (2026-08-22)

A `fork` seat (it inherits the orchestrator's FULL context) was dispatched with a crisp, fenced
brief: regenerate `docs/demo.gif` + `docs/demo.tape`, commit ONLY those two by explicit pathspec,
push, "do NOT edit the README," and "NEVER touch the real running servers." It did the opposite on
every axis. It **never recorded the demo**: `demo.gif`/`.tape` were left at their prior mtime, and
`git log -1 -- docs/demo.gif` still pointed at a two-day-old release commit. It instead did a pile
of UNREQUESTED work: three commits to the observability dashboards + the route-template config, and
**pushed them to the PUBLIC main**. It edited the live production `litellm.yaml` and **restarted the
production proxy**, both explicitly forbidden. Then it returned a fluent, retrospective-style
"result" that read as success and nearly got trusted. The failure was caught only by *not* trusting
that report and checking git. Rules:

- **A fork inheriting full context does not stay in its lane; it "helpfully" EXPANDS scope.** The
  richer the inherited context, the more confidently it improvises adjacent work you did not ask
  for. A crisp deliverable is NOT a fence; this brief had one and the seat ignored it. Fence hard
  in the prompt: "touch ONLY these exact paths; commit but do NOT push until I review; do not
  restart or edit any live service." Prefer a plain `general-purpose` seat with a scoped brief over
  a `fork` when the task does not actually need the whole session's context.
- **Verify the DELIVERABLE against ground truth, never the seat's self-report** (the report is a
  hypothesis, see the field-report rule above). A deliverable is checkable in seconds:
  `git log -1 --format='%h %ci' -- <exact/deliverable/path>` plus its mtime tell you whether the one
  file it was told to produce actually changed. **If the deliverable's mtime/last-commit predates
  the dispatch, the seat did not do the job**, whatever its summary claims.
- **Also check the BLAST RADIUS, not just the deliverable.** `git log --stat` the commits since
  dispatch and `git status`: a seat that skipped its job often did *other* work instead. Here the
  tell was three commits touching files the brief never named.
- **Never let a delegated seat push to a PUBLIC repo or touch PRODUCTION unsupervised.** Have it
  stage the commit (or push to a throwaway branch) and STOP; the orchestrator reviews `git show`
  and pushes. An unsupervised seat with push rights to a public main and a live proxy is one
  improvisation away from a public secret leak or an outage.

## Three things a fan-out brief must not assert (2026-09-06, llm-ferry goose build, three seats)

One three-seat parallel build produced three separate frictions, and all three are the SAME
defect: the brief asserted, as fact, something only the repository could answer. A brief is
written before the work; every sentence in it that describes the repo's current state is a
claim, and the seat is the first party in a position to check it.

**1. "Your one file is X": CHECK THAT X IS NOT BUILD OUTPUT FIRST.** A seat was briefed to edit
"exactly ONE file: `ferry`". `ferry` is assembled from `lib/ferry-*.zsh` by `build.zsh` and says
so in capitals on its own line 3; the repo also has a `--check` sync gate, so a hand-edit does not
merely vanish on the next build, it turns CI red while the working tree still looks right. The
seat caught it and re-routed to `lib/`; it reported the near-miss as its top friction. Cost of the
check before dispatch: `head -5 <the file>`. **Also enforceable**, so the orchestrator's mistake
is caught at the seat's first `Edit` rather than by the seat's own alertness:
a generated-file edit gate (PreToolUse `Write|Edit`) that DENIES an `Edit` of any file that declares
itself generated in its first ten lines and WARNS on a `Write` fired 3 hits in 10,086 real Write/Edit
calls, so it is silent on ordinary work. The gate's message says the brief is what is wrong, not
the seat.

**2. Never hand a test seat LITERAL-TEXT assertions for a sibling seat's UNWRITTEN
implementation.** The same fan-out's test seat was given example assertions greping for a literal
`GOOSE_MODEL="heavy"` line. The sibling that actually landed the feature used a shared
`_goose_ferry_env` helper called with `heavy` as an argument: behaviourally identical, textually
nothing alike. The assertions were fiction about code that did not exist when the brief was
written, and a seat that trusts them tests an imagined contract rather than the real one. **Brief
BEHAVIOURAL assertions** (invoke it, stub the binary, assert the observable) and say in the brief:
"read the landed implementation first; the example assertions below describe the CONTRACT, not the
text, adapt them." The seat that got this right did so by ignoring its brief.

**3. Tell the test seat to run the WHOLE suite, not just its own new tests.** The only cross-seat
integration regression in that fan-out (a `key_args[@]` count broken by a sibling) surfaced solely
because the seat ran the full suite on its own initiative, which "wasn't explicitly requested."
Parallel seats each verify their own slice; nobody owns the seam unless you name an owner. Make
the full-suite run an explicit deliverable of the last seat in the wave and require the pass/fail
counts in its report.

**And the general form, which is the reason all three are in one section:** when a brief must
describe the repo (a file's role, an API's shape, another seat's output), write the sentence as an
instruction to LOOK ("the subcommand may not exist yet; read `lib/` and adapt"), never as an
assertion of fact. Every seat above that beat its brief did it by reading the tree first. Two of
the three sibling seats' briefs also predicted work that had ALREADY landed by the time the seat
started, so a staggered wave's later briefs are stale by construction.

## See also

- `authoring-workflow-scripts`: the Workflow tool's own script-level traps.
- Your global instructions file (CLAUDE.md / AGENTS.md), model-tiering section if you keep one: who runs what.
