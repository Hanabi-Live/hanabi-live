import { filterMap, iRange } from "complete-common";
import { CardStatus } from "../enums/CardStatus.ts";
import { START_CARD_RANK } from "../generated/protocol.ts";
import type { CardState } from "../interfaces/CardState.ts";
import type { GameState } from "../interfaces/GameState.ts";
import type { Variant } from "../interfaces/Variant.ts";
import type { Rank } from "../types/Rank.ts";
import type { SuitIndex } from "../types/SuitIndex.ts";
import type { SuitRankMap } from "../types/SuitRankMap.ts";
import type { SuitRankTuple } from "../types/SuitRankTuple.ts";
import type { CardCounts } from "./deck.ts";

import {
  getDiscardHelpers,
  getNumCopiesInDeck,
  getNumDiscardedCopiesOfCard,
} from "./deck.ts";
import { getNextPlayableRanks } from "./playStacks.ts";
import {
  reversibleIsCardCritical,
  reversibleIsCardNeededForMaxScore,
} from "./variants/reversible.ts";
import {
  sudokuIsCardCritical,
  sudokuIsCardNeededForMaxScore,
} from "./variants/sudoku.ts";
import {
  hasReversedSuits,
  isCardInverted,
} from "./variants/variantIdentity.ts";

/** The cards and play stacks of a game, which decide which cards are still needed. */
export type PlayStacksState = Pick<
  GameState,
  "deck" | "playStacks" | "playStackDirections" | "playStackStarts"
>;

export function getCardName(
  suitIndex: SuitIndex,
  rank: Rank,
  variant: Variant,
): string {
  const suit = variant.suits[suitIndex];
  if (suit === undefined) {
    return "unknown";
  }

  const rankName = rank === START_CARD_RANK ? "START" : rank.toString();
  return `${suit.displayName} ${rankName}`;
}

/**
 * Returns true if the card is not yet played and is still needed to be played in order to get the
 * maximum score.
 */
export function isCardNeededForMaxScore(
  suitIndex: SuitIndex | undefined,
  rank: Rank | undefined,
  stacks: PlayStacksState,
  variant: Variant,
  cardCounts: CardCounts,
): boolean {
  if (suitIndex === undefined || rank === undefined) {
    return false;
  }
  const { deck, playStacks, playStackDirections, playStackStarts } = stacks;

  // First, check to see if a copy of this card has already been played.
  const playStack = playStacks[suitIndex];
  if (playStack === undefined) {
    return false;
  }

  const playStackCards = filterMap(playStack, (order) => deck[order]);
  if (playStackCards.some((card) => card.rank === rank)) {
    return false;
  }

  // Determining if the card needs to be played in variants with reversed suits is more complicated.
  if (hasReversedSuits(variant)) {
    return reversibleIsCardNeededForMaxScore(
      suitIndex,
      rank,
      deck,
      playStacks,
      playStackDirections,
      variant,
      cardCounts,
    );
  }

  // In Sudoku, checking this is also a bit tricky, since we might be able to play higher-ranked
  // cards, even though lower ones are dead due to the ability to start stacks anywhere.
  if (variant.sudoku) {
    return sudokuIsCardNeededForMaxScore(
      suitIndex,
      rank,
      deck,
      playStackStarts,
      variant,
      cardCounts,
    );
  }

  // Second, check to see if it is still possible to play this card. (Every copy of it or of a
  // preceding card in the suit might have already been discarded.)
  const { isAllDiscarded } = getDiscardHelpers(cardCounts, deck);
  for (const neededRank of iRange(1, rank)) {
    if (isAllDiscarded(suitIndex, neededRank as Rank)) {
      // The suit is "dead", so this card does not need to be played anymore.
      return false;
    }
  }

  // By default, all cards not yet played will need to be played.
  return true;
}

export function getCardStatus(
  suitIndex: SuitIndex,
  rank: Rank,
  stacks: PlayStacksState,
  variant: Variant,
  cardCounts: CardCounts,
): CardStatus {
  const cardNeedsToBePlayed = isCardNeededForMaxScore(
    suitIndex,
    rank,
    stacks,
    variant,
    cardCounts,
  );

  if (cardNeedsToBePlayed) {
    return isCardCritical(suitIndex, rank, stacks, variant, cardCounts)
      ? CardStatus.Critical
      : CardStatus.NeedsToBePlayed;
  }

  return CardStatus.Trash;
}

/** Returns the status of every card of the variant. */
export function getCardStatusMap(
  stacks: PlayStacksState,
  variant: Variant,
  cardCounts: CardCounts,
): SuitRankMap<CardStatus> {
  const cardStatusMap: Partial<Record<SuitIndex, Record<Rank, CardStatus>>> =
    {};

  for (const i of variant.suits.keys()) {
    const suitIndex = i as SuitIndex;

    const suitStatuses: Partial<Record<Rank, CardStatus>> = {};
    for (const rank of variant.ranks) {
      suitStatuses[rank] = getCardStatus(
        suitIndex,
        rank,
        stacks,
        variant,
        cardCounts,
      );
    }

    cardStatusMap[suitIndex] = suitStatuses as Record<Rank, CardStatus>;
  }

  return cardStatusMap as SuitRankMap<CardStatus>;
}

/** This does not mirror any function on the server. */
export function isCardCritical(
  suitIndex: SuitIndex | undefined,
  rank: Rank | undefined,
  stacks: PlayStacksState,
  variant: Variant,
  cardCounts: CardCounts,
): boolean {
  if (suitIndex === undefined || rank === undefined) {
    return false;
  }
  const { deck, playStackDirections, playStackStarts } = stacks;

  if (variant.sudoku) {
    return sudokuIsCardCritical(
      suitIndex,
      rank,
      deck,
      playStackStarts,
      variant,
      cardCounts,
    );
  }

  // "Up or Down" has some special cases for critical cards.
  if (hasReversedSuits(variant)) {
    return reversibleIsCardCritical(
      suitIndex,
      rank,
      deck,
      playStackDirections,
      variant,
      cardCounts,
    );
  }

  const suit = variant.suits[suitIndex];
  if (suit === undefined) {
    return false;
  }

  const numTotal = getNumCopiesInDeck(cardCounts, suitIndex, rank);
  const numDiscarded = getNumDiscardedCopiesOfCard(deck, suitIndex, rank);
  return numTotal === numDiscarded + 1;
}

// Whether one of the card's possible identities can be played right now.
export function isCardPotentiallyPlayable(
  card: CardState,
  stacks: PlayStacksState,
  variant: Variant,
): boolean {
  return card.possibleCards.some((possibleCard) => {
    // Always consider inverted cards to be "playable".
    const [suitIndex, rank] = possibleCard;
    return (
      isCardInverted(variant, suitIndex, rank)
      || isNextOnPlayStack(possibleCard, stacks, variant)
    );
  });
}

/**
 * Whether one of the card's possible identities is the next card of its play stack. The server
 * engine ends the game when no player left to act holds such a card (`has_remaining_play`). Unlike
 * `isCardPotentiallyPlayable`, this treats inverted cards like any other card, as the engine does.
 */
export function isCardPotentiallyNextOnPlayStack(
  card: CardState,
  stacks: PlayStacksState,
  variant: Variant,
): boolean {
  return card.possibleCards.some((possibleCard) =>
    isNextOnPlayStack(possibleCard, stacks, variant),
  );
}

function isNextOnPlayStack(
  [suitIndex, rank]: SuitRankTuple,
  stacks: PlayStacksState,
  variant: Variant,
): boolean {
  const { deck, playStacks, playStackDirections, playStackStarts } = stacks;
  const playStack = playStacks[suitIndex];
  if (playStack === undefined) {
    return false;
  }

  const playStackDirection = playStackDirections[suitIndex];
  if (playStackDirection === undefined) {
    return false;
  }

  const nextRanksArray = getNextPlayableRanks(
    suitIndex,
    playStack,
    playStackDirection,
    playStackStarts,
    variant,
    deck,
  );
  return nextRanksArray.includes(rank);
}

/**
 * Whether a card with these possibilities, such as its `possibleCardsFromClues` or its
 * `possibleCardsForEmpathy`, can have the suit and rank. An undefined suit or rank matches any.
 */
export function canCardPossiblyBe(
  possibilities: readonly SuitRankTuple[],
  suitIndex: SuitIndex | undefined,
  rank: Rank | undefined,
): boolean {
  return (
    // We have nothing to check.
    (suitIndex === undefined && rank === undefined)
    || possibilities.some(
      ([s, r]) =>
        (suitIndex === undefined || suitIndex === s)
        && (rank === undefined || rank === r),
    )
  );
}

export function isAllCardPossibilitiesTrash(
  card: CardState,
  stacks: PlayStacksState,
  variant: Variant,
  cardCounts: CardCounts,
  empathy: boolean,
): boolean {
  // If we fully know the card already, just check if it's playable.
  if (!empathy && card.rank !== undefined && card.suitIndex !== undefined) {
    return !isCardNeededForMaxScore(
      card.suitIndex,
      card.rank,
      stacks,
      variant,
      cardCounts,
    );
  }

  // Otherwise, check based on possibilities from clues/deduction.
  const possibilities = empathy
    ? card.possibleCardsForEmpathy
    : card.possibleCards;
  return possibilities.every(
    ([suitIndex, rank]) =>
      !isCardNeededForMaxScore(suitIndex, rank, stacks, variant, cardCounts),
  );
}
