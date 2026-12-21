// The limits of the clue count, which both game screens show.

import type { Variant } from "@hanabi-live/game";
import { getClueCost, isDiscardAllowed } from "@hanabi-live/game";

/** The states of the clue count that change what the team can do, or warn before they do. */
export type ClueLimit = "max" | "one" | "none";

/**
 * The limit that the clue count is at, if any: too few clue tokens for a clue, the clue tokens for
 * exactly one clue, or so many that no one can discard. In a variant with an inverted suit, a
 * discard at the maximum is allowed, because it can play a card.
 */
export function getClueLimit(
  clueTokens: number,
  variant: Variant,
): ClueLimit | undefined {
  const clueCost = getClueCost(variant);
  if (clueTokens < clueCost) {
    return "none";
  }
  if (clueTokens === clueCost) {
    return "one";
  }
  return isDiscardAllowed(clueTokens, variant) ? undefined : "max";
}
