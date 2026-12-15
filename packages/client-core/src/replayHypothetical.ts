// A game in the replay format can end with the moves of a hypothetical (`hypotheticalStart`). The
// server's replay of it has only the moves before the hypothetical. The lobby keeps the other moves
// here, and the game screen starts the hypothetical with them once the replay loads.

import type { replayGameSchema } from "@hanabi-live/data";
import type { z } from "zod";

type ReplayGame = z.output<typeof replayGameSchema>;

/** A move of a hypothetical, in the replay format. */
export type ReplayHypotheticalMove = NonNullable<ReplayGame["actions"]>[number];

let pendingMoves: readonly ReplayHypotheticalMove[] | undefined;

/** Keeps the moves of the game's hypothetical for the replay that we asked for, if it has one. */
export function setReplayHypothetical(game: ReplayGame | undefined): void {
  pendingMoves =
    game?.hypotheticalStart === undefined
      ? undefined
      : (game.actions ?? []).slice(game.hypotheticalStart);
}

/** Returns the moves of the hypothetical of the replay that we asked for, once. */
export function takeReplayHypothetical():
  readonly ReplayHypotheticalMove[] | undefined {
  const moves = pendingMoves;
  pendingMoves = undefined;
  return moves;
}
