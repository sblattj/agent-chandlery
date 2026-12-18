# cdp-toolkit recipes: calendars captcha payments

Calendars, grids, payments, captcha: availability forms, FullCalendar/react-big-calendar, Google Calendar, payment iframes, Load More lists, `solve_captcha`, virtualized grids.

An "above"/"below" pointer that isn't in this file points at a sibling file: `grep -n '^##' ~/.claude/skills/cdp-toolkit-recipes/references/*.md`.

## Multi-step availability forms

An availability form may combine three different widget types:

1. **Landing page:** the "Get Started" control is an `<A>` styled as a button (`_button_<hash>` class), a `button`-only scan misses it. Stamp + real click → `/availability/calendar`.
2. **Day picker:** a react-datepicker month grid can use `role=option` divs
   with generated availability and selection classes. Resolve a day by its
   full accessible date rather than its visible day number alone, and verify
   the timezone at runtime without storing the user's location.
3. **Time windows:** each selected day may render native `<select>` controls.
   Setting a start time can re-render the end selector, so change one control
   per tick and re-query before the next. Re-read every window before any
   explicitly authorized submission.

## Calendar / grid widgets hide their selection state (FullCalendar v3 etc.)

Drag-select grids like **FullCalendar v3** ("availability" pickers, scheduling UIs) do NOT expose the current selection as queryable DOM state: there's no `aria-selected`, no selection event objects, no data attribute to read. `evaluate_script` queries for "which slots are selected" come back empty, which reads as "nothing is selected" even when cells are visibly highlighted. The selection lives only as **rendered cell backgrounds** painted on a coordinate grid.

Treat these by GEOMETRY, not by DOM state:
- **To select a range:** read one known cell's `getBoundingClientRect()` to get the grid origin + cell size (each slot is a fixed-height row under a day column), compute the start/end cell centers, then dispatch a synthetic mouse **drag**: mousedown at start center, mousemove across, mouseup at end center (cdp `drag`, or `evaluate_script` dispatching `MouseEvent`s at the computed coords).
- **To verify what's selected:** read each cell's computed `backgroundColor` (or highlight class) by geometry and map highlighted cells back to day + time. Don't look for a selection/events API; there isn't one.
- Event-based queries can return empty while selections remain visible as cell
  backgrounds. Read the rendered backgrounds before concluding the grid is
  empty.

### react-big-calendar (`rbc-*` classes, e.g. an availability self-scheduling form), SOLVED, needs paced async dispatch

A DIFFERENT drag-select library from FullCalendar v3 above; tell by the class prefix (`rbc-events-container`, `rbc-time-column`, `rbc-day-slot`, often wrapped in `rbc-addons-dnd` for the drag-and-drop addon).

- **A fully synchronous mousedown/mousemove/mouseup burst produces ZERO selection, no error.** Dispatching all events back-to-back inside one `evaluate_script` with no `await` between them silently no-ops: react-big-calendar's Selection utility needs real per-frame timing gaps to register a drag. **Fix: wrap the drag in an `async` IIFE and `await sleep(~40-60ms)` between mousedown, each mousemove step, and mouseup** (a plain synchronous loop, even with many steps, does not work no matter how many steps you add). Verify by checking for a newly-rendered `.rbc-event` after the drag, not just by re-reading cell state.
- **Column x-coordinates: use `.rbc-header` / `.rbc-time-column`, never `[role=columnheader]`.** The latter can return stale/mismatched rects for a different, non-visible header structure. `.rbc-time-column` includes an extra GUTTER element at index 0 (the time-label column, e.g. "12:00 AM" ... "11:00 PM"), so its day columns are offset by **+1** versus `.rbc-header`'s 0-indexed Sun-Sat list: `.rbc-time-column[3]` is Tuesday (header index 2), not Wednesday. Cross-reference both element sets' `left`/`width` before trusting either (a `.rbc-header` cell's `left` should match its corresponding `.rbc-time-column`'s `left` to within ~1px border rounding).
- **Expect ~15-minute drift on the exact drop time and don't over-fight it.** A drag landing a few px past a row's true top can snap to the next 15-min mark (e.g. targeting 9:00am lands as 9:15am). If the offered window still satisfies the stated constraints (length, no rule violated), it's fine to leave it; chasing exact-hour precision by re-guessing pixel offsets burns calls for a cosmetic win.
- Verify the actual rendered interval after a drag; grid snapping can shift the
  result by one time increment.

## Google Calendar event-cancel popover drops `data-cdp` stamps

Canceling a calendar event through a re-rendering popover is flaky because its
action buttons can lose `data-cdp` stamps. Re-query once; if the stamp is lost
again, hand the irreversible cancellation to the user instead of retrying
blindly.

## Payment forms live in cross-origin iframes = separate CDP targets

Hosted payment forms commonly render in a **cross-origin iframe that is its own
CDP target**. Two consequences:

- **`take_snapshot` / `evaluate_script` on the OUTER page cannot see the form**: the a11y tree stops at the iframe boundary and the outer innerText shows just the heading (e.g. "Select a payment method") with spinners. Don't conclude the form failed to load. Find the iframe target with **`call_tool {name:"list_pages", arguments:{all: true}}`** (it appears as `type: "iframe"` with its own 32-hex id) and aim `evaluate_script`/`take_snapshot`/`click` at THAT target id directly. The iframe target id CHANGES on every re-render of the payment step; re-list, don't reuse.
- **Never ask for or type payment-card numbers or security codes.** Drive only
  the explicitly authorized outer flow, then hand payment-method selection and
  final confirmation to the user. Verify only the minimum success state needed;
  do not print receipt identifiers or account balances into the transcript.

### Worker/extension probe discipline (2026-08-10)

- **Never identify an extension target by its TYPE in `/json/list`**: a Chrome component extension
  also presents a `service_worker`, so type alone doesn't distinguish it from the extension you're
  actually looking for. Always compare against the extension id you derived yourself from the path
  hash, not the type string.
- **Absence from `/json/list` is not "not installed."** The registration inventory lists STOPPED
  workers and is the only discriminator between "never installed" and "installed but currently
  stopped"; a missing row from the live target list proves neither.
- **CDP folklore gets the SESSION SCOPE wrong more often than the method name.** Probe "does this
  method exist at THIS endpoint", one round trip, before building on it. `ServiceWorker.enable` /
  `ServiceWorker.startWorker` are not browser-endpoint methods; assuming a method is globally
  available because it's a real CDP method name is the trap.
- **A held CDP session suppresses MV3 worker eviction**: a harness that leaks a connection can
  never observe the wake path, since the very act of staying attached prevents the eviction it's
  trying to watch for (a self-hiding bug class).

## Paginated "Load More" lists: loop until gone, don't hand-click with fixed sleeps

For a results list behind a Load More button, run ONE in-page async loop that clicks until the button disappears or a date/count sentinel is reached (bound it ~10-15 iterations, ~15s budget per call), then parse. Clicking once per tool call with fixed sleeps burns calls, and stopping early with the button still present means arguing completeness from circumstantial evidence (oldest-row dates) instead of knowing it.

## Solving captchas, `solve_captcha` (single solver backend)

`solve_captcha` (`mcp__cdp_toolkit_solve_captcha`) is a single-call, auto-detect-and-solve tool: point it at a page target and it detects which captcha is present, routes it to the configured solver service, injects the answer, and returns `{kind, solved, token?, elapsedMs, reason?}`. It's safe to call defensively before every submit: it returns `{kind:"none", solved:false}` when no captcha is on the page, never an error.

**What it detects:** reCAPTCHA v2/v3 (incl. Enterprise), hCaptcha, Cloudflare Turnstile, Cloudflare interstitials (the "Just a moment…" whole-page challenge), and visible image/text captchas (strict match only: a compact form with one image + one short input + submit). Detection fingerprints are checked in priority order (CF interstitial first, then token widgets, image-text last).

**Env var (required for all solve paths):** the solver service's API key, under the env-var name documented in the cdp-toolkit README. One key covers everything: the backend handles both token types (reCAPTCHA/hCaptcha/Turnstile tasks) and image-text captchas (`ImageToTextTask`), so no separate vision-model endpoint is needed. Fund the account and export the variable yourself (shell profile or secrets file of choice).

**The token-injection gotcha (why a solved token can still "not verify"):** the backend returns a token string; the tool sets the hidden response textarea via the **native setter** (the same React/MUI value-tracker bypass above, plain `.value=` doesn't stick), dispatches `input`+`change`, and fires the widget callback. Then it polls the page for verification (the response field non-empty, or the reCAPTCHA checkbox green) up to `CAPTCHA_VERIFY_TIMEOUT_MS` (default 15s). If the token doesn't verify, it returns `{solved:false, reason:"token_injected_but_unverified"}`, NOT a throw. The pipeline decides whether to retry once or hand to the user. Don't assume a failed verify means the solve was wrong; it can be a stale sitekey, an enterprise/non-enterprise task-type mismatch, or the widget needing a real user interaction to finalize.

**The SUFFIXED reCAPTCHA response-field id (the injection miss that looks like "captcha rejected"):** programmatically-rendered reCAPTCHA v3 / Enterprise creates the response textarea with a **SUFFIXED id**, `g-recaptcha-response-<widgetId>` (e.g. `g-recaptcha-response-100000`), while the `name` stays unsuffixed (`g-recaptcha-response`). A naive `getElementById('g-recaptcha-response')` (exact match) returns **null** on these pages, so the token is never injected and the form submits with an empty `g-recaptcha-response` → the backend silently rejects it as a bot, with NO error surfaced in the console or network tab. Symptom: `solve_captcha` reports a successful solve, but the scripted submit is rejected because the field lookup missed. The tool queries by `textarea[name="g-recaptcha-response"]` + `[id^="g-recaptcha-response"]` (prefix match), verified live on a page whose field was `id=g-recaptcha-response-100000`, `name=g-recaptcha-response`. If you ever hand-roll a reCAPTCHA injection, never exact-match the id on a v3/Enterprise page; query by `name` or id-prefix. (Refs: Drupal recaptcha_v3 issue #3583074, ambethia/recaptcha PR #354.)

**reCAPTCHA Enterprise detection:** such pages load `recaptcha/enterprise.js` with the sitekey in the `render=<key>` script param, NOT in a `.g-recaptcha[data-sitekey]` attr. The detector scans ALL `script[src*="recaptcha"]` for `enterprise.js` (not just the first match: `querySelector` returns the `gstatic.com/recaptcha/releases/…/recaptcha__en.js` loader first, which has no sitekey), and prefers the script with `render=` for the sitekey. Enterprise reCAPTCHA is classified as `recaptcha_v3` and routed as the proxyless enterprise-v3 task type (`ReCaptchaV3EnterpriseTaskProxyless`). Verified live: `enterprise=true`, `kind=recaptcha_v3`, sitekey read from the `render=` param.

**Cloudflare interstitial ("Just a moment…"):** the whole page IS the captcha. The tool solves the embedded Turnstile, then waits for `Page.frameNavigated` (the challenge auto-redirects on success). Don't call `solve_captcha` on a CF interstitial and then immediately `take_snapshot`; the page navigates on success, invalidating any uids you grabbed. Re-`list_pages` / re-resolve the target after a `cf_challenge` solve.

**reCAPTCHA v3 score / spam-gate, a SOLVED token can still be REJECTED on a strict site; the human's own session is the fix.** v3 (and Enterprise score-based) returns no checkbox: it scores the session 0 to 1, and the SITE decides what to accept. `solve_captcha` will report `{kind:"recaptcha_v3", solved:true}` (the backend returned a valid token, injected fine), yet a strict site can still reject the submission as low-score and surface it as something like **"flagged as possible spam"**, with the submit not posting at all. Why: a service-**farmed** token is generated in the solver's environment and carries **none of the real browser session's behavioral reputation** (cookies, history, mouse/scroll signals), so it scores low; CDP automation compounds it (a whole form filled in ~30s, long text pasted as one `Input.insertText` block, no mouse movement, `navigator.webdriver` true). This is NOT a honeypot and NOT a `solve_captcha` bug; `solved:true` is honest about the token; the score is the site's call. **Per-site reality varies:** a lenient score-based site accepts the farmed token and the automated submit lands; a strict one flags it every time. **Fix:** on any v3 site that spam-flags, drive the page via CDP, save the packet, and have the **real human do the final submit in their own browser session** (a native v3 session scores high and posts cleanly). Treat a strict-site submit as a hand-off, not a retry loop.

**Pacing is NOT in the tool.** `solve_captcha` solves one captcha and returns. Human-like pacing (jitter between actions, a per-hour cap, read-pauses) is the caller's concern. The tool does enforce one in-flight solver task per call.

## Virtualized availability grids

A custom week grid with a virtualized select sidebar can be driven with this
sequence:

1. **First window of a day:** click the day column's add-window button to create a default entry
   plus a sidebar row with two `button.ds-select__trigger` comboboxes (start/end).
2. **Set exact times via the sidebar comboboxes, NOT by dragging.** Unlike the design-system controls
   in the sections above, this widget **commits from fully programmatic events**: dispatch
   `pointerdown/mousedown/pointerup/mouseup/click` on the trigger, then on the option, verify by
   re-reading the sidebar text (it renders React state, so a fake commit can't fool it). Options are
   **virtualized** `.ds-select__option` divs in the open `.ds-select__content`; scroll its
   inner scroller stepwise until the target time renders (15-min granularity, so 11:15 AM exists).
3. **NEVER click "Add 9-5pm" twice on one day: overlapping ranges silently MERGE** (a 9-10:30 entry
   + a new 9-5 collapses into one 9:00-5:00, destroying the first edit). For a second window, drag
   on the grid (marker-div technique above) anywhere in a clear zone, then fix the exact times via
   the comboboxes: drag snap lands ±15min; the combobox edit is what makes it exact.
4. Week navigation often uses chevrons around a Today button, while sidebar
   entries persist across weeks. Re-read every window and leave final sharing
   to the user unless that irreversible action was explicitly authorized.
