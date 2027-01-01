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
import { assertDefined } from "complete-common";
import { WebSocket } from "ws";
import { z } from "zod";
import { decodeSessionCookie, SESSION_COOKIE_NAME } from "./cookie.ts";
import { serverFrameViolation } from "./serverFrames.ts";
import type { ServerRoot } from "./serverRoot.ts";
import { bounded, SESSION_SECRET, withServerRoot } from "./serverRoot.ts";

/** Whether a "tableJoined" message enters a game or a replay, rather than a pregame. */
export function entersGame(joined: ServerEventData["tableJoined"]): boolean {
  return joined.stage !== "pregame";
}

/** The data of a client request, as the client writes it. */
type RequestData<Command extends ClientRequest> = z.input<
  (typeof CLIENT_REQUEST_SCHEMAS)[Command]
>;

/** The password of every account that `login` signs in. */
export const TEST_PASSWORD = "synthetic-smoke-password";

/** Whether a game event moves a card out of a hand: a play, a discard, or a misplay. */
export function isTurnAction(event: GameEvent): boolean {
  return (
    event.type === "play"
    || event.type === "discard"
    || event.type === "misplay"
  );
}

type GameEvent = ServerEventData["gameState"]["events"][number];

/** The first card that the player in a seat drew. */
export function firstDraw(
  events: readonly GameEvent[],
  playerIndex: number,
): Extract<GameEvent, { type: "draw" }> {
  for (const event of events) {
    if (event.type === "draw" && event.playerIndex === playerIndex) {
      return event;
    }
  }
  throw new Error(`The player in seat ${playerIndex} drew no card.`);
}

/** The seat that the recipient of a "gameInitLoad" reply sees the game from, if any. */
export function ourPlayerIndex(
  init: ReplyData["gameInitLoad"],
): number | undefined {
  return "ourPlayerIndex" in init.mode ? init.mode.ourPlayerIndex : undefined;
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
    data: RequestData<Command>,
  ) => void;

  /**
   * Sends a request and waits for its reply, which comes after every message that the request's
   * work sent. Fails if the server refuses it.
   */
  request: <Command extends ClientRequest>(
    command: Command,
    data: RequestData<Command>,
  ) => Promise<ReplyData[Command]>;

  /** Sends a request that the server must refuse, and returns the refusal. */
  refused: <Command extends ClientRequest>(
    command: Command,
    data: RequestData<Command>,
  ) => Promise<ServerEventData["warning"]>;
}

/** A client whose account is known. */
export type Player = SocketClient & { readonly userId: UserId };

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

export async function login(
  address: string,
  username: string,
  bot = false,
): Promise<string> {
  const response = await fetch(`${address}/login`, {
    method: "POST",
    body: new URLSearchParams({
      username,
      password: TEST_PASSWORD,
      ...(bot ? { client: "bot" } : { version: VERSION }),
      createAccount: "true",
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status !== 200) {
    throw new Error(`Login of ${username} failed: ${response.status}`);
  }
  const body = z
    .strictObject({
      userId: z.number(),
      username: z.string(),
    })
    .parse(await response.json());
  const cookie = response.headers
    .getSetCookie()
    .find((value) => value.startsWith(`${SESSION_COOKIE_NAME}=`))
    ?.split(";", 1)[0];
  assertDefined(cookie, "Login did not return a session cookie.");
  if (body.userId !== cookieUserId(cookie) || body.username !== username) {
    throw new Error(`Login of ${username} returned: ${JSON.stringify(body)}`);
  }
  return cookie;
}

/** The user whom a session cookie from `login` signs in. */
function cookieUserId(cookie: string): UserId {
  const userId = decodeSessionCookie(
    cookie.slice(`${SESSION_COOKIE_NAME}=`.length),
    SESSION_SECRET,
  );
  assertDefined(userId, "The session cookie is not valid.");
  return userId;
}

function socketClient(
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
    data: RequestData<Command>,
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
    data: RequestData<Command>,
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
    data: RequestData<Command>,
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
    data: RequestData<Command>,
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

/** Asks for the events of a game, as a peer sees them. A spectator sees every card. */
export async function loadGameState(
  peer: SocketClient,
  tableId: number,
): Promise<ServerEventData["gameState"]> {
  peer.send("gameStateLoad", { tableId });
  return await peer.receive("gameState");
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
  const history = await loadGameState(peer, tableId);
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
  settings: RequestData<"tableCreate">["settings"],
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
      await joinTable(peer, tableId, password);
    }),
  );
  return tableId;
}

/**
 * Waits until the server has run each request that the peer sent before, such as a change of
 * settings, which the server does not answer. The server runs the requests of a connection in
 * order, so the reply to a new request shows it.
 */
export async function flush(peer: SocketClient): Promise<void> {
  await peer.request("chatPmHistory", { limit: 1 });
}

/** Joins a table as a player, and waits until the server says so. */
export async function joinTable(
  peer: SocketClient,
  tableId: number,
  password?: string,
): Promise<void> {
  peer.send("tableJoin", {
    tableId,
    ...(password !== undefined && { password }),
  });
  await peer.receive("tableJoined", (data) => data.tableId === tableId);
}

/** Waits until the peer sees that every player of its game is connected. */
export async function allConnected(peer: SocketClient): Promise<void> {
  await peer.receive("connections", (data) => data.connections.every(Boolean));
}

/**
 * Makes every client leave a table, which closes it. The first client must still attend it, and
 * gets the lobby's message that the table is gone.
 */
export async function closeTable(
  peers: readonly SocketClient[],
  tableId: number,
): Promise<void> {
  for (const peer of peers) {
    peer.send("tableUnattend", { tableId });
  }
  const [first] = peers;
  assertDefined(first, "No client attends the table.");
  await first.receive("tableRemoved", (data) => data.tableId === tableId);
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

/**
 * Runs `withServerRoot`, and gives `run` a `connect` that runs `connectClient`. The socket closes
 * at the end.
 */
export async function withTestServer<T>(
  name: string,
  domain: string,
  run: (
    root: ServerRoot & {
      readonly connect: (
        address: string,
        cookie: string,
      ) => ReturnType<typeof connectClient>;
    },
  ) => Promise<T>,
): Promise<T> {
  return await withServerRoot(
    name,
    domain,
    async (root) =>
      await run({
        ...root,
        connect: async (address, cookie) => {
          const peer = await connectClient(address, cookie);
          root.onCleanup(() => {
            peer.socket.terminate();
          });
          return peer;
        },
      }),
  );
}
