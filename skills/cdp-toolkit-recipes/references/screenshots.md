# cdp-toolkit recipes: screenshots

Screenshots: blank glyphs, long-page fidelity and tiling, capture timeouts, per-tab compositing failures.

An "above"/"below" pointer that isn't in this file points at a sibling file: `grep -n '^##' ~/.claude/skills/cdp-toolkit-recipes/references/*.md`.

## Emoji and webfont glyphs render BLANK in a headless-Chrome screenshot, draw shapes, don't rely on the glyph

Headless Chromium ships without the color-emoji font, so an emoji placed in inline SVG `<text>` (or
in any element) captures as an empty box / nothing in `take_screenshot`, even though it renders fine
in your normal browser and in the page's own live tab. The same trap hits any web/icon font the
headless instance hasn't actually loaded. So when you build a social-preview card, an OG image, or
any generated graphic you will *screenshot* (not just show the user), **don't depend on an emoji or
icon-font glyph for a visual element**; draw it with real SVG shapes (`<circle>`/`<rect>`/`<path>`),
embed a raster (`<image>` with a `data:` URI), or `@font-face` the exact font into the page so the
capture has it. Verify by **reading the produced PNG**, not by trusting that it looked right in the
live tab: the live tab uses the OS emoji/system font the headless capture does not have, so "it
looks fine when I `open` it" proves nothing about the screenshot.

## Screenshot fidelity on long pages

A viewport/full-page screenshot of a long page downscales until small text and logos are unreadable. For fine detail, **clip to the element** (tag-then-clip) or **open the raw asset**. As of **cdp-toolkit 1.9.2**, `take_screenshot` also takes a **`scale`** param (finite, `> 0`, `<= 8`) that re-renders the capture at a higher output multiplier instead of upscaling a bitmap; `devicePixelRatio` is unchanged by it, so the page does not reflow and media queries don't flip. That's the direct fix for illegible small text/logos: try `scale` before falling back to clip-and-squint or re-screenshotting the whole page.

### A tall page's default capture is full-height and element-clips anchor to the document top, and cdp-toolkit 1.9.2 changes what to do about it

**The tool's own schema actively tells you the opposite, so do not read it and relax.** `take_screenshot`'s description opens "Captures the viewport (default), the full scrollable page (fullPage), or one element", and on a long document the no-flag call does **not** give you the viewport. Measured 2026-08-29 verifying a generated atlas for a *small* repo (56 source files, a 65 KB HTML file): `call_tool {name:"take_screenshot", arguments:{ target, lease, savePath }}` with no `fullPage`, no `selector`, no `uid` returned

```
width 2780, height 27694, bytes 5353098, tiled true, bands 2
```

one wasted 5.35 MB capture that could not be `Read` back. Re-shooting the same three regions with `selector: 'figure'` / `'#summary'` / `'svg.depgraph'` returned 170 KB and 780 KB and were readable. So: **"the page is only medium-sized" and "I did not ask for fullPage" are both non-arguments.** Pass `selector`/`uid` when you want a region, pass `fullPage: true` when you want the whole thing and have decided the size is acceptable, and treat a bare `take_screenshot` on any generated or long-form document as a mistake. A PostToolUse hook you can add yourself, one that warns when a capture comes back `tiled`, over 8000 px tall, or over 2 MB, makes the trap announce itself, but it fires *after* the wasted capture, so it is a backstop, not a substitute for scoping the call.

Verifying a generated 422KB HTML page whose body was **140,982 px** tall: a plain `take_screenshot` (no `fullPage`) sized the capture from `Page.getLayoutMetrics`, and `selector`-clipping to a mid-document element (`#gfx`, then `#gsvg`) returned the *top* of the document each time, even after `scrollIntoView` put the element at `top: 133`. Four wasted captures (~12 min). **The specific "2560×140982, 11 MB" success this rule used to record does not hold up.** A later measurement campaign against Chrome 151.0.7922.76 could not reproduce a successful single-call capture at that size through any path: clipped, unclipped, and against a genuinely 140,982-px-tall document all fail (see the cap, below). Its origin was never traced, so treat that specific number as unverified/stale for current Chrome rather than as fact. The *other* half of this incident turned out to be a real driver bug, and **it is fixed in cdp-toolkit 1.9.2**; see below.

**The "element-clips anchor to the document top" half was a genuine bug, root-caused and fixed in 1.9.2.** `elementClip()` fed `DOM.getBoxModel`'s content quad straight into the capture clip, but that quad is **viewport-relative** (it matches `getBoundingClientRect()` exactly) while `captureBeyondViewport:true` makes Chrome read clip x/y as **document-absolute**. The element's small post-scroll on-screen position was therefore used as its true position: pre-scrolling so `rectTop` was 100 returned exactly `document[100:350]`. **It was a SCROLL bug, not a height bug**: a short page needing no scroll always captured correctly, which is why it read as "tall pages are cursed", and when the element was already visible the captured region simply tracked wherever the caller happened to be scrolled. Fixed by adding `cssVisualViewport.pageX/pageY` after `scrollIntoViewIfNeeded` settles. Post-fix, starting scrolls of 0 / 4950 / 9000 all return one identical sha; pre-fix the same three gave two different wrong images. On **1.9.2 or newer, clip by `selector`/`uid` normally.** On older builds the crop-locally fallback below is the workaround.

**A pixel threshold here is a trap.** An earlier version of this rule read "on a VERY tall page (>~50k px)", which sounds like a comfortable five-figure floor. Measured on a page only **16,578 CSS px** tall: both the default screenshot and a selector-clipped one anchored to the document top, so anything below the fold could not be captured directly. There is no pixel count you can trust as a floor. Treat any page taller than roughly two viewport heights as at risk.

**A tall page does not merely fail to capture, it can POISON every measurement that follows.** Seen on a dashboard grid rendering 290-plus cards into a document past **25,000 px**: `Page.captureScreenshot` timed out, which is the known half. The costly half is what the ABORTED capture left behind: a stranded device-metrics override that set `innerHeight` to the full content height, so every later measurement in that session was silently wrong (about 5 calls to diagnose and recover). Prevention beats recovery: **narrow the content FIRST** (a search box, a status filter, anything that cuts the row count) so the capture is small enough to succeed, before you take it. If a capture has already aborted, re-check `innerHeight` before trusting any further measurement, using the emulate-or-reload recovery in "Screenshot fails on ONE tab" below, **not** `clearOverrides`, which does not reliably undo this (see that section for why).

**The actual cap, measured: 16384 device px per side, on either axis, clipped or not.** Output pixels are `ceil(css × scale × devicePixelRatio)`. 16384 encodes in ~250ms; 16400 never answers. It is **not** an area limit: 8192×8192 (67M px) succeeds while 16400×1600 (26M px) hangs; it's a per-side check. On a ratio-2 display the wall arrives at ~8192 **CSS** px, half of what the raw device-px number suggests.

**The failure mode past the cap is inconsistent, and the dangerous version is the quiet one.** Far past the cap (the 140,982-px document above) the capture fails FAST, about a second, with an explicit `"Page.captureScreenshot: Page is too large."` error. The costly failure lives at MODEST overshoot: a plain no-flag capture of a page only **9000 CSS px** tall timed out with no such message and left the tab stuck at **1390×9000**; see the recovery correction in "Screenshot fails on ONE tab" below, because the old advice for un-wedging it was wrong.

**New in cdp-toolkit 1.9.2: the default now auto-tiles instead of wedging.** A page past the cap is captured in bands and stitched losslessly, so a plain `take_screenshot` on a huge page now produces a file, not a stuck tab. Measured: the same 140,982-CSS-px page → **2780×281964 px, 18 bands, ~10.8 MB, 17–18s**, tab healthy afterward. `tile:false` forces the old single-shot behavior; `tile:true` forces banding even under the cap. Tiling is refused together with `format:"jpeg"` and with `returnBase64`, and it's **Chrome-only**. A projected WIDTH over the cap is refused outright rather than tiled; tiling is vertical-only.

Tiling quality is good, not just functional: fixed and sticky elements do **not** repeat per band, seams are pixel-exact, and bands are captured scroll-independent. **The one real caveat:** a page with scroll-driven lazy-loading or virtualization renders BLANK in any band the real viewport never actually scrolled through; `captureBeyondViewport` does not trigger an `IntersectionObserver`. A tiled capture of such a page can look complete while parts of it are empty placeholders; cross-check row/element counts (the structural technique below) on anything you suspect is virtualized before trusting a tiled screenshot's completeness.

**For ONE element on a tall page, just clip to it; on 1.9.2+ that works** (the anchoring bug above is fixed; it was a separate defect from the tiling work, found and fixed in the same release). The crop-locally fallback below is now only for older builds, or when you want a region that is not a single element. For the WHOLE page at full fidelity, tiling is the first thing to try, not the manual crop.

**The reliable fallback for a single element: one full-page capture, cropped locally with the element's real bounding-rect coordinates**, instead of asking cdp-toolkit to clip by selector. Read the target's `getBoundingClientRect()` (scale by `devicePixelRatio` when it isn't 1), take a single full-page screenshot, then crop that file on disk to those coordinates. Default to this the moment a page crosses about two viewport heights and you need one specific element; don't spend calls testing a pixel threshold first.

If the machine has neither ImageMagick nor Python PIL installed, `ffmpeg` is a crop tool that works (found only after a few minutes of trial and error):

```bash
ffmpeg -y -i full-page.png -vf "crop=W:H:X:Y" cropped.png
```

Feed `W`/`H`/`X`/`Y` straight from the bounding rect above.

When the crop workflow isn't worth setting up, or a styling verdict alone is enough, fall back to:

1. **`resize_page` first** (e.g. 1280×1000); a background tab can have a near-zero viewport, which alone produces the sliver. (cdp-toolkit 1.9.2 also adds **`renderWidth`/`renderHeight`**, a `take_screenshot` param pair that emulates a viewport for exactly one capture and restores it afterward. Prefer that over `resize_page` when you don't need the resize to persist; it removes the "remember to restore it" step.)
2. **Screenshot ONE early section** (`section:nth-of-type(1)`) for a styling/typography verdict; the top of the document is the one region element-clipping reliably returns on a tall page.
3. **Verify everything else structurally, not with pixels**: this is faster *and* stronger evidence than a screenshot anyway:
   ```js
   // does the centerpiece graph actually exist and have content?
   const s = document.querySelector('#gsvg')
   ({ circles: s.querySelectorAll('circle').length,   // node count
      lines:   s.querySelectorAll('line,path').length, // edge count
      texts:   s.querySelectorAll('text').length,      // labels, 0 texts = collapsed layout
      w: Math.round(s.getBoundingClientRect().width) })
   ```
   Cross-check those counts against the data the page was built from (43 nodes / 100 edges matching the source's 100 module pairs proves the render *and* the data binding; a screenshot proves neither).
4. **Never guess the container selector**: probe the parent chain from a known child before clipping:
   `let e = document.querySelector('#gsvg'), c=[]; while(e&&c.length<4){c.push({tag:e.tagName,id:e.id,cls:e.className.baseVal??e.className}); e=e.parentElement} c`

Report the pixel-verification gap plainly ("styling verified by screenshot; graph verified structurally, element-clip anchors to document top on a 141k-px page") rather than implying you eyeballed something you didn't.

### A tiled capture can be too large for `sips`/`ffmpeg` to even open, that's a TOOL ceiling, not a corrupt file

The flip side of tiling working: an 18-band capture like the 2780×281964px example above is a real, intact PNG, but `sips` returns nil on it and `ffmpeg` refuses above roughly 268 megapixels ("Picture size is invalid"); both are limits in the checking tool, not evidence the file is broken. Establish the checker's own ceiling before you start debugging the artifact. What works: capture a second, decodable twin at a lower `scale` (e.g. `scale: 0.5`) for content verification, small enough for `sips`/`ffmpeg` to open normally, and for the big file's own dimensions, parse its PNG **IHDR** chunk directly rather than asking an image tool to load the whole thing.

### An unescaped `#` in a `data:text/html` URL truncates the page, and that makes a WRONG verification look right

Building a tall scratch page inline via `data:text/html,...` (the usual way to get a controlled fixture for screenshot work): a `#` anywhere in the markup (a CSS color like `#0e1116`, an `href="#top"`, an id selector) **starts the URL fragment**, so everything after it is dropped and the page renders as whatever prefix survived, usually near-empty. Nothing errors.

The expensive part is not the blank page, it's what the blank page does to the verification: with no content, `fullPage` height collapses to the viewport height and an element selector matches nothing, so a "does full-page capture exceed the viewport?" check **passes trivially in both arms** and reads as a clean result. Percent-encode it (`%23`), and treat two arms of a verification that agree suspiciously as a signal the fixture is broken, not that the feature works. (Caught only because fullPage height *equalled* viewport height exactly.)

### Probing the oversize-screenshot boundary is DESTRUCTIVE, not just slow, bisect only on a tab you have already decided to close

Each over-cap `take_screenshot` attempt costs 45–180 s **and leaves the tab permanently resized to the clip** (`innerWidth`/`innerHeight` stuck at e.g. 8200×800, every later screenshot on that tab timing out). Two tabs had to be recycled, ~10 min. **The boundary no longer needs rediscovering by bisection; it's known: 16384 device px per side** (see the cap above). Compute `ceil(css × scale × devicePixelRatio)` against that number before calling `take_screenshot`, and on Chrome this whole discipline is largely moot anyway: as of 1.9.2 the default auto-tiles instead of wedging (see above). It still applies when tiling is off (`tile:false`), refused (`format:"jpeg"`, `returnBase64`), or you're on a non-Chrome browser. Discipline for those cases:

1. Bisect a hard limit **only on a throwaway tab you intend to close**, never on the tab holding the work.
2. Set `CDP_TIMEOUT_MS=8000` from the **first** oversize probe, not the third; the default 15 s times out anyway, so the long wait buys nothing.
3. A wedged tab is **recoverable**: `emulate` with `{width,height}` un-wedges it (see the emulate-or-reload recovery below; `clearOverrides` does not reliably work here). Don't write the tab off.

## `Page.captureScreenshot` times out on EVERY tab = the display is ASLEEP/LOCKED, not a page bug

When the Mac's display is asleep or the machine is locked (common in unattended/scheduled sessions), Chromium suspends compositing: `Runtime`/DOM stay fully responsive (evaluate_script, snapshots, console all work) but **no frames are produced**, so `take_screenshot` times out at 15s on *every* tab; `select_page`/activate don't help, an `osascript activate` may flip the error to `Unable to capture screenshot`, and macOS `screencapture -x` fails with **"could not create image from display"**; that last error is the confirming tell. (Costs ~7 calls diagnosing a freshly-built local HTML page before anyone thinks to check the display.)

Diagnostic ladder, stop after step 3, don't keep hammering:
1. One screenshot retry on the target tab.
2. Try a DIFFERENT tab (`index:1`); if that also times out, it's global, not your page.
3. `screencapture -x /tmp/probe.png`: "could not create image from display" confirms display-asleep/locked.

Then **verify without pixels**: the renderer still computes layout headlessly: `evaluate_script` probes for `document.documentElement.scrollWidth - innerWidth` (horizontal overflow), `getBoundingClientRect()` on key elements (non-degenerate SVGs/sections), computed styles (sticky TOC, dark-mode rules present via `document.styleSheets` media scan), table row counts, and `list_console_messages` for JS errors. Report the pixel-verification gap honestly and retry the screenshot when the display wakes; do not block the deliverable on it.

## Screenshot fails on ONE tab while others capture fine = the browser isn't compositing THAT tab, and a failed capture can leave a poison metrics override that BLACKS OUT the window

The sibling of the display-asleep case above, seen verifying a freshly built local HTML page (~15 calls, and a builder subagent independently gave up on screenshots against the same page):

- **Some browsers do not composite programmatically-created background tabs.** A tab born from `new_page` (Target.createTarget) that has never been the visible foreground tab produces no frames: `Page.captureScreenshot` times out at 15s while `list_console_messages`/`evaluate_script`/DOM all work perfectly, and a different (user-visible) tab captures fine. `select_page` (Target.activateTarget) does NOT reliably fix it.
- **A timed-out/aborted capture can strand a device-metrics override on the target**: metrics overrides persist until cleared or navigation, so the tab is left with viewport = FULL CONTENT HEIGHT. **The tell: `innerHeight === document.documentElement.scrollHeight`** (seen live: 19,076px; at dpr 2 that's a ~38k-px framebuffer the compositor refuses). The window then paints SOLID BLACK on the real screen even when focused; DOM says white-on-dark text is right there at y=28, screen shows nothing. Looks exactly like a catastrophic CSS bug in your page; it isn't.
- **Recovery, and a correction to earlier advice here.** `call_tool {name:"emulate", arguments:{width:1440, height:1000, deviceScaleFactor:2}}` on the target un-wedges it and the window paints instantly, but that only **masks** the stranded override; it does not clear it. **`clearOverrides:true` does not reliably recover a tab wedged this way.** Measured against a tab stuck at 1390×9000 from an abandoned capture: it reported `{cleared: true}` while the tab stayed at 1390×9000, and calling it again *after* a successful `emulate`-based recovery snapped the tab back to 1390×9000. The reason: the renderer's real viewport is what the abandoned capture resized, so "clearing to the real device" has no correct real device left to clear back to. What actually clears it is a **reload** (a fresh navigation discards the renderer's resized state outright); `emulate` with `{width,height}` alone is a mask you have to keep in place, not a fix. Verify `innerHeight` is sane after either path. (Don't confuse this with the *other* `clearOverrides` bug, fixed in cdp-toolkit 1.9.2, where it used to report `cleared:true` while an override set by a DIFFERENT process stayed in force; that fix doesn't extend to a tab wedged by your own abandoned capture.)
- **The pragmatic pixel path for a generated local HTML file:** `open <path>` (real foreground tab, no CDP dependency) → `list_pages` to find its target for DOM probes → for pixels use native `screencapture -x /path.png` of the screen (browser frontmost) instead of fighting `Page.captureScreenshot`; scroll between captures with `evaluate_script` `scrollIntoView`. Native capture grabs the whole display incl. the user's other chrome; crop mentally, don't enumerate what you saw.
- **`emulate` mediaFeatures does NOT survive to the next call, so it cannot verify a dark or light branch.** Device-metrics overrides persist on the target; every other override is scoped to the per-call connection, so a `prefers-color-scheme` emulation is gone before the next call reads anything. The failure is silent: `emulate` returns `applied: ["emulatedMedia"]`, nothing errors, and the page keeps rendering in the host's real scheme, which reads as "my media query is broken" rather than "the override expired". Flip the branch in the CSSOM instead, which survives until reload:
  ```js
  (() => {
    for (const r of document.styleSheets[0].cssRules) {
      if (r.type === CSSRule.MEDIA_RULE && /prefers-color-scheme:\s*dark/.test(r.media.mediaText)) {
        r.media.mediaText = "(min-width: 99999px)";   // never matches, so the light branch paints
      }
    }
    return getComputedStyle(document.body).backgroundColor;
  })()
  ```
  Screenshot if you need pixels, then reload to restore. (Verified on a generated local page: the emulated light scheme never took; the CSSOM edit moved body background from `rgb(14,17,22)` to `rgb(246,247,249)` in one call.)
- Keep the DOM probes regardless: `scrollWidth - clientWidth` (a grid column with implicit `min-width:auto` blowing past its `overflow-x` wrapper is the classic; fix `minmax(0,1fr)` / `min-width:0`), section/table counts, `"undefined"`/`NaN` text scan, console. Pixels prove paint; probes prove layout.

## A "viewport" capture of a background tab came back as the WHOLE page

Seen 2026-11-07 on a local dashboard grid in a tab that was not in front: a plain `take_screenshot` (no `fullPage`) returned a 2724x32790 tiled PNG of 9.9 MB, far too big to Read. `format:"jpeg"` was refused ("a tiled capture is PNG-only"), and `renderWidth:1440, renderHeight:900` was refused too ("would encode 2880x30754 px"). The background tab's viewport had grown to the document height.

What worked, in order:
1. `curl -s "$CDP_BASE/json/activate/<targetId>"` so the tab is in front. Before that, every `loading="lazy"` image in the shot was a blank grey box although `naturalWidth` was 1600.
2. Cap the page with an injected style: `#list{max-height:1250px;overflow:hidden}` via `evaluate_script`.
3. `take_screenshot {format:"jpeg", quality:55, scale:0.5}` gave a 1362x1585 file of about 230 KB.
4. Reload the page afterwards. The injected style hides the rest of the list from a user who is watching that tab.

Second instance, 2026-11-08 (a hosted web page, 13718 css px tall). Activating the tab did NOT fix it: every viewport capture, `renderWidth:1362, renderHeight:1072` included, still came back as a 2-band tiled PNG of the whole page. Worse, **the bands were wrong, not just big**: each slice repeated the hero and the top of the form, so the picture looked like a page bug. Do not judge layout from a banded capture. What worked:
- **One un-banded JPEG at half scale:** `take_screenshot {fullPage:true, format:"jpeg", quality:75, scale:0.5}` gave a single correct 1362x13718 file (1.1 MB). Slice it with PIL into ~2300 px crops and Read those.
- **A phone-width check without `emulate`:** inject a same-origin iframe (`src="/"`, `position:fixed; width:390px; height:844px`) so the auth cookie still applies, scroll it with `contentWindow.scrollTo`, and capture with `take_screenshot {selector:"#<iframe id>", format:"jpeg"}`. Probe `contentDocument.documentElement.scrollWidth` vs `clientWidth` for horizontal overflow. Remove the iframe afterwards.
- **Crop a selector capture by shrinking the element, not with `sips`.** A `#items` capture of two cards left an empty right third. `sips -c H W --cropOffset 0 0` and `--cropToHeightWidth` both cropped from the CENTER (the offset was ignored), cutting the left card in half, and PIL is not installed. Setting the element's width to the cards' span (`it.style.width = (last.right - first.left) + "px"`) and capturing `selector:"#items"` again gave a clean 1334x1258 shot (2026-11-08).


## Raw CDP full page (cdp-toolkit not exposed by your MCP proxy), 2026-11-18

When an MCP proxy in front of your tools does not expose cdp-toolkit (`upstream error -32602: unknown tool` on `new_page`), a full-page shot over raw CDP (`Page.captureScreenshot`) of a 2486 px local HTML page in Vivaldi:
- `captureBeyondViewport:true` + a full-height `clip` gave the right pixel size but **repeated the first viewport** down the image (title, table, map, then title again).
- `Emulation.setDeviceMetricsOverride {height: scrollHeight}` then capture: **same repeat**. Two identical failures, so stop varying flags.
- **What worked:** `scrollTo(0,y)` in `innerHeight` steps, wait 700 ms, plain viewport `captureScreenshot` per step, then paste the tiles with PIL at `y*devicePixelRatio`, putting the last tile at `scrollHeight-innerHeight` (the last scroll clamps). `uv run --no-project --with pillow python3 -I ...`. Read the result before sending it anywhere.
- Open the tab itself with `curl -s -X PUT "$CDP_BASE/json/new?<url>"` (escape `&` as `%26`); the response `id` is the target for `ws://.../devtools/page/<id>`.
