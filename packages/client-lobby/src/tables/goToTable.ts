import { store } from "@hanabi-live/client-core/store.ts";
import type { Table } from "@hanabi-live/client-core/tablesSlice.ts";
import { getAction, isPlayer } from "@hanabi-live/client-core/tablesSlice.ts";
import { tableJoin, tableReattend, tableSpectate } from "./tableActions.ts";

/** Goes to a table: back to our own game, or to join or watch another one. */
export function goToTable(table: Table): void {
  const joined = isPlayer(table, store.getState().session.username);
  switch (getAction(table, joined)) {
    case "join": {
      // Trying to join a full table tells its players that someone else wants to play.
      tableJoin(table);
      break;
    }

    case "spectate": {
      tableSpectate(table.tableId);
      break;
    }

    case "resume": {
      tableReattend(table);
      break;
    }
  }
}
