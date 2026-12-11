// Functions for progressing forward and backward through time, on both game screens. The classic
// screen's replay bar and shuttles are in "oldUi/replay.ts".

import { showPrompt } from "@hanabi-live/client-core/modals.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { clamp, parseIntSafe } from "complete-common";
import { currentState } from "./gameSession.ts";
import { gameUpdated } from "./gameSlice.ts";
import { showHypotheticalPosition } from "./hypothetical.ts";
import type { HypotheticalState } from "./hypotheticalState.ts";
import {
  getHypotheticalPositionOfSegment,
  getLastHypotheticalPosition,
} from "./hypotheticalTimeline.ts";
import type { State } from "./types/State.ts";

// ---------------------
// Main replay functions
// ---------------------

/** The last segment that the replay controls go to. */
export function getLastSegment(state: State = currentState()): number {
  return state.ongoingGame.turn.segment ?? 0;
}

export function enter(customSegment?: number): void {
  if (currentState().replay.segment !== undefined) {
    return;
  }

  // By default, use the final segment of the ongoing game, or 0
  const segment = customSegment ?? getLastSegment();

  store.dispatch(
    gameUpdated({
      type: "replayEnter",
      segment,
    }),
  );
}

export function exit(): void {
  if (currentState().replay.segment === undefined) {
    return;
  }

  // Always animate fast if we are exiting a replay, even if we are only jumping to an adjacent
  // turn.
  store.dispatch(gameUpdated({ type: "replayExit" }));
}

/** Spoiler-free reviews hide what happens later in the game. */
export function isSpoilerFree(): boolean {
  return currentState().replay.shared?.spoilerFree === true;
}

/** Spectators watch the leader's hypothetical, but do not control it. */
export function isSpectatingHypothetical(): boolean {
  const { shared, ownHypothetical, hypothetical } = currentState().replay;
  return (
    hypothetical !== undefined
    && ownHypothetical === undefined
    && shared !== undefined
    && !shared.amLeader
  );
}

/**
 * The place on the timeline of the hypothetical that we show (see "hypotheticalTimeline.ts"). In
 * the New UI, the steps through the turns move along it: for our own hypothetical, for the leader
 * of the shared one, and for a spectator who watches the shared one. On the classic screen, the
 * player who controls a hypothetical cannot step, and a spectator's step leaves the hypothetical.
 * Absent when we do not show a hypothetical in the New UI, and when we left the replay (such as
 * with Escape), where no timeline moves.
 */
function getHypotheticalPosition(): number | undefined {
  if (
    !store.getState().newUi.shown
    || currentState().replay.segment === undefined
  ) {
    return undefined;
  }

  const { shared, ownHypothetical, ownTimelinePosition } =
    currentState().replay;
  if (ownHypothetical !== undefined) {
    return ownTimelinePosition ?? getLastHypotheticalPosition(ownHypothetical);
  }

  const hypothetical = shared?.hypothetical;
  if (
    shared === undefined
    || hypothetical === undefined
    || (!shared.amLeader && !isSpectatingHypothetical())
  ) {
    return undefined;
  }

  const position =
    shared.amLeader || shared.useSharedSegments
      ? shared.hypotheticalPosition
      : shared.ownHypotheticalPosition;
  return position ?? getLastHypotheticalPosition(hypothetical);
}

/**
 * Whether the steps through the turns move along the timeline of a hypothetical (see
 * `getHypotheticalPosition`).
 */
export function stepsAlongHypothetical(): boolean {
  return getHypotheticalPosition() !== undefined;
}

/**
 * The hypothetical whose timeline the steps through the turns move along: our own, or else the
 * leader's.
 */
function getTimelineHypothetical(): HypotheticalState | undefined {
  const { shared, ownHypothetical } = currentState().replay;
  return ownHypothetical ?? shared?.hypothetical;
}

/**
 * Shows a place on the timeline of a hypothetical. We show a place of our own hypothetical only to
 * ourselves. The leader shows a place of the shared one to everyone who follows them. A spectator
 * looks at it on their own, and stops following the leader.
 */
function goToHypotheticalPosition(position: number, currentPosition: number) {
  const { shared, ownHypothetical } = currentState().replay;
  const hypothetical = getTimelineHypothetical();
  if (hypothetical === undefined) {
    return;
  }

  const newPosition = clamp(
    position,
    0,
    getLastHypotheticalPosition(hypothetical),
  );
  if (newPosition === currentPosition) {
    return;
  }

  if (ownHypothetical !== undefined) {
    store.dispatch(
      gameUpdated({
        type: "replayOwnHypotheticalPosition",
        position: newPosition,
      }),
    );
  } else if (shared?.amLeader === true) {
    showHypotheticalPosition(newPosition);
  } else {
    store.dispatch(
      gameUpdated({
        type: "replayHypotheticalPosition",
        position: newPosition,
      }),
    );
  }
}

/**
 * Shows a place on the timeline of the hypothetical that the screen shows (see
 * `goToHypotheticalPosition`), for the New UI's timeline.
 */
export function goToHypotheticalPlace(position: number): void {
  const currentPosition = getHypotheticalPosition();
  if (currentPosition !== undefined) {
    goToHypotheticalPosition(position, currentPosition);
  }
}

export function getCurrentReplaySegment(): number {
  return (
    currentState().replay.segment ?? currentState().ongoingGame.turn.segment!
  );
}

/**
 * Shows a turn of the game. It does nothing in a hypothetical that we control. The New UI calls
 * `goToTurn` instead, which also works in a hypothetical.
 */
export function goToSegment(
  segment: number,
  breakFree = false,
  force = false,
): void {
  // A replay control can be used before the game's state arrives. Then there is no current segment,
  // and a target computed from it is NaN.
  if (!Number.isSafeInteger(segment)) {
    return;
  }

  const finalSegment = getLastSegment();
  const currentSegment = getCurrentReplaySegment();

  // Validate the target segment. The target must be between 0 and the final replay segment.
  const newSegment = clamp(segment, 0, finalSegment);

  // A spectator who looks at a place of the leader's hypothetical on their own leaves it for the
  // turn, even when the hypothetical starts on that turn.
  const inHypotheticalState =
    breakFree
    && currentState().replay.shared?.ownHypotheticalPosition !== undefined;
  if (currentSegment === newSegment && !inHypotheticalState) {
    if (
      newSegment === finalSegment
      && currentState().replay.hypothetical === undefined
      && !currentState().finished
    ) {
      exit();
    }
    return;
  }

  // Disable replay navigation while we are in a hypothetical. (Hypothetical navigation functions
  // will set "force" equal to true.) Spectators can leave the leader's hypothetical by breaking
  // free from the shared segments.
  if (
    !force
    && currentState().replay.hypothetical !== undefined
    && !(breakFree && isSpectatingHypothetical())
  ) {
    return;
  }

  // Enter the replay, if we are not already.
  enter(newSegment);

  // By default, most replay navigation actions should "break free" from the shared segments to
  // allow users to go off on their own side adventure through the game. However, if we are
  // navigating to a new segment as the shared replay leader, do not disable shared segments.
  const sharedBefore = currentState().replay.shared;
  if (
    breakFree
    && sharedBefore !== undefined
    && sharedBefore.useSharedSegments
    && !sharedBefore.amLeader
  ) {
    store.dispatch(
      gameUpdated({
        type: "replayUseSharedSegments",
        useSharedSegments: false,
      }),
    );
  }

  store.dispatch(
    gameUpdated({
      type: "replaySegment",
      segment: newSegment,
    }),
  );

  const sharedAfter = currentState().replay.shared;
  if (
    sharedAfter !== undefined
    && sharedAfter.amLeader
    && sharedAfter.useSharedSegments
  ) {
    store.dispatch(
      gameUpdated({
        type: "replaySharedSegment",
        segment: newSegment,
      }),
    );
  }
}

/**
 * Shows a turn, from a click on something that happened on it: a line of a log, a card, a strike,
 * or a place on the turn slider. The New UI shows every turn with this function, so that each
 * element does not choose how to move. Outside a hypothetical, it shows the turn of the game, and
 * enters the in-game replay first if needed. In a hypothetical, it shows the place of the turn on
 * the hypothetical's timeline (see `getHypotheticalPositionOfSegment`), and the hypothetical keeps
 * its moves. In a hypothetical on the classic screen, which has no timeline, it does nothing.
 */
export function goToTurn(segment: number): void {
  if (currentState().replay.hypothetical === undefined) {
    if (currentState().replay.segment === undefined) {
      enter(segment);
    } else {
      goToSegment(segment, true);
    }
    return;
  }

  const currentPosition = getHypotheticalPosition();
  const hypothetical = getTimelineHypothetical();
  if (currentPosition === undefined || hypothetical === undefined) {
    return;
  }

  const position = getHypotheticalPositionOfSegment(hypothetical, segment);
  if (position !== undefined) {
    goToHypotheticalPosition(position, currentPosition);
  }
}

/** Follows the shared replay leader again. */
export function followSharedTurn(): void {
  toggleSharedSegments();
}

// ---------------------------
// Replay navigation functions
// ---------------------------

/**
 * Moves through the turns by a number of steps. In the leader's hypothetical in the New UI, the
 * leader and the spectators move along the hypothetical's timeline instead (see
 * `getHypotheticalPosition`).
 */
function stepBy(steps: number) {
  // The steps of a held key come first, so that the steps are taken in the order of the presses.
  let allSteps = steps;
  if (heldFrame !== undefined) {
    cancelAnimationFrame(heldFrame);
    heldFrame = undefined;
    allSteps += heldSteps;
    heldSteps = 0;
  }
  if (allSteps === 0) {
    return;
  }

  const position = getHypotheticalPosition();
  if (position === undefined) {
    goToSegment(getCurrentReplaySegment() + allSteps, true);
  } else {
    goToHypotheticalPosition(position + allSteps, position);
  }
}

/** The steps that a held key asked for since the screen last showed a turn. */
let heldSteps = 0;
let heldFrame: number | undefined;

/**
 * Moves by a number of steps. The browser repeats a held key faster than the screen can show a
 * turn. Thus, the steps of a held key add up until the next frame, and the screen shows only the
 * turn where they end.
 */
function step(steps: number, held: boolean) {
  if (!held) {
    stepBy(steps);
    return;
  }

  heldSteps += steps;
  heldFrame ??= requestAnimationFrame(() => {
    heldFrame = undefined;
    const stepsOfFrame = heldSteps;
    heldSteps = 0;
    stepBy(stepsOfFrame);
  });
}

/** @param held Whether a held key repeats the step. */
export function back(held = false): void {
  step(-1, held);
}

/** @param held Whether a held key repeats the step. */
export function forward(held = false): void {
  step(1, held);
}

/** @param held Whether a held key repeats the step. */
export function backRound(held = false): void {
  step(-currentState().metadata.options.numPlayers, held);
}

/** @param held Whether a held key repeats the step. */
export function forwardRound(held = false): void {
  step(currentState().metadata.options.numPlayers, held);
}

export function backFull(): void {
  const position = getHypotheticalPosition();
  if (position === undefined) {
    goToSegment(0, true);
  } else {
    goToHypotheticalPosition(0, position);
  }
}

export function forwardFull(): void {
  // The moves of the leader's hypothetical are not spoilers: everyone has seen them.
  const position = getHypotheticalPosition();
  if (position !== undefined) {
    goToHypotheticalPosition(Infinity, position);
    return;
  }

  if (isSpoilerFree()) {
    return;
  }

  goToSegment(getLastSegment(), true);
}

// -----------------
// Asking for a turn
// -----------------

/**
 * Asks which turn to go to. In a hypothetical in the New UI, the turns are the places on its
 * timeline (see `getHypotheticalPosition`).
 */
export function promptTurn(): void {
  const position = getHypotheticalPosition();
  const hypothetical = getTimelineHypothetical();
  const inHypothetical = position !== undefined && hypothetical !== undefined;

  // The moves of a hypothetical are not spoilers: everyone has seen them.
  const last = inHypothetical
    ? getLastHypotheticalPosition(hypothetical)
    : getLastSegment();
  const current = inHypothetical ? position : getCurrentReplaySegment();
  const hideLast = !inHypothetical && isSpoilerFree();

  showPrompt(
    {
      type: "number",
      title: "Which turn do you want to go to?",
      description: undefined,
      current: undefined,
      label: "Turn:",
      value: (current + 1).toString(),
      min: "1",
      // The maximum turn would show how long the game lasts.
      max: hideLast ? undefined : (Math.max(last, current) + 1).toString(),
    },
    inHypothetical
      ? (turnString) => {
          // The hypothetical can change or end while the prompt is open.
          const turn = parseIntSafe(turnString);
          const positionNow = getHypotheticalPosition();
          if (turn !== undefined && positionNow !== undefined) {
            goToHypotheticalPosition(turn - 1, positionNow);
          }
        }
      : goTo,
  );
}

export function goTo(turnString: string): void {
  const turn = parseIntSafe(turnString);
  if (turn === undefined) {
    return;
  }

  // A turn is an approximation for a segment. We subtract one from the turn since turns are
  // represented to the user as starting from 1 (instead of from 0).
  const segment = turn - 1;

  goToSegment(segment, true);
}

// --------------------------
// Following the shared turns
// --------------------------

export function toggleSharedSegments(): void {
  // The reducer rejects this action when we are not in a replay. This can happen in a shared replay
  // where a follower has no turn of its own. The leader always shows the shared turns.
  const { segment, shared } = currentState().replay;
  if (segment === undefined || shared === undefined || shared.amLeader) {
    return;
  }

  store.dispatch(
    gameUpdated({
      type: "replayUseSharedSegments",
      useSharedSegments: !shared.useSharedSegments,
    }),
  );
}
