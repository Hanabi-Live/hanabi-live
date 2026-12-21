// @vitest-environment jsdom

import { DEFAULT_VARIANT_RECIPE, getVariantByRecipe } from "@hanabi-live/game";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import type { GameEnd } from "../gameEnd.ts";
import { StoreProvider } from "../test/StoreProvider.tsx";
import { stubAnimate } from "../test/stubAnimate.ts";
import { TableDeck } from "./Deck.tsx";

/** The deck ignores presses in these tests. */
function doNothing() {
  // Nothing to do.
}

afterEach(cleanup);

const gameEnd: GameEnd = {
  summary: "Strikeout",
  endCondition: "strikeout",
  description: undefined,
  playerTimesMs: undefined,
  durationMs: undefined,
};

function tableDeck(end: GameEnd | undefined) {
  const variant = getVariantByRecipe(DEFAULT_VARIANT_RECIPE);
  return (
    <TableDeck
      cardWidth={50}
      deck={{
        cardsInDeck: 1,
        turnsLeft: undefined,
        deckPlays: false,
        play: undefined,
        empathy: undefined,
        onHoldEmpathy: doNothing,
        showPossibleCards: false,
        handCardWidth: 50,
        variant,
      }}
      gameEnd={end}
    />
  );
}

describe("TableDeck", () => {
  test("the result of the game turns over when the game reaches its end", () => {
    const animations = stubAnimate();
    const { rerender } = render(tableDeck(undefined), {
      wrapper: StoreProvider,
    });
    expect(animations).toHaveLength(0);

    rerender(tableDeck(gameEnd));
    expect(animations).toHaveLength(1);
  });

  test("the result of the game does not turn over when the screen opens on it", () => {
    const animations = stubAnimate();
    render(tableDeck(gameEnd), { wrapper: StoreProvider });
    expect(animations).toHaveLength(0);
  });
});
