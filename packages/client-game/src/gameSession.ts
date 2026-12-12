// The game that the client has open, whichever screen draws it. A game opens with the game screen,
// and loads until the server has sent its state.

import { store } from "@hanabi-live/client-core/store.ts";
import type { Variant } from "@hanabi-live/game";
import { getDefaultVariant, getVariantByRecipe } from "@hanabi-live/game";
import { assertDefined } from "complete-common";
import type { State } from "./types/State.ts";

let open = false;
let loading = false;

/** The text of the last note that we wrote in this game. */
let lastNote = "";

/**
 * The turn of the New UI's note box that the last note was written on, counted from 1, or
 * `undefined` when it has none.
 */
let lastNoteTurn: number | undefined;

/** Whether we asked to play again and the server has not answered yet. */
let restartPending = false;

/** The functions to call when `restartPending` changes. */
const restartPendingListeners = new Set<() => void>();

/** Called when the game screen opens a game. */
export function openGame(): void {
  open = true;
  loading = true;
  lastNote = "";
  lastNoteTurn = undefined;
  setRestartPending(false);
}

/** Called when the game closes, for "main.ts" to stop what the game started. */
export function closeGame(): void {
  open = false;
  loading = false;
}

/** Whether the client has a game open. Game events only apply to an open game. */
export function isOpen(): boolean {
  return open;
}

/** Whether the client is waiting for the state of the game that it opened. */
export function isLoading(): boolean {
  return loading;
}

/** Called once the game's first state is shown. */
export function finishLoading(): void {
  loading = false;
}

/** The game's state, which exists once the server has answered "gameInitLoad". */
export function currentState(): State {
  const { current } = store.getState().game;
  assertDefined(current, "The game's state does not exist yet.");
  return current;
}

/** The game's variant, or the default variant before the server has described the game. */
export function currentVariant(): Variant {
  const { current } = store.getState().game;
  return current === undefined
    ? getDefaultVariant()
    : getVariantByRecipe(current.metadata.options.variantRecipe);
}

export function getLastNote(): string {
  return lastNote;
}

export function getLastNoteTurn(): number | undefined {
  return lastNoteTurn;
}

export function setLastNote(text: string, turn?: number): void {
  lastNote = text;
  lastNoteTurn = turn;
}

export function isRestartPending(): boolean {
  return restartPending;
}

export function setRestartPending(pending: boolean): void {
  if (pending === restartPending) {
    return;
  }

  restartPending = pending;
  for (const listener of restartPendingListeners) {
    listener();
  }
}

/**
 * Calls the function each time `isRestartPending` changes, until the returned function is called.
 * Its shape suits React's `useSyncExternalStore`.
 */
export function subscribeToRestartPending(listener: () => void): () => void {
  restartPendingListeners.add(listener);
  return () => {
    restartPendingListeners.delete(listener);
  };
}
