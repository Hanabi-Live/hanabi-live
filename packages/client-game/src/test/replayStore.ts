// A test imports this module with `await import`, after its `vi.mock` calls, because it loads the
// store.

import { store as appStore } from "@hanabi-live/client-core/store.ts";
import type { GameMetadata } from "@hanabi-live/game";
import { gameStarted, gameUpdated } from "../gameSlice.ts";
import { initialState } from "../reducers/initialStates/initialState.ts";
import type { SharedReplayState } from "../types/SharedReplayState.ts";
import type { State } from "../types/State.ts";
import type { Action } from "../types/actions.ts";

/** Starts a game with this state in the store, and reads and changes it like a store of its own. */
export function startGame(state: State): {
  getState: () => State;
  dispatch: (action: Action) => void;
} {
  appStore.dispatch(gameStarted(state));
  return {
    getState: (): State => appStore.getState().game.current!,
    dispatch: (action: Action) => {
      appStore.dispatch(gameUpdated(action));
    },
  };
}

/**
 * The replay of a finished game with this many segments, which shows one of them. Each segment has
 * the state at the start of the game.
 */
export function finishedReplayState(
  metadata: GameMetadata,
  {
    segments,
    segment,
    shared,
  }: {
    readonly segments: number;
    readonly segment: number;
    readonly shared?: SharedReplayState;
  },
): State {
  const initial = initialState(metadata);
  const states = Array.from({ length: segments }, (_, i) => ({
    ...initial.ongoingGame,
    turn: {
      ...initial.ongoingGame.turn,
      segment: i,
    },
  }));
  const ongoingGame = states.at(-1) ?? initial.ongoingGame;
  return {
    ...initial,
    visibleState: states[segment] ?? ongoingGame,
    playing: false,
    finished: true,
    ongoingGame,
    replay: {
      ...initial.replay,
      segment,
      states,
      shared,
    },
  };
}
