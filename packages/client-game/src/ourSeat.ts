import type { GameMetadata, PlayerIndex, Variant } from "@hanabi-live/game";
import type { State } from "./types/State.ts";

/**
 * The seat whose hand the screen shows at the bottom: our seat, or the first seat when we have
 * none, such as when we spectate without shadowing.
 */
export function getViewPlayerIndex(metadata: GameMetadata): PlayerIndex {
  return metadata.ourPlayerIndex ?? 0;
}

/** Whether `playerIndex` is our seat. It is never ours when we have no seat. */
export function isOurSeat(
  playerIndex: PlayerIndex | undefined,
  metadata: GameMetadata,
): boolean {
  return playerIndex !== undefined && playerIndex === metadata.ourPlayerIndex;
}

/**
 * Whether the players cannot see the score, the maximum score, or the strikes, as in "Throw It in a
 * Hole" variants. Players and those who shadow them see the game from a seat, and the cards that
 * they play go into the hole. Spectators and replays see everything.
 */
export function isScoreHidden(state: State, variant: Variant): boolean {
  return (
    variant.throwItInAHole
    && (state.playing || state.shadowing)
    && !state.finished
  );
}
