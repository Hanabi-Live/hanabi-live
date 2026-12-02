// Constants that both game screens use. Constants that only the classic screen uses are in
// "ui/constants.ts".

// -----
// Cards
// -----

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

// ---------
// Rotations
// ---------

/** A half turn, for the functions that take a rotation in degrees. */
export const HALF_TURN_DEGREES = 180;

/** A quarter turn, for the functions that take a rotation in degrees. */
export const QUARTER_TURN_DEGREES = HALF_TURN_DEGREES / 2;

/** A full turn, for the functions that take a rotation in degrees. */
export const FULL_TURN_DEGREES = 2 * HALF_TURN_DEGREES;

// ------
// Colors
// ------

/** Cyan, for an efficiency that has a manual modifier. */
export const MODIFIED_EFFICIENCY_COLOR = "#00ffff";

/** Cyan, for the score in the H-Group's "Low Score Phase", when H-Group conventions are on. */
export const LOW_SCORE_PHASE_COLOR = "#00ffff";

/** Pink, for the minimum efficiency of a "Hard" variant when H-Group conventions are on. */
export const HARD_VARIANT_EFFICIENCY_COLOR = "#ffb2b2";

export const ARROW_COLOR = {
  /** White */
  DEFAULT: "#ffffff",

  /** Dark gray */
  RETOUCHED: "#737373",

  /** Light gray */
  CM_TOUCHED: "#B9B9B9",

  /** Yellow */
  HIGHLIGHT: "#ffdf00",
} as const;

/**
 * Red, for the states that warn the team (such as being unable to discard at max clues) and for
 * disconnected players.
 */
export const WARNING_COLOR = "#df1c2d";

/** Amber, for the count of an empty deck (since each player then has one turn left). */
export const EMPTY_DECK_COLOR = "#ffb13b";

// ----------
// Statistics
// ----------

/** The number of decimal places shown for each efficiency figure. */
export const EFFICIENCY_DECIMAL_PLACES = 2;

// --------------
// Time constants
// --------------

export const CARD_ANIMATION_LENGTH_SECONDS = 0.5;

/** How long a card takes to move between a hand and a play stack. */
export const PLAY_ANIMATION_SECONDS = 0.8;

/** How many times a card spins as it goes into the hole in "Throw It in a Hole" variants. */
export const VORTEX_TURNS = 4;
export const PREPLAY_DELAY_MILLISECONDS = 75;
export const DOUBLE_TAP_DELAY_MILLISECONDS = 500;

// -------------
// Mouse buttons
// -------------

/** The `MouseEvent.button` value of the primary (usually left) button. */
export const LEFT_MOUSE_BUTTON = 0;

/** The `MouseEvent.button` value of the auxiliary (usually middle) button. */
export const MIDDLE_MOUSE_BUTTON = 1;

/** The `MouseEvent.button` value of the secondary (usually right) button. */
export const RIGHT_MOUSE_BUTTON = 2;

/** The `MouseEvent.buttons` value while only the primary (usually left) button is held down. */
export const LEFT_MOUSE_BUTTON_HELD = 1;
