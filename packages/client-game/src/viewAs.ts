// Viewing a game from a player's seat. A spectator of an ongoing game "shadows" the player: they
// see the game as that player does, with that player's cards hidden. In a replay, the seat changes
// which hand is first and what we deduce about each card.

import { globals as lobbyGlobals } from "@hanabi-live/client-core/Globals.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { PlayerIndex } from "@hanabi-live/game";
import { backToLobby } from "./backToLobby.ts";
import { currentState } from "./gameSession.ts";
import { gameUpdated } from "./gameSlice.ts";

/** The seat that we view the game from, or `undefined` when we do not view it from a seat. */
export function getViewedSeat(): PlayerIndex | undefined {
  const state = currentState();
  if (state.playing || state.finished) {
    return state.metadata.ourPlayerIndex;
  }

  const ourSpectator = state.spectators.find(
    (spectator) => spectator.username === state.metadata.ourUsername,
  );
  return ourSpectator?.shadowingPlayerIndex;
}

/** Whether we can choose the seat that we view the game from. Players have their own seat. */
export function canChooseSeat(): boolean {
  return !currentState().playing;
}

/**
 * Views the game from a player's seat, or with no seat when the index is `undefined`. In an ongoing
 * game, the page reloads the game, so this happens after the current event ends.
 */
export function viewAs(playerIndex: PlayerIndex | undefined): void {
  if (!canChooseSeat()) {
    return;
  }

  // An ongoing game: watch it again, shadowing the player.
  if (!currentState().finished) {
    setTimeout(() => {
      // Going back to the lobby clears the table ID.
      const tableId = lobbyGlobals.joinedTableId;
      backToLobby();
      lobbyGlobals.connection.send("tableSpectate", {
        tableId,
        shadowingPlayerIndex: playerIndex,
      });
    }, 0);
    return;
  }

  // A replay: the client changes the seat, so the replay keeps going for everyone.
  store.dispatch(
    gameUpdated({
      type: "seatChosen",
      playerIndex,
    }),
  );
}
