// The compiled server in a directory of its own, with its own database. The tests and the tools
// that take the critical CSS and the screenshots run it.

import { VERSION } from "@hanabi-live/data";
import { assertDefined } from "complete-common";
import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type postgres from "postgres";
import { evaluationDatabase } from "./database.ts";

export const ROOT = path.resolve(import.meta.dirname, "../../..");

/** The key that the test server signs session cookies with. */
export const SESSION_SECRET = "synthetic-process-smoke-secret-".repeat(8);

/** The number of characters at the end of a server's output that `startProcess` keeps. */
const OUTPUT_LIMIT = 32_768;

interface ProcessState {
  child: ChildProcess;
  ready: Promise<string>;
  output: () => string;

  /** The address of the server's localhost operations, once it is ready. */
  operationsAddress: () => string;
  nextReady: () => Promise<string>;
}

export async function bounded<T>(
  promise: Promise<T>,
  description: string,
  milliseconds = 10_000,
): Promise<T> {
  const timeout = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    timeout.reject(new Error(`Timed out: ${description}`));
  }, milliseconds);
  try {
    return await Promise.race([promise, timeout.promise]);
  } finally {
    clearTimeout(timer);
  }
}

export async function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  const closed = once(child, "close");
  child.kill("SIGTERM");
  const timer = setTimeout(() => {
    child.kill("SIGKILL");
  }, 3000);
  try {
    await bounded(closed, "compiled process shutdown", 5000);
  } finally {
    clearTimeout(timer);
  }
}

async function prepareRoot(
  directory: string,
  database: Awaited<ReturnType<typeof evaluationDatabase>>,
  domain: string,
) {
  await mkdir(path.join(directory, "public/js/bundles"), { recursive: true });
  await mkdir(path.join(directory, "public/img"), { recursive: true });
  await Promise.all([
    symlink(
      path.join(ROOT, "public/img/favicon.ico"),
      path.join(directory, "public/img/favicon.ico"),
    ),
    writeFile(
      path.join(directory, "public/js/bundles/version.txt"),
      `${VERSION}\n`,
    ),
  ]);
  const { connection } = database;
  const environment = {
    DOMAIN: domain,
    // A domain that is not local makes the server listen on every interface unless told otherwise.
    LISTEN_HOST: "127.0.0.1",
    SESSION_SECRET,
    PORT: "0",
    LOCALHOST_PORT: "0",
    DB_HOST: connection.host,
    DB_PORT: String(connection.port),
    DB_USER: connection.username,
    DB_PASSWORD:
      connection.password === ""
        ? "unused-local-trust-password"
        : connection.password,
    DB_NAME: connection.database,
  };
  const contents = Object.entries(environment)
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
    .join("\n");
  await writeFile(path.join(directory, ".env"), `${contents}\n`);
}

/** The environment of a server process that runs from a directory. */
function serverEnvironment(directory: string) {
  return {
    PATH: process.env["PATH"],
    HOME: directory,
    TMPDIR: directory,
  };
}

function startProcess(directory: string): ProcessState {
  const executable = path.join(directory, "hanabi-live");
  const child = spawn(executable, [], {
    cwd: directory,
    env: {
      ...serverEnvironment(directory),
      NODE_ENV: "test",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const ready = Promise.withResolvers<string>();
  let waiter: typeof ready | undefined = ready;
  let output = "";
  let publicAddress: string | undefined;
  let operationsAddress: string | undefined;
  const lineBuffers = {
    stdout: "",
    stderr: "",
  };
  function getOutput() {
    return `${output}${lineBuffers.stdout}${lineBuffers.stderr}`.slice(
      -OUTPUT_LIMIT,
    );
  }

  function collect(stream: "stdout" | "stderr", chunk: Buffer) {
    lineBuffers[stream] += chunk.toString();
    const lines = lineBuffers[stream].split("\n");
    const unfinished = lines.pop();
    assertDefined(unfinished, "Missing partial process output.");
    lineBuffers[stream] = unfinished;
    for (const line of lines) {
      output = `${output}${line}\n`.slice(-OUTPUT_LIMIT);
      const address =
        /Server listening at (?<address>http:\/\/127\.0\.0\.1:\d+)/u.exec(line)
          ?.groups?.["address"];
      if (address !== undefined) {
        publicAddress = address;
      }
      const operations =
        /Localhost operations listening at (?<address>http:\/\/127\.0\.0\.1:\d+)/u.exec(
          line,
        )?.groups?.["address"];
      if (operations !== undefined) {
        operationsAddress = operations;
      }
      if (publicAddress === undefined || operationsAddress === undefined) {
        continue;
      }

      waiter?.resolve(publicAddress);
      waiter = undefined;
    }
  }
  child.stdout.on("data", (chunk: Buffer) => {
    collect("stdout", chunk);
  });
  child.stderr.on("data", (chunk: Buffer) => {
    collect("stderr", chunk);
  });
  child.once("error", (error) => {
    waiter?.reject(error);
  });
  child.once("exit", (code, signal) => {
    waiter?.reject(
      new Error(`Compiled server exited (${code ?? signal}).\n${getOutput()}`),
    );
  });
  return {
    child,
    ready: ready.promise,
    output: getOutput,
    operationsAddress: () => {
      assertDefined(
        operationsAddress,
        "The server's localhost operations are not ready.",
      );
      return operationsAddress;
    },
    async nextReady(): Promise<string> {
      if (waiter !== undefined) {
        throw new Error("A process readiness waiter is already registered.");
      }
      publicAddress = undefined;
      operationsAddress = undefined;
      waiter = Promise.withResolvers<string>();
      return await waiter.promise;
    },
  };
}

async function copyServerBinary(directory: string) {
  await cp(
    path.join(ROOT, "server/target/debug/hanabi-live"),
    path.join(directory, "hanabi-live"),
  );
}

/** Installs the schema into the empty test database, as a new installation does. */
async function installSchema(directory: string) {
  const child = spawn(
    path.join(directory, "hanabi-live"),
    ["migrate", "apply"],
    {
      cwd: directory,
      env: serverEnvironment(directory),
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
  await once(child, "exit");
  if (child.exitCode !== 0) {
    throw new Error(
      `"hanabi-live migrate apply" failed (${child.exitCode ?? child.signalCode}).`,
    );
  }
}

/** A directory that the compiled server runs from, with its own database. */
export interface ServerRoot {
  readonly directory: string;

  /** The database of the server. It has the schema and no other data. */
  readonly database: Awaited<ReturnType<typeof evaluationDatabase>>;

  /** A pool of connections to the database. `withServerRoot` closes it at the end. */
  readonly sql: postgres.Sql;

  /**
   * Starts the server. `withServerRoot` stops it at the end. Call it again to start the server
   * after it exits.
   */
  readonly start: () => ProcessState;

  /** Adds a step to the start of the cleanup at the end. */
  readonly onCleanup: (cleanup: () => Promise<void> | void) => void;
}

/**
 * Makes a directory in "dist" and a database for the compiled server, and gives them to `run`.
 * `run` can add files and rows before it starts the server. At the end, it runs the cleanup steps
 * of `run`, closes the pool, stops the server, and deletes the directory and the database, also
 * when a step or `run` fails. A failed cleanup step does not stop the other steps, and does not
 * hide the error of `run`. The error of `run` gets the output of each server that it started.
 */
export async function withServerRoot<T>(
  name: string,
  domain: string,
  run: (root: ServerRoot) => Promise<T>,
): Promise<T> {
  const cleanups: Array<() => Promise<void> | void> = [];
  const processes: ProcessState[] = [];
  let outcome: { value: T } | { error: unknown };
  try {
    const database = await evaluationDatabase();
    cleanups.push(async () => {
      await database.close();
    });
    await mkdir(path.join(ROOT, "dist"), { recursive: true });
    const directory = await mkdtemp(path.join(ROOT, `dist/${name}-`));
    cleanups.push(async () => {
      await rm(directory, {
        recursive: true,
        force: true,
      });
    });
    await prepareRoot(directory, database, domain);
    await copyServerBinary(directory);
    await installSchema(directory);
    const sql = database.connect();
    cleanups.push(async () => {
      await sql.end({ timeout: 3 });
    });
    const value = await run({
      directory,
      database,
      sql,
      start: () => {
        const state = startProcess(directory);
        processes.push(state);
        cleanups.push(async () => {
          await stopChild(state.child);
        });
        return state;
      },
      onCleanup: (cleanup) => {
        cleanups.push(cleanup);
      },
    });
    outcome = { value };
  } catch (error) {
    outcome =
      processes.length === 0
        ? { error }
        : {
            error: new Error(
              `The server output:\n${processes.map((state) => state.output()).join("\n")}`,
              { cause: error },
            ),
          };
  }

  const cleanupErrors: unknown[] = [];
  for (const cleanup of cleanups.toReversed()) {
    try {
      // eslint-disable-next-line no-await-in-loop -- Each step undoes a step that came before it.
      await cleanup();
    } catch (error) {
      cleanupErrors.push(error);
    }
  }
  if ("error" in outcome) {
    for (const error of cleanupErrors) {
      console.error("Failed to clean up after the error below:", error);
    }
    throw outcome.error instanceof Error
      ? outcome.error
      : new Error(String(outcome.error));
  }
  if (cleanupErrors.length > 0) {
    throw new AggregateError(
      cleanupErrors,
      "Failed to clean up the root of the server.",
    );
  }
  return outcome.value;
}
