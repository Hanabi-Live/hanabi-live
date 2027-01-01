// The state of the game that we are in, which both game screens draw.

import { addSlice } from "@hanabi-live/client-core/store.ts";
import type { ServerEventData } from "@hanabi-live/data";
import type { UnknownAction } from "@reduxjs/toolkit";
import { createAction } from "@reduxjs/toolkit";
import { stateReducer } from "./reducers/stateReducer.ts";
import type { ClientAction } from "./types/ClientAction.ts";
import type { State } from "./types/State.ts";
import type { Action } from "./types/actions.ts";

/** A move that the player sent to the server, and the turn that it was sent on. */
export interface SentMove {
  readonly move: ClientAction;
  readonly turnNum: number;

  /** Whether we queued the move on another player's turn, and it was sent when our turn came. */
  readonly queued: boolean;
}

/** Who voted to end the game, and how many votes it needs. */
export type Votes = Omit<ServerEventData["votes"], "tableId">;

interface GameSliceState {
  /**
   * The game's state. It is `undefined` from when the game screen opens until the server answers
   * "gameInitLoad", and after we leave the game.
   */
  readonly current: State | undefined;
  readonly votes: Votes | undefined;

  /** Whether each player is connected, from the last "connections" message. */
  readonly connections: readonly boolean[];

  /**
   * The move that the player sent on their turn, until the server refuses it. It waits only on the
   * turn that it was sent on, since the move ends that turn when it arrives.
   */
  readonly sentMove: SentMove | undefined;

  /**
   * Whether we asked the server to pause or unpause the game, and it has not answered. The buttons
   * wait for the answer, since the server refuses a second request for the same.
   */
  readonly pauseSent: boolean;

  /**
   * Whether we asked the server to play again, and it has not answered. It stays set after the
   * server agrees, until the game screen opens the new game.
   */
  readonly restartSent: boolean;
}

const initialState: GameSliceState = {
  current: undefined,
  votes: undefined,
  connections: [],
  sentMove: undefined,
  pauseSent: false,
  restartSent: false,
};

/** The server described the game, so its state starts. */
export const gameStarted = createAction<State>("game/started");

/** The game screen opened for another game, so the previous game's state goes. */
export const gameCleared = createAction("game/cleared");

/** Something happened in the game. `stateReducer` changes the game's state for it. */
export const gameUpdated = createAction<Action>("game/updated");

export const votesChanged = createAction<Votes>("game/votesChanged");

export const connectionsChanged = createAction<readonly boolean[]>(
  "game/connectionsChanged",
);

export const moveSent = createAction<SentMove>("game/moveSent");

export const pauseSentChanged = createAction<boolean>("game/pauseSentChanged");

export const restartSentChanged = createAction<boolean>(
  "game/restartSentChanged",
);

/** The server refused the move that the player sent, or it never reached the server. */
export const sentMoveCleared = createAction("game/sentMoveCleared");

/**
 * The game's state is not a slice from `createSlice`: the game's own reducers already use Immer,
 * and they handle the game's actions, whose types come from the server's messages.
 */
function gameSliceReducer(
  previousState: GameSliceState | undefined,
  action: UnknownAction,
): GameSliceState {
  const state = previousState ?? initialState;

  // A reconnection can describe the game again, so the previous connections and the sent move go
  // too.
  if (gameStarted.match(action)) {
    return {
      ...state,
      current: action.payload,
      connections: [],
      sentMove: undefined,
    };
  }

  if (gameCleared.match(action)) {
    return initialState;
  }

  if (gameUpdated.match(action)) {
    // A message can arrive after we leave the game.
    if (state.current === undefined) {
      return state;
    }

    const current = stateReducer(state.current, action.payload);
    return current === state.current
      ? state
      : {
          ...state,
          current,
        };
  }

  if (connectionsChanged.match(action)) {
    return {
      ...state,
      connections: action.payload,
    };
  }

  if (moveSent.match(action)) {
    return {
      ...state,
      sentMove: action.payload,
    };
  }

  if (sentMoveCleared.match(action)) {
    return {
      ...state,
      sentMove: undefined,
    };
  }

  if (pauseSentChanged.match(action)) {
    return {
      ...state,
      pauseSent: action.payload,
    };
  }

  if (restartSentChanged.match(action)) {
    return {
      ...state,
      restartSent: action.payload,
    };
  }

  if (votesChanged.match(action)) {
    return {
      ...state,
      votes: action.payload,
    };
  }

  return state;
}

declare module "@hanabi-live/client-core/store.ts" {
  interface AddedSlices {
    game: GameSliceState;
  }
}

addSlice("game", gameSliceReducer, {
  actionTypes: [gameStarted.type, gameUpdated.type],
});
