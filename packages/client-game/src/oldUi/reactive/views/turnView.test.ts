import { describe, expect, test, vi } from "vitest";

vi.mock("../../UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("../../turn.ts", () => ({ resetSelectedClue: vi.fn() }));
const { globals } = await import("../../UiGlobals.ts");
const turn = await import("../../turn.ts");
const { onOngoingTurnChanged } = await import("./turnView.ts");

describe("onOngoingTurnChanged", () => {
  test("keeps the clue that we choose in our own hypothetical during a game", () => {
    // Another player moved in the game while we are in a hypothetical of our own.
    const hypothetical = {};
    Object.assign(globals, {
      metadata: {
        ourPlayerIndex: 0,
      },
      state: {
        playing: true,
        ongoingGame: {
          turn: {
            currentPlayerIndex: 1,
          },
        },
        replay: {
          hypothetical,
          ownHypothetical: hypothetical,
          shared: undefined,
        },
      },
    });

    onOngoingTurnChanged();

    expect(turn.resetSelectedClue).not.toHaveBeenCalled();
  });
});
