// Sends the player's move from either game screen.

import { globals as lobbyGlobals } from "@hanabi-live/client-core/Globals.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { currentState } from "./gameSession.ts";
import { gameUpdated, moveSent, sentMoveCleared } from "./gameSlice.ts";
import * as hypothetical from "./hypothetical.ts";
import { isOurSeat } from "./ourSeat.ts";
import * as replay from "./replay.ts";
import type { ClientAction } from "./types/ClientAction.ts";
import { toWireAction } from "./wire.ts";

/**
 * Whether the server takes a move in the game now. It refuses one while the game is paused, and a
 * move cannot reach it while we reconnect. (A hypothetical goes on while the game is paused.)
 */
export function canSendMove(): boolean {
  return (
    currentState().pause.pausingPlayerIndex === undefined
    && !store.getState().session.reconnecting
  );
}

/** The move of this turn no longer waits for the server's answer. */
export function clearSentMove(turnNum: number): void {
  if (store.getState().game.sentMove?.turnNum === turnNum) {
    store.dispatch(sentMoveCleared());
  }
}

/**
 * Sends a move that we marked as sent on this turn. When the server refuses it, or it never reaches
 * the server (such as when the connection is down), the move no longer waits. A move that succeeds
 * ends the turn instead.
 */
export function sendPlayerAction(
  move: ClientAction,
  turnNum: number,
  onRefused?: () => void,
): void {
  lobbyGlobals.connection.send(
    "playerAction",
    toWireAction(getJoinedTableId(), move),
    (reply) => {
      if (reply.ok) {
        return;
      }

      onRefused?.();
      clearSentMove(turnNum);
    },
  );
}

/**
 * Makes the move in the game, or in the hypothetical when there is one. When it is not our turn,
 * the move is queued instead, if the player allows that. `onNotDone` is called when the move is
 * neither made nor queued, or when the server refuses it. A dragged card uses it to go back.
 */
export function sendMove(
  clientAction: ClientAction,
  onNotDone?: () => void,
): void {
  const state = currentState();

  if (state.replay.hypothetical !== undefined) {
    if (!hypothetical.sendHypotheticalAction(clientAction)) {
      onNotDone?.();
    }
    return;
  }

  // A spectator who watches from a player's seat does not move for them.
  if (!state.playing) {
    onNotDone?.();
    return;
  }

  const { turnNum, currentPlayerIndex } = state.ongoingGame.turn;

  if (isOurSeat(currentPlayerIndex, state.metadata)) {
    // Until the server answers the move that we sent on this turn, a second move would be refused.
    // This stops a fast double click with the speedrun controls.
    if (store.getState().game.sentMove?.turnNum === turnNum || !canSendMove()) {
      onNotDone?.();
      return;
    }
    replay.exit(); // Close the in-game replay in case we preplayed a card in the replay.

    // Until the server's answer arrives, the classic screen shows an animation in place of the clue
    // area (see "oldUi/turn.ts"), and the New UI marks the place where the player acted (see
    // "newUi/SendingMark.tsx").
    store.dispatch(
      moveSent({
        move: clientAction,
        turnNum,
        queued: false,
      }),
    );

    sendPlayerAction(clientAction, turnNum, onNotDone);
    return;
  }

  if (store.getState().session.settings.preplay) {
    store.dispatch(
      gameUpdated({
        type: "premove",
        premove: clientAction,
      }),
    );
  }

  // The move is not queued when the player has pre-playing off, or when the game refuses it.
  if (currentState().premove === undefined) {
    onNotDone?.();
  }
}
