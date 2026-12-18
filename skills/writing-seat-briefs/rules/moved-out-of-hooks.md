## Rules moved out of hooks (2026-09-30 audit)

These were hook advisories. They had too few real fires to justify a hook, but the advice still holds:
- **Mutation testing needs a carve-out.** Never pair "do not modify source" with "verify with a mutant". Give the seat a scratch copy or an explicit carve-out. Revert a mutant by re-applying the inverse edit, never `git checkout --`, which also wipes the seat's real edits.
- **A mechanism's NAME is a claim separate from its traced behaviour.** For example, "debounce" claims the timer resets, while `if (timer) return;` is a fixed window. Name the property the word asserts and cite the line, or describe what the code does instead.
- **A fix directive's "so that Y" is a hypothesis.** Verify Y before you send the directive to a seat.
