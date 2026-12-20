// Constants that both game screens use. Constants that only the classic screen uses are in
// "oldUi/constants.ts".

import { CARD_H, CARD_W } from "@hanabi-live/client-core/cardArt/constants.ts";

/** The most suits that the classic screen has room for. A game with more shows the New UI. */
export const CLASSIC_MAX_SUITS = 6;

/** Why a game shows the New UI in place of the classic screen. */
export const CLASSIC_MAX_SUITS_MESSAGE = `The Classic UI shows at most ${CLASSIC_MAX_SUITS} suits, so this game uses the New UI.`;

// -----
// Cards
// -----

/** The middle of a card, in the card's own coordinates. */
export const CARD_CENTER = {
  x: CARD_W / 2,
  y: CARD_H / 2,
} as const;

/** The font of the ranks drawn on cards and of the loading screen. */
export const RANK_FONT_FAMILY = "Arial";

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

// ------
// Replay
// ------

/**
 * The most replay segments that one change of the shown state can move through and still be
 * animated. A longer jump, such as in a replay or after a reconnection, is shown at once, so that
 * it does not send every card flying. It also drops a queued move, which was made before the moves
 * that we missed.
 */
export const MAX_ANIMATED_SEGMENT_CHANGE = 1;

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
