import { QUARTER_TURN_DEGREES } from "./constants.ts";
import { GOLD } from "./effectConfig.ts";
import type { Point } from "./motion.ts";
import {
  degreesToRadians,
  easeOut,
  radiansToDegrees,
  randomBetween,
} from "./motion.ts";

// The timing, sizes, and colors of the "dud rocket" misplay and of the flash of the strike that
// ends the game. Both game screens draw them: the classic screen in "./oldUi/misplayAnimation.ts"
// and "./oldUi/signalAnimations.ts", and the new one in "./newUi/playMotion.ts".

/** The card rises over its play stack. */
export const LAUNCH_SECONDS = 0.35;
/** The card wobbles over the stack while its fuse sputters. */
export const SPUTTER_SECONDS = 0.35;
/** The card veers off and accelerates into the strike square. */
export const FLIGHT_SECONDS = 0.38;
/** The card is knocked back by its own explosion. */
export const RECOIL_SECONDS = 0.12;

// Distances and sizes are fractions of the height of a card on the play stacks.
export const FLIGHT_CONTROL_POINT = {
  x: 0.5,
  y: -1.125,
} as const;
export const SPUTTER_JITTER = 0.019;
export const SHAKE_AMPLITUDE = 0.06;

/** The card's size while it flies and recoils, relative to its size on the play stacks. */
export const FLIGHT_END_SCALE = 0.5;
export const RECOIL_SCALE = 0.62;

export const SPUTTER_WOBBLE_DEGREES = 6;
export const SPUTTER_WOBBLE_HALF_TURNS = 7;
export const SPUTTER_JITTER_HALF_TURNS = 11;

export const SPUTTER_SCORCH_OPACITY = 0.3;
export const FLIGHT_SCORCH_OPACITY = 0.5;
export const EXPLODED_SCORCH_OPACITY = 0.65;
export const SCORCH_COLOR = "#140b06";

/** How often (as a fraction of the flight) the card leaves sparks behind it. */
export const TRAIL_SPARK_INTERVAL = 0.06;

export const SHAKE_SECONDS = 0.25;
export const STRIKE_POP_SECONDS = 0.35;
export const STRIKE_POP_SCALE = 1.8;
/** The pause between the pop of the last strike and the flash that ends the game. */
export const STRIKEOUT_DELAY_SECONDS = 0.15;

const PALE_GOLD = "#fff1c1";
const FLAME_ORANGE = "#ff6b35";

const SPARK_COLORS = [GOLD, "#ff9f1c", PALE_GOLD] as const;
const MISPLAY_EMBER_COLORS = ["#ffb347", "#c9a26a"] as const;
const TRAIL_COLORS = [GOLD, FLAME_ORANGE, PALE_GOLD] as const;
export const SMOKE_COLORS = ["#6e655d", "#8d8379"] as const;
export const FLASH_COLOR = "#fff6d8";
export const RING_COLOR = "#ffb13b";
export const RAY_COLORS = [FLAME_ORANGE, GOLD] as const;

/**
 * A burst of sparks: how many, their colors, their angle from straight up, and how long they fly.
 */
export interface SparkBurst {
  readonly count: number;
  readonly colors: readonly string[];
  readonly spread: number;
  readonly seconds: number;
}

/** The bursts of sparks from the fuse while it sputters, after the start of the sputter. */
export const FUSE_SPARK_BURSTS = [
  {
    delaySeconds: 0,
    count: 8,
    colors: SPARK_COLORS,
    spread: 0.9,
    seconds: 0.3,
  },
  {
    delaySeconds: 0.15,
    count: 5,
    colors: MISPLAY_EMBER_COLORS,
    spread: 0.6,
    seconds: 0.28,
  },
] as const satisfies ReadonlyArray<
  SparkBurst & { readonly delaySeconds: number }
>;

/** The sparks that the card leaves behind it while it flies. */
export const TRAIL_SPARKS = {
  count: 2,
  colors: TRAIL_COLORS,
  spread: Math.PI,
  seconds: 0.3,
} as const satisfies SparkBurst;

/** How far a spark falls by the end of its flight, as a fraction of a stack height. */
export const MISPLAY_SPARK_FALL = 0.28;
/** The width of a ray of the explosion, as a fraction of a stack height. */
export const RAY_WIDTH = 0.04;

export const SMOKE_SECONDS = 0.9;
export const SMOKE_STAGGER_SECONDS = 0.07;
/** The final radius of the flash and the shock ring, as fractions of a stack height. */
export const FLASH_RADIUS = 0.43;
export const RING_RADIUS = 0.68;
export const MISPLAY_RING_SECONDS = 0.42;
export const RAYS_SECONDS = 0.38;
export const NUM_RAYS = 12;

// The flash of the strike that ends the game. Distances and sizes are fractions of the height of a
// play stack.
export const STRIKEOUT_RING_RADIUS = 0.27;
export const STRIKEOUT_RING_SECONDS = 0.55;
/** The strike squares flash twice during this time. */
export const STRIKEOUT_SECONDS = 1.1;
export const STRIKEOUT_FLASHES = 2;
export const STRIKEOUT_OPACITY = 0.6;
export const STRIKEOUT_GLOW = 0.1;

/** How opaque the flash of a strike box is at progress `t` (0 to 1) of the strikeout. */
export function getStrikeoutOpacity(t: number): number {
  const pulse = Math.abs(Math.sin(t * Math.PI * STRIKEOUT_FLASHES));
  return STRIKEOUT_OPACITY * pulse * (1 - t / 2);
}

/**
 * The rotation, in degrees, that a misplayed card turns to while it flies along a curve from its
 * `control` point to `blast`, so that its top leads.
 */
export function getFlightHeading(control: Point, blast: Point): number {
  return (
    radiansToDegrees(Math.atan2(blast.y - control.y, blast.x - control.x))
    + QUARTER_TURN_DEGREES
  );
}

/**
 * The middle of the bottom edge of a flying card, where its trail of sparks starts. `scale` is the
 * card's size, in units of a play stack.
 */
export function getFlightTail(
  center: Point,
  rotation: number,
  scale: number,
  unit: number,
): Point {
  const tail = degreesToRadians(rotation + QUARTER_TURN_DEGREES);
  return {
    x: center.x + (Math.cos(tail) * scale * unit) / 2,
    y: center.y + (Math.sin(tail) * scale * unit) / 2,
  };
}

// Each spark, puff of smoke, and ray of the explosion has a random size and direction. Distances
// and sizes are fractions of the height of a play stack.

/** A spark that flies up from the fuse, within `spread` radians of straight up. */
export function randomSpark(
  spread: number,
  seconds: number,
): { radius: number; angle: number; distance: number; seconds: number } {
  return {
    radius: randomBetween(0.02, 0.04),
    angle: -Math.PI / 2 + randomBetween(-spread, spread),
    distance: randomBetween(0.22, 0.55),
    seconds: seconds * randomBetween(0.7, 1.2),
  };
}

/** A puff of smoke: where it starts from its origin, and how far it drifts and rises. */
export function randomSmokePuff(): { x: number; drift: number; rise: number } {
  return {
    x: randomBetween(-0.12, 0.12),
    drift: randomBetween(-0.18, 0.18),
    rise: randomBetween(0.5, 0.88),
  };
}

/** The radius and opacity of a puff of smoke at progress `t` (0 to 1). */
export function getSmokePuff(t: number): { radius: number; opacity: number } {
  return {
    radius: 0.06 + 0.18 * easeOut(t),
    opacity: 0.55 * Math.sin(Math.PI * t),
  };
}

/** The ray with index `i` of the explosion. */
export function randomRay(i: number): { angle: number; length: number } {
  return {
    angle: (i / NUM_RAYS) * 2 * Math.PI + randomBetween(0, 0.2),
    length: randomBetween(0.42, 0.65),
  };
}

/**
 * The drawn part of a ray at progress `t` (0 to 1), as fractions of its length from the center of
 * the explosion. The ray grows out from the center, and then its inner end follows.
 */
export function getRay(t: number): {
  inner: number;
  outer: number;
  opacity: number;
} {
  const out = easeOut(t);
  return {
    inner: Math.max(0, out - 0.35) * 1.4,
    outer: out,
    opacity: 1 - t * t,
  };
}
