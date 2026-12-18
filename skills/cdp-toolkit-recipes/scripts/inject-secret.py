#!/usr/bin/env python3
"""Type a macOS Keychain secret into a browser field over raw CDP without ever printing it.

The secret goes Keychain -> this process -> Input.insertText -> the page. On success stdout
is the single word `ok`; on failure stderr carries an `ERROR:` line. Neither ever says
anything about the value: no characters, no tail, no length, no masked readback. The exit
code carries success. Nothing touches shell history, a log, or an agent transcript.

Why this exists rather than cdp-toolkit's `fill` tool: any MCP tool call records its
arguments verbatim in the transcript, so a secret passed as a tool argument is already
exposed before the page ever sees it.

Two hard gates run before the insert, and both REFUSE rather than warn:

  1. focusability - hidden / display:none / zero-size / disabled / readOnly targets are
     rejected. A two-step SSO login (Auth0 identifier-first, Okta) renders the password
     input on the identifier page but leaves it inert; it queries fine and focus() does
     not throw.
  2. deep activeElement - Input.insertText delivers to whatever is FOCUSED, not to your
     selector. Without this gate the secret silently lands in the previously focused
     field. That happened 2026-08-25 on a login portal: a generated password was appended to the
     username box and the next page rendered the combined value as visible plaintext.

Selectors pierce OPEN shadow roots (see __pierce below), so a field wrapped in a custom
element such as <ds-input id="id-last4"> resolves to the real inner <input>.
Closed shadow roots cannot be pierced - drive those with a real click + press_key.

Store a secret once, in YOUR OWN terminal (-w with no value prompts without echo):

    security add-generic-password -a "$USER" -s <service-name> -w

Usage:
    python3 inject-secret.py --service my-login-pw --target <targetId> --selector 'input#password'
    python3 inject-secret.py --service id-number --target <targetId> --selector 'input#id-number' --format dashed
    python3 inject-secret.py --service id-number --target <targetId> --selector '#id-last4' --format last4

    --format raw      send the stored value unchanged (default)
    --format dashed   reformat a 9-digit SSN as XXX-XX-XXXX
    --format last4    send only the last 4 digits of a 9-digit SSN
    --line N          1-based line of a multi-line item (a recovery-code sheet). Without
                      it, a multi-line item is REFUSED rather than injected whole.
    --port            CDP port; defaults to $CDP_PORT, else the port in $CDP_BASE, else 9222

Storing anything MULTI-LINE or longer than 128 bytes: do not use the prompted form of
`security add-generic-password` - its prompt buffer silently truncates at 128 bytes and
still exits 0 (measured: 200 in, 128 out), and it prompts twice, so a one-line stdin feed
fails. Write through the Keychain API instead, which has neither limit:

    printf '%s' "$VALUE" | uvx --from keyring keyring set <service> "$USER"

IF THIS SCRIPT SEEMS TO HANG, LOOK AT THE SCREEN BEFORE DEBUGGING IT. Reading a Keychain
item from a new process can raise a macOS authorization dialog that waits indefinitely for
a human click. From here that is indistinguishable from a wedged CDP socket, and it has
already cost one three-minute timeout plus a dead-end read of this file's websocket
internals (2026-08-26). Ask the user whether a dialog is up; do not climb the ladder.

Exit 0 (stdout `ok`) only when the field's post-insert length matches the value's length
(compared in-process, never printed). Otherwise exit 1 with a number-free ERROR (a masked
input that re-inserts its own dashes, a maxlength that truncated it, a page that rewrote it).

Prefer `input#<id>` over a bare `#<id>`: design systems often stamp the same id on both a
wrapper element and the inner input, and a bare id resolves to the wrapper.
"""
import argparse
import json
import os
import re
import subprocess
import sys

from websockets.sync.client import connect


def default_port() -> int:
    """$CDP_PORT, else the port out of $CDP_BASE (e.g. http://127.0.0.1:9222), else 9222."""
    if os.environ.get("CDP_PORT", "").isdigit():
        return int(os.environ["CDP_PORT"])
    m = re.search(r":(\d+)", os.environ.get("CDP_BASE", ""))
    return int(m.group(1)) if m else 9222


def keychain_secret(service: str) -> str:
    """Read a generic-password item. Never logged, never echoed.

    The raw-print form of `security` is NOT binary-safe: a stored value holding a
    control byte (a newline, a tab) comes back HEX-ENCODED with no prefix and no
    marker, and a value that merely looks like hex comes back as itself - so the
    two are indistinguishable and guessing is unsafe. The -g form is unambiguous:
    it prints `password: 0x<HEX>  "..."` on stderr when the item is encoded and a
    plain quoted string when it is not. Ask -g what kind of item this is, then
    take the bytes from the raw form and decode only when -g said so.

    Burned 2026-08-26 (PyPI): eight newline-separated recovery codes read back as
    270 hex characters. The caller sliced "the first line" off a blob with no
    lines in it and 128 characters of hex went into a live recovery-code field,
    one click from being submitted - which would have read as the site rejecting
    a valid code rather than as a read bug here.
    """
    raw = subprocess.run(
        ["security", "find-generic-password", "-s", service, "-w"],
        capture_output=True, text=True,
    )
    if raw.returncode != 0:
        sys.exit(
            f"ERROR: no Keychain item for service '{service}'. Store it first, in your own "
            f'terminal:  security add-generic-password -a "$USER" -s {service} -w'
        )
    out = raw.stdout.rstrip("\n")

    probe = subprocess.run(
        ["security", "find-generic-password", "-s", service, "-g"],
        capture_output=True, text=True,
    )
    encoded = any(
        ln.startswith("password: 0x") for ln in probe.stderr.splitlines()
    )
    if encoded:
        try:
            out = bytes.fromhex(out).decode("utf-8")
        except (ValueError, UnicodeDecodeError):
            sys.exit(
                f"ERROR: Keychain item '{service}' is stored in a form this reader cannot "
                "decode. Re-store it through the Keychain API, which is binary-safe:  "
                f"uvx --from keyring keyring set {service} \"$USER\"  - and read it with "
                "`keyring get`. Refusing to insert."
            )
    return out


def pick_line(secret: str, line: int | None) -> str:
    """Select one line of a multi-line Keychain item, 1-based.

    A multi-line value is REFUSED when no line is named. A recovery-code sheet, a
    key block, or a note stored as one item is not a field value, and injecting
    the whole thing into a single-line input is never what was meant - but it
    passes a naive length check, so nothing downstream catches it.
    """
    lines = [ln for ln in secret.split("\n") if ln.strip()]
    if line is None:
        if len(lines) > 1:
            sys.exit(
                "ERROR: that Keychain item holds more than one line. Refusing to insert a "
                "multi-line value into a field. Name one with --line N (1-based), or store "
                "the single value you want under its own service name."
            )
        return secret.strip() if len(lines) == 1 else secret
    if not 1 <= line <= len(lines):
        sys.exit(f"ERROR: --line {line} is out of range for that item.")
    return lines[line - 1].strip()


def shape(secret: str, fmt: str) -> str:
    if fmt == "raw":
        return secret
    digits = "".join(c for c in secret if c.isdigit())
    if len(digits) != 9:
        sys.exit(f"ERROR: --format {fmt} expects 9 digits in the stored value; it does not hold 9. Not sending.")
    if fmt == "dashed":
        return f"{digits[:3]}-{digits[3:5]}-{digits[5:]}"
    if fmt == "last4":
        return digits[5:]
    sys.exit(f"ERROR: unknown --format {fmt}")


class CDP:
    def __init__(self, ws):
        self.ws, self.n = ws, 0

    def send(self, method, **params):
        self.n += 1
        self.ws.send(json.dumps({"id": self.n, "method": method, "params": params}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == self.n:
                if "error" in msg:
                    sys.exit(f"ERROR: CDP {method} failed: {msg['error']}")
                return msg.get("result", {})

    def evaluate(self, expr):
        r = self.send("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=True)
        if r.get("exceptionDetails"):
            sys.exit(f"ERROR: page threw: {r['exceptionDetails'].get('text')}")
        return r.get("result", {}).get("value")


# Resolve a selector through OPEN shadow roots. A custom element that wraps a real <input>
# defeats a flat document.querySelector: the query finds only the host, so
# querySelectorAll('input[type=password]') can return 0 while the field is plainly on screen.
# __pierce resolves the host normally and descends into its shadow root when what it landed
# on is not itself a field; if the flat query misses entirely it walks open roots
# breadth-first.
PIERCE = """(() => {
    if (window.__pierce) return true;
    window.__pierce = (sel) => {
        const deepen = (el) => {
            if (!el) return el;
            if (el.matches && el.matches('input,textarea')) return el;
            if (el.shadowRoot) {
                const inner = el.shadowRoot.querySelector('input,textarea');
                if (inner) return inner;
            }
            return el;
        };
        const direct = document.querySelector(sel);
        if (direct) return deepen(direct);
        const queue = [document];
        while (queue.length) {
            const root = queue.shift();
            const hit = root.querySelector && root.querySelector(sel);
            if (hit) return deepen(hit);
            const all = root.querySelectorAll ? root.querySelectorAll('*') : [];
            for (const el of all) if (el.shadowRoot) queue.push(el.shadowRoot);
        }
        return null;
    };
    return true;
})()"""


# This program prints NOTHING about the value it inserted: no tail, no length, no masked
# readback. History: the first rule showed the last 2 chars when len >= 8, and a dashed SSN
# (11 chars) printed its last two digits into an agent transcript (2026-08-25). The fix then
# kept a 2-char tail for --format raw only, which still put part of a generated password in
# any log or pane that captured stdout. A length is also a fact about the value. So: `ok` or
# an ERROR, and the exit code. Compare the field against the value inside this process.


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--service", required=True, help="Keychain generic-password service name")
    ap.add_argument("--target", required=True, help="CDP targetId of the page (see list_pages)")
    ap.add_argument("--selector", required=True, help="prefer input#id over a bare #id")
    ap.add_argument("--format", default="raw", choices=["raw", "dashed", "last4"])
    ap.add_argument("--port", type=int, default=default_port())
    ap.add_argument("--line", type=int, default=None,
                    help="1-based line of a MULTI-LINE Keychain item (a recovery-code "
                         "sheet). Without it a multi-line item is refused, not injected.")
    a = ap.parse_args()

    value = shape(pick_line(keychain_secret(a.service), a.line), a.format)
    sel = json.dumps(a.selector)

    with connect(f"ws://127.0.0.1:{a.port}/devtools/page/{a.target}", max_size=None) as ws:
        cdp = CDP(ws)
        cdp.send("Runtime.enable")
        cdp.evaluate(PIERCE)

        found = cdp.evaluate(f"(() => !!__pierce({sel}))()")
        if not found:
            sys.exit(f"ERROR: selector {a.selector} matched nothing on that tab.")

        # GATE 1: is the target focusable at all?
        visible = cdp.evaluate(f"""(() => {{
            const el = __pierce({sel});
            const cs = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            return !!(r.width || r.height) && cs.visibility !== 'hidden'
                   && cs.display !== 'none' && !el.disabled && !el.readOnly;
        }})()""")
        if not visible:
            sys.exit(f"ERROR: {a.selector} is not focusable (hidden/disabled/not rendered). "
                     "Refusing to insert - the secret would land in the previously focused field.")

        # Focus and clear, firing the events a React/Angular controlled input listens for.
        cdp.evaluate(f"""(() => {{
            const el = __pierce({sel});
            el.scrollIntoView({{block:'center'}});
            el.focus();
            const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
            const setter = Object.getOwnPropertyDescriptor(proto.prototype, 'value').set;
            setter.call(el, '');
            el.dispatchEvent(new Event('input', {{bubbles:true}}));
            return true;
        }})()""")

        # GATE 2: did focus actually land? With an open shadow root document.activeElement
        # reports the HOST, so a naive identity check against the inner input always fails.
        # Report what DID hold focus - that is the diagnosis (a focus-trapping modal names
        # itself here), not just a refusal.
        state = cdp.evaluate(f"""(() => {{
            let el = document.activeElement;
            while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
            const want = __pierce({sel});
            return JSON.stringify({{
                ok: !!want && el === want,
                tag: el ? el.tagName : null,
                id: el ? el.id : null
            }});
        }})()""")
        st = json.loads(state or "{}")
        if not st.get("ok"):
            sys.exit(f"ERROR: {a.selector} did not take focus - focus is on "
                     f"<{st.get('tag')} id={st.get('id')!r}>. Refusing to insert; the secret "
                     "would land there. If that is a modal/overlay, dismiss it first.")

        # The one call that carries the secret. Never logged.
        cdp.send("Input.insertText", text=value)

        cdp.evaluate(f"""(() => {{
            const el = __pierce({sel});
            el.dispatchEvent(new Event('input', {{bubbles:true}}));
            el.dispatchEvent(new Event('change', {{bubbles:true}}));
            el.dispatchEvent(new Event('blur', {{bubbles:true}}));
            return true;
        }})()""")

        got = cdp.evaluate(f"(() => {{const e=__pierce({sel}); return e.value||'';}})()") or ""

    # Same success rule as before (field length == sent length), compared in-process only.
    if len(got) != len(value):
        sys.exit(f"ERROR: after insert, {a.selector} does not hold the value sent (a masked "
                 "input that adds its own separators, a maxlength, or a page script rewrote "
                 "it). Try the --format the field expects.")
    print("ok")


if __name__ == "__main__":
    main()
