// Launch headless Playwright WebKit for the exporters, fixing the two first-run failures on the way:
//   1. no node_modules yet (a fresh copy of this skill): runs `bun install` here, then imports playwright.
//   2. "Executable doesn't exist at .../webkit-NNNN": the pinned playwright wants a WebKit build that isn't
//      downloaded (it bumps the build on every release). Runs this dir's own playwright CLI, so the build
//      matches the pin, then retries once.
// Never Chrome: WebKit only. Playwright gives each launch its own temp profile and talks over a pipe, no port.
import { existsSync } from "node:fs";
import { join } from "node:path";

const dir = import.meta.dir;
const run = (cmd: string[], what: string) => {
  console.error(`launch-webkit: ${what}: ${cmd.join(" ")}`);
  const r = Bun.spawnSync(cmd, { cwd: dir, stdout: "inherit", stderr: "inherit", timeout: 600_000 });
  if (r.exitCode !== 0) throw new Error(`launch-webkit: ${what} failed (exit ${r.exitCode})`);
};

export async function launchWebkit() {
  if (!existsSync(join(dir, "node_modules", "playwright"))) run(["bun", "install", "--frozen-lockfile"], "installing playwright");
  const { webkit } = await import("playwright");
  if (!existsSync(webkit.executablePath())) run([join(dir, "node_modules", ".bin", "playwright"), "install", "webkit"], "downloading the WebKit build this playwright pins");
  try {
    return await webkit.launch();
  } catch (e: any) {
    if (!/Executable doesn't exist/.test(String(e?.message))) throw e;
    run([join(dir, "node_modules", ".bin", "playwright"), "install", "webkit"], "downloading the WebKit build this playwright pins");
    return await webkit.launch();
  }
}
