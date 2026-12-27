# agent-chandlery

**42 agent skills and a goal-state loop for Claude Code, Kiro and Codex.** Fan-out with verification, evidence-first PRs, stacked PRs, skill hygiene, and a goal file that keeps an agent working until the job is done with proof.

A chandlery is the shop that outfits a ship before it sails. This one outfits coding agents: plain `SKILL.md` folders any skills-aware client can load, plus a zero-dependency CLI to install them and run a goal loop.

```bash
npx github:sblattj/agent-chandlery#v0.1.3 install --client claude --client kiro --dry-run    # first: shows what it would write, and writes nothing
npx github:sblattj/agent-chandlery#v0.1.3 install --client claude --client kiro              # into ./.claude/skills and ./.kiro/skills
npx github:sblattj/agent-chandlery#v0.1.3 list
npx github:sblattj/agent-chandlery#v0.1.3 goal set "make the test suite pass" --success "npm test exits 0"
```

## What's inside

**Goal loops and verification**

| Skill | What it does |
|---|---|
| [`goal-file-autonomous-run-until-evidence`](skills/goal-file-autonomous-run-until-evidence/SKILL.md) (alias `goal-state`) | One goal file per project: objective, success criteria, a plan whose actions close only with Claim / Evidence / Verdict, a clock and turn budget, and a stop hook that keeps the agent going. |
| [`going-all-in-or-about-to-claim-done`](skills/going-all-in-or-about-to-claim-done/SKILL.md) | Maximal-ambition delivery gated by an evidence ladder before anything is called done. |
| [`fanning-out-a-verified-read-only-swarm`](skills/fanning-out-a-verified-read-only-swarm/SKILL.md) (alias `swarm`) | Read-only fan-out: split a question into small units, run them on cheap agents, verify every claim. |
| [`fanning-out-parallel-writers-with-verified-changes`](skills/fanning-out-parallel-writers-with-verified-changes/SKILL.md) (alias `xx`) | The write-capable swarm: fan out implementation units, verify, integrate. |
| [`writing-an-orchestrator-fan-out-prompt`](skills/writing-an-orchestrator-fan-out-prompt/SKILL.md) (alias `swarm-prompt`) | Write a ready-to-hand-off fan-out prompt for an orchestrator agent. |
| [`fitting-a-50-plus-task-fan-out-under-workflow-limits`](skills/fitting-a-50-plus-task-fan-out-under-workflow-limits/SKILL.md) (alias `swarm-unit-pack`) | Pack a 50+ unit fan-out into per-unit files so the workflow args stay small. |
| [`reading-overflowed-tool-output`](skills/reading-overflowed-tool-output/SKILL.md) (alias `big-tool-result`) | Read a tool result or workflow output that overflowed the context. |

**Working standards and seat orchestration**

| Skill | What it does |
|---|---|
| [`boil-the-ocean`](skills/boil-the-ocean/SKILL.md) | The default working standard: finish the whole job (real fixes, tests, docs, loose threads) and back every completion claim with Claim / Evidence / Verdict. |
| [`ask-me`](skills/ask-me/SKILL.md) | End a turn with multiple-choice next steps, evidence first, instead of just stopping. |
| [`writing-seat-briefs`](skills/writing-seat-briefs/SKILL.md) | The checklist for subagent (seat) briefs: cited facts, timeouts, check design, gated commands, output paths, worktree traps; one rule file per topic. |
| [`orchestrating-agent-seats`](skills/orchestrating-agent-seats/SKILL.md) | Dispatch, size, sequence and verify parallel subagents: result channels, commit-hook traps, reading a seat's report. |
| [`authoring-workflow-scripts`](skills/authoring-workflow-scripts/SKILL.md) | Write Claude Code workflow scripts: agent() schemas, fan-out limits, structured results. |

**Browser and HTML**

| Skill | What it does |
|---|---|
| [`cdp-toolkit-recipes`](skills/cdp-toolkit-recipes/SKILL.md) | Recipes for driving a real browser with cdp-toolkit: forms, logins and secrets, uploads, tabs, network, screenshots, and checking a submit really worked. |
| [`build-single-file-html`](skills/build-single-file-html/SKILL.md) | Build one self-contained HTML file (inline CSS, JS and assets) that opens anywhere. |

**Pull requests**

| Skill | What it does |
|---|---|
| [`proving-a-bugfix-pr-red-to-green`](skills/proving-a-bugfix-pr-red-to-green/SKILL.md) (alias `pr-ab-evidence`) | Red-to-green A/B proof that a bug-fix PR fixes the bug: same test, base vs fix. |
| [`walking-a-pr-logic-diff-in-request-order`](skills/walking-a-pr-logic-diff-in-request-order/SKILL.md) (alias `pr-logic-trail`) | A logic-only HTML walkthrough of a PR, ordered by the path a request travels. |
| [`checking-what-my-github-prs-need-and-from-whom`](skills/checking-what-my-github-prs-need-and-from-whom/SKILL.md) (aliases `pr-activity-since-push`, `pr-approval-gate`) | What each open PR needs and from whom: activity since your last push, CI, conflicts, CODEOWNERS gaps, draft, behind. |
| [`rereviewing-a-github-pr-after-reply`](skills/rereviewing-a-github-pr-after-reply/SKILL.md) (alias `pr-rereview-after-reply`) | Re-review after the author replies: check every claimed fix is really on the head. |
| [`landing-an-approved-github-pr-blocked-by-threads`](skills/landing-an-approved-github-pr-blocked-by-threads/SKILL.md) | Land an approved PR that's still BLOCKED: answer and resolve threads, fix conflicts, wait for CI, merge (never with 0 approvals or an open `Hold:` thread). |
| [`opening-a-stacked-pr-sequence`](skills/opening-a-stacked-pr-sequence/SKILL.md) | Open dependent PRs in the right order with the right bases. |
| [`landing-stacked-github-prs`](skills/landing-stacked-github-prs/SKILL.md) (alias `landing-stacked-prs`) | Land a stack of PRs one layer at a time. |
| [`scrub-and-open-issue`](skills/scrub-and-open-issue/SKILL.md) | Scrub internal identifiers from an issue, then file it as the repo owner, never a work account. |

**Skills and context**

| Skill | What it does |
|---|---|
| [`forge-skill-from-session-friction`](skills/forge-skill-from-session-friction/SKILL.md) | Turn what just happened in a session into a reusable skill by mining the friction. |
| [`auditing-skill-context-cost-from-session-logs`](skills/auditing-skill-context-cost-from-session-logs/SKILL.md) (alias `skill-diet-audit`) | Per-skill usage vs context cost from session logs, with trim suggestions. |
| [`ab-testing-whether-skills-still-trigger`](skills/ab-testing-whether-skills-still-trigger/SKILL.md) (alias `skill-trigger-ab`) | A/B whether skills still fire after changing their descriptions or overrides. |
| [`building-a-prompt-to-skill-hint-hook`](skills/building-a-prompt-to-skill-hint-hook/SKILL.md) (alias `skill-hint-hook`) | A prompt hook that ranks skills against the prompt and hints the best match. |
| [`measuring-claude-session-start-tokens`](skills/measuring-claude-session-start-tokens/SKILL.md) (alias `real-start-tokens`) | The real starting context of recent sessions, split by block. |
| [`measuring-what-a-kiro-agent-loads-into-context`](skills/measuring-what-a-kiro-agent-loads-into-context/SKILL.md) (alias `kiro-context-probe`) | What a Kiro CLI agent actually loads into context. |
| [`finding-claude-session-gating-logic`](skills/finding-claude-session-gating-logic/SKILL.md) | Why a Claude Code feature is refused: find the gate in the installed bundle. |
| [`watching-another-claude-session-live`](skills/watching-another-claude-session-live/SKILL.md) (alias `watch-claude-session`) | Find and follow another session's transcript. |
| [`relaying-a-go-ahead-to-another-claude-session`](skills/relaying-a-go-ahead-to-another-claude-session/SKILL.md) (alias `peer-relay`) | Relay a go-ahead to another agent session without sending a stale one. |

**Code understanding and visuals**

| Skill | What it does |
|---|---|
| [`querying-the-codebase-memory-graph`](skills/querying-the-codebase-memory-graph/SKILL.md) (alias `codebase-memory`) | Structural code questions over a code knowledge graph: callers, call chains, architecture. |
| [`indexing-a-repo-into-codebase-memory`](skills/indexing-a-repo-into-codebase-memory/SKILL.md) (alias `cbm-index`) | Index a repo into that graph the right way: survey, fitted ignore file, full mode. |
| [`building-a-local-html-visual-explainer`](skills/building-a-local-html-visual-explainer/SKILL.md) (alias `explaining-a-code-concept-from-source`, `explain-code-concept-from-source-with-snippets-and-handdrawn-svg`, `explain-concept`, `sketch-local-html-visual-explainer`, `sketch`) | Explain a code concept from real snippets: a quick text answer with a hand-drawn SVG, or a styled local HTML page linted in light and dark. |
| [`drawing-an-excalidraw-diagram-in-the-default-browser-from-generated-json`](skills/drawing-an-excalidraw-diagram-in-the-default-browser-from-generated-json/SKILL.md) | The default way to draw any diagram: generate an editable Excalidraw scene from code, merge it into the excalidraw.com tab over CDP without clobbering hand edits, lint clipped labels, export PNG/SVG (light or dark) with headless WebKit. |
| [`making-a-narrated-ab-screenshot`](skills/making-a-narrated-ab-screenshot/SKILL.md) (alias `narrated-screenshot`) | A self-explaining A/B screenshot with captions and a verdict. |
| [`recording-a-narrated-ab-proof-video`](skills/recording-a-narrated-ab-proof-video/SKILL.md) (alias `narrated-ab-video`) | A narrated A/B proof video from recorded browser runs. |
| [`diffing-web-app-aria-snapshots-a-vs-b`](skills/diffing-web-app-aria-snapshots-a-vs-b/SKILL.md) (alias `cdp-route-snapshots`) | ARIA snapshots of a list of routes through a CDP browser. |

**Reporting and environments**

| Skill | What it does |
|---|---|
| [`summarizing-what-someone-shipped-from-git-log`](skills/summarizing-what-someone-shipped-from-git-log/SKILL.md) (alias `work-overview-from-git-log`, `work-overview`) | A narrative overview of what one person shipped across local repos. |
| [`snapshotting-shipped-work-since-a-date`](skills/snapshotting-shipped-work-since-a-date/SKILL.md) (alias `evidence-dump`) | Dump shipped-work evidence (PRs, commits) into one folder for reconciling. |
| [`diagnosing-macos-disk-cpu-and-memory-usage`](skills/diagnosing-macos-disk-cpu-and-memory-usage/SKILL.md) | Read-only macOS disk, CPU and memory diagnosis with bounded scans, retained partial results and APFS allocation caveats. |
| [`reproducing-a-windows-bug-in-a-fusion-vm-from-a-mac`](skills/reproducing-a-windows-bug-in-a-fusion-vm-from-a-mac/SKILL.md) (alias `windows-vm-repro`) | Reproduce Windows-only bugs from a Mac through a Parallels VM. |

`chandlery list` shows what this version ships. Every skill is a plain folder: it works without the CLI.

## Install

Not on the npm registry yet, so it runs straight from GitHub. Every command here names a release tag (`#v0.1.3`): without one, `npx github:...` runs whatever `main` holds at that moment. To update, change the tag.

**Look first.** `--dry-run` prints each skill and where it would go, and writes nothing:

```bash
npx github:sblattj/agent-chandlery#v0.1.3 install --client claude --dry-run
```

**Per project** (copies, so the repo carries them):

```bash
npx github:sblattj/agent-chandlery#v0.1.3 install --client claude    # .claude/skills/
npx github:sblattj/agent-chandlery#v0.1.3 install --client kiro      # .kiro/skills/
npx github:sblattj/agent-chandlery#v0.1.3 install --client codex     # .agents/skills/
npx github:sblattj/agent-chandlery#v0.1.3 install --only goal-state --dry-run    # old short names still work as aliases
```

**For your user** (all projects): add `--scope user` (`~/.claude/skills`, `~/.kiro/skills`, `~/.codex/skills`).

Install never overwrites a skill folder it didn't create (it marks its own with `.chandlery.json`) unless you pass `--force`.

### Copy only, without the CLI

A skill is a plain folder, so you can clone one tag, read what you're about to run, and copy it:

```bash
git clone --depth 1 --branch v0.1.3 https://github.com/sblattj/agent-chandlery ~/agent-chandlery-v0.1.3
mkdir -p .claude/skills
cp -R ~/agent-chandlery-v0.1.3/skills/building-a-local-html-visual-explainer .claude/skills/
printf '{ "source": "agent-chandlery", "version": "0.1.3" }\n' > .claude/skills/building-a-local-html-visual-explainer/.chandlery.json
```

For another client or for all projects, swap `.claude/skills` for a folder from [Clients](#clients). Copy into a place that doesn't already have that skill: onto an existing folder, `cp -R` nests a second copy inside it. A few skills use a sibling's files (the two `fanning-out-...` skills and `fitting-a-50-plus-task-fan-out-under-workflow-limits` share one engine), so copy those together.

The last line writes `.chandlery.json`, which marks the folder as chandlery's:

```json
{ "source": "agent-chandlery", "version": "0.1.3" }
```

A later `chandlery install` then treats the folder as its own and replaces it, local edits included. Without the file it skips the folder.

### Copy or link

On a managed machine, copy (the default). A copy changes only when you install or copy again. `--link` symlinks the skill folders to a clone, so whatever changes the clone (checking out another tag, or `git pull` on a branch) changes the scripts your agent runs, with no review step. If you want that anyway, link from a clone you keep (not through `npx`, which would link into npm's cache):

```bash
node ~/agent-chandlery-v0.1.3/bin/chandlery.mjs install --client claude --scope user --link
```

For `chandlery` on your PATH, run `npm link` inside the clone.

**Dotfiles-style linkers:** `manifest.json` lists `skills/* -> ~/.claude/skills/` with paths relative to the manifest, for linkers that accept extra manifests.

## Goal state

```bash
chandlery goal set "Ship the parser fix" --success "npm test passes" --max-minutes 240
chandlery goal plan add a1 "failing test first"
chandlery goal act a1 done --claim "test fails before the fix" --evidence "node --test: 1 fail" --verdict pass
chandlery goal complete --summary "fixed" --evidence "npm test: 48 pass"
chandlery goal hook install          # Claude Code Stop hook: keep going while the goal is active
```

The CLI is the only writer, so the rules hold:

- an action is `done` only with a claim, evidence and a passing verdict;
- the goal completes only with evidence and no open actions;
- `block` needs a concrete blocker only a human can clear;
- the budget (8 hours per window by default, optional turn and token caps) wraps up at 80% with one handoff turn, then pauses;
- ten turns with no plan change pauses a stalled run.

State lives in `.chandlery/goal.json` (atomic writes, mode 0600) with an append-only ledger beside it. Full reference: [skills/goal-file-autonomous-run-until-evidence/SKILL.md](skills/goal-file-autonomous-run-until-evidence/SKILL.md).

The design comes from [opencode-goal-pro-max-complete-plugin](https://github.com/sblattj/opencode-goal-pro-max-complete-plugin), a session-scoped `/goal` plugin for OpenCode by the same author, rebuilt here to be client-neutral: a file, a CLI and a stop hook instead of a host plugin API.

## Clients

| Client | Project dir | User dir | Keep-going hook |
|---|---|---|---|
| Claude Code | `.claude/skills` | `~/.claude/skills` | `chandlery goal hook install` (Stop hook) |
| Kiro | `.kiro/skills` | `~/.kiro/skills` | run `chandlery goal turn` at the end of a turn |
| Codex | `.agents/skills` | `~/.codex/skills` | run `chandlery goal turn` at the end of a turn |

## Development

```bash
node --test test/*.test.mjs
node scripts/scrub-check.mjs        # public-repo leak gate: home paths, tracker ids, emails, tokens; plus your local term list (SCRUB_EXTRA, SCRUB_BLOCKLIST or ~/.config/scrub/blocklist.txt), whose hits print file:line, never the term
```

Node 18 or newer, no dependencies. Each skill is a folder with a `SKILL.md` whose frontmatter `name` matches the folder and whose `description` stays under 600 characters, because every description sits in every session's context.

## License

MIT
