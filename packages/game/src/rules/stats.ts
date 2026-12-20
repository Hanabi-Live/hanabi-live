// Functions to calculate game stats such as pace and efficiency.

import type { Tuple } from "complete-common";
import { assertDefined, newArray, sumArray } from "complete-common";
import { PaceRisk } from "../enums/PaceRisk.ts";
import { MAX_CLUES } from "../generated/protocol.ts";
import type { CardState } from "../interfaces/CardState.ts";
import type { GameState } from "../interfaces/GameState.ts";
import type { Variant } from "../interfaces/Variant.ts";
import type { CardOrder } from "../types/CardOrder.ts";
import type { NumPlayers } from "../types/NumPlayers.ts";
import type { NumSuits } from "../types/NumSuits.ts";
import type { Perspective } from "../types/Perspective.ts";
import type { PlayerIndex } from "../types/PlayerIndex.ts";
import {
  isAllCardPossibilitiesTrash,
  isCardNeededForMaxScore,
} from "./card.ts";
import { isCardClued, isCardInPlayerHand } from "./cardState.ts";
import {
  getDiscardClueTokenValue,
  getSuitCompleteClueTokenValue,
} from "./clueTokens.ts";
import type { CardCounts } from "./deck.ts";
import {
  getNumCopiesInDeck,
  getNumDiscardedCopiesOfCard,
  getTotalCardsInDeck,
} from "./deck.ts";
import { isHandLocked } from "./hand.ts";
import { reversibleGetMaxScorePerStack } from "./variants/reversible.ts";
import { sudokuGetMaxScorePerStack } from "./variants/sudoku.ts";

export function getMaxScorePerStack(
  deck: readonly CardState[],
  playStackDirections: GameState["playStackDirections"],
  playStackStarts: GameState["playStackStarts"],
  variant: Variant,
  cardCounts: CardCounts,
): Tuple<number, NumSuits> {
  // Sudoku variants are quite complicated, since we need to solve an assignment problem for these.
  // The other function handles the maximum scores in Reversed or "Up or Down" variants.
  return variant.sudoku
    ? sudokuGetMaxScorePerStack(deck, playStackStarts, variant, cardCounts)
    : reversibleGetMaxScorePerStack(
        deck,
        playStackDirections,
        variant,
        cardCounts,
      );
}

function getMaxDiscardsBeforeFinalRound(
  cardsToPlay: number,
  deckSize: number,
  endGameLength: number,
): number {
  // The discard that draws the last card gains a clue, which the team can only give during the
  // final round. Thus, the final round needs a turn that is not a play.
  const spareFinalRoundTurns = endGameLength - cardsToPlay;
  if (spareFinalRoundTurns >= 1) {
    // Every draw can be a discard. After the clue from the last of them, each two more spare turns
    // allow a discard and then a clue.
    return deckSize + Math.floor((spareFinalRoundTurns - 1) / 2);
  }

  if (cardsToPlay <= endGameLength + 1) {
    return deckSize - 1;
  }

  if (cardsToPlay <= endGameLength + deckSize) {
    return endGameLength + deckSize - cardsToPlay;
  }

  return 0;
}

function getMaxPlaysDuringFinalRound(
  cardsToPlay: number,
  endGameLength: number,
): number {
  return Math.min(cardsToPlay, endGameLength + 1);
}

function getMaxPlays(
  cardsToPlay: number,
  deckSize: number,
  endGameLength: number,
): number {
  return Math.min(cardsToPlay, endGameLength + deckSize);
}

/** @returns The number of discards that can happen while still getting the maximum score. */
export function getPace(
  score: number,
  deckSize: number,
  maxScore: number,
  endGameLength: number,
  gameOver: boolean,
): number | undefined {
  if (gameOver || deckSize <= 0) {
    return undefined;
  }

  // The formula for pace was derived by Libster.
  const adjustedScorePlusDeck = score + deckSize - maxScore;
  return adjustedScorePlusDeck + endGameLength;
}

/** @returns A measure of how risky a discard would be right now, using different heuristics. */
export function getPaceRisk(
  currentPace: number | undefined,
  numPlayers: NumPlayers,
): PaceRisk {
  if (currentPace === undefined) {
    return PaceRisk.Low;
  }

  if (currentPace <= 0) {
    return PaceRisk.Zero;
  }

  // Formula derived by Florrat; a strategical estimate of "End-Game" that tries to account for the
  // number of players.
  if (currentPace - numPlayers + Math.floor(numPlayers / 2) < 0) {
    return PaceRisk.High;
  }

  // Formula derived by Hyphen-ated; a conservative estimate of "End-Game" that does not account for
  // the number of players.
  if (currentPace < numPlayers) {
    return PaceRisk.Medium;
  }

  return PaceRisk.Low;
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

/**
 * Calculate the starting pace with the following formula:
 *
 *  ```text
 *  total cards in the deck
 *  + number of turns in the final round
 *  - (number of cards in a player's hand * number of players)
 *  - (stackSize * number of suits)
 *  ```
 *
 * @see https://github.com/hanabi/hanabi.github.io/blob/main/misc/efficiency.md
 */
export function getStartingPace(
  deckSize: number,
  maxScore: number,
  endGameLength: number,
): number {
  return endGameLength + deckSize - maxScore;
}

export function getCardsGotten(
  deck: readonly CardState[],
  playStacks: GameState["playStacks"],
  playStackDirections: GameState["playStackDirections"],
  playStackStarts: GameState["playStackStarts"],
  perspective: Perspective,
  maxScore: number,
  variant: Variant,
  cardCounts: CardCounts,
): number {
  let currentCardsGotten = 0;

  // Go through the deck and count the cards that are gotten.
  for (const cardState of deck) {
    if (
      // A card is considered to be gotten if it is already played (and misplays count as played for
      // the purposes of "Throw It in a Hole" variants).
      cardState.location === "playStack"
      || (perspective === "seat"
        && cardState.location === "discard"
        && cardState.isMisplayed
        && variant.throwItInAHole)
      // Clued cards in players' hands are considered to be gotten, since they will eventually be
      // played from Good Touch Principle (unless the card is globally known to be trash).
      || (isCardInPlayerHand(cardState)
        && isCardClued(cardState)
        && !isAllCardPossibilitiesTrash(
          cardState,
          deck,
          playStacks,
          playStackDirections,
          playStackStarts,
          variant,
          cardCounts,
          false,
        ))
    ) {
      currentCardsGotten++;
    }
  }

  if (currentCardsGotten > maxScore) {
    currentCardsGotten = maxScore;
  }

  return currentCardsGotten;
}

/** @returns The minimum amount of efficiency needed in order to win this variant. */
export function getMinEfficiency(
  numPlayers: NumPlayers,
  endGameLength: number,
  variant: Variant,
  cardsPerHand: number,
): number {
  // First, calculate the starting deck size.
  const deckSize = getStartingDeckSize(numPlayers, cardsPerHand, variant);

  // Second, use the deck size to calculate the minimum efficiency required to win the game with the
  // following formula:
  // `max score / maximum number of clues that can be given before the game ends`
  const { maxScore } = variant;
  const totalClues = getStartingCluesUsable(endGameLength, deckSize, variant);

  return maxScore / totalClues;
}

interface CluesStillUsableOptions {
  readonly score: number;
  readonly scorePerStack: readonly number[];
  readonly maxScorePerStack: readonly number[];
  readonly stackSize: number;
  readonly deckSize: number;
  readonly endGameLength: number;
  readonly discardClueTokenValue: number;
  readonly suitCompleteClueTokenValue: number;
  readonly currentClues: number;
}

/**
 * @returns The max number of clues that can be spent while getting the max possible score from a
 *          given game state onward (not accounting for the locations of playable cards).
 */
export function getCluesStillUsableNotRounded({
  score,
  scorePerStack,
  maxScorePerStack,
  stackSize,
  deckSize,
  endGameLength,
  discardClueTokenValue,
  suitCompleteClueTokenValue,
  currentClues,
}: CluesStillUsableOptions): number | undefined {
  if (scorePerStack.length !== maxScorePerStack.length) {
    throw new Error(
      "Failed to calculate efficiency: scorePerStack must have the same length as maxScorePerStack.",
    );
  }

  // We want to discard as many times as possible while still getting a max score as long as
  // discardClueTokenValue >= suitCompleteClueTokenValue (which is currently true for all variants).
  if (discardClueTokenValue < suitCompleteClueTokenValue) {
    throw new Error(
      "Cannot calculate efficiency in variants where discarding gives fewer clues than completing suits.",
    );
  }

  if (deckSize <= 0) {
    return undefined;
  }

  const maxScore = sumArray(maxScorePerStack);
  const missingScore = maxScore - score;

  const maxDiscardsBeforeFinalRound = getMaxDiscardsBeforeFinalRound(
    missingScore,
    deckSize,
    endGameLength,
  );

  const cluesFromDiscards = maxDiscardsBeforeFinalRound * discardClueTokenValue;

  let cluesFromSuits = 0;
  if (suitCompleteClueTokenValue > 0) {
    // Compute how many suits we can complete before the final round.
    const playsDuringFinalRound = getMaxPlaysDuringFinalRound(
      missingScore,
      endGameLength,
    );
    const minPlaysBeforeFinalRound =
      getMaxPlays(missingScore, deckSize, endGameLength)
      - playsDuringFinalRound;
    const missingCardsPerCompletableSuit: number[] = [];

    for (const [suitIndex, stackScore] of scorePerStack.entries()) {
      const stackMaxScore = maxScorePerStack[suitIndex];
      if (stackMaxScore === stackSize && stackScore < stackSize) {
        missingCardsPerCompletableSuit.push(stackMaxScore - stackScore);
      }
    }

    missingCardsPerCompletableSuit.sort((a, b) => a - b);

    let cardsPlayed = 0;
    let suitsCompletedBeforeFinalRound = 0;

    for (const missingCardsInSuit of missingCardsPerCompletableSuit) {
      if (cardsPlayed + missingCardsInSuit > minPlaysBeforeFinalRound) {
        break;
      }

      cardsPlayed += missingCardsInSuit;
      suitsCompletedBeforeFinalRound++;
    }

    cluesFromSuits =
      suitsCompletedBeforeFinalRound * suitCompleteClueTokenValue;
  }

  return cluesFromDiscards + cluesFromSuits + currentClues;
}

/**
 * Since we can't use up a fractional clue, we round it down for most purposes. This only matters in
 * Clue Starved variants.
 */
export function roundCluesStillUsable(
  cluesStillUsableNotRounded: number | undefined,
): number | undefined {
  return cluesStillUsableNotRounded === undefined
    ? undefined
    : Math.floor(cluesStillUsableNotRounded);
}

export function getCluesStillUsable(
  options: CluesStillUsableOptions,
): number | undefined {
  return roundCluesStillUsable(getCluesStillUsableNotRounded(options));
}

/**
 * This is used as the denominator of an efficiency calculation:
 *
 * ```text
 * (8 + floor((starting pace + number of suits - unusable clues) * clues per discard))
 * ```
 *
 * @see https://github.com/hanabi/hanabi.github.io/blob/main/misc/efficiency.md
 */
export function getStartingCluesUsable(
  endGameLength: number,
  deckSize: number,
  variant: Variant,
): number {
  const score = 0;
  const scorePerStack = newArray(variant.suits.length, 0);
  const maxScorePerStack = newArray(variant.suits.length, variant.stackSize);
  const discardClueTokenValue = getDiscardClueTokenValue(variant);
  const suitCompleteClueTokenValue = getSuitCompleteClueTokenValue(variant);

  const startingClues = getCluesStillUsable({
    score,
    scorePerStack,
    maxScorePerStack,
    stackSize: variant.stackSize,
    deckSize,
    endGameLength,
    discardClueTokenValue,
    suitCompleteClueTokenValue,
    currentClues: MAX_CLUES,
  });
  assertDefined(
    startingClues,
    "The number of starting clues usable was undefined.",
  );

  return startingClues;
}

/** The cards gotten for each clue spent. `undefined` when no clue was spent. */
export function getEfficiency(
  numCardsGotten: number,
  potentialCluesLost: number,
): number | undefined {
  return potentialCluesLost === 0
    ? undefined
    : numCardsGotten / potentialCluesLost;
}

export function getFutureEfficiency(gameState: GameState): number | undefined {
  if (gameState.stats.cluesStillUsable === undefined) {
    return undefined;
  }

  const cardsNotGotten = gameState.stats.maxScore - gameState.stats.cardsGotten;
  return getEfficiency(cardsNotGotten, gameState.stats.cluesStillUsable);
}

/**
 * After a discard, it is a "double discard" situation if there is only one other copy of this card
 * and it needs to be played.
 */
export function getDoubleDiscardCard(
  orderOfDiscardedCard: CardOrder,
  discardingPlayerIndex: PlayerIndex,
  gameState: GameState,
  variant: Variant,
  cardCounts: CardCounts,
): CardOrder | undefined {
  const cardDiscarded = gameState.deck[orderOfDiscardedCard];
  // It is never a double discard situation if the game is over.
  if (
    cardDiscarded === undefined
    || gameState.turn.currentPlayerIndex === undefined
  ) {
    return undefined;
  }

  // It is never a double discard situation if the next player has one or more positive clues on
  // every card in their hand. (The turn may have already passed to them: it does so on the discard
  // when the deck is empty, and on the draw otherwise.)
  const nextPlayerIndex = (discardingPlayerIndex + 1) % gameState.hands.length;
  const hand = gameState.hands[nextPlayerIndex];
  if (hand !== undefined) {
    const nextPlayerLocked = isHandLocked(hand, gameState.deck);
    if (nextPlayerLocked) {
      return undefined;
    }
  }

  // It is never a double discard situation if we do not know the identity of the discarded card
  // (which can happen in certain variants).
  if (
    cardDiscarded.suitIndex === undefined
    || cardDiscarded.rank === undefined
  ) {
    return undefined;
  }

  // It is never a double discard situation if the discarded card does not need to be played.
  const neededForMaxScore = isCardNeededForMaxScore(
    cardDiscarded.suitIndex,
    cardDiscarded.rank,
    gameState.deck,
    gameState.playStacks,
    gameState.playStackDirections,
    gameState.playStackStarts,
    variant,
    cardCounts,
  );
  if (!neededForMaxScore) {
    return undefined;
  }

  // It is never a double discard situation if another player has a copy of the card in their hand
  // that happens to be fully "filled-in" from clues.
  for (const cardInDeck of gameState.deck) {
    if (
      cardInDeck.order !== cardDiscarded.order
      && cardInDeck.suitIndex === cardDiscarded.suitIndex
      && cardInDeck.rank === cardDiscarded.rank
      && typeof cardInDeck.location === "number" // The card is in a player's hand
      && cardInDeck.possibleCardsFromClues.length === 1 // The card is fully "filled-in"
    ) {
      return undefined;
    }
  }

  // Otherwise, it is a double discard situation if there is only one copy of the card left.
  const suit = variant.suits[cardDiscarded.suitIndex];
  if (suit === undefined) {
    return undefined;
  }
  const numCopiesTotal = getNumCopiesInDeck(
    cardCounts,
    cardDiscarded.suitIndex,
    cardDiscarded.rank,
  );
  const numDiscarded = getNumDiscardedCopiesOfCard(
    gameState.deck,
    cardDiscarded.suitIndex,
    cardDiscarded.rank,
  );

  return numCopiesTotal === numDiscarded + 1 ? orderOfDiscardedCard : undefined;
}
