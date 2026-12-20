// The observers of the game's state that do work for both game screens: they tell the server when
// the game has loaded, play sounds, send our premove on our turn, and keep a shared replay on the
// leader's turn. The classic screen's observers ("oldUi/reactive/StateObserver.ts") only draw it.

import { globals } from "@hanabi-live/client-core/Globals.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import * as startupScreen from "@hanabi-live/client-core/startupScreen.ts";
import { setBrowserAddressBarPath } from "@hanabi-live/client-core/utils.ts";
import type { PlayerIndex } from "@hanabi-live/game";
import { MAX_ANIMATED_SEGMENT_CHANGE } from "./constants.ts";
import * as gameSession from "./gameSession.ts";
import { gameStateSource } from "./gameStateSource.ts";
import { isOurTurnInOngoingGame } from "./isOurTurn.ts";
import type { Listener, Subscription } from "./observeStore.ts";
import { observeStore, SKIP } from "./observeStore.ts";
import { dropQueuedMove, onOurTurn, sendQueuedMove } from "./ourTurn.ts";
import * as replay from "./replay.ts";
import type { SoundData } from "./soundEffects.ts";
import { onNewSoundEffect } from "./soundEffects.ts";
import type { State } from "./types/State.ts";

/**
 * Browsers limit how often a page can change its address. (Safari throws after 100 changes in 10
 * seconds.) A replay that moves fast changes the turn more often than that, so the address bar gets
 * only the last turn of each burst.
 */
const ADDRESS_BAR_TURN_DELAY_MS = 250;

let unsubscribe: (() => void) | undefined;
let addressBarTurnTimeout: ReturnType<typeof setTimeout> | undefined;

/**
 * Starts observing a new game's state. Call it before the classic screen's observers start, so that
 * they draw the turn that a shared replay moves to.
 */
export function registerGameObservers(): void {
  releaseGameObservers();
  unsubscribe = observeStore(gameStateSource, subscriptions);
}

export function releaseGameObservers(): void {
  unsubscribe?.();
  unsubscribe = undefined;
  clearTimeout(addressBarTurnTimeout);
  addressBarTurnTimeout = undefined;
}

/** Observes a part of the state once the game has a visible state. */
function subAfterInit<T>(
  select: (state: State) => T,
  onChange: (state: State, ...args: Parameters<Listener<T>>) => void,
): Subscription<State, T> {
  return {
    select: (state) =>
      state.visibleState === undefined ? SKIP : select(state),
    onChange: (value, previousValue, initializing) => {
      const state = gameStateSource.getState();
      if (state !== undefined) {
        onChange(state, value, previousValue, initializing);
      }
    },
  };
}

interface OngoingTurn {
  readonly segment: number | undefined;
  readonly currentPlayerIndex: PlayerIndex | undefined;
}

/**
 * When it becomes our turn, we get a notification and our premove is sent. Not while the game
 * loads, or when we catch up on several moves at once, such as after a reconnection. Then, the
 * premove is dropped: we queued it before the moves that we missed.
 */
function onOngoingTurnChanged(
  state: State,
  data: OngoingTurn,
  previousData: OngoingTurn | undefined,
) {
  if (
    previousData === undefined
    || gameSession.isLoading()
    || !isOurTurnInOngoingGame(gameSession.currentState())
  ) {
    return;
  }

  const jumped =
    data.segment !== undefined
    && previousData.segment !== undefined
    && Math.abs(data.segment - previousData.segment)
      > MAX_ANIMATED_SEGMENT_CHANGE;
  if (jumped) {
    dropQueuedMove();
  } else {
    onOurTurn(state);
  }
}

/** A queued move waits while the game is paused. It is sent when the game is unpaused. */
function onPausedChanged(
  state: State,
  paused: boolean,
  previousPaused: boolean | undefined,
) {
  if (previousPaused === true && !paused && !gameSession.isLoading()) {
    sendQueuedMove(state);
  }
}

/** Once the game's first state is shown, the server starts our clock if it is our turn. */
function onShownChanged(shown: boolean) {
  if (!shown || !gameSession.isLoading()) {
    return;
  }

  gameSession.finishLoading();
  startupScreen.onGameShown();
  globals.connection.send("gameLoaded", {
    tableId: getJoinedTableId(),
  });
}

interface SharedSegmentData {
  readonly active: boolean;
  readonly sharedSegment: number | undefined;
  readonly useSharedSegments: boolean | undefined;
  readonly amLeader: boolean | undefined;
}

/**
 * In a shared replay that uses the shared turns, the leader tells the spectators each turn that
 * they go to, and the spectators go to it.
 */
function onSharedSegmentChanged(
  _state: State,
  data: SharedSegmentData,
  previousData: SharedSegmentData | undefined,
) {
  if (
    !data.active
    || data.sharedSegment === undefined
    || data.useSharedSegments !== true
  ) {
    return;
  }

  if (previousData !== undefined && data.amLeader === true) {
    globals.connection.send("replayAction", {
      tableId: getJoinedTableId(),
      action: {
        type: "turn",
        turn: data.sharedSegment,
      },
    });
    return;
  }

  // Go to the leader's turn. (Force it, in case a hypothetical just started and the leader drags us
  // to its first turn.)
  replay.goToSegment(data.sharedSegment, false, true);
}

/**
 * Puts the turn on screen in the address bar, so that a refresh or a shared link opens that turn.
 * The turns of a hypothetical do not map onto the game's turns, so they stay out of it.
 */
function onShownTurnChanged(turnNum: number) {
  clearTimeout(addressBarTurnTimeout);
  addressBarTurnTimeout = setTimeout(() => {
    addressBarTurnTimeout = undefined;
    // The first turn is 0 in the state, and the players see it as turn 1.
    setBrowserAddressBarPath(globalThis.location.pathname, `#${turnNum + 1}`);
  }, ADDRESS_BAR_TURN_DELAY_MS);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const subscriptions: Array<Subscription<State, any>> = [
  subAfterInit(
    (s): SoundData => ({
      gameState: s.ongoingGame,
      actions: s.replay.actions,
    }),
    onNewSoundEffect,
  ),

  subAfterInit(
    (s): SharedSegmentData => ({
      active: s.replay.segment !== undefined,
      sharedSegment: s.replay.shared?.segment,
      useSharedSegments: s.replay.shared?.useSharedSegments,
      amLeader: s.replay.shared?.amLeader,
    }),
    onSharedSegmentChanged,
  ),

  subAfterInit(
    (s): OngoingTurn => ({
      segment: s.ongoingGame.turn.segment,
      currentPlayerIndex: s.ongoingGame.turn.currentPlayerIndex,
    }),
    onOngoingTurnChanged,
  ),

  subAfterInit(
    (s): boolean => s.pause.pausingPlayerIndex !== undefined,
    onPausedChanged,
  ),

  {
    select: (s: State) =>
      s.visibleState === undefined || s.replay.hypothetical !== undefined
        ? SKIP
        : s.visibleState.turn.turnNum,
    onChange: onShownTurnChanged,
  },

  {
    select: (s: State) => s.visibleState !== undefined,
    onChange: onShownChanged,
  },
];
