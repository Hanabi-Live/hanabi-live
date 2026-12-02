// The New UI must not load the classic screen ("game/ui"), which draws with Konva. Then a player
// who uses the New UI does not need Konva, and the New UI can become its own package. Code that
// both screens use goes in "game", and the classic screen reacts to the store.

import { expect, test } from "vitest";

const IMPORT_SPECIFIER =
  /(?:\bfrom|\bimport\(?)\s*["'](?<specifier>[^"']+)["']/gu;

/** Resolves an import of a module to its path from "src", or returns the package that it names. */
function resolve(from: string, specifier: string): string {
  if (!specifier.startsWith(".")) {
    return specifier;
  }

  const parts = from.split("/").slice(0, -1);
  for (const part of specifier.split("/")) {
    if (part === "..") {
      parts.pop();
    } else if (part !== ".") {
      parts.push(part);
    }
  }
  return parts.join("/");
}

/** The path of this file from "src", which the paths of `import.meta.glob` start from. */
const THIS_FILE = "game/newUi/classicImports.test.ts";

/** The source of each module of the client, by its path from "src". */
const SOURCES = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>(["../../**/*.ts", "../../**/*.tsx"], {
      query: "?raw",
      import: "default",
      eager: true,
    }),
  ).map(([path, source]) => [resolve(THIS_FILE, path), source]),
);

/** The import chain from a New UI module to each module that it loads. */
function getImportChains(): ReadonlyMap<string, readonly string[]> {
  const chains = new Map<string, readonly string[]>();
  let level = Object.keys(SOURCES).filter(
    (path) => path.startsWith("game/newUi/") && !path.includes(".test."),
  );
  for (const path of level) {
    chains.set(path, [path]);
  }

  // Each level holds the modules that the level before it loads for the first time, so that each
  // chain is as short as it can be.
  while (level.length > 0) {
    const nextLevel: string[] = [];
    for (const path of level) {
      const source = SOURCES[path] ?? "";
      for (const match of source.matchAll(IMPORT_SPECIFIER)) {
        const imported = resolve(path, match.groups!["specifier"]!);
        if (chains.has(imported)) {
          continue;
        }
        chains.set(imported, [...chains.get(path)!, imported]);
        if (imported in SOURCES) {
          nextLevel.push(imported);
        }
      }
    }
    level = nextLevel;
  }

  return chains;
}

test("the New UI does not load the classic screen or Konva", () => {
  const classicChains = [...getImportChains()]
    .filter(([path]) => path.startsWith("game/ui/") || path === "konva")
    .map(([, chain]) => chain.join(" -> "));

  expect(classicChains).toStrictEqual([]);
});
