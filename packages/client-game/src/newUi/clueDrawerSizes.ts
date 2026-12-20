// The sizes of the clue menu that opens out of a hand (see "ClueMenu.tsx"). The table's layout
// needs them, to leave room for the menu.

import type { Variant } from "@hanabi-live/game";

/**
 * The spaces in the drawer to the right of the hand, in CSS pixels: around its content, below its
 * title, and above the button to give the clue. The classes are in pixels, not in Tailwind's
 * spacing, which grows with the font of the game screen. When the drawer is only a little taller
 * than the hand, it uses the compact spaces, so that it is as tall as the hand. A small step
 * between them would look like a mistake.
 */
export const SPACING = {
  NORMAL: {
    padding: 12,
    title: 8,
    button: 16,
    className: "tw:p-[12px]",
    titleClassName: "tw:gap-[8px]",
    buttonClassName: "tw:gap-[16px]",
  },
  COMPACT: {
    padding: 8,
    title: 4,
    button: 8,
    className: "tw:px-[12px] tw:py-[8px]",
    titleClassName: "tw:gap-[4px]",
    buttonClassName: "tw:gap-[8px]",
  },
} as const;

/**
 * The space above the content of the menu below the hand, in CSS pixels (`BELOW_CLASS` in
 * "ClueMenu.tsx").
 */
const BELOW_TOP_PADDING = 4;

/**
 * The height of the menu's title row, in CSS pixels: its buttons (`tw:size-[28px]` in `ClueMenu`),
 * which are taller than its text.
 */
const TITLE_HEIGHT = 28;

/**
 * The space between the clues and the button to give the clue below the hand, in CSS pixels
 * (`tw:gap-[24px]` in `ClueMenu`).
 */
const BELOW_BUTTON_GAP = 24;

/**
 * The width of the button to give the clue, at its narrowest, in CSS pixels (`tw:min-w-[140px]`).
 */
const GIVE_BUTTON_MIN_WIDTH = 140;

/**
 * Returns whether the drawer fits below a hand in the wide layout, where the hands do not leave
 * room for it there. It does when the hand is the lowest, the table has room below it down to
 * `bottom`, and the hand is wide enough for the button to go beside the clues. Then the drawer is
 * `BELOW_HEIGHT` tall. The rectangle is in the screen's CSS pixels (see `measure`).
 */
export function clueDrawerFitsBelow(
  hand: DOMRect,
  bottom: number,
  variant: Variant,
): boolean {
  return (
    hand.width
      >= getClueDrawerWidth(variant) + BELOW_BUTTON_GAP + GIVE_BUTTON_MIN_WIDTH
    && hand.bottom + BELOW_HEIGHT <= bottom
  );
}

/**
 * The width and height of a clue choice, in CSS pixels (`choiceSizeClass` in "ClueMenu.tsx"). It is
 * in pixels, not in Tailwind's spacing, which grows with the font of the game screen and of the
 * choice.
 */
export const CHOICE_SIZE = 44;

/** The space between the clue choices in a row, in CSS pixels (`tw:gap-[8px]` in `ClueRow`). */
const CHOICE_GAP = 8;

/**
 * The height of the drawer below the hand, in CSS pixels, when the button to give the clue is
 * beside the clues: its title row, and its rows of colors and ranks, with its spaces.
 */
const BELOW_HEIGHT =
  BELOW_TOP_PADDING
  + TITLE_HEIGHT
  + SPACING.NORMAL.title
  + 2 * CHOICE_SIZE
  + CHOICE_GAP
  + SPACING.NORMAL.padding;

/**
 * The fewest choices that the drawer to the right of the hand is as wide as, so that a variant with
 * few clues still has room for the player's name above them.
 */
const DRAWER_MIN_CHOICES = 4;

/**
 * Returns the width of the drawer to the right of the hand, in CSS pixels: its row of the most
 * clues, and its padding on each side. The hands leave this room to their right, so that the drawer
 * always fits there (see "getWideLayoutRoom"). A long name is cut off.
 */
export function getClueDrawerWidth(variant: Variant): number {
  const choices = Math.max(
    variant.clueColors.length,
    variant.clueRanks.length,
    DRAWER_MIN_CHOICES,
  );
  return (
    choices * CHOICE_SIZE
    + (choices - 1) * CHOICE_GAP
    + 2 * SPACING.NORMAL.padding
  );
}
