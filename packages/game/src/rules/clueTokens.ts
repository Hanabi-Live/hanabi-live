// Functions related to clues: gaining clues, giving clues, applying clues.

import { MAX_CLUES } from "../generated/protocol.ts";
import type { Variant } from "../interfaces/Variant.ts";
import type {
  ActionDiscard,
  ActionMisplay,
  ActionPlay,
} from "../types/gameActions.ts";

/** Gain a clue by discarding or finishing a stack. */
export function getNewClueTokensAfterAction(
  action: ActionPlay | ActionDiscard | ActionMisplay,
  clueTokens: number,
  variant: Variant,
  playStackComplete = false,
): number {
  return shouldActionGenerateClueToken(
    action,
    clueTokens,
    variant,
    playStackComplete,
  )
    ? clueTokens + 1
    : clueTokens;
}

function shouldActionGenerateClueToken(
  action: ActionPlay | ActionDiscard | ActionMisplay,
  clueTokens: number,
  variant: Variant,
  playStackComplete: boolean,
) {
  if (isAtMaxClueTokens(clueTokens, variant)) {
    return false;
  }

  switch (action.type) {
    case "play": {
      // Finishing a play stack grants an extra clue (but not in certain variants).
      return playStackComplete && !variant.throwItInAHole;
    }

    case "discard": {
      // Discarding a card grants an extra clue.
      return true;
    }

    case "misplay": {
      // Misplayed cards do not grant extra clues.
      return false;
    }
  }
}

/**
 * In "Clue Starved" variants, each discard only grants 0.5 clue tokens. This is represented on the
 * client by discards granting 1 clue token and clues costing 2 tokens (to avoid having to use
 * floating point numbers).
 *
 * Thus, for a "Clue Starved" variant, if the unadjusted clue tokens were 2, the adjusted clue
 * tokens would be 4.
 */
export function getAdjustedClueTokens(
  clueTokens: number,
  variant: Variant,
): number {
  return variant.clueStarved ? clueTokens * 2 : clueTokens;
}

/** The clue tokens that giving a clue costs. "Clue Starved" variants count each token twice. */
export function getClueCost(variant: Variant): number {
  return getAdjustedClueTokens(1, variant);
}

/** See the documentation for the `getAdjustedClueTokens` function. */
export function getUnadjustedClueTokens(
  clueTokensAdjusted: number,
  variant: Variant,
): number {
  return variant.clueStarved ? clueTokensAdjusted / 2 : clueTokensAdjusted;
}

export function isAtMaxClueTokens(
  clueTokens: number,
  variant: Variant,
): boolean {
  return clueTokens >= getAdjustedClueTokens(MAX_CLUES, variant);
}

/**
 * Whether the team may discard. It may not at the maximum clue tokens, except in variants with an
 * inverted suit, where a discard can play a card.
 */
export function isDiscardAllowed(
  clueTokens: number,
  variant: Variant,
): boolean {
  return variant.hasInverted || !isAtMaxClueTokens(clueTokens, variant);
}

/**
 * The value of clues gained when discarding. This function is only used in efficiency calculations
 * (because we do not want to use floating point numbers for the general case).
 *
 * In "Clue Starved" variants, each discard gives only half a clue.
 */
export function getDiscardClueTokenValue(variant: Variant): number {
  return getGainedClueValue(variant);
}

/**
 * The value of clues gained when completing a suit. This function is only used in efficiency
 * calculations (because we do not want to use floating point numbers for the general case).
 */
export function getSuitCompleteClueTokenValue(variant: Variant): number {
  return variant.throwItInAHole ? 0 : getGainedClueValue(variant);
}

/** The value of a clue that the team gains. In "Clue Starved" variants, it is half a clue. */
function getGainedClueValue(variant: Variant): number {
  return variant.clueStarved ? 0.5 : 1;
}
