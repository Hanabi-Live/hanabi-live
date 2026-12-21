import type { CardIdentity, CardOrder, PlayerIndex } from "@hanabi-live/game";
import {
  gameReducer,
  getDefaultMetadata,
  getDefaultVariant,
  getInitialGameState,
  getVariantByRecipe,
  newColorClue,
  newRankClue,
} from "@hanabi-live/game";
import { draw, rankClue } from "@hanabi-live/game/testing";
import { describe, expect, test, vi } from "vitest";
import type { State } from "../types/State.ts";

vi.mock("@hanabi-live/client-core/joinedTable.ts", () => ({
  getJoinedTableId: () => 42,
  getTableId: () => 42,
}));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    connection: {
      send: vi.fn(),
    },
  },
}));
const { initialState } =
  await import("../reducers/initialStates/initialState.ts");
const { getClueTouches, getTouchedCards } = await import("./clueTouches.ts");

/**
 * A 2-player game that we play in, in a hypothetical of our own. We hold the cards 0 to 4, and a
 * clue told us that card 0 is a 3. We see the cards 5 to 9 of the other player.
 */
function hypotheticalInOurGame(): State {
  const metadata = {
    ...getDefaultMetadata(2),
    ourPlayerIndex: 0 as PlayerIndex,
  };
  let dealt = getInitialGameState(metadata);
  for (let order = 0; order < 10; order++) {
    dealt = gameReducer(
      dealt,
      draw(order < 5 ? 0 : 1, order),
      "seat",
      metadata,
    );
  }
  dealt = gameReducer(dealt, rankClue(3, 1, [0], 0), "seat", metadata);
  const initial = initialState(metadata);
  const hypothetical = {
    ongoing: dealt,
    states: [dealt],
    showDrawnCards: false,
    drawnCardsInHypothetical: [],
    morphedIdentities: [],
    cardIdentities: [],
    startingPlayerIndex: 0 as PlayerIndex,
    deducedFromShownIdentities: false,
    gameOver: undefined,
  };
  return {
    ...initial,
    playing: true,
    ongoingGame: dealt,
    visibleState: dealt,
    cardIdentities: initial.cardIdentities.map((identity, order) =>
      order === 0
        ? {
            suitIndex: undefined,
            rank: 3,
          }
        : identity,
    ),
    replay: {
      ...initial.replay,
      segment: 0,
      states: [dealt],
      ownHypothetical: hypothetical,
      hypothetical,
    },
  };
}

test("a clue in a hypothetical touches our card whose rank a clue told us", () => {
  const state = hypotheticalInOurGame();
  const variant = getVariantByRecipe(state.metadata.options.variantRecipe);
  expect(getClueTouches(state, variant, 0, newRankClue(3))).toEqual([
    0 as CardOrder,
  ]);
  expect(getClueTouches(state, variant, 0, newRankClue(4))).toEqual([]);
});

describe("getTouchedCards", () => {
  const VARIANT = getDefaultVariant();
  const hand = [0, 1, 2] as CardOrder[];
  const identities = [
    {
      suitIndex: 0,
      rank: 1,
    },
    {
      suitIndex: 1,
      rank: 1,
    },
    {
      suitIndex: 0,
      rank: 3,
    },
  ] as CardIdentity[];

  test("finds the cards of a rank", () => {
    expect(
      getTouchedCards(VARIANT, hand, identities, newRankClue(1)),
    ).toStrictEqual([0, 1]);
  });

  test("finds the cards of a color", () => {
    const red = VARIANT.clueColors[0]!;
    expect(
      getTouchedCards(VARIANT, hand, identities, newColorClue(red)),
    ).toStrictEqual([0, 2]);
  });

  test("skips cards that the viewer cannot see", () => {
    const unknown = [
      {
        suitIndex: undefined,
        rank: undefined,
      },
      ...identities.slice(1),
    ] as CardIdentity[];
    expect(
      getTouchedCards(VARIANT, hand, unknown, newRankClue(1)),
    ).toStrictEqual([1]);
  });
});
