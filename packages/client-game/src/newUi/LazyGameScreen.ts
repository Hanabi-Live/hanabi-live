// The New UI's game screen loads when a game first shows it, so that the players of the classic
// screen do not download it.

import { lazy } from "react";
import { handleScreenDownloadError } from "../screenDownload.ts";

/**
 * The New UI's game screen, which a `Suspense` element must hold. If it cannot download, the page
 * reloads, or the player sees why.
 */
export const LazyGameScreen = lazy(async () => {
  try {
    const { GameScreen } = await import("./GameScreen.tsx");
    return { default: GameScreen };
  } catch (error) {
    if (handleScreenDownloadError(error)) {
      return await new Promise<never>(() => {
        // The page reloads soon, or the player must reload it, so the screen never needs to show.
      });
    }
    throw error;
  }
});
