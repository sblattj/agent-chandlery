# Changelog

## Unreleased

### Fixed

- The Excalidraw and narrated A/B video skills install on Bun 1.3 again. Their `bun.lock` files used `lockfileVersion` 2, which only Bun 1.4 and later can read; version 1 works on both.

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
