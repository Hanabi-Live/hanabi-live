import type { CardOrder } from "@hanabi-live/game";
import { getDefaultMetadata } from "@hanabi-live/game";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { State } from "./types/State.ts";

const send = vi.fn();
vi.mock("@hanabi-live/client-core/joinedTable.ts", () => ({
  getJoinedTableId: () => 42,
  getTableId: () => 42,
}));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    connection: {
      send,
    },
  },
}));
vi.mock("@hanabi-live/client-core/notifications.ts", () => ({ send: vi.fn() }));
vi.mock("./oldUi/arrows.ts", () => ({ hideAll: vi.fn() }));
vi.mock("./isOurTurn.ts", () => ({
  isOurTurnInOngoingGame: () => true,
}));
const { initialState } =
  await import("./reducers/initialStates/initialState.ts");
const { onOurTurn, sendQueuedMove } = await import("./ourTurn.ts");
const { store } = await import("@hanabi-live/client-core/store.ts");
const { gameStarted } = await import("./gameSlice.ts");

beforeEach(() => {
  vi.useFakeTimers();
  send.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

test("our turn sends the move that we queued, and clears it", () => {
  const state: State = {
    ...initialState(getDefaultMetadata(2)),
    premove: {
      type: "play",
      order: 3 as CardOrder,
    },
  };
  store.dispatch(gameStarted(state));

  onOurTurn(state);

  expect(store.getState().game.current?.premove).toBeUndefined();
  expect(send).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(send).toHaveBeenCalledWith(
    "playerAction",
    {
      tableId: 42,
      action: {
        type: "play",
        order: 3,
      },
    },
    expect.any(Function),
  );
  // The move counts as sent, so that a second move must wait for the server's answer.
  expect(store.getState().game.sentMove?.move).toEqual(state.premove);
});

test("our turn drops a queued discard at the maximum number of clues", () => {
  const state: State = {
    ...initialState(getDefaultMetadata(2)),
    premove: {
      type: "discard",
      order: 3 as CardOrder,
    },
  };
  store.dispatch(gameStarted(state));

  onOurTurn(state);
  vi.runAllTimers();

  expect(store.getState().game.current?.premove).toBeUndefined();
  expect(send).not.toHaveBeenCalled();
  expect(store.getState().game.sentMove).toBeUndefined();
});

test("a queued move waits for our queued pause, and is sent when the game is unpaused", () => {
  const base = initialState(getDefaultMetadata(2));
  const state: State = {
    ...base,
    premove: {
      type: "play",
      order: 3 as CardOrder,
    },
    pause: {
      ...base.pause,
      queued: true,
    },
  };
  store.dispatch(gameStarted(state));

  // Our turn starts, and the server is about to pause the game.
  onOurTurn(state);
  vi.runAllTimers();
  expect(store.getState().game.current?.premove).toEqual(state.premove);
  expect(send).not.toHaveBeenCalled();

  // The game was paused and then unpaused.
  sendQueuedMove({
    ...state,
    pause: {
      ...base.pause,
      queued: false,
    },
  });
  expect(store.getState().game.current?.premove).toBeUndefined();
});

test("our turn drops a queued clue that no longer touches a card", () => {
  // The other player's hand is empty, so a clue to them touches nothing.
  const state: State = {
    ...initialState(getDefaultMetadata(2)),
    premove: {
      type: "clue",
      receiverIndex: 1,
      clue: {
        type: "rank",
        rank: 1,
      },
    },
  };
  store.dispatch(gameStarted(state));

  onOurTurn(state);
  vi.runAllTimers();

  expect(store.getState().game.current?.premove).toBeUndefined();
  expect(send).not.toHaveBeenCalled();
});
