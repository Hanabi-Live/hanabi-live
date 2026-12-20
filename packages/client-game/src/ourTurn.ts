// When it becomes our turn in a game in progress, we get a desktop notification, and the move that
// we queued (a premove) is sent. Every kind of queued move (a play, a discard, or a clue) follows
// the same rules, and this file is the only place that sends one. (It is also dropped when the game
// finishes.) The rules:
// - It waits while it is another player's turn.
// - It waits while the game is paused, or while our queued pause is about to pause it. It is sent
//   when the game is unpaused on our turn.
// - It is dropped when we arrive at our turn after we missed moves, such as after a reconnection.
//   We queued it for a game that we no longer know.
// - It is dropped when the game no longer allows it.

import { globals } from "@hanabi-live/client-core/Globals.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import * as notifications from "@hanabi-live/client-core/notifications.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import {
  doesCardMatchClue,
  getClueCost,
  getVariantByRecipe,
  isDiscardAllowed,
  msgClueToClue,
} from "@hanabi-live/game";
import { getClassicScreen } from "./classicScreen.ts";
import { PREPLAY_DELAY_MILLISECONDS } from "./constants.ts";
import { currentState } from "./gameSession.ts";
import { gameUpdated, moveSent, sentMoveCleared } from "./gameSlice.ts";
import { getLastClueType, isClueAllowed } from "./isClueAllowed.ts";
import { isOurTurnInOngoingGame } from "./isOurTurn.ts";
import type { ClientAction } from "./types/ClientAction.ts";
import type { State } from "./types/State.ts";
import { toWireAction } from "./wire.ts";

export function onOurTurn(state: State): void {
  if (store.getState().session.settings.desktopNotification) {
    notifications.send("It is your turn.", "turn");
  }

  sendQueuedMove(state);
}

/** Drops the move that we queued, if there is one. */
export function dropQueuedMove(): void {
  store.dispatch(
    gameUpdated({
      type: "premove",
      premove: undefined,
    }),
  );
}

/** Whether the game is paused, or our queued pause is about to pause it on our turn. */
function isPausedOrAboutToPause(state: State): boolean {
  return state.pause.pausingPlayerIndex !== undefined || state.pause.queued;
}

/**
 * Sends the move that we queued while it was another player's turn. Call it when our turn starts,
 * and when the game is unpaused. It does nothing when the move must wait (see the top of this
 * file). A move that the game no longer allows is dropped instead.
 */
export function sendQueuedMove(state: State): void {
  const { premove } = state;
  if (
    premove === undefined
    || !isOurTurnInOngoingGame(currentState())
    || isPausedOrAboutToPause(state)
  ) {
    return;
  }

  // Make a copy of the premove values.
  const oldPremove = { ...premove };
  const { turnNum } = state.ongoingGame.turn;
  const allowed = isPremoveAllowed(state, oldPremove);

  // Until the server answers, the move counts as sent, so that we cannot make a second move on this
  // turn, and so that the New UI shows that the queued move is on its way (see "sendMove.ts" and
  // "newUi/useQueuedMove.ts"). A move that is dropped does not count as sent.
  if (allowed) {
    store.dispatch(
      moveSent({
        move: oldPremove,
        turnNum,
        queued: true,
      }),
    );
  }

  dropQueuedMove();

  if (!allowed) {
    return;
  }

  /** The move was not sent, or the server refused it, so it no longer waits. */
  function clearSentMove() {
    if (store.getState().game.sentMove?.turnNum === turnNum) {
      store.dispatch(sentMoveCleared());
    }
  }

  // We do not want to send the action right away, or else it introduces bugs.
  setTimeout(() => {
    // As a sanity check, ensure that it is still our turn, and that the game was not paused in the
    // meantime. (The server refuses a move in a paused game.)
    const { current } = store.getState().game;
    if (
      current === undefined
      || !isOurTurnInOngoingGame(current)
      || isPausedOrAboutToPause(current)
    ) {
      clearSentMove();
      return;
    }

    globals.connection.send(
      "playerAction",
      toWireAction(getJoinedTableId(), oldPremove),
      (reply) => {
        if (!reply.ok) {
          clearSentMove();
        }
      },
    );

    // On the classic screen, hide the arrows of the queued move.
    getClassicScreen()?.arrows.hideAll();
  }, PREPLAY_DELAY_MILLISECONDS);
}

/** Whether the game still allows the move that we queued. */
function isPremoveAllowed(state: State, premove: ClientAction): boolean {
  const { clueTokens, hands, clues } = state.ongoingGame;
  const { metadata } = state;
  const variant = getVariantByRecipe(metadata.options.variantRecipe);
  switch (premove.type) {
    // Prevent pre-cluing if there is not a clue available, or if the clue now breaks a rule, such
    // as when the cards that it touched have left the hand.
    case "clue": {
      if (clueTokens < getClueCost(variant)) {
        return false;
      }
      const clue = msgClueToClue(premove.clue, variant);
      const hand = hands[premove.receiverIndex] ?? [];
      const numMatched = hand.filter((order) => {
        const { suitIndex, rank } = state.cardIdentities[order] ?? {};
        return (
          suitIndex !== undefined
          && rank !== undefined
          && doesCardMatchClue(variant, clue, suitIndex, rank)
        );
      }).length;
      return isClueAllowed(
        {
          clue,
          numMatched,
          lastClueType: getLastClueType(clues),
        },
        variant,
      );
    }

    // Prevent discarding if the team is at the maximum number of clues.
    case "discard": {
      return isDiscardAllowed(clueTokens, variant);
    }

    default: {
      return true;
    }
  }
}
