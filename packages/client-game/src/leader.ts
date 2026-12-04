// Passing the lead of a shared replay to someone else.

import { globals as lobbyGlobals } from "@hanabi-live/client-core/Globals.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import * as modals from "@hanabi-live/client-core/modals.ts";
import type { Spectator, UserId } from "@hanabi-live/data";
import { currentState } from "./gameSession.ts";

/** Asks who should lead the shared replay, with a button for each other person in it. */
export function showPassLeaderDialog(): void {
  const state = currentState();
  if (state.replay.shared === undefined) {
    return;
  }

  if (state.spectators.length === 1) {
    modals.showWarning(
      "You are the only person in the shared replay, so you cannot pass the leader to someone else.",
    );
    return;
  }

  const { leader } = state.replay.shared;
  const others = state.spectators.filter(
    (spectator) => spectator.username !== leader,
  );

  modals.showPrompt(
    {
      type: "choice",
      title: "Set new leader to",
      options: others.map((spectator) => spectator.username),
    },
    (username) => {
      const spectator = others.find((other) => other.username === username);
      if (spectator !== undefined) {
        setLeader(spectator.userId);
      }
    },
  );
}

export function setLeader(userId: UserId): void {
  modals.closeModals();
  lobbyGlobals.connection.send("tableSetOwner", {
    tableId: getJoinedTableId(),
    userId,
  });
}

/**
 * Whether the shared replay's leader is away from it, such as after they lost their connection. The
 * server gives them some time to come back before it passes the lead to someone who is here.
 */
export function isLeaderAway(
  leader: string,
  spectators: readonly Spectator[],
): boolean {
  return spectators.every((spectator) => spectator.username !== leader);
}
