// Functions for calculating running statistics such as efficiency and pace as a result of each
// action.

/* eslint-disable no-param-reassign */

import { sumArray } from "complete-common";
import type { Draft } from "immer";
import { produce } from "immer";
import { getVariantByRecipe } from "../gameData.ts";
import type { GameMetadata } from "../interfaces/GameMetadata.ts";
import type { GameState } from "../interfaces/GameState.ts";
import type { StatsState } from "../interfaces/StatsState.ts";
import type { Variant } from "../interfaces/Variant.ts";
import { isCardClued } from "../rules/cardState.ts";
import {
  getDiscardClueTokenValue,
  getSuitCompleteClueTokenValue,
  getUnadjustedClueTokens,
} from "../rules/clueTokens.ts";
import {
  getCardsGotten,
  getCluesStillUsable,
  getCluesStillUsableNotRounded,
  getDoubleDiscardCard,
  getMaxScorePerStack,
  getPace,
  getPaceRisk,
} from "../rules/stats.ts";
import { getEndGameLength } from "../rules/turn.ts";
import type { GameAction } from "../types/gameActions.ts";
import type { Perspective } from "../types/Perspective.ts";

export function statsReducer(
  statsState: StatsState,
  action: GameAction,
  previousGameState: GameState,
  gameState: GameState,
  perspective: Perspective,
  metadata: GameMetadata,
): StatsState {
  return produce(statsState, (draft) => {
    statsReducerFunction(
      draft,
      action,
      previousGameState,
      gameState,
      perspective,
      metadata,
    );
  });
}

function statsReducerFunction(
  statsState: Draft<StatsState>,
  action: GameAction,
  previousGameState: GameState,
  gameState: GameState,
  perspective: Perspective,
  metadata: GameMetadata,
) {
  const variant = getVariantByRecipe(metadata.options.variantRecipe);
  const { cardCounts } = metadata;

  // The players of an ongoing "Throw It in a Hole" game do not see whether a play succeeded.
  const misplayHidden =
    action.type === "misplay"
    && perspective === "seat"
    && variant.throwItInAHole;

  switch (action.type) {
    case "clue": {
      // A clue was spent.
      statsState.potentialCluesLost++;

      break;
    }

    case "discard": {
      // In variants with an inverted suit, the team may discard at max clues. The clue is "wasted",
      // as when a stack is finished at max clues.
      if (previousGameState.clueTokens === gameState.clueTokens) {
        statsState.potentialCluesLost += getDiscardClueTokenValue(variant);
      }

      break;
    }

    case "misplay": {
      // A strike is equivalent to losing a clue. But do not reveal that a strike has happened to
      // players in an ongoing "Throw It in a Hole" game.
      if (!misplayHidden) {
        statsState.potentialCluesLost += getDiscardClueTokenValue(variant);
      }

      break;
    }

    case "play": {
      if (action.identity !== undefined) {
        const playStack = gameState.playStacks[action.identity.suitIndex];

        if (
          playStack !== undefined
          && playStack.length === variant.stackSize
          && previousGameState.clueTokens === gameState.clueTokens
          && !variant.throwItInAHole // We do not get an extra clue in some variants.
        ) {
          // If we finished a stack while at max clues, then the extra clue is "wasted", similar to
          // what happens when the team gets a strike.
          statsState.potentialCluesLost += getDiscardClueTokenValue(variant);
        }
      }

      break;
    }

    default: {
      break;
    }
  }

  // Handle max score calculation.
  if (
    action.type === "play"
    || action.type === "discard"
    || action.type === "misplay"
  ) {
    setMaxScore(statsState, gameState, metadata);
  }

  // Handle "numAttemptedCardsPlayed". (This needs to be before the pace calculation.)
  if (action.type === "misplay" || action.type === "play") {
    statsState.numAttemptedCardsPlayed++;
  }

  setScoreStats(statsState, gameState, perspective, metadata);

  // Handle double discard calculation.
  if (misplayHidden || action.type === "play" || action.type === "clue") {
    statsState.doubleDiscardCard = undefined;
  } else if (action.type === "discard" || action.type === "misplay") {
    statsState.doubleDiscardCard = getDoubleDiscardCard(
      action.order,
      action.playerIndex,
      gameState,
      variant,
      cardCounts,
    );
  }

  // Handle `numSubsequentBlindPlays`.
  if (isBlindPlay(action, gameState, variant)) {
    statsState.numSubsequentBlindPlays++;
  } else if (isOneOfThreeMainActions(action)) {
    statsState.numSubsequentBlindPlays = 0;
  }

  // Handle `numSubsequentMisplays`.
  if (action.type === "misplay") {
    statsState.numSubsequentMisplays++;
  } else if (isOneOfThreeMainActions(action)) {
    statsState.numSubsequentMisplays = 0;
  }
}

/**
 * Recalculates the stats that depend on how many copies of each card the deck has, such as the max
 * score. In a hypothetical, a morph changes the copies.
 */
export function cardCountsStatsReducer(
  statsState: StatsState,
  gameState: GameState,
  perspective: Perspective,
  metadata: GameMetadata,
): StatsState {
  return produce(statsState, (draft) => {
    setMaxScore(draft, gameState, metadata);
    setScoreStats(draft, gameState, perspective, metadata);
  });
}

function setMaxScore(
  statsState: Draft<StatsState>,
  gameState: GameState,
  metadata: GameMetadata,
) {
  const variant = getVariantByRecipe(metadata.options.variantRecipe);
  statsState.maxScorePerStack = getMaxScorePerStack(
    gameState.deck,
    gameState.playStackDirections,
    gameState.playStackStarts,
    variant,
    metadata.cardCounts,
  );
  statsState.maxScore = sumArray(statsState.maxScorePerStack);
}

/** Sets the stats that follow from the score and the max score, such as the pace. */
function setScoreStats(
  statsState: Draft<StatsState>,
  gameState: GameState,
  perspective: Perspective,
  metadata: GameMetadata,
) {
  const variant = getVariantByRecipe(metadata.options.variantRecipe);
  const { cardCounts } = metadata;
  const numEndGameTurns = getEndGameLength(metadata.options);

  // Handle pace calculation.
  const score =
    perspective === "seat" && variant.throwItInAHole
      ? statsState.numAttemptedCardsPlayed
      : gameState.score;
  statsState.pace = getPace(
    score,
    gameState.cardsRemainingInTheDeck,
    statsState.maxScore,
    numEndGameTurns,
    // `currentPlayerIndex` will be undefined if the game is over.
    gameState.turn.currentPlayerIndex === undefined,
  );
  statsState.paceRisk = getPaceRisk(
    statsState.pace,
    metadata.options.numPlayers,
  );

  // Handle efficiency calculation.
  statsState.cardsGotten = getCardsGotten(
    gameState.deck,
    gameState.playStacks,
    gameState.playStackDirections,
    gameState.playStackStarts,
    perspective,
    statsState.maxScore,
    variant,
    cardCounts,
  );

  // Handle future efficiency calculation.
  const scorePerStack = gameState.playStacks.map(
    (playStack) => playStack.length,
  );
  const discardClueTokenValue = getDiscardClueTokenValue(variant);
  const suitCompleteClueTokenValue = getSuitCompleteClueTokenValue(variant);
  const unadjustedClueTokens = getUnadjustedClueTokens(
    gameState.clueTokens,
    variant,
  );
  statsState.cluesStillUsable = getCluesStillUsable(
    score,
    scorePerStack,
    statsState.maxScorePerStack,
    variant.stackSize,
    gameState.cardsRemainingInTheDeck,
    numEndGameTurns,
    discardClueTokenValue,
    suitCompleteClueTokenValue,
    unadjustedClueTokens,
  );
  statsState.cluesStillUsableNotRounded = getCluesStillUsableNotRounded(
    score,
    scorePerStack,
    statsState.maxScorePerStack,
    variant.stackSize,
    gameState.cardsRemainingInTheDeck,
    numEndGameTurns,
    discardClueTokenValue,
    suitCompleteClueTokenValue,
    unadjustedClueTokens,
  );

  // Check if the final round has effectively started because it is guaranteed to start in a fixed
  // number of turns.
  statsState.finalRoundEffectivelyStarted =
    gameState.cardsRemainingInTheDeck <= 0
    || statsState.cluesStillUsable === undefined
    || statsState.cluesStillUsable < 1;
}

function isBlindPlay(
  action: GameAction,
  gameState: GameState,
  variant: Variant,
): boolean {
  // In "Throw It in a Hole" variants, bombs should appear as successful plays.
  const possiblePlay =
    action.type === "play"
    || (variant.throwItInAHole && action.type === "misplay");

  if (!possiblePlay) {
    return false;
  }

  const cardState = gameState.deck[action.order];
  const cardClued = cardState !== undefined && isCardClued(cardState);

  return !cardClued;
}

/** Whether the action was a clue, a discard, or a play (including a misplay). */
function isOneOfThreeMainActions(action: GameAction) {
  return (
    action.type === "clue"
    || action.type === "discard"
    || action.type === "misplay"
    || action.type === "play"
  );
}
