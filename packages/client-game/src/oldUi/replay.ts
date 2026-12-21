// The classic screen's replay bar and shuttles. Moving through the replay is in "../replay.ts".

import type { CardOrder } from "@hanabi-live/game";
import { clamp } from "complete-common";
import Konva from "konva";
import type { CardCommand } from "../cardClicks.ts";
import {
  exit,
  getCurrentReplaySegment,
  goToSegment,
  isSpoilerFree,
} from "../replay.ts";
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

/** Goes to the turn of the replay that a click or a tap on a card shows. */
export function showSegment(
  command: Extract<
    CardCommand,
    { type: "showSegment" | "showCard" | "showDraw" }
  >,
  order: CardOrder,
): void {
  switch (command.type) {
    case "showSegment": {
      goToSegment(command.segment, true);
      break;
    }

    case "showCard": {
      goToSegmentAndIndicateCard(command.segment, order);
      break;
    }

    // Go to the segment in which the card was drawn and then fast-forward one segment in order to
    // show the card tweening into the hand.
    case "showDraw": {
      goToSegment(command.segment, true);
      goToSegmentAndIndicateCard(command.segment + 1, order);
      break;
    }
  }
}

function goToSegmentAndIndicateCard(segment: number, order: CardOrder) {
  goToSegment(segment, true);

  // We indicate the card to make it easier to see.
  arrows.hideAll(); // We hide all the arrows first to ensure that the arrow is always shown
  const card = getCardOrStackBase(order);
  if (card) {
    arrows.toggle(card.order);
  }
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

/** The final segment of the game, which is 0 before the first move (and during initialization). */
function getFinalSegment(): number {
  return globals.state.ongoingGame.turn.segment ?? 0;
}

/**
 * The distance between the stops of a shuttle on a track of width `w`. Before the first move, the
 * track still has two stops.
 */
function segmentStep(w: number): number {
  return w / Math.max(getFinalSegment(), 1);
}

/** The segment of the stop closest to `x` on a track of width `w`. */
function segmentFromBarPosition(x: number, w: number) {
  const step = segmentStep(w);
  return Math.min(getFinalSegment(), Math.floor((x + step / 2) / step));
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
  // The segments are where the shuttle stops, which is not the whole width of the bar.
  const { min, w } = shuttleTrack(globals.elements.replayShuttle!);
  goToSegment(segmentFromBarPosition(clamp(pointer.x - min, 0, w), w), true);
}

// Called when the bar is scrolled.
export function barScroll(
  this: Konva.Rect,
  e: Konva.KonvaEventObject<WheelEvent>,
): void {
  const delta = Math.sign(e.evt.deltaY);
  if (delta === 0) {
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

  return {
    x: min + segment * segmentStep(w),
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
  // The shuttle is in the same group as the bar, so it is placed relative to the bar's position,
  // not to its absolute position.
  const { w } = shuttleTrack(shuttle);
  const x =
    globals.elements.replayBar!.x()
    + shuttle.width() / 2
    + segmentStep(w) * targetSegment;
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
  const smaller =
    globals.state.replay.shared !== undefined
    && !globals.state.replay.shared.useSharedSegments
    && globals.state.replay.segment === globals.state.replay.shared.segment;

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
