// Checks that each file that a comment names in quotes, such as "client/src/websocketInit.ts",
// exists. A comment names files to point the reader to the rest of the logic, and a moved file
// leaves the name stale. It exits with an error that lists the names that match no file. A name
// that starts with "./" or "../" resolves from the comment's directory. Any other name matches a
// tracked file with that path, or whose path ends with "/" and the name. Thus "main.ts" and
// "client/src/main.ts" both match "packages/client/src/main.ts".

import { $ } from "bun";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");

/** The files whose comments are checked, by the way that their comments start. */
const LINE_COMMENT_STARTS: ReadonlyMap<string, readonly string[]> = new Map([
  [".css", []],
  [".js", ["//"]],
  [".mjs", ["//"]],
  [".rs", ["//"]],
  [".sh", ["#"]],
  [".sql", ["--"]],
  [".toml", ["#"]],
  [".ts", ["//"]],
  [".tsx", ["//"]],
  [".yaml", ["#"]],
  [".yml", ["#"]],
]);

/** The extensions of the file names that the check looks for in comments. */
const NAMED_EXTENSIONS = [
  "css",
  "html",
  "js",
  "json",
  "md",
  "mjs",
  "rs",
  "sh",
  "sql",
  "toml",
  "ts",
  "tsx",
  "yml",
] as const;

/** A file name in double quotes or backticks, such as "oldUi/HanabiUi.ts". */
const QUOTED_FILE_NAME = new RegExp(
  `["\`](?<name>(?:\\.{1,2}/)*[\\w@][\\w\\-.@]*(?:/[\\w\\-.@]+)*\\.(?:${NAMED_EXTENSIONS.join("|")}))["\`]`,
  "gu",
);

/** Names of files that a build or a test writes, and examples of file names. */
const IGNORED_NAMES: ReadonlySet<string> = new Set([
  "017_add_column.sql",
  "index.html",
  "main.abc.classic-x1.min.js",
  "main.abc.min.css",
  "main.abc.min.js",
  "rustfmt.toml",
  "version.js",
]);

const gitFileList = await $`git ls-files`.cwd(REPO_ROOT).text();
const trackedFiles = gitFileList.split("\n").filter((file) => file !== "");

/** Each suffix of a tracked path that starts after a "/", and the path itself. */
const trackedSuffixes = new Set<string>();
for (const file of trackedFiles) {
  trackedSuffixes.add(file);
  let index = file.indexOf("/");
  while (index !== -1) {
    trackedSuffixes.add(file.slice(index + 1));
    index = file.indexOf("/", index + 1);
  }
}

const errors: string[] = [];

for (const file of trackedFiles) {
  const lineCommentStarts = LINE_COMMENT_STARTS.get(path.extname(file));
  if (lineCommentStarts === undefined || file.includes("/generated/")) {
    continue;
  }

  const absolutePath = path.join(REPO_ROOT, file);
  if (!existsSync(absolutePath)) {
    // A deleted file that is not yet staged.
    continue;
  }

  const text = readFileSync(absolutePath, "utf8");
  for (const [lineIndex, comment] of getComments(
    text,
    lineCommentStarts,
  ).entries()) {
    if (comment === undefined) {
      continue;
    }
    for (const match of comment.matchAll(QUOTED_FILE_NAME)) {
      const name = match.groups?.["name"];
      if (name === undefined || IGNORED_NAMES.has(name)) {
        continue;
      }
      if (!fileExists(file, name)) {
        errors.push(`${file}:${lineIndex + 1}: "${name}"`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error(
    `Comments name files that do not exist. Correct each name, or remove it:\n${errors.join("\n")}`,
  );
  process.exit(1);
}

/**
 * Returns the comment text of each line, or undefined for a line without a comment. Block comments
 * ("/*") count in every file type. A comment start inside a string is not told apart, so the rest
 * of such a line counts as a comment.
 */
function getComments(
  text: string,
  lineCommentStarts: readonly string[],
): ReadonlyArray<string | undefined> {
  const comments: Array<string | undefined> = [];
  let inBlockComment = false;
  for (const line of text.split("\n")) {
    if (inBlockComment) {
      const end = line.indexOf("*/");
      if (end === -1) {
        comments.push(line);
      } else {
        comments.push(line.slice(0, end));
        inBlockComment = false;
      }
      continue;
    }

    const blockStart = findCommentStart(line, "/*");
    const lineStarts = lineCommentStarts
      .map((start) => findCommentStart(line, start))
      .filter((index) => index !== -1);
    const lineStart = lineStarts.length > 0 ? Math.min(...lineStarts) : -1;

    if (blockStart !== -1 && (lineStart === -1 || blockStart < lineStart)) {
      const rest = line.slice(blockStart + 2);
      const end = rest.indexOf("*/");
      if (end === -1) {
        comments.push(rest);
        inBlockComment = true;
      } else {
        comments.push(rest.slice(0, end));
      }
    } else if (lineStart === -1) {
      comments.push(undefined);
    } else {
      comments.push(line.slice(lineStart));
    }
  }
  return comments;
}

/**
 * Returns the index where a comment starts, or -1. A start counts only at the start of the line or
 * after a space, so that "#" in "a#b", "//" in a URL, and "/*" in a glob do not count.
 */
function findCommentStart(line: string, start: string): number {
  let index = line.indexOf(start);
  while (index !== -1) {
    if (index === 0 || /\s/u.test(line[index - 1] ?? "")) {
      return index;
    }
    index = line.indexOf(start, index + 1);
  }
  return -1;
}

function fileExists(commentFile: string, name: string): boolean {
  return name.startsWith("./") || name.startsWith("../")
    ? existsSync(path.join(REPO_ROOT, path.dirname(commentFile), name))
    : trackedSuffixes.has(name);
}
