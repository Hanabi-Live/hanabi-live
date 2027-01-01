// The possibilities on a card's face: the chips of the suits and the ranks that it can still be.

import { CARD_HEIGHT_PER_WIDTH } from "@hanabi-live/client-core/cardArt/constants.ts";
import { Pip } from "@hanabi-live/client-core/cardArt/Pip.tsx";
import { getRankLabel } from "@hanabi-live/client-core/constants.ts";
import type { Rank, Variant } from "@hanabi-live/game";
import { START_CARD_RANK } from "@hanabi-live/game";
import { BADGE_SIZE_PER_WIDTH, CORNER_INSET_PER_WIDTH } from "./cardFace.ts";
import { getSuitDisplayOrder } from "./suitOrder.ts";
import type {
  CardPipsView,
  RankPipView,
  RuledOutBy,
  SuitPipView,
} from "./viewTypes.ts";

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

/** The corner radius of a rank chip, per the chip's width. */
const RANK_CHIP_RADIUS_PER_WIDTH = 0.25;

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
export const RULED_OUT_OPACITY = 0.2;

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
export function SeenSlash({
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
export function SuitChip({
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
          borderRadius: chipWidth * RANK_CHIP_RADIUS_PER_WIDTH,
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
 * Returns the ranks of a variant in the order that cards show them. A START card comes before the
 * 1.
 */
export function rankColumns(variant: Variant): readonly Rank[] {
  return variant.ranks.toSorted(
    (a, b) => rankColumnOrder(a) - rankColumnOrder(b),
  );
}

function rankColumnOrder(rank: Rank): number {
  return rank === START_CARD_RANK ? 0 : rank;
}
