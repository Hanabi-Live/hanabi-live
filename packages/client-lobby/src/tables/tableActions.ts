// Joining, spectating, and returning to the tables in the lobby.

import { globals } from "@hanabi-live/client-core/Globals.ts";
import * as modals from "@hanabi-live/client-core/modals.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { Table } from "@hanabi-live/client-core/tablesSlice.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import type { PlayerIndex } from "@hanabi-live/game";
import { returnedTableIdChanged } from "../pregame/pregameSlice.ts";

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

  globals.connection.send("tableSpectate", {
    tableId: table.tableId,
    shadowingPlayerIndex,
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
    globals.connection.send("tableJoin", {
      tableId: table.tableId,
    });
    // (We will get a "tableJoined" response back from the server.)
  }
}

export function tableReattend(table: Table): void {
  if (store.getState().session.screen !== Screen.Lobby) {
    return;
  }

  store.dispatch(returnedTableIdChanged(table.tableId));
  globals.connection.send("tableReattend", {
    tableId: table.tableId,
  });
  // (We will get a "tableJoined" response back from the server, whose stage says whether the game
  // has started.)
}
