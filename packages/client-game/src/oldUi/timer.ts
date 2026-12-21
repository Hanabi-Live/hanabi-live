// The classic screen's timers (and the timer that ticks up in untimed games), and the tooltips that
// show the players' clocks. "../clock.ts" keeps the clocks.

import { millisecondsToClockString } from "@hanabi-live/client-core/clockString.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { PlayerIndex } from "@hanabi-live/game";
import { assertDefined } from "complete-common";
import type { ClockChange } from "../clock.ts";
import * as clock from "../clock.ts";
import { isOurSeat } from "../ourSeat.ts";
import { globals } from "./UiGlobals.ts";
import type { TimerDisplay } from "./controls/TimerDisplay.ts";
import { drawLayer } from "./konvaHelpers.ts";
import * as tooltips from "./tooltips.ts";

/** Draws the clocks as they change. Returns the function that stops drawing them. */
export function init(): () => void {
  return clock.subscribe(onClockChanged);
}

function onClockChanged(change: ClockChange) {
  if (change.type === "tick") {
    drawTick(change.warning);
  } else {
    draw();
  }
}

/** Draws every clock, such as after the server sends them, or after the screen is drawn again. */
export function draw(): void {
  const { timer1, timer2 } = globals.elements;
  const activePlayerIndex = clock.getActivePlayerIndex();

  // The server sends no active player when the game is over.
  if (activePlayerIndex === undefined && globals.state.finished) {
    timer1?.hide();
    timer2?.hide();
    globals.layers.timer.batchDraw();
    return;
  }

  if (timer1 !== undefined && timer2 !== undefined) {
    updateTimerDisplays(timer1, timer2, activePlayerIndex);
  }

  // Update the timer tooltips for each player.
  for (const i of clock.getPlayerTimes().keys()) {
    setPlayerNameTooltip(i as PlayerIndex);
  }
  setCurrentPlayerTooltip();
}

/**
 * Whether the timers show: in a timed game, or in an untimed game when the player turned on the
 * setting.
 */
export function areTimersShown(
  settings = store.getState().session.settings,
): boolean {
  return (
    globals.options.timeControl !== undefined || settings.showTimerInUntimed
  );
}

/** Whether the clock that runs is ours. */
function isOurClock(activePlayerIndex: PlayerIndex): boolean {
  return (
    globals.state.playing && isOurSeat(activePlayerIndex, globals.metadata)
  );
}

/** The time on the clock of a player, as a clock string. */
function getClockString(playerIndex: PlayerIndex): string {
  return millisecondsToClockString(clock.getPlayerTime(playerIndex)!);
}

/**
 * Whether the second timer shows: the clock of another player runs. It does not show on our turn,
 * or when no clock runs, such as after the game ended.
 */
function showsSecondTimer(): boolean {
  const activePlayerIndex = clock.getActivePlayerIndex();
  return activePlayerIndex !== undefined && !isOurClock(activePlayerIndex);
}

/** Shows the second timer when it shows (see `showsSecondTimer`), unless the game is paused. */
export function updateSecondTimerVisibility(
  paused = globals.state.pause.pausingPlayerIndex !== undefined,
): void {
  globals.elements.timer2?.visible(showsSecondTimer() && !paused);
}

/** Draws the active player's clock after it counted. */
function drawTick(warning: boolean) {
  const activePlayerIndex = clock.getActivePlayerIndex();
  if (activePlayerIndex === undefined) {
    return;
  }

  // The timers are not drawn in untimed games unless the player enabled them.
  const timer = isOurClock(activePlayerIndex)
    ? globals.elements.timer1
    : globals.elements.timer2;
  if (timer !== undefined) {
    timer.setTimerText(getClockString(activePlayerIndex));
    drawLayer(timer);
    if (warning) {
      timer.toggleWarningFlash();
    }
  }

  setPlayerNameTooltip(activePlayerIndex);
  setCurrentPlayerTooltip();
  globals.elements.deck?.updateDeckTooltip();
}

function updateTimerDisplays(
  timer1: TimerDisplay,
  timer2: TimerDisplay,
  activePlayerIndex: PlayerIndex | undefined,
) {
  if (globals.state.playing) {
    // The visibility of the first timer does not change during a game.
    const { ourPlayerIndex } = globals.metadata;
    assertDefined(ourPlayerIndex, "A player has no seat.");
    const time = clock.getPlayerTime(ourPlayerIndex);
    if (time !== undefined) {
      timer1.setTimerText(millisecondsToClockString(time));
    }
  }

  if (activePlayerIndex !== undefined && showsSecondTimer()) {
    // Update the UI with the value of the timer for the active player.
    timer2.setTimerText(getClockString(activePlayerIndex));

    const activePlayerName = globals.metadata.playerNames[activePlayerIndex];
    if (activePlayerName !== undefined) {
      timer2.setLabelText(activePlayerName);
    }
  }

  updateSecondTimerVisibility();
  globals.layers.timer.batchDraw();

  // Clear the low-time warning from both timers.
  timer1.clearWarningFlash();
  timer2.clearWarningFlash();
}

/** Update the tooltip that appears when you hover over a player's name. */
function setPlayerNameTooltip(playerIndex: PlayerIndex) {
  // This tooltip is disabled with the speedrun controls.
  if (store.getState().session.settings.speedrunFeatures) {
    return;
  }

  const playerTime = clock.getPlayerTime(playerIndex);
  if (playerTime === undefined) {
    return;
  }

  let content = "Time ";
  content += globals.options.timeControl === undefined ? "taken" : "remaining";
  content += ":<br /><strong>";
  content += millisecondsToClockString(playerTime);
  content += "</strong>";
  tooltips.setContent(`player-${playerIndex}`, content);
}

/** Update the tooltip that appears when you hover over the current player's timer. */
function setCurrentPlayerTooltip() {
  // This tooltip is disabled in non-timed games.
  const turnTime = clock.getTurnTime();
  if (turnTime === undefined || !areTimersShown()) {
    return;
  }

  let content = "Time taken on this turn:<br /><strong>";
  content += millisecondsToClockString(turnTime);
  content += "</strong>";
  tooltips.setContent("time-taken", content);
}
