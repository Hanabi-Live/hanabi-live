// Functions relating to the `CardState` interface.

import type { CardIdentity } from "../interfaces/CardIdentity.ts";
import type { CardState } from "../interfaces/CardState.ts";
import type { SuitRankTuple } from "../types/SuitRankTuple.ts";

export function isCardClued(cardState: CardState): boolean {
  return cardState.numPositiveClues > 0;
}

export function isCardPlayed(cardState: CardState): boolean {
  return cardState.location === "playStack";
}

export function isCardDiscarded(cardState: CardState): boolean {
  return cardState.location === "discard";
}

export function isCardInPlayerHand(cardState: CardState): boolean {
  return typeof cardState.location === "number";
}

/** The suit and rank of a card, or undefined when either is unknown. */
export function getFullIdentity(
  identity: CardIdentity | undefined,
): SuitRankTuple | undefined {
  return identity === undefined
    || identity.suitIndex === undefined
    || identity.rank === undefined
    ? undefined
    : [identity.suitIndex, identity.rank];
}

/** The card's full identity when it is known, and otherwise the given possibilities. */
export function getKnownIdentities(
  cardState: CardState,
  possibleCards: readonly SuitRankTuple[] = cardState.possibleCards,
): readonly SuitRankTuple[] {
  const fullIdentity = getFullIdentity(cardState);
  return fullIdentity === undefined ? possibleCards : [fullIdentity];
}
