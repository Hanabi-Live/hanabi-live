import { store } from "@hanabi-live/client-core/store.ts";
import { globals } from "./UiGlobals.ts";

/**
 * Shows on the classic screen whether we wait for the server to answer our request to play again.
 * While we wait, the restart button cannot be used.
 */
export function showPending(pending: boolean): void {
  globals.elements.restartButton?.setEnabled(!pending);
  globals.elements.restartContents?.visible(!pending);
  globals.elements.restartWaitingOnServer?.visible(pending);
  if (pending) {
    globals.elements.restartArea?.show();
    globals.elements.restartWaitingOnServerAnimation?.start();
  } else {
    globals.elements.restartWaitingOnServerAnimation?.stop();
  }
  globals.layers.UI2.batchDraw();
}

/**
 * Shows each change of the restart request on the classic screen. Returns the function that stops.
 */
export function observePending(): () => void {
  let previous = store.getState().game.restartSent;
  return store.subscribe(() => {
    const { restartSent } = store.getState().game;
    if (restartSent === previous) {
      return;
    }

    previous = restartSent;
    showPending(restartSent);
  });
}
