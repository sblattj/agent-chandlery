# Changelog

## 0.1.3 (2026-12-27)

### Added

- README: `--dry-run` is the first install step, every `npx` command names a release tag, a copy-only install without the CLI (with the `.chandlery.json` format), and why to copy rather than `--link` on a managed machine. A test keeps the README's tag equal to the package version.

### Fixed

- Skills find their own scripts and reference files in the folder their `SKILL.md` is in, whichever client folder that is. Before, most fell back to `~/.claude/skills/...`, so a Kiro or Codex install ran the Claude copy if one existed and found nothing otherwise. `SKILL_DIR` is no longer read.

## 0.1.2 (2026-12-24)

### Fixed

- `landing-stacked-github-prs`: never resolve a review thread that starts `Hold:`, and don't merge or fold past that pull request until the hold is lifted. The rule is at each step that resolves, retargets, folds or merges, with a command that reads the holds and a fresh check right before each merge. Before, folding a stack told the agent to resolve the child's open threads, holds included. This is an instruction to the agent, not a check in code.

## 0.1.1 (2026-12-24)

### Fixed

- `landing-an-approved-github-pr-blocked-by-threads`: an open review thread with a comment starting `Hold:` now stops the script (exit 7) before it replies, resolves, updates the branch or merges. Before, a hold you wrote yourself counted as settled, was resolved, and the PR could merge.
- A hold that appears mid-run stops it too: a thread the run had just resolved is opened again, and auto-merge is disarmed (and the PR taken out of a merge queue).
- A failed reply, resolve or auto-merge arm now stops the script instead of carrying on to the merge.
- The same script now reads every page of threads and comments instead of the first 100 and 50, and stops if a read fails or comes back short.
- Reply bodies are written next to the log, so setting `LOG` no longer breaks `--replies` when `/tmp/land-pr` is missing. Retry messages go to stderr instead of into the data being read.

## 0.1.0 (2026-12-18)

First tagged release: 42 skills under `skills/`, the link manifest, and the scrub check.

### Added

Seven bootstrap skills, scrubbed for public use (Fixes #3):

- `boil-the-ocean`: the completeness standard and the claim, evidence, verdict ladder.
- `ask-me`: ending a turn with a multiple-choice ask instead of stopping.
- `writing-seat-briefs`: the checklist for subagent dispatch prompts.
- `orchestrating-agent-seats`: fan-out, fan-in and seat lifecycle for an orchestrator.
- `authoring-workflow-scripts`: writing workflow scripts that fan out agent calls.
- `cdp-toolkit-recipes`: browser-driving recipes for forms, logins, uploads and checks.
- `build-single-file-html`: building self-contained single-file HTML pages.
