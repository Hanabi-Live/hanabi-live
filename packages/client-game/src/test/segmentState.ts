import type { GameState } from "@hanabi-live/game";

/** A game state that has only a segment and an empty log, for tests that read only these. */
export function stateAt(segment: number): GameState {
  return {
    turn: {
      segment,
    },
    log: [],
  } as unknown as GameState;
}
