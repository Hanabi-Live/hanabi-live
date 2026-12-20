// What the tools that drive a browser share: "criticalCss.ts" and "uiScreenshots.ts".

import { VERSION } from "@hanabi-live/data";
import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { ROOT } from "./mainProcessSupport.ts";

// eslint-disable-next-line @typescript-eslint/strict-void-return -- promisify ignores the ChildProcess return value.
const run = promisify(execFile);

/** The name that production pages load the CSS bundle with. */
export const BUNDLE_FILENAME = `main.${VERSION}.min.css`;

/**
 * Bundles the stylesheets of the current checkout into the directory that the server serves them
 * from. Returns the text of the bundle.
 */
export async function buildBundle(directory: string): Promise<string> {
  const bundlePath = path.join(directory, "public/css", BUNDLE_FILENAME);
  await mkdir(path.dirname(bundlePath), { recursive: true });
  await run(process.execPath, [
    path.join(ROOT, "packages/scripts/src/buildCss.ts"),
    bundlePath,
  ]);
  return await Bun.file(bundlePath).text();
}

/**
 * Downloads a browser of Playwright, unless this computer already has it. The arguments name the
 * browser, as for `playwright install`.
 */
export async function installBrowser(
  ...browser: readonly string[]
): Promise<void> {
  await run(process.execPath, [
    "x",
    "--bun",
    "--no-install",
    "playwright",
    "install",
    ...browser,
  ]);
}
