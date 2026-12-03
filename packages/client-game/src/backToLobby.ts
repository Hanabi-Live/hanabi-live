import { globals as lobbyGlobals } from "@hanabi-live/client-core/Globals.ts";
import { PATH } from "@hanabi-live/client-core/constants.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import * as tooltips from "@hanabi-live/client-core/tooltips.ts";
import { typingCleared } from "@hanabi-live/client-core/typingSlice.ts";
import { setBrowserAddressBarPath } from "@hanabi-live/client-core/utils.ts";
import { assertDefined } from "complete-common";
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
