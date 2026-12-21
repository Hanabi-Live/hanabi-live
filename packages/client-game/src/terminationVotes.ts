// The votes to end a game early, shared by the classic screen's skull menu and the redesigned game
// screen's "End game" menu.

import { globals as lobbyGlobals } from "@hanabi-live/client-core/Globals.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import { MIN_PLAYERS } from "@hanabi-live/game";

/** Casts our vote to end the game, or takes it back. */
export function setVote(voted: boolean): void {
  lobbyGlobals.connection.send("tableTerminateVote", {
    tableId: getJoinedTableId(),
    voted,
  });
}

/** Ends the game for everyone right away. */
export function endNow(): void {
  lobbyGlobals.connection.send("tableTerminate", {
    tableId: getJoinedTableId(),
  });
}

/** The texts of the menu to end the game, which both screens show. */
export const END_GAME_MENU = {
  title: "End the game?",
  // The server tells each player only about their own vote.
  titleDetail: "Only you see your vote.",
  endNow: "End now",
  endNowDetail: "Ends it for everyone right away",
} as const;

/** The name of the button that casts our vote or takes it back. */
export function getVoteLabel(voted: boolean): string {
  return voted ? "Take back my vote" : "Vote to end";
}

/** Who must vote to end the game, such as "Ends when all 4 players vote". */
export function getVoteDetail(needed: number, numPlayers: number): string {
  let voters: string;
  if (needed < numPlayers) {
    voters = `${needed} of ${numPlayers} players`;
  } else {
    voters =
      numPlayers === MIN_PLAYERS ? "both players" : `all ${numPlayers} players`;
  }
  return `Ends when ${voters} vote`;
}
