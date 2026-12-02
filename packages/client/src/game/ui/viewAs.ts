// Viewing a game from a player's seat. A spectator of an ongoing game "shadows" the player: they
// see the game as that player does, with that player's cards hidden. In a replay, the seat changes
// which hand is first and what we deduce about each card.

import type { PlayerIndex } from "@hanabi-live/game";
import { globals as lobbyGlobals } from "../../Globals.ts";
import { store } from "../../store.ts";
import { backToLobby } from "../backToLobby.ts";
import { gameUpdated } from "../gameSlice.ts";
import { globals } from "./UiGlobals.ts";

/** The seat that we view the game from, or `undefined` when we do not view it from a seat. */
export function getViewedSeat(): PlayerIndex | undefined {
  if (globals.state.playing || globals.state.finished) {
    return globals.metadata.ourPlayerIndex;
  }

  const ourSpectator = globals.state.spectators.find(
    (spectator) => spectator.username === globals.metadata.ourUsername,
  );
  return ourSpectator?.shadowingPlayerIndex;
}

/** Whether we can choose the seat that we view the game from. Players have their own seat. */
export function canChooseSeat(): boolean {
  return !globals.state.playing;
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
  if (!globals.state.finished) {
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
