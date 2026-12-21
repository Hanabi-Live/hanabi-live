// The gradients of suits with several colors, such as Rainbow. The canvas card images and the CSS
// of the lobby both use these functions, so that a suit looks the same everywhere.

import type { Suit } from "@hanabi-live/game";
import { DARK_OMNI_SUIT_NAME, OMNI_SUIT_NAME } from "@hanabi-live/game";
import { CARD_H, CARD_W } from "./constants.ts";

/** The line that a linear gradient follows, from its first color to its last color. */
export interface GradientLine {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** A color of a gradient, at its offset along the gradient line, from 0 to 1. */
interface ColorStop {
  readonly offset: number;
  readonly color: string;
}

/**
 * How far an Omni card's background gradient extends past the top and bottom of the card, so that
 * its first and last colors are only partly shown.
 */
const OMNI_BACKGROUND_GRADIENT_OVERSHOOT = 30;

const DEGREES_PER_RADIAN = 180 / Math.PI;

/** Spreads colors evenly along a gradient, with the first at the start and the last at the end. */
export function getEvenColorStops(
  colors: readonly string[],
): readonly ColorStop[] {
  const lastIndex = colors.length - 1;
  return colors.map((color, i) => ({
    offset: i / lastIndex,
    color,
  }));
}

/** Adds colors to a canvas gradient, evenly spread as `getEvenColorStops` spreads them. */
export function addEvenColorStops(
  gradient: CanvasGradient,
  colors: readonly string[],
): void {
  for (const { offset, color } of getEvenColorStops(colors)) {
    gradient.addColorStop(offset, color);
  }
}

/**
 * The line of the gradient on the background of a card of a suit with several colors, in the card's
 * units (`CARD_W` by `CARD_H`). It runs from the top-left corner to the bottom-right corner, except
 * on Omni cards, where it runs down past both ends.
 */
export function getCardBackgroundGradientLine(suit: Suit): GradientLine {
  if (suit.name === OMNI_SUIT_NAME || suit.name === DARK_OMNI_SUIT_NAME) {
    return {
      x0: 0,
      y0: -OMNI_BACKGROUND_GRADIENT_OVERSHOOT,
      x1: 0,
      y1: CARD_H + OMNI_BACKGROUND_GRADIENT_OVERSHOOT,
    };
  }
  return {
    x0: 0,
    y0: 0,
    x1: CARD_W,
    y1: CARD_H,
  };
}

/**
 * The CSS background of a card of a suit. It matches the canvas card image exactly on an element
 * with the proportions of a card. On an element with other proportions, such as a round dot, the
 * gradient keeps the same angle.
 */
export function getCardBackgroundCss(suit: Suit): string {
  return suit.fillColors === undefined
    ? suit.fill
    : getCssLinearGradient(
        getCardBackgroundGradientLine(suit),
        getEvenColorStops(suit.fillColors),
      );
}

/**
 * Converts a canvas gradient on a card to a CSS gradient. CSS sets a gradient by its angle and puts
 * it through the center of the element, with a length that reaches the farthest corners. Thus, each
 * stop moves to where its point falls on that CSS line.
 */
function getCssLinearGradient(
  line: GradientLine,
  stops: readonly ColorStop[],
): string {
  const dx = line.x1 - line.x0;
  const dy = line.y1 - line.y0;
  const lineLength = Math.hypot(dx, dy);
  const ux = dx / lineLength;
  const uy = dy / lineLength;

  // In CSS, 0 degrees points up and the angle goes clockwise.
  const angle = Math.atan2(ux, -uy) * DEGREES_PER_RADIAN;
  const cssLength = Math.abs(CARD_W * ux) + Math.abs(CARD_H * uy);
  const centerX = CARD_W / 2;
  const centerY = CARD_H / 2;

  const cssStops = stops.map(({ offset, color }) => {
    const x = line.x0 + offset * dx - centerX;
    const y = line.y0 + offset * dy - centerY;
    const distance = x * ux + y * uy;
    const percent = (distance / cssLength + 0.5) * 100;
    return `${color} ${round(percent)}%`;
  });

  return `linear-gradient(${round(angle)}deg, ${cssStops.join(", ")})`;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
