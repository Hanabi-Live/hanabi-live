import { describe, expect, test, vi } from "vitest";
import type { State } from "../../../types/State.ts";

vi.mock("../../UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("../../arrows.ts", () => ({}));
vi.mock("../../clues.ts", () => ({}));
vi.mock("../../hypotheticalHands.ts", () => ({}));
vi.mock("../../turn.ts", () => ({}));
const { shouldEnableEnterHypoButton } = await import("./hypotheticalView.ts");

/** A solo replay that shows a turn with the given current player. */
function soloReplayState(currentPlayerIndex: number | undefined): State {
  return {
    replay: {
      shared: undefined,
      segment: 10,
    },
    visibleState: {
      turn: {
        currentPlayerIndex,
      },
    },
  } as unknown as State;
}

describe("shouldEnableEnterHypoButton", () => {
  test("enables the button on a turn of a solo replay that has a current player", () => {
    expect(shouldEnableEnterHypoButton(soloReplayState(1))).toBe(true);
  });

  test("disables the button on a turn of a solo replay after the game ended", () => {
    // No player has a turn there, so a hypothetical cannot start.
    expect(shouldEnableEnterHypoButton(soloReplayState(undefined))).toBe(false);
  });
});
