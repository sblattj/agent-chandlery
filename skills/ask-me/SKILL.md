---
name: ask-me
description: "Surface every real user decision as short, plain-language multiple-choice options, ending with a yes/no choice on the proposed plan."
---

The user fired this because the output got long and it stopped being obvious where their
call is needed. Cut the prose. Ask.

If they passed words after the command, scope the forks to that topic only.

## Do this

1. Scan the live context for open forks. Do NOT read files or run tools first: everything
   you need is already in context, and a tool call here is just another dump.
2. Rank forks by how much the answer changes the work.
3. Fire ONE `AskUserQuestion` call: the top 1-3 forks, then the plan chip last.
4. On answers, state the plan in one line and start. No second approval round.

## What counts as a fork

Ask only when a different answer changes what you do next.

- A real branch you cannot settle from their stated rules.
- An assumption you already made silently. Surface it with your assumption recommended.
- Something you were about to skip, defer, or work around.

Not a fork; decide it yourself:

- Anything their CLAUDE.md, a memory, or the repo already answers.
- Style or naming with a conventional default.
- A status update. That is not a question.
- Anything you could verify yourself in under a minute. Go verify it.

## Word limits (hard)

- Max 4 questions total, plan chip included.
- Question: one line, under 15 words, ends in a question mark.
- `header`: 12 characters max, tool limit.
- Option `label`: 1 to 5 words.
- Option `description`: one line, under 15 words. Give the consequence, not the definition.
- Plain words only. No jargon, no file paths, no function names, no acronym they have not
  used themselves. If a term needs a clause to explain it, the term is wrong.
- No em dashes, no en dashes. No word the user's instructions ban.

## Recommendation rule

Every question puts your pick FIRST, labeled `(Recommended)`. No pick means you have not
thought hard enough. Think again.

## The plan chip: always last, always present

- question: `Do this next: <one line, plain words>?`
- header: `Plan`
- options: `Yes, go (Recommended)` and the single likeliest change they would make.

The tool adds "Other" on its own. Do not add a third catch-all option.

When nothing is blocking, this chip is the entire call. Do not pad it with filler
questions.

## Shape

Bad (one wall of jargon with no pick):

> Should we use a repository pattern with dependency injection for the persistence layer,
> or keep direct DB calls inside the route handlers?

Good:

- header `Data layer`
- question `Keep database calls inline, or split them out?`
- options `Keep inline (Recommended)` / `Split them out`

## Then

One line naming what you will do. Start work. Do not re-summarize the output that
triggered this.

## Approving a document (detail)

Asking the user to approve a spec, a plan, or a list of deviations is a fork too, and the
document is not the evidence. Before the call:

1. Check every claim the document makes about existing code against that code.
2. Write a plain-words summary as visible text: what it changes, and for each departure
   "it said X, X cannot work because Y, so we do Z".
3. Use no term the user has not used. Never make "read the file" the only way to answer.

Why: a 318-line spec was once approved unread after "what do you recommend?", and 7 of its
claims could not work as written. A later jargon list of those 7 drew "what is the simple
translation?".

The question tool shows only the question and its options, so write the evidence a choice
depends on as visible text BEFORE the call, and never point at findings "below". The dialog
also does not survive the session ending: if the session dies before an answer, the visible
text is the only copy of the question. Measured 2026-09-05: a resumed turn
said only "Picking up at item 5." and asked; the session ended before an answer, and when the
user came back five weeks later they had to ask "what was the q?" twice. When you act on an
answer that arrives after a long gap, re-check the live state the question was about first; in
that same session one pending item had been fixed by another session and two services had been
unloaded in the meantime. A
`(Recommended)` label claims the option's downside is small: run the check that could break
that claim on data already in hand first, and state the recommended option's own downside
next to the alternatives'.

## When the recommended option is irreversible, and when the ask times out

Build the recommended option before you ask, where it can be undone. For a history rewrite,
build it on a throwaway branch. For a push, send, or migration, do a dry run. Then the ask
reports measured results, not a forecast. Measured 2026-10-10 (prxref):
the scrubbed history was built on a throwaway branch first, so the ask said "0 conflicts,
55-line diff, the push hook scan finds 0 hits". One window earlier, the same session labelled
"Push and create a PR (Recommended)" without running the leak scan, and the push was then
blocked by that scan.

An ask that gets no answer within the tool's window is not a yes. The tool's own reply says
to "proceed using your best judgment". Before an irreversible or outward step (push, history
rewrite, send, delete, release), do not pick a default. Do only the work that every option
shares. Write down where to resume. Then end the turn with the question restated as visible
text, with the options and the evidence. In that session the ask timed out three times. After
the third, the session did only option-shared work and restated the question. The user
answered "1" on their return, and nothing had to be undone.
