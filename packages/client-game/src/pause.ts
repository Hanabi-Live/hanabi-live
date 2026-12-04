// Pausing a timed game. A player can pause the game on their turn. On another player's turn, they
// queue a pause instead, and the game pauses when their own turn starts. Any player can unpause it.
// Both game screens use these.

import { globals as lobbyGlobals } from "@hanabi-live/client-core/Globals.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { gameUpdated, pauseSentChanged } from "./gameSlice.ts";
import { isOurSeat } from "./ourSeat.ts";
import type { State } from "./types/State.ts";

/** What pausing does now: pause the game, or queue or unqueue a pause. */
export type PauseAction = "pause" | "queue" | "unqueue";

/**
 * What the pause control does in this state, or `undefined` when it does nothing: in an untimed
 * game, when we do not play, when the game is over, and when the game is already paused.
 */
export function getPauseAction(state: State): PauseAction | undefined {
  if (
    state.metadata.options.timeControl === undefined
    || !state.playing
    || state.finished
    || state.ongoingGame.turn.currentPlayerIndex === undefined
    || state.pause.pausingPlayerIndex !== undefined
  ) {
    return undefined;
  }

  if (isOurSeat(state.ongoingGame.turn.currentPlayerIndex, state.metadata)) {
    return "pause";
  }

  return state.pause.queued ? "unqueue" : "queue";
}

/**
 * Asks the server to pause or unpause the game. Until it answers, the buttons are disabled and
 * their keys do nothing, since the server refuses a second request for the same with an error.
 */
function sendPause(paused: boolean) {
  if (store.getState().game.pauseSent) {
    return;
  }

  store.dispatch(pauseSentChanged(true));
  lobbyGlobals.connection.send(
    "pause",
    {
      tableId: getJoinedTableId(),
      paused,
    },
    () => {
      store.dispatch(pauseSentChanged(false));
    },
  );
}

/** Pauses the game on our turn. On another player's turn, it queues a pause, or unqueues it. */
export function pause(): void {
  const state = store.getState().game.current;
  const action = state === undefined ? undefined : getPauseAction(state);
  if (action === undefined) {
    return;
  }

  if (action === "pause") {
    sendPause(true);
    return;
  }

  // The queued pause shows at once. The server answers with the same state.
  const queued = action === "queue";
  store.dispatch(
    gameUpdated({
      type: "pauseQueue",
      queued,
    }),
  );
  lobbyGlobals.connection.send("pauseQueue", {
    tableId: getJoinedTableId(),
    queued,
  });
}

/** Unpauses the game. Any player can unpause it. */
export function unpause(): void {
  sendPause(false);
}
