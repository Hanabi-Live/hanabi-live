import { isReducedMotion } from "@hanabi-live/client-core/fade.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type {
  CardOrder,
  GameState,
  StackDirection,
  SuitIndex,
} from "@hanabi-live/game";
import { hasReversedSuits } from "@hanabi-live/game";
import equal from "fast-deep-equal";
import type Konva from "konva";
import { getStackBase } from "../../../cardOrders.ts";
import { CARD_ANIMATION_LENGTH_SECONDS } from "../../../constants.ts";
import type { ScoreState } from "../../../scoreEvents.ts";
import { getScoreEvents } from "../../../scoreEvents.ts";
import {
  getStackDirectionLabel,
  getSudokuStackLabels,
} from "../../../stackLabels.ts";
import { skipsDecorativeAnimation } from "../../decorativeAnimation.ts";
import { getPlayStack } from "../../getPlayStack.ts";
import type { HanabiCard } from "../../HanabiCard.ts";
import type { LayoutChild } from "../../LayoutChild.ts";
import {
  startEmptyDeckAnimation,
  startMaxScoreDropAnimation,
  stopMaxScoreDropAnimation,
} from "../../signalAnimations.ts";
import { startStackCompleteAnimation } from "../../stackCompleteAnimation.ts";
import { globals } from "../../UiGlobals.ts";
import { updateCardVisuals } from "./cardsView.ts";

export function onPlayStackDirectionsChanged(
  directions: readonly StackDirection[],
  previousDirections: readonly StackDirection[] | undefined,
): void {
  if (!hasReversedSuits(globals.variant)) {
    return;
  }

  // Update the stack directions (which are only used in the "Up or Down" and "Reversed" variants).
  for (const [i, direction] of directions.entries()) {
    if (
      previousDirections !== undefined
      && direction === previousDirections[i]
    ) {
      continue;
    }

    const text = getStackDirectionLabel(
      globals.variant,
      i as SuitIndex,
      direction,
    );
    globals.elements.suitLabelTexts[i]!.fitText(text);

    const visibleCardsOfThisSuit = globals.deck.filter(
      (card) => card.visibleSuitIndex === i,
    );
    for (const card of visibleCardsOfThisSuit) {
      const suitIndex = i as SuitIndex;
      card.setDirectionArrow(suitIndex, direction);
    }
  }
  globals.layers.UI.batchDraw();
}

export function onHandsChanged(hands: GameState["hands"]): void {
  syncChildren(
    hands,
    (i) => globals.elements.playerHands[i] as unknown as Konva.Container,
    (card, i) => {
      card.animateToPlayerHand(i);
    },
  );

  globals.layers.card.batchDraw();
}

export function onDiscardStacksChanged(
  discardStacks: GameState["discardStacks"],
): void {
  syncChildren(
    discardStacks,
    (i) => {
      const suit = globals.variant.suits[i]!;
      return globals.elements.discardStacks.get(suit)!;
    },
    (card) => {
      if (card.state.isMisplayed) {
        card.layout.doMisplayAnimation = true;
      }
      card.animateToDiscardPile();
    },
  );

  globals.layers.card.batchDraw();
}

/**
 * Shows the changes of the score on a move: a card that completes its play stack, the finale, a
 * lost card that lowers the maximum score, and the last card that leaves the deck.
 */
export function onScoreChanged(
  data: ScoreState,
  previousData: ScoreState | undefined,
): void {
  if (previousData === undefined) {
    return;
  }
  if (data.stats.maxScore !== previousData.stats.maxScore) {
    stopMaxScoreDropAnimation();
  }
  const events = getScoreEvents(previousData, data, globals.variant);

  // Show when the last card leaves the deck, since each player then has one turn left. Skip this in
  // a replay, or with reduced motion.
  if (
    events.emptyDeck
    && !globals.animateFast
    && !isReducedMotion()
    && globals.state.replay.segment === undefined
  ) {
    startEmptyDeckAnimation(CARD_ANIMATION_LENGTH_SECONDS);
  }

  // Show the rest only in a game in progress, not in a replay (unless the `animations()` console
  // command is on), and not with reduced motion.
  if (skipsDecorativeAnimation()) {
    return;
  }

  const { completedSuitIndex, maxScoreDrop } = events;
  const completingCard =
    completedSuitIndex === undefined
      ? undefined
      : globals.deck[data.playStacks[completedSuitIndex]!.at(-1)!];
  if (completedSuitIndex !== undefined && completingCard !== undefined) {
    const { layout } = completingCard;
    layout.stopAnimations();
    layout.stackCompleteAnimation = startStackCompleteAnimation(
      layout,
      getPlayStack(completedSuitIndex),
      events.previousClueTokens,
      events.perfectScore,
      () => {
        layout.stackCompleteAnimation = undefined;
      },
    );
  }

  if (maxScoreDrop === undefined) {
    return;
  }
  const layoutChild =
    maxScoreDrop.lostCard === undefined
      ? undefined
      : globals.deck[maxScoreDrop.lostCard]?.layout;
  const delay =
    layoutChild?.misplayAnimation?.seconds ?? CARD_ANIMATION_LENGTH_SECONDS;
  startMaxScoreDropAnimation(layoutChild, previousData.stats.maxScore, delay);
}

export function onPlayStacksChanged(
  playStacks: GameState["playStacks"],
  previousPlayStacks: GameState["playStacks"] | undefined,
): void {
  syncChildren(playStacks, getPlayStack, (card) => {
    card.animateToPlayStacks();
  });

  for (const [suitIndex, stack] of playStacks.entries()) {
    if (
      previousPlayStacks !== undefined
      && equal(stack, previousPlayStacks[suitIndex])
    ) {
      continue;
    }

    const playStack = getPlayStack(suitIndex);
    playStack.hideCardsUnderneathTheTopCard();
  }

  if (globals.variant.sudoku) {
    const labels = getSudokuStackLabels(
      globals.variant,
      playStacks,
      globals.state.visibleState!.playStackStarts,
    );
    for (const [suitIndex, text] of labels.entries()) {
      globals.elements.suitLabelTexts[suitIndex]?.fitText(text);
    }
  }

  globals.layers.card.batchDraw();
}

export function onHoleChanged(hole: readonly CardOrder[]): void {
  // Only a "Throw It in a Hole" variant has the hole. The first call, when the screen is drawn,
  // must put the cards in it too. Otherwise, the next play would move each of them there again.
  const holeStack = globals.elements.playStacks.get("hole");
  if (holeStack === undefined) {
    return;
  }
  syncChildren(
    [hole],
    () => holeStack,
    (card) => {
      card.animateToHole();
    },
  );

  globals.layers.card.batchDraw();
}

export function updatePlayStackVisuals(): void {
  for (const suitIndex of globals.variant.suits.keys()) {
    updateCardVisuals(getStackBase(globals.variant, suitIndex as SuitIndex));
  }
}

function syncChildren(
  collections: ReadonlyArray<readonly CardOrder[]>,
  getCollectionUi: (i: number) => Konva.Container,
  addToCollectionUi: (card: HanabiCard, i: number) => void,
) {
  for (const [i, collection] of collections.entries()) {
    // eslint-disable-next-line func-style
    const getCurrentSorting = () =>
      ([...getCollectionUi(i).children] as LayoutChild[])
        .map((layoutChild) => layoutChild.card)
        .filter((card) => !card.isStackBase)
        .map((card) => card.order);

    let current = getCurrentSorting();

    // Remove the elements that were removed.
    const removedCardOrders = current.filter((n) => !collection.includes(n));
    const removedCards = removedCardOrders.map(getCard);
    for (const card of removedCards) {
      const realState =
        store.getState().game.current?.visibleState?.deck[card!.order];
      if (realState === undefined || realState.location === "deck") {
        card!.animateToDeck();
      } else {
        card!.removeLayoutChildFromParent();
      }
    }

    // Add the elements that were added.
    const addedCardOrders = collection.filter((n) => !current.includes(n));
    const addedCards = addedCardOrders.map(getCard);
    for (const card of addedCards) {
      addToCollectionUi(card!, i);
    }

    // Reorder the elements to match the collection.
    for (const [pos, order] of collection.entries()) {
      current = getCurrentSorting();
      if (current.length !== collection.length) {
        throw new Error("The UI collection is out of sync with the state.");
      }

      const card = getCard(order)!;
      const layoutChild = card.parent as unknown as LayoutChild;
      let sourcePosition = current.indexOf(order);
      while (sourcePosition < pos) {
        layoutChild.moveUp();
        sourcePosition++;
      }
      while (sourcePosition > pos) {
        layoutChild.moveDown();
        sourcePosition--;
      }
    }

    // Verify the final result.
    current = getCurrentSorting();
    if (!equal(current, collection)) {
      throw new Error("The UI collection is out of sync with the state.");
    }
  }
}

function getCard(order: CardOrder): HanabiCard | undefined {
  return globals.deck[order];
}
