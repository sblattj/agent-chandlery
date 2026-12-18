## Rule 21: An issue-fix brief makes the issue's own failure case the acceptance check, and a seat's "remaining gap" is a scope claim

**A BRIEF THAT CLOSES A GITHUB ISSUE IS IN SCOPE FOR THE FAILURE CASE THE ISSUE REPORTS, AND THAT CASE IS ITS ACCEPTANCE CHECK. AND A "REMAINING GAP", "LIMITATION" OR "UNCERTAINTY" IN A SEAT'S REPORT IS A CLAIM THAT SCOPE IS UNFINISHED, NOT A CAVEAT TO RELAY.** Measured 2026-10-06 (agentic-coding-harness, issues #113 and #114, release 0.15.1). Two briefs went wrong in two different ways:
- The #113 brief scoped the fix to `ach run --json`, but the issue's own failure case was a 12-run parallel `ach trial --matrix`.
- The #114 brief listed the issue's race-free fix (`--listen-port 0`) only as "preferable if feasible". The seat shipped check-and-fail-safe and wrote that the race "remains".

The orchestrator reported both as limits "left open". The user asked *"why left open"*, and the orchestrator answered *"Neither was left open for a good reason"*. Fixing both took a second dispatch wave and release 0.15.2. Rules:

- **Paste the issue's reproduction (its command, input size and parallelism) into the brief as the acceptance check.** A seat proves the fix against that case, not against a narrower path the brief names.
- **Do not put the issue's proposed fix under "if feasible".** Either require it, or say why it is out of scope and say that the issue stays open.
- **Classify each gap the seat reports before relaying it.** An in-mandate gap goes back to the same seat with SendMessage. An out-of-mandate gap gets a new dispatch, or a NOT DONE line in your report that names the issue. Never relay it as "left open".

