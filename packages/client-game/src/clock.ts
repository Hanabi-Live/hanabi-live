// The players' clocks in a game in progress: the time left in a timed game, or the time taken in an
// untimed one. The server sends them in a "clock" message at the start of every turn, and the
// client counts the active player's clock between messages. Both game screens read them from this
// module.

import { LOW_TIME_WARNING_SECONDS } from "@hanabi-live/client-core/constants.ts";
import * as sounds from "@hanabi-live/client-core/sounds.ts";
import { SoundType } from "@hanabi-live/client-core/SoundType.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { ServerEventData } from "@hanabi-live/data";
import type { PlayerIndex } from "@hanabi-live/game";
import { SECOND_IN_MILLISECONDS } from "complete-common";

/** How often the local clock counts. */
const TICK_MILLISECONDS = SECOND_IN_MILLISECONDS;

/** How far a tick can drift from its interval and still sound the low-time warning. */
const TICK_TOLERANCE_MILLISECONDS = 100;

const LOW_TIME_WARNING_MILLISECONDS =
  LOW_TIME_WARNING_SECONDS * SECOND_IN_MILLISECONDS;

/**
 * The largest time added per turn at which the low-time warning never sounds. In such a fast game,
 * every turn ends with little time left, so the warning would only be noise.
 */
const MAX_PER_TURN_SECONDS_WITHOUT_WARNING = 5;

/**
 * Whether a clock in a timed game is almost out of time, so that its player hears the low-time
 * warning while it runs. A clock at 0 has run out.
 */
export function isLowOnTime(milliseconds: number): boolean {
  return milliseconds > 0 && milliseconds <= LOW_TIME_WARNING_MILLISECONDS;
}

export type ClockChange =
  // ESLint wants a blank line before the next comment, but Prettier removes it.
  /** The server sent the clocks, or they stopped because the game ended. */
  | { readonly type: "update" }

  /** The active player's clock counted. `warning` is set when the low-time warning sounded. */
  | { readonly type: "tick"; readonly warning: boolean };

type Listener = (change: ClockChange) => void;

/** Each player's time, in milliseconds. It is empty until the first "clock" message. */
let playerTimes: number[] = [];

/**
 * The player whose clock is running. It indexes `playerTimes` from the same message, so it is not
 * read from the game state.
 */
let activePlayerIndex: PlayerIndex | undefined;

/** How long each turn took, by turn. A turn whose time the server did not record has 0. */
let turnTimes: readonly number[] = [];

/** The time that had passed in this turn when the "clock" message was sent. */
let turnElapsedMs = 0;

/** The active player's time when the "clock" message was sent. */
let startingTurnTime = 0;

let lastTickMs = 0;
let intervalId: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<Listener>();

/** Calls the listener when the clocks change. Returns the function that stops listening. */
export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify(change: ClockChange) {
  for (const listener of listeners) {
    listener(change);
  }
}

export function getPlayerTime(playerIndex: PlayerIndex): number | undefined {
  return playerTimes[playerIndex];
}

export function getPlayerTimes(): readonly number[] {
  return playerTimes;
}

/** How long each finished turn took, by turn. The array changes with each "clock" message. */
export function getFinishedTurnTimes(): readonly number[] {
  return turnTimes;
}

/**
 * How long a finished turn took, in milliseconds. `turn` counts from 0. It is undefined when the
 * server did not record it.
 */
export function getFinishedTurnTime(turn: number): number | undefined {
  const time = turnTimes[turn];
  return time === undefined || time === 0 ? undefined : time;
}

export function getActivePlayerIndex(): PlayerIndex | undefined {
  return activePlayerIndex;
}

/**
 * How long the active player has taken on this turn, including the time before the "clock" message.
 * The clock counts down in timed games and up in untimed games, so the time since the message is
 * how far it moved either way.
 */
export function getTurnTime(): number | undefined {
  if (activePlayerIndex === undefined) {
    return undefined;
  }

  const sinceUpdate = Math.abs(
    playerTimes[activePlayerIndex]! - startingTurnTime,
  );
  return sinceUpdate + turnElapsedMs;
}

/** Handles the server's "clock" message, and starts counting the active player's clock. */
export function update(data: Omit<ServerEventData["clock"], "tableId">): void {
  stop();
  turnTimes = data.turnTimesMs;

  playerTimes = [...data.playerTimesMs];
  ({ currentPlayerIndex: activePlayerIndex, turnElapsedMs } = data);
  startingTurnTime =
    activePlayerIndex === undefined ? 0 : playerTimes[activePlayerIndex]!;
  lastTickMs = Date.now();
  notify({ type: "update" });

  // The clocks show while the game is paused, such as after a reload, but they do not count. (The
  // server sends another "clock" message when the game is unpaused.) The server sends no active
  // player when the game is over.
  const paused =
    store.getState().game.current?.pause.pausingPlayerIndex !== undefined;
  if (activePlayerIndex !== undefined && !paused) {
    intervalId = setInterval(tick, TICK_MILLISECONDS);
  }
}

function tick() {
  const now = Date.now();
  const elapsedTime = now - lastTickMs;
  lastTickMs = now;
  const state = store.getState().game.current;
  if (
    activePlayerIndex === undefined
    || state === undefined
    || elapsedTime < 0
    // A pause can arrive after the "clock" message that started this count.
    || state.pause.pausingPlayerIndex !== undefined
  ) {
    return;
  }

  // A timed game's clock counts down the time left and stops at 0. An untimed game's clock counts
  // up the time taken.
  const { timeControl } = state.metadata.options;
  const timed = timeControl !== undefined;
  const clock = playerTimes[activePlayerIndex]!;
  const milliseconds = timed
    ? Math.max(clock - elapsedTime, 0)
    : clock + elapsedTime;
  playerTimes[activePlayerIndex] = milliseconds;

  // Play a sound to tell the current player that they are almost out of time. Do not play it more
  // than once per tick.
  const { session } = store.getState();
  const warning =
    timed
    && timeControl.perTurnSeconds > MAX_PER_TURN_SECONDS_WITHOUT_WARNING
    && session.settings.soundTimer
    && isLowOnTime(milliseconds)
    && Math.abs(elapsedTime - TICK_MILLISECONDS) < TICK_TOLERANCE_MILLISECONDS
    && !session.errorOccurred;
  if (warning) {
    sounds.play(SoundType.Tone);
  }

  notify({
    type: "tick",
    warning,
  });
}

/** Stops counting the active player's clock. */
function stop() {
  if (intervalId === undefined) {
    return;
  }

  clearInterval(intervalId);
  intervalId = undefined;
}

/** Stops the clocks when the game ends. No player's clock runs after it. */
export function finish(): void {
  stop();
  activePlayerIndex = undefined;
  notify({ type: "update" });
}

/** Forgets the clocks of the game that closed. */
export function reset(): void {
  stop();
  playerTimes = [];
  turnTimes = [];
  activePlayerIndex = undefined;
  turnElapsedMs = 0;
  startingTurnTime = 0;
}
