// Functions related to deck information: total cards, drawing cards

import { sumArray } from "complete-common";
import { getMetadataVariant } from "../gameData.ts";
import { MAX_RANK, MIN_RANK, START_CARD_RANK } from "../generated/protocol.ts";
import type { CardState } from "../interfaces/CardState.ts";
import type { GameMetadata } from "../interfaces/GameMetadata.ts";
import type { Suit } from "../interfaces/Suit.ts";
import type { Variant } from "../interfaces/Variant.ts";
import type { NumPlayers } from "../types/NumPlayers.ts";
import type { Rank } from "../types/Rank.ts";
import type { SuitIndex } from "../types/SuitIndex.ts";
import { isCardDiscarded, isCardPlayed } from "./cardState.ts";
import { getCardsPerHand } from "./hand.ts";

export function getTotalCardsInDeck(variant: Variant): number {
  const suitCounts = variant.suits.map((suit) =>
    getTotalCardsInSuit(variant, suit),
  );

  return sumArray(suitCounts);
}

function getTotalCardsInSuit(variant: Variant, suit: Suit): number {
  return sumArray(
    variant.ranks.map((rank) => getNumCopiesOfCard(suit, rank, variant)),
  );
}

/**
 * Returns how many copies of this card should exist in the deck.
 *
 * This implementation mirrors the native deck rules in "server/engine/src/catalog.rs".
 */
export function getNumCopiesOfCard(
  suit: Suit,
  rank: Rank,
  variant: Variant,
): number {
  if (suit.oneOfEach || variant.criticalRanks.includes(rank)) {
    return 1;
  }

  // An abundant rank has one more copy in each suit.
  const extraCopies = variant.abundantRanks.includes(rank) ? 1 : 0;
  return getUsualNumCopiesOfCard(suit, rank, variant) + extraCopies;
}

/** The copies of a card in a suit that is not dark, of a rank that is not critical or abundant. */
function getUsualNumCopiesOfCard(
  suit: Suit,
  rank: Rank,
  variant: Variant,
): number {
  // Sudoku always has 2 cards.
  if (variant.sudoku) {
    return 2;
  }

  switch (rank) {
    case MIN_RANK: {
      if (variant.upOrDown || suit.reversed) {
        return 1;
      }

      if (variant.scarceOnes) {
        return 2;
      }

      return 3;
    }

    case MAX_RANK: {
      return suit.reversed ? 3 : 1;
    }

    case START_CARD_RANK: {
      if (variant.upOrDown) {
        return 1;
      }

      throw new Error(
        "Attempted to add a START card to a variant that is not Up or Down.",
      );
    }

    // The ranks between the lowest and the highest.
    default: {
      return 2;
    }
  }
}

/**
 * How many copies of each card the deck of a game has, indexed by suit index, then rank. It is
 * usually the variant's deck, but an imported game can have other copies of the variant's cards.
 */
export type CardCounts = ReadonlyArray<readonly number[]>;

/**
 * Returns how many copies of each card a deck has. Without `deckCards`, it is the deck of the
 * variant.
 */
export function getCardCounts(
  variant: Variant,
  deckCards?: ReadonlyArray<{
    readonly suitIndex: number;
    readonly rank: number;
  }>,
): CardCounts {
  const cardCounts = variant.suits.map((suit) => {
    const counts: number[] = [];
    for (const rank of variant.ranks) {
      counts[rank] =
        deckCards === undefined ? getNumCopiesOfCard(suit, rank, variant) : 0;
    }
    return counts;
  });
  if (deckCards === undefined) {
    return cardCounts;
  }

  for (const card of deckCards) {
    const counts = cardCounts[card.suitIndex];
    if (counts !== undefined) {
      counts[card.rank] = (counts[card.rank] ?? 0) + 1;
    }
  }

  return cardCounts;
}

/** Returns how many copies of a card the deck has. */
export function getNumCopiesInDeck(
  cardCounts: CardCounts,
  suitIndex: SuitIndex,
  rank: Rank,
): number {
  return cardCounts[suitIndex]?.[rank] ?? 0;
}

/** Returns how many cards of a specific suit/rank have already been discarded. */
export function getNumDiscardedCopiesOfCard(
  deck: readonly CardState[],
  suitIndex: SuitIndex,
  rank: Rank,
): number {
  let numDiscardedCopiesOfCard = 0;

  for (const cardState of deck) {
    if (
      cardState.suitIndex === suitIndex
      && cardState.rank === rank
      && isCardDiscarded(cardState)
    ) {
      numDiscardedCopiesOfCard++;
    }
  }

  return numDiscardedCopiesOfCard;
}

export function getStartingDeckSize(
  numPlayers: NumPlayers,
  cardsPerHand: number,
  variant: Variant,
): number {
  const totalCardsInDeck = getTotalCardsInDeck(variant);
  const initialCardsDrawn = cardsPerHand * numPlayers;
  return totalCardsInDeck - initialCardsDrawn;
}

export function isInitialDealFinished(
  currentDeckSize: number,
  metadata: GameMetadata,
): boolean {
  return (
    currentDeckSize
    === getStartingDeckSize(
      metadata.options.numPlayers,
      getCardsPerHand(metadata.options),
      getMetadataVariant(metadata),
    )
  );
}

export function getDiscardHelpers(
  cardCounts: CardCounts,
  deck: readonly CardState[],
): {
  isLastCopy: (suitIndex: SuitIndex, rank: Rank) => boolean;
  isAllDiscarded: (suitIndex: SuitIndex, rank: Rank) => boolean;
} {
  // eslint-disable-next-line func-style
  const total = (suitIndex: SuitIndex, rank: Rank) =>
    getNumCopiesInDeck(cardCounts, suitIndex, rank);

  // eslint-disable-next-line func-style
  const discarded = (suitIndex: SuitIndex, rank: Rank) =>
    getNumDiscardedCopiesOfCard(deck, suitIndex, rank);

  // eslint-disable-next-line func-style
  const isLastCopy = (suitIndex: SuitIndex, rank: Rank) =>
    total(suitIndex, rank) === discarded(suitIndex, rank) + 1;

  // In a hypothetical, a card can be shown as another card, so a card can have more copies than the
  // deck gives it. Then one copy can be played while as many as the variant has are discarded.
  // eslint-disable-next-line func-style
  const isAllDiscarded = (suitIndex: SuitIndex, rank: Rank) =>
    discarded(suitIndex, rank) >= total(suitIndex, rank)
    && deck.every(
      (cardState) =>
        !(
          cardState.suitIndex === suitIndex
          && cardState.rank === rank
          && isCardPlayed(cardState)
        ),
    );

  return {
    isLastCopy,
    isAllDiscarded,
  };
}

export function getAllDiscardedSetForSuit(
  variant: Variant,
  cardCounts: CardCounts,
  deck: readonly CardState[],
  suitIndex: SuitIndex,
): ReadonlySet<Rank> {
  const { isAllDiscarded } = getDiscardHelpers(cardCounts, deck);

  const allDiscardedSet = new Set<Rank>();
  for (const variantRank of variant.ranks) {
    if (isAllDiscarded(suitIndex, variantRank)) {
      allDiscardedSet.add(variantRank);
    }
  }

  return allDiscardedSet;
}
