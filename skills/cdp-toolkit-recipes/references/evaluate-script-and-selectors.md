# cdp-toolkit recipes: evaluate script and selectors

`evaluate_script` and reading/selecting the DOM: invoke-don't-define, timeouts and loops, backgrounded tabs, heavy walks, sentinels, visibility checks, selectors, coordinates, per-row ids.

An "above"/"below" pointer that isn't in this file points at a sibling file: `grep -n '^##' ~/.claude/skills/cdp-toolkit-recipes/references/*.md`.

## A read came back too early: every cdp call acts ONCE and returns, nothing auto-waits or retries

The single cause behind most "the page handed me a plausible lie" entries in this file. Every
`mcp__cdp-toolkit__*` tool dispatches its command, takes the immediate result, and returns. There is
no auto-wait, no settle, no retry, and no page-is-idle milestone at all (`waitUntil` accepts `load`
and `domcontentloaded` only). A return value means "the command was issued, and this came back at
that instant", never "the page has finished reacting".

So anything the PAGE does asynchronously on its own can still be in flight when your call returns:
its own `init()` / hydration after a reload, native `loading="lazy"` image fetches, a route-change
fetch, a navigation. The next call reads mid-flight and returns a value that is real, plausible, and
wrong, with nothing erroring anywhere. That silence is the whole problem: a raced read is
indistinguishable from a correct read of a different truth.

The rule: after any call that kicks off asynchronous page work, spend ONE cheap call waiting on a
sentinel the async work itself produces (a rendered row, `img.complete && img.naturalHeight > 0`, a
network row, a string via `wait_for`), and only then read. Verify by that sentinel, never by the
previous tool's own return value.

**`call_tool {name:"mock_request", arguments:{reload: true, ...}}` returns as soon as the reload is ISSUED, before the page's own
async `init()` has run.** The mock arms correctly and the reload really happens, so nothing errors,
but a DOM read in the very next call races the real render and can report the pre-init shell (an
empty list, default state, the previous data) as though that were the mocked result. Do not read in
the call immediately after a reload: `wait_for` a string only the RENDERED view contains (never one
that also sits in the static shell), or poll for a sentinel node, then read.

Its other costumes, each with its own recipe below: `new_page` does not await navigation; scripted
scroll does not trigger native lazy loading; `list_network_requests` reads a buffer nobody recorded;
a wizard step's own initializer overwrites a field set in the same tick.

## Driving a live browser: capture the baseline at runtime, never inherit one

A literal list of tab ids is stale as soon as the user opens or closes a tab.
Step zero of any session touching a live browser is `list_pages`, saved
verbatim. Diff every after-the-fact safety claim against that runtime capture,
not against a list copied into a brief. Treat every pre-existing tab as private
and out of scope unless the user explicitly places it in scope.

## `evaluate_script`: invoke, don't just define (the empty-`{}` trap)

> **Worth GATING, not just documenting.** A PreToolUse hook on `mcp__cdp-toolkit__evaluate_script`
> (and on `call_tool` wrapping it) can DENY a bare function literal sent with no/empty `args`
> before it reaches the browser, with deny text that carries both working forms. Why a hook: this
> section, plus a duplicate of it in another skill's verify phase, was written FROM the 2026-08-20 incident
> and then lost again on 2026-08-21 to the identical mistake on the identical task (three probes,
> about 3 cycles). Twice-written, twice-violated is the threshold for enforcement. **If you hit such
> a deny, do not "work around" it** by rephrasing until it passes: the deny is right, take form 1 or
> form 2 below.

**First, the parameter is named `expression` (a string), not `function`.** Passing `function:` (the
shape the Agent/StructuredOutput tools use) errors `evaluateScript: 'expression' must be a non-empty
string`; the JS goes in the **`expression`** field as a string.

With **no `args`**, cdp-toolkit evaluates `expression` as a **raw expression**. A bare arrow/function literal therefore evaluates to the *function object* (returned as `{}` or a CDP description string); it is **never called**. You get `{}` and wrongly conclude the page query failed.

**Misattribution guard (the `{}` sends you chasing the wrong theory):** this is origin- and option-independent: the *same* bare `() => {...}` returns `{}` on a `file://` page, on `http(s)`, and with or without `returnByValue`. So a `{}` from a bare literal is ALWAYS the un-invoked-literal bug, never a page-origin quirk or a serialization/`returnByValue` problem. Don't "fix" it by switching to a raw expression *because the page is `file://`* (a real 2026-08-20 misread during a verify pass: three `() => {...}` probes returned `{}`, blamed on `file://` + `returnByValue`); the raw expression worked only because it is actually invoked. Wrap in an IIFE, or use the raw expression, for the reason below, not the origin.

This bites **`async` functions too**: `async () => {...}` with no args also returns `{}` (easy to misread as "the page wasn't ready"). The two forms have **opposite, mutually-exclusive** requirements: pick one, never mix:

- **No `args` → wrap in an IIFE that calls itself:** `(() => { ... return value; })()` or `(async () => { ... })()`.
- **Passing `args` → bare function literal, NOT an IIFE:** `(name) => { ... }`. cdp-toolkit invokes it on `globalThis` with the args. **An IIFE *plus* `args` throws** `Runtime.callFunctionOn: Given expression does not evaluate to a function`; the IIFE already evaluated to a Promise/value, so there's no function left to call with the args.

```js
// no args:
() => { return document.title; }              // WRONG, returns {} (defined, not called)
(() => { return document.title; })()          // RIGHT (sync)
(async () => { return document.title; })()    // RIGHT (async, still needs the IIFE)

// with args: ["x"]:
(name) => { return find(name); }              // RIGHT, bare literal, cdp calls it with args
(async (name) => { return find(name); })()    // WRONG, IIFE + args → "does not evaluate to a function"
```

**Empty `args: []` is the trap within the trap:** an empty array counts as *no args*, so a bare literal passed with `args: []` is still **not invoked**: you get `{}` (burned live). Rule of thumb: if you don't need args, just use the IIFE (it always works); only pass `args` when it's actually non-empty.

Returns must be **JSON-serializable**. DOM nodes/functions come back as a description string, not the value; return primitives/plain objects (ids, `src`s, rects, booleans), never elements.

**No jQuery-style pseudo-selectors: `querySelector`/`querySelectorAll` are plain CSS, `:has-text()` and friends throw a `SyntaxError`.** Finding a button by its visible text needs `Array.from(document.querySelectorAll('button')).find(b => /pattern/i.test(b.innerText))`, not a selector string like `'button:has-text("Foo")'` (jQuery/Playwright syntax, not valid CSS; `querySelector` throws `Failed to execute 'querySelector' on 'Document': ... is not a valid selector`).

**A post-action modal can hide the state you are trying to verify.** If an
immediate DOM count suggests that a send or write failed, take a screenshot and
check for an overlay before retrying the action. When matching localized button
text, account for typographic punctuation rather than assuming ASCII.

## A CSS id that starts with a digit throws, use the attribute form

Framework-generated ids are often random alphanumerics like `1y08ra`, and a bare
`#`-selector on one is a **syntax error**, not a miss:

```js
document.querySelector("input#1y08ra")      // throws: not a valid selector
document.querySelector('input[id="1y08ra"]') // works
document.querySelector("input#" + CSS.escape("1y08ra")) // also works
```

The failure surfaces as an exception from `evaluate_script` rather than as an empty
result, so it reads as a broken snippet rather than as a bad selector. **Default to
the attribute form for any id you did not author**; it costs nothing and is immune
to leading digits, colons, and dots alike.

## Reading a list's per-row ids: associate by ROW, never by index

When scraping records whose ids live in per-row links, **do not collect links
and index them positionally against visible rows.** DOM order can diverge from
visual order after virtualization or pagination, silently navigating to the
wrong real record.

Walk UP from each link to the ancestor that also carries the row's own text, and return them paired in one pass:

```js
(() => [...document.querySelectorAll('a[href*="itemId="]')].map(a => {
  const id = new URL(a.href).searchParams.get('itemId');
  let n = a, rowText = '';
  for (let i = 0; i < 8 && (n = n.parentElement); i++) {
    const t = (n.innerText || '').replace(/\s+/g, ' ').trim();
    if (/\$\d/.test(t) && t.length > 15) { rowText = t; break; }   // row-ish: has an amount
  }
  return { id, rowText: rowText.slice(0, 90) };
}))()
```

Sanity-check the pairing against something you already know (a date or amount from the list view) before acting on any id.

## A comma "fallback" selector clicks the FIRST match in DOCUMENT order, not your first preference

`document.querySelector('a, b, c')` is **one selector**: it returns the earliest element in the
document that matches ANY member. It is not an ordered try-list, so a broad member such as a bare
`button` overrides every specific member you wrote before it whenever that generic element happens to
sit higher in the DOM.

Burned live 2026-08-28 on a portal login:
`click('button[type="submit"], [data-testid="goButton"], button')` returned
`clicked: true` at `(959, 769)`, the **show/hide-password icon**, an unlabelled `<button>` above the
real Sign In at `(811, 841)`. It toggled the password field from `type=password` to `type=text` and
never submitted. Two dead submits plus 55s of `wait_for` timeouts before the hit-test found it.

Rules:
- **Never put a bare tag (`button`, `a`, `div`, `input`) or `*` in a comma list.** Either the selector
  is specific enough to stand alone, or you enumerate and pick; there is no middle "fallback" form.
  (A PreToolUse hook that blocks a bare-tag member in a comma selector at tool-call time is a
  cheap backstop for this.)
- **A `:not(...)` does not make a bare tag specific, it is an EXCLUSION, not an ANCHOR.**
  `button:not([aria-label])` reads as qualified and still matches an unbounded set across the whole
  document, so document order decides exactly as it does for a naked `button`. The test is not "does
  this member carry a qualifier" but **"does this member name ONE element I could point at."** A
  negation never does; a positive `#id`, a `[data-*]`, a class, or a descendant combinator does.
  Burned 2026-08-30 in the Google Cloud console:
  `click('button[data-cdp="save-client"], button:not([aria-label])')` clicked a **header** button at
  (56, 98) and navigated the tab off a page holding a just-minted, **non-recoverable** client secret
  (Google no longer lets you view or re-download one), so only the fact that the value had already
  been written to disk one call earlier kept it from being a rotation. Note the recipe above had been
  read earlier in that same session and did not prevent it, because the hook that was meant to be the
  backstop went silent: its bare-member test matched only a naked tag name. Fixed 2026-08-30: the
  hook now strips every `:not(...)` before testing, so `tag:not(...)` inside a comma list DENIES.
- **Enumerate, stamp, then click the stamp.** One `evaluate_script` that maps every candidate to its
  text / `data-testid` / rect, `setAttribute('data-cdp-tag', …)` on the winner, then
  `click('[data-cdp-tag="…"]')`.
- **When a click "worked" but nothing changed, hit-test the coordinate it reports**: the click tool
  returns the x/y it used, so feed it straight back:
  `document.elementFromPoint(959, 769)` plus a `parentElement` walk names the element you actually
  hit. That one call is what ended the guessing above.

## A sentinel must be able to FAIL, `waitedMs: 0` or `1` is a false positive, not a fast page

`wait_for` matches anywhere in `document.body.innerText`, so on any **master-detail** layout (an inbox
list beside a detail pane, a sidebar of section names, a nav of page titles) the string you are waiting
for is often **already on screen in the list** before your click does anything. The wait then returns
`found: true, waitedMs: 1` and you proceed against a page that never navigated.

Live 2026-08-28: `call_tool {name:"wait_for", arguments:{text:"<a form section heading>"}}` returned in **1ms** while the detail pane
was still on a different task with a blocking modal over it. Evidence that cannot fail proves nothing;
the same evidence rule applies to a wait exactly as it does to a claim.

- **Read the returned `waitedMs`.** A genuine SPA transition takes tens to thousands of ms (the same
  session: 3582ms, 251ms). `0` or `1` means the sentinel was already true and your wait was a no-op.
- **Pick a sentinel only the POST-state can satisfy.** `document.title` usually tracks the detail pane
  while the list does not; a string unique to the target pane's body works too. Assert it in the same
  `evaluate_script` that reads the pane, rather than trusting `wait_for` alone.
- **A timeout is equally uninformative about the same thing.** In that session `Advanced Search` timed
  out at 25s and then matched at 0ms on the very next call; the text was rendering differently, not
  arriving late. Before extending a timeout, dump `document.title` and a slice of `innerText` once.

## Never click a coordinate that is not in the enumeration you just took

A coordinate is only valid for the layout that produced it. Lists re-render and re-flow after every
submit, filter change, or detail-pane switch, so a y-value carried over from a previous read now points
at a **different row**.

Near-miss 2026-08-28: an inbox enumeration returned exactly **one** row at `y=291`; the next
`dispatch_mouse` went to `y=390`, a leftover from the earlier three-row layout, and opened a
**live e-signature signing session**. It was closed
unsigned, but the same slip on a page with a one-click sign, send, pay, or delete would not be
recoverable.

- **Re-enumerate after every action that could re-render**, and click only coordinates returned by the
  most recent enumeration. If your intended target is not in that result, the target is gone; that is
  an answer, not a reason to click where it used to be.
- **Prefer a stamped selector to a coordinate.** `setAttribute('data-cdp-tag', …)` in the enumeration
  call and click the tag; the stamp moves with the element, a coordinate does not.
- **Raise the bar where the surface can act irreversibly.** On any page that can sign, send, pay,
  submit, or delete, confirm the target's identity (text + `data-testid`) in the same call that
  produced its position, before dispatching anything.

## Stamping a button by TEXT? Disambiguate the modal's submit from a same-named nav toggle, and screenshot to verify state

A page often has **several elements with the same visible text**, such as a
navigation toggle and a submit button inside its modal. Constrain text matches
to the visible dialog, and use a screenshot when the modal state is unclear.
Use in-page authorized links rather than guessing private deep routes.

## Read a specific element when CSS classes are framework-hashed

`take_screenshot` with `{ selector }` (via `call_tool`) fails with `selector matched no element` because React and similar SPA stacks ship hashed class names and obfuscated attributes. **Don't guess selectors.** Two reliable paths:

1. **Tag-then-clip.** Find the element programmatically in `evaluate_script` (by `src` regex, text, role, or position), stamp it, then clip to your own attribute:
   ```js
   (() => {
     const el = [...document.querySelectorAll('img')]
       .find(i => /company-logo/.test(i.currentSrc || i.src || ''));
     if (!el) return { found: false };
     el.setAttribute('data-cdp', '1');
     return { found: true, src: el.currentSrc || el.src };
   })()
   ```
   then `call_tool {name:"take_screenshot", arguments:{ selector: '[data-cdp="1"]' }}`. The DOM mutation dies on navigation/reload; re-tag after any nav.

2. **Navigate to the raw asset.** If it's an image/logo, read its `src` (above), `navigate_page` a tab to that URL, and screenshot: the browser renders the raw asset full-fidelity. Best for "what exact color / content is this logo?". Tokened CDN URLs (e.g. `cdn.example.com/...?e=...&t=...`) work while fresh.

**Don't canvas-sample cross-origin pixels.** Drawing a cross-origin image (most CDNs) to a canvas taints it → `getImageData` throws `SecurityError`. Screenshots are CDP-level and immune to canvas taint; use them to "see" color/content.

## A BOUNDED async loop that still times out = the tab is BACKGROUNDED and `setTimeout` is throttled, prove it with a sync call

The section below says to bound in-page loops so they fit the 15s cap. That is necessary and not sufficient:
a loop bounded at `12 × 300ms` (3.6s of sleeping, nowhere near the cap) **still dies at 15s** once the tab
stops being the foreground tab, because Chrome heavily throttles `setTimeout` in background tabs. Any
`await sleep(...)` you wrote is then wall-clock unbounded, no matter what the arithmetic says.

**The discriminator is one cheap call: run a SYNCHRONOUS `evaluate_script`.** If a sync read returns
instantly while every `sleep`-based loop times out, the renderer is perfectly healthy and the timers are
throttled; do NOT go down the wedged-renderer, display-asleep, or human-is-in-the-tab ladders, none of which
apply.

```js
(() => ({ href: location.href, val: document.querySelector('#x')?.value }))()   // instant ⇒ renderer fine
```

Fix: **stop sleeping in-page and poll across separate tool calls instead.** Each call is its own round trip
(~1s of real wall clock), which is the wait you wanted, and it cannot be throttled. Type, return; read, return;
read again if empty. Alternatively foreground the tab (`select_page`) before a sleep-dependent sequence.

**Corollary, and the expensive half: an empty async read is evidence about YOUR PROBE, not about the server.**
A throttled loop returns "no options / no rows / no results" that looks exactly like a rate limit, an empty
result set, or a missing taxonomy entry. Burned live: six consecutive empty typeahead reads got reported to
the user as "the endpoint is rate-limiting us," and a single retry on a fresh form returned results
immediately; the reads had simply raced. Before attributing an empty read to the remote side, (1) re-read
once synchronously after a real round trip, and (2) re-run the SAME query in a known-good state (fresh form,
known-present value). Only a probe that has succeeded at least once is allowed to testify about absence.
Same family as the rate-limit-detector rule above: a surprising reading is a hypothesis about the probe first,
the world second.

## A whole-document `querySelectorAll('*')` layout walk is heavy enough to lose you the tab

Reading `getBoundingClientRect()` on every node forces a synchronous layout per element, and on a
large generated document (a report, an atlas, a long dashboard) that is a real renderer stall, not a
micro-optimization. Observed 2026-08-21 on a generated HTML atlas: a `document.querySelectorAll('*')`
overflow-culprit walk returned, and by the very next call the tab had **vanished from `list_pages`**
(count went 12 -> 11), so the follow-up probe failed with `no page url containing '<file>'` and the
flow cost a fresh `new_page` + re-claim.

**Scope every layout walk to a bounded set**: `main *`, `section[id] > *`, the specific containers
you actually suspect, and `break` on the first hit rather than collecting all of them. If you truly
need the whole document, ask for one cheap aggregate instead
(`document.documentElement.scrollWidth - clientWidth`) and only walk when that aggregate says
something is wrong.

**And do not read a vanished tab as a broken page.** The document did not "crash"; the tab is gone.
Hold the `targetId` of a tab YOU opened, and on a `no page url containing ...` error just re-open and
re-probe (with a lighter probe) rather than re-litigating whether the page is valid.

## Long `evaluate_script` loops hit the 15s timeout, bound them, and scripted scroll won't lazy-load

**Preferred fix: don't await the long work at all.** Start the async job WITHOUT awaiting it, park progress and results on a `window` global, return immediately, then poll that global with short follow-up calls:

```js
window.__job = { done: false, progress: 0, result: null };
(async () => {
  for (let i = 0; i < 40; i++) {
    /* one unit of work */
    window.__job.progress = i;
  }
  window.__job.done = true;
})();
// return immediately, no await, then poll window.__job with a separate short call
```

**But a `window` global dies with the TAB: for a multi-MINUTE job in the user's own live browser, expect an agent tab to be closed out from under it.** Parking on `window.__job` survives a timeout but NOT the tab closing, and a person will close an "extra" tab in their active browser without warning. Seen live: a 185-record in-page pull died at 6/185 when its tab was closed and the whole run was lost. **Checkpoint results to `localStorage` every N units from the START, not after the first loss**, `if (job.done % 15 === 0) localStorage.setItem('__job', JSON.stringify(job.results))`. Recovery is then reopen the tab (cookies/session persist), read `localStorage`, and resume from the checkpoint. localStorage outlives the tab; a `window` global does not.

The corollary: **when a call times out, the in-page work usually KEEPS RUNNING, so a timeout is not evidence the work stopped.** Check the parked state before retrying, or you will double-execute the job. Any in-page loop with side effects (sends, writes, deletes) therefore needs a kill switch; see the next paragraph for the only kind that works.

**A kill switch must break the ACTION, not the DATA: clearing a queue variable does nothing once a running loop has closed over it.** During a paced send run, clearing the source array (`window.__cands = []`) did nothing; the runner had already captured the queue in a closure, and 10 more messages went out after "stop." Fix: monkey-patch the send method itself to throw (e.g. `Channel.prototype.sendMessage`), and install it BEFORE the first send, never after; installing mid-run still races whatever the current iteration already captured. On a site where a ban ends the project, an unverified kill switch is the same as none.

cdp-toolkit aborts any single command after `CDP_TIMEOUT_MS` (default 15s). An in-page `async` loop that scrolls-and-waits (e.g. walking a virtualized list: `scrollTop += …; await sleep(300)` ×20) can exceed that and fail with `Runtime.callFunctionOn timed out after 15000ms`; the page is fine, the call just ran too long. This bites a single deliberate `await` too, not just loops: a lone 20s in-page poll blew the cap and errored `Runtime.evaluate timed out after 15000ms`. **Budget the whole in-page await to ≤13s, never right up against 15s** (the round trip eats some of the window). Keep in-page loops bounded (cap iterations, shorten sleeps to ~120-150ms), or split across calls (scroll a few screens per call, return progress, repeat).

Worse, **virtualized lists (messaging panes, long infinite feeds) lazy-load on REAL user scroll**: a scripted `scrollTop`/`scrollIntoView` often won't pull in older rows at all, so the loop can run to its cap without ever finding an old item, and in-pane search may render hits in a separate component you're not reading. If a scroll-search comes up empty twice, the item is likely beyond the loaded window: switch to a deep link / a different entry point (open from a profile, navigate straight to the record URL) rather than scrolling harder. (Seen live: a 20-iteration scroll-and-search over a virtualized message list both timed out and failed to reach two old threads.)

**A size/height histogram that comes back suspiciously UNIFORM is usually measuring UNLOADED images, not uniform cards.** Native `loading="lazy"` images fetch on a heuristic tied to how the viewport actually moves, so jumping straight to the bottom (`scrollTop = scrollHeight`, or `scrollIntoView` on the last row) sails past every intermediate card without ever triggering its fetch. Those cards then measure at placeholder height, every `scrollHeight` reads the same number, and the "before" baseline you were sent to establish is a measurement of nothing. This is the general no-auto-wait rule at the top wearing a measurement costume: the numbers are real, they just describe a page that had not loaded yet. Fix: step the scroll in viewport-sized increments with a short await between steps (bounded per the 15s cap above, split across calls on a long page), then PROVE the images landed before trusting any number:

```js
(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  for (let y = 0; y <= document.body.scrollHeight; y += innerHeight) { window.scrollTo(0, y); await sleep(150); }
  const imgs = [...document.querySelectorAll('img')];
  return { total: imgs.length, loaded: imgs.filter(i => i.complete && i.naturalHeight > 0).length };
})()
```

Measure only once `loaded === total`. A mismatch means keep stepping, not "the cards are uniform". (Seen on a card-height uniformity pass whose flat "before" histogram was pure placeholder height.)

## `wait_for` matches RENDERED text, CSS `text-transform` changes the case

`innerText` reflects the painted case: a heading authored as `Approvals` under
`text-transform: uppercase` is `APPROVALS` to `wait_for` and to any `innerText` match. When a
wait_for times out on text you can see on screen, check for `text-transform` before blaming timing.

## Bounding-rect "visibility" checks lie, occlusion and clipping need `elementFromPoint`

`getBoundingClientRect()` with `width > 0 && x < innerWidth` reports an element "visible" even when
it is painted UNDER a sibling or clipped inside an inner scroll container (seen live: a
kanban column passed the rect check while a rigid flex row pushed it into an undiscoverable inner
scroll, and the same rect math also read as "overlapped by the sibling rail", two wrong mechanisms
from one probe). The honest check: `document.elementFromPoint(cx, cy)` at the element's center and
walk `.contains()`; if the hit element isn't the target or a descendant, the user cannot see it.
A screenshot is the tiebreaker; trust it over rect math.

## `offsetParent` is `null` for EVERY node in some iframes, an offsetParent-gated visibility filter then finds NOTHING (false "nothing is visible")

Inside certain iframe layouts (seen live in a Salesforce **Visualforce / SLDS** iframe), `el.offsetParent` returns `null` for *every* element, not because they are hidden, but as a layout quirk of how the frame is composed. So any visibility filter written as `els.filter(e => e.offsetParent)` silently drops the entire page and returns `[]`, which reads as "nothing on this page is visible" when in fact everything is. Burned ~5-6 probes hunting a rendered "MM/DD/YYYY To MM/DD/YYYY" date-range label that way: every offsetParent-gated scan and TreeWalker text pass came back empty, a *false* absence, not a real one.
- **Never gate a DOM probe on `offsetParent` inside an iframe.** Use `getClientRects().length > 0` (plus `elementFromPoint` for true occlusion, per the section above), or don't visibility-gate at all for a first structural read.
- **Corollary: hunt the BACKING control before scraping rendered text.** When you want a "currently displayed" value (the selected date range, the selected tab, the chosen filter), look for the `<select>` / radio / input that BACKS the widget and read its `selectedOptions[0].text` / `.value` FIRST, before TreeWalker-scraping painted text. The real answer here was a plain `<select id="page:j_id45:rangeList">` whose selected option *is* the displayed range (`"08/17/2026 To 08/23/2026"`), one read, versus six failed text scans. Rendered text is the last resort, not the first.
