// What the buttons of the navigation bar do, which their hotkeys also do.

import { globals } from "@hanabi-live/client-core/Globals.ts";
import {
  getJoinedTableId,
  getTableId,
} from "@hanabi-live/client-core/joinedTable.ts";
import { showWarning } from "@hanabi-live/client-core/modals.ts";
import { joinedTableChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import type { RootState } from "@hanabi-live/client-core/store.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import {
  isPlayer,
  selectIsPlayingAtTable,
  selectTable,
  selectTables,
} from "@hanabi-live/client-core/tablesSlice.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { MAX_PLAYERS, MIN_PLAYERS } from "@hanabi-live/game";
import { createSelector } from "@reduxjs/toolkit";
import * as pregame from "../pregame/pregame.ts";
import { startGameSentChanged } from "../pregame/pregameSlice.ts";
import {
  isTableRequestSent,
  sendTableRequest,
  tableJoin,
  tableSpectate,
} from "../tables/tableActions.ts";

/** Whether we can create a game: we are not creating one, and we do not play at a table. */
export function selectCanCreateGame(state: RootState): boolean {
  return !state.session.creatingTable && !selectIsPlayingAtTable(state);
}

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

/**
 * Whether we can change the options of the table, or suggest options to its owner. The server
 * refuses both from a spectator.
 */
export function selectCanChangeOptions(state: RootState): boolean {
  return (
    state.pregame.game?.players.some(
      (player) => player.userId === state.session.userId,
    ) ?? false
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
      tableId: getJoinedTableId(),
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
  const table = selectTable(store.getState(), getJoinedTableId());
  if (table === undefined || isTableRequestSent()) {
    return;
  }

  const oldTable = selectTables(store.getState()).find(
    (value) =>
      isPlayer(value, store.getState().session.username)
      && value.phase.type !== "sharedReplay",
  );
  if (oldTable !== undefined && oldTable.phase.type !== "pregame") {
    showWarning(
      "You cannot join more than one table at a time. Terminate your other game before joining a new one.",
    );
    return;
  }
  // The server refuses a join while we sit at another table, so the join leaves that table first.
  tableJoin(table, oldTable?.tableId);
}

export function spectateGame(): void {
  const table = selectTable(store.getState(), getJoinedTableId());
  // The connection drops a request that it cannot send. A second click before the server answers
  // the first would send a leave after the spectate, and take us out of the table.
  if (
    table === undefined
    || !globals.connection.canSend()
    || isTableRequestSent()
  ) {
    return;
  }

  // We stay on the pre-game screen, so the "tableLeft" that answers our leave must not hide it. The
  // table stays ours, because the buttons and the chat of the pre-game still use it.
  globals.connection.send("tableLeave", { tableId: table.tableId });
  globals.spectatingInsteadTableId = table.tableId;
  tableSpectate(table.tableId, undefined, () => {
    // The server refused our leave too, so we still play at the table.
    if (globals.spectatingInsteadTableId === table.tableId) {
      globals.spectatingInsteadTableId = undefined;
      return;
    }
    // We left the table, and the server does not let us watch it, such as when a player there
    // blocked us. So we are no longer at the table, and "tableLeft" did not hide its pre-game.
    if (
      getTableId() !== table.tableId
      || store.getState().session.screen !== Screen.PreGame
    ) {
      return;
    }
    pregame.hide();
    store.dispatch(joinedTableChanged(undefined));
  });
}

export function returnToLobby(): void {
  pregame.hide();
  globals.unattendTable();
}

export function leaveGame(): void {
  // "Leave Game" and "Return to Lobby" are the same for spectators.
  const table = selectTable(store.getState(), getJoinedTableId());
  if (table === undefined) {
    return;
  }

  if (
    table.spectators.some(
      (spectator) => spectator.username === store.getState().session.username,
    )
  ) {
    returnToLobby();
  } else {
    const tableId = getJoinedTableId();
    sendTableRequest((onReply) => {
      globals.connection.send("tableLeave", { tableId }, onReply);
    });
  }
}
