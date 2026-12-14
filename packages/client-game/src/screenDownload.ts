// The game screens load only when a game first shows them. Their code can fail to download, such as
// on a bad connection or after an update.

import * as modals from "@hanabi-live/client-core/modals.ts";
import { reloadOutdatedClient } from "@hanabi-live/client-core/outdatedClient.ts";

const SCREEN_DOWNLOAD_ERROR =
  "Failed to download the game screen. Please reload the page to retry.";

/**
 * Handles an error from the import of a game screen's code. Returns false if the error is a bug in
 * that code, which the caller must report.
 *
 * After an update, the server no longer has the files of the previous version, so the page reloads.
 * If it already did, the download failed for another reason, such as a bad connection. Browsers
 * reject the import with a `TypeError` then, so the player sees a message that asks them to reload.
 */
export function handleScreenDownloadError(error: unknown): boolean {
  if (reloadOutdatedClient()) {
    return true;
  }
  if (error instanceof TypeError) {
    modals.showError(SCREEN_DOWNLOAD_ERROR);
    return true;
  }
  return false;
}
