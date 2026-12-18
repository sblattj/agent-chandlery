---
name: build-single-file-html
description: "Build, redesign, or verify polished standalone HTML artifacts with embedded CSS and JavaScript, including reports, interactive explainers, dashboards, and microsites."
---

# Build Single-File HTML

Create one portable HTML file, ground every factual claim in the supplied sources, and observe the result in a real browser.

## 1. Establish the artifact's point of view

- Read applicable instructions and the source material before designing.
- Inspect an existing artifact when the user provides one. Preserve evidence worth carrying forward, but do not assume "v2" means the same layout with cosmetic changes.
- Inspect the underlying code/data when the artifact makes technical claims.
- State a one-sentence editorial thesis before implementation. Let it determine the visual system and interactions.
- Distinguish observed facts, recorded prior results, and interpretation.

For source reads, keep each returned payload bounded. Do not combine several large `sed` ranges in one orchestration result: individually bounded commands can still produce one truncated aggregate.

## 2. Author the file

- Use `apply_patch` for the HTML file.
- Keep CSS and JavaScript embedded unless the user requests a multi-file project.
- Avoid external runtime dependencies and remote assets unless they materially improve the result and the artifact may use the network.
- Use semantic landmarks, accessible names, keyboard-operable controls, and visible focus states.
- Include responsive layouts and `prefers-reduced-motion`.
- Set `html { scroll-behavior: auto; }`. If animated navigation is desired, apply smooth behavior only in the page's own navigation handler; global smooth scrolling makes off-screen CDP clicks race the animation.
- Make interactions explanatory: each one should reveal a relationship, state transition, comparison, or consequence that prose alone handles poorly.
- Keep user-visible status language faithful to the underlying state, especially for money, errors, and partial failure.

## 3. Run escape-resistant source checks

Check file size, duplicate IDs, and JavaScript syntax before opening the browser.

```bash
artifact_path=/absolute/path/to/artifact.html
wc -l "$artifact_path"
wc -c "$artifact_path"
rg -n 'id="[^"]+"' "$artifact_path" |
  sed -E 's/.*id="([^"]+)".*/\1/' |
  sort |
  uniq -d
```

Parse the embedded script without a nested regular expression:

```bash
bun -e 'const p=process.argv[1]; const s=await Bun.file(p).text(); const a=s.indexOf("<script>"); const b=s.lastIndexOf("</script>"); if(a<0||b<a) throw new Error("embedded script missing"); new Function(s.slice(a+8,b)); console.log("JS_PARSE=PASS")' "$artifact_path"
```

Do not use `xmllint --html` as an HTML5 verdict. Its legacy parser flags valid semantic elements and markup inside JavaScript template literals, then may still exit zero. The browser is authoritative.

If your style rules ban em and en dashes, check that ban as a named step of its own, not something a glyph scan is assumed to cover. `&mdash;` and `&ndash;` (plus their numeric forms `&#8212;` `&#8211;` `&#x2014;` `&#x2013;`) render as the exact banned character once a browser draws them, but none of them look like a dash while typing, and an empty table cell or placeholder, the spot a writer reaches for filler without thinking about voice rules, is exactly where an entity shows up. Catch both classes in one pass:

```bash
rg -n '\u{2014}|\u{2013}|&mdash;|&ndash;|&#8212;|&#8211;|&#x2014;|&#x2013;' "$artifact_path"
```

A clean result from a raw-glyph-only grep proves nothing: that half of the pattern cannot see an entity at all, so it never had a chance to fail. Treat it like any check that cannot fail, as no evidence rather than a pass.

## 4. Verify in a dedicated browser tab

Load `cdp-toolkit-recipes` before driving the page.

1. Open a throwaway tab with `new_page({url:"about:blank"})`.
2. Navigate that exact target to the `file://` URL and wait for `load`.
3. Evaluate a serializable health object containing:
   - `document.title` and `document.readyState`
   - expected heading/section/control counts
   - rendered default-state text
   - `document.documentElement.scrollWidth - innerWidth`
   - key element dimensions
4. Capture a fresh console window with `list_console_messages({reload:true})`. Zero exceptions is the pass condition.
5. Use real CDP clicks for every important interaction and read the resulting DOM mutation after each click. A successful click call is not the verdict.
6. Capture clipped screenshots of the hero and each interaction-dense section. Avoid a full-page screenshot of a long artifact; downscaling hides typography and state detail.

For long-held target IDs, confirm the URL/title again before acting.

## 5. Verify responsive behavior

Check at least one desktop and one phone-sized viewport.

- Resize the dedicated target.
- Re-read horizontal overflow; the expected value is `0`.
- Confirm grids collapse as intended and controls remain visible.
- Use `elementFromPoint()` at important control centers when overlap or clipping is plausible; bounding rectangles alone do not prove visibility.
- Capture one clipped mobile screenshot of a high-risk section.

**cdp-toolkit traps for this step (2026-11-09, one report session):**

- **A `resize_page` override did not reach a later `evaluate_script`.** `resize_page` (via `call_tool`) read back
  `innerWidth: 390`, then the next `evaluate_script` saw `innerWidth: 1362`. Measure the phone layout inside the
  page instead: append a 390px-wide `<iframe>` of the same URL and read its `contentWindow.innerWidth`,
  `contentDocument.documentElement.scrollWidth`, and computed grid columns.
- **That iframe read needs http, not `file://`.** From `file://` it fails with `Blocked a frame with origin "null"
  from accessing a cross-origin frame`. Serve the folder with `python3 -m http.server <free port> --bind 127.0.0.1`
  (check the port answers 200 first; a taken port dies with `Address already in use` in its log), navigate the tab
  there, and kill the server afterwards.
- **`take_screenshot savePath` writes inside the browser's container, not on the host:** the call reported a path
  and byte count, yet `ls /tmp/<file>` found nothing. Use `returnBase64:true` with a `selector` clip; the result
  spills to a JSON file, so decode its `base64` field with python and `Read` the image.
- **Pass `evaluate_script` an expression, not an arrow function.** `() => ({...})` returned `{}`;
  `JSON.stringify({...})` returned the object.

Return the target to desktop size if leaving the tab open for the user.

## 6. Close with claim/evidence/verdict

For each delivery claim, record the minimum observation that could disprove it:

- **Loads without JavaScript errors** → fresh console capture → pass/fail.
- **No desktop/mobile horizontal overflow** → computed overflow at both viewports → pass/fail.
- **Interactions work** → real click followed by expected state mutation → pass/fail.
- **Claims match source** → direct source/test/build observation → pass/fail.
- **Artifact exists at the promised path** → file stat/readback → pass/fail.

Deliver a clickable absolute file link, summarize the artifact's thesis, name the verified interactions, and disclose any failed or unperformed check.
