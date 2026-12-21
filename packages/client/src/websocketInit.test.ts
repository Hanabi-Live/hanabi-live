import { LocalStorageStub } from "@hanabi-live/client-core/testLocalStorage.ts";
import { VERSION } from "@hanabi-live/data";
import type { Clock } from "@sinonjs/fake-timers";
import { install } from "@sinonjs/fake-timers";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

let clock: Clock;

vi.mock("@hanabi-live/client-core/Globals.ts", () => {
  const mockGlobals = {
    conn: undefined as unknown,
    get connection(): unknown {
      return mockGlobals.conn;
    },
    currentScreen: "Login",
    ui: undefined,
  };
  return { globals: mockGlobals };
});
vi.mock("./commands.ts", () => ({
  commands: new Map([["error", vi.fn()]]),
}));
vi.mock("./lobbyCommands.ts", () => ({
  applyWelcome: vi.fn(),
  lobbyCommands: new Map([["welcome", vi.fn()]]),
  welcomeAfterReconnect: vi.fn(),
}));
vi.mock("@hanabi-live/client-game/gameCommands.ts", () => ({
  gameCommands: new Map(),
}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({ showError: vi.fn() }));
vi.mock("@hanabi-live/client-game/main.ts", () => ({ closeGame: vi.fn() }));
vi.mock("@hanabi-live/client-core/theme.ts", () => ({ setDarkMode: vi.fn() }));
vi.mock("@hanabi-live/client-core/sounds.ts", () => ({ play: vi.fn() }));
const { globals } = await import("@hanabi-live/client-core/Globals.ts");
const { welcomeAfterReconnect, lobbyCommands } =
  await import("./lobbyCommands.ts");
const { commands } = await import("./commands.ts");
const { Connection } = await import("@hanabi-live/client-core/Connection.ts");
const { websocketInit } = await import("./websocketInit.ts");
const { store } = await import("@hanabi-live/client-core/store.ts");
const { userIdChanged, screenChanged, joinedTableChanged } =
  await import("@hanabi-live/client-core/sessionSlice.ts");
const { Screen } = await import("@hanabi-live/client-core/types/Screen.ts");
const gameSession = await import("@hanabi-live/client-game/gameSession.ts");

interface FakeSocket {
  url: string;
  readyState: number;
  closed: boolean;
  sent: string[];
  emit: (event: string) => void;
}

const sockets: FakeSocket[] = [];
const reload = vi.fn();

class MockSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  private readonly listeners = new Map<string, () => void>();

  readonly url: string;
  readyState = MockSocket.CONNECTING;
  closed = false;
  readonly sent: string[] = [];

  constructor(url: string) {
    this.url = url;
    sockets.push(this);
  }

  addEventListener(event: string, listener: () => void): void {
    this.listeners.set(event, listener);
  }

  emit(event: string): void {
    if (event === "open") {
      this.readyState = MockSocket.OPEN;
    }
    this.listeners.get(event)?.();
  }

  send(message: string): void {
    this.sent.push(message);
  }

  close(): void {
    this.closed = true;
    this.readyState = MockSocket.CLOSED;
    // Deliberately do not emit "close": some stalled connections never do.
  }
}

beforeEach(() => {
  clock = install({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
      "Date",
    ],
  });
  sockets.length = 0;
  vi.clearAllMocks();

  vi.stubGlobal("WebSocket", MockSocket);
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("document", {
    visibilityState: "visible",
    addEventListener: vi.fn(),
    querySelector: () => ({ textContent: "localhost" }),
  });
  vi.stubGlobal("location", {
    hostname: "localhost",
    host: "localhost",
    protocol: "https:",
    reload,
  });
  vi.stubGlobal("sessionStorage", new LocalStorageStub());
  vi.stubGlobal("addEventListener", vi.fn());
});

afterEach(() => {
  for (const socket of sockets) {
    socket.readyState = MockSocket.CLOSED;
  }
  clock.uninstall();
  vi.unstubAllGlobals();
});

describe("initial WebSocket handshake watchdog", () => {
  test("recovers a permanently CONNECTING socket without a close event", async () => {
    websocketInit();
    expect(sockets).toHaveLength(1);
    expect(sockets[0]?.url).toBe(
      `wss://localhost/ws?version=${encodeURIComponent(VERSION)}`,
    );

    await clock.tickAsync(14_999);
    expect(sockets).toHaveLength(1);
    await clock.tickAsync(1001);

    expect(sockets[0]?.closed).toBe(true);
    expect(sockets).toHaveLength(2);
    expect(sockets[1]?.url).toBe(
      `wss://localhost/ws?version=${encodeURIComponent(VERSION)}`,
    );
  });

  test("shows an error after failing to connect before the server welcomes the page", async () => {
    websocketInit();
    sockets[0]?.emit("close");
    await clock.tickAsync(1000);
    expect(sockets).toHaveLength(2);
    sockets[1]?.emit("close");
    await clock.tickAsync(1000);
    expect(sockets).toHaveLength(3);
    sockets[2]?.emit("close");

    await clock.tickAsync(30_000);
    expect(sockets).toHaveLength(3);
    expect(store.getState().login.stage).toBe("signIn");
    expect(store.getState().login.alert?.retry).toBe(true);
  });

  test("shows the sign-in form when the session is not valid", async () => {
    websocketInit();
    sockets[0]?.emit("open");
    globals.conn?.callbacks.get("error")?.({
      message: "A valid session is required.",
      code: "signInRequired",
    } as never);
    sockets[0]?.emit("close");

    await clock.tickAsync(30_000);
    expect(store.getState().login.stage).toBe("signIn");
    expect(commands.get("error")).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(sockets).toHaveLength(1);
  });

  test("reloads when the session ends after the server welcomed the page", () => {
    websocketInit();
    sockets[0]?.emit("open");
    globals.conn?.callbacks.get("welcome")?.({} as never);
    globals.conn?.callbacks.get("error")?.({
      message: "This session has ended.",
      code: "signInRequired",
    } as never);

    expect(reload).toHaveBeenCalledTimes(1);
  });

  test("clears handshake timers after open and welcome", async () => {
    websocketInit();

    sockets[0]?.emit("open");
    globals.conn?.callbacks.get("welcome")?.({} as never);

    await clock.tickAsync(30_000);
    expect(sockets).toHaveLength(1);
    expect(sockets[0]?.closed).toBe(false);
  });

  test("shows version rejection without retrying the connection", async () => {
    websocketInit();
    sockets[0]?.emit("open");
    const error = { message: "Outdated client. Please hard-refresh." };
    globals.conn?.callbacks.get("error")?.(error as never);
    sockets[0]?.emit("close");

    await clock.tickAsync(30_000);
    expect(commands.get("error")).toHaveBeenCalledWith(error);
    expect(sockets).toHaveLength(1);
  });

  test("reloads an outdated client once per client version", async () => {
    websocketInit();
    sockets[0]?.emit("open");
    const error = {
      message: "Outdated client.",
      code: "outdatedClient",
    };
    globals.conn?.callbacks.get("error")?.(error as never);
    sockets[0]?.emit("close");

    await clock.tickAsync(30_000);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(commands.get("error")).not.toHaveBeenCalled();
    expect(sockets).toHaveLength(1);

    // A reload that served the same client again must not repeat forever.
    websocketInit();
    sockets[1]?.emit("open");
    globals.conn?.callbacks.get("error")?.(error as never);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test("keeps reconnecting after maintenance, and reloads when the server is back", async () => {
    const on = vi.spyOn(Connection.prototype, "on");
    websocketInit();
    sockets[0]?.emit("open");
    const error = {
      message: "The server is down.",
      code: "maintenance",
    };
    globals.conn?.callbacks.get("error")?.(error as never);
    sockets[0]?.emit("close");
    expect(commands.get("error")).toHaveBeenCalledWith(error);

    await clock.tickAsync(500);
    expect(sockets).toHaveLength(2);
    expect(reload).not.toHaveBeenCalled();

    sockets[1]?.emit("open");
    // The connection that reconnected registered the last callback.
    const reconnected = on.mock.contexts.at(-1) as
      InstanceType<typeof Connection> | undefined;
    reconnected?.callbacks.get("welcome")?.({} as never);
    expect(reload).toHaveBeenCalledTimes(1);
    on.mockRestore();
  });

  test("tells the player that the server restarts until it is back", async () => {
    const on = vi.spyOn(Connection.prototype, "on");
    websocketInit();
    sockets[0]?.emit("open");
    globals.conn?.callbacks.get("welcome")?.({} as never);
    globals.conn?.callbacks.get("serverShutdown")?.({} as never);
    sockets[0]?.emit("close");
    expect(store.getState().session.reconnecting).toBe(true);
    expect(store.getState().session.serverRestarting).toBe(true);

    await clock.tickAsync(500);
    sockets[1]?.emit("open");
    const reconnected = on.mock.contexts.at(-1) as
      InstanceType<typeof Connection> | undefined;
    reconnected?.callbacks.get("welcome")?.({
      users: [],
      tables: [],
    } as never);
    expect(store.getState().session.reconnecting).toBe(false);
    expect(store.getState().session.serverRestarting).toBe(false);
    on.mockRestore();
  });

  test("reconnects while the tab is hidden", async () => {
    websocketInit();
    sockets[0]?.emit("open");
    Object.assign(document, { visibilityState: "hidden" });
    sockets[0]?.emit("close");

    await clock.tickAsync(1000);
    expect(sockets).toHaveLength(2);
  });

  test("reloads a hidden tab when the server is back after maintenance", async () => {
    const on = vi.spyOn(Connection.prototype, "on");
    websocketInit();
    sockets[0]?.emit("open");
    Object.assign(document, { visibilityState: "hidden" });
    globals.conn?.callbacks.get("error")?.({
      message: "The server is down.",
      code: "maintenance",
    } as never);
    sockets[0]?.emit("close");

    await clock.tickAsync(1000);
    expect(sockets).toHaveLength(2);
    sockets[1]?.emit("open");
    const reconnected = on.mock.contexts.at(-1) as
      InstanceType<typeof Connection> | undefined;
    reconnected?.callbacks.get("welcome")?.({} as never);
    expect(reload).toHaveBeenCalledTimes(1);
    on.mockRestore();
  });

  test("waits for the network before it reconnects", async () => {
    websocketInit();
    sockets[0]?.emit("open");
    Object.assign(navigator, { onLine: false });
    sockets[0]?.emit("close");

    await clock.tickAsync(60_000);
    expect(sockets).toHaveLength(1);
  });

  test("loads the page as usual when a retry gets the first welcome", async () => {
    const connections: Array<InstanceType<typeof Connection>> = [];
    const on = vi.spyOn(Connection.prototype, "on");
    on.mockImplementation(function recordConnection(
      this: InstanceType<typeof Connection>,
      name,
      callback,
    ) {
      if (!connections.includes(this)) {
        connections.push(this);
      }
      this.callbacks.set(name, callback);
    });
    websocketInit();
    sockets[0]?.emit("close");
    await clock.tickAsync(1000);
    sockets[1]?.emit("open");
    connections[1]?.callbacks.get("welcome")?.({
      users: [],
      tables: [],
    } as never);
    on.mockRestore();

    expect(lobbyCommands.get("welcome")).toHaveBeenCalledTimes(1);
    expect(welcomeAfterReconnect).not.toHaveBeenCalled();
  });

  test("recovers a socket opened without a welcome", async () => {
    websocketInit();
    sockets[0]?.emit("open");

    await clock.tickAsync(16_000);
    expect(sockets[0]?.closed).toBe(true);
    expect(sockets).toHaveLength(2);
  });
});

/** The player goes back to the lobby. The connection drops the "tableUnattend". */
function leaveGame() {
  gameSession.closeGame();
  store.dispatch(screenChanged(Screen.Lobby));
  store.dispatch(joinedTableChanged(undefined));
}

describe("a reconnect on the game screen", () => {
  const TABLE_ID = 5;
  const USER_ID = 1;

  /** Drops the connection in a game, and gets the server's welcome on the next connection. */
  async function reconnectInGame() {
    websocketInit();
    sockets[0]?.emit("open");
    globals.conn?.callbacks.get("welcome")?.({} as never);
    store.dispatch(userIdChanged(USER_ID as never));
    store.dispatch(screenChanged(Screen.Game));
    gameSession.openGame();
    store.dispatch(joinedTableChanged(TABLE_ID as never));

    const on = vi.spyOn(Connection.prototype, "on");
    sockets[0]?.emit("close");
    await clock.tickAsync(1000);
    sockets[1]?.emit("open");
    const conn = on.mock.contexts.at(-1) as InstanceType<typeof Connection>;
    on.mockRestore();
    conn.callbacks.get("welcome")?.({
      userId: USER_ID,
      users: [],
      tables: [],
      settings: {},
      friends: [],
      blocked: [],
      playingAtTables: [TABLE_ID],
      spectatingAtTables: [],
    } as never);
    expect(conn.canSend()).toBe(false);
    return conn;
  }

  afterEach(() => {
    gameSession.closeGame();
    store.dispatch(screenChanged(Screen.Login));
  });

  test("is ready after we leave the game before the server takes us back to the table", async () => {
    const conn = await reconnectInGame();
    leaveGame();

    conn.callbacks.get("tableJoined")?.({
      tableId: TABLE_ID,
      stage: "game",
    } as never);

    expect(conn.canSend()).toBe(true);
    expect(store.getState().session.reconnecting).toBe(false);
    // The server did not get our "tableUnattend", so we send it again.
    expect(sockets[1]?.sent.at(-1)).toContain("tableUnattend");
  });

  test("is ready after we leave the game before the server sends its state", async () => {
    const conn = await reconnectInGame();
    leaveGame();

    conn.callbacks.get("gameState")?.({ tableId: TABLE_ID } as never);

    expect(conn.canSend()).toBe(true);
    expect(store.getState().session.reconnecting).toBe(false);
    expect(sockets[1]?.sent.at(-1)).toContain("tableUnattend");
  });
});
