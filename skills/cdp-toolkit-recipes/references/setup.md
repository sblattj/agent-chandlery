# cdp-toolkit recipes: setup

Setup, connectivity and environment: install, aggregator down, debug port, stale server, dead port, verifying HTML under node, `open` vs `new_page`, WebFetch, basic auth.

An "above"/"below" pointer that isn't in this file points at a sibling file: `grep -n '^##' ~/.claude/skills/cdp-toolkit-recipes/references/*.md`.

## Install / setup

Bundled in your dotfiles as a submodule: `<dotfiles>/vendor/cdp-toolkit/install.sh` is the one-command
installer, run with `--verify` (read-only check), `--force` (force reinstall +
re-registration), or `--help`. `bootstrap.sh` calls it automatically, so a normal
bootstrap wires cdp-toolkit up with no manual step. The pin is the
`vendor/cdp-toolkit` git submodule's gitlink SHA; there is no separate
version file: bump with `git -C <dotfiles>/vendor/cdp-toolkit pull`, commit
the changed gitlink in your dotfiles repo, then re-run the installer on each machine. The
submodule uses the public URL recorded in `.gitmodules`. MCP tools load only at session start, so after a fresh
registration, restart Claude Code before expecting `mcp__cdp-toolkit__*` (or `mcp__<gateway>__cdp-toolkit_*`) to
appear. For the debug-port relaunch no-op trap, see below, and see the very next section: the debug port is not assumed to be `:9222`.

## FIRST: if EVERY cdp-toolkit tool call errors, the browser is fine, the MCP AGGREGATOR is down

**A blanket failure of every `mcp__<gateway>__cdp-toolkit_*` call is almost never a cdp-toolkit
problem, and diagnosing it as one sends you to the wrong repo.** If you run an MCP gateway that
consumes your MCP tools through a single aggregator (for example a ToolHive vMCP at `http://127.0.0.1:<gateway-port>/mcp`, wired in
your MCP servers config), anything that breaks the aggregator's handshake takes out
**every backend behind it together, cdp-toolkit and agentic-password-injector included**, and you
may only notice the browser one, because it is the tool you call most.

**Measured live 2026-09-12** (in one session, and still failing in a retro seat
hours later). Every call returned:

```
unsupported MCP protocol version "2026-07-28" (supported: [2025-11-25])
```

The client (Claude Code) had moved to MCP protocol **2026-07-28**; the aggregator
(`serverInfo: {name: "<gateway>", version: "v0.49.0"}`) speaks only **2025-11-25** and rejects the
handshake. Nothing is wrong with the browser, the debug port, the lease system, or cdp-toolkit's own
build; cdp-toolkit's own `src/mcp.ts` already handles the 2026-07-28 revision. **The fix
is to upgrade the ToolHive vMCP binary** (the aggregator's start script); no cdp-toolkit change helps.

**The one-command triage, with the control that makes it conclusive**: do this BEFORE you conclude
anything about the browser:

```bash
# 1. Is the aggregator alive at all, and at which protocol? (200 + serverInfo => alive)
curl -s -X POST http://127.0.0.1:<gateway-port>/mcp \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"probe","version":"1"}}}'

# 2. THE CONTROL: call any NON-cdp tool behind the same gateway.
#    Same error  => aggregator-wide outage, stop debugging the browser.
#    Works       => genuinely a cdp-toolkit problem, read on.
```

Skipping the control is how this gets misfiled: the seat that first hit it reported it as
"cdp-toolkit MCP is unusable this session" and briefed the follow-up seat accordingly, when in fact
every MCP tool on the machine was down.

### The fallback: drive the browser over raw CDP while the aggregator is broken

The browser itself is untouched and fully reachable over plain HTTP + WebSocket, so a session can
still do browser work, verified 2026-09-12 with `$CDP_BASE` = `http://127.0.0.1:9333` (the browser's port then; it is `9222` now) answering
`/json/version` (`Chrome/152.0.7977.83`, `Protocol-Version: 1.3`) and `/json/list` returning 57 live
targets. **Derive the port from `$CDP_BASE`, never assume `:9222`** (see the next section).

```bash
B="${CDP_BASE:-http://127.0.0.1:9222}"
curl -s "$B/json/version"                  # browser liveness + protocol version
curl -s "$B/json/list"                     # every target: id, type, url, webSocketDebuggerUrl
curl -s "$B/json/new?about:blank"          # open YOUR OWN throwaway tab (see the rule below)
curl -s "$B/json/close/<targetId>"         # close it when done
```

Then speak CDP over that target's `webSocketDebuggerUrl` from a short `bun`/`node` script:
`Page.navigate`, `Runtime.evaluate`, `Page.captureScreenshot`, `DOM.*` all work exactly as the MCP
tools use them, because the MCP tools are a thin wrapper over this same protocol. Write the script
to a file and run it (`bun /tmp/<slug>/probe.ts`); a WebSocket round trip is not a one-liner.

**Two rules that still bind in the fallback, and the first one binds HARDER:**

- **Open and close your own throwaway tab; never drive a tab you did not create.** The MCP server's
  lease system is what normally stops you from stealing a tab another session or the user is using,
  and driving raw CDP bypasses it entirely; the lease discipline is now yours to keep by hand.
  `/json/list` on this machine routinely shows dozens of real tabs, including the user's own work.
- **Everything else in this skill still applies**: shadow-DOM traps, React-input handling, the
  success-verification rules, the screenshot-clipping behaviour. The transport changed; the browser
  did not.

Report the outage to the user rather than silently living on the fallback: every other MCP tool is
down too, which affects far more than browser work.

## Do not assume the debug port, always read `$CDP_BASE`

Every recipe below that mentions a literal port number is showing the common default, not a guarantee. **Before touching any debug-port recipe, read `$CDP_BASE` for the real endpoint.** On this machine it is `http://127.0.0.1:$CDP_PORT` (e.g. your CDP port; the everyday browser is on `9222`, and the Microsoft Teams desktop app uses `9333`). Your shell's exports file sets `CDP_BASE`, and the port has to stay in sync across two places (that export, which a launcher script, if you keep one, re-reads at every run, and the MCP registration env); treat any single one of them, checked alone, as unverified.

The concrete cost of skipping this, which actually happened: the skill's own liveness recipe `lsof -nP -iTCP:9222 -sTCP:LISTEN || echo "nothing on :9222, confirmed dead"` reported a perfectly healthy browser as dead, because the browser was listening on the moved port, not on `9222`. A false "the browser is dead" verdict is worse than no recipe at all: derive the port from `$CDP_BASE` first:

```bash
PORT="$(printf '%s' "${CDP_BASE:-http://127.0.0.1:9222}" | sed 's#.*:##')"
```

Use `$PORT` in every `lsof`/`nc`/relaunch command below instead of a hardcoded number. **A launcher helper script, if you keep one, should be the ONE way to launch the CDP browser: it re-reads `CDP_BROWSER_APP`/`CDP_BASE` from the exports file (a shell started before a browser switch still carries the old app; on 2026-12-01 that put Vivaldi on 9222), uses that app's everyday default profile (other apps: an `<App>-CDP` `--user-data-dir`), and refuses, printing the pid, if another app or profile holds the port. Never hand-roll `open -a "$CDP_BROWSER_APP" --args --remote-debugging-port=...`: it skips the port and profile checks, and does nothing if the browser is already running.**

**Never open a `chrome://` page with `new_page`.** It opens a hidden tab, and `chrome://settings/search` in a hidden tab crashed Helium 0.22.1.1 (2026-12-06, reproduced on a throwaway; a visible settings tab and a hidden ordinary page were fine). Use a visible background tab: browser-level `Target.createTarget {url, background: true}` without `hidden`.

**A throwaway TEST browser never goes on `$CDP_BASE`'s port, and a browser that answers is not proof it is yours.** If you launch a separate instance (`--headless`, `--user-data-dir`) on a port the user's browser already holds, Chrome's IPv4 bind fails. The error appears only in its log (`bind() failed: Address already in use`). Chrome then binds `[::1]`, so `curl 127.0.0.1:<port>/json/version` gets an answer from the USER's browser, and a check like that cannot fail. On 2026-09-29 a lease e2e ran this way and opened, navigated and closed a tab in the user's live browser. The user's browser's Chromium version then went into a public doc as "headless Chrome". Before launch, `lsof -nP -iTCP:<port> -sTCP:LISTEN` must print nothing; in code, bind port 0 and read back the assigned port. After launch, `/json/version`'s `User-Agent` must contain `HeadlessChrome` for a headless launch, and `lsof` must list the PID you started. A PreToolUse hook can deny the busy-port launch (it also reads a `zsh|bash|sh <script>` the command runs), but it cannot see a `spawn()` inside a TypeScript or Python harness, so apply the same rule there yourself.

**An Electron app (a VS Code fork such as Kiro IDE) holds ONE instance per `--user-data-dir`.** Launching it again with the same profile forwards the arguments to the running instance, and the new process exits at once. So the PID you spawned is not the app; find the app with `pgrep -f -- '--user-data-dir=<profile>'`. A sign-in flow can close the window while the process lives on. The tell is an empty `/json/list` while `/json/version` still answers. `<App> --user-data-dir=<same> --reuse-window <folder>` reopens the window or swaps its folder. Wait for the webview target to come back after that. Observed 2026-10-01 on Kiro IDE 1.2.4. **Drive that one instance with one run at a time.** If a run hangs inside a backgrounded `for` loop, stop the background task (TaskStop) before you `pkill` the run. Otherwise the loop starts its next iteration. In one session that put an old build and a new build on one IDE at once. They sent identical prompts, so each corrupted the other's echo detection.

## A cdp tool is missing in ONE session but present in another: hunt for a STALE SERVER, not a bad search

Symptom: a second client session reports that recently added tools do not exist,
while the same tools resolve from another session against the same browser.
Nothing errors, which makes this look like a search problem rather than a stale
server process.

The cause is an MCP server process still running from a path that no longer exists. A stdio MCP server is spawned per client, keeps running for the life of that client, and holds its code in memory, so a session started BEFORE a repo move keeps serving the OLD build indefinitely, from a directory that has since been deleted. Its tool list is whatever that build advertised, and it will never gain a tool added after it started.

Diagnose it in one call, and note that the deleted path is the tell:

```bash
ps -eo pid,etime,command | grep -E 'cdp-toolkit.*mcp\.ts' | grep -v grep
ps -eo command | grep -oE '/[^ ]*cdp-toolkit/src/mcp\.ts' | sort | uniq -c   # more than one path = drift
```

Any path in that output that does not exist on disk is a zombie serving a pre-move build; long `etime` values (days) next to a recently-moved repo are the giveaway. Cross-check the registered path with `claude mcp list` and confirm the tool really is advertised by the CURRENT build (`grep -c 'claim_page' <path>/src/manifest.ts`) before blaming a seat, a search syntax, or the package.

**A different case: the gateway is healthy but does not proxy cdp-toolkit at all this session.**
The tell is the gateway's own MCP instructions line (`<gateway> proxies N backends: ...`) with no
`cdp-toolkit` in it, while other backends answer. Then even the correct two-level call fails with
the same text the one-level form gives, `upstream error -32602: unknown tool`, and
`search_tools {query:"cdp new_page"}` returns only unrelated tools (measured 2026-11-13). Do not
retry argument shapes. Go straight to the raw CDP fallback above with the bundled helper:

```bash
B="${CDP_BASE:-http://127.0.0.1:9222}"
ID=$(curl -s -X PUT "$B/json/new?<url>" | python3 -c 'import sys,json; print(json.load(sys.stdin)["id"])')
curl -s "$B/json/activate/$ID"; open -a <browser>          # only when the human must see the tab
bun ~/.claude/skills/cdp-toolkit-recipes/scripts/raw-eval.ts "$ID" 'location.href'
bun ~/.claude/skills/cdp-toolkit-recipes/scripts/raw-eval.ts "$ID" @/tmp/<slug>/step.js   # async IIFE in a file
```

**Screenshot with no gateway:** `bun ~/.claude/skills/cdp-toolkit-recipes/scripts/raw-screenshot.ts "<url>" ~/<shared-dir>/<x>.png [waitMs=9000]` opens its own tab, captures, closes it. Retina makes it 2x (2352 px wide); `sips -Z 1400` before Read. Pace Google pages 15 s or more apart, one at a time (the user flagged a 3 s batch of five map pages as bot bait, 2026-11-18).

Three things that came with it the same day:

- **No saved credential and the human signs in themselves:** open the login tab as above, then wait
  with a bounded background loop that polls `$B/json/list` for THAT tab id until its URL leaves the
  login page (5 s interval, 15 min cap, a log file). The loop's exit wakes the session; do not poll
  by hand.
- **`agentic-password-injector` `list_credentials` on a bare IP returns `"reason":"bad_domain"`.**
  That is a refusal of the input, not "no credential". Try the device's hostname form too before
  concluding nothing is saved.
- **Prefer the page's own JS API over synthesizing clicks** when driving by raw eval: read the
  page's apply function with `fn.toString()`, then call the same helper it calls. A page
  `confirm()`/`alert()` blocks `Runtime.evaluate` until the 20 s timeout, so read the function for
  dialogs before invoking it.

The fix is to restart the affected session so it re-spawns the server from the registered path. Killing the zombie pids also works but breaks the browser tools of whatever session is attached, so confirm with the user before killing anything you did not start. General rule beyond cdp: after ANY move or rename of an MCP server's directory, every session started before the move is running the old build, and "that tool does not exist" from one session alone is never evidence about the package.

## Every cdp call fails with "Unable to connect"? The browser's debug port is dead, fully quit + relaunch

If `list_pages` (and everything else) errors with `Unable to connect`, your Chromium-based browser isn't listening on its debug port, almost always because it got relaunched (update, manual restart, a crash) WITHOUT the debug flag. The trap: **`open -a "<Browser>" --args --remote-debugging-port=<port>` is a NO-OP on an already-running browser**: macOS won't pass launch args to a live process, so the launch alias silently does nothing. You must FULLY QUIT first, then relaunch (same family as the general "open -a on a live app inherits nothing, needs a full restart" gotcha).

Derive the port from `$CDP_BASE` first (see the note above, do not assume `9222`):

If you keep a launcher script, use it; it does all of this safely:

```bash
L=<your launcher script>
$L --check            # who holds the port/profile; launches and quits nothing
$L                    # launch if nothing holds the port; exit 3 + pid if another app/profile holds it
$L --relaunch-holder  # profile open WITHOUT the port: quits that one pid, relaunches with the port
```

Elsewhere (no launcher), the manual equivalent:

```bash
BROWSER="Google Chrome"          # whichever Chromium-based browser you drive
PORT="$(printf '%s' "${CDP_BASE:-http://127.0.0.1:9222}" | sed 's#.*:##')"
PROFILE="$HOME/Library/Application Support/${BROWSER}-CDP"   # the profile that holds your sign-ins
lsof -nP -iTCP:"$PORT" -sTCP:LISTEN || echo "nothing on :$PORT, confirmed dead"
osascript -e "tell application \"$BROWSER\" to quit"
for i in $(seq 1 24); do pgrep -f "$BROWSER" >/dev/null || break; sleep 0.5; done   # wait for it to actually die
open -g -n -a "$BROWSER" --args --remote-debugging-port="$PORT" --user-data-dir="$PROFILE" --restore-last-session
for i in $(seq 1 60); do nc -z -G 1 127.0.0.1 "$PORT" 2>/dev/null && { echo "$PORT up"; break; }; sleep 0.5; done
```

Chromium browsers restore tabs and persistent cookies on relaunch, so most state carries over. **Bank and other finance logins do NOT survive the relaunch**, because they use session-only cookies. Measured 2026-10-01: Arc's auto-updater had restarted Arc without the debug port, and after the launcher relaunch the bank tab was back on the sign-in page. So the pre-relaunch ask must say "you will have to log in to <site> again", and after the relaunch you should plan the login step before reading anything. Quitting the user's browser is disruptive: confirm first, unless the user's own rules already allow the relaunch (for example, rules that allow the launcher's `--relaunch-holder` without asking when the port is missing). If `tell ... to quit` hangs (process won't die), a tab has an unsaved-changes dialog blocking the quit, hand it to the user instead of force-relaunching.

**After the relaunch, restored tabs are asleep: use a fresh `new_page`.** Measured 2026-11-07: the user relaunched Vivaldi with the port, and every call on a restored tab (`evaluate_script`, then `navigate_page`) failed with `'Runtime.enable' timed out after 15000ms` / `'Page.enable' timed out`. A `new_page` on the same site answered at once and was still logged in. The relaunch also kills any background loop you parked on `window` (a 20-minute paced pull died at call ~150 of 378 with nothing saved), so restart such a loop from scratch in the new tab, and save partial results with `savePath` at checkpoints if losing them would hurt. The first symptom of the restart is `ECONNREFUSED: Unable to connect` mid-poll; check `ps -o lstart= -p <Vivaldi pid>` to confirm the browser restarted, then run the launcher's `--check`: a plain launch never quits anything, and only `--relaunch-holder` quits the profile's portless pid to relaunch it.

**After the relaunch, only the FOCUSED tab exposes a CDP page target, restored-but-suspended tabs are missing from `list_pages` until clicked.** On restore, Chromium lazy-loads background tabs: they exist visually but stay discarded, and a discarded tab has no live page target, so `list_pages` simply omits it and the tab you actually need (e.g. a specific site's tab) reads as "gone." It is not gone. Have the user click the tab to wake it (or `select_page`/activate it if you already hold a handle), then re-run `list_pages`, it appears once the renderer is live. Don't conclude the session lost the tab from a single post-relaunch `list_pages`.

## Can't quit the user's browser? Verify a self-contained HTML artifact by running its OWN JS under `node`

The section above ends at "fully quit + relaunch", and quitting the human's real
browser mid-session is often not on the table. When what you need to check is a
**self-contained HTML file you just generated** (a report, a trace viewer, a
dashboard with its data inlined), you do not need a browser at all. Pull the
shipped functions and the embedded payload straight out of the document and run
them under `node`, which checks the code path that actually ships rather than a
paraphrase of it.

```bash
python3 - "$OUT/view.html" > /tmp/probe.js <<'PY'
import re, sys
doc = open(sys.argv[1]).read()
# The embedded data, found by a key you know is in it - not by position.
data = re.search(r'(\{"events":.*?"edges":\[\[.*?\]\]\})', doc, re.S)
# The functions, lifted VERBATIM. A brace-counting extractor is overkill; anchor
# each one on its own closing indentation.
fn = re.search(r"function state\(id\)\{.*?\n  \}", doc, re.S)
print("const D = " + data.group(1) + ";")
print("const S = D.summary;")
print(fn.group(0))
print("console.log(JSON.stringify({post: state('post'), run: state('run')}, null, 2));")
PY
node /tmp/probe.js
```

Three things make this worth reaching for before a relaunch:

- **It tests the shipped artifact.** Re-implementing `state()` in the probe would
  prove your re-implementation right, which is the can't-fail-check trap.
- **`re.search(...).group(0)` on a miss is an `AttributeError`, not an empty
  answer**, a hard, immediate failure telling you the extraction anchor is wrong,
  where a browser would have shown you a page that merely looked odd. Expect to
  iterate the anchors once or twice; that is the extraction failing loudly, which
  is what you want.
- It needs no lease, no tab, no port, and it cannot disturb the user's session.

Use the browser when the question is about LAYOUT, paint, fonts, or an actual
event loop. Use this when the question is "does this function return the right
string for this data", which is most of what a generated report gets wrong.

## Just *showing* the user a local file? Use `open`, not cdp `new_page`

cdp-toolkit is for *driving* a page (read, click, type, snapshot). To merely **display** a local HTML file (a generated report, a dashboard) to the user, shell out to **`open <path>`** instead, it launches the file as a normal tab in the default browser and needs **no debug port at all**, so it works even when the browser is running *without* the debug flag (the exact "Unable to connect" case above). Reaching for cdp `new_page` here couples a trivial "show this" to the whole debug-port dependency and errors with `Unable to connect` the moment the port is dead.

```bash
open /path/to/report.html      # new tab in the default browser, no CDP, no debug-port dependency
```

Rule of thumb: **drive → cdp; just show → `open`.**

The same rule covers a **served localhost URL**, not just a file path: to let the user eyeball a live local dashboard (a dev server at `http://127.0.0.1:PORT/`), `open <url>` gives them the real interactive page. Do **not** reach for a `fullPage` screenshot to "let the user look" at a long page, a long dashboard captures as a multi-band tiled PNG in the tens of MB (measured: an ~11,800 CSS-px roster page → **2780×23602 px, 32 MB, 2 bands**), which is slow to produce and heavier than the live page it depicts. Reserve `fullPage` for when *you* need the pixels, and even then **never `Read` a multi-MB tiled PNG into your own context**, it's a token blowout and `sips`/`ffmpeg` can't open it anyway (see the tool-ceiling note under "Screenshot fidelity on long pages"); verify from disk with a low-`scale` twin instead.

## An authenticated client-rendered SPA needs cdp, not WebFetch

`WebFetch` retrieves server-rendered HTML, so a client-rendered app returns an empty shell and the
summarizing model reports "the web page content section is empty", which reads like a broken tool or
a bad URL rather than "this page renders in JS." Authenticated dashboards and
many modern application surfaces are all this shape. Go straight to cdp
against the user's logged-in browser session: `new_page` a throwaway tab, `navigate_page` with
`waitUntil: 'load'`, then read `document.body.innerText` via `evaluate_script` and slice it, since
these pages run long. Close the tab when done.

Read navigation links from the DOM (`a[href]`) rather than guessing SPA
sub-routes. Authenticated state and route tokens often make guessed deep links
unreliable.

## Basic-auth pages: never DRIVE a page loaded via a credentialed URL, every in-page fetch() is blocked

Navigating with HTTP Basic user information embedded in a URL can pass the
initial gate, but a document whose URL embeds credentials cannot call `fetch()`
at all. Any SPA
loaded this way can look quietly broken: buttons do nothing and polling never
starts. Navigate through the gate once, then immediately navigate to the same
URL without user information before driving the page. Never log, print, or
persist the credentialed URL.
