# cdp-toolkit recipes: forms inputs

Filling inputs: React/MUI controlled inputs, contenteditable, masked date/tel, required flags, scroll lock, multi-step forms, hidden duplicate fields, Salesforce, multi-panel settings.

An "above"/"below" pointer that isn't in this file points at a sibling file: `grep -n '^##' ~/.claude/skills/cdp-toolkit-recipes/references/*.md`.

## REPLACING all text in a rich-text contenteditable (ProseMirror / TipTap / Lexical): a DOM Range selection is IGNORED, so the paste APPENDS

A rich-text editor is not a `<textarea>`, and the tells are easy to miss: `document.querySelectorAll('textarea')`
returns NOTHING, the field is a `div[contenteditable="true"][role="textbox"]`, and there is no `maxlength`
attribute anywhere; any character cap lives in the `aria-label` as prose ("Description, maximum 2,000
characters"). Identify the engine from the class list before doing anything: `.ProseMirror` / `.tiptap` =
ProseMirror or TipTap, `data-lexical-editor` = Lexical.

**The trap that costs a whole edit: these editors keep their own internal selection state, independent of the
DOM selection.** Building a select-all in script (`range.selectNodeContents(ed)` + `sel.removeAllRanges()` +
`sel.addRange(range)`), then dispatching a `paste` does NOT replace anything. The editor never learns about
your selection, so it inserts at ITS cursor and you get **old + new concatenated**, with nothing erroring.
The tell is arithmetic: the resulting length equals `oldLen + newLen` exactly (seen live: 1868 + 2351 = 4219).

Fix: make the EDITOR own the selection by using real input, then paste:

1. **Real cdp `click`** on the editable (focus it for real, not `el.focus()`).
2. **Real `press_key`** `a` with `modifiers: ["Meta"]` (macOS) / `["Control"]`. Verify before pasting:
   `window.getSelection().toString().length` should be within a few chars of the editor's `innerText.length`
   (block boundaries aren't counted by `toString()`), and BOTH `anchorNode` and `focusNode` must be inside the
   editor.
3. **Dispatch the paste** with a real `DataTransfer`: this part can stay programmatic; it works once the
   selection is genuine:

```js
(text) => {
  const ed = document.querySelector('[data-cdp="target"]');
  const sel = window.getSelection();
  if (!ed.contains(sel.anchorNode) || sel.toString().length < 100) return { aborted: true };  // guard
  const dt = new DataTransfer();
  dt.setData('text/plain', text);
  ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  return { lenAfter: ed.innerText.length, lenExpected: text.length };   // delta 0 = clean replace
}
```

Guard the paste on the selection actually covering the content (above), so a failed select-all aborts instead
of silently appending. Plain `\n\n`-separated text pastes as proper paragraphs; no need to synthesize Enter keys.

**`innerText` OVER-COUNTS versus the app's own character counter: never argue with the counter.** These
editors render each paragraph as its own block element, and `innerText` joins blocks with an extra newline, so
a 10-line value reads as `len + 9`. That looks exactly like "I'm 9 characters over the limit" and tempts a
pointless trim. The framework's own counter (`1,988/2,000`) is authoritative because it counts the model, not
the rendering; read it out of the page and trust it over your own measurement.

**Cmd+A is scoped per-control, and it is NOT reliable in a plain `<input>`.** The same `press_key` `a` with `modifiers:['Meta']`
(`call_tool {name:"press_key", arguments:{key:"a", modifiers:["Meta"]}}`) that correctly selects all inside a contenteditable can leave a focused `<input>` untouched, so the
next `type_text` APPENDS ("Observability" + "OpenTelemetry" = `ObservabilityOpenTelemetry`). For a plain input,
verify `.value` after clearing, or just reload the form; a fresh form is one call and always correct.

## Filling a React/MUI controlled input: `fill`/`type_text` may not "stick"

`fill` and `type_text` both commit via `Input.insertText`, which sets the DOM `.value` and fires an `input` event, but **React/MUI controlled inputs often ignore it**. React tracks the field through an internal `_valueTracker`, and the synthetic insert doesn't update it, so the component's state stays empty. Symptom: the value is visibly in the box (a snapshot even shows `value="…"`), yet pressing Enter or clicking the submit/search button does **nothing**; the framework still thinks the field is blank.

**The blunter sibling: `type_text` returns `{typed: true}` and the field is EMPTY: usually a pre-hydration race, and a plain retry fixes it.** Distinct from the value-tracker case above (where `.value` reads back fine and only the framework state is stale): here the DOM value itself never landed. It happens when the insert fires before React has hydrated/attached to a freshly navigated page, so the field is real, focusable, and reported as typed, but the first keystroke batch goes nowhere. The tool's `typed: true` only means "insertText was dispatched", never "the field holds this". **Always read every field back before submitting a multi-field form**: one cheap call covers the whole form and catches which one dropped:
```js
(() => [...document.querySelectorAll('input')].filter(i => i.offsetParent)
        .map(i => ({ name: i.name, v: i.value })))()
```
On an empty field, **retry the identical `type_text` once** before escalating to
the native-setter recipe below. Escalate only if the retry also comes back empty.

Fix: set the value through the **native setter**, then dispatch a bubbling `input` (and `change`) so React's tracker updates:

```js
(() => {
  const el = document.querySelector('#some-input');
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  set.call(el, 'example-value');                              // bypasses React's value-tracker shim
  el.dispatchEvent(new Event('input',  { bubbles: true }));  // React's onChange listens here
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return el.value;
})()
```

**The native setter is not always enough.** Some frameworks keep validation
state outside the DOM value and accept only real input events. If a value reads
back correctly but validation still reports the field missing, stop using
programmatic `.click()` or synthetic events. Stamp the visible control, drive it
with a real cdp click or keystroke, and verify both the rendered state and the
framework's validation result. Remember that a real click toggles; do not
pre-toggle controls programmatically and then click them again blindly.

**This generalizes to React Native Web surfaces.** Buttons carrying generated
`css-...` and `r-...` class names may ignore a programmatic `.click()` while a
real cdp click advances the rendered state.

**Treat a completeness message as UI copy, never as evidence.** Cross-check the
rendered row count against any total the page reports elsewhere before claiming
full coverage.

For generated `_input_<hash>` fields, prefer `type_text` and scan for every
visible control before submitting. Do not assume that a value read-back proves
framework state committed; validation or the framework's own change handler is
the stronger check.

**Custom-field ids that start with a digit need `[id="…"]`, never `#<id>`.**
A CSS id selector cannot start with a digit without escaping, while the
attribute form works regardless of the first character.

**A label's `for` target may be a wrapper rather than the real combobox.** If
`getElementById(label.htmlFor)` does not return an input, walk the label's
container for `input[role=combobox]`. Type the filter, then click the rendered
`[role=option]`; a typed value alone may not commit the selection.

**A combined city/country combobox may be a fixed country picker, not a city
geocoder.** Inspect the rendered option set after a short filter. A short fixed
list means country selection; debounced address suggestions indicate a
geocoder. Do not record a user's real location in a reusable recipe or test.

**If the site exposes an authorized deep link, it can be safer than fighting a
search widget.** Read real navigation anchors from the page and use their
`href` values; do not guess routes, and never record record identifiers or
tokenized links in a transcript or repository.

**Legacy session flows cannot be reconstructed from a deep URL alone.** If a
route bounces to terms or login, replay the site's own authorized sequence.
Keep private record identifiers out of logs and reusable code, resolve the
actual input segmentation at runtime, wait for post/redirect/get navigation,
and re-authenticate if the session silently returns to its entry page.

**Matching the right input, by `label[for]`, not just `aria-label`.** When you locate a field in `evaluate_script` to fill it, framework forms often give the input its accessible name through an associated `<label for="id">` rather than an `aria-label`/`placeholder` *on the input itself*, so a match keyed on `aria-label` returns `MISSING` for a field that's plainly on screen. Resolve via the label: find the `label[for]` whose text matches, then act on `document.getElementById(label.htmlFor)`.

```js
(() => {
  const lbl = [...document.querySelectorAll('label[for]')].find(l => /date of birth/i.test(l.textContent));
  const el  = lbl && document.getElementById(lbl.htmlFor);
  return el ? el.id : 'MISSING';
})()
```

This is common on forms whose accessible names come only from associated labels.

**Styled checkboxes: the `<input type=checkbox>` is often rendered offscreen.**
If a click reports an impossible coordinate and `checked` stays false, click
the visible `label[for="<id>"]` instead, then read `input.checked` back.

**Styled `role="switch"` inputs can be offscreen with no associated label.** If
the input has a zero-size bounding box, walk up its ancestors to the first
visible switch container, stamp and click that element, then verify `checked`
or `aria-checked`.

## Masked `MM/DD/YYYY` date inputs: clear to fully empty, then drive with per-digit `press_key`

A masked/controlled date input can defeat both `fill` and `type_text` when the
field is already populated or partially edited. Values may revert or become
garbled because the mask reformats on every input event while the caret remains
at the wrong position.
The mask reformats on every `input` event and mishandles an `Input.insertText`-based clear plus caret placement.

What actually works, in order:
- **A pristine, never-touched empty field:** a single `type_text` of raw digits (`call_tool {name:"type_text", arguments:{text:"01012019"}}`)
  formats correctly to `01 / 01 / 2019`; the caret is naturally at position 0. This is the ONLY case where
  `type_text` is reliable here.
- **Changing an already-filled field:** `fill(rawDigits)` works on a CLEAN populated field about 3 of 4 times
  (it clears then reformats), but verify every one: in a parallel batch of four `fill`s, one silently reverted
  (React re-render race, see below). Retry the reverted one alone and it lands.
- **A field that `fill` has already garbled (mask remnants like `__ / _1 / 2262`):** stop retrying `fill`/`type_text`.
  Hard-clear it: `click` the field → `press_key {key:'End'}` → `press_key {key:'Backspace'}` ~10-14× until a read shows
  `__ / __ / ____` (a stray digit often clings to the year; `End` + more Backspaces clears it) → THEN type each
  digit as its own real `press_key {key:'1'}`, `press_key {key:'2'}`, … . Per-digit real keystrokes are what the mask is
  built for; they land in order where `type_text`'s single insertText did not. Verify the final value by reading
  `.value` back.

**Parallel `fill` on sibling controlled inputs races the re-render: verify each, don't trust the batch.**
Filling four date fields in one message left three correct and one reverted to its prior value with no error;
the tool returned `filled: true` for all four. Setting one controlled/masked field triggers a re-render that can
invalidate the fill your batch just applied to a sibling. Either fill controlled date fields ONE per message, or
always read every field back after the batch and re-fill the misses (same family as the batch-clobber trap in the
React-controlled native-`<select>` section, but it bites plain masked inputs too).

## A masked `type="tel"` field can defeat BOTH `type_text` AND the native setter, and its `.value` reads EMPTY until focused

Distinct from the value-tracker and masked-date cases, an `<input type="tel">`
behind an input mask can ignore synthetic insertion and expose a stale or empty
`.value` until focused. Consequences: (1) never trust a masked field's `.value` as proof of
persistence; the ONLY ground truth is reopening the SAVED section and reading after a focus/keypress;
(2) when a masked value won't survive a save, drive it with real keystrokes (`click` to focus, then per-digit
`press_key`), same fix as the masked-date field. When the field is genuinely optional, don't burn calls
fighting it; confirm it's not required (see next) and move on.

## On a validated React form, `required`/`aria-required` reads FALSE until the first SUBMIT, never promise "no required fields" from a pre-submit scan

A React/Chakra/MUI form often attaches its required-ness at validation time, so a pre-submit sweep for
`el.required` / `aria-required` / a label `*` returns clean even for fields that
will block; the flags can appear only after a submit attempt fires validation.
The honest read of completeness is to trigger validation (or accept you cannot know pre-submit); phrase it as
"nothing flags on the current unsaved state; a submit may reveal required fields," never "it will submit
clean." Same family as the "Missing entry for required field" surprise above, but here even the
`required` attribute itself is absent pre-submit.

## A branded/embedded form can be SCROLL-LOCKED, detect with ONE test, don't thrash

Some embedded forms hard-lock programmatic scrolling: every approach reads back
`scrollTop 0`. Any control below the lock is then unreachable by automation.

**Detect it with ONE test, early.** After the first fill, run a single scroll + read:
```js
(() => {
  const before = document.documentElement.scrollTop;
  window.scrollTo(0, 2000); document.documentElement.scrollTop = 2000;
  return { before, after: document.documentElement.scrollTop };   // after still 0 ⇒ LOCKED
})()
```
If `after` stays 0, **stop**; do not cycle through scroll variants. Fill everything reachable ABOVE the lock (text inputs, file uploads, the upper dropdowns that are already on-screen), then **hand the deep dropdowns + final submit to the user** with a packet listing exactly which fields remain (label + current value). The user's real scroll reaches them in seconds. (`take_screenshot` full-page still renders the whole form for the handoff packet even though you can't scroll-and-click it.)

## Legacy/React multi-step forms: three traps that look like failures but aren't

Driving a fragile multi-step wizard or React SPA edit dialog can trigger three
conditions that look like automation failures even when state persisted.

1. **An `evaluate_script` 15s timeout *during a save* = the SPA hung on a server round-trip, not your code, and the write usually STILL persisted.** A React save dialog can block the main thread (or hang a fetch) long enough that `Runtime.evaluate` times out, AND it can visually revert a controlled `<select>` to its "Select" placeholder mid-save. Both read as "the save failed." It usually didn't. **Verify by RELOADING the page and re-reading the persisted value, never trust the immediate post-save dialog state.** (Three back-to-back timeouts plus a "Select"-looking revert all masked a save that had already committed.)

2. **Custom radios/checkboxes are `opacity:0` / ~13px → cdp `click` fails ("not visible"); drive them via the DOM, and check `disabled` + the value↔label offset FIRST.**
   - cdp `click` on the input errors or no-ops (it's visually hidden). Use DOM `.click()` for an *enabled* control, or `el.checked = true` + dispatch `change` for one that resists `.click()`.
   - **A `disabled` control won't POST even if you force `.checked = true`**: disabled form controls are excluded from form submission. Read `el.disabled` before assuming a forced check took. (Tier radios at/below the account's *current* tier were `disabled`; forcing them looked set but would never have submitted.)
   - **The `value`/`id` can be offset from the visible label.** Don't bind to the `id`, and don't assume `value="N"` is the Nth visible option; dump each control's *row text* and bind to the value you verified (e.g. the radio whose row says "Premium Plan"). (An id-based guess would have picked the wrong tier: value="4" was the displayed "Level 3", id `…Level2` was actually "Level 2".)
   ```js
   (() => {
     const r = document.querySelector('input[name="Grp"][value="4"]');
     if (r.disabled) return 'DISABLED, would not POST even if forced';
     if (!r.checked) r.click();                 // enabled custom radio
     return { checked: r.checked, allDisabled: [...document.querySelectorAll('input[name="Grp"]')].map(x=>x.disabled) };
   })()
   ```

3. **Setting a field in the *same tick* its step/section renders gets overwritten by the step's init (a render race).** A chained "drive all N steps in one async `evaluate_script`" pass that sets step-K's fields the instant step K appears can have its values wiped by the step's own initializer. Set each step's fields **after the step settles**: a short `await` after the `Continue` click, or a separate `evaluate_script` per step, not in one fast pass. (A mega-evaluate set a `<select>` the tick its step rendered → validation still reported it blank; re-setting it after the step settled fixed it.)

## A form can carry a HIDDEN duplicate field set (a preview/template copy) with near-identical ids, target the VISIBLE control, not the first id match

Some framework forms render two copies of every field: live inputs plus a
hidden preview/template set whose ids differ only by a suffix. If a selector
lands on the hidden copy, a click reports zero size or a fill changes a field
the user never sees. Resolve label text among visible nodes only, then read back
the actual id:

```js
(() => {
  const hit = [...document.querySelectorAll('label,[role=radio],button')]
    .filter(e => e.offsetParent && e.getBoundingClientRect().width > 0)
    .find(e => (e.textContent||'').trim() === 'Option B');
  return hit ? (hit.getAttribute('for') || hit.id) : 'MISSING';
})()
```

Related: a **"Preview and Send"** action can open a confirmation modal with its
own final **Send**. Screenshot to confirm the modal opened, scope the selector
to that modal, and do not infer authorization for the irreversible final send.

### The nastier variant: a WRAPPER element and its inner `<input>` share the SAME `id`, always qualify the tag, `input#foo` not `#foo`

Angular/Vue/Web-Component design systems routinely stamp the caller's `id` onto **both** the custom
wrapper element and the real `<input>` inside it. That is invalid HTML, and browsers resolve
`document.querySelector('#foo')` to the **first** match in document order: the wrapper. There is no
error: `focus()` on a wrapper `<div>`/custom element succeeds, `.value = x` assigns a harmless
expando property, and a fill "succeeds" while changing nothing the form will ever submit. Worse,
because focus never moved, a following `insertText` lands in whatever field was focused before, so
a run of fills **concatenates into one earlier box**. Seen 2026-08-25 on a long personal-details form,
where four fields were each duplicated and three values piled into the first-name field.

- **Always write `input#<id>`** (or `select#`, `textarea#`) rather than a bare `#<id>`.
- **Confirm the duplication before believing a fill:** `document.querySelectorAll('#foo').length > 1`
  and `document.querySelector('#foo').tagName !== 'INPUT'`.
- **The read-back is what catches it**, and it must read `input#foo`. A read-back through the same
  bare `#foo` returns the expando you just set and confirms your own mistake.
- If the wrapper owns an open shadow root instead of containing a light-DOM input, this is the
  shadow-DOM case above; pierce rather than re-qualify.

## Framework pages (Salesforce/Visualforce, etc.) render HUNDREDS of hidden fields, a "dump all inputs" probe blows the token cap

A first `evaluate_script` that returned every `input`/`button` on a Salesforce/Visualforce page came back ~75KB and overflowed the tool's return cap, because these frameworks emit a large tail of hidden state fields (`ViewState`, per-widget mask state, RichFaces bookkeeping) alongside the few controls you actually want. **On any framework-heavy page, make the FIRST probe surgical:** filter to the visible/relevant nodes and project only the fields you need (`id`, `name`, `value`, `type`), e.g. `[...document.querySelectorAll('input.rowField')].map(i => ({id:i.id, val:i.value}))`, never `.map(el => el.outerHTML)` or a whole-form dump. Same instinct as the redaction rule below (a wide read is expensive and hard to walk back); here the cost is a blown return you then have to re-query around.

## Salesforce **Lightning** (`lightning-*` tags): `getElementById` returns null for fields that plainly exist, and a `lightning-combobox` option's `textContent` is EMPTY

Lightning is a different beast from the Visualforce page above: it is web components all the way down,
and every field sits inside an **open shadow root**. Two distinct traps, both of which read as "the page
is broken" rather than "my selector cannot see it":

1. **`document.getElementById('input-207')` returns `null` while the field is visibly on screen and its
   id is right there in the a11y tree.** `getElementById` and `querySelector` do not cross a shadow
   boundary. Deep-walk `el.shadowRoot` recursively (see the shadow-root section above, and the
   structure-only walker in the snapshot section) and resolve by id from inside.

2. **`lightning-combobox` option elements have EMPTY `textContent`.** Their visible label lives in
   *their own* nested shadow root, so a "find the option whose text is Option A" match finds nothing, on
   every option, and looks like the dropdown never opened. **Match on the `data-value` attribute
   instead**; that is on the light-DOM element and is the option's API name:

```js
(() => {
  const deep = (root, sel, out = []) => {
    if (!root) return out;
    out.push(...root.querySelectorAll(sel));
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) deep(el.shadowRoot, sel, out);
    return out;
  };
  const box = deep(document, 'lightning-combobox')[0];
  deep(box, 'button,[role=combobox]')[0].click();          // open it
  const opt = deep(box, '[data-value="OPTION_A"]')[0];           // NOT a textContent match
  opt.click();
  return { picked: !!opt };
})()
```

Corollary: on Lightning, a field's `value` read back through the deep walk is authoritative, but the
**visible** combobox often still shows `"Select an Option"` for a beat after the click; settle before
reading, and confirm from the input's value, not the trigger's label.

## Multi-panel settings pages reuse `name=` across forms, scope every selector to the dialog, and verify the MUTATION, not the input

A settings page that renders one form per record can give every panel's rename
field the same `input[name="name"]`. A selector intended for a modal then lands
in the first background form instead. Two rules: (1) resolve the dialog's input explicitly
(`[...document.querySelectorAll('input[name="name"]')].find(i => i.closest('[role=dialog],[class*=modal i]'))`),
stamp it, and act on the stamp; (2) confirm the flow by the OUTCOME (the new record in the list /
the account id appearing), never by reading the input value back; a filled-looking field proves nothing.
Corollary from the same flow: React re-renders strip `data-cdp` stamps between calls (a stamped Save
button was gone one call later), and a dialog can dismiss ITSELF silently with nothing saved; if a
stamp misses, re-query fresh and re-verify the dialog still exists before assuming progress.

**The same trap with no framework in sight: any render that does `container.innerHTML = ''` DESTROYS the stamped node itself.** A snapshot `uid` is a raw `backendDOMNodeId` and a `data-cdp` stamp is an attribute on one live node, so both die with the element, not merely with its position. Seen on a vanilla dashboard whose filter chips are rebuilt wholesale on every render: the stamp went stale within the same call that created it, the click failed once and worked after a re-stamp, which reads as flakiness rather than as a rebuild. **When you need to walk SEVERAL states of such a control, do it in ONE in-page async loop using programmatic `.click()`** (four filter states in a single call), because the chips hang off a delegated listener on the surviving container and a programmatic click bubbles to it exactly like a real gesture. One real cdp click plus a re-stamp per state costs a call apiece and re-runs the same race each time. Caveat: this shortcut works only where a delegated listener owns the behavior. Framework-controlled widgets (design-system buttons/radios, Radix checkboxes) still need a real cdp `click`; see their sections above.
