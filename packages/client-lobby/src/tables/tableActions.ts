// Joining, spectating, and returning to the tables in the lobby.

import { globals } from "@hanabi-live/client-core/Globals.ts";
import * as modals from "@hanabi-live/client-core/modals.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { Table } from "@hanabi-live/client-core/tablesSlice.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import type { PlayerIndex } from "@hanabi-live/game";
import { returnedTableIdChanged } from "../pregame/pregameSlice.ts";

/** Whether the server is still answering a request of this module to enter a table. */
let entering = false;

/**
 * Whether the server is still answering a request to enter a table. A caller that sends another
 * request first, such as a leave, checks it, so that a second click sends nothing at all.
 */
export function isEnteringTable(): boolean {
  return entering;
}

/**
 * Sends a request to enter a table, unless the server is still answering the last one. Otherwise
 * the second click of a double-click would join a table that we just joined, and show an error.
 */
function enter(send: (onReply: () => void) => void) {
  if (entering) {
    return;
  }

  entering = true;
  send(() => {
    entering = false;
  });
}

export function tableSpectate(
  table: Table,
  shadowingPlayerIndex?: PlayerIndex,
): void {
  if (
    store.getState().session.screen !== Screen.Lobby
    && store.getState().session.screen !== Screen.PreGame
  ) {
    return;
  }

  enter((onReply) => {
    globals.connection.send(
      "tableSpectate",
      {
        tableId: table.tableId,
        shadowingPlayerIndex,
      },
      onReply,
    );
  });
  // (We will get a "tableJoined" response back from the server.)
}

export function tableJoin(table: Table): void {
  if (
    store.getState().session.screen !== Screen.Lobby
    && store.getState().session.screen !== Screen.PreGame
  ) {
    return;
  }

  if (table.passwordProtected) {
    modals.askForPassword(table.tableId);
  } else {
    enter((onReply) => {
      globals.connection.send("tableJoin", { tableId: table.tableId }, onReply);
    });
    // (We will get a "tableJoined" response back from the server.)
  }
}

export function tableReattend(table: Table): void {
  if (store.getState().session.screen !== Screen.Lobby) {
    return;
  }

  enter((onReply) => {
    store.dispatch(returnedTableIdChanged(table.tableId));
    globals.connection.send(
      "tableReattend",
      { tableId: table.tableId },
      onReply,
    );
  });
  // (We will get a "tableJoined" response back from the server, whose stage says whether the game
  // has started.)
}
