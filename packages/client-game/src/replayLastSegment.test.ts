import type { PromptModal } from "@hanabi-live/client-core/promptModalSlice.ts";
import type { GameAction } from "@hanabi-live/game";
import { getDefaultMetadata } from "@hanabi-live/game";
import { describe, expect, test, vi } from "vitest";
import type { State } from "./types/State.ts";

vi.mock("./oldUi/UiGlobals.ts", () => ({
  globals: {},
}));
const showPrompt = vi.hoisted(() =>
  vi.fn<(prompt: PromptModal, onSubmit: (answer: string) => void) => void>(),
);
vi.mock("@hanabi-live/client-core/modals.ts", () => ({ showPrompt }));
// The leader's steps through a hypothetical send the place that they show to the server.
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    connection: {
      send: vi.fn(),
    },
  },
}));
vi.mock("./oldUi/arrows.ts", () => ({}));
vi.mock("./oldUi/getCardOrStackBase.ts", () => ({}));
vi.mock("./oldUi/konvaHelpers.ts", () => ({}));
vi.mock("@hanabi-live/client-core/utils.ts", () => ({
  getHtmlElement: vi.fn(),
  getHtmlInputElement: vi.fn(),
}));
const { initialState } =
  await import("./reducers/initialStates/initialState.ts");
const replay = await import("./replay.ts");
const { store } = await import("@hanabi-live/client-core/store.ts");
const { gameStarted } = await import("./gameSlice.ts");
const { newUiShownChanged } = await import("./newUi/newUiSlice.ts");

const FINAL_SEGMENT = 3;

function finishedGame(actions: readonly GameAction[]): State {
  const initial = initialState(getDefaultMetadata(2));
  return {
    ...initial,
    ongoingGame: {
      ...initial.ongoingGame,
      turn: {
        ...initial.ongoingGame.turn,
        segment: FINAL_SEGMENT,
      },
    },
    replay: {
      ...initial.replay,
      actions,
    },
  };
}

const playerTimes: GameAction = {
  type: "playerTimes",
  playerTimesMs: [0, 0],
  durationMs: 0,
};

describe("the last segment of the replay controls", () => {
  test("the New UI skips the segment that only adds the players' times", () => {
    expect(replay.getLastSegment(finishedGame([playerTimes]), true)).toBe(
      FINAL_SEGMENT - 1,
    );
  });

  test("the classic screen shows the players' times", () => {
    expect(replay.getLastSegment(finishedGame([playerTimes]), false)).toBe(
      FINAL_SEGMENT,
    );
  });

  test("the New UI keeps a segment that is not the players' times", () => {
    const gameOver: GameAction = {
      type: "gameOver",
      endCondition: "terminatedByPlayer",
      playerIndex: 0,
      voters: [],
    };
    expect(replay.getLastSegment(finishedGame([gameOver]), true)).toBe(
      FINAL_SEGMENT,
    );
  });
});

describe("the turn prompt", () => {
  test("the New UI does not offer the segment that only adds the players' times", () => {
    // The New UI shows the last turn of the replay.
    const game = finishedGame([playerTimes]);
    store.dispatch(
      gameStarted({
        ...game,
        finished: true,
        replay: {
          ...game.replay,
          segment: FINAL_SEGMENT - 1,
        },
      }),
    );
    store.dispatch(newUiShownChanged(true));

    replay.promptTurn();

    const [prompt] = showPrompt.mock.lastCall!;
    expect(prompt).toMatchObject({
      value: FINAL_SEGMENT.toString(),
      max: FINAL_SEGMENT.toString(),
    });
  });
});
