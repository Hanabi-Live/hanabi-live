// @vitest-environment jsdom

import { store } from "@hanabi-live/client-core/store.ts";
import type { CardOrder, Rank } from "@hanabi-live/game";
import { DEFAULT_VARIANT_RECIPE, getVariantByRecipe } from "@hanabi-live/game";
import { cleanup, render } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { GameEnd } from "../gameEnd.ts";
import type { CardNotes } from "./CardNote.tsx";
import type { getDiscardRows } from "./screenView.ts";

type DiscardView = ReturnType<typeof getDiscardRows>[number][number];

/** A stand-in for jsdom, which has no layout. So nothing changes size. */
class NoResizeObserver {
  readonly observe = vi.fn();
  readonly disconnect = vi.fn();
}

vi.stubGlobal("ResizeObserver", NoResizeObserver);

vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
vi.mock("../oldUi/UiGlobals.ts", () => ({
  globals: {},
}));
const { PlayArea, DiscardPile } = await import("./SharedCards.tsx");

/** The pile ignores clicks in these tests. */
function doNothing() {
  // Nothing to do.
}

const notes: CardNotes = {
  notesHtml: new Map(),
  unreadNotes: new Set(),
  noteCard: undefined,
  onRightClickCard: undefined,
  onCloseNote: doNothing,
};

function discard(order: number, rank: Rank): DiscardView {
  return {
    order: order as CardOrder,
    suitIndex: 0,
    rank,
  };
}

function pile(rows: ReadonlyArray<readonly DiscardView[]>, atMaxClues = false) {
  return (
    <Provider store={store}>
      <DiscardPile
        atMaxClues={atMaxClues}
        cardWidth={50}
        colorblindMode={false}
        doubleDiscard={false}
        movedCard={undefined}
        notes={notes}
        onShowDiscard={doNothing}
        queueing={false}
        realLifeMode={false}
        reducedMotion={false}
        rows={rows}
        variant={getVariantByRecipe(DEFAULT_VARIANT_RECIPE)}
        zoneState="idle"
      />
    </Provider>
  );
}

afterEach(cleanup);

/** Jsdom has no animations, so this records the animations that start. */
function stubAnimate() {
  const animate = vi.fn(() => ({
    cancel: doNothing,
    addEventListener: doNothing,
  }));
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    value: animate,
  });
  return animate;
}

describe("DiscardPile", () => {
  test("the pile pulses when the team gets to max clues", () => {
    const animate = stubAnimate();
    const { rerender } = render(pile([]));
    expect(animate).not.toHaveBeenCalled();

    rerender(pile([], true));
    expect(animate).toHaveBeenCalled();
  });

  test("the pile does not pulse when the screen opens at max clues", () => {
    const animate = stubAnimate();
    render(pile([], true));
    expect(animate).not.toHaveBeenCalled();
  });

  test("a card stays the same element when a lower rank joins its row", () => {
    const { container, rerender } = render(pile([[discard(10, 3)]]));
    const card = container.querySelector('[data-card-order="10"]');
    expect(card).not.toBeNull();

    rerender(pile([[discard(12, 1), discard(10, 3)]]));
    expect(container.querySelector('[data-card-order="10"]')).toBe(card);
  });
});

const gameEnd: GameEnd = {
  summary: "Strikeout",
  endCondition: "strikeout",
  description: undefined,
  playerTimesMs: undefined,
  durationMs: undefined,
};

function playArea(end: GameEnd | undefined) {
  const variant = getVariantByRecipe(DEFAULT_VARIANT_RECIPE);
  return (
    <Provider store={store}>
      <PlayArea
        cardWidth={50}
        colorblindMode={false}
        deck={{
          cardsInDeck: 1,
          turnsLeft: undefined,
          deckPlays: false,
          play: undefined,
          empathy: undefined,
          onHoldEmpathy: doNothing,
          showPossibleCards: false,
          handCardWidth: 50,
          colorblindMode: false,
          variant,
          reducedMotion: false,
        }}
        gameEnd={end}
        hole={undefined}
        movedCard={undefined}
        notes={notes}
        queueing={false}
        stacks={[]}
        tokens={undefined}
        variant={variant}
        zoneState="idle"
      />
    </Provider>
  );
}

describe("PlayArea", () => {
  test("the result of the game turns over when the game reaches its end", () => {
    const animate = stubAnimate();
    const { rerender } = render(playArea(undefined));
    expect(animate).not.toHaveBeenCalled();

    rerender(playArea(gameEnd));
    expect(animate).toHaveBeenCalledTimes(1);
  });

  test("the result of the game does not turn over when the screen opens on it", () => {
    const animate = stubAnimate();
    render(playArea(gameEnd));
    expect(animate).not.toHaveBeenCalled();
  });
});
