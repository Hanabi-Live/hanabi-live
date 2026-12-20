// The possibilities on a card's face, and the bubble of the cards that a card can still be.

import {
  CARD_CORNER_PER_WIDTH,
  CARD_HEIGHT_PER_WIDTH,
} from "@hanabi-live/client-core/cardArt/constants.ts";
import { Pip } from "@hanabi-live/client-core/cardArt/Pip.tsx";
import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import { getScreenScale } from "@hanabi-live/client-core/screenScale.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import {
  ARROW_SIZE_IN_PIXELS,
  CLOSE_DURATION_IN_MILLISECONDS,
  OPEN_DURATION_IN_MILLISECONDS,
  SLIDE_IN_PIXELS,
} from "@hanabi-live/client-core/Tooltip.ts";
import { getVisibleEdge } from "@hanabi-live/client-core/visibleEdge.ts";
import type { Rank, SuitIndex, Variant } from "@hanabi-live/game";
import { START_CARD_RANK } from "@hanabi-live/game";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BADGE_SIZE_PER_WIDTH,
  CORNER_INSET_PER_WIDTH,
  getFaceColors,
  getRankLabel,
} from "./cardFace.ts";
import { fadeOutCopy } from "./motion.ts";
import { getSuitDisplayOrder } from "./suitOrder.ts";
import type {
  CardPipsView,
  PossibleCardsView,
  RankPipView,
  RuledOutBy,
  SuitPipView,
} from "./tableView.ts";

/**
 * The space that the possibilities fill on a card, in fractions of the card's width. They start
 * below the rank in the corner when it shows.
 */
const POSSIBILITIES = {
  inset: 0.07,
  topWithRank: 0.52,
  topWithoutRank: 0.1,
  gap: 0.05,
  /** The most that a suit pip or a rank chip takes, so that two or three are not huge. */
  maxPip: 0.4,
  maxChip: 0.21,
  /**
   * The space between the edge of the card and the rank chips. It is smaller than `inset`, so that
   * the chips take more of the card's width.
   */
  rankInset: 0.035,
  /** The gap between rank chips. */
  chipGap: 0.015,
  /**
   * The most rows of suits. The top of the card stays free for the sticky note of a note, and the
   * suits sit where they do on a card that shows its rank, so that they stay in place when a rank
   * clue arrives.
   */
  maxSuitRows: 2,
} as const;

/**
 * The size of the ring around a suit's pip that a clue touched, per the pip's cell. A suit that no
 * clue touched has only its pip, with no chip behind it, so that the card looks clean.
 */
const SUIT_CHIP_PER_CELL = 0.92;

/** The size of a suit's pip, per its cell. The pip fills most of its ring. */
const SUIT_PIP_PER_CELL = 0.9;

/** The height of a rank chip, per its width. */
const RANK_CHIP_HEIGHT_PER_WIDTH = 1.1;

/** The size of the number on a rank chip, per the chip's width. */
const RANK_CHIP_FONT_PER_WIDTH = 1.15;

/**
 * The width of the dark outline around the number of a rank, per the chip's width. Half of it
 * shows, because the white fill covers the inner half.
 */
const RANK_OUTLINE_PER_CHIP_WIDTH = 0.2;

/** The thinnest outline around the number of a rank, in CSS pixels. */
const MIN_RANK_OUTLINE = 2;

/** The shadow under the number of a rank, so that it stands out on the face of an unknown card. */
const RANK_SHADOW = "drop-shadow(0 1px 1px rgb(0 0 0 / 50%))";

/**
 * How opaque a suit or a rank that the card cannot be is, and a card in the bubble of possible
 * cards that the card cannot be.
 */
const RULED_OUT_OPACITY = 0.2;

/**
 * The width of the ring in the clue color around a suit or a rank that a clue touched, per the
 * width of a card. It is never thinner than a pixel.
 */
const POSITIVE_RING_PER_WIDTH = 0.022;

/** The ring of a suit or a rank that a clue touched, in the color of a clued card's border. */
function getPositiveRing(width: number): string {
  return `0 0 0 ${Math.max(1, width * POSITIVE_RING_PER_WIDTH)}px var(--clue-border)`;
}

/**
 * The widths of the slash over a suit or a rank that seen cards rule out, in its drawing's units
 * (the drawing is 100 wide). A wider white line under the dark one keeps the slash visible on the
 * dark outline of a pip. A rank's slash is twice as thick, so that it does not get lost in the
 * thick strokes of the number.
 */
const SEEN_SLASH = {
  suit: {
    line: 12,
    halo: 24,
  },
  rank: {
    line: 24,
    halo: 36,
  },
} as const;

/**
 * How a suit or a rank looks when the card cannot be it, though the clues allow it. It stays in its
 * place, so that the others do not move when the holder learns more.
 */
function getRuledOutOpacity(by: RuledOutBy | undefined): number {
  // A suit or a rank that the seen cards rule out also has a slash, which does not fade (see
  // `SeenSlash`). The note is only the holder's own guess, so its suits and ranks only fade.
  return by === undefined ? 1 : RULED_OUT_OPACITY;
}

/**
 * The slash over a suit or a rank when the holder sees every copy of the cards that it would make,
 * and over such a card in the bubble of possible cards. It is `size` wide and tall.
 */
function SeenSlash({
  by,
  kind,
  size,
}: {
  readonly by: RuledOutBy | undefined;
  readonly kind: keyof typeof SEEN_SLASH;
  readonly size: number;
}): React.JSX.Element | undefined {
  if (by !== "seen") {
    return undefined;
  }

  const { line, halo } = SEEN_SLASH[kind];
  return (
    <svg
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute"
      height={size}
      viewBox="0 0 100 100"
      width={size}
    >
      <path
        className="tw:stroke-white"
        d="M 15 85 L 85 15"
        strokeLinecap="round"
        strokeWidth={halo}
      />
      <path
        className="tw:stroke-card-ink"
        d="M 15 85 L 85 15"
        strokeLinecap="round"
        strokeWidth={line}
      />
    </svg>
  );
}

/** A suit that a card can be: its pip, in a square cell. */
function SuitChip({
  variant,
  pip,
  cell,
  width,
}: {
  readonly variant: Variant;
  readonly pip: SuitPipView;
  readonly cell: number;
  /** The width of the card. */
  readonly width: number;
}): React.JSX.Element | undefined {
  const suit = variant.suits[pip.suitIndex];
  if (suit === undefined) {
    return undefined;
  }

  const chip = cell * SUIT_CHIP_PER_CELL;
  return (
    <span
      className="tw:relative tw:flex tw:shrink-0 tw:items-center tw:justify-center"
      data-ruled-out-by={pip.ruledOutBy}
      style={{
        width: cell,
        height: cell,
      }}
    >
      <span
        className="tw:flex tw:items-center tw:justify-center tw:rounded-full"
        style={{
          width: chip,
          height: chip,
          opacity: getRuledOutOpacity(pip.ruledOutBy),
          boxShadow: pip.positive ? getPositiveRing(width) : undefined,
        }}
      >
        {/* With the border and the shadow of the pips on a card's face, so that light suits, such
            as yellow and white, stand out on the gray face of an unknown card. */}
        <Pip
          shadow
          size={cell * SUIT_PIP_PER_CELL}
          suit={suit}
          variant={variant}
        />
      </span>
      <SeenSlash by={pip.ruledOutBy} kind="suit" size={chip} />
    </span>
  );
}

/**
 * A rank that a card can be: a white number with a dark outline and a shadow, like the suits' pips,
 * with no chip behind it.
 */
function RankChip({
  pip,
  chipWidth,
  width,
}: {
  readonly pip: RankPipView;
  readonly chipWidth: number;
  /** The width of the card. */
  readonly width: number;
}): React.JSX.Element {
  return (
    <span
      className="tw:relative tw:flex tw:shrink-0 tw:items-center tw:justify-center"
      data-ruled-out-by={pip.ruledOutBy}
      style={{
        width: chipWidth,
        height: chipWidth * RANK_CHIP_HEIGHT_PER_WIDTH,
      }}
    >
      <span
        className="tw:flex tw:size-full tw:items-center tw:justify-center tw:font-black tw:leading-none tw:text-white tw:[paint-order:stroke]"
        style={{
          fontSize: chipWidth * RANK_CHIP_FONT_PER_WIDTH,
          WebkitTextStroke: `${Math.max(MIN_RANK_OUTLINE, chipWidth * RANK_OUTLINE_PER_CHIP_WIDTH)}px var(--card-ink)`,
          filter: RANK_SHADOW,
          borderRadius: chipWidth * 0.25,
          opacity: getRuledOutOpacity(pip.ruledOutBy),
          boxShadow: pip.positive ? getPositiveRing(width) : undefined,
        }}
      >
        {getRankLabel(pip.rank)}
      </span>
      <SeenSlash by={pip.ruledOutBy} kind="rank" size={chipWidth} />
    </span>
  );
}

/**
 * What the holder of a card knows about it: the suits and ranks that it can still be. They fill the
 * card, so that they are easy to read at a glance. Each suit is its pip, and each rank is a white
 * number with a dark outline. A suit or a rank that the card cannot be has a mark that says what
 * ruled it out (see `getRuledOutOpacity`), and one that a clue touched has a ring in the clue
 * color. The card shows the exact cards that it can be in a bubble (see `PossibleCardsBubble`).
 *
 * Each suit and each rank of the variant has a fixed place, so that the others do not move when the
 * holder learns that the card is not one of them. Its place stays empty.
 */
export function Possibilities({
  variant,
  width,
  pips,
  rankShown,
  badgeShown,
}: {
  readonly variant: Variant;
  readonly width: number;
  readonly pips: CardPipsView;
  /** Whether the card shows its rank in the corner, so that the possibilities go below it. */
  readonly rankShown: boolean;
  /**
   * Whether a badge, an arrow, or an Uno reverse sign is in a bottom corner, so that the
   * possibilities go above it.
   */
  readonly badgeShown: boolean;
}): React.JSX.Element {
  const {
    inset,
    topWithRank,
    topWithoutRank,
    gap,
    maxPip,
    maxChip,
    rankInset,
    chipGap,
    maxSuitRows,
  } = POSSIBILITIES;
  const innerWidth = width * (1 - 2 * inset);
  const top = width * (rankShown ? topWithRank : topWithoutRank);
  const bottom =
    width
    * (badgeShown
      ? CORNER_INSET_PER_WIDTH + BADGE_SIZE_PER_WIDTH + gap
      : inset);

  const { suits, ranks } = pips;
  const suitSlots = getSuitDisplayOrder(variant).map((i) =>
    suits.find((pip) => pip.suitIndex === i),
  );
  const rankSlots = rankColumns(variant).map((rank) => ({
    rank,
    pip: ranks.find((pip) => pip.rank === rank),
  }));
  const chipSize = Math.min(
    width * maxChip,
    (width * (1 - 2 * rankInset) - (rankSlots.length - 1) * width * chipGap)
      / Math.max(rankSlots.length, 1),
  );

  // The suits take the rest of the card's height, in at most two rows. They go in as many columns
  // as make the pips the largest, such as three columns of two for six suits.
  const rankRowHeight =
    ranks.length > 0 ? chipSize * RANK_CHIP_HEIGHT_PER_WIDTH + width * gap : 0;
  const suitsHeight =
    width * CARD_HEIGHT_PER_WIDTH - top - bottom - rankRowHeight;
  const suitCount = Math.max(suitSlots.length, 1);
  let suitColumns = 1;
  let pipCell = 0;
  for (let columns = 1; columns <= suitCount; columns++) {
    const rows = Math.ceil(suitCount / columns);
    if (rows > maxSuitRows) {
      continue;
    }
    const cell = Math.min(
      innerWidth / columns,
      suitsHeight / rows,
      width * maxPip,
    );
    if (cell <= pipCell) {
      continue;
    }

    pipCell = cell;
    suitColumns = columns;
  }
  const suitRows = Array.from(
    { length: Math.ceil(suitSlots.length / suitColumns) },
    (_row, rowIndex) =>
      suitSlots
        .slice(rowIndex * suitColumns, (rowIndex + 1) * suitColumns)
        .map((pip, i) => ({
          pip,
          slot: rowIndex * suitColumns + i,
        })),
  );

  return (
    <div
      // The possibilities sit at the bottom, below the suit in the middle of the card when it
      // shows.
      className="tw:absolute tw:flex tw:flex-col tw:items-center tw:justify-end"
      style={{
        left: width * inset,
        right: width * inset,
        top,
        bottom,
        gap: width * gap,
      }}
    >
      {suits.length > 0 && (
        // Each row is its own element, rather than one row that wraps. The browser rounds the
        // widths of the row and its pips, so a row exactly as wide as its pips could wrap one pip
        // early and make a third row. A short last row is centered under the others.
        <div className="tw:flex tw:flex-col tw:items-center">
          {suitRows.map((row, rowIndex) => (
            <div className="tw:flex" data-suit-row key={rowIndex}>
              {row.map(({ pip, slot }) =>
                pip === undefined ? (
                  <span
                    className="tw:shrink-0"
                    key={slot}
                    style={{
                      width: pipCell,
                      height: pipCell,
                    }}
                  />
                ) : (
                  <SuitChip
                    cell={pipCell}
                    key={pip.suitIndex}
                    pip={pip}
                    variant={variant}
                    width={width}
                  />
                ),
              )}
            </div>
          ))}
        </div>
      )}
      {ranks.length > 0 && (
        // The row is centered, so that it reaches past the suits' inset on both sides.
        <div className="tw:flex" style={{ gap: width * chipGap }}>
          {rankSlots.map(({ rank, pip }) =>
            pip === undefined ? (
              <span
                className="tw:shrink-0"
                key={rank}
                style={{
                  width: chipSize,
                  height: chipSize * RANK_CHIP_HEIGHT_PER_WIDTH,
                }}
              />
            ) : (
              <RankChip
                chipWidth={chipSize}
                key={pip.rank}
                pip={pip}
                width={width}
              />
            ),
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The sizes in the bubble of possible cards, as fractions of the width of the card that it is for.
 */
const POSSIBLE_CARDS = {
  /** A small card in the bubble. */
  cardWidth: 0.3,
  cardHeight: 0.4,
  /** The rank on a small card. */
  font: 0.27,
  /** The cell of a suit's pip at the start of a row. */
  pip: 0.36,
  /** The space between small cards. */
  gap: 0.05,
  padding: 0.12,
  /**
   * The width of the icon in the corner of a card that the card cannot be. The two cards are
   * narrower than the note, since they are taller than they are wide.
   */
  removedIcon: {
    seen: 0.09,
    note: 0.1,
  },
} as const;

/**
 * The pointer that points from the bubble of possible cards at the card, in the window's pixels. It
 * is the same size as the arrow of a tooltip, such as a card's note, at every card size.
 */
const POSSIBLE_CARDS_POINTER = {
  width: 2 * ARROW_SIZE_IN_PIXELS,
  height: ARROW_SIZE_IN_PIXELS,
} as const;

/** The outline of the bubble of possible cards and of its pointer, in pixels. */
const POSSIBLE_CARDS_OUTLINE = 1;

/**
 * The shadow of the bubble of possible cards and of its pointer: a tight shadow that marks the
 * edge, and a wide one that lifts the bubble off the table.
 */
const POSSIBLE_CARDS_SHADOW =
  "drop-shadow(0 2px 3px rgb(0 0 0 / 55%)) drop-shadow(0 10px 24px rgb(0 0 0 / 60%))";

/** The color of the outline of the bubble of possible cards and of its pointer. */
const POSSIBLE_CARDS_OUTLINE_COLOR = "rgb(0 0 0 / 45%)";

/**
 * How far the pointer reaches into the bubble, past the bubble's outline, in pixels. It covers the
 * outline where the two shapes meet, so that one outline goes around both. It reaches further than
 * the outline, since the scale of the screen can round the outline to the next pixel.
 */
const POSSIBLE_CARDS_POINTER_OVERLAP = 2;

/** The least space between the bubble of possible cards and the edge of the window, in pixels. */
const POSSIBLE_CARDS_WINDOW_MARGIN = 8;

/**
 * The least width of the card that the bubble of possible cards is sized for, in the window's
 * pixels. With small cards, as in the phone layout, the bubble is still easy to read.
 */
const POSSIBLE_CARDS_MIN_UNIT = 90;

/** A small card in the bubble of possible cards: a card face of the suit's color with the rank. */
function PossibleCard({
  variant,
  colorblindMode,
  suitIndex,
  rank,
  unit,
}: {
  readonly variant: Variant;
  readonly colorblindMode: boolean;
  readonly suitIndex: SuitIndex;
  readonly rank: Rank;
  /** The width of the card that the bubble is for, in the window's pixels. */
  readonly unit: number;
}): React.JSX.Element {
  const suit = variant.suits[suitIndex];
  const faceColors = getFaceColors(variant, suit, rank, colorblindMode);
  const width = unit * POSSIBLE_CARDS.cardWidth;
  return (
    <span
      className={`tw:flex tw:items-center tw:justify-center tw:font-extrabold tw:leading-none tw:ring-1 tw:ring-black/45 ${faceColors.className}`}
      data-possible-card
      style={{
        width,
        height: unit * POSSIBLE_CARDS.cardHeight,
        background: faceColors.background,
        color: faceColors.ink,
        fontSize: unit * POSSIBLE_CARDS.font,
        borderRadius: width * CARD_CORNER_PER_WIDTH * 2,
      }}
    >
      {getRankLabel(rank)}
    </span>
  );
}

/**
 * A card that the clues allow, but that the card cannot be: a faded small card with an icon in its
 * corner that says what ruled it out. It also has a slash when the holder sees every copy of it, as
 * a suit or a rank on the card does.
 */
function RemovedCard({
  by,
  unit,
  ...cardProps
}: {
  readonly by: "seen" | "note";
  readonly variant: Variant;
  readonly colorblindMode: boolean;
  readonly suitIndex: SuitIndex;
  readonly rank: Rank;
  readonly unit: number;
}): React.JSX.Element {
  const icon = unit * POSSIBLE_CARDS.removedIcon[by];
  return (
    <span className="tw:relative tw:flex tw:items-center tw:justify-center">
      <span className="tw:block" style={{ opacity: RULED_OUT_OPACITY }}>
        <PossibleCard unit={unit} {...cardProps} />
      </span>
      <SeenSlash by={by} kind="suit" size={unit * POSSIBLE_CARDS.cardWidth} />
      {/* The icon's edges meet the card's edges, so that it never covers the next card. */}
      <span
        className="tw:absolute tw:right-0 tw:bottom-0"
        style={{ opacity: REMOVED_BY_ICON_OPACITY }}
      >
        <RemovedByIcon by={by} size={icon} />
      </span>
    </span>
  );
}

/** How opaque the icon on a card that the card cannot be is. It fades less than the card. */
const REMOVED_BY_ICON_OPACITY = 0.66;

/** The width of the outline of the icons, in their drawing's units. */
const REMOVED_BY_ICON_STROKE = 9;

/**
 * The box around each icon's shape and its outline, in its drawing's units. The icon is drawn in
 * this box, so that the shape touches the edges of the icon.
 */
const REMOVED_BY_ICON_BOUNDS = {
  // The back card's corner is at x 10 and y 6, and the front card's corner is at x 86 and y 94.
  seen: {
    left: 10 - REMOVED_BY_ICON_STROKE / 2,
    top: 6 - REMOVED_BY_ICON_STROKE / 2,
    right: 86 + REMOVED_BY_ICON_STROKE / 2,
    bottom: 94 + REMOVED_BY_ICON_STROKE / 2,
  },
  note: {
    left: 8 - REMOVED_BY_ICON_STROKE / 2,
    top: 8 - REMOVED_BY_ICON_STROKE / 2,
    right: 92 + REMOVED_BY_ICON_STROKE / 2,
    bottom: 92 + REMOVED_BY_ICON_STROKE / 2,
  },
} as const;

/**
 * Two stacked cards when the holder sees every copy of the card elsewhere, or a note for the note
 * on the card. It is `size` wide, and as tall as its shape. (It is not an eye, since an eye already
 * means spectators and a player's view of a hand.)
 */
function RemovedByIcon({
  by,
  size,
}: {
  readonly by: "seen" | "note";
  readonly size: number;
}): React.JSX.Element {
  const bounds = REMOVED_BY_ICON_BOUNDS[by];
  const boxWidth = bounds.right - bounds.left;
  const boxHeight = bounds.bottom - bounds.top;
  return (
    <svg
      aria-hidden="true"
      className="tw:block"
      height={(size * boxHeight) / boxWidth}
      viewBox={`${bounds.left} ${bounds.top} ${boxWidth} ${boxHeight}`}
      width={size}
    >
      {by === "seen" ? (
        <>
          <rect
            className="tw:fill-card-unknown tw:stroke-card-ink"
            height={66}
            rx={6}
            strokeWidth={REMOVED_BY_ICON_STROKE}
            width={50}
            x={10}
            y={6}
          />
          <rect
            className="tw:fill-white tw:stroke-card-ink"
            height={66}
            rx={6}
            strokeWidth={REMOVED_BY_ICON_STROKE}
            width={50}
            x={36}
            y={28}
          />
        </>
      ) : (
        <>
          <path
            className="tw:fill-card-note tw:stroke-card-ink"
            d="M 8 8 H 92 V 68 L 68 92 H 8 Z"
            strokeLinejoin="round"
            strokeWidth={REMOVED_BY_ICON_STROKE}
          />
          <path
            className="tw:stroke-card-ink/70"
            d="M 26 34 H 74 M 26 56 H 58"
            strokeLinecap="round"
            strokeWidth={11}
          />
        </>
      )}
    </svg>
  );
}

/** An empty place in the bubble of possible cards, for a card that this card cannot be. */
function ImpossibleCard({
  unit,
}: {
  readonly unit: number;
}): React.JSX.Element {
  const width = unit * POSSIBLE_CARDS.cardWidth;
  return (
    <span
      className="tw:box-border tw:border tw:border-dashed tw:border-card-ink/25"
      style={{
        width,
        height: unit * POSSIBLE_CARDS.cardHeight,
        borderRadius: width * CARD_CORNER_PER_WIDTH * 2,
      }}
    />
  );
}

interface PossibleCardsBubbleProps {
  readonly variant: Variant;
  readonly colorblindMode: boolean;
  readonly bubble: PossibleCardsView;
  /**
   * The width of a card that the bubble is sized for, in the game screen's pixels, when it is not
   * the width of the anchor. The deck is smaller than a card in a hand, but its bubble is as large.
   */
  readonly cardWidth?: number;
}

/**
 * Every card that a card can be, in a bubble beside it while the viewer holds the pointer down on
 * it or holds Space over it. It is a grid with a row for each suit that the card can be and a
 * column for every rank of the variant, so that each rank is always in the same column. A card that
 * this card cannot be leaves an empty place.
 *
 * Like a tooltip, the bubble fades in as it slides toward the card, and it fades out when it
 * closes, except with the "Reduced motion" setting.
 */
export function PossibleCardsBubble({
  open,
  anchor,
  bubble,
  ...props
}: Omit<PossibleCardsBubbleProps, "bubble"> & {
  readonly open: boolean;
  /** The element that the bubble points at. */
  readonly anchor: HTMLElement | null | undefined;
  /**
   * The cards to show. A card loses them when it stops showing its holder's view, such as when the
   * viewer lets go of Space.
   */
  readonly bubble: PossibleCardsView | undefined;
}): React.ReactNode {
  const shownNow =
    open && bubble !== undefined && anchor !== null && anchor !== undefined
      ? {
          bubble,
          anchor,
        }
      : undefined;

  // The bubble stays on the page while it fades out, with what it showed last.
  const [lastShown, setLastShown] = useState(shownNow);
  const [closing, setClosing] = useState(false);
  if (
    shownNow !== undefined
    && (shownNow.bubble !== lastShown?.bubble
      || shownNow.anchor !== lastShown.anchor)
  ) {
    setLastShown(shownNow);
  }
  const isShown = shownNow !== undefined;
  const [wasShown, setWasShown] = useState(isShown);
  // The "Reduced motion" setting leaves out the fades, so the bubble goes at once.
  const reducedMotion = useReducedMotion();
  if (isShown !== wasShown) {
    setWasShown(isShown);
    setClosing(!isShown && !reducedMotion);
  }
  useEffect(() => {
    if (!closing) {
      return undefined;
    }
    const timeout = setTimeout(() => {
      setClosing(false);
    }, CLOSE_DURATION_IN_MILLISECONDS);
    return () => {
      clearTimeout(timeout);
    };
  }, [closing]);

  const shown = shownNow ?? (closing ? lastShown : undefined);
  return shown === undefined
    ? null
    : createPortal(
        <PossibleCardsGrid
          anchor={shown.anchor}
          bubble={shown.bubble}
          closing={shownNow === undefined}
          {...props}
        />,
        document.body,
      );
}

/**
 * The copy of an open bubble that went, and the frame in which it went. A bubble that opens in the
 * same frame takes its place without a fade.
 */
let removedOpenBubble:
  | {
      readonly time: NonNullable<AnimationTimeline["currentTime"]>;
      readonly copy: HTMLElement;
    }
  | undefined;

/**
 * The hand of a card, or of the card that the player holds, which is drawn outside of its hand (see
 * "HeldCardGhost.tsx").
 */
function getHandOf(anchor: HTMLElement): Element | undefined {
  const hand = anchor.closest("[data-hand]");
  if (hand !== null) {
    return hand;
  }
  const order =
    anchor.closest<HTMLElement>("[data-held-card]")?.dataset["heldCard"];
  return order === undefined
    ? undefined
    : (document
        .querySelector(`[data-hand] [data-card-order="${CSS.escape(order)}"]`)
        ?.closest("[data-hand]") ?? undefined);
}

/** Whether the bubbles of a hand's cards go below the hand, where it has more room. */
function isHandBubbleBelow(hand: DOMRect): boolean {
  return window.innerHeight - hand.bottom >= hand.top;
}

/** The open bubble of possible cards of each card face, which other tooltips keep clear of. */
const openBubbles = new WeakMap<Element, HTMLElement>();

/** The bubble of possible cards that a card face has open, if any. */
export function getOpenPossibleCards(face: Element): HTMLElement | undefined {
  return openBubbles.get(face);
}

/** Whether the bubble of possible cards of a card in a hand goes below the card. */
export function isHandCardBubbleBelow(card: HTMLElement): boolean {
  const hand = getHandOf(card);
  return hand === undefined || isHandBubbleBelow(hand.getBoundingClientRect());
}

/**
 * The least room that a bubble has beside the cards of any hand, on the side that the hand puts its
 * bubbles, in the window's pixels.
 */
function getHandsRoom(offset: number): number {
  let least = Infinity;
  for (const hand of document.querySelectorAll("[data-hand]")) {
    const card = hand
      .querySelector("[data-card-place]")
      ?.getBoundingClientRect();
    // A hand that is not on the screen, such as one that the page is scrolled away from, has no
    // bubble to fit.
    if (
      card === undefined
      || card.height === 0
      || card.top < 0
      || card.bottom > window.innerHeight
    ) {
      continue;
    }
    const room = isHandBubbleBelow(hand.getBoundingClientRect())
      ? window.innerHeight - POSSIBLE_CARDS_WINDOW_MARGIN - card.bottom - offset
      : card.top - offset - POSSIBLE_CARDS_WINDOW_MARGIN;
    least = Math.min(least, room);
  }
  return least;
}

function PossibleCardsGrid({
  variant,
  colorblindMode,
  bubble,
  cardWidth,
  anchor,
  closing,
}: PossibleCardsBubbleProps & {
  readonly anchor: HTMLElement;
  readonly closing: boolean;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (closing || element === null) {
      return undefined;
    }

    openBubbles.set(anchor, element);
    return () => {
      if (openBubbles.get(anchor) === element) {
        openBubbles.delete(anchor);
      }
    };
  }, [anchor, closing]);
  const [position, setPosition] = useState<{
    readonly left: number;
    readonly top: number;
    /** The side of the card that the bubble is on. */
    readonly side: "below" | "above";
    /** Where the tip of the pointer is, from the left edge of the bubble. */
    readonly pointerX: number;
    /** How much smaller the bubble is drawn, so that it fits in the window. */
    readonly scale: number;
  }>();

  // The bubble is outside of the zoomed game screen, so it is measured in the window's pixels.
  const anchorRect = anchor.getBoundingClientRect();

  // The card can still move after the bubble opens, such as when it lifts under the pointer. The
  // bubble follows it, so that the pointer stays on the card.
  const [, setAnchorMoves] = useState(0);
  useEffect(() => {
    let last = anchor.getBoundingClientRect();
    let frame = requestAnimationFrame(function follow() {
      const rect = anchor.getBoundingClientRect();
      if (
        rect.top !== last.top
        || rect.left !== last.left
        || rect.width !== last.width
      ) {
        last = rect;
        setAnchorMoves((moves) => moves + 1);
      }
      frame = requestAnimationFrame(follow);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [anchor]);
  const unit = Math.max(
    cardWidth === undefined ? anchorRect.width : cardWidth * getScreenScale(),
    POSSIBLE_CARDS_MIN_UNIT,
  );

  // The bubble goes below the card. It goes above the card when only that side has room. When
  // neither side has room, it goes on the side with more room, and it is drawn smaller so that it
  // fits. It is also drawn smaller when it is wider than the window. The pointer points at the
  // middle of the card, even when the edge of the window moves the bubble to one side. A card in a
  // hand uses the side of the hand with more room instead. Then the bubbles of all the cards in a
  // hand are on the same side, so that the viewer knows where to look as they go from one card to
  // the next. The bubbles of all the hands are drawn as small as the one in the hand with the least
  // room, so that they are all the same size.
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) {
      return;
    }

    // The sizes before the bubble is scaled.
    const { offsetHeight: height, offsetWidth: width } = element;
    const offset =
      getVisibleEdge(anchor)
      + POSSIBLE_CARDS_POINTER.height
      + POSSIBLE_CARDS_OUTLINE;
    const below = anchorRect.bottom + offset;
    const roomBelow = window.innerHeight - POSSIBLE_CARDS_WINDOW_MARGIN - below;
    const roomAbove = anchorRect.top - offset - POSSIBLE_CARDS_WINDOW_MARGIN;
    const handElement = getHandOf(anchor);
    const hand = handElement?.getBoundingClientRect();
    const isBelow =
      hand === undefined
        ? height <= roomBelow || (height > roomAbove && roomBelow >= roomAbove)
        : isHandBubbleBelow(hand);
    const side = isBelow ? "below" : "above";
    const room = side === "below" ? roomBelow : roomAbove;
    const roomAcross = window.innerWidth - 2 * POSSIBLE_CARDS_WINDOW_MARGIN;
    const scale = Math.min(
      1,
      room / height,
      roomAcross / width,
      handElement === undefined ? 1 : getHandsRoom(offset) / height,
    );
    // The bubble is hidden when its side has no room, such as for a moment while the window
    // shrinks. Otherwise, a negative scale would draw it mirrored.
    if (scale <= 0) {
      setPosition(undefined);
      return;
    }

    const middle = anchorRect.left + anchorRect.width / 2;
    const left = Math.min(
      Math.max(middle - (width * scale) / 2, POSSIBLE_CARDS_WINDOW_MARGIN),
      window.innerWidth - width * scale - POSSIBLE_CARDS_WINDOW_MARGIN,
    );
    const radius = unit * CARD_CORNER_PER_WIDTH * 2;
    const halfPointer = POSSIBLE_CARDS_POINTER.width / 2 / scale;
    setPosition({
      left,
      // The bubble is scaled from the edge that faces the card, so that edge stays in place.
      top: side === "below" ? below : anchorRect.top - offset - height,
      side,
      pointerX: Math.min(
        Math.max((middle - left) / scale, radius + halfPointer),
        width - radius - halfPointer,
      ),
      scale,
    });
  }, [
    anchor,
    anchorRect.bottom,
    anchorRect.left,
    anchorRect.top,
    anchorRect.width,
    unit,
    // A clue can rule out a suit while the bubble is open. The bubble then has fewer rows, so it
    // takes its place again.
    bubble.suits.length,
  ]);

  // The bubble sits a little away from the card while it is closed, as a tooltip does. It slides in
  // from there when it first shows, and back out when it closes.
  const side = position?.side;
  const closedOffset = `0 ${side === "above" ? -SLIDE_IN_PIXELS : SLIDE_IN_PIXELS}px`;
  const fadedIn = useRef(false);
  useLayoutEffect(() => {
    const element = ref.current;
    // A bubble that closes before it shows, such as on a card that missed the pointer leaving it,
    // stays hidden.
    if (
      closing
      || side === undefined
      || element === null
      || fadedIn.current
      || store.getState().session.settings.reducedMotion
    ) {
      return;
    }
    fadedIn.current = true;
    // A bubble that takes the place of one that was open, such as on the card that the player picks
    // up, shows at once.
    const removed = removedOpenBubble;
    removedOpenBubble = undefined;
    if (
      removed !== undefined
      && removed.time === document.timeline.currentTime
    ) {
      removed.copy.remove();
      return;
    }
    element.animate(
      [
        {
          opacity: 0,
          translate: closedOffset,
        },
        {
          opacity: 1,
          translate: "0 0",
        },
      ],
      {
        duration: OPEN_DURATION_IN_MILLISECONDS,
        easing: "ease-out",
      },
    );
  }, [side, closedOffset, closing]);

  // A bubble that goes while it shows or fades out, such as with the card that the player lets go
  // of, fades out from where it is (see `fadeOutCopy`).
  const closingRef = useRef(closing);
  closingRef.current = closing;
  const closedOffsetRef = useRef(closedOffset);
  closedOffsetRef.current = closedOffset;
  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      if (element === null || store.getState().session.settings.reducedMotion) {
        return;
      }
      const style = getComputedStyle(element);
      const opacity = Number(style.opacity);
      if (!(opacity > 0) || style.visibility === "hidden") {
        return;
      }
      const copy = fadeOutCopy(
        element,
        [
          {
            opacity,
            translate: style.translate,
          },
          {
            opacity: 0,
            translate: closedOffsetRef.current,
          },
        ],
        {
          duration: CLOSE_DURATION_IN_MILLISECONDS * opacity,
          easing: "ease-in",
        },
      );
      const time = document.timeline.currentTime;
      if (time !== null && copy !== undefined && !closingRef.current) {
        removedOpenBubble = {
          time,
          copy,
        };
      }
    };
  }, []);

  const ranks = rankColumns(variant);

  // The pointer's shape, pointing up from the top edge of the bubble. It starts above the bubble's
  // outline, and reaches into the bubble to cover the outline. It is drawn larger by as much as the
  // bubble is drawn smaller, so that it keeps its size.
  const pointerScale = position?.scale ?? 1;
  const pointerWidth = POSSIBLE_CARDS_POINTER.width / pointerScale;
  const pointerHeight = POSSIBLE_CARDS_POINTER.height / pointerScale;
  const pointerBase = pointerHeight;
  const pointerBottom =
    pointerBase + POSSIBLE_CARDS_OUTLINE + POSSIBLE_CARDS_POINTER_OVERLAP;
  const pointerTip = POSSIBLE_CARDS_OUTLINE / 2;

  return (
    // The shadow is on the wrapper, so that it follows the outline of the bubble and its pointer.
    <div
      aria-hidden="true"
      className="tw:pointer-events-none tw:fixed tw:z-50"
      ref={ref}
      style={{
        left: position?.left ?? 0,
        top: position?.top ?? 0,
        ...(position !== undefined
          && position.scale < 1 && {
            transform: `scale(${position.scale})`,
            transformOrigin:
              position.side === "below" ? "left top" : "left bottom",
          }),
        visibility: position === undefined ? "hidden" : undefined,
        filter: POSSIBLE_CARDS_SHADOW,
        opacity: closing ? 0 : 1,
        translate: closing ? closedOffset : "0 0",
        // When the viewer opens it again while it fades out, it fades back in from where it is.
        transition: closing
          ? `opacity ${CLOSE_DURATION_IN_MILLISECONDS}ms ease-in, translate ${CLOSE_DURATION_IN_MILLISECONDS}ms ease-in`
          : `opacity ${OPEN_DURATION_IN_MILLISECONDS}ms ease-out, translate ${OPEN_DURATION_IN_MILLISECONDS}ms ease-out`,
      }}
    >
      <div
        className="tw:flex tw:flex-col tw:items-center tw:bg-card-unknown"
        data-possible-cards
        style={{
          gap: unit * POSSIBLE_CARDS.padding,
          padding: unit * POSSIBLE_CARDS.padding,
          borderRadius: unit * CARD_CORNER_PER_WIDTH * 2,
          boxShadow: `0 0 0 ${POSSIBLE_CARDS_OUTLINE}px ${POSSIBLE_CARDS_OUTLINE_COLOR}`,
        }}
      >
        <div
          className="tw:grid tw:items-center tw:justify-items-center"
          style={{
            gridTemplateColumns: `repeat(${ranks.length + 1}, auto)`,
            gap: unit * POSSIBLE_CARDS.gap,
          }}
        >
          {bubble.suits.map((suit) => [
            <SuitChip
              cell={unit * POSSIBLE_CARDS.pip}
              key={`${suit.suitIndex}-pip`}
              pip={suit}
              variant={variant}
              width={unit / getScreenScale()}
            />,
            ...ranks.map((rank) => {
              const removed = suit.removed.find(
                (removedCard) => removedCard.rank === rank,
              );
              const key = `${suit.suitIndex}-${rank}`;
              if (removed !== undefined) {
                return (
                  <RemovedCard
                    by={removed.by}
                    colorblindMode={colorblindMode}
                    key={key}
                    rank={rank}
                    suitIndex={suit.suitIndex}
                    unit={unit}
                    variant={variant}
                  />
                );
              }
              if (suit.ranks.includes(rank)) {
                return (
                  <PossibleCard
                    colorblindMode={colorblindMode}
                    key={key}
                    rank={rank}
                    suitIndex={suit.suitIndex}
                    unit={unit}
                    variant={variant}
                  />
                );
              }
              return <ImpossibleCard key={key} unit={unit} />;
            }),
          ])}
        </div>
      </div>
      {position !== undefined && (
        <svg
          className="tw:absolute tw:overflow-visible"
          height={pointerBottom}
          style={{
            left: position.pointerX - pointerWidth / 2,
            ...(position.side === "below"
              ? {
                  top: -pointerBase - POSSIBLE_CARDS_OUTLINE,
                }
              : {
                  bottom: -pointerBase - POSSIBLE_CARDS_OUTLINE,
                  transform: "scaleY(-1)",
                }),
          }}
          width={pointerWidth}
        >
          <path
            className="tw:fill-card-unknown"
            d={`M 0 ${pointerBase} L ${pointerWidth / 2} ${pointerTip} L ${pointerWidth} ${pointerBase} V ${pointerBottom} H 0 Z`}
          />
          <path
            d={`M 0 ${pointerBase + POSSIBLE_CARDS_OUTLINE / 2} L ${pointerWidth / 2} ${pointerTip} L ${pointerWidth} ${pointerBase + POSSIBLE_CARDS_OUTLINE / 2}`}
            fill="none"
            stroke={POSSIBLE_CARDS_OUTLINE_COLOR}
            strokeLinejoin="round"
            strokeWidth={POSSIBLE_CARDS_OUTLINE}
          />
        </svg>
      )}
    </div>
  );
}

/**
 * Returns the ranks of a variant in the order that cards show them. A START card comes before the
 * 1.
 */
function rankColumns(variant: Variant): readonly Rank[] {
  return variant.ranks.toSorted(
    (a, b) => rankColumnOrder(a) - rankColumnOrder(b),
  );
}

function rankColumnOrder(rank: Rank): number {
  return rank === START_CARD_RANK ? 0 : rank;
}
