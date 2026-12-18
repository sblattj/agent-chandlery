# cdp-toolkit recipes: forms widgets

Widgets: open shadow roots, v-select, native select, react-select, Radix/shadcn and Angular Material checkboxes/radios, file upload (TCC), drag and drop.

An "above"/"below" pointer that isn't in this file points at a sibling file: `grep -n '^##' ~/.claude/skills/cdp-toolkit-recipes/references/*.md`.

## Open shadow roots (`<ds-input>` and friends): `document.querySelector` finds only the HOST, and `document.activeElement` reports the HOST too

A custom element that wraps a real `<input>` in an **open** shadow root defeats every flat query.
`document.querySelectorAll('input[type=password]')` returns **0** while an a11y snapshot cheerfully
shows a focused `textbox`, which reads as "the field doesn't exist" rather than "it's one level
down." Seen on a registration form (`<ds-input id="some-field">`); the same shape appears
in any Lit/Stencil/Salesforce-LWC design system.

Detect it from the active element, which is the cheapest tell: `activeTag` comes back as the custom
element's tag name, not `INPUT`:

```js
(() => { const a = document.activeElement;
  return { tag: a && a.tagName, open: !!(a && a.shadowRoot) }; })()
```

Then pierce. Resolve the host normally, and if what you land on is not itself a field, descend into
its shadow root; fall back to a breadth-first walk of open roots when the flat query misses entirely:

```js
window.__pierce = (sel) => {
  const deepen = el => (!el || (el.matches && el.matches('input,textarea'))) ? el
    : (el.shadowRoot && el.shadowRoot.querySelector('input,textarea')) || el;
  const direct = document.querySelector(sel);
  if (direct) return deepen(direct);
  const queue = [document];
  while (queue.length) {
    const root = queue.shift();
    const hit = root.querySelector && root.querySelector(sel);
    if (hit) return deepen(hit);
    for (const el of (root.querySelectorAll ? root.querySelectorAll('*') : []))
      if (el.shadowRoot) queue.push(el.shadowRoot);
  }
  return null;
};
```

**Every later check must pierce too.** The focus gate above is the one that bites: a value read, a
`.disabled` check, or an `activeElement` identity test written against the flat DOM keeps failing on
a field that filled correctly. A **closed** shadow root exposes no `shadowRoot` at all; there is no
piercing it; drive that field with a real cdp `click` + `press_key` instead.

### A synthetic event needs `composed: true` to ESCAPE a shadow root, `bubbles: true` alone stops at the boundary

Piercing the shadow root to *find* the input is only half the job. The framework listener that has to
hear about your change usually sits **outside** the shadow root, on the host or higher, and a
`new Event('input', { bubbles: true })` dispatched on the inner `<input>` **bubbles to the shadow
root and stops there**. The DOM spec gates crossing a shadow boundary on `composed`, not on
`bubbles`, and the default for a hand-constructed event is `composed: false`. Always:

```js
el.dispatchEvent(new Event('input',  { bubbles: true, composed: true }));
el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
```

The failure is silent and maximally confusing: the value is visibly in the field, a flat-DOM read
confirms it, and the app behaves as if nothing was typed, on **exactly** the design-system pages the
shadow-piercing code exists to serve. Real browser events (`Input.insertText`, a cdp `click`, a real
keystroke) are `composed: true` already, which is why the same flow works when driven for real and
fails only when synthesized. Note `change` is *not* composed even natively; if a listener outside
the boundary needs it, you must synthesize it with `composed: true` yourself.

**And the meta-lesson, which cost a shipped release:** this bug shipped green through 303 unit tests
because those tests ran against a **shim** of the DOM. A shim cannot model the thing you are shimming
around: it reproduces your mental model of the boundary, which is the very thing in question, so it
agrees with the bug. When the whole point of the code is a **browser** behavior (shadow boundaries,
event composition, focus, layout, native validation), a passing unit test is not evidence; verify in
a real browser. Keep a live-check harness next to the unit tests and run it before releasing; the
one that caught this drives a real Chrome over cdp against a fixture page with a real shadow root.

### `agentic-password-injector` CANNOT reach a field in a shadow root, `no_password_field` is its limit, not the page's

`mcp__agentic-password-injector__fill_credential` locates its target with a **flat**
`querySelector`, so on any design-system login it returns `{"filled": false, "reason":
"no_password_field"}` for a field that demonstrably exists. Confirmed 2026-08-27 on **a design-system
login page**: the control is `ds-input#password`, with the real `<input>` one
level down its open shadow root. A hand-written deep-walk one call earlier had already returned
`{hasPasswordField: true, len: 0}` on the same tab, so the injector's answer reads as a
contradiction, and the temptation is to debug the page. It is the injector.

There is no flag for this. The options, in order:

1. Let the **browser's own password manager** autofill it; hand the sign-in click to the user. This
   is usually right anyway, because a credential in the CDP browser's store ($CDP_BROWSER_APP) is not in the Keychain the
   injector reads.
2. If the secret is in the Keychain, drive the inner input yourself with the `Input.insertText`
   focus-proof recipe above (prove focus on the *inner* node after piercing, not on the host;
   `document.activeElement` reports the HOST).

Never fall back to `evaluate_script` setting `.value` with the password inline; that writes the
plaintext into the transcript.

### `no_password_field` also means the tab is no longer a login page, re-read it right before `login`

The second common cause is not the injector at all. The user may sign in by hand while you are
busy with `list_credentials`, so by the time `agentic-password-injector_login` runs, the sign-in
form is gone. Measured 2026-10-01: `claim_page` showed a sign-in URL,
three calls later `login` returned `no_password_field`, and the next `evaluate_script` showed the
account page with the user already signed in. Check the page in the call
IMMEDIATELY before `login`, not at the start of the subtask:

```js
(() => ({ href: location.href, title: document.title,
          pw: document.querySelectorAll('input[type=password]').length }))()
```

If `pw` is 0 and the URL is not a sign-in URL, skip the login. If `pw` is 0 on a sign-in URL, the
field is probably in a shadow root, which is the case described in the section above.

### `list_credentials` REQUIRES a `domain` and matches the STORED origin, so a parent-domain query silently under-returns

The tool's `domain` parameter is **required**; there is no enumerate-the-whole-store form. That makes
every call a lookup by a key you guessed, and its partial result is the most convincing wrong answer
available (the same trap as any answer derived from a single guessed key with zero rivals checked).

Burned 2026-08-27: `list_credentials({domain: "example.com"})` returned **only** a stale
`https://legacy.example.com` entry for a host the vendor has retired, which nearly became "there
is no usable credential for this site."
`list_credentials({domain: "online.example.com"})`, the origin the login page had actually redirected
to, returned the live one immediately.

**Rule: query `list_credentials` with the login page's live `location.origin` host, read off the tab,
not with a root domain you typed from memory.** When a parent-domain query returns entries, treat
them as *a* set, never *the* set: a large SSO estate spreads credentials across `login.`, `secure.`,
`online.`, `my.`, and vendor-hosted hosts, and each is a separate stored origin. Before reporting "no
credential exists," probe the actual origin plus the obvious siblings.

## Vuetify / Material `v-select` dropdowns: open the trigger, stamp the option by *contains*-match

Vuetify `v-select` (and most Material dropdowns) don't render their options inline: the option list is
teleported into an overlay that only exists **after** you click the trigger. Driving them:

1. **Click the trigger first** to open the overlay (the trigger is the `.v-input` / button bearing the
   field's label, e.g. "Select Service Type"). The options (`[role=option]` / `.v-list-item`) don't
   exist in the DOM until then; querying for them before opening returns nothing.
2. **Stamp the option with a `contains`-match, not `^exact$`.** List items carry stray
   whitespace/child nodes, so `/^\s*Express Delivery\s*$/` is brittle; prefer `.includes()` / a loose
   regex and, when several match, pick the **shortest** `textContent` (the leaf option, not a wrapper):
   ```js
   (() => {
     const els = [...document.querySelectorAll('[role=option],.v-list-item')]
       .filter(e => e.offsetParent && /Express Delivery/i.test(e.textContent || ''));
     if (!els.length) return { found: false };
     els.sort((a,b) => (a.textContent||'').length - (b.textContent||'').length);
     els[0].setAttribute('data-cdp','opt'); return { found: true };
   })()
   ```
   then `click({ selector: '[data-cdp="opt"]' })`.
3. **One click toggles**: clicking the trigger a second time (or re-clicking to "make sure") **closes**
   the overlay. Click once, then go straight for the option.
4. **Re-`take_snapshot` / re-stamp between steps.** Selecting an option re-renders the form (the next
   field appears, uids shift); a uid grabbed before the selection is stale (`No node with given id`).
5. **Date fields inside these wizards are React/Vuetify-controlled**; see the controlled-input recipe
   above: `fill` shows the value but the gating NEXT stays disabled until you set it via the native
   setter + dispatch `input`/`change`.

## React-controlled native `<select>`s: invoke the component's onChange only as a last resort

Some scheduling flows render real native `<select>` elements while keeping
their values under React control, so standard setters can appear to work and
then snap back:

- **Dispatched `change` after the native setter SNAPS BACK synchronously**: read the value right after and it has already reverted to the controlled state. The plain-React recipe above (native setter + `input`/`change` dispatch) reports success and silently commits nothing.
- **A bulk loop over many selects in ONE `evaluate_script` clobbers itself**: each change triggers a state update whose re-render invalidates the sibling nodes your loop already holds; 1 of 14 sets survived, and WHICH one survives is luck. Never batch-set React controlled selects in one script.
- **What commits: set the value via the native `HTMLSelectElement` setter, then invoke the element's own React handler, `el[Object.keys(el).find(k => k.startsWith('__reactProps$'))].onChange({target: el, currentTarget: el, type: 'change', preventDefault(){}, stopPropagation(){}})`, ONE select per `evaluate_script` call, re-querying the DOM fresh each call.** Verify by reading the value back in the SAME call (it stays put when it committed) and finish with a full read-back of every select's `selectedOptions[0].text` before Submit.
- Day-picker cells and navigation buttons may require real cdp clicks. A
  snapshot uid can go stale after a selection re-renders, so re-stamp instead
  of retrying the old uid.
- **Act in the same select-index space you mapped.** If a mapping excludes a
  timezone selector but the write pass uses the full selector list, it silently
  changes the wrong fields. Prefer resolving a row from stable values or labels,
  then selecting controls inside that row. Finish with a full read-back.
- **Verifying a saved edit: go through the "Edit Availability" button, never a cold deep-link.** Navigating a fresh page straight to `/availability/confirm` renders ZERO selects (SPA state not hydrated), it looks exactly like "the edit was lost" but proves nothing. Load the meeting root, click Edit Availability, then read the rows; that reflects server-side saved state.

The `__reactProps$` onChange invocation is the escalation of last resort for ANY React-controlled control that survives both event dispatch and the native-setter trick; it is the component's own handler, so it cannot be ignored the way synthetic events can.

## react-select v5 (`.select__control`) dropdowns: only REAL keystrokes commit, dispatched events silently don't

Many React apps use **react-select v5**: the control is a
`div.select__control` wrapping an `input[role=combobox]`, options render as
`.select__option`, and the chosen value shows as `.select__single-value`. It is
not Vuetify `v-select` and not a native `<select>`. Two traps:

- **Dispatched events may not commit the selection.** A synthetic event can
  paint a value without updating react-select's internal state. Verify that
  `.select__single-value` is present and that validation accepts the control.
- **Only real CDP input events commit.** Per dropdown, each step a real cdp tool call in order (no `evaluate_script` in between; that blurs and closes the menu):
  1. `call_tool {name:"type_text", arguments:{selector:'#<combobox-id>', text:'<value>'}}`: sets the filter (real `Input.insertText`).
  2. `call_tool {name:"press_key", arguments:{key:'ArrowDown'}}`: opens the menu, filtered to the match (a plain `click`/dispatched event will NOT reliably open it).
  3. `call_tool {name:"press_key", arguments:{key:'Enter'}}`: selects the highlighted (filtered) option.
  4. Verify: `evaluate_script` reading `el.closest('.select__control').querySelector('.select__single-value')?.textContent`.

  Ordered keystroke calls can be batched when the filtered result is
  unambiguous. For sensitive or ambiguous choices, inspect the focused option
  before Enter and never infer a user's answer from context.

  **A `Country*` field is often merged into the intl-tel phone widget**: the `#country` combobox then shows the **dial code** (`+1`), not the country name, when set to United States. So `+1` in `.select__single-value` for Country = correctly set to US, not a bug. Some forms auto-default it from the phone widget (no action needed); others leave it EMPTY and required, set it by typing "United States" → ArrowDown → Enter (the option reads "United States +1").

**A debounced location autocomplete may need a trailing real keystroke.** Type
all but the last character with `type_text`, then send the final character with
`press_key`. Select a rendered option and verify `.select__single-value`. Use
synthetic placeholder locations in reusable examples.

**react-select filtering is often a substring match.** A filter can match more
than one option and focus whichever appears first. Read the focused option and
match the exact intended label before Enter. For demographic, legal, or other
sensitive questions, require the user's explicit answer and offer a decline
option when the form provides one.

**Scroll an off-screen submit control into view before clicking.** A stale
off-viewport coordinate can silently miss. If the user explicitly authorizes a
submission that requires a captcha token, obtain it immediately before submit
because those tokens are short lived; otherwise leave final submission to the
user.

**An email-code challenge can resemble a missed click.** If submit returns no
validation error but the form remains, scan the whole rendered body for a
verification-code prompt. Retrieve codes only from the authorized private
mailbox at runtime, never copy them into a reusable recipe or repository, and
verify the final confirmation state before reporting success.

## Radix/shadcn checkbox: the snapshot uid is the DECORATIVE input, click the sibling `role=checkbox` BUTTON

Radix UI (and shadcn, which wraps it) renders a checkbox as **two** elements inside one wrapper: a real
`<input type=checkbox>` that is `opacity:0; pointer-events:none; position:absolute` (a form-value mirror
only), and a sibling `<button type="button" role="checkbox" data-state="unchecked">` that is the ACTUAL
control. `take_snapshot` labels the pair as one `checkbox` node, and the uid can resolve to the **input**,
which `pointer-events:none` makes permanently unclickable. A real cdp `click` on it reports
`clicked: true`, hits whatever is underneath (often the `role=dialog` container), and silently changes
nothing. Two clicks in, you're debugging a "React checkbox that won't toggle" that was never clicked.

Compounding trap: **a uid's coordinates go stale while a dialog animates in.** Radix dialogs fade/translate,
so a uid captured from a snapshot taken mid-animation clicks where the element *was*. This produces the
same silent no-op and makes the first symptom ambiguous.

Diagnose in one call, don't guess selectors, and don't retry the click:

```js
(() => {
  const el = document.querySelector('input[type=checkbox]');
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  const top = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2);
  return {
    inputStyle: { opacity: cs.opacity, pointerEvents: cs.pointerEvents },   // opacity 0 + none ⇒ decoy
    topAtCenter: top && { tag: top.tagName, role: top.getAttribute('role') },
    siblings: [...el.parentElement.children].map(n => ({
      tag: n.tagName, role: n.getAttribute('role'), state: n.getAttribute('data-state'),
      pe: getComputedStyle(n).pointerEvents,
      rect: (q => ({x: Math.round(q.x), w: Math.round(q.width)}))(n.getBoundingClientRect())
    }))
  };
})()
```

`pointerEvents: "none"` on the input + a sibling `BUTTON` with `role=checkbox` confirms it. Fix: stamp the
BUTTON, `scrollIntoView`, and click **by selector** (which recomputes the rect at click time, dodging the
stale-coordinate trap), never by the animation-era uid:

```js
(() => { const b = document.querySelector('input[type=checkbox]').parentElement
           .querySelector('button[role=checkbox]');
         b.setAttribute('data-cdp','box'); b.scrollIntoView({block:'center'}); })()
```
then `click({ selector: '[data-cdp="box"]' })`.

**Verify via the button's `data-state`/`aria-checked`, not the input**: the button is where Radix keeps
authoritative state. Best confirmation is a downstream effect: a gated **Save button flipping from
`disabled: true` to `false`** proves the framework's state actually updated, which a class change alone
does not. (Seen on a settings toggle: two real clicks reported `clicked:true`
and changed nothing, one landed 8px right of a 16px hitbox, the other on the `pointer-events:none`
decoy input. The diagnostic above found it in one call after three wasted click attempts.)

Same family as the `opacity:0` custom radios in the legacy-forms section above, but the inverse fix: those
resisted real clicks and needed DOM `.click()`; Radix hides the input and exposes a genuinely clickable
button, so a **real click on the right element** is correct; reach for the button, not for `.click()`.

## Angular Material checkbox/radio: the real `<input>` is a 1×1 `cdk-visually-hidden` node OFFSET from the label, click `.mat-checkbox-inner-container` / `.mat-radio-container`

Same family as the Radix trap above, different framework and a different tell. Angular Material renders
the accessible `<input>` as `class="mat-checkbox-input cdk-visually-hidden"` at **1×1 px**, and (this is
the part that misleads) at coordinates that do **not** sit under the visible control. A cdp `click` on
the input either errors "not visible" or lands on whatever occupies that pixel. Clicking the visible
`<label>`/`.mat-checkbox-layout` is also unreliable: Material's own ripple handler owns the gesture.

**The element that actually takes the click is the inner container:** `.mat-checkbox-inner-container`
for a checkbox, `.mat-radio-container` for a radio. Both are real-sized and sit exactly under the box.

```
mcp__cdp-toolkit__click  selector: 'mat-checkbox .mat-checkbox-inner-container'
mcp__cdp-toolkit__click  selector: '#myRadioId ~ .mat-radio-container'   // or scope from closest('mat-radio-button')
```

Diagnose it in one call rather than retrying clicks: dump each part's tag/class/rect and look for the
1×1 node whose `x`/`y` disagree with the layout node's:

```js
(() => {
  const host = document.querySelector('mat-checkbox');
  return [...host.querySelectorAll('*')].map(el => {
    const r = el.getBoundingClientRect();
    return { tag: el.tagName, cls: el.className.slice(0,40), w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) };
  });
})()
```

Two companions from the same portals:
- **A Material checkbox can stay `disabled` until an unrelated dialog has been OPENED AND CLOSED** (a
  Terms-of-Use modal gating its own accept box). Read `el.disabled` before concluding the click failed.
- **Verify by the input's `.checked`, not by the click's return**, and if `.checked` is still false
  after the container click, fall back to `host.querySelector('label').click()` inside one async
  `evaluate_script` with a ~800ms settle between attempts, rather than firing more cdp clicks.

### Picking WHICH radio: an ancestor-walk text matcher must STOP at the per-option container

The natural way to find "the External radio" is to walk up from each `input[type=radio]` looking for
an ancestor whose `innerText` contains "External". **A fixed-depth walk climbs straight past the
option and into the shared `mat-radio-group`, whose text contains EVERY option's label, so the
predicate is true for every radio on the page and `.find()` returns the first one in document
order, which is the wrong one.** It reports `found: true`, so nothing looks broken.

```js
// WRONG, `k<5` reaches the group wrapper; matches Internal AND External
const ext = radios.find(r => { let n=r; for (let k=0;k<5&&(n=n.parentElement);k++) {
  if (/External/.test(n.innerText||'')) return true; } return false; });
```

Burned 2026-08-30 on the Google Auth Platform wizard: it returned the **Internal** radio (correctly
`mdc-radio--disabled` for a consumer account), and the tell was in the diagnostic dump: the class
`mdc-radio--disabled` on a node the code believed was External.

Two fixes, both cheap:

- **Bound the walk by CONTAINER, not by depth.** Stop at the first `closest('mat-radio-button,
  mat-checkbox, label, [role=radio]')` and test THAT element's text. One option, one container; the
  group is never reached.
- **Better: enumerate all of them and return the mapping, then pick.** One `evaluate_script` that
  emits `{ index, text, disabled, rect, cls }` per radio makes the wrong match impossible to miss and
  is the same call you would need for the diagnostic anyway. `.find()` on a predicate you have not
  seen the outputs of is the actual bug; this is the generalized form of "enumerate, stamp, then
  click the stamp."

The same trap eats any ancestor-walking matcher: row-id association, "the Disable button for THIS
secret", a per-item menu, wherever a shared wrapper carries every item's text. Whenever you walk up
looking for text, name the element the walk is allowed to stop at.

## Uploading a local file: macOS TCC can silently block it (empty `.files`, modal hangs on "LOADING")

`upload_file` (DOM.setFileInputFiles) hands the browser a local path, but if that path sits under an OS-guarded location (**iCloud Drive**, Desktop, Documents, Downloads on a fresh grant), macOS **silently blocks the read** until the user grants the browser access. Symptom: the call returns *success*, yet the input's `.files` stays **empty** and the page's upload modal hangs on "LOADING" forever; **no error** surfaces in CDP, the page console, or the tool result. It looks exactly like a bad selector or a stuck SPA, so you burn turns on the wrong hypothesis.

Always confirm the bytes actually landed by reading the input back after the upload:

```js
(() => {
  const el = document.querySelector('input[type=file]');           // or the specific upload input
  return { count: el.files.length, names: [...el.files].map(f => f.name) };
})()
```

`count: 0` after a successful-looking `upload_file` can mean a **macOS
permission block**. Ask the user to approve the pending TCC prompt, then retry
the same upload. Prefer staging only the intended file in an already trusted
temporary directory with a neutral filename.

**BUT empty `.files` is NOT always a failure: a page that auto-uploads on `change` consumes and clears the input, so the bytes DID land (a FALSE NEGATIVE). Verify the OUTCOME, not `.files`.** When the file input has a `change` handler that immediately reads `input.files[0]` and POSTs it (GitHub's repo **social-preview** `#repo-image-file-input`, many avatar/drag-drop uploaders), `DOM.setFileInputFiles` fires that handler **synchronously**, so by the time your *next* `evaluate_script` reads `.files` it's already been read-and-cleared (`count: 0`), AND the upload is **async** (POSTs to the server, UI updates seconds later), so an *immediate* reload still shows "nothing." Both signals read "failed" while it actually **succeeded**. Do NOT conclude failure from a synchronous `.files` read or a too-eager reload; **verify the authoritative server-side outcome**: reload after a short delay and check the resulting state, or poll the result. **Distinguish the two cases by waiting:** a real TCC block never changes server-side no matter how long you wait (modal stuck on "LOADING"); a consumed-and-uploaded input shows the outcome after a delay. (Seen live: a GitHub social-preview upload was declared "blocked, hand off" off empty `.files` + a quick reload; it had actually uploaded, confirmed only when the repo's live `og:image` showed `repository-images.githubusercontent.com/...`. The correct check was the `og:image` meta, never `.files`: re-observe before asserting.)

## Native HTML5 drag-and-drop does NOT fire from cdp synthetic input, drive the app's API instead

An app using native `draggable` + `dataTransfer` (React kanban boards, sortable lists) ignores the
`drag` tool entirely: CDP synthetic mouse events do not create a real drag session, so
`dragstart`/`drop` never fire and zero network requests result. Confirmed live on a kanban board:
two drag attempts, `list_network_requests` showed no `/move` call. Don't retry a third
time: either call the app's underlying HTTP API directly (curl with the same payload the drop
handler sends) and note the UI path untested, or dispatch synthetic `DragEvent`s with a manual
`DataTransfer` in `evaluate_script` (construct `new DataTransfer()`, `setData`, dispatch
`dragstart` on the card then `dragover`+`drop` on the target with the same dataTransfer object).

## Coordinate-precision drags: the `drag` tool takes ELEMENTS, inject pointer-events:none marker divs

`drag` accepts only `{uid|selector}` endpoints (center-to-center), so a drag to an arbitrary
coordinate (a calendar grid cell, a slider position) has no direct expression. Working technique:
inject two tiny **`position:fixed; pointer-events:none`** divs at the exact
from/to viewport coordinates via `evaluate_script`, then
`call_tool {name:"drag", arguments:{from:{selector:"#cdp-m1"}, to:{selector:"#cdp-m2"}}}`. `pointer-events:none` is what makes it
work: the marker supplies the coordinates, but browser hit-testing passes through to the real grid
underneath. Remove/re-create markers per drag. Two coordinate traps: (1) a **sticky header inside
the scroll container eats the top rows**: an element under your target point that isn't the grid
(e.g. a BUTTON from the header) means the row is occluded; scroll the container until the target row
sits below the header before placing markers; (2) derive y-coordinates from the RENDERED hour/row
labels' `getBoundingClientRect()` at drag time, never from arithmetic off one block (sub-pixel
per-row error compounds across hours and mis-snaps the drop).
