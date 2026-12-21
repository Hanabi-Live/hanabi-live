// The measurements that lay out the table of the redesigned game screen: where the bar is, where
// the clue menu of the lowest hand opens, and how wide the cards are.

import { getPixels, measure } from "@hanabi-live/client-core/screenScale.ts";
import type { Options, Variant } from "@hanabi-live/game";
import { getCardsPerHand } from "@hanabi-live/game";
import type { RefObject } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import * as gameChat from "../chat.ts";
import {
  getHandCardWidth,
  getHandsTopPadding,
  getTableCardWidth,
  getWideHandsWidth,
  getWideLayoutRoom,
  getWideStacksHeight,
  NAMES_BESIDE_CARDS_MIN_CARD_WIDTH,
  namesFitBesideCards,
  TABLE_TOP_PADDING,
} from "./cardSizes.ts";
import { clueDrawerFitsBelow, getClueDrawerWidth } from "./clueDrawerSizes.ts";
import {
  BAR_HEIGHT,
  CHAT_RAIL_WIDTH,
  CLUE_BUTTON_COLUMN_WIDTH,
  getNameColumnRoom,
  NAME_COLUMN_MAX_WIDTH,
  PLAY_STACKS_PADDING,
} from "./layoutSizes.ts";

/** The space between the play stacks, the hands, and the discard pile in the phone layout. */
export const PHONE_TABLE_GAP = 16;

/**
 * The bar moves into the panel of the right column when the hand cards would be narrower than this
 * with the bar (see `useSidePanel`). It is the width that the check finds for a five-player game on
 * a window that is 1920px wide and at least 900px tall, so that such a window keeps the bar.
 */
const PANEL_CARD_WIDTH = 82;

/**
 * The width of the screen, in its own CSS pixels (see "screenScale.ts"), from which the bar along
 * the bottom has room for one row in every game: the widest bar is a shared replay that we lead,
 * with the "Play again" button, and the longest names (see `VARIANT_NAME_MAX_WIDTH` in
 * "StatusStrip.tsx"). The bar spans the whole screen, below the chat. On a narrower screen, the bar
 * is a panel in the right column, so that it never needs a second row. A full-screen 16:9 window is
 * 1600px wide in these pixels, so it keeps the bar along the bottom.
 */
const BAR_ONE_ROW_WIDTH = 1600;

/** The measured width and height of an element. */
interface Size {
  readonly width: number;
  readonly height: number;
}

/**
 * The width that the deck, the tokens, and the game's progress need in one row, in the wide layout.
 * The right column is never narrower (see `getWideLayoutRoom`).
 */
export function useTokensRowWidth(
  tokensRowElement: HTMLElement | null,
): number {
  const [tokensRowWidth, setTokensRowWidth] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- It measures the layout after every render, and sets the state only when it changes.
  useLayoutEffect(() => {
    if (tokensRowElement !== null) {
      setTokensRowWidth(getRowContentWidth(tokensRowElement));
    }
  });
  return tokensRowWidth;
}

/** Whether the wide layout's bar is a panel in the right column, not along the bottom. */
export function useSidePanel({
  rootRef,
  narrowWindow,
  tableElement,
  playAreaElement,
  handsElement,
  gameOptions,
  variant,
  nameWidth,
  nameHeight,
  tokensRowWidth,
  chatBeside,
  railShown,
}: {
  readonly rootRef: RefObject<HTMLDivElement | null>;
  readonly narrowWindow: boolean;
  readonly tableElement: HTMLElement | null;
  readonly playAreaElement: HTMLElement | null;
  readonly handsElement: HTMLElement | null;
  /** The options of the game, once it has loaded. */
  readonly gameOptions: Options | undefined;
  readonly variant: Variant;
  readonly nameWidth: number;
  readonly nameHeight: number;
  readonly tokensRowWidth: number;
  /** Whether the chat is open beside the table. */
  readonly chatBeside: boolean;
  /** Whether the rail of the collapsed chat shows. */
  readonly railShown: boolean;
}): boolean {
  const [sidePanel, setSidePanel] = useState(false);
  // In the wide layout, the bar is along the bottom of the screen in one row while the screen is at
  // least `BAR_ONE_ROW_WIDTH` wide and the cards keep a width of at least `PANEL_CARD_WIDTH`.
  // Otherwise, it moves to a panel at the bottom of the right column, so that the hands get the
  // whole height of the screen, but only when that makes the cards wider. So the bar along the
  // bottom never needs a second row. Only the size of the window, the players, and the chat decide
  // where the bar is, not what the bar holds. So the bar does not move when a replay starts, a
  // hypothetical starts, or the game ends. In the panel, the panel and the clue log share one box
  // with tabs when the column is short (see "StatusStrip.tsx").
  /** The width of the screen at the last render, to tell when the window gets narrower. */
  const screenWidth = useRef<number | undefined>(undefined);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- It measures the layout after every render, and sets the state only when it changes.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const previousScreenWidth = screenWidth.current;
    screenWidth.current = root?.clientWidth;
    if (
      narrowWindow
      || root === null
      || tableElement === null
      || playAreaElement === null
      || handsElement === null
      || gameOptions === undefined
    ) {
      return;
    }

    const { numPlayers } = gameOptions;
    const cardsPerHand = getCardsPerHand(gameOptions);
    function getRoom(rowWidth: number, handsHeight: number) {
      return getWideLayoutRoom({
        rowWidth,
        handsHeight,
        numPlayers,
        cardsPerHand,
        nameWidth,
        clueDrawerWidth: getClueDrawerWidth(variant),
        tokensRowWidth,
      });
    }

    // The elements are measured now, because the wide layout might have just started, before their
    // sizes were observed.
    const rowWidth = tableElement.clientWidth - playAreaElement.clientWidth;
    const handsHeight = handsElement.clientHeight;
    // When the window gets narrower, the chat beside the table collapses before the hands get
    // smaller. The screen's scale does not count, since the layout does not change with it. A
    // player who opens the chat again keeps it open until the window gets narrower again.
    if (
      chatBeside
      && previousScreenWidth !== undefined
      && root.clientWidth < previousScreenWidth
      && getRoom(rowWidth, handsHeight).handsNarrowed
    ) {
      gameChat.hide();
      return;
    }

    // The panel gives the table the height of the bar. It also hides the rail of the collapsed
    // chat, which gives the table its width. The play stacks get taller with the table, and their
    // cards get wider, so they take width from the hands. When the width limits the hand cards, the
    // panel can thus make them smaller.
    const stacksRoom =
      playAreaElement.clientHeight
      - getPixels(getComputedStyle(playAreaElement).paddingTop)
      - 2 * PLAY_STACKS_PADDING;
    function getStackCardWidth(heightChange: number) {
      return getTableCardWidth(
        0,
        getWideStacksHeight(
          stacksRoom + heightChange,
          handsHeight + heightChange,
          numPlayers,
          cardsPerHand,
        ),
        variant.suits.length,
        false,
      );
    }

    function getRailWidth(inPanel: boolean) {
      return railShown && !inPanel ? CHAT_RAIL_WIDTH : 0;
    }

    /** The width of the hand cards with the bar along the bottom, or in the panel. */
    function getCardWidth(inPanel: boolean) {
      const heightChange =
        (inPanel ? BAR_HEIGHT : 0) - (sidePanel ? BAR_HEIGHT : 0);
      const height = handsHeight + heightChange;
      const width =
        rowWidth
        + getRailWidth(sidePanel)
        - getRailWidth(inPanel)
        - (getStackCardWidth(heightChange) - getStackCardWidth(0));
      return getHandCardWidth({
        handsWidth: getWideHandsWidth(width, getRoom(width, height)),
        handsHeight: height,
        numPlayers,
        cardsPerHand,
        nameColumnWidth: Math.min(nameWidth, NAME_COLUMN_MAX_WIDTH.WIDE),
        nameRowHeight: nameHeight,
        stacked: false,
      });
    }
    // The bar moves only when the panel gives the hand cards more width. In a tie, the bar stays
    // where it is, so that it does not move back and forth.
    const barCardWidth = getCardWidth(false);
    const panelCardWidth = getCardWidth(true);
    setSidePanel(
      root.clientWidth < BAR_ONE_ROW_WIDTH
        || (barCardWidth < PANEL_CARD_WIDTH
          && (sidePanel
            ? panelCardWidth >= barCardWidth
            : panelCardWidth > barCardWidth)),
    );
  });
  return sidePanel;
}

/**
 * In the wide layout of a 2-player game, the clue menu of the lowest hand opens below it when the
 * table has room for it there. Then it covers nothing. The hand's clue button goes below it too.
 * The box of the hands reaches to the bottom of the table. With more players, the button stays to
 * the right of every hand, so that all of the hands look the same.
 */
export function useClueBelowLowestHand(
  handsElement: HTMLElement | null,
  stacked: boolean,
  numPlayers: number | undefined,
  variant: Variant,
): boolean {
  const [clueBelowLowestHand, setClueBelowLowestHand] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- It measures the layout after every render, and sets the state only when it changes.
  useLayoutEffect(() => {
    const lowestHand =
      handsElement === null
        ? undefined
        : [...handsElement.querySelectorAll("[data-hand]")].at(-1);
    setClueBelowLowestHand(
      !stacked
        && numPlayers === 2
        && handsElement !== null
        && lowestHand !== undefined
        && clueDrawerFitsBelow(
          measure(lowestHand),
          measure(handsElement).bottom,
          variant,
        ),
    );
  });
  return clueBelowLowestHand;
}

/** The widths and paddings of the table, from the measured sizes of its parts. */
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export function getTableLayout({
  tableSize,
  playAreaSize,
  handsSize,
  options,
  variant,
  nameWidth,
  nameHeight,
  nameStackHeight,
  tokensRowWidth,
  stacked,
}: {
  readonly tableSize: Size;
  readonly playAreaSize: Size;
  readonly handsSize: Size;
  readonly options: Options;
  readonly variant: Variant;
  readonly nameWidth: number;
  readonly nameHeight: number;
  readonly nameStackHeight: number;
  readonly tokensRowWidth: number;
  /** Whether this is the phone layout. */
  readonly stacked: boolean;
}) {
  // The parts of the wide layout beside the hands give up room only when the hands need it.
  const rowWidth = tableSize.width - playAreaSize.width;
  const { numPlayers } = options;
  const cardsPerHand = getCardsPerHand(options);
  const wideRoom = getWideLayoutRoom({
    rowWidth,
    handsHeight: handsSize.height,
    numPlayers,
    cardsPerHand,
    nameWidth,
    clueDrawerWidth: getClueDrawerWidth(variant),
    tokensRowWidth,
  });
  const phoneNameWidth = Math.min(nameWidth, NAME_COLUMN_MAX_WIDTH.PHONE);
  let nameColumnWidth: number | undefined = stacked
    ? phoneNameWidth
    : Math.min(nameWidth, NAME_COLUMN_MAX_WIDTH.WIDE);
  // In the phone layout, the page scrolls. The play stacks are at the top, and the hands fit in the
  // rest of the height of the table on the screen, with the same space below them as above the
  // stacks.
  const phoneTableHeight = tableSize.height - 2 * TABLE_TOP_PADDING.STACKED;
  const handsHeight = stacked
    ? phoneTableHeight - playAreaSize.height - PHONE_TABLE_GAP
    : handsSize.height;
  const handsWidth = stacked
    ? handsSize.width
    : getWideHandsWidth(rowWidth, wideRoom);
  function getHandCardWidthFor(
    columnWidth: number | undefined,
    height = handsHeight,
  ) {
    return getHandCardWidth({
      handsWidth,
      handsHeight: height,
      numPlayers,
      cardsPerHand,
      nameColumnWidth: columnWidth,
      nameRowHeight: nameHeight,
      stacked,
    });
  }
  let handCardWidth = getHandCardWidthFor(nameColumnWidth);
  // In the phone layout with the names beside the cards, the clue button goes below the name, so
  // that the cards get the width that it would take. When the hand's box is too short for that name
  // column (see `getNameColumnRoom`), the hands would be taller than the room for them. Then, the
  // button goes to the right of the name.
  const clueButtonBesideName =
    stacked && nameStackHeight > getNameColumnRoom(handCardWidth);
  if (clueButtonBesideName) {
    nameColumnWidth = phoneNameWidth + CLUE_BUTTON_COLUMN_WIDTH;
    handCardWidth = getHandCardWidthFor(nameColumnWidth);
  }
  // In the phone layout, the cards on the table are no wider than the hand cards would be without
  // the play stacks above them. This keeps the stacks short, so that more hands fit below them.
  // (The hands without the stacks are used, since the size of the stacks changes the room for the
  // hands.)
  const phoneTableCardMaxWidth = stacked
    ? Math.max(
        getHandCardWidthFor(nameColumnWidth, phoneTableHeight),
        getHandCardWidthFor(undefined, phoneTableHeight),
      )
    : undefined;
  if (stacked && handCardWidth < NAMES_BESIDE_CARDS_MIN_CARD_WIDTH) {
    const widthWithNamesAbove = getHandCardWidthFor(undefined);
    if (
      widthWithNamesAbove > handCardWidth
      || !namesFitBesideCards(handsWidth, cardsPerHand, nameColumnWidth)
    ) {
      nameColumnWidth = undefined;
      handCardWidth = widthWithNamesAbove;
    }
  }
  const handsTopPadding = getHandsTopPadding(
    handCardWidth,
    nameColumnWidth !== undefined,
    stacked,
  );
  // Beside the hands, the play area and the discard pile start as low as the hands do, so that the
  // tops of the columns line up.
  const columnTopPadding = stacked ? 0 : handsTopPadding;
  const stacksHeight = getWideStacksHeight(
    playAreaSize.height - columnTopPadding - 2 * PLAY_STACKS_PADDING,
    handsHeight,
    numPlayers,
    cardsPerHand,
  );
  const tableCardWidth = Math.min(
    getTableCardWidth(
      playAreaSize.width,
      stacksHeight,
      variant.suits.length,
      stacked,
    ),
    phoneTableCardMaxWidth ?? Infinity,
  );

  return {
    wideRoom,
    phoneNameWidth,
    nameColumnWidth,
    handCardWidth,
    clueButtonBesideName,
    handsTopPadding,
    columnTopPadding,
    tableCardWidth,
  };
}

/**
 * Returns the width that a row of boxes needs. A box that grows to fill the row centers its
 * content, so it needs only the width of its content and its padding. The result does not depend on
 * how wide the row is now.
 */
function getRowContentWidth(row: HTMLElement): number {
  let width = 0;
  for (const box of row.children) {
    if (!(box instanceof HTMLElement)) {
      continue;
    }
    const style = getComputedStyle(box);
    if (Number(style.flexGrow) === 0) {
      width += box.offsetWidth;
      continue;
    }
    let contentWidth = 0;
    for (const child of box.children) {
      if (child instanceof HTMLElement) {
        contentWidth = Math.max(contentWidth, child.offsetWidth);
      }
    }
    width +=
      contentWidth
      + getPixels(style.paddingLeft)
      + getPixels(style.paddingRight);
  }
  const gap = getPixels(getComputedStyle(row).columnGap);
  return Math.ceil(width + gap * Math.max(0, row.children.length - 1));
}
