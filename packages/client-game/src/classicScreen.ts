// The classic game screen draws with Konva. It loads only when a player first uses it, so that the
// players of the New UI do not download it.

import type * as Classic from "./oldUi/classic.ts";
import { handleScreenDownloadError } from "./screenDownload.ts";

type ClassicModule = typeof Classic;

let loaded: ClassicModule | undefined;
let loading: Promise<ClassicModule> | undefined;

/** The classic screen's module, or `undefined` if no game has used the classic screen yet. */
export function getClassicScreen(): ClassicModule | undefined {
  return loaded;
}

/**
 * Calls the function with the classic screen's module: now if it has loaded, or else when it loads.
 * If it cannot download, the page reloads, or the player sees why.
 */
export function withClassicScreen(
  callback: (classic: ClassicModule) => void,
): void {
  if (loaded !== undefined) {
    callback(loaded);
    return;
  }

  loading ??= import("./oldUi/classic.ts");
  loading
    .then((module) => {
      loaded = module;
      callback(module);
    })
    .catch((error: unknown) => {
      if (loaded === undefined) {
        loading = undefined;
        if (handleScreenDownloadError(error)) {
          return;
        }
      }
      reportError(error);
    });
}
