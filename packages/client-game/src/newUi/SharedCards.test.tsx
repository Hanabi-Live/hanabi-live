// @vitest-environment jsdom

import { store } from "@hanabi-live/client-core/store.ts";
import type { CardOrder, Rank } from "@hanabi-live/game";
import {
  DEFAULT_VARIANT_RECIPE,
  getCardCounts,
  getVariantByRecipe,
} from "@hanabi-live/game";
import { cleanup, render } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { GameEnd } from "../gameEnd.ts";
import { stubAnimate } from "../test/stubAnimate.ts";
import type { CardNotes } from "./CardNote.tsx";
import type { MovedCard } from "./SharedCards.tsx";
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

function pile(
  rows: ReadonlyArray<readonly DiscardView[]>,
  {
    atMaxClues = false,
    movedCard,
  }: { atMaxClues?: boolean; movedCard?: MovedCard } = {},
) {
  return (
    <Provider store={store}>
      <DiscardPile
        atMaxClues={atMaxClues}
        cardCounts={getCardCounts(getVariantByRecipe(DEFAULT_VARIANT_RECIPE))}
        cardWidth={50}
        colorblindMode={false}
        doubleDiscard={false}
        movedCard={movedCard}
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

describe("DiscardPile", () => {
  test("the pile pulses when the team gets to max clues", () => {
    const animations = stubAnimate();
    const { rerender } = render(pile([]));
    expect(animations).toHaveLength(0);

    rerender(pile([], { atMaxClues: true }));
    expect(animations).not.toHaveLength(0);
  });

  test("the pile does not pulse when the screen opens at max clues", () => {
    const animations = stubAnimate();
    render(pile([], { atMaxClues: true }));
    expect(animations).toHaveLength(0);
  });

  test("a card stays the same element when a lower rank joins its row", () => {
    const { container, rerender } = render(pile([[discard(10, 3)]]));
    const card = container.querySelector('[data-card-order="10"]');
    expect(card).not.toBeNull();

    rerender(pile([[discard(12, 1), discard(10, 3)]]));
    expect(container.querySelector('[data-card-order="10"]')).toBe(card);
  });

  test("the outline of a moved card goes around the part that shows below the row under it", () => {
    // The second copy of the 1 is in the second column. In the row below, a 1 in the first column
    // covers the left side of its bottom, so its bottom right still shows.
    const { container } = render(
      pile([[discard(0, 1), discard(1, 1)], [discard(2, 1)]], {
        movedCard: {
          order: 1 as CardOrder,
          slot: 1,
          playerName: "Alice",
          label: undefined,
        },
      }),
    );
    const card = container.querySelector('[data-card-order="1"]');
    const outline = card?.querySelector<SVGSVGElement>(
      "[data-moved-card-marker]",
    );
    expect(outline).not.toBeNull();

    // The outline goes around two parts: the top of the card above the row below, and the bottom
    // right of the card beside the card in the row below.
    const outlineLeft = Number(outline?.style.left.replace("px", ""));
    const parts = [...(outline?.querySelectorAll('rect[fill="black"]') ?? [])];
    expect(parts).toHaveLength(2);
    const partLefts = parts.map(
      (part) => Number(part.getAttribute("x")) + outlineLeft,
    );
    expect(partLefts.some((left) => left > 0)).toBe(true);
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
    const animations = stubAnimate();
    const { rerender } = render(playArea(undefined));
    expect(animations).toHaveLength(0);

    rerender(playArea(gameEnd));
    expect(animations).toHaveLength(1);
  });

  test("the result of the game does not turn over when the screen opens on it", () => {
    const animations = stubAnimate();
    render(playArea(gameEnd));
    expect(animations).toHaveLength(0);
  });
});
