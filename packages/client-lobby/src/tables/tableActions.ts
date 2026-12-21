// Joining, spectating, and returning to the tables in the lobby.

import type { Reply } from "@hanabi-live/client-core/Connection.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import * as modals from "@hanabi-live/client-core/modals.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { Table } from "@hanabi-live/client-core/tablesSlice.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import type { TableId } from "@hanabi-live/data";
import type { PlayerIndex } from "@hanabi-live/game";
import {
  returnedTableIdChanged,
  tableRequestSentChanged,
} from "../pregame/pregameSlice.ts";

/**
 * Whether the server is still answering a request to join, spectate, return to, or leave a table. A
 * caller that sends a leave before such a request checks it first, so that a second click sends
 * nothing at all.
 */
export function isTableRequestSent(): boolean {
  return store.getState().pregame.tableRequestSent;
}

/**
 * Sends a request to join, spectate, return to, or leave a table, unless the server is still
 * answering the last one. Otherwise the second click of a double-click would repeat it, and the
 * server would refuse it with an error. The buttons that send these are disabled until then.
 */
export function sendTableRequest(send: (onReply: () => void) => void): void {
  if (isTableRequestSent()) {
    return;
  }

  store.dispatch(tableRequestSentChanged(true));
  send(() => {
    store.dispatch(tableRequestSentChanged(false));
  });
}

/** Whether the screen that we are on can take us to another table: the lobby or a pre-game. */
function canGoToTableFromScreen(): boolean {
  const { screen } = store.getState().session;
  return screen === Screen.Lobby || screen === Screen.PreGame;
}

/** `onRefused` runs when the server refuses the request. */
export function tableSpectate(
  table: Table,
  shadowingPlayerIndex?: PlayerIndex,
  onRefused?: () => void,
): void {
  if (!canGoToTableFromScreen()) {
    return;
  }

  sendTableRequest((onReply) => {
    globals.connection.send(
      "tableSpectate",
      {
        tableId: table.tableId,
        shadowingPlayerIndex,
      },
      (reply) => {
        onReply();
        if (!reply.ok && reply.refused) {
          onRefused?.();
        }
      },
    );
  });
  // (We will get a "tableJoined" response back from the server.)
}

/**
 * `leaveTableId` is our other unstarted table. We leave it only when the join is sent, so that a
 * player who cancels the password modal keeps their seat there.
 */
export function tableJoin(table: Table, leaveTableId?: TableId): void {
  if (!canGoToTableFromScreen()) {
    return;
  }

  if (table.passwordProtected) {
    modals.askForPassword(table.tableId, leaveTableId);
  } else {
    sendTableRequest((onReply) => {
      if (leaveTableId !== undefined) {
        globals.connection.send("tableLeave", { tableId: leaveTableId });
      }
      globals.connection.send("tableJoin", { tableId: table.tableId }, onReply);
    });
    // (We will get a "tableJoined" response back from the server.)
  }
}

/**
 * Asks the server to take us back to a table where we have a seat. Every such request goes through
 * here, so that the pre-game knows that we did not just take the seat.
 */
export function sendReattend(
  tableId: TableId,
  onReply: (reply: Reply<"tableReattend">) => void,
): void {
  store.dispatch(returnedTableIdChanged(tableId));
  globals.connection.send("tableReattend", { tableId }, onReply);
}

export function tableReattend(table: Table): void {
  if (store.getState().session.screen !== Screen.Lobby) {
    return;
  }

  sendTableRequest((onReply) => {
    sendReattend(table.tableId, onReply);
  });
  // (We will get a "tableJoined" response back from the server, whose stage says whether the game
  // has started.)
}
