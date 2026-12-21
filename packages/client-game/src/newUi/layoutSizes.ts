// The sizes of the parts of the redesigned game screen that its layout needs (see "cardSizes.ts").
// The components that draw the parts use the same values.

import { CARD_HEIGHT_PER_WIDTH } from "@hanabi-live/client-core/cardArt/constants.ts";
import { MAX_STRIKES } from "@hanabi-live/game";

/**
 * The radius of the corners of a panel, such as a hand's box, the clue drawer, or a menu, in CSS
 * pixels. It is `--radius-game-panel` in "tailwind.css", which `tw:rounded-game-panel` draws.
 */
export const PANEL_RADIUS = 8;

/** How far a clued card in a hand sits above the others, as a fraction of the card's width. */
export const CLUED_RAISE_PER_WIDTH = 0.12;

/** The width of the border in the clue color around a clued card (`tw:ring-4`), in CSS pixels. */
const CLUED_BORDER_WIDTH = 4;

/**
 * The width of the token that marks a card that a clue touched, as a fraction of the card's width.
 */
export const CLUE_TOKEN_SIZE_PER_WIDTH = 0.46;

/** How much of the token is above the card's top edge. The rest overlaps the card. */
export const CLUE_TOKEN_PART_ABOVE_CARD = 0.8;

/**
 * How far a clue token reaches above the place where its card rests in a hand, as a fraction of the
 * card's width. (A touched card is clued, so it is also raised.) A hand whose name sits above its
 * cards leaves this much room between them.
 */
export const CLUE_TOKEN_REACH_PER_WIDTH =
  CLUE_TOKEN_SIZE_PER_WIDTH * CLUE_TOKEN_PART_ABOVE_CARD
  + CLUED_RAISE_PER_WIDTH;

/** The space between cards in a hand, in CSS pixels. */
export const CARD_GAP = 10;

/**
 * The space in a hand's box above a raised clued card: its border, and a little more so that the
 * border does not touch the box.
 */
export const HAND_BOX_TOP_SPACE = CLUED_BORDER_WIDTH + 2;

/**
 * The space in a hand's box below its cards, for the outline around a card that a chosen clue would
 * touch.
 */
export const HAND_BOX_BOTTOM_PADDING = 8;

/**
 * The space in a hand's box above its cards, for a clued card, which is raised. It is no more than
 * that, because with many players, the height limits the size of the cards.
 */
export function getHandBoxTopPadding(cardWidth: number): number {
  return cardWidth * CLUED_RAISE_PER_WIDTH + HAND_BOX_TOP_SPACE;
}

/**
 * The height of the name column, when the clue button is below the name. The column spans the
 * hand's box, with the box's bottom padding as a margin above and below it, so that it can use the
 * space above the cards.
 */
export function getNameColumnRoom(cardWidth: number): number {
  return (
    getHandBoxTopPadding(cardWidth)
    + cardWidth * CARD_HEIGHT_PER_WIDTH
    - HAND_BOX_BOTTOM_PADDING
  );
}

/** The space between a player's name and their cards, when the name is beside them. */
export const NAME_GAP = 16;

/**
 * The most width that the column with each player's name takes, in CSS pixels. Below it, the column
 * is as wide as the widest name. A longer name is drawn smaller. In the wide layout, the column
 * does not give up width when the hands need it, since a name drawn much smaller cannot be read.
 * The cards get smaller instead (see "getWideLayoutRoom").
 */
export const NAME_COLUMN_MAX_WIDTH = {
  WIDE: 150,
  PHONE: 110,
} as const;

/** The width and height of a clue button, in CSS pixels. */
export const CLUE_BUTTON_SIZE = {
  WIDE: 56,
  PHONE: 40,
} as const;

/** The space between a hand and the clue button to the right of it, in CSS pixels. */
export const CLUE_BUTTON_HAND_GAP = 10;

/**
 * The width that a clue button to the right of a hand takes, in CSS pixels. The wide layout keeps
 * this room to the right of the hands (see "getWideLayoutRoom"), so that the buttons do not cover
 * the right column.
 */
export const CLUE_BUTTON_RIGHT_ROOM =
  CLUE_BUTTON_HAND_GAP + CLUE_BUTTON_SIZE.WIDE;

/** The space between a player's name and their clue button in the name column, in CSS pixels. */
const CLUE_BUTTON_NAME_GAP = 8;

/**
 * The height that the clue button takes in the name column, below the name, in the phone layout
 * with the names beside the cards. Every hand keeps it, so that the names line up and do not move
 * when the buttons show.
 */
export const CLUE_BUTTON_COLUMN_HEIGHT =
  CLUE_BUTTON_SIZE.PHONE + CLUE_BUTTON_NAME_GAP;

/**
 * The width that the clue button takes in the name column, to the right of the name, when the cards
 * are too short for it below the name. Every hand keeps it, so that the names line up and do not
 * move when the buttons show.
 */
export const CLUE_BUTTON_COLUMN_WIDTH =
  CLUE_BUTTON_SIZE.PHONE + CLUE_BUTTON_NAME_GAP;

/** The padding inside the play stacks' box, in CSS pixels. */
export const PLAY_STACKS_PADDING = 8;

/** The space between two play stacks side by side, in CSS pixels. */
export const PLAY_STACK_GAP = 6;

/**
 * The space between two play stacks one above the other, in CSS pixels. It holds the edges of the
 * cards under the top card of the stack above (see "card3d.ts").
 */
export const PLAY_STACK_PILE_GAP = 9;

/** The space between the play stacks, the deck, and the tokens, in CSS pixels. */
export const PLAY_AREA_GAP = 8;

/**
 * How far each card under the top of the deck shows below and to the right of the card above it, in
 * CSS pixels.
 */
export const DECK_EDGE_OFFSET = 2;

/**
 * How many card edges show under the top of the deck, by the cards left: the most at the start,
 * fewer as it runs low, and none for the last card. Each entry is the fewest cards for its edges.
 */
export const DECK_EDGES = [
  {
    minCards: 20,
    edges: 3,
  },
  {
    minCards: 8,
    edges: 2,
  },
  {
    minCards: 2,
    edges: 1,
  },
] as const;

/** The most room that the edges under the top of the deck take, below and to the right of it. */
export const DECK_PILE_DEPTH = DECK_EDGES[0].edges * DECK_EDGE_OFFSET;

/**
 * The sizes of the tokens, in pixels. The clue count is the number that players check most, so it
 * is the largest number on the table. In the phone layout, the tokens sit in the row of the play
 * stacks and the deck, so that they show at the top of the screen, and they are smaller.
 */
export const TOKEN_SIZES = {
  WIDE: {
    padding: 8,
    count: 48,
    iconClass: "tw:size-[34px]",
    strike: 28,
    strikeMarkClass: "tw:size-[21px]",
    strikeMark: 17,
  },
  PHONE: {
    padding: 4,
    count: 26,
    iconClass: "tw:size-[18px]",
    strike: 14,
    strikeMarkClass: "tw:size-[11px]",
    strikeMark: 10,
  },
} as const;

/** The gap between the strike boxes, in pixels. */
export const STRIKE_GAP = 4;

/** The width of the tokens in the row of the play stacks in the phone layout. */
export const PHONE_TOKENS_WIDTH =
  2 * TOKEN_SIZES.PHONE.padding
  + MAX_STRIKES * TOKEN_SIZES.PHONE.strike
  + (MAX_STRIKES - 1) * STRIKE_GAP;

/** The padding of the tokens' box in the wide layout, in pixels. */
export const TABLE_TOKENS_PADDING = TOKEN_SIZES.WIDE.padding;

/**
 * The height of the tokens' box in the wide layout, without the turn and the score. It is the sum
 * of the box's classes, which are in pixels, not "rem", so that this sum stays right: 8 pixels of
 * padding above and below, the clue count (48 pixels), a gap of 8 pixels, and the strike boxes (28
 * pixels).
 */
export const TABLE_TOKENS_HEIGHT =
  3 * TABLE_TOKENS_PADDING + TOKEN_SIZES.WIDE.count + TOKEN_SIZES.WIDE.strike;

/**
 * The height of a stat's value outside the phone layout (`tw:leading-[30px]` in
 * "GameProgress.tsx"), in pixels.
 */
export const STAT_VALUE_HEIGHT = 30;

/** The gap between the turn's row and the score's row beside the deck, in pixels. */
export const TABLE_PROGRESS_GAP = 4;

/**
 * The height of the turn and the score beside the deck: two rows, each with a label before a value
 * (see `STAT_VALUE_CLASS` in "GameProgress.tsx"), in pixels, not "rem", so that this sum stays
 * right.
 */
export const TABLE_PROGRESS_HEIGHT = 2 * STAT_VALUE_HEIGHT + TABLE_PROGRESS_GAP;

/** The width of the thin rail of the collapsed chat. */
export const CHAT_RAIL_WIDTH = 56;

/** The height of the bar along the bottom of the screen. */
export const BAR_HEIGHT = 76;
