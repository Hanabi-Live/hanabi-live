// Helpers that build game actions and states for tests. They are not part of the main entry, which
// holds only the rules of Hanabi and the game state's reducer.

import type { GameState } from "./interfaces/GameState.ts";
import { getEfficiency } from "./rules/stats.ts";

export * from "./reducers/initialStates/initialGameStateTest.ts";
export * from "./testActions.ts";

export function getEfficiencyFromGameState(
  gameState: GameState,
): number | undefined {
  return getEfficiency(
    gameState.stats.cardsGotten,
    gameState.stats.potentialCluesLost,
  );
}
