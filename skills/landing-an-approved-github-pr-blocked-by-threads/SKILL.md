---
name: landing-an-approved-github-pr-blocked-by-threads
description: "Land an approved GitHub PR that is still BLOCKED, end to end: reply to and resolve every open review thread, update or fix a stale or conflicting branch, then merge (auto-merge if blocked) and wait until MERGED. Refuses with 0 approvals, a standing changes-request or an open \"Hold:\" thread. Triggers on: merge this PR, resolve the threads and merge, base branch policy prohibits the merge, BLOCKED with approvals, conversation resolution required, BLOCKED again after update, get this PR merged, land the PR."
---

## More triggers

resolve-pr-threads-and-conflicts-and-merge (old name), approved but can't merge, why won't it merge with approvals.

# Land an approved PR blocked by threads

`<skill-dir>` is the folder this `SKILL.md` is in, here and in the other files in this skill's folder: use that folder's absolute path (your client shows it, or it is where you read this file from).

One script takes an approved PR from BLOCKED to MERGED, and never merges one with 0 approvals, a standing changes-request or an open `Hold:` thread. Needs `zsh`, `gh` and `jq`.

## Do this

```bash
L="<skill-dir>/land.sh"
"$L" <pr> --dry-run                                     # repo = the cwd's (gh repo view); lists threads with no reply (exit 2)
"$L" <pr> -R owner/repo --dry-run                       # any other repo
"$L" <pr> -R owner/repo --replies replies.json          # post replies, resolve, update branch, merge, wait (default 600s)
```

`replies.json` is `[{"cid":"<thread's first comment databaseId>","body":"markdown"}]`. The dry run prints each thread URL; the id is the number after `discussion_r`. Log: `/tmp/land-pr/<repo>-<pr>.log` (override with `LOG=`).

Exit codes:
- 0: merged
- 2: threads still need a reply
- 3: conflicts
- 4: not merged within `--wait`
- 5: draft, closed or bad arguments
- 6: no approval yet, or someone's changes-request still stands
- 7: held by a `Hold:` review thread

## Holding a PR

Start a review comment with `Hold:` and leave the thread open. While it is open, the script exits 7 before it posts a reply, resolves a thread, updates the branch or merges, and names each hold with its link.

- **Which comment counts:** any comment in an unresolved thread, the first or a later reply, by anyone, you included. So a `Hold:` reply on a bot's thread holds it too.
- **What matches:** the comment's rendered text starts with `hold`, optional spaces, then `:`, in any capitals. Leading spaces and markup (`**Hold:**`, `## Hold:`, a list bullet) don't matter, and nor do zero-width characters or a full-width colon. A comment that opens by quoting a hold counts too. Any other opener doesn't, an emoji included, and nor does `hold` later in a sentence.
- **Resolved and outdated:** a resolved thread is lifted. An outdated thread that is still open holds.
- **How to lift:** resolve the thread on GitHub once the hold no longer applies, or edit the `Hold:` comment. Then rerun. `--replies` and `--resolve-unreplied` can't override a hold, and `--dry-run` exits 7 too.
- **Fails closed:** every page of threads and comments is read. If any read fails or comes back short, the script stops with exit 5.
- **Added mid-run:** the threads are read again before each reply, before and after each resolve, before the merge and arming auto-merge, and while waiting for the merge. A hold found then stops the run; replies and branch updates already made stay, a thread this run had just resolved is opened again, and auto-merge is disarmed (and the PR taken out of a merge queue). If the script loses sight of the threads or the PR while waiting, it disarms too and exits 5.
- **Limits:** only review threads count, not PR conversation comments or review summaries. After the script exits (`--wait 0`, or a timeout with exit 4) nothing watches for new holds, so an armed auto-merge can still land unless branch rules require conversation resolution; disarm it with `gh pr merge <pr> --disable-auto`. Auto-merge or a queue entry that was there before the run is reported, not touched, when the hold is found before this run tries to merge; after that it is disarmed along with this run's. A run that is killed leaves whatever it armed.

## What the script does

0. **Holds (exit 7):** checked first, see above.
1. **Conflicting (exit 3):** stops. Merge the base into the branch in a worktree (never rebase a shared branch), resolve, run the module's tests, push, rerun.
2. **BEHIND:** runs `gh pr update-branch`.
3. **Threads:** posts each reply and resolves the thread. It also resolves a thread whose last comment is already yours. For any other thread it stops with exit 2. Draft a reply per thread (what changed, with the commit link, or the reason it's a follow-up), get the user's OK on the text if they haven't seen it, then rerun with `--replies`.
4. **Approval gate (exit 6):** with no standing approval from someone other than the author, or any standing CHANGES_REQUESTED even next to an approval (latest APPROVED / CHANGES_REQUESTED per person, from the REST review list), it stops before merging or arming auto-merge. Green CI alone never lands a PR.
5. **Merge:** tries a direct merge with the repo's allowed method (it reads `allow_squash_merge`, then merge, then rebase). If refused, it arms `--auto` and polls. On timeout it prints the failing and pending checks plus `reviewDecision`.

## Why it's built this way (friction mined)

- **Approvals plus green CI can still be BLOCKED.** A branch rule with `requiresConversationResolution` blocks the merge while any thread is open. `gh pr merge` then says only "base branch policy prohibits the merge". Read the rule with GraphQL `refUpdateRule` (required approvals, code owners, conversation resolution, required checks).
- **Replies go to `pulls/<pr>/comments/<first comment id>/replies`**, and resolving uses the `resolveReviewThread` mutation with the `PRRT_...` node id. `gh pr comment` posts to the PR conversation, not the thread.
- **Arm auto-merge first** when only thread resolution is pending. It merges the moment the last thread closes: within about a minute of the last resolve on the first run, with no second command.
- **Never re-request reviewers or @mention them** to speed things up: re-requesting resets a standing approval. Draft a chat nudge for the user instead.
- **Fast-forward the local branch before merging the base.** A worktree was 5 commits behind its remote, and merging the base into it produced a conflict that doesn't exist on the real branch. Run `git merge --ff-only origin/<branch>` first.
- **Red CI after merging the base can be the base branch's fault.** A PR touching one UI test failed the bundle budget check, because an earlier PR had merged with that check red, and the base branch's own run skipped the UI job. Check the last PR touching the failing area (`gh pr view <n> --json statusCheckRollup`) before you debug your own diff. If the base is broken, fix it in its own PR, merge that, then update-branch.
- **Updating a BEHIND branch can re-block it.** Merging the base re-ran an AI review bot, which opened a fresh thread 20 minutes later:
  CI went green, then `mergeStateStatus` was BLOCKED again with 1 open thread. Recount unresolved threads after every push, not once.
- **Declining a bot finding:** start the reply with `Won't fix:` (or "by design"), then the reason. prxref-style reviewers read that
  opener as a decline and stop re-raising it; a reply like "invalid, because..." is not recognized.
- **Pre-existing or introduced?** Check the flagged line on the base before replying: `git show origin/<base>:<path> | grep -n '<code>'`.
  Same code on the base: `Won't fix: pre-existing. <base> already does X here (File.java:N); this PR only <what it changed>.` Anything the
  PR introduced gets fixed, then `Fixed in <sha>`. New code that follows an established base convention is neither: cite the convention and
  how often the base uses it, and flag it to the user as a judgment call rather than calling it pre-existing.
- **Stacked PR refuses the merge** (`This pull request is part of a stack and must be merged using the asynchronous merge REST API`,
  REST returns 403 too): use `merge-async` from `landing-stacked-github-prs`; it returned 202, then `merged` within 20s.
- **Polling needs retries.** One `Post .../graphql: EOF` killed a 40-minute wait; `land.sh` now retries transient gh errors.
- Repos with an identity rule against the merge button (it stamps a display name): don't use this script there. Fast-forward with `git push origin <branch>:<base>`.

## Related

- `checking-what-my-github-prs-need-and-from-whom`: who still has to approve (CODEOWNERS gaps) and which threads still await your reply.
- `opening-a-stacked-pr-sequence`, `landing-stacked-github-prs`: after a lower stacked PR lands, restack the next one, then run this.
