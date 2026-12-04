import type { CardOrder, PlayerIndex } from "@hanabi-live/game";
import { getDefaultMetadata } from "@hanabi-live/game";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { State } from "./types/State.ts";

// The moves name no table here.
vi.mock("@hanabi-live/client-core/joinedTable.ts", () => ({
  getJoinedTableId: () => undefined,
  getTableId: () => undefined,
}));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    connection: {
      send: vi.fn(),
    },
  },
}));
vi.mock("./replay.ts", () => ({ exit: vi.fn() }));
vi.mock("./hypothetical.ts", () => ({}));
const { globals: lobbyGlobals } =
  await import("@hanabi-live/client-core/Globals.ts");
const { gameStarted, gameCleared } = await import("./gameSlice.ts");
const { reconnectingChanged } =
  await import("@hanabi-live/client-core/sessionSlice.ts");
const { store } = await import("@hanabi-live/client-core/store.ts");
const { sendMove } = await import("./sendMove.ts");

const OUR_PLAYER_INDEX = 0 as PlayerIndex;

/** Shows a game where it is our turn, paused by the seat given. */
function showOurTurn(pausingPlayerIndex: PlayerIndex | undefined) {
  const state = {
    metadata: {
      ...getDefaultMetadata(2),
      ourPlayerIndex: OUR_PLAYER_INDEX,
    },
    ongoingGame: {
      turn: {
        currentPlayerIndex: OUR_PLAYER_INDEX,
        turnNum: 0,
      },
    },
    pause: {
      pausingPlayerIndex,
      queued: false,
    },
    playing: true,
    premove: undefined,
    replay: {
      hypothetical: undefined,
    },
  };
  store.dispatch(gameStarted(state as unknown as State));
}

afterEach(() => {
  store.dispatch(reconnectingChanged(false));
  store.dispatch(gameCleared());
  vi.clearAllMocks();
});

describe("sendMove", () => {
  const play = {
    type: "play",
    order: 0 as CardOrder,
  } as const;

  test("sends a move on our turn", () => {
    showOurTurn(undefined);
    const send = vi.spyOn(lobbyGlobals.connection, "send");
    sendMove(play);
    expect(send).toHaveBeenCalledOnce();
  });

  test("does not send a move while the game is paused", () => {
    showOurTurn(1);
    const onNotDone = vi.fn<() => void>();
    const send = vi.spyOn(lobbyGlobals.connection, "send");
    sendMove(play, onNotDone);
    expect(send).not.toHaveBeenCalled();
    expect(onNotDone).toHaveBeenCalledOnce();
  });

  test("does not send a move while we reconnect", () => {
    showOurTurn(undefined);
    store.dispatch(reconnectingChanged(true));
    const onNotDone = vi.fn<() => void>();
    const send = vi.spyOn(lobbyGlobals.connection, "send");
    sendMove(play, onNotDone);
    expect(send).not.toHaveBeenCalled();
    expect(onNotDone).toHaveBeenCalledOnce();
  });

  test("refuses a second move on the same turn", () => {
    showOurTurn(undefined);
    const send = vi.spyOn(lobbyGlobals.connection, "send");
    sendMove(play);
    const onNotDone = vi.fn<() => void>();
    sendMove(play, onNotDone);
    expect(send).toHaveBeenCalledOnce();
    expect(onNotDone).toHaveBeenCalledOnce();
  });
});
