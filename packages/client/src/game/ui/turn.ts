import * as gameSession from "../gameSession.ts";
import { globals } from "./UiGlobals.ts";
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
export function showWaitingOnServer(): void {
  globals.elements.clueArea?.hide();
  globals.elements.waitingOnServer?.show();
  globals.elements.waitingOnServerAnimation?.start();
}

/**
 * The move did not end our turn, so the classic screen shows the clue area again. (When a turn
 * ends, "turnView.ts" does this.)
 */
export function hideWaitingOnServer(): void {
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
