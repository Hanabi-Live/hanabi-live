// Checks that each selector in the site's stylesheets names only classes that appear somewhere in
// the client code, the server templates, or the server code. It exits with an error that lists the
// unused selectors. A name that the code builds at runtime, such as `game-cursor-${type}`, or that
// a library adds, is not in the code as written, so it goes in the safelist below.

// PurgeCSS normally takes every word of a file as a name that the file uses. Then a word in a
// comment, such as "horizontal", keeps a dead ".horizontal" rule. Thus, the extractors below take
// only the words of string literals and of HTML attribute values, and the names of tags.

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

/** The characters that a class name, an ID, or a tag name can contain. */
const NAME_PATTERN = /[\w-]+/gu;

/** The name of an HTML or JSX tag, such as "div" in `<div` or `</div>`. */
const TAG_PATTERN = /<\/?(?<tag>[a-z][\w-]*)/giu;

/**
 * A comment or a string literal of TypeScript or Rust code. A single-quoted or double-quoted string
 * ends at the end of its line, so an apostrophe in JSX text, such as "Don't", or a Rust lifetime,
 * such as `'a`, hides at most the rest of its line.
 */
const COMMENT_OR_STRING_PATTERN =
  /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^\n"\\])*"|'(?:\\.|[^\n'\\])*'|`(?:\\[\s\S]|[^\\`])*`/gu;

/** The quoted attribute values of an HTML template. */
const ATTRIBUTE_VALUE_PATTERN = /"[^"]*"|'[^']*'/gu;

function getNames(texts: readonly string[]): readonly string[] {
  return texts.flatMap((text) => text.match(NAME_PATTERN) ?? []);
}

function getTags(text: string): readonly string[] {
  return [...text.matchAll(TAG_PATTERN)].flatMap(
    (match) => match.groups?.["tag"] ?? [],
  );
}

/** Returns the words of the string literals of code, and the names of its JSX tags. */
function extractFromCode(content: string): readonly string[] {
  const strings: string[] = [];
  const code = content.replaceAll(COMMENT_OR_STRING_PATTERN, (match) => {
    if (!match.startsWith("/")) {
      strings.push(match);
    }
    return " ";
  });
  return [...getNames(strings), ...getTags(code)];
}

/** Returns the words of the attribute values of an HTML template, and the names of its tags. */
function extractFromHtml(content: string): readonly string[] {
  const html = content.replaceAll(/<!--[\s\S]*?-->/gu, "");
  const values = [...html.matchAll(ATTRIBUTE_VALUE_PATTERN)].map(
    ([value]) => value,
  );
  return [...getNames(values), ...getTags(html)];
}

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
  extractors: [
    {
      extractor: (content) => [...extractFromCode(content)],
      extensions: ["ts", "tsx", "rs"],
    },
    {
      extractor: (content) => [...extractFromHtml(content)],
      extensions: ["html"],
    },
  ],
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
