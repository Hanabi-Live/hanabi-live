// What the rest of the client uses of the classic screen. "../classicScreen.ts" loads this module
// when a player first uses the classic screen.

import { globals as lobbyGlobals } from "@hanabi-live/client-core/Globals.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { HanabiUi } from "./HanabiUi.ts";
import { StateObserver } from "./reactive/StateObserver.ts";
import * as tooltips from "./tooltips.ts";
import { globals, replaceGlobals } from "./UiGlobals.ts";
import { uiInit } from "./uiInit.ts";

export * as arrows from "./arrows.ts";
export { showChatModal } from "./chatWindow.ts";
export { HanabiUi } from "./HanabiUi.ts";
export * as hotkeys from "./hotkeys.ts";
export { onSpectatorsChanged } from "./reactive/views/spectatorsView.ts";
export * as serverUpdates from "./serverUpdates.ts";
export { closeAllTooltips, getEditingNote } from "./tooltips.ts";
export { releaseSubscriptions, resetGlobals } from "./UiGlobals.ts";
export { uiInit } from "./uiInit.ts";

/** Clears the player clock tooltips that an earlier game left. */
export function clearPlayerTimeTooltips(): void {
  tooltips.clearPlayerTimeTooltips();
}

/** Lets the classic screen's views observe the game's state. */
export function observeState(): void {
  globals.stateObserver = new StateObserver();
}

/**
 * Builds the classic screen for the open game, when a player switches to it from the New UI. If the
 * server has not described the game yet, the screen is drawn when it does.
 */
export function buildForOpenGame(): void {
  if (lobbyGlobals.ui !== undefined) {
    return;
  }

  const ui = new HanabiUi();
  lobbyGlobals.ui = ui;
  if (store.getState().game.current === undefined) {
    return;
  }

  uiInit(() => {
    observeState();
    ui.drawOutsideGameState();
  });
}

/**
 * Removes the classic screen when the New UI shows in its place, so that the hidden screen does not
 * draw every change of the game. The game's state stays, and "buildForOpenGame" builds the screen
 * again from it.
 */
export function destroyForNewUi(): void {
  if (lobbyGlobals.ui === undefined) {
    return;
  }

  lobbyGlobals.ui.destroy();
  lobbyGlobals.ui = undefined;
  replaceGlobals();
}
