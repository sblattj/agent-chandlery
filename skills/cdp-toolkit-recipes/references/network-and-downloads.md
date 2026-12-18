# cdp-toolkit recipes: network and downloads

Network and downloads: authenticated downloads, dataset export, fiber/query reuse, GraphQL/APQ, network request buffers, interception, status 0, base64 ids, CDN, content negotiation, data: images.

An "above"/"below" pointer that isn't in this file points at a sibling file: `grep -n '^##' ~/.claude/skills/cdp-toolkit-recipes/references/*.md`.

## The CHEAPEST authenticated download: navigate straight at the file endpoint, and `net::ERR_ABORTED` means it WORKED

Before reaching for the `fetch`→`<a download>` recipe below, check whether the site exposes a **direct file URL**. Many "Download PDF" buttons are plain anchors whose `href` is a stable, parameterised endpoint (an orders site typically exposes something like `/orders/<id>/receipt?format=pdf`). If so, a single `navigate_page` at that URL downloads the file using the tab's existing session, **one call per file**, no dialog to open, no button to stamp, and it sidesteps the multi-download gate entirely (three receipt PDFs in three calls, where the first one had taken five via the open-dialog-and-click path).

**The trap that makes this look broken: `navigate_page` returns `Error: navigate_page: net::ERR_ABORTED`.** That is the SUCCESS signal, not a failure; Chromium aborts the *navigation* precisely because the response is a file download rather than a document, and the bytes land in `~/Downloads` anyway. Treating it as an error and retrying (or falling back to a slower path) wastes the win. **Never conclude a download failed from `ERR_ABORTED`; always `ls -lt ~/Downloads | head` and look at the file.** Same family as the "empty `.files` after an auto-consuming upload" false negative below: verify the OUTCOME on disk, not the tool's return.

Find the endpoint by opening the site's own download control once and reading its `href` (`[...d.querySelectorAll('a')].find(e => /download/i.test(e.textContent))`), then reuse the URL pattern for every remaining file.

## Downloading an authenticated file, `fetch`→`<a download>`, and the multi-download gate

To pull a file that needs the page's login session (cookies) **without** routing the bytes through your context, fetch it *in the page* and trigger a normal browser download:

```js
(async () => {
  const r = await fetch(url, { credentials: 'include' });    // carries the page's auth cookies
  const b = await r.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b); a.download = 'name.pdf';
  document.body.appendChild(a); a.click(); a.remove();
  return { status: r.status, size: b.size };                 // confirm 200 + non-zero size
})()
```

The file lands in the browser's default download dir (usually `~/Downloads`); read it from disk afterward (e.g. `pdftotext` / render to an image if the reader can't see the PDF directly).

**A native download button may need a real cdp click, not a programmatic
`.click()`.** Use `evaluate_script` only to configure and stamp the control,
then a real click to fire it. Verify the intended file on disk without printing
its private contents.

**Portal download UIs can be toggle-flaky and slow to automate.** If the user
is present and many private documents are needed, it is often safer for the
user to export them directly and place only the intended files in a private
working directory for analysis.

**The multi-download gate:** browsers allow the **first** programmatic download, then **silently block** later `<a download>.click()`s until the user grants "Allow multiple downloads", so a loop of N fetches saves only file #1 (the rest report `status:200` in-page but never hit disk). Either **download one file per turn**, or warn the user to click "Allow"; re-running after they enable it flushes the queued ones. (Burned live: a 4-PDF batch saved only the first.) Also: the **session can expire mid-task**: a later `fetch` returning `TypeError: Failed to fetch` (or a 302 to a login page) means re-auth, not a code bug.

## Exporting a large in-page dataset: Blob download, not a localhost POST or context slicing

**To get hundreds of KB of page state onto disk, build the JSON in the page and trigger a Blob download.** Verified: 353KB, 185 records, one call, zero bytes through any context window.

```js
const json = JSON.stringify(window.__rows);
const blob = new Blob([json], { type: 'application/json' });
const a = document.createElement('a');
a.href = URL.createObjectURL(blob); a.download = 'export.json';
document.body.appendChild(a); a.click();
setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
```

Two approaches were tried first and are wrong:
- **A localhost sink server is HARD-BLOCKED.** Chrome's Private Network Access refuses a request from an https public origin to 127.0.0.1. A Bun server with permissive CORS AND `Access-Control-Allow-Private-Network: true` never even received the preflight; the request hung until the tool timeout while a plain curl to the same server worked. Do not spend time on CORS headers here; the request never leaves the browser.
- **Slicing the payload through a subagent's context is slow and lossy.** A seat told to pull 8 slices of 25 records managed 3 in 10 minutes with gaps. The Blob download did the whole set in one call.

### The INBOUND direction has the same rule: never push a big list INTO the page through `args`

The mirror image. A bulk browser job (drive N rows, message N people, extract N records) tempts a
design where the seat Reads the roster into its own context and hands it to `evaluate_script` as
`args`. That routes the whole payload through the context window twice: once to read it and once to
write the call, and a single attempt can eat a large share of a seat's entire budget before one
browser action has happened. Have
the in-page script FETCH ITS OWN data instead: the page already holds the session, so
`await fetch('/api/roster', {credentials: 'include'})` inside the script (or the app's own client,
per the fiber recipe below) gets the list with zero bytes crossing the boundary. Pass only small
scalars through `args`: an id, an index range, a cursor. Rule of thumb: if the payload would not sit
comfortably inside a chat message, it does not belong in `args`.

## Framework client and query reuse: walk the fiber, then reuse the app's own query documents

**When a page's data is not on `window`, the client instance is usually reachable by walking the React fiber tree from the app root and testing for a distinctive method.** Park it on `window` and return only a small status object, never the client itself, because the return value crosses a JSON boundary.

**The parked handle does NOT survive a navigation: re-inject as the first call after every `navigate_page`.** Symptom: a snippet that worked fine a minute ago suddenly returns `undefined` / not-found, which reads as "the app changed its internals" or "my fiber walk was wrong" and sends you re-deriving a walk that was never broken. Cause: `window.__client` lives on the document (as do `data-cdp` stamps and any other in-page state you set), so a `navigate_page`, a `reload: true`, or the app's own hard route change tears it down with the rest of the page. Make re-running the injection snippet the unconditional first call after ANY navigation, not something you reach for once things look broken, and have it return a small status object (`{found, userId}`) so the re-injection doubles as its own proof.

Then, rather than reverse-engineering the API, reuse the app's own parsed query documents from its Apollo client (`client.queryManager.queries`), and re-execute them with different variables via `client.query({ query: doc, variables, fetchPolicy: 'network-only' })`. This inherits the page's auth and headers for free and produces requests shaped exactly like the app's own.

**"This app does not expose field X" is a claim about where you looked.** A session concluded "there is no bio field" after reading ONE cached query, told the user so, and had two agents build against that wrong spec. The bio existed and was found 20 minutes later on a different page. Before claiming a field is unavailable, check ALL of:
- every operation in `client.queryManager.queries`, not just the first plausible one
- the full normalized cache (`client.cache.extract()`), walking for long strings, which is what actually surfaced the bio
- OTHER already-open tabs for the same site, especially a detail or profile page, since a different route loads a different and often much richer query
- the network log for requests the current page made

**A Stream-Chat-backed marketplace's messaging client is a clean example of "not on `window`, only in the fiber."** Walk the fiber tree from `#__next` looking for a prop object that has BOTH a `queryChannels` function and a `key` property; it arrives via a React prop named `client`. Park it on `window` and return only a small status object (`{found, userId, key}`); as above, the client itself cannot cross the CDP/JSON boundary. Generalize: a live SDK client is often reachable only via fiber props, not a distinctive method call, look for a distinctive shape (specific method + specific field) when a method alone isn't unique enough.

## GraphQL over APQ can be a GET with no body, an empty body hook is not evidence the request didn't happen

Hooking `window.fetch`/`XMLHttpRequest` to capture a GraphQL query can return NOTHING even though the request fired. Cause: modern Apollo clients default persisted queries to a **GET** carrying the operation as querystring params, so there is no request body for a body hook to intercept; structurally, it cannot see it. (Seen on a marketplace's conversations list: a fetch/XHR hook came back empty and looked exactly like "no query ran.")

```
GET https://api.example.com/graphql
  ?operationName=ListConversations
  &variables={"first":200,...}
  &extensions={"persistedQuery":{"version":1,"sha256Hash":"..."}}
credentials: include; header x-requested-with: GraphQL
```

Rule: when a body hook comes back empty, that's evidence about the REQUEST SHAPE, not evidence the request didn't happen. Check the network panel (`list_network_requests` / `get_network_request`) before concluding a page made no query.

**Once you have the real request, replay it with a bigger page instead of fighting the scroll container.** A virtualized conversations list stalled at 120 of 183 items and would not advance no matter how much scripted scrolling ran. Reading the real request off the network panel and re-issuing it with `first: 200` returned all 183 in ONE request with `hasNextPage: false`. When a virtualized/infinite list stalls, stop fighting the scroll container; capture its backing request and re-issue it with a larger page size. Fewer requests is also strictly safer on a rate-limited site.

## `list_network_requests` returned NOTHING: without `reload: true` it reads a buffer nobody recorded

`count: 0` from `list_network_requests` right after a plain `navigate_page` is not evidence the page
made no requests. The default (`reload: false`) reads the target's EXISTING recording file, and that
file only holds rows if a capture session was running while the traffic flowed. A normal navigation
starts no capture, so the buffer is missing or stale and you get an empty list for a page that was
busy the entire time. `get_network_request` says so in its own error text: `run list_network_requests
with reload:true first`. Left undiagnosed, this pushes you into a worse fallback: a seat that hit it
gave up on real HTTP statuses and wrote an in-page text detector instead, which then false-positived
(next rule).

Fix: pass `reload: true` so the tool reloads the page and records a fresh capture window, plus
`filterUrl` to keep the result small:

```
call_tool {name:"list_network_requests", arguments:{ reload: true, durationMs: 4000, filterUrl: "/api/" }}   // durationMs default 2500
```

Two caveats before reaching for it: the reload re-mints every `requestId`, so an id carried over
from an earlier listing cannot fetch a body (match by `url` instead, per `get_network_request`); and
the reload restarts the page, so never fire it in the middle of a staged form (see the rule on
staging and submitting in one pass). Corollary for reading this file: any "the network log showed no such
request" conclusion here is only as strong as the capture behind it, so re-check with `reload: true`
before treating one as proof a request never fired.

## Testing interception? Serve the fixture over `http://`, never from a `file://` URL

Every intercept action returning `NetworkError` looks like a broken driver and usually is not. A
`file://` origin cannot perform a cross-origin fetch in Firefox at all, so the request dies before
interception ever gets a say. The tell is that `fulfill`, `fail` and `continue` all fail
identically: a real interception bug would normally break one path, not all three in the same way.
Easily fifteen minutes goes into suspecting a WebDriver BiDi interception bug that was never there.

Fix: serve the fixture over HTTP. A local `Bun.serve` on an ephemeral port is enough, then navigate
at `http://localhost:<port>/...`. Same rule for any cross-origin behavior under test (CORS,
referrer, cookies, service workers), not just interception.

## A detector for a NETWORK condition must match that condition's shape, never a bare number

Reading "are we rate limited / blocked / erroring" off the page text is a legitimate fallback when a
capture is unaffordable, but the first draft of that check is almost always too loose. A pattern
along the lines of `/429|503|rate/` matched a rendered CLOCK (an on-page timestamp that happened to
contain the same digits) and reported a rate limit that never occurred, which is the expensive
direction to be wrong in: a false rate limit halts a run that was fine, or triggers a backoff that
hides the real state.

Rules for any such detector:

- **Match the condition's own PHRASING, not a status number:** `/too many requests|rate limit|slow down|temporarily blocked|try again later|unusual activity/i`. A bare `429` or `503` appears in ordinary page text (timestamps, ids, prices, counts, order numbers) far more often than it means a status code.
- **If a number is unavoidable, anchor it to the shape a status code actually has:** a real `Response.status === 429`, or the code in its own context (`/HTTP\s*429|status[:\s]+429/i`), never the three digits alone.
- **Scope the search to where the condition would render** (an error banner, an empty-state node, a toast), not `document.body.innerText`, which is where every unrelated digit on the page lives.
- **Prove it in BOTH directions before trusting it.** Run it against a page you know is healthy (must return false) and against the real blocked page, or a synthetic one via `call_tool {name:"mock_request", arguments:{urlPattern: '*/api/*', action: 'fulfill', status: 429, body: '{"error":"rate limited"}', reload: true}}` (must return true). A detector that has only ever fired, or only ever stayed quiet, has not been tested.

Same family as the shell-side rule that a COUNT of alarm keywords is never evidence of an incident:
a surprising reading is a hypothesis about the probe first, the world second.

### A captured `status: 0` names a CLASS of failures, not a cause, run the control POST before naming one

`status: 0` on a hooked `fetch`/XHR means the response never reached JS. That is compatible with an
ad blocker's `declarativeNetRequest`, a CORS preflight rejection, an aborted request (navigation, a
component unmount, `AbortController`), a service-worker interception, a TLS failure, and a plain
network drop. It is a symptom with a shape, not a diagnosis, and the ad-blocker story is the most
seductive member of the set because it explains everything and predicts nothing.

**The control is one call and it settles it: `fetch()` the SAME origin and path shape from the SAME
page and read what comes back.** A real block yields `TypeError: Failed to fetch` or another
`status: 0`; anything with a status number, even a 400, proves the request left the browser and the
host answered, so nothing is blocking it.

Burned 2026-08-30 in the Google Cloud console: a `POST …/OauthEntityService/…:batchGraphql` came back
`status: 0`, uBlock Origin Lite was found installed in the profile, and the extension became the
working theory. The control POST to that same endpoint returned a healthy **400**, killing the
hypothesis in one call. ~40 seconds had already gone into DNS lookups, a shell `curl`, and
enumerating the browser's extension directory, all of which tested the NETWORK, while the claim was
about the BROWSER, so none of it could have decided the question either way.

Two rules fall out:

- **Probe at the layer the claim is about.** A shell `curl` reaching the host disproves a network
  block and says nothing about a browser-level one. If the claim is "this browser is blocking it,"
  the probe has to run in that browser, on that page.
- **`status: 0` on ONE request is not even evidence the surface is broken.** In the case above the
  same click, repeated, produced a working save; see the re-click pre-flight under "TWO
  reload-verified silent no-ops". Read the STATE (did the dialog close, did the row appear on
  reload), not the transport.

## Opaque-looking GraphQL ids are often just base64

Many GraphQL APIs (Relay-style global ids especially) hand out ids that are just base64 of `"<Type>-<numericId>"` or `"<Type>:<numericId>"`. Try `base64 -d` before treating an id as an opaque hash; a decodable id makes records diffable by hand and tells you the server's own type names.

## Base64 ids in URL path segments break naive validators

Base64 ids legitimately contain `=` padding. An id-shape allowlist must permit `A-Za-z0-9+=` while EXCLUDING `/` and `.`, since either could spell a path separator or `..` once joined onto a directory. A UUID regex is right for one platform and wrong for another; validate per platform, and check the platform segment itself against a strict allowlist before touching any path.

## CDN thumbnail resizability is per-SOURCE, not a property of "profile photos" in general

A 403 on a resized URL says nothing about whether the asset exists under a different source; confirm absence per SOURCE, not per URL tried, and check resizability per CDN, not per site-wide assumption:

- **A site's own thumbnail CDN** (path-segment sizes like `/img/thumb/80X60/...`) can be NOT resizable, 150X150/300X300/original all 403. Yet full-size images may still exist, on a different field of a different query (e.g. a `largeImageUrl` / `extraImages` pair returned by a detail-page Apollo operation rather than the list query). Concluding "no hi-res exists" from the 403 alone is wrong.
- **A third-party transform CDN** (Filestack-style) usually IS resizable by URL rewrite: swap `resize=fit:crop,align:faces,width:160,height:160` for `width:1000,height:1000` (observed 200, 109KB vs 8.9KB).

## Content negotiation can silently override the format you asked for

Filestack URLs contain an `/auto_image/` path segment. With it present, the CDN returned WebP bytes into a `.jpg` filename even at an explicitly rewritten 1000x1000 size, and sending `Accept: image/jpeg` made NO difference; the response was byte-identical. Removing the segment returned the asset's stored format instead.

Rule: when a transform CDN has an auto-format segment, that segment wins over your Accept header. Verify downloaded assets by MAGIC BYTES, never by the extension you chose when saving. Observed result: 166 JPEG / 9 PNG across 175 files that were all named `.jpg`.

Corollary for anything that later SERVES those files: derive Content-Type by sniffing magic bytes, not from the filename.

## An image rendered as a base64 `data:` URI: download it, don't screenshot it

Portals sometimes render generated documents as
`<img src="data:image/png;base64,…">` rather than a fetchable URL. A selector
screenshot on a long page can anchor to the document top and capture the wrong
content. Download the data URI directly to a private temporary path, verify the
image, and remove it when the task is complete.

Do NOT try to return the data URI itself through `evaluate_script`: a card-sized PNG is ~150 KB of base64 and dumping it into the transcript is pure waste. The fix is two calls: trigger a normal browser download of the data URI from inside the page, then `Read` the file off disk at full fidelity.

```js
(() => {
  const img = [...document.querySelectorAll('img')].find(x => /document preview/i.test(x.alt || ''));
  if (!img) return 'MISSING';
  const a = document.createElement('a');
  a.href = img.currentSrc || img.src;     // the data: URI, no CORS, no fetch needed
  a.download = 'document.png';
  document.body.appendChild(a); a.click(); a.remove();
  return { len: (img.currentSrc || img.src).length };
})()
```

Locate the newly downloaded PNG by filename and inspect only the intended
artifact. Match the source image by structural context and a minimally redacted
`alt` description; never return names, phone numbers, account numbers, or
document identifiers from the page.

Note the multi-download gate still applies: the first programmatic download works, subsequent ones can be silently blocked until the user allows multiple downloads. Pull one file per turn, or expect only the first to land.

Same "verify from disk, don't fight the viewer" discipline applies to a giant tiled screenshot too large for `sips`/`ffmpeg` to open at all; see the tool-ceiling verification tip under "Screenshot fidelity on long pages" above.
