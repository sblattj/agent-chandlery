#!/usr/bin/env bun
// Evaluate JS in one browser tab over raw CDP (no MCP gateway needed).
// Usage: bun raw-eval.ts <targetId> <js-expression | @file.js>
// Reads $CDP_BASE (default http://127.0.0.1:9222). Prints the value; exits 1 on a page exception or a 20 s timeout.
// Async work: pass an invoked async IIFE, the promise is awaited. A JS dialog (alert/confirm) blocks the call.
const [tabId, exprArg] = process.argv.slice(2);
if (!tabId || !exprArg) {
  console.error("usage: raw-eval.ts <tabId> <expr|@file>");
  process.exit(64);
}
const base = process.env.CDP_BASE ?? "http://127.0.0.1:9222";
const expression = exprArg.startsWith("@") ? await Bun.file(exprArg.slice(1)).text() : exprArg;
const wsUrl = `${base.replace(/^http/, "ws")}/devtools/page/${tabId}`;
const ws = new WebSocket(wsUrl);
const deadline = setTimeout(() => {
  console.error("timeout after 20s");
  process.exit(1);
}, 20_000);
ws.onerror = (e) => {
  console.error("ws error", (e as ErrorEvent).message ?? e);
  process.exit(1);
};
ws.onopen = () => {
  ws.send(
    JSON.stringify({
      id: 1,
      method: "Runtime.evaluate",
      params: { expression, awaitPromise: true, returnByValue: true },
    }),
  );
};
ws.onmessage = (m) => {
  const msg = JSON.parse(String(m.data));
  if (msg.id !== 1) return;
  clearTimeout(deadline);
  if (msg.error || msg.result?.exceptionDetails) {
    console.error(JSON.stringify(msg.error ?? msg.result.exceptionDetails, null, 2));
    process.exit(1);
  }
  const v = msg.result.result.value;
  console.log(typeof v === "string" ? v : JSON.stringify(v ?? null, null, 2));
  ws.close();
  process.exit(0);
};
