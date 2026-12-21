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
  // The segments are where the shuttle stops, which is not the whole width of the bar.
  const { min, w } = shuttleTrack(globals.elements.replayShuttle!);
  goToSegment(segmentFromBarPosition(clamp(pointer.x - min, 0, w), w), true);
}

// Called when the bar is scrolled.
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
