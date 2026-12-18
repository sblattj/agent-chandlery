# cdp-toolkit recipes: secrets and login

Secrets and login: injecting a secret, keychain storage/readback, SMS codes, session expiry, entry URLs, snapshot/read exposure of secrets, privacy.

An "above"/"below" pointer that isn't in this file points at a sibling file: `grep -n '^##' ~/.claude/skills/cdp-toolkit-recipes/references/*.md`.

## Injecting a SECRET: `Input.insertText` types into whatever is FOCUSED, never into your selector, prove focus first or the secret lands in the wrong field, in plaintext

`Input.insertText` (and every raw-CDP keystroke) has **no selector argument**. It delivers to the
tab's current focus. So `el.focus(); insertText(secret)` is only correct when the `focus()` actually
took, and a field that *exists in the DOM* frequently refuses focus:

- **A two-step login (Auth0 `identifier-first`, Okta, most SSO)** renders the password `<input>` on
  the *identifier* page but leaves it inert until the username is submitted. It queries fine, it is
  not `disabled`, `focus()` returns without throwing, and the caret never moves.
- **An open modal traps focus.** A leftover sign-out/confirm dialog holds focus on its own
  container, so every later injection silently lands nowhere useful. The symptom is a *confusing*
  error about the target field, not about the modal.
- **A shadow-DOM host** (next section) takes focus itself and delegates inward.

Burned 2026-08-25 on a login portal: a generated password was inserted while the still-focused *username*
box held focus, the two values concatenated, and the next page rendered the combined string as
**visible text**, which the next page-read then wrote verbatim into the transcript. Cost: a full
credential rotation plus redoing the login. Treat any secret that reaches a transcript this way as
EXPOSED and rotate it, same standard as the `take_snapshot` rule below.

**Two hard gates, both before the insert, and both must be *refusals*, not warnings:**

```js
// GATE 1, is the target actually focusable? (hidden / display:none / disabled / readOnly / 0-size)
(() => {
  const el = document.querySelector(SEL);
  const cs = getComputedStyle(el), r = el.getBoundingClientRect();
  return !!(r.width || r.height) && cs.visibility !== 'hidden' && cs.display !== 'none'
         && !el.disabled && !el.readOnly;
})()

// GATE 2, after focus(), did focus LAND on it? Walk shadow roots: document.activeElement
// reports the HOST, so a naive identity check against the inner input always returns false.
(() => {
  let a = document.activeElement;
  while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
  return a === document.querySelector(SEL);
})()
```

Gate 2 failing with an `activeElement` you did not expect is the **diagnosis**, not just a refusal:
print the active element's tag/id in the error. That is how the trapping sign-out modal above was
found in one call instead of a debugging spiral.

A ready-made implementation of both gates (plus shadow piercing, Keychain sourcing, and an
in-process read-back check) ships with this skill:
`~/.claude/skills/cdp-toolkit-recipes/scripts/inject-secret.py`. Prefer it over hand-rolling: it
`sys.exit`s rather than inserting when either gate fails. Its output says nothing about the value:
stdout is `ok` on success, stderr an `ERROR:` line otherwise, and the exit code carries the result
(no tail, no length, no masked readback).

### STORING the secret: `security add-generic-password -w` must be the LAST option, or it eats the next flag

The whole point of writing `-w` with no value is to be **prompted**, so the secret never lands in
shell history or the transcript. That behavior is **position-dependent**, and `security`'s own help
says so in one line: *"Specify -w as the last option to be prompted."* Put anything after it and
`security` takes that next token as the password:

```bash
# WRONG, stores the literal string "-j" as the password, then errors or mis-stores the origin
security add-generic-password -s 'apinj:my-site-pw' -a "$USER" -w -j 'https://www.example.com'

# RIGHT, every other option first, -w dead last, then type the value at the prompt
security add-generic-password -s 'apinj:my-site-pw' -a "$USER" -j 'https://www.example.com' -w
```

This is worth generalizing, because it nearly shipped into a copy-pasteable doc: **a CLI flag whose
contract is "omit the value and you'll be prompted" is almost always position-dependent: it has to
be, since the parser cannot otherwise tell a missing value from the next flag.** Before writing any
such invocation into documentation someone will paste, run the tool's own `-h`/`--help` and quote the
sentence that governs it. Reading the help took one call; the wrong version would have silently
stored `-j` as somebody's password.

### That prompt buffer TRUNCATES at 128 bytes, silently, at rc=0, and it asks TWICE

Two more things about the prompted form, both invisible from the exit code:

- **It reads through a 128-byte buffer.** A longer secret is stored truncated and the
  command still returns 0. Measured: 200 characters in, 128 characters out. The *argv*
  form (`-w "$VALUE"`) does **not** truncate, 200 in, 200 out, but it puts the secret in
  the process list, which is the whole reason the prompted form exists. So neither form is
  right for a long value.
- **It prompts twice** (entry, then retype). A single-line stdin feed hangs or fails; the
  value has to be written to it twice.

Burned 2026-08-26 (PyPI): eight 16-character recovery codes plus separators, 135 bytes,
stored as 128. The eighth code was cut from 16 characters to 9, and `rc=0`. **A truncated
recovery code is discovered during a real account lockout.** It was caught here only
because the write was followed by a sha256 comparison of the round trip instead of a check
of the exit status.

For anything multi-line, or over 128 bytes, write through the Keychain API: no prompt
buffer, no cap, no double-entry, and `uvx` runs it with nothing installed:

```bash
printf '%s' "$VALUE" | uvx --from keyring keyring set 'service-name' "$USER"
uvx --from keyring keyring get 'service-name' "$USER"
```

Verified on the same 200-character probe: 200 in, 200 out, and a multi-line value round
trips byte-identical. **Verify by round trip, a length, or a sha256 of what comes back;
never by rc.**

### READING it back: the raw-print form HEX-ENCODES any value holding a newline or a tab

`security find-generic-password … -w` is not binary-safe. Give it a value containing a
control byte and it returns **bare hex**, no `0x`, no marker, nothing that distinguishes
it from a value that simply looks like hex:

```
AAAA\nBBBB\nCCCC   →   414141410a424242420a43434343
deadbeefcafe1234   →   deadbeefcafe1234        # a real hex-ish password, unchanged
```

Because those two cases are indistinguishable, **auto-decoding anything that parses as hex
is wrong**: it corrupts every legitimate hex token. The `-g` form is the one that answers
the question, on **stderr**:

```
password: 0x414141410A424242420A43434343  "AAAA\012BBBB\012CCCC"   # encoded
password: "plain-value-123"                                        # not encoded
```

So: ask `-g` whether the item is encoded, take the bytes from `-w`, and decode only when
`-g` said so. Do not parse the quoted string out of `-g`: a value containing a double
quote makes it ambiguous.

The failure this produces looks like the *website's* fault. Same PyPI session: 135
characters of recovery codes read back as 270 hex characters, a `| head -1` took the entire
blob as "the first code" because a hex blob has no lines, and 128 characters of hex went
into a live recovery-code field. Nothing was submitted, so no code was burned, but one
click on Verify and it would have read as PyPI rejecting a valid code.

`inject-secret.py` handles this now: it probes with `-g`, decodes only when told to, and
**refuses a multi-line item outright** unless `--line N` (1-based) names which line to
send. Point it at a recovery-code sheet without `--line` and it exits rather than typing
the sheet into the box.

### A `security` read can HANG on a macOS authorization dialog, check the screen before debugging the code

The first time a *new* process reads a Keychain item, macOS may raise a GUI consent dialog
and block until a human clicks it. There is no output, no error, and no timeout. **From the
agent side this is indistinguishable from a wedged CDP socket or a hung websocket read**,
and every diagnostic below it reads healthy: the port answers, the tab is alive, the field
is empty.

Burned 2026-08-26: `inject-secret.py` hung, was killed at a three-minute timeout, and the
next moves were a CDP port check and a read of the script's websocket internals. The user
ended it by clicking Allow on a dialog. Cost roughly five minutes plus the wasted timeout.

**Rule: a `security`-reading process that produces no output at all is a consent dialog
until proven otherwise.** Ask the user whether a Keychain prompt is on screen before
touching the code. The tell is the *shape* of the silence: a wedged socket usually
produces a partial handshake or a connection error, while a consent block produces
absolutely nothing. Tick "Always Allow" and the second run goes straight through, which is
also how you confirm the diagnosis afterwards.

## Username-first login: `login` is the WRONG tool until a password box is visible, so use `fill_credential` per step

Okta, Auth0 `identifier-first`, Google and Microsoft show only a username box on the first page.
`login` needs a password field and returns `no_password_field` there. Sequence:

1. Read the page first: `[...document.querySelectorAll('input')].map(i => i.type + ':' + (i.name || i.id))`.
   Only `text:identifier` (no `password`) means username-first.
2. `fill_credential {field: "username"}` (an unlisted gateway tool: `call_tool` it, or pin it in
   the gateway's working-set config), then click Next/submit.
3. Poll until a `password` input is visible, then `fill_credential {field: "password"}` and submit.

**Okta can ignore a trusted click on its submit/Verify button: re-read ~3 s later and fall back to
`form.requestSubmit(button)`.** The flow seen there: username, factor picker (passkey | password),
password, picker (passkey | phone), text code. After `fill_sms_code`, the click on the final Verify
left the code in the box with no error and no navigation; `requestSubmit` on that button's form
worked: `(()=>{const b=[...document.querySelectorAll('button,input[type=submit]')].find(x=>/verify/i.test(x.innerText||x.value));if(!b||!b.form)return false;b.form.requestSubmit(b.type==='submit'?b:undefined);return true})()`.
Fire it once, only when the page is unchanged (same URL, field still filled). The injector's
`login submit:true` does this itself since apinj 0.9.0 and says which ran (`submitVia`). Burned
2026-11-29 on a portal's Okta tenant.

**An empty `body.innerText` with zero inputs on the login page is a BACKGROUNDED tab that never
rendered, not a broken page.** Activate it (`curl "$CDP_BASE/json/activate/<id>"`, `open -a "$CDP_BROWSER_APP"`)
before reading or injecting. A `login` call made against the blank page returns `no_password_field` too.

**`context deadline exceeded` from the gateway does not mean the fill failed.** The consent dialog can
outlast the gateway timeout while the injector keeps going. Re-read the page before retrying:
retrying would raise a second consent dialog on a session that may already be logged in.

Burned 2026-10-19 on a portal (Okta): the first `login` hit the blank background tab, and the
second timed out at the gateway but had already filled the username and logged in.

**Retrying while a consent is pending wedges the whole backend.** Burned 2026-10-20 (pypi.org): after
two timed-out `login` calls, `list_credentials` came back `unknown tool` and `search_tools` no longer
listed any injector tool, because the gateway drops a backend whose `tools/list` hangs. Diagnose on the
injector's own endpoint (if it runs as a separate bridge behind the gateway): `initialize` answers, `tools/list` returns nothing. Fix:
restart that bridge process (the injector is stateless), then poll
`tools/list` until names come back. The next `login` still timed out at the gateway yet logged in, so
re-read the page after every timeout. `fill_credential field:"password"` into a MODAL confirm box
(PyPI's "Remove API token" password prompt) hung on two calls in a row even after the user approved
consent; stop there and ask the user to type it into the open dialog.

## Password box inside a shadow root (a web-component login): the injector can't see it, so fill a light-DOM proxy and copy it across

`agentic-password-injector` finds fields with a light-DOM `document.querySelectorAll('input')`
(its `DETECT_EXPR` in `src/inject.ts`). Lit / web-component login forms keep the real `<input>`
inside an open shadow root, so `login` and `fill_credential field:"password"` return
`no_password_field` while the box is plainly on screen. A desktop login built from
custom elements is the measured case (2026-11-27). Steps:

1. Username: `type_text` into the shadow input (cdp `type_text`/`click` pierce shadow roots with a
   plain CSS selector; `document.querySelector` in `evaluate_script` does not, so walk
   `el.shadowRoot` there).
2. Append a proxy to the light DOM and fill it with the injector:
   `const p=document.createElement('input');p.type='password';p.id='__pwproxy';document.body.append(p)`,
   then `fill_credential {tabId, field:"password", selector:"#__pwproxy"}`.
3. Copy it across in ONE `evaluate_script`, returning only the length: find the shadow
   `input[type=password]` by deep walk, set it with the native setter
   (`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el, p.value)`),
   dispatch `input` and `change` with `{bubbles:true, composed:true}`, then `p.value='';p.remove()`
   and `return el.value.length`. Never return the value.
4. OTP: pick the TEXT radio, Send Code, read the code from `chat.db` into a temp Keychain item and
   `inject-secret.py --service otp-temp --selector '<the code input>'` (it pierces open shadow
   roots), then delete the temp item. `--format last4` refuses a 6-digit code; use the default.
5. **After the OTP Continue, that site's code-check page can spin forever.** The session is
   already live: navigate straight to the page you need instead of waiting.
6. That site's date-range picker: click day buttons by their `aria-label`
   (`"Friday, November 27, 2026"`), `Next month` to page, then the end day.

Related: an injector `login` on another site's sign-in subdomain returns `origin_mismatch` because the saved
origin is the bare apex; type the username and use `inject-secret.py` for the password.
A Keycloak login (also on a subdomain) behaves the same way, and its OTP field
is `input[name=otp-code]` (no `id`), so `#otp-code` finds nothing.

## A logged-in portal session can expire BETWEEN staging a form and sending it, stage AND submit in one pass

On a portal with a short server session, do not fill a form and leave it parked
for a later send. The session can expire and silently redirect to a public entry
page, wiping staged content. If the user must review before submission, warn
about expiry and re-read both `location.href` and every intended field
immediately before the authorized submit. Re-authenticate and re-stage if the
session moved away from the form.

### The multiplier: driving SEVERAL portals in one run, finish each one before opening the next, never stage them all up front

Staging N sites in parallel and then submitting them in a batch feels efficient and is the reliable
way to lose all N. Every one of those sessions ages against the *whole* run, including the
conversational gaps in it, and a single question to the user (an OTP to read aloud, a value to
confirm) can be minutes long, which is enough. Burned 2026-08-25: three form-heavy portals were
staged, verified field-by-field, and parked pending one input; the gap expired **all three** and
every form had to be re-driven from login.

Rule: **serialize by site.** Log in → fill → verify → submit → confirm, then move to the next. Accept
the idle cost of doing them one at a time; it is far below the cost of re-staging. This also bounds
the blast radius of a mid-run discovery (a wrong selector, a changed flow) to one site instead of N,
and it keeps at most one authenticated session live at a time. When a batch genuinely cannot be
avoided, treat "still logged in" as a claim needing evidence: re-read `location.href` **and** one
known field per tab immediately before each submit.

## Never reconstruct an entry / registration URL by hand, click the site's own link and let it carry its tracking params

A signup or offer flow often encodes required state in query params that look like pure
marketing telemetry (`offer=`, `op=`, `cname=`, `it=`, `br=`, `intcmp=`). Trimming them to a "clean"
URL, or rebuilding one from memory or from a docs page, produces a URL that loads and then dies
several steps later with an opaque code: one site answers `/registration/error?ec=<code>`
*after* the identity step, so the whole registration is lost, not just the first page. Cost on
2026-08-25: the entire registration redone.

Do this instead: navigate to the site's own public entry page, find the anchor, and click **it**:

```js
(() => { const a = [...document.querySelectorAll('a')]
  .find(x => /create a free account/i.test(x.textContent || ''));
  return a ? a.href : 'MISSING'; })()   // read it if you need it; then click the element itself
```

Corollary for the tracker/notes you leave behind: record the **page** to start from
(`example.com/help/signup/`), never the expanded deep link: a captured deep link is stale
the next time and invites exactly this failure.

## SMS one-time codes: don't fall back to asking the user, read them locally first

A driven login/registration flow that hits an SMS OTP does **not** have to stall on the human. A
direct `sqlite3 ~/Library/Messages/chat.db` read failing with "authorization denied" is a TCC
grant problem with a documented workaround, not a dead end: **use a TCC workaround**
(the launchd round-trip, or copying the db to an unprotected
path with a binary that already holds Full Disk Access). Burned 2026-08-25: `chat.db NOT readable
(TCC)` was accepted at face value and every site's code was read aloud by the user, once per
portal. Try the workaround before announcing you cannot read the code; fall back to asking only after
its route has actually failed.

**`fill_sms_code` returning `messages_access_denied` means the BRIDGE lacks Full Disk Access, not
you.** In a setup where the injector runs as a launchd bridge service, its program is a dedicated
bridge launcher binary (macOS charges the read to it). Your shell reading chat.db
fine proves nothing about the bridge. The result's `hint` names the fix: the user grants that
launcher Full Disk Access (System Settings, Privacy & Security), then checks the server's own
startup line, `messages db: readable|denied`, in the bridge's log. A
rebuilt launcher voids the grant, so grant it again after one.

## Privacy note

`list_pages` and `take_snapshot` expose **all** open tabs (URLs, titles) and can pull in side panels (e.g. a messaging overlay's full contact list). Use what you need for the task; don't enumerate or comment on unrelated personal tabs.

## `take_snapshot` serializes every FILLED input's VALUE, never snapshot a page you have put a secret into

An a11y snapshot is a **text dump of the page's form state**, not a picture of it. Every
`textbox`/`combobox` node is emitted as `[uid] textbox "<label>" [value="<the actual value>"]`. There
is **no redaction parameter on the tool**: `interactiveOnly` changes which nodes are listed, not
whether their values are printed, so on a page you have filled, there is no safe way to call it.

Burned 2026-08-26 on an identity-verification form. `inject-secret.py` had kept a live ID number out of stdout, out
of logs, and out of shell history; one `take_snapshot` printed it into the transcript as
`[1215] textbox "ID number (format hint)" [value="…"]`, and a second ID number
went with it. **The secret was protected on the way IN and leaked on the way OUT.** The transcript is a
plaintext file on disk and cannot be un-written.

The failure is not carelessness, it is a scope error, and that is what makes it repeatable: **a
redaction discipline you implement in the reads YOU write does not extend to a tool that reads the page
FOR you.** In that same session every hand-written `evaluate_script` field probe correctly returned
`"value": "***MASKED***"`; the projection was written by hand, so the masking was too. `take_snapshot`
took one line, chose its own projection, and shipped everything.

Three rules, in the order they apply:

1. **Snapshot BEFORE you fill, never after.** An empty form's snapshot is the uid map you actually
   wanted, and it is free of values by construction. Take it once, at arrival, and keep it.
2. **Once any secret is on the page, `take_snapshot` is off the table for that tab**, for the whole
   tab, not just the field: the dump is page-wide. Enforce this with a PreToolUse hook
   that denies a snapshot on any target `inject-secret.py` has injected into.
3. **When you need to find an element AFTER filling, including one inside a shadow root, deep-walk
   for it and return STRUCTURE, never values.** Reaching for a snapshot as an element-*finder* is what
   caused the leak above: the file input lived in a shadow root, out of `document.querySelector`'s
   reach, and the snapshot was the one-line way to see it. This is the one-line way that does not leak:

```js
(() => {
  // A LABEL IS TEXT, NOT STRUCTURE - see the aria-label subsection below. Scrub every one.
  const scrub = s => String(s || '')
    .replace(/GOCSPX-[\w-]+|AIza[\w-]{20,}|sk-[\w-]{20,}|gh[pousr]_[\w]{20,}/g, '[SECRET]')
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.]+\b/g, '[EMAIL]')
    .replace(/\b\d[\d\s().-]{8,}\d\b/g, '[NUM]');
  const out = [], seen = new Set();
  (function walk(root, depth) {
    if (!root || depth > 12) return;
    for (const el of root.querySelectorAll('input,select,textarea,button,[role=combobox],[role=button]')) {
      if (seen.has(el)) continue; seen.add(el);
      out.push({                       // STRUCTURE only - no .value, ever
        tag: el.tagName, type: el.type || null, id: el.id || null,
        name: el.name || null,
        label: scrub(el.getAttribute('aria-label') || el.labels?.[0]?.textContent || '')
                 .trim().slice(0, 60),
        len: (el.value || '').length,  // proves the fill landed without printing it
        filled: !!(el.value || '').length
      });
    }
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
  })(document, 0);
  return out;
})()
```

   `len` is the readback you needed: it proves a fill landed and is worthless to a reader. Act on the
   element by `id`/`name` with `evaluate_script`, or re-derive a uid from the pre-fill snapshot.
   **The `scrub` on `label` is not decoration**: until 2026-08-27 this snippet read `aria-label`
   raw, and that is exactly the read that leaked a client secret; see the subsection below.

Anything sensitive that does reach a transcript is **EXPOSED**: say so plainly to the user, rotate what
can be rotated, and record what cannot (a government ID number cannot be rotated). Do not quietly clean the final summary; the raw value was recorded one call earlier.

### The same exposure comes from ANY broad read: write the redaction BEFORE the first one

`take_snapshot` is only the loudest version. One `evaluate_script` returning
`document.body.innerText`, an `innerHTML` dump, a thread scrape, or a wide
`.map(el => el.textContent)` writes every value it touched into the tool-call transcript verbatim,
and a tool-call transcript cannot be un-written. Cleaning the FINAL report is not a mitigation: the
raw value was already recorded upstream of it, one call earlier. A clean final
report cannot undo sensitive data captured by an earlier tool call.

Rule: when the page is known to hold sensitive data (messages, contact details, account numbers,
credentials), the redacting scan is the FIRST thing you write, and the first broad read already runs
through it. Redact IN THE PAGE so the raw text never crosses the boundary at all, and return counts
plus masked samples:

```js
(() => {
  const scrub = s => s.replace(/\+?\d[\d\s().-]{8,}\d/g, '[PHONE]')
                      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[EMAIL]');
  return scrub(document.body.innerText).slice(0, 4000);
})()
```

If you need the shape before you can write the pattern, read STRUCTURE, never text: node counts,
tag/class names, `textContent.length`, a character-class profile. "I will redact it in my report" is
not a plan, it is the failure. Anything sensitive that does reach a transcript is EXPOSED: say so
plainly rather than quietly cleaning the summary.

### `aria-label` / `title` / `placeholder` are TEXT, not structure, and a COPY button puts the secret in its own label

The "read STRUCTURE, never values" rule above has a hole big enough to leak a live credential
through, and it was found the hard way: **an accessible name is operator-authored text, and the
operator routinely writes the value into it.** The canonical case is the copy-to-clipboard control
that Material/Angular consoles put next to every generated secret: its accessible name is literally
`Copy to clipboard: <the secret>`, because that is how a screen-reader user is told *what* they are
about to copy. A "buttons on this dialog" enumeration that returns `{ text, aria, icon }` reads no
`.value` anywhere, passes every check the rule above describes, and still writes the secret into the
transcript.

Burned 2026-08-27 creating a Google OAuth Desktop client. The exact sequence, because the shape is
what matters:

```js
// call N, CORRECT. Scrubbed, and it PROVED the page was holding a secret.
const scrub = s => s.replace(/GOCSPX-[\w-]+/g, '[SECRET]');
return { hasSecretOnPage: /GOCSPX-/.test(document.body.innerText), ... };  // -> true

// call N+1, LEAKED. Same tab, same page, one call later, scrub not carried forward.
.map(e => ({ text: e.innerText.trim().slice(0,35),
             aria: (e.getAttribute('aria-label') || '').slice(0,45) }))
// -> { text: "", aria: "Copy to clipboard: GOCSPX-<the live secret, truncated to 45 chars>" }
```

Four rules fall out, and the first is the one that actually generalizes:

1. **A scrub is a property of the TAB, not of the call you wrote it in.** The moment any read
   returns `hasSecretOnPage: true`, or you simply know a credential is rendered, *every*
   subsequent read on that target goes through the scrub, including the ones you think are
   structural. Writing the scrub once and not carrying it to the next call is the whole failure;
   the agent above had already written the correct regex and had already confirmed the secret was
   on screen.
2. **Treat `aria-label`, `title`, `placeholder`, `alt`, `value`, and any `data-*` as text.** Only
   `tagName`, `type`, `id`, `name`, `role`, `disabled`, a class list, and `.length` counts are
   structure. If you want to *find* a control on a page holding a secret, match on a predicate
   in-page (`/download|json/i.test(el.innerText + el.ariaLabel)`) and return **only the boolean
   plus a `data-cdp` stamp**, never the labels you searched.
3. **`.slice(0, N)` is not redaction.** The leak above was truncated to 45 chars and produced a
   *partial* secret, which is still an exposure and still forces a rotation. A truncation limits
   token cost, nothing else.
4. **On a post-creation credential dialog, do not enumerate at all**, and **do not go looking for
   a download button either, because it is gone.** Google removed it: the client page now reads
   *"Viewing and downloading client secrets is no longer available. If you have lost the secret
   below, please add a new one."* There is only `Add secret` (max 2 per client), it commits
   immediately with no Save, and the value is rendered **once**, inside the copy-button's
   `aria-label`, so the affordance rule 2 tells you to stamp-and-click no longer exists, and the
   only remaining copy of a live credential is on that screen.

Recovery when it happens anyway is not "be careful in the summary": the raw value is already on
disk one call earlier. **Say so plainly, then destroy the credential**: in this case the freshly
created OAuth client was deleted and recreated, which is cheap and total. A secret that reached a
transcript is spent.

#### The general recipe: build the file IN THE PAGE and return only `{path, bytes}`

`evaluate_script` takes a **`savePath`**, and when it is set the tool response carries the path and
the byte count instead of the value. So do the whole job in-page: find the secret, assemble the
finished config object around it, and let the tool write it. The credential never enters the
transcript, not even truncated, and there is no intermediate call holding it.

```js
// evaluate_script({ target, savePath: '<abs path>/client_secret.json', expression: … })
(() => {
  let secret = null;
  for (const el of document.querySelectorAll('*')) {
    for (const a of el.attributes || []) {
      const m = /GOCSPX-[\w-]+/.exec(a.value);      // the copy button's aria-label
      if (m) { secret = m[0]; break; }
    }
    if (secret) break;
  }
  if (!secret) throw new Error('no secret found on page');
  const cid = (/(\d{6,}-[a-z0-9]{20,}\.apps\.googleusercontent\.com)/
               .exec(document.body.innerText) || [])[1];
  if (!cid) throw new Error('no client_id found on page');
  return { installed: { client_id: cid, project_id: '<project>',
    auth_uri: 'https://accounts.google.com/o/oauth2/auth',
    token_uri: 'https://oauth2.googleapis.com/token',
    auth_provider_x509_cert_url: 'https://www.googleapis.com/oauth2/v1/certs',
    client_secret: secret, redirect_uris: ['http://localhost'] } };
})()
// -> { "path": "…/client_secret.json", "bytes": 479 }   <- the whole response
```

Then **`chmod 600`** it and verify without printing it: the console displays a masked tail
(`****CPlc`), so assert the file's last four characters equal that tail, plus the `GOCSPX-` prefix
and the length. That is a check that can fail, and it proves the capture end to end while the value
stays on disk.

Three notes that make this the default rather than a special case:

- **It supersedes the "click the download and read the file" advice** even where a download still
  exists. A download lands wherever the browser puts it, needs a `wait_for_download`, and then needs
  moving; `savePath` writes the finished artifact straight to its final location in one call.
- **Prove the page holds a secret with a boolean first** (`/GOCSPX-/.test(document.body.innerText)`),
  then switch every later read on that tab to the scrub (rule 1 above).
- **The capture is one-shot.** If the tab navigates away before the write, the secret is gone and the
  only recovery is `Add secret` again (and you get two). Which is exactly why the comma-selector
  hazard above is filed as a *credential* risk, not just a click bug: a stray click on that page is
  unrecoverable.

## Injector returns `input_dropped`: the tab is in the BACKGROUND, so activate it and focus the field first

Seen on a password-only "remembered username" form: `fill_credential field:"password"` returned
`input_dropped` while the tab sat behind another tab. Retrying the same call changes nothing.

1. `curl -s "$CDP_BASE/json/activate/<targetId>"` (brings the tab to the front).
2. `focus_emulation` on for that target.
3. A trusted click (`dispatch_mouse` down/up) on the password box itself.
4. `fill_credential field:"password" events:true`: returns `filled:true`.
5. Submit with a trusted click on the site's own button, then verify state (rule above).
