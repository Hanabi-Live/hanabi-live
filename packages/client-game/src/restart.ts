import { globals as lobbyGlobals } from "@hanabi-live/client-core/Globals.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import { MIN_PLAYERS } from "@hanabi-live/game";
import * as gameSession from "./gameSession.ts";
import type { SharedReplayState } from "./types/SharedReplayState.ts";

/**
 * Tells the leader whether we will play again if they restart. `onReply` runs when the server
 * answers.
 */
export function decline(declined: boolean, onReply?: () => void): void {
  lobbyGlobals.connection.send(
    "tableRestartDecline",
    {
      tableId: getJoinedTableId(),
      declined,
    },
    onReply,
  );
}

/** The players who will not play again, other than the leader (who plays if they restart). */
export function declinedPlayers(
  shared: Pick<SharedReplayState, "leader" | "restartDeclined">,
): readonly string[] {
  return shared.restartDeclined.filter((name) => name !== shared.leader);
}

/** Whether enough players will play again for the leader to restart. */
export function canRestart(
  shared: Pick<SharedReplayState, "leader" | "restartDeclined">,
  playerNames: readonly string[],
): boolean {
  const declined = declinedPlayers(shared);
  const willing = playerNames.filter((name) => !declined.includes(name));
  return willing.length >= MIN_PLAYERS;
}

/** Asks to play again: at once with the same players, or else in a new pregame. */
export function request(startNow: boolean): void {
  if (gameSession.isRestartPending()) {
    return;
  }

  setPending(true);
  lobbyGlobals.connection.send(
    "tableRestart",
    {
      tableId: getJoinedTableId(),
      startNow,
    },
    (reply) => {
      // A restart that succeeds leaves this replay.
      if (!reply.ok) {
        setPending(false);
      }
    },
  );
}

function setPending(pending: boolean) {
  // The classic screen shows it (see "oldUi/restart.ts").
  gameSession.setRestartPending(pending);
}
