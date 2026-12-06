import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const VERSION_PATH = path.join(REPO_ROOT, "packages/data/src/version.js");

/** The port that "server/templates/vite-dev.html" loads the development client from. */
const DEV_SERVER_PORT = 5173;

/**
 * The mode that builds the script of the server's public pages, such as a player's history, instead
 * of the client: `vite build --mode public-pages`. The public pages load it as a classic script,
 * which holds everything that it imports, so it is a separate build.
 */
const PUBLIC_PAGES_MODE = "public-pages";

/** The plugin of "@tailwindcss/vite" that makes the CSS during a build. */
const TAILWIND_BUILD_PLUGIN = "@tailwindcss/vite:generate:build";

function readVersion(code: string): string {
  const version = /VERSION = "(?<version>[^"]+)"/u.exec(code)?.groups?.[
    "version"
  ];
  if (version === undefined) {
    throw new Error(`Failed to parse the client version from: ${VERSION_PATH}`);
  }
  return version;
}

/**
 * The format and names of the files that a build makes. The page loads the client's main module,
 * which loads the other files when it needs them, such as the classic game screen. Each name has
 * the client's version, so browsers keep the files for good (see "server/src/public_http/mod.rs").
 */
function outputOptions(command: string, mode: string) {
  if (mode === PUBLIC_PAGES_MODE) {
    return {
      format: "iife",
      entryFileNames: "public-pages.min.js",
    } as const;
  }
  if (command !== "build") {
    return {};
  }

  const version = readVersion(readFileSync(VERSION_PATH, "utf8"));
  return {
    format: "es",
    entryFileNames: `main.${version}.min.js`,
    chunkFileNames: `main.${version}.[name]-[hash].min.js`,
  } as const;
}

/**
 * The packages of the client's code outside of Vite's root. Vite watches each of their files alone,
 * and stops when Git replaces the file, so later changes would not reach the page. Watching their
 * folders sees the new file. Remove this when Vite fixes the bug:
 * https://github.com/vitejs/vite/issues/23917
 */
const CLIENT_SOURCE_PACKAGES = [
  "client-core",
  "client-game",
  "client-lobby",
  "data",
  "game",
] as const;

export default defineConfig(({ command, mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "watch-client-source-packages",
      configureServer(server) {
        server.watcher.add(
          CLIENT_SOURCE_PACKAGES.map((name) =>
            path.join(REPO_ROOT, "packages", name, "src"),
          ),
        );
      },
    },
  ],
  publicDir: false,
  resolve: {
    alias: {
      "@hanabi-live/client-core": path.join(
        REPO_ROOT,
        "packages/client-core/src",
      ),
      "@hanabi-live/client-game": path.join(
        REPO_ROOT,
        "packages/client-game/src",
      ),
      "@hanabi-live/client-lobby": path.join(
        REPO_ROOT,
        "packages/client-lobby/src",
      ),
      "@hanabi-live/data": path.join(REPO_ROOT, "packages/data/src/index.ts"),
      // Before "@hanabi-live/game", which would otherwise take its subpath.
      "@hanabi-live/game/testing": path.join(
        REPO_ROOT,
        "packages/game/src/testing.ts",
      ),
      "@hanabi-live/game": path.join(REPO_ROOT, "packages/game/src/index.ts"),
    },
  },
  build: {
    outDir: path.join(REPO_ROOT, "public/js/bundles"),
    // The directory also holds the other bundles and version metadata.
    emptyOutDir: false,
    sourcemap: true,
    modulePreload: false,
    chunkSizeWarningLimit: 3000,
    rolldownOptions: {
      input: path.join(
        import.meta.dirname,
        mode === PUBLIC_PAGES_MODE
          ? "../client-lobby/src/publicPages/index.tsx"
          : "src/main.ts",
      ),
      output: outputOptions(command, mode),
      onLog(level, log, defaultHandler) {
        // "@tailwindcss/vite" 4.3.5 returns no source map for the CSS that it makes, unless the
        // deprecated "css.devSourcemap" option is on. The build writes no CSS source maps, so the
        // warning is noise. Other plugins still report this warning. This filter is temporary.
        // Tailwind fixed the bug in
        // https://github.com/tailwindlabs/tailwindcss/pull/20623, but no release has the fix yet.
        // TODO: Remove this filter and "TAILWIND_BUILD_PLUGIN" when a release after 4.3.5 has the
        // fix: https://github.com/Hanabi-Live/hanabi-live/issues/3535
        if (
          log.code === "SOURCEMAP_BROKEN"
          && log.plugin === TAILWIND_BUILD_PLUGIN
        ) {
          return;
        }
        defaultHandler(level, log);
      },
    },
  },
  server: {
    port: DEV_SERVER_PORT,
    strictPort: true,
    // The game server serves the page, so the client modules must point back to this server.
    origin: `http://localhost:${DEV_SERVER_PORT}`,
  },
  test: {
    // One run covers the app and the packages that it puts together.
    include: [
      "src/**/*.test.{ts,tsx}",
      "../client-core/src/**/*.test.{ts,tsx}",
      "../client-game/src/**/*.test.{ts,tsx}",
      "../client-lobby/src/**/*.test.{ts,tsx}",
    ],
    // The tests read the variants that the engine builds for them, since the game library has none.
    setupFiles: [path.join(REPO_ROOT, "packages/game/test/testVariants.ts")],
    // Vitest's default pool, "forks", does not start under Bun, which lacks "channel.unref":
    // https://github.com/oven-sh/bun/issues/33593
    // TODO: Use the default pool when a Bun release fixes the bug:
    // https://github.com/Hanabi-Live/hanabi-live/issues/3536
    pool: "threads",
    // With many threads, Bun gets so slow that tests time out. On a 24-core machine, 4 threads are
    // as fast as 8, and 16 fail.
    maxWorkers: 4,
    // Many tests import the client's modules, which is slow while the other suites and lint run.
    testTimeout: 30_000,
  },
}));
