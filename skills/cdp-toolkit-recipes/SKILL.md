---
name: cdp-toolkit-recipes
description: "Load before the first cdp-toolkit call in every browser-driving session. Covers reliable form, login, secret, upload, shadow-DOM, screenshot, captcha, and success verification recipes."
---

# cdp-toolkit Recipes

`<skill-dir>` is the folder this `SKILL.md` is in, here and in the other files in this skill's folder: use that folder's absolute path (your client shows it, or it is where you read this file from).

General mechanics traps for the raw-CDP browser driver (`mcp__cdp-toolkit__*` in Claude Code; OpenCode behind an MCP gateway, if you run one, sees it as `mcp__<gateway>__cdp-toolkit_*`). Site-agnostic: every recipe below is about the driver and the framework it is pointed at, not about any particular site.

## Reaching tools in 3.0 (gateway default)

cdp-toolkit 3.0 lists only 7 tools: the 5 browser tools `navigate_page`, `take_snapshot`, `click`, `fill`, `evaluate_script`, plus cdp-toolkit's OWN `search_tools` and `call_tool`, which the gateway exposes as `cdp-toolkit_search_tools` and `cdp-toolkit_call_tool`. Every other tool (`new_page`, `list_pages`, `take_screenshot`, `type_text`, `fill_form`, `press_key`, `upload_file`, cookies, console/network, `emulate`, `claim_page`/`release_page`, ...) is reachable only through **`cdp-toolkit_call_tool` with the BARE name**; `lease` and `target` go INSIDE the inner `arguments`. Unsure of the args? Run `cdp-toolkit_search_tools {query:"<name>"}` (no query returns the grouped catalog); it replaces the retired `describe_tool`. `CDP_TOOL_PROFILE=full` restores the full listing. Everywhere below, a bare unlisted tool name in prose (`take_screenshot`, `wait_for`, ...) means "via `cdp-toolkit_call_tool`". From an MCP gateway that is a two-level call, gateway `call_tool` wrapping cdp-toolkit's `call_tool`:

```
mcp__cdp-toolkit__new_page {url:"https://example.com", claim:true}   // -> {targetId, lease}
mcp__cdp-toolkit__take_screenshot {target:"<targetId>", lease:"<lease>", savePath:"/Users/<you>/<shared-dir>/x.png"}
```

**The one-level form `call_tool {name:"cdp-toolkit_new_page"}` fails with `upstream error -32602: unknown tool`** (measured 2026-10-11): the gateway's own `search_tools`/`call_tool` can only see what cdp-toolkit lists, and `new_page` is not listed. In the same session the two-level form above reached the browser. (Its `Unable to connect` error came from the debug port being down; `curl $CDP_BASE/json/version` returned nothing, so it was not a routing failure.)

**Three argument shapes that each cost a round trip (measured 2026-10-09):**

- `evaluate_script` takes `expression`, not `function`. A function literal goes in `expression`
  and its arguments in `args`.
- `release_page` takes exactly ONE of `lease` or `target`, never both. On a tab opened with
  `new_page {claim:true}` it also CLOSES the tab (`"closed": true`): never release a tab you just
  showed the user (`tabs-and-sessions.md`).
- **Google's OAuth account chooser ignores a DOM `.click()`** on the account `<li>`: the eval
  returned `clicked LI` and the page stayed on `accountchooser`. `take_snapshot {interactiveOnly}`
  then cdp `click {uid}` on the account link, and the same for the consent `Continue` button,
  worked first try (2026-11-03).
- `close_page` needs an explicit `target`; a `lease` alone is rejected. On a tab you claimed it
  needs BOTH: `target` alone fails `is leased by 'pid-…'` (2026-10-25).
- `agentic-password-injector` `login` takes `tabId`, not `target` (and no `lease`). Passing `target`
  returns `tab_unavailable` while the tab is fine; 6 retries burned on it (2026-10-19).
- **An `evaluate_script` whose value is `undefined` errors at the gateway**, not in the page:
  `Invalid tools/call result ... expected string, received undefined`. It reads like a backend
  outage. A `JSON.stringify(window.__x.maybeMissing)` does it. Return `?? null` or a status string.

**A background job you start in the page outlives the turn.** Long work runs as an async loop parked
on `window` (15 s evaluate limit), and nothing kills it when the user says stop or you start the next
job. Give every loop a `window.__stop` check in its condition, set it before starting another, and
wait for `running === false`. A loop bounded only by a timer kept driving a game for a minute after a
rejected tool call, and two loops fought over the same mouse (2026-10-25).

**Getting a LOCAL file's bytes into page JS (an https page):** a `fetch` to a localhost server
fails `TypeError: Failed to fetch` (see `network-and-downloads.md`), and inlining base64 burns
tokens. Instead inject a hidden `<input type=file id=__in>` whose `onchange` reads
`files[0].arrayBuffer()` and parks the result on `window`, then `upload_file
{selector:"#__in", files:[<path under the shared dir>]}`. Worked first try loading a 59 KB `.sb3` into
a web editor's runtime (2026-10-25).

**Write anything you will `Read` back (`savePath` on `take_screenshot`, `evaluate_script` and
downloads) under the shared dir (`~/<shared-dir>/`), spelled as an absolute path. `/tmp` will not work.** When cdp-toolkit runs
in a container behind an MCP gateway, it may mount only that one host dir at the same path (for example
`-v "$DIR:$DIR"` in the gateway's start script). The default `/tmp/cdp-toolkit/screenshot-*.jpg`, or any `/tmp` savePath, is
the container's `/tmp`, so the host `Read` returns `File does not exist`. A path under the shared dir
works. Measured 2026-10-01.

Three more generic traps from the same session:

- **`captureScreenshot returned empty data` on some app pages,** for example some preview pages. Stop
  retrying. Read `document.body.innerText` through `evaluate_script` and slice it from a text
  marker. A `main` element is not guaranteed to exist.
- **`take_snapshot` can cost ~40k tokens even with `interactiveOnly`** on table-heavy pages. Use a
  targeted `evaluate_script` instead.
- **A click that "worked" but left the URL unchanged may have opened a NEW TAB.** Run `list_pages`
  before concluding the click did nothing.


## Core rules (trimmed from the `##` headings in the reference files)

- FIRST: if EVERY cdp-toolkit tool call errors, the browser is fine, the MCP AGGREGATOR is down → `setup.md`
- Two-level call still says `unknown tool` and the gateway's backend list has no cdp-toolkit: skip retries, use raw CDP with `scripts/raw-eval.ts <targetId> <expr|@file>` → `setup.md`
- Do not assume the debug port (everyday browser: `:9222`; Teams app: `:9333`), always read `$CDP_BASE` → `setup.md`
- A read came back too early: every cdp call acts ONCE and returns, nothing auto-waits or retries → `evaluate-script-and-selectors.md`
- `evaluate_script`: invoke, don't just define (the empty-`{}` trap) → `evaluate-script-and-selectors.md`
- A comma "fallback" selector clicks the FIRST match in DOCUMENT order, not your first preference → `evaluate-script-and-selectors.md`
- Filling a React/MUI controlled input: `fill`/`type_text` may not "stick" → `forms-inputs.md`
- Username-first login (no password box yet): `fill_credential` username, submit, then password; `login` returns `no_password_field` there → `secrets-and-login.md`
- Okta ignores a click on Verify after the text code (code still in the box, no error): re-read ~3 s later, then `form.requestSubmit(button)` once; apinj `login submit:true` does it itself (`submitVia`) → `secrets-and-login.md`
- Injector says `input_dropped`: the tab is in the background. `json/activate/<id>`, focus_emulation on, trusted click on the field, then fill again → `secrets-and-login.md`
- Password box in a SHADOW root (a web-component login): injector says `no_password_field`; fill a light-DOM proxy input, copy it across → `secrets-and-login.md`
- Injecting a SECRET: `Input.insertText` types into whatever is FOCUSED, never into your selector, prove focus first → `secrets-and-login.md`
- `take_snapshot` serializes every FILLED input's VALUE, never snapshot a page you have put a secret into → `secrets-and-login.md`
- A submit "succeeded" is a claim about STATE, and the URL, the banner, and the immediate post-click read all lie → `submit-and-verify.md`
- "Saved" is only proven by a re-read in a FRESH page context → `submit-and-verify.md`
- Before an OUTWARD-FACING submit, paste the EXACT text into your reply first, the click is not a tool call you can retry → `submit-and-verify.md`
- `new_page` with `claim: true` (via `call_tool`) mints a lease you must pass on EVERY later call to that tab → `tabs-and-sessions.md`
- Claiming a tab the user has open: allowed when their rules say so and it helps with what they are doing; release it, never close it → `tabs-and-sessions.md`
- A human co-driving the same tab changes ALL your assumptions, re-read before every act; one browser, one writer → `tabs-and-sessions.md`

## Reference index: load only the file your symptom points at

All files are in `<skill-dir>/references/`. Read the whole file you pick; each one is 14–29 KB.

| Symptom / task | File |
|---|---|
| Every call errors, "Unable to connect", wrong port, a tool missing in one session, install, `open` vs `new_page`, WebFetch on an SPA, basic-auth URLs, checking an HTML artifact under `node` | `setup.md` |
| `evaluate_script` returns `{}`, a read came back too early, 15 s timeouts, a backgrounded tab, heavy DOM walks, sentinels, visibility checks, comma/digit-id selectors, coordinate clicks, per-row ids, hashed classes | `evaluate-script-and-selectors.md` |
| A value won't "stick": React/MUI inputs, ProseMirror/Lexical, masked date/tel, `required` flags, scroll-locked forms, multi-step forms, hidden duplicate fields, Salesforce/Lightning, `name=` reused across panels | `forms-inputs.md` |
| Shadow DOM, v-select, native `<select>`, react-select, Radix/shadcn or Angular Material checkbox/radio, file upload blocked by TCC, drag and drop | `forms-widgets.md` |
| Typing passwords/secrets, the keychain (`security`), `agentic-password-injector` limits, SMS codes, a session expiring mid-form, entry URLs, secrets leaking through snapshots/reads | `secrets-and-login.md` |
| Did the submit/save really happen? Multi-task portals, auditing a settings page, settings tables, outward-facing submits | `submit-and-verify.md` |
| Downloads, exporting large data, reusing the app's GraphQL client, APQ, `list_network_requests` empty, interception fixtures, `status: 0`, base64 ids, CDN/thumbnail and content-type surprises, `data:` images | `network-and-downloads.md` |
| Blank glyphs, long or tall pages, tiling, `captureScreenshot` timeouts, one tab won't capture | `screenshots.md` |
| Leases, `new_page` timing, a stale targetId, reload wedges, `Page.enable` timeouts, a human in the tab, verifying in a throwaway tab | `tabs-and-sessions.md` |
| Availability/calendar grids, Google Calendar, payment iframes, "Load More" lists, captchas (`solve_captcha`) | `calendars-captcha-payments.md` |

To find a section someone cited by name ("see cdp-toolkit-recipes, 'Screenshot fidelity on long pages'"):
`grep -n '^##' "<skill-dir>"/references/*.md | grep -i '<words from the name>'`

`scripts/inject-secret.py` is the secret-injection helper that `secrets-and-login.md` describes.
