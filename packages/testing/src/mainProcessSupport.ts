import type {
  CLIENT_REQUEST_SCHEMAS,
  ClientRequest,
  ReplyData,
  ServerEvent,
  ServerEventData,
  TableId,
  UserId,
} from "@hanabi-live/data";
import {
  packRequest,
  SERVER_EVENT_SCHEMAS,
  unpackServerFrame,
  VERSION,
} from "@hanabi-live/data";

import { describe, expect } from "bun:test";
import { assertDefined } from "complete-common";
import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type postgres from "postgres";
import { WebSocket } from "ws";
import { z } from "zod";
import { decodeSessionCookie, SESSION_COOKIE_NAME } from "./cookie.ts";
import { evaluationDatabase } from "./database.ts";
import { serverFrameViolation } from "./serverFrames.ts";

export const ROOT = path.resolve(import.meta.dirname, "../../..");

/** The key that the test server signs session cookies with. */
const SESSION_SECRET = "synthetic-process-smoke-secret-".repeat(8);

/** Whether a "tableJoined" message enters a game or a replay, rather than a pregame. */
export function entersGame(joined: ServerEventData["tableJoined"]): boolean {
  return joined.stage !== "pregame";
}

/** The seat that the recipient of a "gameInitLoad" reply sees the game from, if any. */
export function ourPlayerIndex(
  init: ReplyData["gameInitLoad"],
): number | undefined {
  return "ourPlayerIndex" in init.mode ? init.mode.ourPlayerIndex : undefined;
}

export const databaseDescribe =
  process.env["HANABI_TEST_DATABASE_URL"] === undefined
    ? describe.skip
    : describe;

export interface CheckpointProgress {
  readonly game_id: number;
  readonly revision: number;
  readonly turn: number;
  readonly active_player_index: number;
  readonly clocks: readonly number[];
}

interface ProcessState {
  child: ChildProcess;
  ready: Promise<string>;
  output: () => string;
  nextReady: () => Promise<string>;
}

export interface SocketClient {
  socket: WebSocket;
  /** Waits for an event that `accept` takes. Skips the other events of the same name. */
  receive: <Name extends ServerEvent>(
    name: Name,
    accept?: (data: ServerEventData[Name]) => boolean,
  ) => Promise<ServerEventData[Name]>;
  /** Sends a request. A later `receive` fails if the server refuses it. */
  send: <Command extends ClientRequest>(
    command: Command,
    data: z.input<(typeof CLIENT_REQUEST_SCHEMAS)[Command]>,
  ) => void;
  /**
   * Sends a request and waits for its reply, which comes after every message that the request's
   * work sent. Fails if the server refuses it.
   */
  request: <Command extends ClientRequest>(
    command: Command,
    data: z.input<(typeof CLIENT_REQUEST_SCHEMAS)[Command]>,
  ) => Promise<ReplyData[Command]>;
  /** Sends a request that the server must refuse, and returns the refusal. */
  refused: <Command extends ClientRequest>(
    command: Command,
    data: z.input<(typeof CLIENT_REQUEST_SCHEMAS)[Command]>,
  ) => Promise<ServerEventData["warning"]>;
}

/** A client whose account is known. */
export type Player = SocketClient & { readonly userId: UserId };

const rustProgressSnapshotSchema = z.object({
  game_id: z.number().int().positive(),
  players: z.unknown().array().readonly(),
  // Checkpoints store a game as the steps that the engine replays.
  game: z.object({ steps: z.unknown().array().readonly() }),
  clocks: z.number().array().readonly(),
  idle_remaining: z.number().int(),
});

const rustProgressPhaseSchema = z.discriminatedUnion("phase", [
  z.object({ phase: z.literal("pregame") }),
  z.object({ phase: z.literal("replay") }),
  z.object({
    phase: z.literal("live"),
    snapshot: rustProgressSnapshotSchema,
  }),
]);

export const rustProgressTableSchema = z.object({
  format: z.literal("hanabi-live-25"),
  phase: rustProgressPhaseSchema,
});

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

export function startProcess(directory: string): ProcessState {
  const executable = path.join(directory, "hanabi-live");
  const child = spawn(executable, [], {
    cwd: directory,
    env: {
      PATH: process.env["PATH"],
      HOME: directory,
      TMPDIR: directory,
      NODE_ENV: "test",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const ready = Promise.withResolvers<string>();
  let waiter: typeof ready | undefined = ready;
  let output = "";
  let publicAddress: string | undefined;
  let operationsReady = false;
  const lineBuffers = {
    stdout: "",
    stderr: "",
  };
  function getOutput() {
    return `${output}${lineBuffers.stdout}${lineBuffers.stderr}`.slice(-32_768);
  }

  function collect(stream: "stdout" | "stderr", chunk: Buffer) {
    lineBuffers[stream] += chunk.toString();
    const lines = lineBuffers[stream].split("\n");
    const unfinished = lines.pop();
    assertDefined(unfinished, "Missing partial process output.");
    lineBuffers[stream] = unfinished;
    for (const line of lines) {
      output = `${output}${line}\n`.slice(-32_768);
      const address =
        /Server listening at (?<address>http:\/\/127\.0\.0\.1:\d+)/u.exec(line)
          ?.groups?.["address"];
      if (address !== undefined) {
        publicAddress = address;
      }
      if (
        /Localhost operations listening at http:\/\/127\.0\.0\.1:\d+/u.test(
          line,
        )
      ) {
        operationsReady = true;
      }
      if (publicAddress === undefined || !operationsReady) {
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
    async nextReady(): Promise<string> {
      if (waiter !== undefined) {
        throw new Error("A process readiness waiter is already registered.");
      }
      publicAddress = undefined;
      operationsReady = false;
      waiter = Promise.withResolvers<string>();
      return await waiter.promise;
    },
  };
}

export async function settleLanes(
  tasks: ReadonlyArray<Promise<void>>,
): Promise<void> {
  const results = await Promise.allSettled(tasks);
  const failures = results.flatMap((result) =>
    result.status === "rejected" ? [result.reason as unknown] : [],
  );
  if (failures.length > 0) {
    throw new AggregateError(failures, "Evaluation lanes failed.");
  }
}

async function buildRust(directory: string) {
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
      env: {
        PATH: process.env["PATH"],
        HOME: directory,
        TMPDIR: directory,
      },
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
  await once(child, "exit");
  expect(child.exitCode).toBe(0);
}

/** A directory that the compiled server runs from, with its own database. */
interface ServerRoot {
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

  /** Runs `connectClient`. `withServerRoot` closes the socket at the end. */
  readonly connect: (
    address: string,
    cookie: string,
  ) => ReturnType<typeof connectClient>;
}

/**
 * Makes a directory in "dist" and a database for the compiled server, and gives them to `run`.
 * `run` can add files and rows before it starts the server. At the end, it closes the sockets and
 * the pool, stops the server, and deletes the directory and the database, also when a step or `run`
 * fails. A failed cleanup step does not stop the other steps, and does not hide the error of `run`.
 * The error of `run` gets the output of each server that it started.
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
    await buildRust(directory);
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
      connect: async (address, cookie) => {
        const peer = await connectClient(address, cookie);
        cleanups.push(() => {
          peer.socket.terminate();
        });
        return peer;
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

export async function login(
  address: string,
  username: string,
  bot = false,
): Promise<string> {
  const response = await fetch(`${address}/login`, {
    method: "POST",
    body: new URLSearchParams({
      username,
      password: "synthetic-smoke-password",
      ...(bot ? { client: "bot" } : { version: VERSION }),
      createAccount: "true",
    }),
    signal: AbortSignal.timeout(10_000),
  });
  expect(response.status).toBe(200);
  const body: unknown = await response.json();
  const cookie = response.headers
    .getSetCookie()
    .find((value) => value.startsWith(`${SESSION_COOKIE_NAME}=`))
    ?.split(";", 1)[0];
  assertDefined(cookie, "Login did not return a session cookie.");
  expect(body).toEqual({
    userId: cookieUserId(cookie),
    username,
  });
  return cookie;
}

/** The user whom a session cookie from `login` signs in. */
export function cookieUserId(cookie: string): UserId {
  const userId = decodeSessionCookie(
    cookie.slice(`${SESSION_COOKIE_NAME}=`.length),
    SESSION_SECRET,
  );
  assertDefined(userId, "The session cookie is not valid.");
  return userId;
}

export function socketClient(
  address: string,
  cookie: string,
  bot = false,
): SocketClient {
  const query = bot ? "client=bot" : `version=${encodeURIComponent(VERSION)}`;
  const socket = new WebSocket(
    `${address.replace("http:", "ws:")}/ws?${query}`,
    {
      headers: {
        Cookie: cookie,
      },
      handshakeTimeout: 5000,
    },
  );
  /** The messages that the server sent on its own and that no `receive` took yet. */
  const events: Array<{ readonly name: string; readonly data: unknown }> = [];
  /** The replies that no `request` took yet, by request ID. */
  const replies = new Map<
    number,
    { readonly data: unknown; readonly error: unknown }
  >();
  /** The command of each request that the server has not answered, by request ID. */
  const commands = new Map<number, ClientRequest>();
  /** The requests sent with `send` that the server refused. */
  const refusals: string[] = [];
  const awaited = new Set<number>();
  let nextRequestId = 1;
  let changed = Promise.withResolvers<undefined>();
  let failure: Error | undefined;
  function wake() {
    const previous = changed;
    changed = Promise.withResolvers<undefined>();
    previous.resolve(undefined);
  }
  socket.on("message", (raw) => {
    if (Buffer.isBuffer(raw)) {
      const message = raw.toString();
      const violation = serverFrameViolation(message, (id) => commands.get(id));
      const frame = unpackServerFrame(message);
      if (violation !== undefined || frame === undefined) {
        failure ??= new Error(violation);
      } else if (frame.kind === "event") {
        events.push(frame);
      } else {
        commands.delete(frame.id);
        if (awaited.has(frame.id)) {
          replies.set(frame.id, frame);
        } else if (
          frame.error !== undefined
          && !(
            typeof frame.error === "object"
            && frame.error !== null
            && "code" in frame.error
            && frame.error.code === "commandIgnored"
          )
        ) {
          refusals.push(message);
        }
      }
    } else {
      failure = new Error("Expected a text WebSocket frame.");
    }
    wake();
  });
  socket.on("error", (error) => {
    failure = error;
    wake();
  });
  socket.on("close", () => {
    failure ??= new Error("WebSocket closed before the expected message.");
    wake();
  });

  /** Throws if the connection failed, or if the server refused a request or sent an error. */
  function checkFailures() {
    if (failure !== undefined) {
      throw failure;
    }
    const rejection = events.find(
      (event) => event.name === "error" || event.name === "warning",
    );
    if (rejection !== undefined) {
      throw new Error(
        `Unexpected server ${rejection.name}: ${JSON.stringify(rejection.data)}`,
      );
    }
    const [refusal] = refusals;
    if (refusal !== undefined) {
      throw new Error(`Unexpected refused request: ${refusal}`);
    }
  }

  async function receive<Name extends ServerEvent>(
    name: Name,
    accept: (data: ServerEventData[Name]) => boolean = () => true,
  ): Promise<ServerEventData[Name]> {
    return await bounded(
      (async () => {
        for (;;) {
          const index = events.findIndex((event) => event.name === name);
          if (index !== -1) {
            const [event] = events.splice(index, 1);
            assertDefined(event, "Missing queued WebSocket message.");
            const data = SERVER_EVENT_SCHEMAS[name].parse(
              event.data,
            ) as ServerEventData[Name];
            if (accept(data)) {
              return data;
            }
            continue;
          }
          checkFailures();
          // eslint-disable-next-line no-await-in-loop
          await changed.promise;
        }
      })(),
      `WebSocket ${name}`,
    );
  }

  function send<Command extends ClientRequest>(
    command: Command,
    data: z.input<(typeof CLIENT_REQUEST_SCHEMAS)[Command]>,
  ): number {
    const id = nextRequestId;
    nextRequestId++;
    commands.set(id, command);
    socket.send(packRequest(id, command, data));
    return id;
  }

  /** Sends a request and waits for its reply. */
  async function answer<Command extends ClientRequest>(
    command: Command,
    data: z.input<(typeof CLIENT_REQUEST_SCHEMAS)[Command]>,
  ) {
    const id = nextRequestId;
    awaited.add(id);
    send(command, data);
    return await bounded(
      (async () => {
        for (;;) {
          const reply = replies.get(id);
          if (reply !== undefined) {
            replies.delete(id);
            awaited.delete(id);
            return reply;
          }
          if (failure !== undefined) {
            throw failure;
          }
          // eslint-disable-next-line no-await-in-loop
          await changed.promise;
        }
      })(),
      `WebSocket reply to ${command}`,
    );
  }

  async function request<Command extends ClientRequest>(
    command: Command,
    data: z.input<(typeof CLIENT_REQUEST_SCHEMAS)[Command]>,
  ): Promise<ReplyData[Command]> {
    const reply = await answer(command, data);
    if (reply.error !== undefined) {
      throw new Error(
        `The server refused ${command}: ${JSON.stringify(reply.error)}`,
      );
    }
    // `serverFrameViolation` checked the data against the reply's schema.
    return reply.data as ReplyData[Command];
  }

  async function refused<Command extends ClientRequest>(
    command: Command,
    data: z.input<(typeof CLIENT_REQUEST_SCHEMAS)[Command]>,
  ): Promise<ServerEventData["warning"]> {
    const reply = await answer(command, data);
    if (reply.error === undefined) {
      throw new Error(`The server did not refuse ${command}.`);
    }
    // `serverFrameViolation` checked the failure against the notice's schema.
    return reply.error as ServerEventData["warning"];
  }

  return {
    socket,
    receive,
    send(command, data) {
      send(command, data);
    },
    request,
    refused,
  };
}

/**
 * Opens a WebSocket for the account of a session cookie from `login`, and waits for the "welcome"
 * message of the server. Closes the socket if the message does not come.
 */
export async function connectClient(
  address: string,
  cookie: string,
  bot = false,
): Promise<Player & { readonly welcome: ServerEventData["welcome"] }> {
  const peer = socketClient(address, cookie, bot);
  try {
    const welcome = await peer.receive("welcome");
    return {
      ...peer,
      welcome,
      userId: welcome.userId,
    };
  } catch (error) {
    peer.socket.terminate();
    throw error;
  }
}

/**
 * Loads a game or a replay as the client does when it enters a table: it asks for the settings of
 * the game, then for its events, and then says that it is ready, which a replay does not need.
 */
export async function loadGame(
  peer: SocketClient,
  tableId: number,
): Promise<{
  readonly init: ReplyData["gameInitLoad"];
  readonly history: ServerEventData["gameState"];
}> {
  const init = await peer.request("gameInitLoad", { tableId });
  peer.send("gameStateLoad", { tableId });
  const history = await peer.receive("gameState");
  if (init.mode.type !== "soloReplay" && init.mode.type !== "sharedReplay") {
    peer.send("gameLoaded", { tableId });
  }
  return {
    init,
    history,
  };
}

/** The owner creates a table, and then each other client joins it. Returns the ID of the table. */
export async function createTable(
  owner: SocketClient,
  settings: z.input<(typeof CLIENT_REQUEST_SCHEMAS)["tableCreate"]>["settings"],
  others: readonly SocketClient[] = [],
  password?: string,
): Promise<TableId> {
  owner.send("tableCreate", {
    settings,
    ...(password !== undefined && { password }),
  });
  const { tableId } = await owner.receive("tableJoined");
  await Promise.all(
    others.map(async (peer) => {
      peer.send("tableJoin", {
        tableId,
        ...(password !== undefined && { password }),
      });
      await peer.receive("tableJoined");
    }),
  );
  return tableId;
}

/**
 * Starts the game of a table, and loads it for each of its players. Returns the game of each
 * player, in the order of `players`.
 */
export async function startTable(
  owner: SocketClient,
  players: readonly Player[],
  tableId: number,
): Promise<ReadonlyArray<Awaited<ReturnType<typeof loadGame>>>> {
  owner.send("tableStart", {
    tableId,
    intendedPlayerIds: players.map((peer) => peer.userId),
  });
  return await Promise.all(
    players.map(async (peer) => {
      await peer.receive("tableJoined", entersGame);
      return await loadGame(peer, tableId);
    }),
  );
}
