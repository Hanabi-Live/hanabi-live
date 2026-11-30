// Functions for progressing forward and backward through time.

import type { CardOrder, HypotheticalState } from "@hanabi-live/game";
import { clamp, parseIntSafe } from "complete-common";
import Konva from "konva";
import { showPrompt } from "../../modals.ts";
import { store } from "../../store.ts";
import { gameUpdated } from "../gameSlice.ts";
import { showHypotheticalPosition } from "../hypothetical.ts";
import {
  getHypotheticalPositionOfSegment,
  getLastHypotheticalPosition,
} from "../hypotheticalTimeline.ts";
import type { State } from "../types/State.ts";
import { globals } from "./UiGlobals.ts";
import * as arrows from "./arrows.ts";
import type { Shuttle } from "./controls/Shuttle.ts";
import { getCardOrStackBase } from "./getCardOrStackBase.ts";
import { animate } from "./konvaHelpers.ts";

/** How long a replay shuttle takes to slide to a new segment. */
const SHUTTLE_ANIMATION_SECONDS = 0.25;

/**
 * How big the replay shuttle is when it is on the same segment as the shared replay shuttle, so
 * that both stay visible.
 */
const OVERLAPPING_SHUTTLE_SCALE = 0.7;

// ---------------------
// Main replay functions
// ---------------------

/**
 * The last segment that the replay controls go to. A finished game ends with a segment that only
 * adds the players' times to the action log. The New UI has no action log, so that segment looks
 * the same as the one before it, and the New UI stops one segment earlier.
 */
export function getLastSegment(
  state: State = globals.state,
  newUi: boolean = store.getState().newUi.shown,
): number {
  const finalSegment = state.ongoingGame.turn.segment ?? 0;
  return newUi && state.replay.actions.at(-1)?.type === "playerTimes"
    ? finalSegment - 1
    : finalSegment;
}

export function enter(customSegment?: number): void {
  if (globals.state.replay.segment !== undefined) {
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
  if (globals.state.replay.segment === undefined) {
    return;
  }

  // Always animate fast if we are exiting a replay, even if we are only jumping to an adjacent
  // turn.
  store.dispatch(gameUpdated({ type: "replayExit" }));
}

/** Spoiler-free reviews hide what happens later in the game. */
export function isSpoilerFree(): boolean {
  return globals.state.replay.shared?.spoilerFree === true;
}

/** Spectators watch the leader's hypothetical, but do not control it. */
export function isSpectatingHypothetical(): boolean {
  const { shared, ownHypothetical, hypothetical } = globals.state.replay;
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
    || globals.state.replay.segment === undefined
  ) {
    return undefined;
  }

  const { shared, ownHypothetical, ownTimelinePosition } = globals.state.replay;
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
  const { shared, ownHypothetical } = globals.state.replay;
  return ownHypothetical ?? shared?.hypothetical;
}

/**
 * Shows a place on the timeline of a hypothetical. We show a place of our own hypothetical only to
 * ourselves. The leader shows a place of the shared one to everyone who follows them. A spectator
 * looks at it on their own, and stops following the leader.
 */
function goToHypotheticalPosition(position: number, currentPosition: number) {
  const { shared, ownHypothetical } = globals.state.replay;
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

function getCurrentReplaySegment() {
  return (
    globals.state.replay.segment ?? globals.state.ongoingGame.turn.segment!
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
    && globals.state.replay.shared?.ownHypotheticalPosition !== undefined;
  if (currentSegment === newSegment && !inHypotheticalState) {
    if (
      newSegment === finalSegment
      && globals.state.replay.hypothetical === undefined
      && !globals.state.finished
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
    && globals.state.replay.hypothetical !== undefined
    && !(breakFree && isSpectatingHypothetical())
  ) {
    return;
  }

  // Enter the replay, if we are not already.
  enter(newSegment);

  // By default, most replay navigation actions should "break free" from the shared segments to
  // allow users to go off on their own side adventure through the game. However, if we are
  // navigating to a new segment as the shared replay leader, do not disable shared segments.
  if (
    breakFree
    && globals.state.replay.shared !== undefined
    && globals.state.replay.shared.useSharedSegments
    && !globals.state.replay.shared.amLeader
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

  if (
    globals.state.replay.shared !== undefined
    && globals.state.replay.shared.amLeader
    && globals.state.replay.shared.useSharedSegments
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
  if (globals.state.replay.hypothetical === undefined) {
    if (globals.state.replay.segment === undefined) {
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

/**
 * Follows the shared replay leader again. The leader goes back to the turn that everyone sees, and
 * takes them along again.
 */
export function followSharedTurn(): void {
  const { shared } = globals.state.replay;
  if (shared === undefined) {
    return;
  }

  if (shared.amLeader) {
    goToSegment(shared.segment);
  }
  toggleSharedSegments();
}

export function goToSegmentAndIndicateCard(
  segment: number,
  order: CardOrder,
): void {
  goToSegment(segment, true);

  // We indicate the card to make it easier to see.
  arrows.hideAll(); // We hide all the arrows first to ensure that the arrow is always shown
  const card = getCardOrStackBase(order);
  if (card) {
    arrows.toggle(card.order);
  }
}

// ---------------------------
// Replay navigation functions
// ---------------------------

/**
 * Moves through the turns by a number of steps. In the leader's hypothetical in the New UI, the
 * leader and its spectators move along its timeline instead (see `getHypotheticalPosition`).
 */
function stepBy(steps: number) {
  const position = getHypotheticalPosition();
  if (position === undefined) {
    goToSegment(getCurrentReplaySegment() + steps, true);
  } else {
    goToHypotheticalPosition(position + steps, position);
  }
}

export function back(): void {
  stepBy(-1);
}

export function forward(): void {
  stepBy(1);
}

export function backRound(): void {
  stepBy(-globals.options.numPlayers);
}

export function forwardRound(): void {
  stepBy(globals.options.numPlayers);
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

// ------------------------
// The "Exit Replay" button
// ------------------------

export function exitButton(): void {
  // Mark the time that the user clicked the "Exit Replay" button (so that we can avoid an
  // accidental "Give Clue" double-click).
  globals.uiClickTime = Date.now();

  exit();
}

// ------------------
// The replay shuttle
// ------------------

// Gets the current segment from an X position relative to a maximum width
function segmentFromBarPosition(x: number, w: number) {
  const finalSegment = globals.state.ongoingGame.turn.segment!;
  if (finalSegment <= 0) {
    return 0;
  }
  const step = w / finalSegment;
  return Math.floor((x + step / 2) / step);
}

// Called when a position in the bar is clicked.
export function barClick(this: Konva.Rect): void {
  if (isSpoilerFree()) {
    return;
  }

  const pointer = globals.stage.getPointerPosition();
  if (pointer === null) {
    return;
  }
  const rectX = pointer.x - this.getAbsolutePosition().x;
  const w = globals.elements.replayBar!.width();
  goToSegment(segmentFromBarPosition(rectX, w), true);
}

// Called when a position in the bar is clicked.
export function barScroll(
  this: Konva.Rect,
  e: Konva.KonvaEventObject<WheelEvent>,
): void {
  let delta: number;
  if (e.evt.deltaY > 0) {
    delta = 1;
  } else if (e.evt.deltaY < 0) {
    delta = -1;
  } else {
    return;
  }

  goToSegment(getCurrentReplaySegment() + delta, true);
}

/**
 * The range that the center of a replay shuttle can move along the replay bar: the absolute x
 * position of its first stop and the distance to its last one.
 */
function shuttleTrack(shuttle: Konva.Node): { min: number; w: number } {
  return {
    min:
      globals.elements.replayBar!.getAbsolutePosition().x + shuttle.width() / 2,
    w: globals.elements.replayBar!.width() - shuttle.width(),
  };
}

// Restricts the positions of the replay shuttle. Given a desired position, returns the allowed
// position closest to it.
export function shuttleDragBound(
  this: Konva.Node,
  pos: Konva.Vector2d,
): { x: number; y: number } {
  const { min, w } = shuttleTrack(this);

  const shuttleX = clamp(pos.x - min, 0, w);
  const segment = segmentFromBarPosition(shuttleX, w);

  const finalSegment = globals.state.ongoingGame.turn.segment!;
  const step = finalSegment > 0 ? w / finalSegment : 0;

  return {
    x: min + segment * step,
    y: this.getAbsolutePosition().y,
  };
}

// Called when the shuttle moves. The position is guaranteed to be valid by shuttleDragBound.
export function shuttleDragMove(this: Konva.Rect): void {
  const { min, w } = shuttleTrack(this);
  const newSegment = segmentFromBarPosition(
    this.getAbsolutePosition().x - min,
    w,
  );
  goToSegment(newSegment, true);
}

function positionReplayShuttle(
  shuttle: Shuttle,
  targetSegment: number,
  smaller: boolean,
  fast: boolean,
) {
  let finalSegment = globals.state.ongoingGame.turn.segment;
  if (
    finalSegment === undefined // The final segment is undefined during initialization
    || finalSegment === 0 // The final segment is 0 before a move is made
  ) {
    // For the purposes of the replay shuttle calculation, we need to assume that there are at least
    // two possible locations.
    finalSegment = 1;
  }
  const sliderW = globals.elements.replayBar!.width() - shuttle.width();
  const x =
    globals.elements.replayBar!.x()
    + (sliderW / finalSegment) * targetSegment
    + shuttle.width() / 2;
  // The shuttle is drawn around its center.
  const y =
    globals.elements.replayBar!.y() + globals.elements.replayBar!.height() / 2;
  const scale = smaller ? OVERLAPPING_SHUTTLE_SCALE : 1;
  animate(
    shuttle,
    {
      duration: SHUTTLE_ANIMATION_SECONDS,
      x,
      y,
      scale,
      // eslint-disable-next-line @typescript-eslint/unbound-method
      easing: Konva.Easings.EaseOut,
    },
    true,
    fast,
  );
}

export function adjustShuttles(fast: boolean): void {
  // The turn slider would show how long the game lasts.
  if (isSpoilerFree()) {
    globals.elements.replayBar!.hide();
    globals.elements.replayShuttle!.hide();
    globals.elements.replayShuttleShared!.hide();
    return;
  }

  // If the two shuttles are overlapping, then make the normal shuttle a little bit smaller.
  let smaller = false;
  if (
    globals.state.replay.shared !== undefined
    && !globals.state.replay.shared.useSharedSegments
    && globals.state.replay.segment === globals.state.replay.shared.segment
  ) {
    smaller = true;
  }

  const draggingShuttle = globals.elements.replayShuttle!.isDragging();

  // Adjust the replay shuttle along the bar based on the current segment. If it is smaller, we need
  // to nudge it to the right a bit in order to center it. Outside of a replay, it has no segment
  // and stays where it is.
  if (globals.state.replay.segment !== undefined) {
    positionReplayShuttle(
      globals.elements.replayShuttle!,
      globals.state.replay.segment,
      smaller,
      fast || draggingShuttle,
    );
  }

  // Adjust the shared replay shuttle along the bar based on the shared segment.
  globals.elements.replayShuttleShared!.visible(
    globals.state.replay.shared !== undefined,
  );
  if (globals.state.replay.shared !== undefined) {
    positionReplayShuttle(
      globals.elements.replayShuttleShared!,
      globals.state.replay.shared.segment,
      false,
      fast
        || (draggingShuttle
          && globals.state.replay.shared.segment
            === globals.state.replay.segment),
    );
  }
}

// -----------------------------
// Right-clicking the turn count
// -----------------------------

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
    : globals.state.ongoingGame.turn.segment!;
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

  // A turn is an approximation for a segment. We minus one from the turn since turns are
  // represented to the user as starting from 1 (instead of from 0).
  const segment = turn - 1;

  goToSegment(segment, true);
}

// --------------------------------
// The "Toggle Shared Turns" button
// --------------------------------

export function toggleSharedSegments(): void {
  // The reducer rejects this action when we are not in a replay. This can happen in a shared replay
  // where a follower has no turn of its own.
  if (
    globals.state.replay.shared === undefined
    || globals.state.replay.segment === undefined
  ) {
    return;
  }

  store.dispatch(
    gameUpdated({
      type: "replayUseSharedSegments",
      useSharedSegments: !globals.state.replay.shared.useSharedSegments,
    }),
  );
}
