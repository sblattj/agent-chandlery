# cdp-toolkit recipes: submit and verify

Submitting and proving state: multi-task portals, auditing settings pages, submit success claims, fresh-context re-reads, outward-facing submits, settings tables.

An "above"/"below" pointer that isn't in this file points at a sibling file: `grep -n '^##' ~/.claude/skills/cdp-toolkit-recipes/references/*.md`.

## Multi-task portals: find the STATUS/overview page and enumerate ALL tasks before declaring the form "done"

A form-heavy onboarding portal is usually a set of independent tasks, not one
long form, even when a task page looks self-contained.
Before claiming a multi-task portal is complete: navigate to its task-list/status/overview page (Save often
lands there) and read EVERY task's state. Two corollaries seen the same day: a task showing "orange/pending"
after a clean Save means "saved DRAFT," not "missing data"; it goes green only via a per-section **Submit**
(distinct from Save); and the task-row opener on a Chakra list was the arrow-SVG (by DOM order), not the row
`<div>`; clicking the div did nothing and a loose "nearest single button" climb opened the hamburger menu.

## AUDITING a settings page you don't intend to fill: run the field inventory, and read the BOOLEANS not the prose

The labelled field-inventory snippet in the redaction section below is written up as a
form-*filling* tool ("snapshot before you fill", "find an element AFTER filling"), and that framing
is why it gets skipped on the far more common job: **reading a console page to decide whether its
configuration is complete.** Run it there too. It is the same three lines and it is the only thing
on the page that cannot be misread.

Burned 2026-08-31 (Google Cloud Auth Platform → Branding). One `evaluate_script` returned, in a
single result, both halves of the answer:

```jsonc
"text":  "… App domain … Application home page  Provide users a link to your home page
          Application privacy policy link  Provide users a link to your public privacy policy …"
"fields": [ {"id":"_0rif_mat-input-0","len":27,"filled":true},    // App name
            {"id":"_0rif_mat-input-1","len":0,"filled":false},    // homepage
            {"id":"_0rif_mat-input-2","len":0,"filled":false},    // privacy policy
            {"id":"_0rif_mat-input-3","len":0,"filled":false} ]   // terms
```

Five of six real inputs empty, and the verdict reported to the user was **"Branding: complete"**,
formed from the page's *prose* (no incomplete banner, "Verification is not required since your app
is in Testing"). The empty fields were the exact ones that blocked the production publish the user
asked for one message later, and it took loading the publish flow and reading the console's own
error string to catch it.

Three rules come out of it, in the order they bite:

1. **A structured signal you deliberately collected outranks the prose sitting next to it.** If
   your script computed `filled`, the verdict is `filled`. Prose is the page's marketing about
   itself; a banner's absence is not evidence of anything.
2. **Carry the LABEL, or the booleans are unactionable and you will skip them.**
   `_0rif_mat-input-1` cannot be argued with *or* acted on, so "four empty inputs" reads as noise
   rather than as "homepage URL and privacy policy URL are empty." The snippet in the redaction
   section already has `label: scrub(el.getAttribute('aria-label') || el.labels?.[0]?.textContent
   || '')`; that field is what makes the inventory a finding instead of a curiosity. Framework
   forms usually name the input through a sibling `<label for=…>`, not an attribute on the input,
   which is why the `el.labels?.[0]` half is load-bearing.
3. **A COMPLETENESS VERDICT IS SCOPED TO THE MODE IT WAS MEASURED IN, and mode changes the
   requirements.** "Complete" was true for *Testing* and false for *Production*, because Production
   demands a homepage URL and a privacy-policy URL that Testing does not. Never carry a
   completeness verdict across a status/plan/tier/environment change; re-derive it under the new
   mode, and where the product will tell you (a publish dialog, a validation pane), **load the flow
   and read its own error text** rather than reasoning from the settings page.

And do not read a long SPA page by taking two `innerText.slice()` windows across two round trips.
The same session's two reads were `slice(0, 1800)` and `slice(1750, 3200)`; they should have
overlapped by 50 characters and instead did not tile at all (the first ended `"To protect you and
your use"`, the second began `"n Developer contact information"`), because the page re-rendered
between the calls. The App-domain fields fell in the seam. Character offsets into a live SPA are
not stable across calls; query the elements you care about, or take the whole text in one call.

## A submit "succeeded" is a claim about STATE, and the URL, the banner, and the immediate post-click read all lie, in both directions

Three independent false signals hit in one session, two of them producing OPPOSITE errors. Ranked by how
convincing each one looks:

1. **The URL advanced and the submit still FAILED.** An opt-out request site routed to `/confirmation`
   while client-side validation was rejecting the form: a phone field that demands `XXX-XXX-XXXX` and
   refuses bare digits, plus an unsolved hCaptcha. The only trace was small inline red text next to two
   fields. **A route change is a router event, not a server acknowledgment.** Never read the URL as
   evidence of a submit.

2. **The page RE-RENDERS IN PLACE and your read returns the PREVIOUS screen.** Reading immediately after
   the Continue click on an account portal returned the pre-click DOM, so a submit that had in fact
   succeeded was reported to the user as a no-op, and had to be corrected seconds later. **A read
   issued in the same beat as the click measures the old screen.** Nothing in cdp auto-waits.

3. **A success banner and a failure dialog can be in the DOM AT THE SAME TIME**, both inert. A service
   provider's address save rendered "Address successfully saved" while "Unable to validate your address" /
   "Verify your address" dialogs also sat in the DOM as unmounted templates. Reading either one alone
   gives a confident wrong answer, in whichever direction you happened to query first.

The one procedure that survives all three: **verify by reloading and reading the STATE CHANGE, not the
response.** Navigate afresh to the status/settings page and read the thing that should now be different:

- a value that becomes unavailable ("Value <n>" → "unavailable … an active hold"),
- a CTA that flips ("Turn on" → "Manage", "Add" → "Remove"),
- a stored field that now reads back the new value,
- a dated confirmation document the server generated (the strongest evidence available: a letter in a
  correspondence centre stating the action in the PAST tense outranks any banner).

Corollary for the failure direction: **before declaring a submit a no-op, RELOAD and re-read.** A false
"it didn't work" costs a duplicate submission, which on a registry or an agency is worse than a retry.
And when validation does fail silently, the errors are usually per-field inline text; enumerate
`[aria-invalid=true]`, `.error`, `[class*=invalid]` and the text adjacent to each control, rather than
scanning the page for the word "error".

### TWO reload-verified silent no-ops on one surface = stop reading the UI and go test the real endpoint

Reload-verifying a save is the right discipline, and it is also how you end up in a grinding loop:
each retry is individually justified (a different field was blank, the row needed removing, the
banner might be stale, maybe you clicked the page-level Save with the panel still open), so there is
never a single step where stopping is obviously correct.

Burned 2026-08-27 in the Google Cloud console, twice in one session, for roughly **8 minutes** of the
26-minute session, the largest sink in it. Branding save reverted on reload; a variant reverted
again; then on a *different, brand-new* project the same shape recurred across three unrelated
surfaces (Branding revert, Data Access scopes revert, an Audience test-user dialog that stays open
and never persists) while CREATE operations on the same console succeeded fine. The decisive move
(hitting the OAuth authorization endpoint with the new client to see whether consent actually worked)
was run last, and it answered the real question in one call.

**FIRST, THOUGH: RE-CLICK THE SAME CONTROL ONCE, ON THE SAME STILL-OPEN DIALOG, BEFORE COUNTING A
NO-OP AT ALL.** The rule below is about a surface that will not accept a write; a stale first click
is a different animal and it costs one call to exclude. On a Material/Angular console the first
`Save` on a dialog whose value was just committed by a keystroke (a chip, a typeahead selection) can
land before the component's model has settled: the dialog stays OPEN and nothing persists. Clicking
the SAME stamped button again, on that same loaded dialog, submits. Because "the dialog is still
open" looks identical to "the write was rejected," skipping this makes the two indistinguishable and
sends you up the whole ladder below for nothing.

Burned twice on the same control. 2026-08-28 concluded the Google Cloud Audience test-user dialog was
blocked at the ACCOUNT level and wrote that into a stored memory; 2026-08-30 applied the two-no-ops
rule and reached the same verdict, matching the memory and appearing to confirm it. Both were wrong:
the second click on the same dialog persisted the user (`1 user (1 test, 0 other) / 100`,
reload-verified) and the whole account-level theory evaporated. **The error survived two sessions
precisely because the wrong conclusion had been written down, so the second session read it as
corroboration rather than as the same measurement repeated.**

So: **click 1 -> dialog still open -> click the SAME stamp again -> reload and read.** Only if THAT
fails have you got your first no-op. And note the asymmetry that makes this cheap: a duplicate submit
on a form that already saved is almost always idempotent, while a false "blocked" verdict costs a
session.

**Rule: the second reload-verified silent no-op on the same surface ends the UI phase.** At that
point:

- **Stop trying variants.** A third one tests your click, not the system, and the first two already
  proved the write is not landing. (A *repeat* of the identical click is not a variant -- that is the
  pre-flight above, and it happens before the count starts.)
- **Name the pattern before the cause.** "CREATEs succeed, UPDATEs silently no-op, across two
  projects" is a *symptom* with a shape. Account-level restriction vs console bug is a **hypothesis**
  until traced, write it down as one and say so, rather than shipping it as a diagnosis.
- **Go to the layer the UI is a client of.** Hit the API/endpoint the setting is supposed to affect
  and read its answer; that is ground truth and it is usually one call. Failing that, hook
  `fetch`/`XHR` on the page and capture the failing save request, the console's own network call
  carries the error the UI swallowed.
- **Deliver the user's actual ask on a path with no dependency on the broken surface.** In the case
  above the user wanted one email read; reading it through the already-logged-in browser took four
  calls and had zero GCP dependency. Unblock the human first, then keep debugging.

## "Saved" is only proven by a re-read in a FRESH page context, a re-read in the same tab is reading your own unsaved form

The most expensive read-race shape is not a read that lags, it is **a write that
never happened while every in-page signal reported success**. Measured 2026-08-31
(an auth vendor's dashboard, SDK configuration, ~12 min): a seat made four changes, the DOM
updated, and a live re-read in the same tab confirmed all four. **A new tab showed
every change discarded.** The task's entire deliverable was "these settings are now
saved", so this was one step from shipping a false PASS.

The mechanism is ordinary and widespread: **the page does not auto-save.** Its
`Save` / `Cancel` pair renders top-right *only once the form is dirtied*, and it
**replaces** another control, so a button inventory taken before you edit anything
shows nothing there, and "I checked, there was no save button" is a true observation
that becomes false the moment you type.

```js
// The inventory that MISLEADS - taken before the form is dirty:
Array.from(document.querySelectorAll("button")).map(b => b.innerText.trim())

// Take it AGAIN after your first edit. A control that appears on dirty is the
// one you must click, and it is invisible to every pre-edit scan.
```

Rules, in order of how much they save you:

1. **Re-inventory the action bar AFTER the first edit**, never only before.
2. **Verify in a fresh page context**: a new tab, or `navigate_page` away and
   back. A same-tab re-read queries the identical unsaved DOM you just wrote to,
   so it cannot fail, and therefore proves nothing. This is the "every check needs
   a control that can fail" rule in browser form.
3. Treat an explicit `Cancel` next to your `Save` as proof the form is staged
   rather than committed. If a Cancel exists, nothing has been written yet.

Distinct from the two lagging-READ shapes on the same kind of page (a stale render,
and an icon column that `innerText` reports as blank; see the settings-table
section above). Those make a correct save *look* wrong; this makes a failed save
look right, which is the direction that ships.

## Before an OUTWARD-FACING submit, paste the EXACT text into your reply first, the click is not a tool call you can retry

The submit that sends an appeal, a claim, a dispute, an application, a message
to a stranger, a form to an agency, leaves the machine. The recipient keeps it,
acts on it, and quotes it back later. There is no undo, and the only remedy is a
follow-up correction to a third party, which costs the user credibility rather
than costing you a retry.

**Rule: before the submit click, put the exact text you are about to send in your
reply to the user, verbatim and in full.** Not a summary, not a description of
what you intend to say, not the draft from three steps ago. If the user approved
wording and you then edited it, show it again. If they are away, save a draft and
say what is pending; an unsent draft costs a turn.

**The failure this comes from is not "I forgot to ask permission," it is "the text
was wrong and nobody read it."** 2026-08-26: an account-review appeal to a cloud
provider was filled, submitted, and acknowledged before the user ever saw it.
When the user asked what had been sent, the text turned out to promise an upgrade
to a paid tier "if needed", which implied the account was on the free tier. The
user was already **on a paid tier**, a fact this very session had already read
out of the account's billing pages minutes earlier. A correction had to be filed
against the same appeal.

So the read-back is two checks, and the second is the one that actually caught it:

1. **Show it.** The user is the only party who can catch a wrong claim about
   their own affairs.
2. **Reread the draft against what you already know about THIS user from THIS
   session, not just against the topic.** The inaccuracy did not come from
   missing information; it came from a stock phrase about upgrading later
   overriding data already in context. For any sentence touching money, tier,
   dates, account status, employment, or identity: name where in this session you
   learned it, or cut the sentence. A plausible-sounding default about the user
   is the most dangerous content in an outward-facing message, because it reads
   as fluent and only they can falsify it.

Related: the same session declared the appeal moot, reasoning that the affected
resources were already deleted, without loading the appeal page. It was live the
whole time and said in its own words that the review stays open unless appealed. **A provider's own
stated reason, and its own form, are primary evidence; your inference about its
policy is not.** When a vendor suspends, flags, or bills something, go read the
console page, the appeal form, and the full notice before presenting a cause.

## A settings table lies about its state twice: icon columns read BLANK, and unlabeled columns have no identity but GEOMETRY

Two traps that arrive together on vendor config tables (measured 2026-08-31 on an
auth vendor dashboard's redirect-URL grid, ~8 min combined), and both produce a
**wrong-but-silent** read rather than an error.

**1. A column rendered as an SVG icon is invisible to `innerText`.** A table that
shows "enabled" as a check icon and "default" as the word `Default` returns only
the second through any text-based read, so a row that saved **correctly** comes
back looking half-empty, which is indistinguishable from the save having failed.
On a page you have just written to, that reads as a read-race and sends you
re-clicking a control that already worked.

```js
// WRONG: a correctly-saved row comes back blank
row.innerText

// RIGHT: ask for the icon's own evidence, per cell
Array.from(row.querySelectorAll("td")).map(td => ({
  text: td.innerText.trim(),
  icons: td.querySelectorAll("svg, [class*=icon], [data-icon]").length,
  aria: td.getAttribute("aria-label") || td.querySelector("[aria-label]")?.getAttribute("aria-label"),
  checked: td.querySelector("input[type=checkbox]")?.checked,
}))
```

Rule: **on a state table, never let `innerText` alone decide whether a write
landed.** Count icons per cell, or read `aria-label`/`checked`, and confirm the
control's own state rather than the cell's rendered text.

**2. Checkbox columns with no label, no id and DUPLICATE `name` attributes have no
identity except position.** The same grid carried 8 checkboxes whose only attribute
was a `name` that repeated once per column (`TYPE_LOGIN` twice, and so on), so
nothing in the DOM said which one meant *Enabled* and which meant *Default*. DOM
order happened to be Enabled-then-Default; a seat assuming the reverse would have
**made the wrong URL the default and un-defaulted the right one, with no error
anywhere**.

Recover identity from geometry against the header, never from order:

```js
const hx = Array.from(document.querySelectorAll("thead th")).map(th => {
  const r = th.getBoundingClientRect();
  return { label: th.innerText.trim(), mid: r.left + r.width / 2 };
});
Array.from(document.querySelectorAll('tbody input[type=checkbox]')).map(el => {
  const r = el.getBoundingClientRect(), mid = r.left + r.width / 2;
  // nearest header centre wins
  const col = hx.reduce((a, b) => Math.abs(b.mid - mid) < Math.abs(a.mid - mid) ? b : a);
  return { column: col.label, checked: el.checked, row: el.closest("tr")?.innerText.trim().slice(0, 40) };
});
```

**Then verify by TOGGLING the one you believe is safe and reading the label back**
before touching the one that matters. A positional guess that happens to be right
is not a verified mapping, and this class of control gives no error when it is
wrong; the page simply saves a different meaning than you intended.
