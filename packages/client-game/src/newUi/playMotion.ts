// The animation of a misplay in a game in progress. A misplayed card is a "dud rocket", as on the
// classic screen (see "../oldUi/misplayAnimation.ts"): it launches onto its stack, sputters,
// misfires into its strike box, explodes there, and goes to the discard pile as a discarded card
// does. (A played card moves to its stack in a straight line, and lands with a small bounce; see
// "cardMotion.ts".)

// These animations last longer than a normal card move, so the next update of the game does not
// finish them, as it does a card move (see "cardMotion.ts").

import { getCardCornerRadius } from "@hanabi-live/client-core/cardArt/constants.ts";
import {
  getScreenScale,
  measure,
} from "@hanabi-live/client-core/screenScale.ts";
import { MAX_STRIKES } from "@hanabi-live/game";
import { SECOND_IN_MILLISECONDS, clamp } from "complete-common";
import { QUARTER_TURN_DEGREES, WARNING_COLOR } from "../constants.ts";
import {
  FLASH_START_RADIUS,
  RING_START_RADIUS,
  RING_STROKE,
} from "../effectConfig.ts";
import {
  EMBER_COLORS,
  EXPLODED_SCORCH_OPACITY,
  FLASH_COLOR,
  FLASH_RADIUS,
  FLASH_SECONDS,
  FLIGHT_CONTROL_POINT,
  FLIGHT_END_SCALE,
  FLIGHT_SCORCH_OPACITY,
  FLIGHT_SECONDS,
  LAUNCH_SECONDS,
  NUM_RAYS,
  RAYS_SECONDS,
  RAY_COLORS,
  RECOIL_SCALE,
  RECOIL_SECONDS,
  RING_COLOR,
  RING_RADIUS,
  RING_SECONDS,
  SCORCH_COLOR,
  SMOKE_COLORS,
  SMOKE_SECONDS,
  SMOKE_STAGGER_SECONDS,
  SPARK_COLORS,
  SPUTTER_JITTER,
  SPUTTER_JITTER_HALF_TURNS,
  SPUTTER_SCORCH_OPACITY,
  SPUTTER_SECONDS,
  SPUTTER_WOBBLE_DEGREES,
  SPUTTER_WOBBLE_HALF_TURNS,
  STRIKEOUT_DELAY_SECONDS,
  STRIKEOUT_FLASHES,
  STRIKEOUT_GLOW,
  STRIKEOUT_OPACITY,
  STRIKEOUT_RING_RADIUS,
  STRIKEOUT_RING_SECONDS,
  STRIKEOUT_SECONDS,
  STRIKE_POP_SCALE,
  STRIKE_POP_SECONDS,
  TRAIL_COLORS,
  TRAIL_SPARK_INTERVAL,
} from "../misplayConfig.ts";
import type { Point } from "../motion.ts";
import {
  bezier,
  cubicBezier,
  easeIn,
  easeOut,
  interpolate,
  randomBetween,
  rectCenter,
} from "../motion.ts";
import { onEnd } from "./motion.ts";

/** The ID of every card movement, so that the page can tell them from other animations. */
export const CARD_MOVE_ANIMATION_ID = "card-move";

/**
 * The ID of every part of a play or a misplay. The next update of the game does not finish these,
 * since the server sends the turn a moment after the play, and a misplay takes over a second.
 */
export const PLAY_EFFECT_ANIMATION_ID = "play-effect";

/** Shows a strike box as empty, until the misplayed card explodes on it. */
const STRIKE_PENDING_ATTRIBUTE = "data-strike-pending";

/** How many keyframes a sampled animation has for each second that it runs. */
const SAMPLES_PER_SECOND = 60;

/** Moving cards go over the panels that they cross. */
export const MOVING_CARD_Z_INDEX = "30";

/** A played or misplayed card goes over the cards that move into its old place in the hand. */
export const PLAYED_CARD_Z_INDEX = "40";

/** The effects go over everything on the screen. */
export const EFFECT_Z_INDEX = "60";

/**
 * The control points of the easing of a card's travel from a hand onto the table. The card does not
 * come to rest over its slot: it still moves at about a third of its average speed when it gets
 * there. An easing that ends at rest covers the last few percent of the way slowly, so the card
 * would hover over its slot at its large size.
 */
const PLAY_EASE = [0.5, 0, 0.7, 0.9] as const;

/**
 * How a played or discarded card moves from a hand onto the table. It grows as it leaves the hand,
 * as if it were picked up. It starts from rest, speeds up, and brakes into its slot. When it is
 * centered on its slot, it lands: it shrinks to its size on the table.
 */
export const PLAY_MOTION = {
  /** How fast the card travels, in pixels of the unscaled screen per second. */
  speed: 1120,
  /** The shortest and longest time that the card travels, in seconds. */
  minSeconds: 0.31,
  maxSeconds: 0.69,
  ease: `cubic-bezier(${PLAY_EASE.join(", ")})`,
  growSeconds: 0.12,
  landSeconds: 0.14,
} as const;

/**
 * How a played or discarded card arcs on its way and settles into its slot, as a card that is
 * tossed onto a table does. The arc bows upward. It and the settle are small, so that they show
 * that the card was tossed without taking the eye from where it lands.
 */
export const TOSS_ARC = {
  /** How far the middle of the path bows from a straight line, as a share of its length. */
  bow: 0.08,
  /** The most that the path bows, in card widths. */
  maxBowCards: 0.6,
  /**
   * How far a discarded card goes past its slot before it settles back, as a share of the path. A
   * played card stops on its stack, which is a fixed place: it already bounces as it lands (see
   * `PLAY_LOOK`), and a card that also went past its stack would look as if it missed it.
   */
  overshoot: 0.025,
  /** The most that the card goes past its slot, in card widths. */
  maxOvershootCards: 0.08,
  /**
   * How high the card flies at the top of its arc, in card widths. Its shadow drifts away from it,
   * away from the lamp, and comes back under it as it lands.
   */
  height: 1.2,
  /** How dark the shadow of the card in the air is. */
  shadowOpacity: 0.65,
  /** How soft the shadow of the card in the air is: its blur, in card widths. */
  shadowBlur: 0.07,
  /** How many points the path has for each second of travel. */
  pointsPerSecond: 60,
} as const;

/** How a card looks as it moves from a hand onto the table. */
export interface TossLook {
  /** How much the card grows as it leaves the hand, relative to its size there. */
  readonly growScale: number;
  /** How far the card tilts toward where it goes, in degrees. It straightens as it lands. */
  readonly tiltDegrees: number;
  /** The easing of the card's landing. */
  readonly landEasing: string;
}

/** A discard is routine: the card is tossed aside, and settles flat onto the pile. */
export const DISCARD_LOOK = {
  growScale: 1.08,
  tiltDegrees: 7,
  landEasing: "ease-out",
} as const satisfies TossLook;

/** The easing of the travel of a played or discarded card. */
export const playEase = cubicBezier(...PLAY_EASE);

/** The CSS "ease-out", with which a discarded card grows, tilts, and lands. */
const cssEaseOut = cubicBezier(0, 0, 0.58, 1);

/** How long a played or discarded card travels from one point to another, in seconds. */
export function getTravelSeconds(from: Point, to: Point): number {
  return clamp(
    Math.hypot(from.x - to.x, from.y - to.y) / PLAY_MOTION.speed,
    PLAY_MOTION.minSeconds,
    PLAY_MOTION.maxSeconds,
  );
}

/**
 * Where a moving card is: its center, its size relative to its size where it rests, and its turn in
 * degrees.
 */
interface Pose extends Point {
  readonly scaleX: number;
  readonly scaleY: number;
  readonly rotation: number;
}

/** A misplayed card: its suit, and the strike box that it explodes on, if the viewer sees it. */
export interface Misplay {
  readonly suitIndex: number;
  readonly strikeIndex: number | undefined;
}

function uniform(scale: number): {
  readonly scaleX: number;
  readonly scaleY: number;
} {
  return {
    scaleX: scale,
    scaleY: scale,
  };
}

/** The progress (from 0 to 1) of a step that starts at `start` and lasts `duration`. */
function progress(time: number, start: number, duration: number): number {
  return clamp((time - start) / duration, 0, 1);
}

/**
 * Stops every play and misplay that is showing, and removes its effects, such as the smoke of a
 * misplay. The cards are in their places again.
 */
export function stopPlayEffects(): void {
  for (const animation of document.getAnimations()) {
    if (animation.id === PLAY_EFFECT_ANIMATION_ID) {
      animation.cancel();
    }
  }
}

/**
 * Whether a card is in the middle of a play or a misplay. The server sends a move as several
 * updates, so the same play can be found more than once, but it shows only once.
 */
export function isShowingPlay(element: HTMLElement): boolean {
  return element
    .getAnimations()
    .some((animation) => animation.id === PLAY_EFFECT_ANIMATION_ID);
}

/**
 * How far a color has faded back to its own, in percent, at `ms` milliseconds into an animation of
 * `duration` milliseconds. It keeps the new color until `hold`, and then fades back by the end.
 */
function getFadeBackPercent(
  ms: number,
  hold: number,
  duration: number,
): number {
  return duration <= hold
    ? 0
    : Math.min(100, (Math.max(0, ms - hold) / (duration - hold)) * 100);
}

/**
 * The color of an element that turned `color` and fades back to its own color, `normal`, at `ms`
 * milliseconds into an animation of `duration` milliseconds (see `getFadeBackPercent`).
 */
export function getFadeBackColor(
  normal: string,
  color: string,
  ms: number,
  hold: number,
  duration: number,
): string {
  return `color-mix(in srgb, ${normal} ${getFadeBackPercent(ms, hold, duration)}%, ${color})`;
}

/**
 * Animates an element along a path that a function gives for each moment, from 0 to `duration`
 * milliseconds. The animation has evenly spaced keyframes, since a path can have any shape.
 */
export function animateSampled(
  element: Element,
  duration: number,
  frame: (time: number) => Keyframe,
  delay = 0,
  id = PLAY_EFFECT_ANIMATION_ID,
  fill: FillMode = "backwards",
): Animation {
  const count = Math.max(
    2,
    Math.ceil((duration / SECOND_IN_MILLISECONDS) * SAMPLES_PER_SECOND) + 1,
  );
  const keyframes: Keyframe[] = [];
  for (let i = 0; i < count; i++) {
    const offset = i / (count - 1);
    keyframes.push({
      ...frame(offset * duration),
      offset,
    });
  }
  return element.animate(keyframes, {
    id,
    duration,
    delay,
    fill,
  });
}

/** The style of each raised card at rest, and how many of its moves have not ended. */
const raisedCards = new WeakMap<
  HTMLElement,
  { position: string; zIndex: string; moves: number }
>();

/**
 * Lifts a card above the panels while it moves, and returns a function that puts it back. A card
 * can start a new move before the "finish" event of its last move fires. It goes back to its rest
 * style only when all of its moves end, so that it does not stay above the cards around it.
 */
export function raiseMovingCard(
  element: HTMLElement,
  zIndex = MOVING_CARD_Z_INDEX,
): () => void {
  let rest = raisedCards.get(element);
  if (rest === undefined) {
    rest = {
      position: element.style.position,
      zIndex: element.style.zIndex,
      moves: 0,
    };
    raisedCards.set(element, rest);
    if (getComputedStyle(element).position === "static") {
      element.style.position = "relative";
    }
  }
  rest.moves++;
  element.style.zIndex = zIndex;

  let ended = false;
  return () => {
    if (ended) {
      return;
    }
    ended = true;
    rest.moves--;
    if (rest.moves !== 0) {
      return;
    }

    raisedCards.delete(element);
    element.style.position = rest.position;
    element.style.zIndex = rest.zIndex;
  };
}

/** The transform that puts an element that rests at `rest` in a pose. */
function poseTransform(rest: DOMRect, pose: Pose): string {
  const { x, y } = rectCenter(rest);
  return `translate(${pose.x - x}px, ${pose.y - y}px) rotate(${pose.rotation}deg) scale(${pose.scaleX}, ${pose.scaleY})`;
}

/**
 * Adds an effect that sits over the screen, at a point. It is removed when its animation ends.
 * Effects sit over the whole window, outside of the game screen.
 */
function addEffect(
  at: Point,
  style: Partial<CSSStyleDeclaration>,
  duration: number,
  frame: (time: number) => Keyframe,
  delay: number,
) {
  const effect = document.createElement("div");
  Object.assign(effect.style, style, {
    position: "fixed",
    // The effect is outside of the zoomed game screen, so it takes the same zoom.
    zoom: getScreenScale().toString(),
    left: `${at.x}px`,
    top: `${at.y}px`,
    pointerEvents: "none",
    zIndex: EFFECT_Z_INDEX,
    opacity: "0",
  });
  document.body.append(effect);
  // An effect that waits to start stays hidden until then.
  onEnd(
    animateSampled(
      effect,
      duration,
      frame,
      delay,
      PLAY_EFFECT_ANIMATION_ID,
      "none",
    ),
    () => {
      effect.remove();
    },
  );
}

/** A dot that flies from a point in a direction, and fades. */
function addSpark(
  at: Point,
  color: string,
  size: number,
  angle: number,
  distance: number,
  fall: number,
  duration: number,
  delay: number,
) {
  addEffect(
    at,
    {
      width: `${size}px`,
      height: `${size}px`,
      marginLeft: `${-size / 2}px`,
      marginTop: `${-size / 2}px`,
      borderRadius: "50%",
      background: color,
    },
    duration,
    (time) => {
      const t = time / duration;
      const out = easeOut(t);
      const x = Math.cos(angle) * distance * out;
      const y = Math.sin(angle) * distance * out + fall * t * t;
      return {
        transform: `translate(${x}px, ${y}px)`,
        opacity: 1 - t,
      };
    },
    delay,
  );
}

/** A circle that grows from a point and fades: a flash if it is filled, or else a ring. */
function addCircle(
  at: Point,
  color: string,
  radius: { readonly start: number; readonly end: number },
  stroke: { readonly start: number; readonly end: number } | undefined,
  duration: number,
  delay: number,
) {
  addEffect(
    at,
    {
      borderRadius: "50%",
      boxSizing: "border-box",
      borderStyle: "solid",
      borderColor: color,
      background: stroke === undefined ? color : "transparent",
      transform: "translate(-50%, -50%)",
    },
    duration,
    (time) => {
      const out = easeOut(time / duration);
      const size = 2 * interpolate(radius.start, radius.end, out);
      const width =
        stroke === undefined ? 0 : interpolate(stroke.start, stroke.end, out);
      return {
        width: `${size}px`,
        height: `${size}px`,
        borderWidth: `${width}px`,
        opacity: 1 - out,
      };
    },
    delay,
  );
}

function addRing(
  at: Point,
  unit: number,
  radius: number,
  color: string,
  duration: number,
  delay: number,
) {
  addCircle(
    at,
    color,
    {
      start: RING_START_RADIUS * unit,
      end: radius * unit,
    },
    {
      start: RING_STROKE.start * unit,
      end: RING_STROKE.end * unit,
    },
    duration,
    delay,
  );
}

function addFlash(
  at: Point,
  unit: number,
  radius: number,
  color: string,
  duration: number,
  delay: number,
) {
  addCircle(
    at,
    color,
    {
      start: FLASH_START_RADIUS * unit,
      end: radius * unit,
    },
    undefined,
    duration,
    delay,
  );
}

/**
 * Animates a card that was just misplayed: the "dud rocket" of the classic screen.
 *
 * @param root The game screen.
 * @param element The card, where it rests in the discard pile.
 * @param from Where the card was in the hand.
 * @param to Where the card rests in the discard pile.
 * @param stackSlot The play stack of the card's suit.
 * @param strikeBox The strike box that the card explodes on, if the viewer can see it.
 * @param lastStrike Whether the strike ends the game.
 */
export function animateMisplay(
  root: HTMLElement,
  element: HTMLElement,
  from: DOMRect,
  to: DOMRect,
  stackSlot: HTMLElement,
  strikeBox: HTMLElement | undefined,
  lastStrike: boolean,
): void {
  const stackRect = measure(stackSlot);
  const unit = stackRect.height;
  // Poses are relative to the size of a card on the stacks, as on the classic screen.
  const stackScale = stackRect.width / to.width;

  const start = {
    ...rectCenter(from),
    scale: from.width / stackRect.width,
  };
  const end = rectCenter(to);
  const endScale = 1 / stackScale;
  const stackCenter = rectCenter(stackRect);
  // Unlike on the classic screen, the card sputters on its stack, not above it: the stacks are in a
  // column, so above a stack is the stack before it.
  const hover = stackCenter;
  const fuse = {
    x: hover.x,
    y: hover.y - unit / 2,
  };
  const blast =
    strikeBox === undefined ? hover : rectCenter(measure(strikeBox));

  function sparks(
    sparksStart: number,
    origin: Point,
    count: number,
    colors: readonly string[],
    spread: number,
    duration: number,
  ) {
    for (let i = 0; i < count; i++) {
      addSpark(
        origin,
        colors[i % colors.length]!,
        2 * randomBetween(0.02, 0.04) * unit,
        -Math.PI / 2 + randomBetween(-spread, spread),
        randomBetween(0.22, 0.55) * unit,
        0.28 * unit,
        duration * randomBetween(0.7, 1.2) * SECOND_IN_MILLISECONDS,
        sparksStart * SECOND_IN_MILLISECONDS,
      );
    }
  }

  function smoke(smokeStart: number, origin: Point, count: number) {
    for (let i = 0; i < count; i++) {
      const x = origin.x + randomBetween(-0.12, 0.12) * unit;
      const drift = randomBetween(-0.18, 0.18) * unit;
      const rise = randomBetween(0.5, 0.88) * unit;
      const duration = SMOKE_SECONDS * SECOND_IN_MILLISECONDS;
      addEffect(
        {
          x,
          y: origin.y,
        },
        {
          borderRadius: "50%",
          background: SMOKE_COLORS[i % SMOKE_COLORS.length]!,
          transform: "translate(-50%, -50%)",
        },
        duration,
        (time) => {
          const t = time / duration;
          const out = easeOut(t);
          const size = 2 * (0.06 + 0.18 * out) * unit;
          return {
            width: `${size}px`,
            height: `${size}px`,
            translate: `${drift * out}px ${-rise * out}px`,
            opacity: 0.55 * Math.sin(Math.PI * t),
          };
        },
        (smokeStart + i * SMOKE_STAGGER_SECONDS) * SECOND_IN_MILLISECONDS,
      );
    }
  }

  function rays(raysStart: number, at: Point) {
    const duration = RAYS_SECONDS * SECOND_IN_MILLISECONDS;
    for (let i = 0; i < NUM_RAYS; i++) {
      const angle = (i / NUM_RAYS) * 2 * Math.PI + randomBetween(0, 0.2);
      const length = randomBetween(0.42, 0.65) * unit;
      const thickness = 0.04 * unit;
      addEffect(
        at,
        {
          width: `${length}px`,
          height: `${thickness}px`,
          marginTop: `${-thickness / 2}px`,
          borderRadius: `${thickness}px`,
          background: RAY_COLORS[i % RAY_COLORS.length]!,
          transformOrigin: "left center",
        },
        duration,
        (time) => {
          const t = time / duration;
          const out = easeOut(t);
          const outer = length * out;
          const inner = length * Math.max(0, out - 0.35) * 1.4;
          return {
            transform: `rotate(${angle}rad) translateX(${inner}px) scaleX(${Math.max(0, outer - inner) / length})`,
            opacity: 1 - t * t,
          };
        },
        raysStart * SECOND_IN_MILLISECONDS,
      );
    }
  }

  // The pose of the card at each moment, in seconds.
  const poses: Array<{
    readonly start: number;
    readonly duration: number;
    readonly pose: (t: number) => { pose: Pose; scorch: number };
  }> = [];
  function addStep(
    duration: number,
    pose: (t: number) => { pose: Pose; scorch: number },
  ): number {
    const stepStart = poses.reduce((sum, step) => sum + step.duration, 0);
    poses.push({
      start: stepStart,
      duration,
      pose,
    });
    return stepStart + duration;
  }

  // 1. Launch onto the stack.
  let time = addStep(LAUNCH_SECONDS, (t) => {
    const out = easeOut(t);
    return {
      pose: {
        x: interpolate(start.x, hover.x, out),
        y: interpolate(start.y, hover.y, out),
        ...uniform(interpolate(start.scale, 1, out)),
        rotation: 0,
      },
      scorch: 0,
    };
  });

  // 2. The fuse sputters.
  sparks(time, fuse, 8, SPARK_COLORS, 0.9, 0.3);
  sparks(time + 0.15, fuse, 5, EMBER_COLORS, 0.6, 0.28);
  smoke(time + 0.2, fuse, 3);
  time = addStep(SPUTTER_SECONDS, (t) => ({
    pose: {
      x: hover.x,
      y:
        hover.y
        + Math.sin(t * Math.PI * SPUTTER_JITTER_HALF_TURNS)
          * SPUTTER_JITTER
          * unit,
      ...uniform(1),
      rotation:
        Math.sin(t * Math.PI * SPUTTER_WOBBLE_HALF_TURNS)
        * SPUTTER_WOBBLE_DEGREES,
    },
    scorch: SPUTTER_SCORCH_OPACITY * t,
  }));

  // 3. Misfire: it veers off and accelerates into the strike box, trailing sparks.
  let blastPose: Pose = {
    ...hover,
    ...uniform(1),
    rotation: 0,
  };
  if (strikeBox !== undefined) {
    const control = {
      x: hover.x + FLIGHT_CONTROL_POINT.x * unit,
      y: hover.y + FLIGHT_CONTROL_POINT.y * unit,
    };
    const heading =
      (Math.atan2(blast.y - control.y, blast.x - control.x) * 180) / Math.PI
      + QUARTER_TURN_DEGREES;
    function flightPose(t: number): Pose {
      const eased = easeIn(t);
      return {
        ...bezier(hover, control, blast, eased),
        ...uniform(interpolate(1, FLIGHT_END_SCALE, eased)),
        rotation: interpolate(0, heading, easeOut(t)),
      };
    }
    for (let t = 0; t < 1; t += TRAIL_SPARK_INTERVAL) {
      const pose = flightPose(t);
      const tail = ((pose.rotation + QUARTER_TURN_DEGREES) * Math.PI) / 180;
      sparks(
        time + t * FLIGHT_SECONDS,
        {
          x: pose.x + (Math.cos(tail) * pose.scaleX * unit) / 2,
          y: pose.y + (Math.sin(tail) * pose.scaleX * unit) / 2,
        },
        2,
        TRAIL_COLORS,
        Math.PI,
        0.3,
      );
    }
    time = addStep(FLIGHT_SECONDS, (t) => ({
      pose: flightPose(t),
      scorch: interpolate(SPUTTER_SCORCH_OPACITY, FLIGHT_SCORCH_OPACITY, t),
    }));
    blastPose = {
      ...blast,
      ...uniform(FLIGHT_END_SCALE),
      rotation: heading,
    };
  }

  // 4. Boom.
  const explosion = time;
  addFlash(
    blast,
    unit,
    FLASH_RADIUS,
    FLASH_COLOR,
    FLASH_SECONDS * SECOND_IN_MILLISECONDS,
    explosion * SECOND_IN_MILLISECONDS,
  );
  addRing(
    blast,
    unit,
    RING_RADIUS,
    RING_COLOR,
    RING_SECONDS * SECOND_IN_MILLISECONDS,
    explosion * SECOND_IN_MILLISECONDS,
  );
  rays(explosion, blast);
  smoke(explosion, blast, 4);

  // The blast knocks the card back. It is upright again under the flash, so that it can go to the
  // discard pile as a discarded card does.
  const recoil: Pose = {
    ...blastPose,
    ...uniform(blastPose.scaleX * (RECOIL_SCALE / FLIGHT_END_SCALE)),
    rotation: 0,
  };
  addStep(RECOIL_SECONDS, (t) => ({
    pose: {
      ...recoil,
      ...uniform(interpolate(blastPose.scaleX, recoil.scaleX, easeOut(t))),
    },
    scorch: EXPLODED_SCORCH_OPACITY,
  }));

  // 5. The burnt card goes to the discard pile as a discarded card does (see "cardMotion.ts"): it
  //    grows and tilts toward the pile, and settles flat onto it.
  const travel = getTravelSeconds(recoil, end);
  const toss = travel + PLAY_MOTION.landSeconds;
  const tilt = (end.x < recoil.x ? -1 : 1) * DISCARD_LOOK.tiltDegrees;
  const held = recoil.scaleX * DISCARD_LOOK.growScale;
  time = addStep(toss, (t) => {
    const seconds = t * toss;
    const along = playEase(progress(seconds, 0, travel));
    const grow = cssEaseOut(progress(seconds, 0, PLAY_MOTION.growSeconds));
    const land = cssEaseOut(progress(seconds, travel, PLAY_MOTION.landSeconds));
    return {
      pose: {
        x: interpolate(recoil.x, end.x, along),
        y: interpolate(recoil.y, end.y, along),
        ...uniform(
          interpolate(interpolate(recoil.scaleX, held, grow), endScale, land),
        ),
        rotation: interpolate(tilt * grow, 0, land),
      },
      scorch: EXPLODED_SCORCH_OPACITY * (1 - t),
    };
  });

  function poseAt(seconds: number): { pose: Pose; scorch: number } {
    const step =
      poses.find((candidate) => seconds < candidate.start + candidate.duration)
      ?? poses.at(-1)!;
    return step.pose(progress(seconds, step.start, step.duration));
  }

  const total = time * SECOND_IN_MILLISECONDS;
  const restore = raiseMovingCard(element, PLAYED_CARD_Z_INDEX);
  const cardAnimation = animateSampled(element, total, (ms) => {
    const { pose } = poseAt(ms / SECOND_IN_MILLISECONDS);
    return {
      transform: poseTransform(to, {
        ...pose,
        scaleX: pose.scaleX * stackScale,
        scaleY: pose.scaleY * stackScale,
      }),
      transformOrigin: "center",
    };
  });
  onEnd(cardAnimation, restore);

  // The card darkens as it burns.
  const scorch = document.createElement("div");
  Object.assign(scorch.style, {
    position: "absolute",
    inset: "0",
    zIndex: "1",
    pointerEvents: "none",
    background: SCORCH_COLOR,
    opacity: "0",
    borderRadius: `${getCardCornerRadius(to.width)}px`,
  });
  element.append(scorch);
  onEnd(
    animateSampled(scorch, total, (ms) => ({
      opacity: poseAt(ms / SECOND_IN_MILLISECONDS).scorch,
    })),
    () => {
      scorch.remove();
    },
  );

  if (strikeBox === undefined) {
    return;
  }

  // The strike appears in its box, with a pop, when the card explodes on it. Until then, the box
  // looks empty, without its cross. After that, it has its own look of a strike.

  // An attribute gives the box its empty look. Do not animate its background color instead: Chrome
  // 157 runs such an animation on the compositor, and then sometimes crashes the tab when the box's
  // style changes.
  const explosionMilliseconds = explosion * SECOND_IN_MILLISECONDS;
  strikeBox.toggleAttribute(STRIKE_PENDING_ATTRIBUTE, true);
  onEnd(
    strikeBox.animate([], {
      id: PLAY_EFFECT_ANIMATION_ID,
      duration: explosionMilliseconds,
    }),
    () => {
      strikeBox.toggleAttribute(STRIKE_PENDING_ATTRIBUTE, false);
    },
  );
  const hidden = { opacity: 0 };
  for (const mark of strikeBox.children) {
    mark.animate([hidden, hidden], {
      id: PLAY_EFFECT_ANIMATION_ID,
      duration: explosionMilliseconds,
    });
  }
  strikeBox.animate(
    [
      {
        scale: STRIKE_POP_SCALE,
        easing: "ease-out",
      },
      { scale: 1 },
    ],
    {
      id: PLAY_EFFECT_ANIMATION_ID,
      duration: STRIKE_POP_SECONDS * SECOND_IN_MILLISECONDS,
      delay: explosionMilliseconds,
    },
  );

  if (lastStrike) {
    strikeout(
      root,
      unit,
      (explosion + STRIKE_POP_SECONDS + STRIKEOUT_DELAY_SECONDS)
        * SECOND_IN_MILLISECONDS,
    );
  }
}

/** The part of the strikeout's glow during which the score stays red, before it fades back. */
const STRIKEOUT_SCORE_RED_PART = 0.5;

/**
 * The strike that ends the game: every strike box flashes red with a ring, and the score glows red.
 */
function strikeout(root: HTMLElement, unit: number, delay: number) {
  const duration = STRIKEOUT_SECONDS * SECOND_IN_MILLISECONDS;
  const boxes = root.querySelectorAll<HTMLElement>("[data-strike-box]");
  if (boxes.length !== MAX_STRIKES) {
    return;
  }
  for (const box of boxes) {
    const rect = measure(box);
    addRing(
      rectCenter(rect),
      unit,
      STRIKEOUT_RING_RADIUS,
      WARNING_COLOR,
      STRIKEOUT_RING_SECONDS * SECOND_IN_MILLISECONDS,
      delay,
    );
    addEffect(
      {
        x: rect.left,
        y: rect.top,
      },
      {
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        borderRadius: getComputedStyle(box).borderRadius,
        background: WARNING_COLOR,
        boxShadow: `0 0 ${STRIKEOUT_GLOW * unit}px ${WARNING_COLOR}`,
      },
      duration,
      (ms) => {
        const t = ms / duration;
        const pulse = Math.abs(Math.sin(t * Math.PI * STRIKEOUT_FLASHES));
        return { opacity: STRIKEOUT_OPACITY * pulse * (1 - t / 2) };
      },
      delay,
    );
  }

  const score = root.querySelector("[data-score]");
  if (score === null) {
    return;
  }
  // The number stays red for the first half of the glow, and then fades back to its color.
  const normal = getComputedStyle(score).color;
  const hold = duration * STRIKEOUT_SCORE_RED_PART;
  animateSampled(
    score,
    duration,
    (ms) => {
      const t = ms / duration;
      return {
        textShadow: `0 0 ${STRIKEOUT_GLOW * unit * (1 - t)}px ${WARNING_COLOR}`,
        color: getFadeBackColor(normal, WARNING_COLOR, ms, hold, duration),
      };
    },
    delay,
    PLAY_EFFECT_ANIMATION_ID,
    // Not before the strikeout: the score is red only from then on.
    "none",
  );
}
