# cdp-toolkit recipes: tabs and sessions

Tabs and sessions: reload wedges, human co-driving, one writer, leases, `new_page` timing, throwaway tabs, stale targetIds.

An "above"/"below" pointer that isn't in this file points at a sibling file: `grep -n '^##' ~/.claude/skills/cdp-toolkit-recipes/references/*.md`.

## `navigate_page{reload: true, ignoreCache: true}` can wedge a renderer permanently, prefer a plain navigate to the same URL

Measured 2026-08-31 (~6 min, unrecoverable). The call returned
`waitedFor: "navigate-only"` with **empty `url` and `frameId`**, and from then on
every CDP call against that target timed out on `Runtime.enable` / `Page.enable`.
The tab had to be closed; nothing recovered it.

`navigate_page({url})` to the **same address** never did this across the whole
session. So:

- Reach for a plain `navigate_page({url})` when you just want fresh state.
- Keep `reload: true` for the cases that genuinely need it (notably
  `list_network_requests`, which records nothing without it; see that section).
- **Treat an empty `url`/`frameId` in the response as a wedged renderer, not a
  slow one.** Retrying is wasted time; close the tab and open a new one.

## A human co-driving the same tab changes ALL your assumptions, re-read before every act

When the user is actively clicking in the tab you're automating (they can see it, it's their browser), three symptoms appear that each masquerade as a bug:

- **`Runtime.enable`/`evaluate_script` timeouts** while they're mid-interaction (e.g. inside a payment processor step). Not a wedged page; retry after a beat.
- **Your staged multi-step flow silently vanishes** (they navigated the tab elsewhere). Re-stage without complaint; don't diagnose "the form reset itself."
- **Work you think is pending is already DONE** (they clicked the final button). Before re-driving or re-diagnosing, re-read the outer page state (`innerText` for a success banner / re-check the balance): re-observe before asserting, applied to a live tab.

Rule: in co-driven mode, treat every held assumption as stale after ANY gap; verify outer state with one cheap read before each action, and prefer telling the user "it's staged, click X" over racing them for the same click.

### `Runtime.enable` AND `Page.enable` BOTH timing out, repeatedly, on ONE tab = the user is in it. Ask; don't climb the diagnostic ladder

The note above covers a *transient* timeout mid-interaction. The costlier version (a multi-step
wizard the user was filling out at that moment): **every CDP
domain refuses to attach on that one target, for minutes, while the browser itself is perfectly
healthy.** `list_pages` returns every tab instantly and the target is right there in the list, but
`evaluate_script`, `take_screenshot`, and even `handle_dialog` all die at 15s on `Runtime.enable` /
`Page.enable`.

The trap is that this fingerprint is nearly identical to two real failures the skill tells you to
chase, so you escalate down the wrong ladder:

- It reads like a **blocking JS dialog** (which does freeze the renderer) → so you reach for
  `handle_dialog`, and it too times out on `Page.enable`, proving nothing.
- It reads like the **display-asleep** case → so you shell out to `screencapture`, which succeeds but
  shows whatever app is frontmost (a terminal, not the browser), proving nothing either.

**Disambiguate in ONE step instead:** if `list_pages` is instant and healthy while a *single* target
refuses every domain, the browser is fine and that tab is not wedged; a human has it. Do NOT quit or
relaunch the browser (you would destroy an in-progress form and any unsaved session). Say so and ask: "the tab
stopped answering automation: are you in it right now?" Six calls and ~8 minutes went to the two
ladders above before that one question resolved it. Corollary: the timeouts end the moment they step
out, and the SPA's route token may have changed while they navigated, so **re-read the current step
before acting** rather than resuming from where you think the wizard was.

### Same `Page.enable`/`Runtime.enable` wedge, but it's YOUR hung promise, not a human, close+reopen recovers it

The section above is the human-in-the-tab case (don't close their tab). There is a
second cause with the identical fingerprint (every CDP domain times out on
`Page.enable`/`Runtime.enable` for one tab) that you CAN and should fix, because
you own the tab: **a never-resolving in-page promise wedges the whole renderer.**
A `fetch`/websocket call that hangs forever (e.g. a Stream `channel.sendMessage`
to a dormant channel that never resolves) can leave the tab so wedged that
`evaluate_script`, `take_screenshot`, and even attaching after `list_pages` all
die at 15s on `Page.enable`. Measured 2026-08-20: two unattended automation tabs
(one on each of two marketplace sites) were each wedged by hung `sendMessage`
promises left over from a prior run and refused every call.

**Recovery: `close_page` the wedged tab, then `new_page` to the same site URL.**
The logged-in session cookies persist, so the fresh tab is authenticated with no
re-login. Reopening also PERMANENTLY discards the hung promises, so any duplicate
side effect they would flush later (a duplicate message, a double submit) is gone
once the tab is recycled. Disambiguate from the human-in-tab case first: if you
KNOW no human is in this tab (an unattended automation tab you opened), the wedge
is almost certainly your own hung promise; recycle it. If a human might be in it,
ask before closing, or you destroy their in-progress work.

## One browser, one writer

**Only ONE agent or seat may drive Chrome at a time, per session.** Every cdp tool resolves its
target via `target: active`, which means tab index 0, so two concurrent seats each opening a
"throwaway" tab end up reading and clicking in each other's tab. Nothing errors: you get plausible
output from the wrong page, which is the worst possible failure shape for a read you intend to act
on. Near-miss: a research seat was dispatched with browser tools while another seat was
still walking profiles on a social site in the same browser instance. The fix is a hold-and-release protocol:
give the second seat only its non-browser work up front, tell it explicitly not to call any
`mcp__cdp-toolkit__*` tool yet, and send it a short release message once the first seat finishes.
A seat that finishes its other work before release should write its partial findings and ack
rather than idling.

## `new_page` with `claim: true` (via `call_tool`) mints a lease you must pass on EVERY later call to that tab

An **explicit** claim (`claim: true` on `new_page`, or `claim_page`) returns a `lease` token, and from
then on every call touching that tab (`navigate_page`, `evaluate_script`, `take_screenshot`,
`close_page`) must carry `lease: <token>`. Omitting it fails with `target '<id>' ... is leased by
'<label>' (pid N). Pass that lease's token as the 'lease' argument` even though YOU are the process
that claimed it. The error is clear and costs only one round trip, but it is a round trip on every
claimed-tab flow (burned 2026-08-21, a dashboard verify: `call_tool {name:"new_page", arguments:{claim:true,label:'dash-verify'}}`
then a lease-less `navigate_page`).

Two ways to not pay it: (a) capture the token from the `new_page` result and thread it through every
call in the flow; do this when you need the tab protected from other processes, which is the point
of claiming; or (b) **don't claim at all**: without `CDP_REQUIRE_LEASE`, an unclaimed tab this
process opened needs no token, and holding its `targetId` is enough. Claim when another agent or the
user might grab the tab; otherwise `call_tool {name:"new_page", arguments:{ url }}` + the returned `targetId` is the cheaper habit.

**`release_page` takes exactly ONE of `lease` or `target`, never both.** Passing both fails with
`release_page takes exactly one of 'lease' ... or 'target'`. To release a claimed tab, pass
`call_tool {name:"release_page", arguments:{ lease: <token> }}` only (2026-10-01).

**`release_page` on a tab you opened with `new_page {claim:true}` CLOSES the tab.** It returned
`{"released": true, "closed": true}` right after the tab had been activated to show the user a
logged-in page, so the user saw it vanish (2026-11-03). To hand a tab to the user, either open it
WITHOUT `claim` from the start, or open a fresh unclaimed `new_page` with the same URL before
releasing the claimed one. Releasing is cleanup, never "hand off".

## `claim_page` fails after `ENOSPC: no space left on device`: a ZERO-BYTE lease file is left behind

When cdp-toolkit runs in a container behind an MCP gateway and that container's disk fills (OrbStack shares one VM disk across all containers), a
`claim_page` write dies with `Error: ENOSPC: no space left on device, write` and leaves an empty
`/tmp/cdp-toolkit/lease-chrome-<targetId>.json` inside the `cdp-toolkit` container. After space is
freed, claims on that tab still fail because the empty file reads as a lease. Fix, in order: free
space (`docker builder prune -af` freed 23 GB on 2026-10-19; check `df -h` inside the container),
then delete the zero-byte lease file (`docker exec <container> find /tmp/cdp-toolkit -name 'lease-*.json' -size 0 -delete`), then claim again.

## `new_page` does not await navigation

`call_tool {name:"new_page", arguments:{ url }}` opens the tab and returns **immediately** (navigation not awaited). Follow with `navigate_page({ target: <id>, url, waitUntil: 'load' })` before any snapshot/screenshot, or you'll act on a blank/partial page. `waitUntil` supports `'load'` | `'domcontentloaded'` only; no `networkidle`.

**The costume that does not look like a blank page: `about:blank` has an OPAQUE ORIGIN, so every storage call throws.** A tab that never landed its url is not merely empty, it has no usable origin, and `localStorage`/`sessionStorage`/`document.cookie` reject with `SecurityError` rather than returning nothing. That error is a STRING, so a probe that greps its own output for a sentinel finds no sentinel and reports **clean**. The tab looked fine, the tool returned normally, and the check proved nothing. Two rules, both cheap: print `location.origin` (never `location.href`, which reads `about:blank` and is easy to skim past) before any storage access, and give every absence-check a CONTROL arm that must SUCCEED, so a run where the read never happened is distinguishable from a run where the value was genuinely absent. Same family as the empty-`{}` trap at the top of this file: the failure returns a plausible value instead of erroring.

## Claiming a tab the user has open: allowed when their rules say so and it helps with what they are doing

Some users want help in the tab they are already on (check their AGENTS file; without such a rule, stay
in tabs you opened). When it is allowed:

- Claim it only for the task the user is doing in that tab. Unrelated work gets its own `new_page`.
- Find it with `list_pages`, match the full URL, then `claim_page` that explicit targetId. Never `active`,
  never `title:`.
- Re-read the page before each act: the user may have typed or clicked since your last read.
- Don't navigate away from or reload a page they are part way through. Submitting, sending or paying
  still needs the same approval as anywhere else.
- When done, `release_page` and leave the tab open. Never `close_page` a tab you did not open.

The sections below are about every other case: a subagent seat, a verification pass, unrelated work.

## Don't disturb a live edit, verify in a throwaway tab

When the user is mid-edit in a tab, read-only calls (`list_pages`, `take_snapshot`, `take_screenshot`) are safe, but do any **verification navigation in a `new_page` tab** and `close_page` it after. Never `navigate_page` their active edit tab out from under them.

**A seat cannot tell which of the user's tabs matter, so NAME the off-limits ones in the dispatch.** `active` (the default target on every tool) resolves to tab index 0, which is whatever the user last focused, so on a busy browser grabbing the wrong tab is a coin flip rather than an edge case, and the wrong tab produces plausible output instead of an error. Two halves, both required: the dispatch prompt lists the exact tabs/URLs that are off limits in literal terms ("do not navigate, reload, click, or type in any tab already on `<url>`"), and the seat does 100% of its own driving in a `new_page` throwaway it opened this flow, closed at the end. A tab the seat did not create this flow is never its tab, however well the URL matches, unless the dispatch names that tab as the one to help in (see the targetId section below). A seat that answers a no-disturb instruction by opening its own scratch tab did the right thing, not a workaround.

## Re-verify a long-held targetId before acting, it can resolve to a different (or sensitive) page

A `targetId` grabbed earlier is not a stable semantic handle. Tabs close,
navigate, and reorder, and `active` / `index:N` re-resolve on every call. After
any gap, the id may point to a different and potentially sensitive page.

**Rule:** before reusing a non-fresh targetId for any write/`evaluate_script`, cheaply confirm it's still the page you mean (`list_pages`, or a one-line `evaluate_script` returning `location.href` + `document.title`) and match the URL/title. If it drifted, open your own throwaway `new_page` and use that id. For multi-step flows prefer a dedicated `new_page` you control over holding the user's pre-existing tab id across many turns. The cost of one `list_pages` is trivial next to acting on the wrong tab.

If a call reports `no target with id`, do not adopt a pre-existing tab merely
because its URL looks similar. Open a fresh throwaway tab and repeat the
authorized navigation there. A tab not created for the current flow remains
out of scope unless the user explicitly identifies it or their rules allow
claiming it to help with what they are doing there (section above).

**A `navigate_page` RELOAD can land on a DIFFERENT page, re-assert `location.href` after every reload on a multi-page portal.** On a portal whose URL carries page state (seen live on a hosted portal with `page=<name>` in the query), a `navigate_page({ action: 'reload' })` came back on a *different* page (`page=Update%20Profile` instead of the form page), so the next probes read an unrelated DOM and came up empty ("no field1"), which looked like a broken selector rather than a moved page. Distinct from the targetId-drift rule above: the id was fine, the PAGE changed under the reload (a stale URL param / server redirect / session default). Rule: after any reload on a portal that fans out across pages, cheaply re-assert you are where you think (one `evaluate_script` returning `location.href` plus a page-identifying node) before reading, and re-`navigate_page` to the intended URL if it drifted.

**Two rules earned verifying a local dashboard while the user was in the same browser.** (1) **Open a throwaway `new_page` and hold ITS explicit targetId from your first call**, rather than leaning on `target: active` and re-resolving later. The browser is a live workspace: mid-run the user closed the agent's tab, opened an unrelated login, and the browser restarted, leaving `list_pages` empty and costing about 6 calls to re-establish a working tab. An id you created is cheap to recreate when it dies; a habit of re-resolving is what walks you into someone else's tab. (2) **Never RESOLVE a target by title when a tailnet or staging copy of the same app may be open.** The same dashboard was up on a tailnet URL in two of the user's own tabs with a byte-identical `document.title`, so `title:<substr>` would have matched the user's tab and driven it, with no error and plausible output. Resolve by the targetId you created, or by a full URL including host and port. (Distinct from the confirm-before-reuse rule above: matching URL AND title is fine as a check that an id you already hold is still the page you mean; it is never a way to FIND the page.)
