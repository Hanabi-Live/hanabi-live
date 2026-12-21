import { easeOut, randomBetween } from "./motion.ts";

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

export const SPARK_COLORS = ["#ffd166", "#ff9f1c", "#fff1c1"] as const;
export const EMBER_COLORS = ["#ffb347", "#c9a26a"] as const;
export const TRAIL_COLORS = ["#ffd166", "#ff6b35", "#fff1c1"] as const;
export const SMOKE_COLORS = ["#6e655d", "#8d8379"] as const;
export const FLASH_COLOR = "#fff6d8";
export const RING_COLOR = "#ffb13b";
export const RAY_COLORS = ["#ff6b35", "#ffd166"] as const;

/** How far a spark falls by the end of its flight, as a fraction of a stack height. */
export const SPARK_FALL = 0.28;
/** The width of a ray of the explosion, as a fraction of a stack height. */
export const RAY_WIDTH = 0.04;

export const SMOKE_SECONDS = 0.9;
export const SMOKE_STAGGER_SECONDS = 0.07;
export const FLASH_SECONDS = 0.22;
/** The final radius of the flash and the shock ring, as fractions of a stack height. */
export const FLASH_RADIUS = 0.43;
export const RING_RADIUS = 0.68;
export const RING_SECONDS = 0.42;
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
