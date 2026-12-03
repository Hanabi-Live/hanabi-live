// Moving between the lobby and the screens that show past games and other scores.

import { HISTORY_HASH, PATH } from "@hanabi-live/client-core/constants.ts";
import { screenChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { setBrowserAddressBarPath } from "@hanabi-live/client-core/utils.ts";
import { otherScoresShown } from "./gameHistory/historySlice.ts";
import { getOtherScoresHash } from "./historyHash.ts";

/** Shows our past games. The list loads when the screen opens. */
export function show(): void {
  store.dispatch(screenChanged(Screen.History));
  if (
    globalThis.location.pathname === PATH.LOBBY
    && globalThis.location.hash === ""
  ) {
    setBrowserAddressBarPath(PATH.LOBBY, HISTORY_HASH);
  }
}

export function hide(): void {
  store.dispatch(screenChanged(Screen.Lobby));
  setBrowserAddressBarPath(PATH.LOBBY, undefined);
}

/**
 * The state of the browser history entry that `showOtherScoresFromHistory` adds, so that leaving
 * the other scores goes back to the past games before it. Other entries that show the other scores,
 * such as the one that a replay opened from them leaves behind, do not have it.
 */
const PUSHED_OTHER_SCORES_STATE = "pushedOtherScores";

/** Whether this page added an entry with `PUSHED_OTHER_SCORES_STATE`, since a reload. */
let otherScoresPushed = false;

/** Shows the other games on the seed of one of our games. */
export function showOtherScoresFromHistory(seed: string): void {
  showOtherScores(seed);
  const { href } = globalThis.location;
  setBrowserAddressBarPath(PATH.LOBBY, getOtherScoresHash(seed), "push");
  if (globalThis.location.href === href) {
    return;
  }
  globalThis.history.replaceState(PUSHED_OTHER_SCORES_STATE, "");
  otherScoresPushed = true;
}

export function showOtherScores(seed: string): void {
  store.dispatch(otherScoresShown(seed));
  store.dispatch(screenChanged(Screen.HistoryOtherScores));
}

export function hideOtherScores(): void {
  store.dispatch(screenChanged(Screen.History));
  // A new entry would make the browser's Back button open the other scores again. (After a reload,
  // the entry before belongs to the old page, and going back to it would load the page again.)
  if (
    otherScoresPushed
    && globalThis.history.state === PUSHED_OTHER_SCORES_STATE
  ) {
    otherScoresPushed = false;
    globalThis.history.back();
  } else {
    setBrowserAddressBarPath(PATH.LOBBY, HISTORY_HASH);
  }
}
