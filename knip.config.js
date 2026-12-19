// This is the configuration file for Knip:
// https://knip.dev/overview/configuration

// @ts-check

// The "check-knip" script runs Knip twice. The second run is in production mode, which leaves out
// the tests: https://knip.dev/features/production-mode
// Thus, it reports an export that only a test uses, which the first run cannot see. In the list of
// entry files below, an exclamation mark at the end of a name marks a file of the site. The other
// entry files are tests and tools.
const PRODUCTION = process.argv.includes("--production");

/** @type {import("knip").KnipConfig} */
const config = {
  // A file can export a part of itself so that a test can reach it. Such an export is used in its
  // own file, so the production run does not report it. The first run still reports an export that
  // nothing imports.
  ignoreExportsUsedInFile: PRODUCTION,

  eslint: {},
  prettier: {},

  workspaces: {
    ".": {
      ignore: [
        "misc/file.ts", // An intentionally empty file for the root "tsconfig.json".
      ],
    },
    "packages/client": {
      // The standalone pages are built with esbuild from shell scripts. Knip finds the client's
      // Vite entry point.
      entry: ["src/standalone/*.tsx!", "src/**/*.test.ts"],
    },
    "packages/client-core": {
      entry: ["src/**/*.test.ts"],
    },
    "packages/client-game": {
      entry: ["src/**/*.test.ts"],
      ignore: [
        "test_data/hanabLiveStateToCurrentRepoState.js", // Pasted into the browser console.
      ],
    },
    "packages/client-lobby": {
      // The client builds the public pages with "vite build --mode public-pages".
      entry: ["src/publicPages/index.tsx!", "src/**/*.test.ts"],
    },
    "packages/data": {
      // Every user of this package is in this repository, so an export of its entry file that
      // nothing imports is dead.
      includeEntryExports: true,
      ignore: [
        "src/generated/**", // The generator exports every schema.
        "src/version.d.ts", // The types of the generated "version.js".
      ],
    },
    "packages/scripts": {
      entry: [
        "src/buildCss.ts", // Run from shell scripts.
        "src/compressAssets.ts", // Run from shell scripts.
        "src/checkUnusedCss.ts", // Run from shell scripts.
      ],
    },
    "packages/game": {
      entry: ["src/**/*.test.ts"],
    },
    "packages/testing": {
      entry: [
        "src/**/*.test.ts",
        "src/criticalCss.ts", // Run by "runTests.ts".
        "src/uiScreenshots.ts", // Run by "runTests.ts".
      ],
    },
  },

  ignoreDependencies: [
    "complete-cli", // Used in "scripts/lint/check-templates.sh".
    "complete-lint", // This is a linting meta-package.
    "complete-tsconfig", // Provided by "complete-lint".
    "eslint", // Provided by "complete-lint".
    "eslint-config-complete", // Provided by "complete-lint".
    "prettier-plugin-organize-imports", // Provided by "complete-lint".
    "prettier-plugin-packagejson", // Provided by "complete-lint".
  ],
};

export default config;
