import type { PlayerIndex } from "@hanabi-live/game";
import { describe, expect, test, vi } from "vitest";
import type { State } from "./types/State.ts";

// The page's globals need a browser window.
const send = vi.fn();
vi.mock("@hanabi-live/client-core/joinedTable.ts", () => ({
  getJoinedTableId: () => 1,
  getTableId: () => 1,
}));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    connection: {
      send,
    },
  },
}));
const { getPauseAction, unpause } = await import("./pause.ts");

/** A timed game in which we sit in seat 0. */
function timedGame({
  currentPlayerIndex = 0,
  pausingPlayerIndex,
  queued = false,
  timed = true,
  playing = true,
}: {
  readonly currentPlayerIndex?: number;
  readonly pausingPlayerIndex?: number;
  readonly queued?: boolean;
  readonly timed?: boolean;
  readonly playing?: boolean;
}): State {
  return {
    playing,
    finished: false,
    metadata: {
      ourPlayerIndex: 0,
      options: {
        timeControl: timed ? {} : undefined,
      },
    },
    ongoingGame: {
      turn: {
        currentPlayerIndex: currentPlayerIndex as PlayerIndex,
      },
    },
    pause: {
      pausingPlayerIndex: pausingPlayerIndex as PlayerIndex | undefined,
      queued,
    },
  } as unknown as State;
}

describe("getPauseAction", () => {
  test("pauses on our turn", () => {
    expect(getPauseAction(timedGame({}))).toBe("pause");
  });

  test("queues a pause on another player's turn, and cancels it", () => {
    expect(getPauseAction(timedGame({ currentPlayerIndex: 1 }))).toBe("queue");
    expect(
      getPauseAction(
        timedGame({
          currentPlayerIndex: 1,
          queued: true,
        }),
      ),
    ).toBe("unqueue");
  });

  test("does nothing in an untimed game, for a spectator, or while paused", () => {
    expect(getPauseAction(timedGame({ timed: false }))).toBeUndefined();
    expect(getPauseAction(timedGame({ playing: false }))).toBeUndefined();
    expect(
      getPauseAction(timedGame({ pausingPlayerIndex: 1 })),
    ).toBeUndefined();
  });
});

describe("unpause", () => {
  test("sends one request when the button is double-clicked", () => {
    // The server refuses a second request for the same, with an error. Pausing on our turn shares
    // this request.
    unpause();
    unpause();
    expect(send).toHaveBeenCalledTimes(1);

    (send.mock.calls[0]![2] as () => void)();
    unpause();
    expect(send).toHaveBeenCalledTimes(2);
  });
});
