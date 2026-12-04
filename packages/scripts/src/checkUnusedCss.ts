// Checks that each selector in the site's stylesheets names only classes that appear somewhere in
// the client code, the server templates, or the server code. It exits with an error that lists the
// unused selectors. A name that the code builds at runtime, such as `game-cursor-${type}`, or that
// a library adds, is not in the code as written, so it goes in the safelist below.

import path from "node:path";
import { PurgeCSS } from "purgecss";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const CSS_DIR = path.join(REPO_ROOT, "public", "css");

const CONTENT: readonly string[] = [
  "packages/client*/src/**/*.{ts,tsx}",
  "server/templates/**/*.html",
  "server/src/**/*.rs",
].map((glob) => path.join(REPO_ROOT, glob));

/** The Font Awesome stylesheets in "lib" are not the site's own, so they are not checked. */
const STYLESHEETS: readonly string[] = [
  "defaults.css",
  "app/*.css",
  "overrides.css",
].map((glob) => path.join(CSS_DIR, glob));

const SAFELIST = {
  standard: [
    // "client-game/src/oldUi/cursor.ts" builds these names from the cursor type.
    /^game-cursor-/u,
    // Konva gives this class to the element that holds its canvases.
    "konvajs-content",
  ],
  greedy: [
    // The code sets data attributes through `dataset`, which does not write their names, such as
    // `dataset["side"]` for "data-side".
    /^data-/u,
  ],
} as const;

const results = await new PurgeCSS().purge({
  content: [...CONTENT],
  css: [...STYLESHEETS],
  rejected: true,
  safelist: {
    standard: [...SAFELIST.standard],
    greedy: [...SAFELIST.greedy],
  },
});

let numUnused = 0;
for (const result of results) {
  const rejected = result.rejected ?? [];
  if (rejected.length === 0) {
    continue;
  }

  const file = path.relative(REPO_ROOT, result.file ?? "");
  for (const selector of rejected) {
    console.error(`${file}: ${selector.replaceAll(/\s+/gu, " ")}`);
  }
  numUnused += rejected.length;
}

if (numUnused > 0) {
  const selectors = numUnused === 1 ? "selector" : "selectors";
  const them = numUnused === 1 ? "it" : "them";
  console.error(
    `Error: No code uses the ${numUnused} ${selectors} above. Delete ${them}, or add a name that the code builds at runtime to the safelist in "packages/scripts/src/checkUnusedCss.ts".`,
  );
  process.exit(1);
}
