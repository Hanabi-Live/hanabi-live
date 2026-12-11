import type { GameAction, PlayerIndex } from "@hanabi-live/game";
import { getDefaultMetadata } from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import {
  getGameEnd,
  getGameEndTooltipHtml,
  getShownGameEnd,
} from "./gameEnd.ts";
import type { HypotheticalState } from "./hypotheticalState.ts";
import { initialState } from "./reducers/initialStates/initialState.ts";
import type { State } from "./types/State.ts";

const TIMING = {
  playerTimesMs: [61_000, 125_000],
  durationMs: 186_000,
} as const;

const GAME_OVER = {
  type: "gameOver",
  endCondition: "strikeout",
  voters: [],
  timing: TIMING,
} as const satisfies GameAction;

/** A state that shows a turn of a game, which is over when no player has the turn. */
function showing({
  finished = true,
  currentPlayerIndex,
  actions = [GAME_OVER],
}: {
  readonly finished?: boolean;
  readonly currentPlayerIndex?: PlayerIndex;
  readonly actions?: readonly GameAction[];
}): State {
  const initial = initialState(getDefaultMetadata(2));
  const visibleState = {
    ...initial.ongoingGame,
    turn: {
      ...initial.ongoingGame.turn,
      currentPlayerIndex,
    },
  };
  return {
    ...initial,
    finished,
    visibleState,
    replay: {
      ...initial.replay,
      actions,
    },
  };
}

describe("how the game ended", () => {
  test("shows on the turn on which the game ended", () => {
    const gameEnd = getShownGameEnd(showing({}));
    expect(gameEnd?.summary).toBe("Strikeout");
    expect(gameEnd?.description).toBe("Players had three misplayed cards.");
    expect(gameEnd?.playerTimesMs).toStrictEqual([61_000, 125_000]);
    expect(getGameEndTooltipHtml(gameEnd!)).toBe(
      "<strong>Strikeout</strong><br />Players had three misplayed cards.<br />The game took: <strong>3:06</strong>",
    );
  });

  test("does not show on an earlier turn", () => {
    expect(getShownGameEnd(showing({ currentPlayerIndex: 0 }))).toBeUndefined();
  });

  test("does not show in a game that has not ended", () => {
    expect(getShownGameEnd(showing({ finished: false }))).toBeUndefined();
    expect(getGameEnd(showing({ finished: false }))).toBeUndefined();
  });

  test("is known on every turn of a finished game", () => {
    const gameEnd = getGameEnd(showing({ currentPlayerIndex: 0 }));
    expect(gameEnd?.summary).toBe("Strikeout");
  });

  test("shows without times when the server did not send them", () => {
    const gameEnd = getShownGameEnd(
      showing({
        actions: [
          {
            ...GAME_OVER,
            timing: undefined,
          },
        ],
      }),
    );
    expect(gameEnd?.playerTimesMs).toBeUndefined();
    expect(getGameEndTooltipHtml(gameEnd!)).toBe(
      "<strong>Strikeout</strong><br />Players had three misplayed cards.",
    );
  });

  test("shows how a hypothetical ended, without times", () => {
    const state = showing({});
    const gameEnd = getShownGameEnd({
      ...state,
      replay: {
        ...state.replay,
        hypothetical: {
          gameOver: {
            endCondition: "normal",
            playerIndex: undefined,
          },
        } as unknown as HypotheticalState,
      },
    });
    expect(gameEnd?.summary).toBe("Finished");
    expect(gameEnd?.durationMs).toBeUndefined();
  });

  test("has no sentence when the summary says it all", () => {
    const gameEnd = getShownGameEnd(
      showing({
        actions: [
          {
            type: "gameOver",
            endCondition: "timeout",
            playerIndex: 0,
            voters: [],
            timing: TIMING,
          },
        ],
      }),
    );
    expect(gameEnd?.summary).toBe("Alice ran out of time");
    expect(getGameEndTooltipHtml(gameEnd!)).toBe(
      "<strong>Alice ran out of time</strong><br />The game took: <strong>3:06</strong>",
    );
  });
});
