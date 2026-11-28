// Moving between the lobby and the screens that show past games and other scores.

import { HISTORY_HASH, PATH } from "../constants.ts";
import { screenChanged } from "../sessionSlice.ts";
import { store } from "../store.ts";
import { setBrowserAddressBarPath } from "../utils.ts";
import { otherScoresShown } from "./gameHistory/historySlice.ts";
import { getOtherScoresHash } from "./historyHash.ts";
import { Screen } from "./types/Screen.ts";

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
 * Whether the other scores came from our past games with a new entry in the browser history, so
 * that leaving them goes back to that entry.
 */
let otherScoresPushed = false;

/** Shows the other games on the seed of one of our games. */
export function showOtherScoresFromHistory(seed: string): void {
  showOtherScores(seed);
  setBrowserAddressBarPath(PATH.LOBBY, getOtherScoresHash(seed), "push");
  otherScoresPushed = true;
}

export function showOtherScores(seed: string): void {
  otherScoresPushed = false;
  store.dispatch(otherScoresShown(seed));
  store.dispatch(screenChanged(Screen.HistoryOtherScores));
}

export function hideOtherScores(): void {
  store.dispatch(screenChanged(Screen.History));
  // A new entry would make the browser's Back button open the other scores again.
  if (otherScoresPushed) {
    otherScoresPushed = false;
    globalThis.history.back();
  } else {
    setBrowserAddressBarPath(PATH.LOBBY, HISTORY_HASH);
  }
}
