// The sizes of the cards on the redesigned game screen, from the space that the screen has.

import { CARD_HEIGHT_PER_WIDTH } from "@hanabi-live/client-core/cardArt/constants.ts";
import type { Options, Variant } from "@hanabi-live/game";
import { getCardsPerHand } from "@hanabi-live/game";
import { clamp } from "complete-common";
import { getClueDrawerWidth } from "./clueDrawerSizes.ts";
import {
  CARD_GAP,
  CLUED_RAISE_PER_WIDTH,
  CLUE_BUTTON_RIGHT_ROOM,
  CLUE_TOKEN_REACH_PER_WIDTH,
  DECK_PILE_DEPTH,
  HAND_BOX_BOTTOM_PADDING,
  HAND_BOX_TOP_SPACE,
  NAME_COLUMN_MAX_WIDTH,
  NAME_GAP,
  PHONE_TOKENS_WIDTH,
  PLAY_AREA_GAP,
  PLAY_STACKS_PADDING,
  PLAY_STACK_GAP,
  PLAY_STACK_PILE_GAP,
  TABLE_PROGRESS_HEIGHT,
  TABLE_TOKENS_HEIGHT,
  TABLE_TOKENS_PADDING,
} from "./layoutSizes.ts";

/**
 * The smallest and largest card in a hand, in CSS pixels of width. The largest keeps the cards of a
 * game with few players from growing much larger than those of a five-player game.
 */
const HAND_CARD_WIDTH = {
  MIN: 36,
  MAX: 125,
} as const;

/**
 * In the phone layout, the names go beside the cards if the cards are still at least this wide.
 * Otherwise, the names go above the cards, if that makes the cards larger, or if the names and the
 * smallest cards do not fit beside each other (see "namesFitBesideCards").
 */
export const NAMES_BESIDE_CARDS_MIN_CARD_WIDTH = 90;

/** The smallest and largest card on the play stacks. */
const STACK_CARD_WIDTH = {
  MIN: 30,
  MAX: 132,
} as const;

/**
 * The largest card in the discard pile. Its column has a fixed width, so its cards stay smaller
 * than the play stacks can be.
 */
export const DISCARD_CARD_MAX_WIDTH = 64;

/**
 * The width in a stacked play area that is not cards: its padding, the gaps before the deck and the
 * tokens, and the tokens.
 */
const STACKED_PLAY_AREA_OTHER_WIDTH =
  2 * PLAY_STACKS_PADDING + 2 * PLAY_AREA_GAP + PHONE_TOKENS_WIDTH;

/**
 * The padding on both sides of a hand's box (`tw:px-[16px]` in "Hands.tsx"). It is in pixels, not
 * in "rem", because the site's root font size changes with the width of the window.
 */
const HAND_BOX_HORIZONTAL_PADDING = 32;

/**
 * The space above the hands and the play area, in CSS pixels. When the columns stack, the screen is
 * narrow, so it is smaller.
 */
export const TABLE_TOP_PADDING = {
  WIDE: 24,
  STACKED: 12,
} as const;

/** Returns the space above the hands and the play area (see `TABLE_TOP_PADDING`). */
export function getTableTopPadding(stacked: boolean): number {
  return stacked ? TABLE_TOP_PADDING.STACKED : TABLE_TOP_PADDING.WIDE;
}

/**
 * How far the clue token of a card in a hand reaches above the hand's box, as a fraction of the
 * card's width, before the fixed part of the box's top padding.
 */
const CLUE_TOKEN_OVERHANG_PER_WIDTH =
  CLUE_TOKEN_REACH_PER_WIDTH - CLUED_RAISE_PER_WIDTH;

/**
 * The height of a hand's box with names beside the cards, apart from the cards: its padding, and
 * the room above the cards.
 */
const HAND_ROW_OTHER_HEIGHT = HAND_BOX_BOTTOM_PADDING + HAND_BOX_TOP_SPACE;

/**
 * The height of a hand's box with names beside the cards that grows with the cards, as a fraction
 * of their width: the cards, and the room above them for a raised clued card.
 */
const HAND_ROW_HEIGHT_PER_WIDTH = CARD_HEIGHT_PER_WIDTH + CLUED_RAISE_PER_WIDTH;

/** The least space between a clue token on the top hand and the top of the table. */
const CLUE_TOKEN_TABLE_MARGIN = 8;

/**
 * Returns the space above the hands, inside the table's top padding, for the clue tokens of the top
 * hand. Otherwise, the top of the screen cuts a large token. With the names above the cards, the
 * gap between the name and the cards already has room for the tokens.
 */
export function getHandsTopPadding(
  cardWidth: number,
  namesBesideCards: boolean,
  stacked: boolean,
): number {
  return namesBesideCards
    ? Math.max(
        0,
        cardWidth * CLUE_TOKEN_OVERHANG_PER_WIDTH
          - HAND_BOX_TOP_SPACE
          - getTableTopPadding(stacked)
          + CLUE_TOKEN_TABLE_MARGIN,
      )
    : 0;
}

/**
 * The height of the boxes beside the deck in the wide layout: the box of the tokens, and the box of
 * the turn and the score. They are as tall as the taller of the two.
 */
const WIDE_TOKENS_BOX_HEIGHT = Math.max(
  TABLE_TOKENS_HEIGHT,
  TABLE_PROGRESS_HEIGHT + 2 * TABLE_TOKENS_PADDING,
);

/**
 * The width of the deck's card in the wide layout, where the deck is beside the tokens in the right
 * column. The deck, with the edges under its top card, is as tall as the boxes beside it.
 */
export const WIDE_DECK_CARD_WIDTH =
  (WIDE_TOKENS_BOX_HEIGHT - DECK_PILE_DEPTH) / CARD_HEIGHT_PER_WIDTH;

/**
 * Whether the column of names and a hand of the smallest cards fit in the width of the hands. If
 * not, the hands would be wider than the screen.
 */
export function namesFitBesideCards(
  handsWidth: number,
  cardsPerHand: number,
  nameColumnWidth: number,
): boolean {
  return (
    getHandsWidthForCards(HAND_CARD_WIDTH.MIN, cardsPerHand, nameColumnWidth)
    <= handsWidth
  );
}

/**
 * The width of the wide layout's right column, with the discard pile and the clue log, in CSS
 * pixels. The column is `NORMAL` wide. It gets narrower when the hands need room, and wider when
 * the hands do not use all of theirs. It stays wide enough for the clue menu, which opens over it
 * (see `getWideLayoutRoom`).
 */
const DISCARD_COLUMN_WIDTH = {
  MIN: 240,
  NORMAL: 300,
  MAX: 420,
} as const;

/** The space on each side of the wide layout's table, in CSS pixels. */
const TABLE_SIDE_PADDING = {
  MIN: 20,
  MAX: 28,
} as const;

/** The space between the columns of the wide layout's table, in CSS pixels. */
const TABLE_COLUMN_GAP = {
  MIN: 24,
  MAX: 36,
} as const;

/** The room that the padding and the gaps of the table can give to the hands. */
const TABLE_SPACING_ROOM =
  2 * (TABLE_SIDE_PADDING.MAX - TABLE_SIDE_PADDING.MIN)
  + 2 * (TABLE_COLUMN_GAP.MAX - TABLE_COLUMN_GAP.MIN);

/**
 * Returns the width of the hands with cards `cardWidth` wide and the names beside them in a column
 * `nameColumnWidth` wide.
 */
function getHandsWidthForCards(
  cardWidth: number,
  cardsPerHand: number,
  nameColumnWidth: number,
): number {
  return (
    nameColumnWidth
    + NAME_GAP
    + HAND_BOX_HORIZONTAL_PADDING
    + getFullHandCardsWidth(cardWidth, cardsPerHand)
  );
}

/** The width of the cards of a full hand, with the gaps between them. */
export function getFullHandCardsWidth(
  cardWidth: number,
  cardsPerHand: number,
): number {
  return cardWidth * cardsPerHand + CARD_GAP * (cardsPerHand - 1);
}

/** Returns the width of the column of names beside the cards in the wide layout. */
export function getWideNameColumnWidth(nameWidth: number): number {
  return Math.min(nameWidth, NAME_COLUMN_MAX_WIDTH.WIDE);
}

/** The sizes of the wide layout's parts beside the hands, as `getWideLayoutRoom` sets them. */
export interface WideLayoutRoom {
  readonly discardColumnWidth: number;

  /**
   * The width of the hands' column, with the room for the clue buttons to the right of the hands
   * (see `CLUE_BUTTON_RIGHT_ROOM`). It is no wider than that, so that the table has the width that
   * the hands do not use on its sides, not between its columns.
   */
  readonly handsColumnMaxWidth: number;

  readonly tableSidePadding: number;
  readonly tableColumnGap: number;

  /**
   * Whether the hands are narrower than they can use when everything beside them has given up its
   * room, so that their cards get smaller.
   */
  readonly handsNarrowed: boolean;
}

/**
 * Returns the sizes of the wide layout's parts beside the hands. Each part is as large as it can
 * be, and the right column also takes the width that the hands do not use, up to its maximum. When
 * the width makes the hand cards smaller than their height allows, the parts give up room to the
 * hands, in this order, and only as much as the hands need: the right column, and then the padding
 * and the gaps of the table. The column of names and the room for the clue buttons to the right of
 * the hands (see `CLUE_BUTTON_RIGHT_ROOM`) do not give up room. The room for the buttons is kept
 * even when no button shows, so that the hands do not move when the viewer's turn starts.
 * `rowWidth` is the width of the table's row without the play stacks' column. `nameWidth` is the
 * width of the widest name.
 *
 * The clue menu slides out to the right of a hand, over the right column (see
 * `getClueDrawerWidth`). So the width to the right of the hands (the room for the buttons, the gap,
 * the right column, and the padding) is never less than that, and the hands are no wider than the
 * rest. Then the menu always fits, up to the edge of the table.
 *
 * The right column is never narrower than `tokensRowWidth`, the width that the deck, the tokens,
 * and the game's progress need in one row. Then the row never wraps.
 */
export function getWideLayoutRoom({
  rowWidth,
  handsHeight,
  options,
  variant,
  nameWidth,
  tokensRowWidth,
}: {
  readonly rowWidth: number;
  readonly handsHeight: number;
  readonly options: Options;
  readonly variant: Variant;
  readonly nameWidth: number;
  readonly tokensRowWidth: number;
}): WideLayoutRoom {
  const { numPlayers } = options;
  const cardsPerHand = getCardsPerHand(options);
  const discardColumnNormalWidth = Math.max(
    DISCARD_COLUMN_WIDTH.NORMAL,
    tokensRowWidth,
  );
  const widest: WideLayoutRoom = {
    discardColumnWidth: discardColumnNormalWidth,
    handsColumnMaxWidth:
      getHandsWidthForCards(
        HAND_CARD_WIDTH.MAX,
        cardsPerHand,
        NAME_COLUMN_MAX_WIDTH.WIDE,
      ) + CLUE_BUTTON_RIGHT_ROOM,
    tableSidePadding: TABLE_SIDE_PADDING.MAX,
    tableColumnGap: TABLE_COLUMN_GAP.MAX,
    handsNarrowed: false,
  };
  if (rowWidth <= 0 || handsHeight <= 0) {
    return widest;
  }

  const roomForHands =
    rowWidth
    - discardColumnNormalWidth
    - CLUE_BUTTON_RIGHT_ROOM
    - 2 * TABLE_SIDE_PADDING.MAX
    - 2 * TABLE_COLUMN_GAP.MAX;
  const cardWidth = getHandCardWidthByHeight(
    handsHeight,
    numPlayers,
    cardsPerHand,
  );
  const nameColumnWidth = getWideNameColumnWidth(nameWidth);
  // The hands use no more width than their cards need. Then the cards are as large as the height
  // allows.
  const neededWidth = getHandsWidthForCards(
    cardWidth,
    cardsPerHand,
    nameColumnWidth,
  );
  const handsColumnMaxWidth = Math.ceil(neededWidth + CLUE_BUTTON_RIGHT_ROOM);
  let missing = neededWidth - roomForHands;
  if (missing <= 0) {
    // The right column takes the width that the hands do not use, so that the hands do not have
    // empty space beside them.
    return {
      ...widest,
      handsColumnMaxWidth,
      discardColumnWidth:
        discardColumnNormalWidth
        + clamp(
          Math.floor(roomForHands - neededWidth),
          0,
          Math.max(0, DISCARD_COLUMN_WIDTH.MAX - discardColumnNormalWidth),
        ),
    };
  }

  // When the padding and the gap are at their smallest, the right column still leaves room for the
  // clue menu.
  const discardColumnMinWidth = Math.max(
    DISCARD_COLUMN_WIDTH.MIN,
    getClueDrawerWidth(variant)
      - CLUE_BUTTON_RIGHT_ROOM
      - TABLE_COLUMN_GAP.MIN
      - TABLE_SIDE_PADDING.MIN,
    tokensRowWidth,
  );
  const discardRoom = clamp(
    missing,
    0,
    Math.max(0, discardColumnNormalWidth - discardColumnMinWidth),
  );
  missing -= discardRoom;

  // The padding and the gaps give up room together, each in proportion to its range.
  const spacingShare =
    clamp(missing, 0, TABLE_SPACING_ROOM) / TABLE_SPACING_ROOM;
  missing -= spacingShare * TABLE_SPACING_ROOM;

  return {
    discardColumnWidth: discardColumnNormalWidth - discardRoom,
    handsColumnMaxWidth,
    tableSidePadding:
      TABLE_SIDE_PADDING.MAX
      - spacingShare * (TABLE_SIDE_PADDING.MAX - TABLE_SIDE_PADDING.MIN),
    tableColumnGap:
      TABLE_COLUMN_GAP.MAX
      - spacingShare * (TABLE_COLUMN_GAP.MAX - TABLE_COLUMN_GAP.MIN),
    handsNarrowed: missing > 0,
  };
}

/**
 * Returns the width of the wide layout's hands, from the sizes that `getWideLayoutRoom` returned
 * for `rowWidth`. It is the width that the hands' column gets on the screen, without the room for
 * the clue buttons to the right of the hands. The game screen uses it rather than measuring the
 * column, because a measurement is one render late: while the window resizes, the cards would show
 * at the wrong size for a frame, and then jump to the right one.
 */
export function getWideHandsWidth(
  rowWidth: number,
  room: WideLayoutRoom,
): number {
  const columnWidth = clamp(
    rowWidth
      - room.discardColumnWidth
      - 2 * room.tableSidePadding
      - 2 * room.tableColumnGap,
    0,
    room.handsColumnMaxWidth,
  );
  return Math.max(0, columnWidth - CLUE_BUTTON_RIGHT_ROOM);
}

/**
 * Returns the width of the cards in a hand that fit in `handsWidth`, with the names beside the
 * cards in a column `nameColumnWidth` wide, or above them when it is `undefined`.
 */
function getHandCardWidthByWidth(
  handsWidth: number,
  cardsPerHand: number,
  nameColumnWidth: number | undefined,
): number {
  const widthForCards =
    handsWidth
    - (nameColumnWidth === undefined ? 0 : nameColumnWidth + NAME_GAP)
    - HAND_BOX_HORIZONTAL_PADDING
    - CARD_GAP * (cardsPerHand - 1);
  return widthForCards / cardsPerHand;
}

/**
 * Returns the height of a hand's box with names beside the cards: its padding, the cards, and the
 * room above them for a raised clued card.
 */
function getHandRowHeight(cardWidth: number): number {
  return HAND_ROW_OTHER_HEIGHT + cardWidth * HAND_ROW_HEIGHT_PER_WIDTH;
}

/**
 * Returns the height of the play stacks in the wide layout, which start level with the top of the
 * hands. `stacksRoom` is the height that the stacks' box has for them. When the height of the table
 * limits the hand cards, the stacks end level with the bottom of the last hand. A hand card's width
 * is a whole number of pixels, so those hands end a little above the bottom of their room, and the
 * stacks would end below them. When the hand cards are at their largest, the hands end higher, and
 * the stacks fill their room. This uses the hand cards that the height allows, not their real
 * width, which the width of the stacks changes.
 */
export function getWideStacksHeight(
  stacksRoom: number,
  handsHeight: number,
  numPlayers: number,
  cardsPerHand: number,
): number {
  const cardWidth = getHandCardWidthByHeight(
    handsHeight,
    numPlayers,
    cardsPerHand,
  );
  return cardWidth < HAND_CARD_WIDTH.MAX
    ? numPlayers * getHandRowHeight(cardWidth)
    : stacksRoom;
}

/**
 * Returns the width of the cards in the hands. They fit in `handsHeight`. In the phone layout, that
 * is the height of the table on the screen, so that every hand shows when the page is scrolled to
 * the top. Then the names can be above the cards, in a row `nameRowHeight` tall.
 */
export function getHandCardWidth({
  handsWidth,
  handsHeight,
  numPlayers,
  cardsPerHand,
  nameColumnWidth,
  nameRowHeight,
  stacked,
}: {
  readonly handsWidth: number;
  readonly handsHeight: number;
  readonly numPlayers: number;
  readonly cardsPerHand: number;
  readonly nameColumnWidth: number | undefined;
  readonly nameRowHeight: number;
  readonly stacked: boolean;
}): number {
  const byWidth = getHandCardWidthByWidth(
    handsWidth,
    cardsPerHand,
    nameColumnWidth,
  );
  // The padding above the cards grows with them (see "getHandBoxTopPadding"), and so does the space
  // above the hands (see "getHandsTopPadding").
  let byHeight: number;
  if (nameColumnWidth === undefined) {
    // The name's row is above the cards, with a gap for the clue tokens (see "Hands.tsx").
    byHeight =
      (handsHeight / numPlayers - HAND_ROW_OTHER_HEIGHT - nameRowHeight)
      / (HAND_ROW_HEIGHT_PER_WIDTH + CLUE_TOKEN_REACH_PER_WIDTH);
  } else {
    const byRowHeight =
      (handsHeight / numPlayers - HAND_ROW_OTHER_HEIGHT)
      / HAND_ROW_HEIGHT_PER_WIDTH;
    const byTopPadding =
      (handsHeight
        - numPlayers * HAND_ROW_OTHER_HEIGHT
        + HAND_BOX_TOP_SPACE
        + getTableTopPadding(stacked)
        - CLUE_TOKEN_TABLE_MARGIN)
      / (numPlayers * HAND_ROW_HEIGHT_PER_WIDTH
        + CLUE_TOKEN_OVERHANG_PER_WIDTH);
    byHeight = Math.min(byRowHeight, byTopPadding);
  }
  return clamp(
    Math.floor(Math.min(byWidth, byHeight)),
    HAND_CARD_WIDTH.MIN,
    HAND_CARD_WIDTH.MAX,
  );
}

/**
 * Returns the width of the hand cards that the height allows in the wide layout, with the names
 * beside the cards.
 */
export function getHandCardWidthByHeight(
  handsHeight: number,
  numPlayers: number,
  cardsPerHand: number,
): number {
  return getHandCardWidth({
    handsWidth: Infinity,
    handsHeight,
    numPlayers,
    cardsPerHand,
    nameColumnWidth: 0,
    nameRowHeight: 0,
    stacked: false,
  });
}

/**
 * Returns the width of the cards on the play stacks and in the discard pile, before the discard
 * pile's limit. The play stacks are one column of cards `stacksHeight` tall (see
 * `getWideStacksHeight`), or one row with the deck when the columns stack. The width is not rounded
 * to whole pixels. Otherwise, as the hands' top padding shrinks, the stacks would jump when the
 * cards grow by a pixel.
 */
export function getTableCardWidth(
  playAreaWidth: number,
  stacksHeight: number,
  numSuits: number,
  stacked: boolean,
): number {
  const width = stacked
    ? (playAreaWidth
        - STACKED_PLAY_AREA_OTHER_WIDTH
        - PLAY_STACK_GAP * (numSuits - 1))
      / (numSuits + 1)
    : (stacksHeight - PLAY_STACK_PILE_GAP * (numSuits - 1))
      / (numSuits * CARD_HEIGHT_PER_WIDTH);
  return clamp(width, STACK_CARD_WIDTH.MIN, STACK_CARD_WIDTH.MAX);
}
