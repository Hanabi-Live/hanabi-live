// Decides when a pre-game table plays the "someone joined" sound to its players.

import type { Table } from "@hanabi-live/client-core/tablesSlice.ts";
import type { UserId } from "@hanabi-live/data";
import type { Game } from "./pregameSlice.ts";

/** A join within this time of the last one does not play the sound again. */
const JOIN_SOUND_INTERVAL_MILLISECONDS = 15_000;

/** When another player last joined the table where we sit. */
let lastJoin: { tableId: number; time: number } | undefined;

/**
 * Records that another player joined the table where we sit. Returns whether no one else joined it
 * in the last `JOIN_SOUND_INTERVAL_MILLISECONDS`.
 */
function recordJoin(tableId: number, now: number): boolean {
  const quiet =
    lastJoin?.tableId !== tableId
    || now - lastJoin.time > JOIN_SOUND_INTERVAL_MILLISECONDS;
  lastJoin = {
    tableId,
    time: now,
  };
  return quiet;
}

/**
 * Whether a change to a pre-game table should play the join sound for us: another player joined, we
 * are a player at the table, and no one joined in the last `JOIN_SOUND_INTERVAL_MILLISECONDS`. The
 * first message about a table, such as when we create or join it, plays no sound.
 */
export function shouldPlayJoinSound(
  previous: Game | undefined,
  next: Game,
  ourUserId: UserId | undefined,
  now: number,
): boolean {
  if (previous?.tableId !== next.tableId) {
    return false;
  }
  const previousIds = new Set(previous.players.map((player) => player.userId));
  const joined = next.players.some(
    (player) => player.userId !== ourUserId && !previousIds.has(player.userId),
  );
  const seated = next.players.some((player) => player.userId === ourUserId);
  return joined && seated && recordJoin(next.tableId, now);
}

/**
 * Whether a change to a table in the lobby's list should play the join sound for us. It is for a
 * table where we sit but whose pre-game we do not look at, such as while we watch a replay. (The
 * server sends the "pregame" message only to the people who look at the pre-game.) Another player
 * joined, and no one joined in the last `JOIN_SOUND_INTERVAL_MILLISECONDS`.
 */
export function shouldPlayAwayJoinSound(
  previous: Table | undefined,
  next: Table,
  ourUsername: string,
  now: number,
): boolean {
  if (previous === undefined || next.phase.type !== "pregame") {
    return false;
  }
  const joined = next.playerNames.some(
    (name) => name !== ourUsername && !previous.playerNames.includes(name),
  );
  const seated =
    previous.playerNames.includes(ourUsername)
    && next.playerNames.includes(ourUsername);
  return joined && seated && recordJoin(next.tableId, now);
}
