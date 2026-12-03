// What the buttons of the navigation bar do, which their hotkeys also do.

import { globals } from "@hanabi-live/client-core/Globals.ts";
import { showWarning } from "@hanabi-live/client-core/modals.ts";
import type { RootState } from "@hanabi-live/client-core/store.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import {
  isPlayer,
  selectTable,
  selectTables,
} from "@hanabi-live/client-core/tablesSlice.ts";
import { MAX_PLAYERS, MIN_PLAYERS } from "@hanabi-live/game";
import { createSelector } from "@reduxjs/toolkit";
import * as pregame from "../pregame/pregame.ts";
import { startGameSentChanged } from "../pregame/pregameSlice.ts";
import {
  isEnteringTable,
  tableJoin,
  tableSpectate,
} from "../tables/tableActions.ts";

/** Whether we can start the game: we own the table, and it has enough players. */
export function selectCanStartGame(state: RootState): boolean {
  const { game, startGameSent, startGameCooldown } = state.pregame;
  return (
    game !== undefined
    && game.owner.userId === state.session.userId
    && game.players.length >= MIN_PLAYERS
    && game.players.length <= MAX_PLAYERS
    && !startGameSent
    && !startGameCooldown
  );
}

/** A spectator can join the game, and a player can spectate it instead. */
export const selectJoinButton = createSelector(
  [
    (state: RootState) => state.pregame.game,
    (state: RootState) => state.session.username,
  ],
  (
    game,
    username,
  ): {
    readonly type: "join" | "spectate";
    readonly enabled: boolean;
  } => {
    if (game === undefined) {
      return {
        type: "join",
        enabled: false,
      };
    }

    const seated = game.players.some((player) => player.username === username);
    return seated
      ? {
          type: "spectate",
          enabled: game.players.length >= MIN_PLAYERS,
        }
      : {
          type: "join",
          enabled: game.players.length < game.settings.maxPlayers,
        };
  },
);

export function startGame(): void {
  store.dispatch(startGameSentChanged(true));
  globals.connection.send(
    "tableStart",
    {
      tableId: globals.joinedTableId,
      intendedPlayerIds:
        store.getState().pregame.game?.players.map((player) => player.userId)
        ?? [],
    },
    () => {
      // The started game arrives before the reply. A start that the server refused or ignored, such
      // as one from an outdated view, can be sent again.
      store.dispatch(startGameSentChanged(false));
    },
  );
}

export function joinGame(): void {
  const table = selectTable(store.getState(), globals.joinedTableId);
  if (table === undefined || isEnteringTable()) {
    return;
  }

  const oldTable = selectTables(store.getState()).find(
    (value) =>
      isPlayer(value, store.getState().session.username)
      && value.phase.type !== "sharedReplay",
  );
  if (oldTable !== undefined) {
    if (oldTable.phase.type !== "pregame") {
      showWarning(
        "You cannot join more than one table at a time. Terminate your other game before joining a new one.",
      );
      return;
    }
    globals.connection.send("tableLeave", { tableId: oldTable.tableId });
  }
  tableJoin(table);
}

export function spectateGame(): void {
  const table = selectTable(store.getState(), globals.joinedTableId);
  // The connection drops a request that it cannot send. A second click before the server answers
  // the first would send a leave after the spectate, and take us out of the table.
  if (
    table === undefined
    || !globals.connection.canSend()
    || isEnteringTable()
  ) {
    return;
  }

  // We stay on the pre-game screen, so the "tableLeft" that answers our leave must not hide it. The
  // table stays ours, because the buttons and the chat of the pre-game still use it.
  globals.connection.send("tableLeave", { tableId: table.tableId });
  globals.spectatingInsteadTableId = table.tableId;
  tableSpectate(table);
}

export function returnToLobby(): void {
  pregame.hide();
  globals.unattendTable();
}

/** Whether the server is still answering our "tableLeave" from "Leave Game". */
let leaving = false;

export function leaveGame(): void {
  // "Leave Game" and "Return to Lobby" are the same for spectators.
  const table = selectTable(store.getState(), globals.joinedTableId);
  if (table === undefined) {
    return;
  }

  if (
    table.spectators.some(
      (spectator) => spectator.username === store.getState().session.username,
    )
  ) {
    returnToLobby();
  } else if (!leaving) {
    // A second click before the server answers would leave a table that we already left, and show
    // an error.
    leaving = true;
    globals.connection.send(
      "tableLeave",
      { tableId: globals.joinedTableId },
      () => {
        leaving = false;
      },
    );
  }
}
