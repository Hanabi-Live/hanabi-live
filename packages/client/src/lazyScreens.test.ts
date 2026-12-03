// The game screens load only when a game first shows them: the classic screen ("oldUi"), which
// draws with Konva, through "classicScreen.ts", and the New UI's game screen through
// "LazyGameScreen.ts". Then each player downloads only the screen that they use. Code that both
// screens use goes outside of "oldUi" and "newUi/GameScreen.tsx".

import { expect, test } from "vitest";

/** A static import. The build puts a module that only dynamic imports load in a file of its own. */
const IMPORT_SPECIFIER = /(?:\bfrom|\bimport)\s*["'](?<specifier>[^"']+)["']/gu;

/** An import of types only, which the build removes. */
const TYPE_IMPORT = /^import type [^;]+;/gmu;

/** The client's packages, whose imports by package name lead to their "src" folder. */
const PACKAGE_PREFIX = /^@hanabi-live\/(?<name>client(?:-[a-z]+)?)\//u;

/** The modules that only a dynamic import may load, or the start of their paths. */
const LAZY_MODULES = [
  "client-game/src/oldUi/",
  "konva",
  "client-game/src/newUi/GameScreen.tsx",
] as const;

/** Resolves an import to a module's path from "packages", or returns the package that it names. */
function resolve(from: string, specifier: string): string {
  const packageName = PACKAGE_PREFIX.exec(specifier)?.groups?.["name"];
  if (packageName !== undefined) {
    return specifier.replace(PACKAGE_PREFIX, `${packageName}/src/`);
  }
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

/** The path of this file from "packages", which the paths of `import.meta.glob` start from. */
const THIS_FILE = "client/src/lazyScreens.test.ts";

/** The source of each module of the client's packages, by its path from "packages". */
const SOURCES = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>(
      [
        "./**/*.{ts,tsx}",
        "../../client-core/src/**/*.{ts,tsx}",
        "../../client-game/src/**/*.{ts,tsx}",
        "../../client-lobby/src/**/*.{ts,tsx}",
      ],
      {
        query: "?raw",
        import: "default",
        eager: true,
      },
    ),
  ).map(([path, source]) => [resolve(THIS_FILE, path), source]),
);

/** The import chain from the client's entry point to each module that it loads. */
function getImportChains(): ReadonlyMap<string, readonly string[]> {
  const entry = "client/src/main.ts";
  const chains = new Map<string, readonly string[]>([[entry, [entry]]]);
  let level = [entry];

  // Each level holds the modules that the level before it loads for the first time, so that each
  // chain is as short as it can be.
  while (level.length > 0) {
    const nextLevel: string[] = [];
    for (const path of level) {
      const source = (SOURCES[path] ?? "").replaceAll(TYPE_IMPORT, "");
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

test("the entry point does not load a game screen", () => {
  const chains = getImportChains();
  expect(chains.has("client-game/src/main.ts")).toBe(true);

  const lazyChains = [...chains]
    .filter(([path]) => LAZY_MODULES.some((lazy) => path.startsWith(lazy)))
    .map(([, chain]) => chain.join(" -> "));
  expect(lazyChains).toStrictEqual([]);
});
