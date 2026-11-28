import type { CardOrder, GameState } from "@hanabi-live/game";
import { getDefaultMetadata } from "@hanabi-live/game";
import { describe, expect, test, vi } from "vitest";
import type { State } from "../types/State.ts";

vi.mock("../ui/UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("../../modals.ts", () => ({}));
vi.mock("../../Globals.ts", () => ({
  globals: {},
}));
vi.mock("../ui/arrows.ts", () => ({}));
vi.mock("../ui/getCardOrStackBase.ts", () => ({}));
vi.mock("../ui/konvaHelpers.ts", () => ({}));
vi.mock("../../utils.ts", () => ({
  getHtmlElement: vi.fn(),
  getHtmlInputElement: vi.fn(),
}));
const { initialState } =
  await import("../reducers/initialStates/initialState.ts");
const { getDiscardRows } = await import("./screenView.ts");

function withDiscards(
  gameState: GameState,
  orders: readonly number[],
): GameState {
  return {
    ...gameState,
    discardStacks: gameState.discardStacks.map((_stack, suitIndex) =>
      suitIndex === 0 ? (orders as readonly CardOrder[]) : [],
    ) as unknown as GameState["discardStacks"],
  };
}

describe("getDiscardRows", () => {
  test("links only the cards that the game discarded before a hypothetical", () => {
    const initial = initialState(getDefaultMetadata(5));
    const start = withDiscards(initial.ongoingGame, [0]);
    const shown = withDiscards(initial.ongoingGame, [0, 1]);
    const state: State = {
      ...initial,
      visibleState: shown,
      replay: {
        ...initial.replay,
        hypothetical: {
          ongoing: shown,
          states: [start, shown],
          showDrawnCards: false,
          drawnCardsInHypothetical: [],
          morphedIdentities: [],
          startingPlayerIndex: undefined,
          deducedFromShownIdentities: false,
        },
      },
    };

    const linked = new Map(
      getDiscardRows(state)
        .flat()
        .map((card) => [card.order, card.linked]),
    );
    expect(linked).toEqual(
      new Map([
        [0, true],
        [1, false],
      ]),
    );
  });
});
