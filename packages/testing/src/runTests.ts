/**
 * Runs the repository's test suites. The integration suites need PostgreSQL, so this starts a
 * disposable server unless `HANABI_TEST_DATABASE_URL` already names one (as in CI), instead of
 * letting those suites skip.
 */

import type { ChildProcess } from "node:child_process";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { access, mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import postgres from "postgres";
import { parseOptions } from "./uiScreenshotsOptions.ts";

const ROOT = path.resolve(import.meta.dirname, "../../..");
// eslint-disable-next-line @typescript-eslint/strict-void-return -- promisify ignores the ChildProcess return value.
const run = promisify(execFile);

// The client's tests run with Vitest from the root "test" script.
const TEST_DIRECTORIES = ["packages/game/src", "packages/testing/src"] as const;

/** Adds the variants that the engine builds for the tests before each test file. */
const VARIANTS_SETUP = "packages/game/test/testVariants.ts";

/**
 * The connections that the disposable PostgreSQL server accepts. Rust runs one test per core, and
 * each database test opens several pools, so the default of 100 runs out on machines with many
 * cores.
 */
const POSTGRES_MAX_CONNECTIONS = 1000;

const MISSING_POSTGRES =
  'The integration tests need PostgreSQL. Put the PostgreSQL server programs ("initdb" and "postgres") on your PATH, or set HANABI_TEST_DATABASE_URL to a disposable local server.';

async function isExecutable(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

function pathDirectories(): readonly string[] {
  return (process.env["PATH"] ?? "")
    .split(path.delimiter)
    .filter((directory) => directory !== "");
}

/** Finds the directory holding "initdb" and "postgres". */
async function postgresDirectory(): Promise<string> {
  const candidates = [...pathDirectories()];
  try {
    const { stdout } = await run("pg_config", ["--bindir"]);
    candidates.push(stdout.trim());
  } catch {
    // "pg_config" is optional.
  }

  // Debian and Ubuntu keep the server programs off the PATH.
  try {
    const versions = await readdir("/usr/lib/postgresql");
    versions.sort((a, b) => Number(b) - Number(a));
    candidates.push(
      ...versions.map((version) =>
        path.join("/usr/lib/postgresql", version, "bin"),
      ),
    );
  } catch {
    // This layout is optional.
  }

  for (const directory of candidates) {
    // eslint-disable-next-line no-await-in-loop -- Check the candidates in order of preference.
    const found = await Promise.all(
      ["initdb", "postgres"].map(
        async (program) => await isExecutable(path.join(directory, program)),
      ),
    );
    if (found.every(Boolean)) {
      return directory;
    }
  }

  throw new Error(MISSING_POSTGRES);
}

async function freePort(): Promise<number> {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const address = listener.address();
  listener.close();
  await once(listener, "close");
  if (address === null || typeof address === "string") {
    throw new Error("Failed to reserve a port for PostgreSQL.");
  }
  return address.port;
}

interface DisposablePostgres {
  readonly url: string;
  readonly stop: () => Promise<void>;
}

async function startPostgres(): Promise<DisposablePostgres> {
  const binaries = await postgresDirectory();
  const directory = await mkdtemp(path.join(tmpdir(), "hanabi-postgres-"));
  const data = path.join(directory, "data");
  let child: ChildProcess | undefined;

  async function stop() {
    if (
      child !== undefined
      && child.exitCode === null
      && child.signalCode === null
    ) {
      const closed = once(child, "close");
      // SIGINT is PostgreSQL's fast shutdown.
      child.kill("SIGINT");
      await closed;
    }
    await rm(directory, {
      recursive: true,
      force: true,
    });
  }

  try {
    await run(
      path.join(binaries, "initdb"),
      ["-D", data, "--username", "postgres", "--auth", "trust", "--no-sync"],
      { timeout: 60_000 },
    );
    const port = await freePort();
    child = spawn(
      path.join(binaries, "postgres"),
      [
        "-D",
        data,
        "-p",
        String(port),
        "-c",
        "listen_addresses=127.0.0.1",
        "-c",
        "unix_socket_directories=",
        "-c",
        "fsync=off",
        "-c",
        `max_connections=${POSTGRES_MAX_CONNECTIONS}`,
      ],
      // On macOS, PostgreSQL stops at startup ("postmaster became multithreaded during startup")
      // unless it has a valid locale. Turborepo does not pass the shell's locale to the tests, so
      // the server gets the C locale, which every system has.
      {
        env: {
          ...process.env,
          LC_ALL: "C",
        },
        stdio: "ignore",
      },
    );
    await once(child, "spawn");

    const url = `postgres://postgres@127.0.0.1:${port}/postgres?sslmode=disable`;
    const deadline = performance.now() + 30_000;
    /* eslint-disable no-await-in-loop -- Poll only this owned child's readiness. */
    for (;;) {
      if (child.exitCode !== null) {
        throw new Error("PostgreSQL exited before accepting connections.");
      }
      {
        await using sql = postgres(url, {
          max: 1,
          connect_timeout: 1,
          onnotice: () => undefined,
        });
        try {
          await sql`SELECT 1`;
          break;
        } catch (error) {
          if (performance.now() >= deadline) {
            throw new Error("PostgreSQL did not accept connections.", {
              cause: error,
            });
          }
        }
      }
      await delay(100);
    }
    /* eslint-enable no-await-in-loop */

    return {
      url,
      stop,
    };
  } catch (error) {
    await stop();
    throw error;
  }
}

async function buildServer() {
  const started = performance.now();
  // The server rejects clients from another revision, so pair the tests' client version with the
  // revision the server is built from.
  await run("bash", [path.join(ROOT, "scripts/dev/set-version.sh")]);
  // A debug build reuses most of what "cargo test" compiles. The catalog test compares the variants
  // that the rules derive with the game library's, and the engine test compares the games that they
  // play.
  await run(
    "cargo",
    [
      "build",
      "--locked",
      "--package",
      "hanabi-live",
      "--bin",
      "hanabi-live",
      "--package",
      "hanabi-engine",
      "--example",
      "catalog",
      "--example",
      "games",
    ],
    {
      cwd: path.join(ROOT, "server"),
      timeout: 300_000,
      maxBuffer: 2 * 1024 * 1024,
    },
  );
  console.info(
    `Process server built in ${((performance.now() - started) / 1000).toFixed(1)}s`,
  );
}

/** Runs a command with its output shown, and returns its exit code. */
async function runInherited(
  command: string,
  args: readonly string[],
  options: { readonly cwd: string; readonly env: NodeJS.ProcessEnv },
): Promise<number> {
  const child = spawn(command, args, {
    ...options,
    stdio: "inherit",
  });
  const [code, signal] = (await once(child, "close")) as [
    // eslint-disable-next-line unicorn/no-null -- Node sends `null` for the value that is missing.
    number | null,
    // eslint-disable-next-line unicorn/no-null -- Node sends `null` for the value that is missing.
    NodeJS.Signals | null,
  ];
  return code ?? (signal === null ? 1 : 128);
}

/**
 * The suites this runner can run. Turborepo caches each one separately, except "ui-screenshots",
 * which is not a test.
 */
const SUITES = [
  "rust",
  "bun",
  "critical-css",
  "ui-layout",
  "ui-screenshots",
] as const;

/**
 * The "ui-screenshots" options of the "ui-layout" suite: New UI games, where "ui-screenshots"
 * checks that the hands, the play stacks, and the discard pile line up at the top in the wide
 * layout, that the bar along the bottom keeps one row, and that no element sticks out of its box.
 * The games have two and five players, one is a replay, and one is a shared replay, which has the
 * most controls. The smallest width (360px) has the least room.
 *
 * The suite also runs the states that move between the lobby and a table ("pregame-spectator" and
 * "new-ui-shadowing"). "ui-screenshots" fails when a page throws an error, so they fail when one of
 * these moves breaks.
 */
const UI_LAYOUT_ARGS = [
  "--reason",
  "The test-ui-layout suite checks the New UI game screens and the moves between the lobby and a table.",
  "--state",
  "pregame-spectator",
  "--state",
  "new-ui-shadowing",
  "--state",
  "new-ui-game",
  "--state",
  "new-ui-five-players",
  "--state",
  "new-ui-replay",
  "--state",
  "new-ui-shared-replay",
  "--width",
  "1920",
  "--width",
  "1600",
  "--width",
  "1200",
  "--width",
  "360",
] as const;
type Suite = (typeof SUITES)[number];

function isSuite(value: string | undefined): value is Suite {
  return SUITES.includes(value as Suite);
}

async function runSuite(
  suite: Suite,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): Promise<number> {
  switch (suite) {
    case "rust": {
      return await runInherited(
        "cargo",
        ["test", "--locked", "--workspace", ...args],
        {
          cwd: path.join(ROOT, "server"),
          env,
        },
      );
    }

    case "bun": {
      await buildServer();
      return await runInherited(
        process.execPath,
        [
          "test",
          "--parallel=4",
          "--isolate",
          // The tests read the variants that the engine builds for them, since the game library has
          // none.
          `--preload=./${VARIANTS_SETUP}`,
          ...TEST_DIRECTORIES,
          ...args,
        ],
        {
          cwd: ROOT,
          env,
        },
      );
    }

    case "critical-css": {
      await buildServer();
      return await runInherited(
        process.execPath,
        ["packages/testing/src/criticalCss.ts", ...args],
        {
          cwd: ROOT,
          env,
        },
      );
    }

    case "ui-layout":
    case "ui-screenshots": {
      const screenshotArgs = suite === "ui-layout" ? UI_LAYOUT_ARGS : args;
      // A wrong option fails here, before the slow builds.
      parseOptions(screenshotArgs);
      await buildServer();
      // The pages load the client, which must be from the same revision as the server. A
      // development build keeps the warnings of React and React-Redux, which fail the run.
      const code = await runInherited(
        "bash",
        [path.join(ROOT, "scripts/dev/build-client.sh")],
        {
          cwd: ROOT,
          env: {
            ...env,
            NODE_ENV: "development",
          },
        },
      );
      if (code !== 0) {
        return code;
      }
      return await runInherited(
        process.execPath,
        ["packages/testing/src/uiScreenshots.ts", ...screenshotArgs],
        {
          cwd: ROOT,
          env,
        },
      );
    }
  }
}

async function main(): Promise<number> {
  const [suite, ...args] = process.argv.slice(2);
  if (!isSuite(suite)) {
    throw new Error(`The first argument must be one of: ${SUITES.join(", ")}`);
  }
  let database: DisposablePostgres | undefined;
  let url = process.env["HANABI_TEST_DATABASE_URL"];
  if (url === undefined) {
    database = await startPostgres();
    ({ url } = database);
  }

  try {
    return await runSuite(suite, args, {
      ...process.env,
      HANABI_TEST_DATABASE_URL: url,
    });
  } finally {
    await database?.stop();
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error("Failed to run the tests:", error);
  process.exitCode = 1;
}
