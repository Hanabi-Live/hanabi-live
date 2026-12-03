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
 * of the client: `vite build --mode public-pages`. A classic script holds everything that it
 * imports, so each one is a separate build.
 */
const PUBLIC_PAGES_MODE = "public-pages";

function readVersion(code: string): string {
  const version = /VERSION = "(?<version>[^"]+)"/u.exec(code)?.groups?.[
    "version"
  ];
  if (version === undefined) {
    throw new Error(`Failed to parse the client version from: ${VERSION_PATH}`);
  }
  return version;
}

/** The name of the script that a build makes, or `undefined` for Vite's default. */
function entryFileName(command: string, mode: string): string | undefined {
  if (mode === PUBLIC_PAGES_MODE) {
    return "public-pages.min.js";
  }
  return command === "build"
    ? `main.${readVersion(readFileSync(VERSION_PATH, "utf8"))}.min.js`
    : undefined;
}

export default defineConfig(({ command, mode }) => ({
  plugins: [react(), tailwindcss()],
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
    // The client ships as a single bundle.
    chunkSizeWarningLimit: 3000,
    rolldownOptions: {
      input: path.join(
        import.meta.dirname,
        mode === PUBLIC_PAGES_MODE
          ? "../client-lobby/src/publicPages/index.tsx"
          : "src/main.ts",
      ),
      output: {
        // The server templates load the scripts as classic scripts.
        format: "iife",
        entryFileNames: entryFileName(command, mode),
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
    // The tests read the catalog's variants, which the game library does not have.
    setupFiles: [path.join(REPO_ROOT, "packages/game/test/catalog.ts")],
    // Vitest's default pool, "forks", does not start under Bun, which lacks "channel.unref":
    // https://github.com/oven-sh/bun/issues/33593
    pool: "threads",
    // With many threads, Bun gets so slow that tests time out. On a 24-core machine, 4 threads are
    // as fast as 8, and 16 fail.
    maxWorkers: 4,
    // Many tests import the client's modules, which is slow while the other suites and lint run.
    testTimeout: 30_000,
  },
}));
