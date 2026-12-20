// The label in the corners of a card: its rank, painted with a brush, and the suit's letter in
// colorblind mode. Some variants put other signs there: the two colors of a dual-color suit, the
// direction of a reversed suit, and the sign of an inverted suit.

import {
  CARD_H,
  CARD_W,
  getCardCornerRadius,
} from "@hanabi-live/client-core/cardArt/constants.ts";
import type { Color, Rank, Suit, Variant } from "@hanabi-live/game";
import { StackDirection, hasReversedSuits } from "@hanabi-live/game";
import { useId } from "react";
import { UNKNOWN_SUIT_ABBREVIATION } from "../abbreviations.ts";
import { getRankLabelFill } from "../rankLabelColors.ts";
import {
  INVERTED_SIGN,
  INVERTED_SIGN_BESIDE_ARROW_SCALE,
} from "../variantDrawing.ts";
import type { BrushGlyph } from "./brushGlyphs.ts";
import { RANK_GLYPH_BOX, getBrushGlyph } from "./brushGlyphs.ts";
import {
  CORNER_INSET_PER_WIDTH,
  INK_PERCENT,
  getRankLabel,
} from "./cardFace.ts";

/**
 * The width of the outline around the rank in a card's corner, in the card's own units. Half of it
 * shows, because the fill covers the inner half. It is wider than the outline on a classic card's
 * rank, because New UI cards are smaller, and a thinner outline blurs into the fill.
 */
export const RANK_OUTLINE_WIDTH = 8;

/**
 * Where the paint of the rank in a card's corner starts, from the card's left and top edges, in the
 * card's own units. Its outline is in the corner's inset.
 */
const RANK_CORNER = CORNER_INSET_PER_WIDTH * CARD_W + RANK_OUTLINE_WIDTH / 2;

/** How far the rank's path moves down to put the top of its paint in the card's corner. */
const RANK_OFFSET_Y = RANK_CORNER - RANK_GLYPH_BOX.top;

/**
 * How far the bottom of the rank in a card's corner is from the card's top edge, as a fraction of
 * its width.
 */
export const RANK_BOTTOM_PER_WIDTH =
  (RANK_OFFSET_Y + RANK_GLYPH_BOX.bottom + RANK_OUTLINE_WIDTH / 2) / CARD_W;

/** The space between the suit's letter and the rank in colorblind mode, in the card's own units. */
const SUIT_LETTER_GAP = 14;

/**
 * How large the rank and the suit's letter are in colorblind mode, compared to a rank alone. They
 * are smaller, as on the classic screen, so that the pips fit between the two corners.
 */
const COLORBLIND_LABEL_SCALE = 0.75;

/** How far the bottom of the smaller label of colorblind mode is from the card's top edge. */
export const COLORBLIND_LABEL_BOTTOM_PER_WIDTH =
  RANK_CORNER / CARD_W
  + (RANK_BOTTOM_PER_WIDTH - RANK_CORNER / CARD_W) * COLORBLIND_LABEL_SCALE;

/** How large the rank that a deceptive card pretends to be is, beside its real rank. */
const DECEPTIVE_RANK_SCALE = 0.5;

/**
 * The space between the rank and the deceptive rank, in the card's own units. It is smaller than
 * the space after the suit's letter, because the deceptive rank sits at the top, where the rank's
 * shape is narrower.
 */
const DECEPTIVE_RANK_GAP = 4;

/** The width of the paint of a glyph, in the card's own units. */
function getGlyphWidth(glyph: BrushGlyph | undefined): number {
  return glyph === undefined ? 0 : glyph.right - glyph.left;
}

/**
 * The colors of the rank in the corner of a card. Most ranks have the ink of the card's face, which
 * is `undefined` here. In some variants, a rank has other colors, such as a rainbow for the special
 * rank of "Rainbow-Ones" (see `getRankLabelFill`). Each color is darkened like the face's ink.
 */
export function getRankInk(
  variant: Variant,
  suit: Suit | undefined,
  rank: Rank | undefined,
): readonly string[] | undefined {
  if (suit === undefined) {
    return undefined;
  }

  const fill = getRankLabelFill(variant, suit, rank);
  if (fill === undefined) {
    return undefined;
  }

  const colors = "fill" in fill ? [fill.fill] : fill.fillColors;
  return colors.map(darkenInk);
}

/** Darkens a suit's color, so that it reads on the light face of a card. */
function darkenInk(color: string): string {
  return `color-mix(in srgb, ${color} ${INK_PERCENT}%, black)`;
}

/** A glyph of the label in the corner of a card, placed on the card. */
export interface CornerPart {
  /** The character that the glyph paints. */
  readonly character: string;
  readonly glyph: BrushGlyph;
  /** Where the glyph's own origin goes on the card, in the card's own units. */
  readonly x: number;
  readonly y: number;
  /** How large the glyph is, compared to a rank alone. */
  readonly scale: number;
  /** Whether this copy is turned over, in the bottom-right corner. */
  readonly turnedOver: boolean;
  /** What the glyph is, for tests. */
  readonly kind: "rank" | "deceptiveRank" | "suitLetter";
}

/**
 * The glyphs of the label in the top-left corner of a card, painted with a brush (see
 * `brushGlyphs.ts`). The same rank, turned over, shows in the opposite corner, as on a playing
 * card, unless the possibilities, a direction arrow, or an inverted sign is there. The suit's
 * letter shows there with it.
 *
 * Beside the rank, a deceptive card shows the rank that it pretends to be, at half the size and at
 * the top. In colorblind mode, the suit's letter comes before the rank, at the same size, such as
 * "B1". A card of unknown rank shows only the letter, and a card of unknown suit shows "?" for it.
 */
export function getCornerParts({
  rank,
  deceptiveRank,
  suitLetter,
  variantSuitLetters,
  showTurnedOver,
}: {
  readonly rank: Rank | undefined;
  readonly deceptiveRank: Rank | undefined;
  readonly suitLetter: string | undefined;
  /** The letters of every suit of the variant, which decide the width of the letter's space. */
  readonly variantSuitLetters: readonly string[];
  readonly showTurnedOver: boolean;
}): readonly CornerPart[] {
  const rankLabel = rank === undefined ? undefined : getRankLabel(rank);
  const glyph = rankLabel === undefined ? undefined : getBrushGlyph(rankLabel);
  const deceptiveGlyph =
    deceptiveRank === undefined
      ? undefined
      : getBrushGlyph(String(deceptiveRank));
  const letterGlyph =
    suitLetter === undefined ? undefined : getBrushGlyph(suitLetter);

  // The rank moves right to make room for the suit's letter. The space is as wide as the widest
  // letter of the variant or "?", so that the rank stays in place when the letter changes, such as
  // when empathy shows "?" for the suit. The letter sits at the right of the space, next to the
  // rank.
  const letterSpaceWidth =
    suitLetter === undefined
      ? 0
      : Math.max(
          ...[suitLetter, UNKNOWN_SUIT_ABBREVIATION, ...variantSuitLetters].map(
            (letter) => getGlyphWidth(getBrushGlyph(letter)),
          ),
        );
  const rankLeft =
    RANK_CORNER
    + (suitLetter === undefined ? 0 : letterSpaceWidth + SUIT_LETTER_GAP);
  // In colorblind mode, the label shrinks toward the card's corner.
  const shrink = suitLetter === undefined ? 1 : COLORBLIND_LABEL_SCALE;
  function place(
    kind: CornerPart["kind"],
    character: string,
    partGlyph: BrushGlyph,
    x: number,
    y: number,
    scale: number,
    turnedOver: boolean,
  ): CornerPart {
    return {
      character,
      glyph: partGlyph,
      x: RANK_CORNER + (x - RANK_CORNER) * shrink,
      y: RANK_CORNER + (y - RANK_CORNER) * shrink,
      scale: scale * shrink,
      turnedOver,
      kind,
    };
  }

  const parts: CornerPart[] = [];
  const copies =
    glyph !== undefined && showTurnedOver ? [false, true] : [false];
  for (const turnedOver of copies) {
    if (letterGlyph !== undefined) {
      parts.push(
        place(
          "suitLetter",
          suitLetter ?? "",
          letterGlyph,
          RANK_CORNER + letterSpaceWidth - letterGlyph.right,
          RANK_OFFSET_Y,
          1,
          turnedOver,
        ),
      );
    }
    if (glyph !== undefined) {
      parts.push(
        place(
          "rank",
          rankLabel ?? "",
          glyph,
          rankLeft - glyph.left,
          RANK_OFFSET_Y,
          1,
          turnedOver,
        ),
      );
    }
  }
  // The deceptive rank's paint starts beside the rank, level with its top.
  if (deceptiveGlyph !== undefined) {
    parts.push(
      place(
        "deceptiveRank",
        String(deceptiveRank),
        deceptiveGlyph,
        rankLeft
          + getGlyphWidth(glyph)
          + DECEPTIVE_RANK_GAP
          - deceptiveGlyph.left * DECEPTIVE_RANK_SCALE,
        RANK_CORNER - RANK_GLYPH_BOX.top * DECEPTIVE_RANK_SCALE,
        DECEPTIVE_RANK_SCALE,
        false,
      ),
    );
  }
  return parts;
}

/**
 * The legs of the triangles in two corners of a card of a suit that several colors touch, in the
 * card's own units. They are larger than on the classic screen, since New UI cards are smaller.
 */
const COLOR_TRIANGLE_SIZE = 64;

/** The width of the line along the long side of each triangle, in the card's own units. */
const COLOR_TRIANGLE_OUTLINE_WIDTH = 4;

/**
 * The points of each color's slice of a triangle in a corner, which shares the long side evenly
 * between the colors. `corner` is the corner's point, and `legX` and `legY` are where the long side
 * meets the card's top or bottom edge and its side edge.
 */
function getTriangleSlices(
  count: number,
  corner: { x: number; y: number },
  legX: { x: number; y: number },
  legY: { x: number; y: number },
): readonly string[] {
  return Array.from(
    { length: count },
    (_, i) =>
      `${corner.x},${corner.y} ${getPointBetween(legX, legY, i / count)} ${getPointBetween(legX, legY, (i + 1) / count)}`,
  );
}

/** The point that is a share `t` of the way from `a` to `b`, as SVG coordinates. */
function getPointBetween(
  a: { x: number; y: number },
  b: { x: number; y: number },
  t: number,
): string {
  return `${a.x + (b.x - a.x) * t},${a.y + (b.y - a.y) * t}`;
}

/**
 * Triangles in the top-right and bottom-left corners of a card of a suit that several colors touch,
 * such as "Tangerine", with a slice of each color, as on the classic screen. They show the colors
 * that touch the card without a look at the suit's notes. One line runs along the long side of each
 * triangle, so that the slices read as one shape.
 */
export function DualColorTriangles({
  colors,
  colorblindMode,
  width,
}: {
  readonly colors: readonly Color[];
  readonly colorblindMode: boolean;
  readonly width: number;
}): React.JSX.Element {
  const size = COLOR_TRIANGLE_SIZE;
  const topRight = {
    corner: {
      x: CARD_W,
      y: 0,
    },
    legX: {
      x: CARD_W - size,
      y: 0,
    },
    legY: {
      x: CARD_W,
      y: size,
    },
  };
  // The colors go in the same order in both corners when the card is turned over.
  const bottomLeft = {
    corner: {
      x: 0,
      y: CARD_H,
    },
    legX: {
      x: size,
      y: CARD_H,
    },
    legY: {
      x: 0,
      y: CARD_H - size,
    },
  };

  return (
    // The card's round corners cut the triangles.
    <div
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute tw:inset-0 tw:overflow-hidden"
      style={{ borderRadius: getCardCornerRadius(width) }}
    >
      <svg
        className="tw:size-full"
        data-color-triangles
        viewBox={`0 0 ${CARD_W} ${CARD_H}`}
      >
        {[topRight, bottomLeft].map(({ corner, legX, legY }) => (
          <g key={`${corner.x} ${corner.y}`}>
            {getTriangleSlices(colors.length, corner, legX, legY).map(
              (points, i) => {
                const color = colors[i];
                return color === undefined ? undefined : (
                  <polygon
                    key={color.name}
                    points={points}
                    style={{
                      fill: colorblindMode ? color.fillColorblind : color.fill,
                    }}
                  />
                );
              },
            )}
            <path
              className="tw:stroke-card-ink"
              d={`M ${legX.x} ${legX.y} L ${legY.x} ${legY.y}`}
              strokeLinecap="round"
              strokeWidth={COLOR_TRIANGLE_OUTLINE_WIDTH}
            />
          </g>
        ))}
      </svg>
    </div>
  );
}

/**
 * The arrow on a card of a suit that is played in another order than up, in the card's own units:
 * a shaft with a head, in the bottom-right corner.
 */
const DIRECTION_ARROW = {
  width: 50,
  height: 80,
  shaftWidth: 18,
  headLength: 32,
  outlineWidth: 7,
} as const;

/**
 * Which way the arrow on a card points, or `undefined` for no arrow, as on the classic screen. A
 * reversed suit always points down. In "Up or Down" variants, a suit points the way that its play
 * stack goes, once the stack has chosen a direction.
 */
export function getDirectionArrow(
  variant: Variant,
  suit: Suit,
  stackDirection: StackDirection | undefined,
): "up" | "down" | undefined {
  if (!hasReversedSuits(variant)) {
    return undefined;
  }

  if (variant.upOrDown) {
    switch (stackDirection) {
      case StackDirection.Up: {
        return "up";
      }

      case StackDirection.Down: {
        return "down";
      }

      default: {
        return undefined;
      }
    }
  }

  return suit.reversed ? "down" : undefined;
}

/**
 * The arrow in the bottom-right corner of a card of a reversed suit, or of a suit in an "Up or
 * Down" variant, which says which way its stack is played. It has the suit's colors, from top to
 * bottom, with one outline around the shaft and the head.
 */
export function DirectionArrow({
  direction,
  suit,
  colorblindMode,
}: {
  readonly direction: "up" | "down";
  readonly suit: Suit;
  readonly colorblindMode: boolean;
}): React.JSX.Element {
  const gradientId = useId();
  const { width, height, shaftWidth, headLength, outlineWidth } =
    DIRECTION_ARROW;
  const inset = CORNER_INSET_PER_WIDTH * CARD_W;
  const left = CARD_W - inset - width;
  const top = CARD_H - inset - height;
  const middle = left + width / 2;
  const shaftLeft = middle - shaftWidth / 2;
  const shaftRight = middle + shaftWidth / 2;

  // The arrow points down, and is flipped to point up. Its points are flipped rather than the whole
  // shape, so that the colors keep their order from top to bottom.
  function flip(y: number) {
    return direction === "down" ? y : 2 * top + height - y;
  }
  const headStart = top + height - headLength;
  const d = [
    `M ${shaftLeft} ${flip(top)}`,
    `H ${shaftRight}`,
    `V ${flip(headStart)}`,
    `H ${left + width}`,
    `L ${middle} ${flip(top + height)}`,
    `L ${left} ${flip(headStart)}`,
    `H ${shaftLeft}`,
    "Z",
  ].join(" ");

  const solidFill = colorblindMode ? suit.fillColorblind : suit.fill;
  const fill =
    suit.fillColors === undefined ? solidFill : `url(#${gradientId})`;

  return (
    <svg
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute tw:inset-0 tw:size-full"
      data-direction-arrow={direction}
      viewBox={`0 0 ${CARD_W} ${CARD_H}`}
    >
      {suit.fillColors !== undefined && (
        <linearGradient
          gradientUnits="userSpaceOnUse"
          id={gradientId}
          x1={0}
          x2={0}
          y1={top}
          y2={top + height}
        >
          {suit.fillColors.map((color, i, colors) => (
            <stop
              key={i}
              offset={i / (colors.length - 1)}
              style={{ stopColor: color }}
            />
          ))}
        </linearGradient>
      )}
      {/* The stroke is drawn first and is twice as wide, so the fill covers its inner half. */}
      <path
        className="tw:stroke-card-ink"
        d={d}
        paintOrder="stroke"
        strokeLinejoin="round"
        strokeWidth={2 * outlineWidth}
        style={{ fill }}
      />
    </svg>
  );
}

/** The space between the Uno reverse sign and the arrow beside it, in the card's own units. */
const INVERTED_SIGN_ARROW_GAP = 8;

/**
 * The Uno reverse sign in the bottom-right corner of a card of an inverted suit, which plays when
 * it is discarded. It is as tall as the direction arrow, or smaller and to its left when the card
 * has one. It has the suit's colors, with an outline like the arrow's.
 */
export function InvertedSign({
  suit,
  colorblindMode,
  besideArrow,
}: {
  readonly suit: Suit;
  readonly colorblindMode: boolean;
  readonly besideArrow: boolean;
}): React.JSX.Element {
  const gradientId = useId();
  const height =
    DIRECTION_ARROW.height
    * (besideArrow ? INVERTED_SIGN_BESIDE_ARROW_SCALE : 1);
  const scale = height / INVERTED_SIGN.height;
  const inset = CORNER_INSET_PER_WIDTH * CARD_W;
  const right =
    CARD_W
    - inset
    - (besideArrow ? DIRECTION_ARROW.width + INVERTED_SIGN_ARROW_GAP : 0);
  const centerX = right - (INVERTED_SIGN.width / 2) * scale;
  const centerY = CARD_H - inset - height / 2;

  const solidFill = colorblindMode ? suit.fillColorblind : suit.fill;
  const fill =
    suit.fillColors === undefined ? solidFill : `url(#${gradientId})`;

  return (
    <svg
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute tw:inset-0 tw:size-full"
      data-inverted-sign
      viewBox={`0 0 ${CARD_W} ${CARD_H}`}
    >
      <g transform={`translate(${centerX} ${centerY}) scale(${scale})`}>
        {suit.fillColors !== undefined && (
          <linearGradient
            gradientUnits="userSpaceOnUse"
            id={gradientId}
            x1={0}
            x2={0}
            y1={-INVERTED_SIGN.height / 2}
            y2={INVERTED_SIGN.height / 2}
          >
            {suit.fillColors.map((color, i, colors) => (
              <stop
                key={i}
                offset={i / (colors.length - 1)}
                style={{ stopColor: color }}
              />
            ))}
          </linearGradient>
        )}
        {/* The stroke is drawn first and is twice as wide, so the fill covers its inner half. */}
        <path
          className="tw:stroke-card-ink"
          d={INVERTED_SIGN.path}
          paintOrder="stroke"
          strokeLinejoin="round"
          strokeWidth={(2 * DIRECTION_ARROW.outlineWidth) / scale}
          style={{ fill }}
        />
      </g>
    </svg>
  );
}
