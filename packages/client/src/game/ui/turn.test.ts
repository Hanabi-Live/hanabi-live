import type { CardOrder, PlayerIndex } from "@hanabi-live/game";
import { getDefaultMetadata } from "@hanabi-live/game";
import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("./UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("../../Globals.ts", () => ({
  globals: {
    connection: {
      send: vi.fn(),
    },
  },
}));
vi.mock("./arrows.ts", () => ({ hideAll: vi.fn() }));
vi.mock("./cluePreview.ts", () => ({}));
vi.mock("./replay.ts", () => ({ exit: vi.fn() }));
vi.mock("../hypothetical.ts", () => ({}));
const { globals: lobbyGlobals } = await import("../../Globals.ts");
const { newUiSentMoveCleared } = await import("../newUi/newUiSlice.ts");
const { reconnectingChanged } = await import("../../sessionSlice.ts");
const { store } = await import("../../store.ts");
const { globals } = await import("./UiGlobals.ts");
const turn = await import("./turn.ts");

const OUR_PLAYER_INDEX = 0 as PlayerIndex;

/** Shows a game where it is our turn, paused by the seat given. */
function showOurTurn(pausingPlayerIndex: PlayerIndex | undefined) {
  Object.assign(globals, {
    elements: {},
    metadata: {
      ...getDefaultMetadata(2),
      ourPlayerIndex: OUR_PLAYER_INDEX,
    },
    state: {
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
      replay: {
        hypothetical: undefined,
      },
    },
  });
}

afterEach(() => {
  store.dispatch(reconnectingChanged(false));
  store.dispatch(newUiSentMoveCleared());
  vi.clearAllMocks();
});

describe("end", () => {
  const play = {
    type: "play",
    order: 0 as CardOrder,
  } as const;

  test("sends a move on our turn", () => {
    showOurTurn(undefined);
    const send = vi.spyOn(lobbyGlobals.connection, "send");
    turn.end(play);
    expect(send).toHaveBeenCalledOnce();
  });

  test("does not send a move while the game is paused", () => {
    showOurTurn(1);
    const onNotDone = vi.fn<() => void>();
    const send = vi.spyOn(lobbyGlobals.connection, "send");
    turn.end(play, onNotDone);
    expect(send).not.toHaveBeenCalled();
    expect(onNotDone).toHaveBeenCalledOnce();
  });

  test("does not send a move while we reconnect", () => {
    showOurTurn(undefined);
    store.dispatch(reconnectingChanged(true));
    const onNotDone = vi.fn<() => void>();
    const send = vi.spyOn(lobbyGlobals.connection, "send");
    turn.end(play, onNotDone);
    expect(send).not.toHaveBeenCalled();
    expect(onNotDone).toHaveBeenCalledOnce();
  });
});
