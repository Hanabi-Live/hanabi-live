// The sizes and colors of the card art that every screen draws.

export const CARD_W = 286;
export const CARD_H = 406;

/** The shadow that the card images cast under their pips and rank labels. */
export const CARD_IMAGE_SHADOW_COLOR = "rgba(0, 0, 0, 0.9)";

/**
 * How far the shadows under the pips and rank labels on a card image spread, in the card's units.
 */
export const CARD_FACE_SHADOW_BLUR = 10;

/** A full circle, for the canvas functions that take an angle. */
export const FULL_CIRCLE_RADIANS = 2 * Math.PI;

/** Turns off a canvas shadow. */
export const NO_SHADOW_COLOR = "rgba(0, 0, 0, 0)";

/**
 * The width of the suit-colored border around a card face, in the card's units, as on a classic
 * card.
 */
export const FACE_BORDER_WIDTH = 8;

/** How much of the suit's color is in the border around a card face, as on a classic card. */
export const FACE_BORDER_PERCENT = 70;

/** Cards keep the proportions of the classic card images. */
export const CARD_HEIGHT_PER_WIDTH = CARD_H / CARD_W;

/**
 * How round the corners of a card face are, as a fraction of its width. The corners are tight, as
 * on a playing card, so that a card does not look like an app icon.
 */
const CARD_CORNER_PER_WIDTH = 0.06;

/** The corner radius of a card of this width, in the same unit. */
export function getCardCornerRadius(width: number): number {
  return width * CARD_CORNER_PER_WIDTH;
}
