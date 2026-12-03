import { store } from "@hanabi-live/client-core/store.ts";
import * as gameSession from "../gameSession.ts";
import { globals } from "./UiGlobals.ts";
import * as arrows from "./arrows.ts";
import * as cluePreview from "./cluePreview.ts";

export function resetSelectedClue(): void {
  // Reset the clue UI, leaving the last target player selected.
  globals.elements.clueTypeButtonGroup!.clearPressed();
  cluePreview.reset();

  globals.layers.UI.batchDraw();
}

/**
 * Shows an animation in place of the clue area on the classic screen, until the server answers the
 * move that we sent.
 */
function showWaitingOnServer() {
  globals.elements.clueArea?.hide();
  globals.elements.waitingOnServer?.show();
  globals.elements.waitingOnServerAnimation?.start();
}

/**
 * The move did not end our turn, so the classic screen shows the clue area again. (When a turn
 * ends, "turnView.ts" does this.)
 */
function hideWaitingOnServer() {
  if (!gameSession.isOpen()) {
    return;
  }

  globals.elements.waitingOnServer?.hide();
  globals.elements.waitingOnServerAnimation?.stop();
  globals.elements.clueArea?.visible(
    globals.state.replay.segment === undefined,
  );
  globals.layers.UI.batchDraw();
}

/**
 * Shows on the classic screen the move that we sent on our turn, until the server answers it.
 * Returns the function that stops. (A queued move does not show, and "ourTurn.ts" hides its arrows
 * when it sends it.)
 */
export function observeSentMove(): () => void {
  let previous = store.getState().game;
  return store.subscribe(() => {
    const next = store.getState().game;
    const { sentMove } = previous;
    const sameGame = next.current === previous.current;
    previous = next;
    if (next.sentMove === sentMove) {
      return;
    }

    if (next.sentMove !== undefined) {
      if (!next.sentMove.queued) {
        arrows.hideAll();
        showWaitingOnServer();
      }
      return;
    }

    // The server refused the move, or it never reached the server. (A new game also clears it.)
    if (sameGame && sentMove !== undefined && !sentMove.queued) {
      hideWaitingOnServer();
    }
  });
}
