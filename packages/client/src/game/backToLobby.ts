import { assertDefined } from "complete-common";
import { globals as lobbyGlobals } from "../Globals.ts";
import { PATH } from "../constants.ts";
import { typingCleared } from "../lobby/pregame/pregameSlice.ts";
import { store } from "../store.ts";
import * as tooltips from "../tooltips.ts";
import { setBrowserAddressBarPath } from "../utils.ts";
import * as clock from "./clock.ts";

/**
 * Hides the game screen. "main.ts" sets it when the page starts, so that the New UI, which calls
 * `backToLobby`, does not load the classic screen that "main.ts" draws.
 */
let hideGameScreen: (() => void) | undefined;

export function setHideGameScreen(hide: () => void): void {
  hideGameScreen = hide;
}

export function backToLobby(): void {
  // Hide any tooltips, if showing.
  tooltips.closeAllTooltips();

  // Stop counting the clocks.
  clock.stop();

  // Clear the typing list.
  store.dispatch(typingCleared());

  // Update the address bar.
  setBrowserAddressBarPath(PATH.LOBBY);

  lobbyGlobals.unattendTable();
  assertDefined(
    hideGameScreen,
    "The game screen cannot hide before it starts.",
  );
  hideGameScreen();
}
