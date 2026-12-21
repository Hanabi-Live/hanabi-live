// Checks the rules of the site's stylesheets, and exits with an error that lists what breaks them.
// Each selector names only classes that appear somewhere in the client code, the server templates,
// or the server code. A name that the code builds at runtime, such as `game-cursor-${type}`, or
// that a library adds, is not in the code as written, so it goes in the safelist below.

// PurgeCSS normally takes every word of a file as a name that the file uses. Then a word in a
// comment, such as "horizontal", keeps a dead ".horizontal" rule. Thus, the extractors below take
// only the words of string literals and of HTML attribute values, and the names of tags.

import { readFileSync } from "node:fs";
import path from "node:path";
import { PurgeCSS } from "purgecss";
import { CODE_DIRECTORIES, CODE_FILES, STYLESHEETS } from "./cssSources.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const CSS_DIR = path.join(REPO_ROOT, "public", "css");
const TOKENS = path.join(CSS_DIR, "tokens.css");
const TAILWIND = path.join(REPO_ROOT, "packages/client-core/src/tailwind.css");

const CONTENT: readonly string[] = CODE_DIRECTORIES.map((directory) =>
  path.join(REPO_ROOT, directory, CODE_FILES),
);

const STYLESHEET_FILES: readonly string[] = STYLESHEETS.flatMap((glob) =>
  [...new Bun.Glob(glob).scanSync({ cwd: CSS_DIR })]
    .toSorted()
    .map((file) => path.join(CSS_DIR, file)),
);

/** The media query features whose values must be breakpoints that "tokens.css" lists. */
const BREAKPOINT_DIMENSIONS = ["max-width", "max-height"] as const;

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

interface Line {
  readonly file: string;
  readonly number: number;
  readonly text: string;
}

function readLines(file: string): readonly Line[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .map((text, index) => ({
      file: path.relative(REPO_ROOT, file),
      number: index + 1,
      text,
    }));
}

const errors: string[] = [];

/** Prints the lines that match the pattern, and fails with the message if there are any. */
function checkLines(lines: readonly Line[], pattern: RegExp, message: string) {
  const matches = lines.filter((line) => pattern.test(line.text));
  for (const line of matches) {
    console.error(`${line.file}:${line.number}:${line.text}`);
  }
  if (matches.length > 0) {
    errors.push(message);
  }
}

const stylesheetLines = STYLESHEET_FILES.flatMap(readLines);
const tokenLines = readLines(TOKENS);

// The dark theme only changes the values of the variables in "tokens.css", so that each rule has
// one set of colors for both themes.
checkLines(
  stylesheetLines,
  /data-theme/u,
  'Error: Set dark theme colors as variables in "public/css/tokens.css", instead of in a rule for "[data-theme]".',
);

// Media queries, including the Tailwind variants of the React components, use only the breakpoints
// that "tokens.css" lists.
const queryLines = [...stylesheetLines, ...readLines(TAILWIND)];
for (const dimension of BREAKPOINT_DIMENSIONS) {
  const allowed = new Set(
    tokenLines
      .filter((line) => line.text.trimStart().startsWith(`"${dimension}":`))
      .flatMap((line) => line.text.match(/(?<!\d)\d+px/gu) ?? []),
  );
  if (allowed.size === 0) {
    errors.push(
      `Error: "public/css/tokens.css" does not list the "${dimension}" breakpoints.`,
    );
    continue;
  }
  const query = new RegExp(String.raw`\(${dimension}: (?<value>\d+px)\)`, "gu");
  const values = new Set(
    queryLines.flatMap((line) =>
      [...line.text.matchAll(query)].flatMap(
        (match) => match.groups?.["value"] ?? [],
      ),
    ),
  );
  for (const value of [...values].toSorted()) {
    if (!allowed.has(value)) {
      errors.push(
        `Error: A media query uses "${dimension}: ${value}", which is not a breakpoint in "public/css/tokens.css".`,
      );
    }
  }
}

// Class and ID names use kebab case, such as ".icon-label". Prettier puts each selector on its own
// line, which ends with "{" or ",", so only those lines are checked.
checkLines(
  [...tokenLines, ...stylesheetLines].filter((line) =>
    /[,{]\s*$/u.test(line.text),
  ),
  /[#.][\w-]*[A-Z_]/u,
  'Error: Use kebab case for class and ID names, such as ".icon-label".',
);

// Pseudo-elements use two colons, such as "::before", so that they look different from
// pseudo-classes.
checkLines(
  stylesheetLines,
  /(?:^|[^:]):(?:after|before|first-letter|first-line)\b/u,
  'Error: Write pseudo-elements with two colons, such as "::before".',
);

// Every selector names only classes that the code uses.
const results = await new PurgeCSS().purge({
  content: [...CONTENT],
  css: [...STYLESHEET_FILES],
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
  errors.push(
    `Error: No code uses the ${numUnused} ${selectors} above. Delete ${them}, or add a name that the code builds at runtime to the safelist in "packages/scripts/src/checkCss.ts".`,
  );
}

if (errors.length > 0) {
  for (const error of errors) {
    console.error(error);
  }
  process.exit(1);
}
