// The warning that both game screens show for the current player, such as when they cannot discard.

import type { GameState, Variant } from "@hanabi-live/game";
import { getClueCost, isDiscardAllowed, isHandLocked } from "@hanabi-live/game";

/**
 * A warning for the current player: the team has too few clues to clue; the team has the most
 * clues, so they cannot discard; their hand is locked, so they may not be able to discard; or the
 * last player discarded a card that may be the other copy of a card in their hand. The last two
 * come from the H-Group conventions.
 */
export type TurnWarning = "noClues" | "maxClues" | "locked" | "doubleDiscard";

/**
 * Returns the warning for the current player of a game state, if any. The H-Group warnings show
 * only to players who follow the conventions.
 */
export function getTurnWarning(
  gameState: GameState,
  variant: Variant,
  hGroupConventions: boolean,
): TurnWarning | undefined {
  const { currentPlayerIndex } = gameState.turn;
  const hand =
    currentPlayerIndex === undefined
      ? undefined
      : gameState.hands[currentPlayerIndex];
  if (hand === undefined) {
    return undefined;
  }

  if (gameState.clueTokens < getClueCost(variant)) {
    return "noClues";
  }

  // The player cannot discard, so a warning about a discard does not matter.
  if (!isDiscardAllowed(gameState.clueTokens, variant)) {
    return "maxClues";
  }

  if (!hGroupConventions) {
    return undefined;
  }

  if (isHandLocked(hand, gameState.deck)) {
    return "locked";
  }

  return gameState.stats.doubleDiscardCard === undefined
    ? undefined
    : "doubleDiscard";
}
