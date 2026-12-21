// The setup of the tools that drive a browser: "criticalCss.ts" and "uiScreenshots.ts".

import { VERSION } from "@hanabi-live/data";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, symlink } from "node:fs/promises";
import type { Socket } from "node:net";
import { createConnection, createServer } from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import type { Browser } from "playwright";
import { chromium, webkit } from "playwright";
import { ROOT } from "./serverRoot.ts";

// eslint-disable-next-line @typescript-eslint/strict-void-return -- promisify ignores the ChildProcess return value.
const run = promisify(execFile);

/** The name that production pages load the CSS bundle with. */
export const BUNDLE_FILENAME = `main.${VERSION}.min.css`;

/** The path that a page loads the stylesheet bundle from. */
export const BUNDLE_HREF = `/public/css/${BUNDLE_FILENAME}`;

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

/**
 * Bundles the stylesheets of a Git ref, with the bundler of that ref, into the directory that the
 * server serves `servedPath` from. Returns the text of the bundle.
 */
export async function buildRefBundle(
  ref: string,
  directory: string,
  servedPath: string,
): Promise<string> {
  const source = path.join(directory, "compare-source");
  await mkdir(source);
  // Refs before the switch to ES modules name the bundler "buildCss.mts".
  const { stdout: bundler } = await run(
    "git",
    [
      "ls-tree",
      "--name-only",
      ref,
      "--",
      "packages/scripts/src/buildCss.ts",
      "packages/scripts/src/buildCss.mts",
    ],
    { cwd: ROOT },
  );
  const bundlerPath = bundler.trim();
  // The bundler reads the stylesheets, and searches these directories for icon names. The bundler
  // can import other scripts from its directory. It hashes the images and fonts that the
  // stylesheets name.
  const paths = [
    "public/css",
    "public/img",
    "public/webfonts",
    path.dirname(bundlerPath),
    "packages/client/src",
    "packages/client-core/src",
    "packages/client-game/src",
    "packages/client-lobby/src",
    "public/standalone",
    "server/src",
    "server/templates",
  ];
  // An older ref lacks some of the directories, such as the client's packages before the split.
  const { stdout: pathsAtRef } = await run(
    "git",
    ["ls-tree", "--name-only", ref, "--", ...paths],
    { cwd: ROOT },
  );
  const archive = path.join(directory, "compare.tar");
  await run(
    "git",
    [
      "archive",
      "--output",
      archive,
      ref,
      "--",
      ...pathsAtRef.split("\n").filter((line) => line !== ""),
    ],
    { cwd: ROOT },
  );
  await run("tar", ["-xf", archive, "-C", source]);
  await symlink(
    path.join(ROOT, "node_modules"),
    path.join(source, "node_modules"),
  );
  // "bun install" copies the stylesheets and the font of Font Awesome into "public", where Git
  // ignores them. A ref from before then has its own copies.
  /* eslint-disable no-await-in-loop -- There are two files. */
  for (const file of ["public/css/lib", "public/webfonts/fa-solid-900.woff2"]) {
    const copy = path.join(source, file);
    if (existsSync(copy)) {
      continue;
    }
    await mkdir(path.dirname(copy), { recursive: true });
    await symlink(path.join(ROOT, file), copy);
  }
  /* eslint-enable no-await-in-loop */
  // The server serves the bundle's font, which the bundler writes next to it.
  const bundlePath = path.join(directory, servedPath.slice(1));
  await run(process.execPath, [path.join(source, bundlerPath), bundlePath]);
  return await Bun.file(bundlePath).text();
}

/**
 * Starts an HTTP proxy that sends every connection to the server, whatever host it names. WebKit
 * cannot map a domain to an address, as Chromium does with "--host-resolver-rules", so it reaches
 * the domain of the screenshots through this proxy. The browser opens a WebSocket with a CONNECT
 * request, and sends a plain request in full, which the server reads as it is.
 */
export async function startProxy(
  port: number,
): Promise<AsyncDisposable & { port: number }> {
  /** The open connections, which the proxy closes when it stops. Otherwise, it waits for them. */
  const sockets = new Set<Socket>();
  function track(socket: Socket) {
    sockets.add(socket);
    socket.on("close", () => {
      sockets.delete(socket);
    });
  }
  const proxy = createServer((client) => {
    track(client);
    client.once("data", (head) => {
      const server = createConnection(port, "127.0.0.1");
      track(server);
      server.on("error", () => {
        client.destroy();
      });
      client.on("error", () => {
        server.destroy();
      });
      if (head.toString("latin1").startsWith("CONNECT ")) {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      } else {
        server.write(head);
      }
      client.pipe(server).pipe(client);
    });
  });
  await new Promise<void>((resolve) => {
    proxy.listen(0, "127.0.0.1", resolve);
  });
  const address = proxy.address();
  if (address === null || typeof address === "string") {
    throw new TypeError("The proxy does not listen on a TCP port.");
  }
  return {
    port: address.port,
    [Symbol.asyncDispose]: async () => {
      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise((resolve) => {
        proxy.close(resolve);
      });
    },
  };
}

/**
 * Launches the browser that takes the screenshots, which resolves `domain` to the server. WebKit
 * reaches the server through the proxy at `proxyPort` (see `startProxy`).
 */
export async function launchBrowser(
  domain: string,
  proxyPort: number | undefined,
): Promise<Browser> {
  await installBrowser(
    ...(proxyPort === undefined ? ["--only-shell", "chromium"] : ["webkit"]),
  );
  return proxyPort === undefined
    ? await chromium.launch({
        args: ["--mute-audio", `--host-resolver-rules=MAP ${domain} 127.0.0.1`],
      })
    : await webkit.launch({
        proxy: {
          server: `http://127.0.0.1:${proxyPort}`,
        },
      });
}
