// The New UI's game screen loads when a game first shows it, so that the players of the classic
// screen do not download it.

import { reloadOutdatedClient } from "@hanabi-live/client-core/outdatedClient.ts";
import { lazy } from "react";

/**
 * The New UI's game screen, which a `Suspense` element must hold. If it cannot load, the page
 * reloads. (After an update, the server no longer has the files of the previous version.)
 */
export const LazyGameScreen = lazy(async () => {
  try {
    const { GameScreen } = await import("./GameScreen.tsx");
    return { default: GameScreen };
  } catch (error) {
    if (reloadOutdatedClient()) {
      return await new Promise<never>(() => {
        // The page reloads soon, so the screen never needs to show.
      });
    }
    throw error;
  }
});
