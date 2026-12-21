import type { CardOrder, GameState } from "@hanabi-live/game";
import {
  getDefaultMetadata,
  getDefaultVariant,
  getInitialCardState,
  getInitialGameState,
  getVariantByRecipe,
} from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import { getTurnWarning } from "./turnWarning.ts";

const VARIANT = getDefaultVariant();

describe("getTurnWarning", () => {
  const initial = getInitialGameState(getDefaultMetadata(2));
  const card = getInitialCardState(0 as CardOrder, VARIANT, 2);

  /** The current player holds two cards, and the team has some clues. */
  function withHand(
    numClued: number,
    changes: Partial<GameState> = {},
  ): GameState {
    return {
      ...initial,
      clueTokens: 4,
      hands: [[0, 1], []] as unknown as GameState["hands"],
      deck: [0, 1].map((order) => ({
        ...card,
        order: order as CardOrder,
        numPositiveClues: order < numClued ? 1 : 0,
      })),
      ...changes,
    };
  }

  test("warns when every card in the hand is clued", () => {
    expect(getTurnWarning(withHand(2), VARIANT, true)).toBe("locked");
    expect(getTurnWarning(withHand(1), VARIANT, true)).toBeUndefined();
  });

  test("warns of a double discard", () => {
    const state = withHand(1);
    expect(
      getTurnWarning(
        {
          ...state,
          stats: {
            ...state.stats,
            doubleDiscardCard: 5 as CardOrder,
          },
        },
        VARIANT,
        true,
      ),
    ).toBe("doubleDiscard");
  });

  test("warns when the team cannot clue, before the other warnings", () => {
    expect(getTurnWarning(withHand(2, { clueTokens: 0 }), VARIANT, true)).toBe(
      "noClues",
    );
  });

  test("warns at the maximum clues, before the other warnings", () => {
    expect(
      getTurnWarning(
        withHand(2, { clueTokens: initial.clueTokens }),
        VARIANT,
        false,
      ),
    ).toBe("maxClues");
  });

  test("warns at the maximum clues in a variant with an inverted suit", () => {
    // The rules allow a discard at 8 clues there, because a discard can play an orange card.
    expect(
      getTurnWarning(
        withHand(2, { clueTokens: initial.clueTokens }),
        getVariantByRecipe("r-y-g-b-p-or"),
        true,
      ),
    ).toBe("locked");
  });

  test("leaves out the H-Group warnings for a player who does not follow them", () => {
    expect(getTurnWarning(withHand(2), VARIANT, false)).toBeUndefined();
  });
});
