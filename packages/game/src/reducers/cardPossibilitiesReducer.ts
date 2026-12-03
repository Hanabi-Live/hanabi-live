// Calculates the state of a card after a clue.

import { newArray } from "complete-common";
import { EVEN_CARD_RANKS, ODD_CARD_RANKS } from "../constants.ts";
import { getVariantByRecipe } from "../gameData.ts";
import { MAX_PLAYERS, ODD_RANK_CLUE } from "../generated/protocol.ts";
import type { CardState } from "../interfaces/CardState.ts";
import type { GameMetadata } from "../interfaces/GameMetadata.ts";
import { isCardTouchedByClue } from "../rules/clues.ts";
import type { Clue } from "../types/Clue.ts";
import type { SuitRankTuple } from "../types/SuitRankTuple.ts";

export function cardPossibilitiesReducer(
  state: CardState,
  clue: Clue,
  positive: boolean,
  metadata: GameMetadata,
): CardState {
  const variant = getVariantByRecipe(metadata.options.variantRecipe);

  let { positiveColorClues } = state;
  if (
    positive
    && clue.type === "color"
    && !positiveColorClues.includes(clue.value)
  ) {
    positiveColorClues = [...positiveColorClues, clue.value];
  }

  let { positiveRankClues } = state;
  if (
    positive
    && clue.type === "rank"
    && !positiveRankClues.includes(clue.value)
  ) {
    if (variant.oddsAndEvens) {
      positiveRankClues = [
        ...positiveRankClues,
        ...(clue.value === ODD_RANK_CLUE ? ODD_CARD_RANKS : EVEN_CARD_RANKS),
      ];
    } else {
      positiveRankClues = [...positiveRankClues, clue.value];
    }
  }

  if (state.possibleCardsFromClues.length === 1) {
    // We already know all details about this card, so only the positive clues can change.
    return {
      ...state,
      positiveColorClues,
      positiveRankClues,
    };
  }

  // Apply the clue and check what is eliminated.
  const possibleCardsFromClues = state.possibleCardsFromClues.filter(
    ([suitIndex, rank]) =>
      isCardTouchedByClue(variant, clue, suitIndex, rank) === positive,
  );
  const possibleCards = state.possibleCards.filter(
    ([suitIndex, rank]) =>
      isCardTouchedByClue(variant, clue, suitIndex, rank) === positive,
  );
  const possibleCardsForEmpathy = state.possibleCardsForEmpathy.filter(
    ([suitIndex, rank]) =>
      isCardTouchedByClue(variant, clue, suitIndex, rank) === positive,
  );

  const { suitIndex, rank, suitDetermined, rankDetermined, revealedToPlayer } =
    updateIdentity(state, possibleCardsFromClues);

  const newState: CardState = {
    ...state,
    suitIndex,
    rank,
    suitDetermined,
    rankDetermined,
    possibleCardsFromClues,
    possibleCards,
    possibleCardsForEmpathy,
    positiveColorClues,
    positiveRankClues,
    revealedToPlayer,
  };

  return newState;
}

/** Based on the current possibilities, updates the known identity of this card. */
function updateIdentity(
  state: CardState,
  possibleCardsFromClues: readonly SuitRankTuple[],
) {
  let { suitIndex, rank } = state;

  const possibleSuits = possibleCardsFromClues.map(
    (suitRankTuple) => suitRankTuple[0],
  );
  const possibleSuitsSet = new Set(possibleSuits);
  const suitDetermined = possibleSuitsSet.size === 1;

  if (suitDetermined) {
    suitIndex = possibleSuits[0];
  }

  const possibleRanks = possibleCardsFromClues.map(
    (suitRankTuple) => suitRankTuple[1],
  );
  const possibleRanksSet = new Set(possibleRanks);
  const rankDetermined = possibleRanksSet.size === 1;

  if (rankDetermined) {
    rank = possibleRanks[0];
  }

  return {
    suitIndex,
    rank,
    suitDetermined,
    rankDetermined,
    revealedToPlayer:
      suitDetermined && rankDetermined
        ? newArray(MAX_PLAYERS, true)
        : state.revealedToPlayer,
  };
}
