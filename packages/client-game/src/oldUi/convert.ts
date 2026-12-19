// These are helper functions that convert objects to the integers that the server expects and vice
// versa.

import type { Suit, SuitIndex, Variant } from "@hanabi-live/game";

export function suitIndexToSuit(
  suitIndex: SuitIndex | undefined,
  variant: Variant,
): Suit | undefined {
  return suitIndex === undefined ? undefined : variant.suits[suitIndex];
}

export function suitToSuitIndex(
  suit: Suit,
  variant: Variant,
): SuitIndex | undefined {
  const suitIndex = variant.suits.indexOf(suit);
  return suitIndex === -1 ? undefined : (suitIndex as SuitIndex);
}
