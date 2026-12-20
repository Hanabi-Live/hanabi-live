import {
  CARD_CORNER_PER_WIDTH,
  CARD_H,
  CARD_HEIGHT_PER_WIDTH,
  CARD_W,
  FACE_BORDER_PERCENT,
} from "@hanabi-live/client-core/cardArt/constants.ts";
import { Pip } from "@hanabi-live/client-core/cardArt/Pip.tsx";
import { getOpacityTransition } from "@hanabi-live/client-core/FadeLayer.tsx";
import { tooltipRef } from "@hanabi-live/client-core/tooltipRef.ts";
import type { Color, Rank, Suit, SuitIndex, Variant } from "@hanabi-live/game";
import { StackDirection, hasReversedSuits } from "@hanabi-live/game";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  UNKNOWN_SUIT_ABBREVIATION,
  getSuitAbbreviationForVariant,
  getSuitAbbreviations,
} from "../abbreviations.ts";
import { getDeceptiveRank, getRankLabelFill } from "../rankLabelColors.ts";
import {
  INVERTED_SIGN,
  INVERTED_SIGN_BESIDE_ARROW_SCALE,
  showsInvertedSign,
} from "../variantDrawing.ts";
import { AnimalEmoji } from "./AnimalEmoji.tsx";
import type { BrushGlyph } from "./brushGlyphs.ts";
import { RANK_GLYPH_BOX, getBrushGlyph } from "./brushGlyphs.ts";
import type { Card3dArt, Card3dPose } from "./card3d.ts";
import { CARD_3D_EDGE_PER_WIDTH, resolveColor } from "./card3d.ts";
import type { Card3dControl } from "./Card3d.tsx";
import { CARD_RISE_CLASS, CARD_RISE_TIMING_CLASS, Card3d } from "./Card3d.tsx";
import {
  BADGE_SIZE_PER_WIDTH,
  CORNER_INSET_PER_WIDTH,
  FACE_TINT_PERCENT,
  INK_PERCENT,
  getFaceColors,
  getRankLabel,
} from "./cardFace.ts";
import { useFade } from "./motion.ts";
import { Possibilities, PossibleCardsBubble } from "./PossibleCards.tsx";
import type { CardPipsView, NoteBorder, NoteMark } from "./tableView.ts";

/**
 * How opaque a trash card is. It fades more than on the classic screen (`CARD_FADE`), so that it
 * stands further apart from the cards that still matter.
 */
const TRASH_CARD_OPACITY = 0.4;

/** How far a clued card in a hand sits above the others, as a fraction of the card's width. */
export const CLUED_RAISE_PER_WIDTH = 0.12;

/**
 * The width of the outline around the rank in a card's corner, in the card's own units. Half of it
 * shows, because the fill covers the inner half. It is wider than the outline on a classic card's
 * rank, because New UI cards are smaller, and a thinner outline blurs into the fill.
 */
const RANK_OUTLINE_WIDTH = 8;

/**
 * The size of the suit's pip on a card whose rank does not show, as a fraction of the card's width.
 * It is in the middle of the card.
 */
const SUIT_PIP_SIZE_PER_WIDTH = 0.5;

/**
 * A pip on a card's face, in fractions of the card's width from the middle of the space that the
 * pips fill.
 */
interface FacePip {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

/** The pips on the face of a 2. */
const RANK_2_PIP = {
  y: 0.2,
  size: 0.36,
} as const;

/** The pips at the top, bottom, and sides of a 3, 4, or 5. */
const OUTER_PIP = {
  offset: 0.29,
  sideOffset: 0.3,
  size: 0.28,
} as const;

/**
 * How much the pips shrink toward the middle of a card that shows its rank in two corners, so that
 * they stay clear of both.
 */
const PIP_SCALE_BETWEEN_RANKS = 0.8;

/** The size of the pip in the middle of a 3 or a 5. */
const CENTER_PIP_SIZE = 0.3;

/**
 * The gap between the rank in the corner and the pips under it, as a fraction of a card's width.
 */
const RANK_PIP_GAP_PER_WIDTH = 0.03;

/** The one large pip in the middle of a 1, or of a card whose rank does not show. */
const SINGLE_PIP = {
  x: 0,
  y: 0,
  size: SUIT_PIP_SIZE_PER_WIDTH,
} as const satisfies FacePip;

/**
 * The pips on a card of each rank: as many pips as the rank, in the pattern of the classic card
 * images, so that players can tell a rank from the pattern at a glance. Another rank, such as a
 * start card, has one pip. Every pip is upright, because a card on the screen is never upside down,
 * and a turned pip of many suits looks like another symbol.
 */
const RANK_PIP_LAYOUTS: ReadonlyMap<number, readonly FacePip[]> = (() => {
  const center: FacePip = {
    x: 0,
    y: 0,
    size: CENTER_PIP_SIZE,
  };
  const top: FacePip = {
    x: 0,
    y: -OUTER_PIP.offset,
    size: OUTER_PIP.size,
  };
  const bottom: FacePip = {
    ...top,
    y: OUTER_PIP.offset,
  };
  const left: FacePip = {
    x: -OUTER_PIP.sideOffset,
    y: 0,
    size: OUTER_PIP.size,
  };
  const right: FacePip = {
    ...left,
    x: OUTER_PIP.sideOffset,
  };

  return new Map([
    [1, [SINGLE_PIP]],
    [
      2,
      [
        {
          x: 0,
          y: -RANK_2_PIP.y,
          size: RANK_2_PIP.size,
        },
        {
          x: 0,
          y: RANK_2_PIP.y,
          size: RANK_2_PIP.size,
        },
      ],
    ],
    [3, [top, center, bottom]],
    [4, [top, left, right, bottom]],
    [5, [top, left, center, right, bottom]],
  ]);
})();

/** The pips on a card's face, from its rank. */
function getFacePips(rank: Rank | undefined): readonly FacePip[] {
  return (
    (rank === undefined ? undefined : RANK_PIP_LAYOUTS.get(rank)) ?? [
      SINGLE_PIP,
    ]
  );
}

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

/** The width of the border in the clue color around a clued card (`tw:ring-4`), in CSS pixels. */
export const CLUED_BORDER_WIDTH = 4;

/**
 * The width of the token that marks a card that a clue touched, as a fraction of the card's width.
 */
const CLUE_TOKEN_SIZE_PER_WIDTH = 0.46;

/** How much of the token is above the card's top edge. The rest overlaps the card. */
const CLUE_TOKEN_PART_ABOVE_CARD = 0.8;

/**
 * The size of the dot on a card that an earlier clue touched too, as a fraction of the full token.
 * The dot has no point, so that the pins of the cards that the clue touches for the first time
 * stand out.
 */
const CLUE_DOT_SCALE = 0.8;

/** How much of the dot is above the card's top edge. It sits on the edge. */
const CLUE_DOT_PART_ABOVE_CARD = 0.5;

/**
 * How far a clue token reaches above the place where its card rests in a hand, as a fraction of the
 * card's width. (A touched card is clued, so it is also raised.) A hand whose name sits above its
 * cards leaves this much room between them.
 */
export const CLUE_TOKEN_REACH_PER_WIDTH =
  CLUE_TOKEN_SIZE_PER_WIDTH * CLUE_TOKEN_PART_ABOVE_CARD
  + CLUED_RAISE_PER_WIDTH;

/**
 * The clue that a marker on a card shows: a color, a rank, or the animal of a clue that the viewer
 * may not see (in some variants).
 */
export type ClueMarkerView =
  | {
      readonly type: "color";
      readonly name: string;
      readonly fill: string;
      /** The symbol on the color in colorblind mode. */
      readonly symbol?: ColorSymbol;
    }
  | { readonly type: "rank"; readonly label: string }
  | {
      readonly type: "sound";
      readonly emoji: string;
      /**
       * The badge on the token's edge that says which type of clue the animal stands for: a mark,
       * such as "#" for "some number", or a fill, such as every color for "some color". The clue
       * log's discs are too small to show it.
       */
      readonly badge?: ClueBadgeView;
    };

/** The token of a clue on a card that the clue touched. */
export interface CardClueMarker {
  readonly marker: ClueMarkerView;

  /** Whether an earlier clue touched the card too. Then the token is a dot, without a point. */
  readonly touchedBefore: boolean;

  /**
   * Whether the viewer's note marks the card as chop moved, with the H-Group conventions setting. A
   * token that touches it for the first time has a dashed ring, between the solid ring of a new
   * card and the dot of a card touched before, as the classic screen's arrow is a lighter gray, so
   * that the viewer sees that the clue may only confirm the chop move.
   */
  readonly chopMoved?: boolean;
}

/**
 * What colorblind mode shows on a clue color, as the classic screen does: the pip of the color's
 * suit, or the color's abbreviation in a dual-color variant, where a color stands for many suits.
 */
export type ColorSymbol =
  | { readonly type: "pip"; readonly suit: Suit; readonly variant: Variant }
  | { readonly type: "text"; readonly text: string };

/** How much of a clue token or button the abbreviation of a color fills. */
export const COLOR_SYMBOL_PER_SIZE = 0.6;

/** How much of a clue token or button the pip of a color fills. */
const COLOR_PIP_PER_SIZE = 1.3;

/**
 * The symbol of a color, centered in a box `size` pixels wide. By default, it is white with a dark
 * border, so that it shows on every color.
 */
export function ColorSymbolView({
  symbol,
  size,
  fill = "white",
}: {
  readonly symbol: ColorSymbol;
  readonly size: number;
  readonly fill?: string;
}): React.JSX.Element {
  return symbol.type === "pip" ? (
    <Pip
      fill={fill}
      shadow
      size={size * COLOR_PIP_PER_SIZE}
      suit={symbol.suit}
      variant={symbol.variant}
    />
  ) : (
    <span
      className="tw:block tw:font-extrabold tw:leading-none tw:[paint-order:stroke] tw:[-webkit-text-stroke:2px_black] tw:[text-box:trim-both_cap_alphabetic]"
      style={{
        fontSize: size * COLOR_SYMBOL_PER_SIZE,
        color: fill,
      }}
    >
      {symbol.text}
    </span>
  );
}

/** What a badge on the edge of a clue token shows. */
type ClueBadgeView =
  | { readonly type: "mark"; readonly mark: string }
  | { readonly type: "fill"; readonly fill: string };

export interface CardFaceProps {
  readonly variant: Variant;
  readonly colorblindMode: boolean;
  readonly suitIndex: SuitIndex | undefined;
  readonly rank: Rank | undefined;

  /** The width in CSS pixels. The height follows from it. */
  readonly width: number;

  readonly clued?: boolean;
  readonly critical?: boolean;
  readonly trash?: boolean;

  /** The border that a note gives a card that does not show as clued. */
  readonly noteBorder?: NoteBorder;

  /** The large marks that the viewer's note shows over the card. */
  readonly noteMarks?: readonly NoteMark[];

  readonly trashIcon?: boolean;

  /** Whether the card has a note that the viewer can read. */
  readonly note?: boolean;

  /** Whether someone else changed the note while we spectate, and we have not read it since. */
  readonly noteUnread?: boolean;

  /** Whether the note decides the suit or the rank that the card shows. */
  readonly identityFromNote?: boolean;

  /** Whether a clued card sits higher than the others, as it does in a hand. */
  readonly raiseClued?: boolean;

  /** Marks a card that the clue being chosen would touch. */
  readonly highlighted?: boolean;

  /** What the holder of the card knows about it, when they cannot see it. */
  readonly pips?: CardPipsView;

  /**
   * Whether the bubble of possible cards opens while the pointer is over the card. The hands turn
   * it on while the viewer holds the pointer down on a hand or holds Space.
   */
  readonly showPossibleCards?: boolean;

  /**
   * Whether the bubble of possible cards is open without the pointer over the card. A card that the
   * player holds does not take the pointer, but it shows its bubble until it moves.
   */
  readonly openPossibleCards?: boolean;

  /** Whether a "blank" note makes the card look like the back of a card. */
  readonly blank?: boolean;

  /**
   * Whether the viewer cannot see the card, such as a card drawn in a hypothetical that hides the
   * drawn cards. It shows its back.
   */
  readonly hidden?: boolean;

  /** Whether the card shows the H-Group's question mark for a double discard. */
  readonly doubleDiscard?: boolean;

  /** Whether the card shows the yellow exclamation mark of an inverted card on chop. */
  readonly invertedChop?: boolean;

  /**
   * Whether colorblind mode leaves out the suit's letter beside the rank. The discard pile leaves
   * it out, since its cards cover all of the card before them but a strip that fits only the rank.
   * Each row shows the letter of its suit once, before its cards.
   */
  readonly suitLetterHidden?: boolean;

  /**
   * The direction of the play stack of the card's suit, for the arrow on the cards of a suit that
   * is played backward or in either direction. A reversed suit goes down when it is left out.
   */
  readonly stackDirection?: StackDirection;

  /** The clue that touched the card on the turn that shows, like the classic screen's arrows. */
  readonly clueMarker?: CardClueMarker;

  /**
   * Whether `clueMarker` fades out, such as while the viewer chooses a clue in the menu. It fades
   * back in after.
   */
  readonly clueMarkerHidden?: boolean;

  /** The clue that the viewer chooses in the menu, if it would touch the card. */
  readonly previewMarker?: CardClueMarker;

  /** Whether the "Reduced motion" setting leaves out the fades of the clue being chosen. */
  readonly reducedMotion?: boolean;

  /** Whether the card is in a hand. A card drawn in 3D then tips back a little at rest. */
  readonly inHand?: boolean;

  /**
   * Whether the card lifts and leans toward the pointer over it, as a card in a hand that the
   * viewer can drag. The "Reduced motion" setting leaves it out.
   */
  readonly tilts?: boolean;

  /**
   * The number of cards under the card, such as on a play stack. A card drawn in 3D shows them as a
   * pile under it.
   */
  readonly pile?: number;
}

/** The color that stands for a clue on the screen: its own color, or white for a rank. */
export function getClueMarkerColor(marker: ClueMarkerView): string {
  return marker.type === "color" ? marker.fill : "white";
}

/**
 * The size of the animal on a clue token, per the token's width. It is smaller than a number, since
 * an emoji fills its whole box, and it must fit inside the white ring.
 */
const CLUE_EMOJI_FONT_PER_SIZE = 0.55;

/**
 * The text on a clue token: the clue's number, the animal of a hidden clue, and none for a color.
 */
export function getClueMarkerLabel(marker: ClueMarkerView): string {
  switch (marker.type) {
    case "color": {
      return "";
    }

    case "rank": {
      return marker.label;
    }

    case "sound": {
      return marker.emoji;
    }
  }
}

/** The size of the badge on the edge of a clue token, per the token's width. */
const CLUE_BADGE_SIZE_PER_SIZE = 0.5;

/** A badge on the lower-right edge of a clue token: a light mark on dark ink, or a fill. */
function ClueBadge({
  badge,
  size,
}: {
  readonly badge: ClueBadgeView;
  readonly size: number;
}): React.JSX.Element {
  const badgeSize = size * CLUE_BADGE_SIZE_PER_SIZE;
  return (
    <span
      className="tw:absolute tw:box-border tw:flex tw:items-center tw:justify-center tw:rounded-full tw:border-2 tw:border-solid tw:border-white tw:bg-card-ink tw:font-black tw:leading-none tw:text-white"
      style={{
        right: -badgeSize * 0.3,
        bottom: -badgeSize * 0.15,
        width: badgeSize,
        height: badgeSize,
        fontSize: badgeSize * 0.75,
        ...(badge.type === "fill" && { background: badge.fill }),
      }}
    >
      {badge.type === "mark" && (
        <span className="tw:block tw:[text-box:trim-both_cap_alphabetic]">
          {badge.mark}
        </span>
      )}
    </span>
  );
}

/**
 * The shape of a clue token, in a box 100 units wide: a disc with a point under it. The sides of
 * the point touch the disc at a tangent, so that the outline runs smoothly from one to the other.
 */
const PIN_RADIUS = 50;
const PIN_TIP_Y = 120;
const PIN_PATH = (() => {
  const cos = PIN_RADIUS / (PIN_TIP_Y - PIN_RADIUS);
  const x = PIN_RADIUS * Math.sqrt(1 - cos * cos);
  const y = PIN_RADIUS + PIN_RADIUS * cos;
  return `M ${PIN_RADIUS} ${PIN_TIP_Y} L ${PIN_RADIUS - x} ${y} A ${PIN_RADIUS} ${PIN_RADIUS} 0 1 1 ${PIN_RADIUS + x} ${y} Z`;
})();

/** The shape of a clue token without a point: only the disc, in the same units. */
const DOT_PATH = `M 0 ${PIN_RADIUS} A ${PIN_RADIUS} ${PIN_RADIUS} 0 1 1 ${2 * PIN_RADIUS} ${PIN_RADIUS} A ${PIN_RADIUS} ${PIN_RADIUS} 0 1 1 0 ${PIN_RADIUS} Z`;

/** The radius of the disc in the clue's color, inside the white ring, in the same units. */
const PIN_DISC_RADIUS = 40;

/** The width of the dark outline around a clue token, in CSS pixels. */
const PIN_OUTLINE_WIDTH = 2;

/** How many dashes and gaps, together, go around the dashed ring of a chop-moved card's token. */
const RING_DASH_COUNT = 12;
const RING_DASH_DEGREES = 360 / RING_DASH_COUNT;
const RING_DASH_LENGTH =
  (Math.PI * (PIN_RADIUS + PIN_DISC_RADIUS)) / RING_DASH_COUNT;

/**
 * A token that sits on the top edge of a card that a clue touched, with a point toward the card. On
 * a card that an earlier clue touched too, it is a smaller dot without a point. The "data-"
 * attributes let it land on the card when the clue is given (see "cardMotion.ts").
 */
function ClueMarker({
  marker: { marker, touchedBefore, chopMoved = false },
  width,
  hidden = false,
  preview = false,
  reducedMotion,
}: {
  readonly marker: CardClueMarker;
  readonly width: number;

  /** Whether the token fades out, as the real token does while the viewer chooses a clue. */
  readonly hidden?: boolean;

  /**
   * Whether the token shows what a clue that the viewer chooses in the menu would touch. It fades
   * in and out, and it does not land when a clue arrives.
   */
  readonly preview?: boolean;
  readonly reducedMotion: boolean;
}): React.JSX.Element {
  const ref = useRef<HTMLSpanElement>(null);
  // Only the token of a clue being chosen fades in and out. A real token comes and goes with the
  // turn that shows. The viewer chooses the clue, so the token appears only while the screen shows.
  useFade(ref, {
    reducedMotion: reducedMotion || !preview,
    fadesIn: true,
  });
  const fullSize = getClueTokenSize(width);
  const size = touchedBefore ? Math.round(fullSize * CLUE_DOT_SCALE) : fullSize;
  const partAboveCard = touchedBefore
    ? CLUE_DOT_PART_ABOVE_CARD
    : CLUE_TOKEN_PART_ABOVE_CARD;

  return (
    <span
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute tw:left-1/2 tw:z-10"
      data-clue-marker={preview ? undefined : true}
      ref={ref}
      style={{
        top: -size * partAboveCard,
        marginLeft: -size / 2,
        width: size,
        height: size,
        opacity: hidden ? 0 : 1,
        transition: reducedMotion ? undefined : getOpacityTransition(!hidden),
      }}
    >
      <ClueToken
        dashedRing={chopMoved && !touchedBefore}
        marker={marker}
        pointed={!touchedBefore}
        size={size}
      />
    </span>
  );
}

/** The width of a clue token for cards of a width, in CSS pixels. */
export function getClueTokenSize(cardWidth: number): number {
  return Math.round(cardWidth * CLUE_TOKEN_SIZE_PER_WIDTH);
}

/**
 * The inside of a clue token, which fills a positioned box `size` pixels square: a disc of the
 * clue's color, or a white disc with the clue's number. A `pointed` token has a point under it.
 */
export function ClueToken({
  marker,
  size,
  pointed = true,
  dashedRing = false,
}: {
  readonly marker: ClueMarkerView;
  readonly size: number;
  readonly pointed?: boolean;
  /** Whether the white ring around the clue's color is dashed, for a chop-moved card. */
  readonly dashedRing?: boolean;
}): React.JSX.Element {
  const label = getClueMarkerLabel(marker);
  const pinHeight = pointed ? PIN_TIP_Y : 2 * PIN_RADIUS;

  return (
    <>
      {/* One path for the whole outline, so that the disc and the point share it. The stroke is
          drawn first and is twice as wide, so the fill covers its inner half. */}
      <svg
        className="tw:absolute tw:top-0 tw:left-0 tw:overflow-visible tw:drop-shadow-[0_3px_8px_rgb(0_0_0/60%)]"
        height={(size * pinHeight) / (2 * PIN_RADIUS)}
        viewBox={`0 0 ${2 * PIN_RADIUS} ${pinHeight}`}
        width={size}
      >
        <path
          className="tw:fill-white tw:stroke-card-ink"
          d={pointed ? PIN_PATH : DOT_PATH}
          data-clue-ring={dashedRing ? "chopMoved" : undefined}
          paintOrder="stroke"
          strokeWidth={2 * PIN_OUTLINE_WIDTH}
          vectorEffect="non-scaling-stroke"
        />
        {/* Dark dashes over the white ring. A white gap sits over the point, so that the ring
            still flows into it. */}
        {dashedRing && (
          <circle
            className="tw:fill-none tw:stroke-card-ink"
            cx={PIN_RADIUS}
            cy={PIN_RADIUS}
            r={(PIN_RADIUS + PIN_DISC_RADIUS) / 2}
            strokeDasharray={RING_DASH_LENGTH}
            strokeWidth={PIN_RADIUS - PIN_DISC_RADIUS}
            transform={`rotate(${-RING_DASH_DEGREES / 2} ${PIN_RADIUS} ${PIN_RADIUS})`}
          />
        )}
        <circle
          cx={PIN_RADIUS}
          cy={PIN_RADIUS}
          r={PIN_DISC_RADIUS}
          style={{ fill: getClueMarkerColor(marker) }}
        />
      </svg>
      <span
        className="tw:absolute tw:inset-0 tw:flex tw:items-center tw:justify-center tw:font-extrabold tw:leading-none tw:text-card-ink"
        style={{ fontSize: size * 0.66 }}
      >
        {marker.type === "sound" ? (
          <AnimalEmoji
            emoji={marker.emoji}
            fontSize={size * CLUE_EMOJI_FONT_PER_SIZE}
          />
        ) : (
          label
        )}
        {marker.type === "color" && marker.symbol !== undefined && (
          <ColorSymbolView
            size={(size * PIN_DISC_RADIUS) / PIN_RADIUS}
            symbol={marker.symbol}
          />
        )}
      </span>
      {marker.type === "sound" && marker.badge !== undefined && (
        <ClueBadge badge={marker.badge} size={size} />
      )}
    </>
  );
}

/** What a badge in the bottom-left corner of a card stands for. */
type CardStatusBadge = "critical" | "invertedChop" | "trash" | "doubleDiscard";

/** What each badge in the corner of a card shows and means, in the site's tooltip style. */
const STATUS_BADGES = {
  critical: {
    label: "Last copy",
    tooltip: "The last copy of this card. Do not discard it.",
    className: "tw:bg-critical tw:text-white",
  },
  invertedChop: {
    label: "Inverted on chop",
    tooltip:
      "An inverted card on chop. A discard would play it, so do not discard it.",
    className: "tw:bg-inverted-chop tw:text-card-ink",
  },
  trash: {
    label: "Trash",
    tooltip: "Known trash. This card can never be played.",
    className: "tw:bg-card-ink tw:text-white",
  },
  doubleDiscard: {
    label: "Double discard",
    tooltip:
      "Double discard: this card could be the other copy of the card that was just discarded.",
    className: "tw:bg-double-discard tw:text-card-ink",
  },
} as const satisfies Record<
  CardStatusBadge,
  { label: string; tooltip: string; className: string }
>;

/** The size of the mark in a badge, such as the exclamation mark, per badge size. */
const BADGE_FONT_PER_SIZE = 0.73;

/** The style of a round badge in a corner of a card. */
function getBadgeStyle(
  width: number,
  corner: "topRight" | "topLeft" | "bottomLeft",
): React.CSSProperties {
  const inset = width * CORNER_INSET_PER_WIDTH;
  return {
    ...{
      topRight: {
        right: inset,
        top: inset,
      },
      topLeft: {
        left: inset,
        top: inset,
      },
      bottomLeft: {
        left: inset,
        bottom: inset,
      },
    }[corner],
    width: width * BADGE_SIZE_PER_WIDTH,
    height: width * BADGE_SIZE_PER_WIDTH,
    fontSize: width * BADGE_SIZE_PER_WIDTH * BADGE_FONT_PER_SIZE,
  };
}

/**
 * The badge in the bottom-left corner of a card, as on the classic screen. A red badge with an
 * exclamation mark shows the last copy of a card that is still needed. A dark badge with a trash
 * can shows a card that is known to be trash. With the H-Group conventions setting, a cyan badge
 * with a question mark shows a card that the next discard could lose, and a yellow badge with an
 * exclamation mark shows an inverted card on chop (see `CardView`).
 */
function StatusBadge({
  badge,
  width,
}: {
  readonly badge: CardStatusBadge;
  readonly width: number;
}): React.JSX.Element {
  const { label, tooltip, className } = STATUS_BADGES[badge];
  return (
    <span
      aria-label={label}
      className={`tw:absolute tw:flex tw:items-center tw:justify-center tw:rounded-full tw:font-extrabold ${className}`}
      // The badge is on a card that people click, so its tooltip waits like the card's buttons.
      ref={tooltipRef(tooltip)}
      role="img"
      style={{
        ...getBadgeStyle(width, "bottomLeft"),
        boxShadow: "0 0 0 1.5px white",
      }}
    >
      {(badge === "critical" || badge === "invertedChop") && (
        <ExclamationMark />
      )}
      {badge === "trash" && <TrashCan />}
      {badge === "doubleDiscard" && (
        <i aria-hidden="true" className="fas fa-question" />
      )}
    </span>
  );
}

/** The badge that a card shows in its bottom-left corner, if any. */
function getStatusBadge(
  critical: boolean,
  invertedChop: boolean,
  trashIcon: boolean,
  doubleDiscard: boolean,
): CardStatusBadge | undefined {
  if (critical) {
    return "critical";
  }
  if (invertedChop) {
    return "invertedChop";
  }
  if (trashIcon) {
    return "trash";
  }
  return doubleDiscard ? "doubleDiscard" : undefined;
}

/** The height of the trash can in the badge of a trash card, per badge size. */
const TRASH_CAN_HEIGHT_PER_SIZE = 0.62;

/**
 * The trash can in the badge of a trash card: the Font Awesome "trash-can" icon. It is drawn rather
 * than typed, because the font's glyph reaches above its box and snaps to whole pixels, so that it
 * sits too high in a small badge. The view box holds only the icon, so that the badge centers it.
 */
function TrashCan(): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      className="tw:fill-current"
      style={{ height: `${TRASH_CAN_HEIGHT_PER_SIZE * 100}%` }}
      viewBox="0 -16 448 528"
    >
      <path d="M136.7 5.9C141.1-7.2 153.3-16 167.1-16l113.9 0c13.8 0 26 8.8 30.4 21.9L320 32 416 32c17.7 0 32 14.3 32 32s-14.3 32-32 32L32 96C14.3 96 0 81.7 0 64S14.3 32 32 32l96 0 8.7-26.1zM32 144l384 0 0 304c0 35.3-28.7 64-64 64L96 512c-35.3 0-64-28.7-64-64l0-304zm88 64c-13.3 0-24 10.7-24 24l0 192c0 13.3 10.7 24 24 24s24-10.7 24-24l0-192c0-13.3-10.7-24-24-24zm104 0c-13.3 0-24 10.7-24 24l0 192c0 13.3 10.7 24 24 24s24-10.7 24-24l0-192c0-13.3-10.7-24-24-24zm104 0c-13.3 0-24 10.7-24 24l0 192c0 13.3 10.7 24 24 24s24-10.7 24-24l0-192c0-13.3-10.7-24-24-24z" />
    </svg>
  );
}

/**
 * The exclamation mark in the badge of a critical card, in the badge's box of 100 units, in the
 * badge's text color. It is drawn rather than typed, so that a wide gap keeps the dot apart from
 * the bar, as on the classic screen. Otherwise, the mark looks like a line on a small card.
 */
const EXCLAMATION_MARK = {
  barTop: 17,
  barBottom: 55,
  barTopHalfWidth: 9,
  barBottomHalfWidth: 6,
  dotY: 77,
  dotRadius: 9,
} as const;

function ExclamationMark(): React.JSX.Element {
  const {
    barTop,
    barBottom,
    barTopHalfWidth,
    barBottomHalfWidth,
    dotY,
    dotRadius,
  } = EXCLAMATION_MARK;
  return (
    <svg aria-hidden="true" className="tw:size-full" viewBox="0 0 100 100">
      {/* A bar that narrows toward the dot. A thin stroke rounds its corners. */}
      <path
        className="tw:fill-current tw:stroke-current"
        d={`M ${50 - barTopHalfWidth} ${barTop} H ${50 + barTopHalfWidth} L ${50 + barBottomHalfWidth} ${barBottom} H ${50 - barBottomHalfWidth} Z`}
        strokeLinejoin="round"
        strokeWidth={4}
      />
      <circle className="tw:fill-current" cx={50} cy={dotY} r={dotRadius} />
    </svg>
  );
}

/** The size of the mark over a card from a note, such as a trash can, per card width. */
const NOTE_MARK_SIZE_PER_WIDTH = 0.7;

/** How opaque the mark over a card is, so that the possibilities under it stay readable. */
const NOTE_MARK_OPACITY = 0.6;

/**
 * The icon and the description of each mark from a note. The trash can is the same icon as the one
 * on the discard pile.
 */
const NOTE_MARK_ICONS = {
  trash: {
    icon: "fa-trash-can",
    label: "Marked as trash",
  },
  fix: {
    icon: "fa-wrench",
    label: "Marked as needing a fix",
  },
  spook: {
    icon: "fa-ghost",
    label: "Marked as spooked",
  },
  exclamationMark: {
    icon: "fa-exclamation",
    label: "Marked with !",
  },
  questionMark: {
    icon: "fa-question",
    label: "Marked with ?",
  },
} as const satisfies Record<NoteMark, { icon: string; label: string }>;

/**
 * The large marks over a card from keywords in the viewer's note, such as a trash can for "kt", as
 * on the classic screen. They cover the possibilities, so that a mark is never hidden. Several
 * marks sit side by side and share the size of one, so that they do not cover each other.
 */
function NoteMarkIcons({
  marks,
  width,
}: {
  readonly marks: readonly NoteMark[];
  readonly width: number;
}): React.JSX.Element {
  return (
    <div className="tw:pointer-events-none tw:absolute tw:inset-0 tw:flex tw:items-center tw:justify-center">
      {marks.map((mark) => {
        const { icon, label } = NOTE_MARK_ICONS[mark];
        return (
          <i
            aria-label={label}
            className={`fas ${icon} tw:text-card-ink`}
            key={mark}
            role="img"
            style={{
              fontSize: (width * NOTE_MARK_SIZE_PER_WIDTH) / marks.length,
              opacity: NOTE_MARK_OPACITY,
            }}
          />
        );
      })}
    </div>
  );
}

/** The radius of the dot on an unread note, in the note's box of 100 units. */
const NOTE_UNREAD_DOT_RADIUS = 26;

/** How far the sticky note on a card with a note turns, so that it looks stuck on by hand. */
const NOTE_TILT_DEGREES = 8;

/**
 * A sticky note on the top-right corner of a card that has a note, where the classic screen shows
 * its note icon. It is a slip of paper with a folded corner and a few lines of writing. When the
 * note decides what the card shows, a pencil lies across it, as on the classic screen. A dot on its
 * corner shows a spectator a note that changed since they last read it. The card itself shows the
 * note on hover, so the slip has no tooltip of its own.
 */
function NoteBadge({
  width,
  pencil,
  unread,
  reducedMotion,
}: {
  readonly width: number;
  readonly pencil: boolean;
  readonly unread: boolean;
  readonly reducedMotion: boolean;
}): React.JSX.Element {
  const size = width * BADGE_SIZE_PER_WIDTH;
  return (
    <svg
      aria-label="Note"
      className="tw:pointer-events-none tw:absolute tw:overflow-visible tw:drop-shadow-[0_1px_2px_rgb(0_0_0/45%)]"
      height={size}
      role="img"
      style={{
        ...getBadgeStyle(width, "topRight"),
        transform: `rotate(${NOTE_TILT_DEGREES}deg)`,
      }}
      viewBox="0 0 100 100"
      width={size}
    >
      {/* The paper, without the corner that is folded under. */}
      <path
        className="tw:fill-card-note tw:stroke-card-ink"
        d="M 6 6 H 94 V 68 L 68 94 H 6 Z"
        strokeLinejoin="round"
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />
      {/* The back of the folded corner. */}
      <path
        className="tw:fill-card-note-fold tw:stroke-card-ink"
        d="M 94 68 L 68 68 L 68 94 Z"
        strokeLinejoin="round"
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />
      {/* The writing. The last line stops before the fold. */}
      <path
        className="tw:stroke-card-ink/60"
        d="M 22 28 H 78 M 22 46 H 72 M 22 64 H 52"
        strokeLinecap="round"
        strokeWidth={9}
      />
      {pencil && <Pencil />}
      {/* A spectator has not read the note since it changed. The dot has the color of the chat's
          count of unread messages. It fades out when the spectator reads the note. */}
      <circle
        className="tw:fill-clue tw:stroke-card-ink"
        cx={94}
        cy={6}
        data-note-unread={unread ? true : undefined}
        r={NOTE_UNREAD_DOT_RADIUS}
        strokeWidth={1.5}
        style={{
          opacity: unread ? 1 : 0,
          transition: reducedMotion ? undefined : getOpacityTransition(unread),
        }}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/**
 * The outline of a pencil that lies along the x axis, with its point at the origin: a cone of wood
 * with a graphite tip, a body, and a cap at the end.
 */
const PENCIL = {
  length: 92,
  halfThickness: 9,
  coneEnd: 22,
  tipEnd: 8,
  capStart: 82,
} as const;

/** The width of the pencil's outline, in the note's box of 100 units, inside and outside. */
const PENCIL_OUTLINE_WIDTH = 7;

/** A pencil that lies across the sticky note, in the note's box of 100 units, point down-left. */
function Pencil(): React.JSX.Element {
  const { length, halfThickness, coneEnd, tipEnd, capStart } = PENCIL;
  const tipHalf = (halfThickness * tipEnd) / coneEnd;
  return (
    <g transform={`translate(50 54) rotate(-45) translate(${-length / 2} 0)`}>
      {/* One path for the whole outline, so that it does not break where the parts meet. The stroke
          is drawn first and is twice as wide, so the parts cover its inner half. */}
      <path
        className="tw:fill-card-ink tw:stroke-card-ink"
        d={`M 0 0 L ${coneEnd} ${-halfThickness} H ${length} V ${halfThickness} H ${coneEnd} Z`}
        paintOrder="stroke"
        strokeLinejoin="round"
        // The outline grows with the note, so that it does not cover a small pencil.
        strokeWidth={PENCIL_OUTLINE_WIDTH}
      />
      <path
        className="tw:fill-card-note"
        d={`M ${tipEnd} ${-tipHalf} L ${coneEnd} ${-halfThickness} V ${halfThickness} L ${tipEnd} ${tipHalf} Z`}
      />
      <rect
        className="tw:fill-clue"
        height={2 * halfThickness}
        width={capStart - coneEnd}
        x={coneEnd}
        y={-halfThickness}
      />
    </g>
  );
}

/** Describes a card for screen readers. */
export function describeCard(
  variant: Variant,
  suitIndex: SuitIndex | undefined,
  rank: Rank | undefined,
): string {
  const suitName =
    suitIndex === undefined ? undefined : variant.suits[suitIndex]?.displayName;
  const rankLabel = rank === undefined ? undefined : getRankLabel(rank);
  return suitName === undefined && rankLabel === undefined
    ? "Unknown card"
    : [suitName ?? "Unknown suit", rankLabel ?? "of unknown rank"].join(" ");
}

/**
 * The border of a card whose note marks it as finessed, chop moved, or allowed to be discarded. It
 * is drawn like the border of a clued card, in the colors of the classic screen.
 */
const NOTE_BORDER_CLASSES = {
  finessed: "tw:ring-4 tw:ring-finesse tw:inset-ring-2 tw:inset-ring-card-ink",
  chopMoved:
    "tw:ring-4 tw:ring-chop-move tw:inset-ring-2 tw:inset-ring-card-ink",
  discardPermission:
    "tw:ring-4 tw:ring-discard-permission tw:inset-ring-2 tw:inset-ring-card-ink",
} as const satisfies Record<NoteBorder, string>;

/** The space between the suit's letter and the rank in colorblind mode, in the card's own units. */
const SUIT_LETTER_GAP = 14;

/**
 * How large the rank and the suit's letter are in colorblind mode, compared to a rank alone. They
 * are smaller, as on the classic screen, so that the pips fit between the two corners.
 */
const COLORBLIND_LABEL_SCALE = 0.75;

/** How far the bottom of the smaller label of colorblind mode is from the card's top edge. */
const COLORBLIND_LABEL_BOTTOM_PER_WIDTH =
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
function getRankInk(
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
      style={{ borderRadius: width * CARD_CORNER_PER_WIDTH }}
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
function getDirectionArrow(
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
function DirectionArrow({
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
function InvertedSign({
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

/** What a card drawn in 3D prints on its face, from what the flat card shows (see "card3d.ts"). */
function getCard3dArt({
  variant,
  suit,
  rank,
  colorblindMode,
  width,
  showsBack,
  pipScale,
  pipsCenterY,
  cornerParts,
  ink,
}: {
  readonly variant: Variant;
  readonly suit: Suit | undefined;
  readonly rank: Rank | undefined;
  readonly colorblindMode: boolean;
  readonly width: number;
  readonly showsBack: boolean;
  readonly pipScale: number;
  readonly pipsCenterY: number;
  readonly cornerParts: readonly CornerPart[];
  readonly ink: string | undefined;
}): Card3dArt {
  let background: readonly string[];
  if (suit === undefined) {
    background = [resolveColor("var(--card-face-unknown)")];
  } else if (suit.fillColors === undefined) {
    background = [
      resolveColor(
        getFaceColors(variant, suit, rank, colorblindMode).background
          ?? "white",
      ),
    ];
  } else {
    background = suit.fillColors.map((color) =>
      resolveColor(`color-mix(in srgb, ${color} ${FACE_TINT_PERCENT}%, white)`),
    );
  }

  const border = getFaceBorderColors(suit, colorblindMode).map(resolveColor);

  const unitsPerPixel = CARD_W / width;
  const pips =
    suit === undefined
      ? []
      : getFacePips(rank).map((pip) => ({
          x: CARD_W / 2 + CARD_W * pipScale * pip.x,
          y: pipsCenterY * unitsPerPixel + CARD_W * pipScale * pip.y,
          size: CARD_W * pipScale * pip.size,
        }));

  const outlineColor = resolveColor("var(--card-ink)");
  const labelInk = (
    getRankInk(variant, suit, rank) ?? [ink ?? outlineColor]
  ).map(resolveColor);
  const label =
    cornerParts.length === 0
      ? undefined
      : {
          parts: cornerParts.map((part) => ({
            path: part.glyph.path,
            x: part.x,
            y: part.y,
            scale: part.scale,
            turnedOver: part.turnedOver,
            inkTop: part.glyph.top,
            inkBottom: part.glyph.bottom,
          })),
          ink: labelInk,
          outlineWidth: RANK_OUTLINE_WIDTH,
          outlineColor,
        };

  const key = [
    showsBack ? "back" : "face",
    variant.name,
    suit?.name,
    background.join(" "),
    border.join(" "),
    pips
      .map(
        (pip) =>
          `${pip.x.toFixed(1)},${pip.y.toFixed(1)},${pip.size.toFixed(1)}`,
      )
      .join(" "),
    label === undefined
      ? ""
      : `${cornerParts.map((part) => `${part.character} ${part.x.toFixed(1)},${part.y.toFixed(1)},${part.scale} ${part.turnedOver}`).join(" ")} ${label.ink.join(" ")}`,
  ].join("|");
  return {
    key,
    back: showsBack,
    background,
    border,
    edge: border.at(-1),
    suit,
    variant,
    pips,
    label,
  };
}

/** The distance in which the perspective of a leaning card works, in CSS pixels. */
export const CARD_PERSPECTIVE_PIXELS = 700;

/** How far a card under the pointer leans at its edges, in degrees. */
const TILT_DEGREES = {
  x: 11,
  y: 13,
} as const;

/** How far a card under the pointer lifts toward the viewer, as a fraction of its width. */
const TILT_LIFT_PER_WIDTH = 0.2;

/**
 * How far a 3D card in a hand tips its top back at rest, in degrees, as if it stood a little up
 * from the table toward the player.
 */
const REST_LEAN_DEGREES = 14;

const FLAT_POSE = {
  rotateX: 0,
  rotateY: 0,
  lift: 0,
} as const satisfies Card3dPose;

/** The CSS transform of a card that leans in a pose. */
function getLeanTransform({ rotateX, rotateY, lift }: Card3dPose): string {
  return `perspective(${CARD_PERSPECTIVE_PIXELS}px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) translateZ(${lift}px)`;
}

/** The colors of the border around a card face of a suit, as on a classic card. */
function getFaceBorderColors(
  suit: Suit | undefined,
  colorblindMode: boolean,
): readonly string[] {
  if (suit === undefined) {
    return [];
  }
  const colors = suit.fillColors ?? [
    colorblindMode ? suit.fillColorblind : suit.fill,
  ];
  return colors.map(
    (color) => `color-mix(in srgb, ${color} ${FACE_BORDER_PERCENT}%, white)`,
  );
}

/** The front of a card, as it shows in a hand, on a play stack, or in the discard pile. */
export function CardFace({
  variant,
  colorblindMode,
  suitIndex,
  rank,
  width,
  clued = false,
  critical = false,
  trash = false,
  noteBorder,
  noteMarks = [],
  trashIcon = false,
  note = false,
  noteUnread = false,
  identityFromNote = false,
  raiseClued = false,
  highlighted = false,
  pips,
  showPossibleCards = false,
  openPossibleCards = false,
  blank = false,
  hidden = false,
  doubleDiscard = false,
  invertedChop = false,
  suitLetterHidden = false,
  stackDirection,
  clueMarker,
  clueMarkerHidden = false,
  previewMarker,
  reducedMotion = false,
  inHand = false,
  tilts = false,
  pile = 0,
}: CardFaceProps): React.JSX.Element {
  const suit = suitIndex === undefined ? undefined : variant.suits[suitIndex];
  const faceColors = getFaceColors(variant, suit, rank, colorblindMode);
  // A card of known rank and unknown suit shows a question mark for its suit, as on the classic
  // screen.
  let suitLetter: string | undefined;
  if (colorblindMode && !suitLetterHidden) {
    if (suit !== undefined) {
      suitLetter = getSuitAbbreviationForVariant(suit, variant);
    } else if (rank !== undefined) {
      suitLetter = UNKNOWN_SUIT_ABBREVIATION;
    }
  }
  const height = width * CARD_HEIGHT_PER_WIDTH;
  const bubble = pips?.bubble;
  const [hovered, setHovered] = useState(false);
  // A callback ref keeps the bubble on the face that is on the page.
  const [faceElement, setFaceElement] = useState<HTMLDivElement | null>(null);
  // The browser can miss a "pointerleave", such as when the pointer moves fast while the spacebar
  // goes up and down. Then the card would open its bubble on every press of the spacebar. So, when
  // the bubble can open, the card checks that the pointer is still over it.
  useLayoutEffect(() => {
    if (
      showPossibleCards
      && faceElement !== null
      && !faceElement.matches(":hover")
    ) {
      setHovered(false);
    }
  }, [showPossibleCards, faceElement]);
  const raise = clued && raiseClued ? width * CLUED_RAISE_PER_WIDTH : 0;

  // A card in a hand leans toward the pointer. The pointer moves often, so the card changes its
  // styles directly, without a render.
  const canTilt = tilts && !reducedMotion;
  const tiltRef = useRef<HTMLDivElement>(null);

  // A card drawn in 3D leans in its own animation. Its badges and borders lean the same way.
  const control3d = useRef<Card3dControl>(null);
  // A card in a hand tips back a little at rest.
  const rest: Card3dPose = inHand
    ? {
        rotateX: REST_LEAN_DEGREES,
        rotateY: 0,
        lift: 0,
      }
    : FLAT_POSE;
  const restRef = useRef(rest);
  restRef.current = rest;

  function tilt(event: React.PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    const rotateX = (0.5 - y) * 2 * TILT_DEGREES.x;
    const rotateY = (x - 0.5) * 2 * TILT_DEGREES.y;
    const lift = width * TILT_LIFT_PER_WIDTH;
    const pose = {
      rotateX,
      rotateY,
      lift,
    };
    // The 3D card leans in its own animation, which also leans its badges and borders.
    control3d.current?.lean(pose);
  }

  function resetTilt() {
    control3d.current?.lean(restRef.current);
  }
  // A card that stops tilting, such as when the viewer turns on "Reduced motion", goes back to
  // rest.
  useEffect(() => {
    if (!canTilt) {
      resetTilt();
    }
  }, [canTilt]);

  const statusBadge = getStatusBadge(
    critical,
    invertedChop,
    trashIcon,
    doubleDiscard,
  );
  const arrow =
    suit === undefined || blank
      ? undefined
      : getDirectionArrow(variant, suit, stackDirection);
  const invertedSign =
    suit !== undefined && !blank && showsInvertedSign(suit, variant);

  // The rank shows again, turned over, in the bottom-right corner, as on a playing card, unless
  // something else is there. The pips are then in the middle of the card, smaller, so that they
  // stay clear of both ranks. Otherwise they are in the middle of the space under the rank.
  const showTurnedOver =
    pips === undefined && arrow === undefined && !invertedSign;
  // In colorblind mode, the label is wide enough to reach over the pips in the middle column, so
  // the pips shrink further to fit between the two labels.
  const labelBottom =
    width
    * ((suitLetter === undefined
      ? RANK_BOTTOM_PER_WIDTH
      : COLORBLIND_LABEL_BOTTOM_PER_WIDTH)
      + RANK_PIP_GAP_PER_WIDTH);
  const pipsTop = rank === undefined || showTurnedOver ? 0 : labelBottom;
  const pipsBottom =
    rank === undefined || showTurnedOver
      ? height
      : height - width * CORNER_INSET_PER_WIDTH;
  const pipsCenterY = (pipsTop + pipsBottom) / 2;
  let pipScale = 1;
  if (rank !== undefined && showTurnedOver) {
    pipScale = PIP_SCALE_BETWEEN_RANKS;
    if (suitLetter !== undefined) {
      const pipsHeightPerScale =
        width
        * Math.max(
          ...getFacePips(rank).map((pip) => 2 * Math.abs(pip.y) + pip.size),
        );
      pipScale = Math.min(
        pipScale,
        (height - 2 * labelBottom) / pipsHeightPerScale,
      );
    }
  }

  // Clued cards get a thick border in the clue color, with a dark line inside it so that it stands
  // out against faces of a similar color. Other cards get a dark line and a shadow, so that they
  // stand out against the green felt. Cards that a chosen clue would touch get a white outline
  // outside of it (see the outline's layer below).
  let border = "tw:ring-1 tw:ring-black/45";
  if (clued) {
    border = "tw:ring-4 tw:ring-clue tw:inset-ring-2 tw:inset-ring-card-ink";
  } else if (noteBorder !== undefined) {
    border = NOTE_BORDER_CLASSES[noteBorder];
  }
  // A card with a "blank" note, and a card that the viewer cannot see, show their back, as on the
  // classic screen.
  const showsBack = blank || hidden;

  // The label in the corner is printed on the 3D card, so that it fades with the card.
  const cornerParts = getCornerParts({
    rank,
    deceptiveRank:
      suitIndex === undefined
        ? undefined
        : getDeceptiveRank(variant, suitIndex, rank),
    suitLetter,
    variantSuitLetters: getSuitAbbreviations(variant),
    showTurnedOver,
  });
  const art3d = getCard3dArt({
    variant,
    suit,
    rank,
    colorblindMode,
    width,
    showsBack,
    pipScale,
    pipsCenterY,
    cornerParts,
    ink: faceColors.ink,
  });
  // The 3D card paints the face, so the face's element has no paint.
  const flatStyle: React.CSSProperties = { color: faceColors.ink };
  // The card's own lean also moves its badges and borders. A card drawn in 3D leans its badges and
  // borders in the same frame as the card, with one animation (see "Card3d.tsx"), so that they
  // never come apart. Only its rise, which is the same for the card and its layers, is a CSS
  // transition.
  const leanStyle: React.CSSProperties = {
    transform: `var(--card-tilt, ${getLeanTransform(rest)})`,
    translate: `0 ${-raise}px`,
  };
  // A card drawn in 3D shows its edge as a strip under its face (see "card3d.ts"). Its borders go
  // around the face and the strip, so that they do not cover the strip.
  const edgeHeight = width * CARD_3D_EDGE_PER_WIDTH;

  const face = (
    <div
      className={`tw:relative tw:shrink-0 ${CARD_RISE_CLASS}`}
      data-card-blank={blank ? true : undefined}
      // A played card that its holder did not know turns over on its way to the stack (see
      // "playMotion.ts").
      data-card-face
      data-card-unknown={
        suitIndex === undefined || rank === undefined ? true : undefined
      }
      // The label is printed on the 3D card, so the page names it here.
      data-corner-label={cornerParts
        .filter((part) => !part.turnedOver)
        .map((part) => part.character)
        .join("")}
      // The card tracks the pointer even without a bubble, so that the bubble opens when the card
      // gets one under the pointer, such as when the viewer holds the pointer down on a hand to see
      // its holder's view. A touch has no hover. The hand opens the bubble of the card under a
      // finger that holds it (`openPossibleCards`). A finger that taps a card can also leave
      // without a "pointerleave", and the card would then open its bubble on the next press
      // anywhere.
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") {
          setHovered(true);
        }
      }}
      onPointerLeave={() => {
        setHovered(false);
        resetTilt();
      }}
      onPointerMove={
        canTilt
          ? (event) => {
              // A card that the viewer drags passes over the other cards, which stay still.
              if (event.buttons !== 0) {
                resetTilt();
              } else if (event.pointerType !== "touch") {
                tilt(event);
              }
            }
          : undefined
      }
      ref={setFaceElement}
      style={{
        width,
        height,
        borderRadius: width * CARD_CORNER_PER_WIDTH,
        ...flatStyle,
        ...leanStyle,
        opacity: trash ? TRASH_CARD_OPACITY : 1,
      }}
    >
      {/* The border and its dark inner line go around the strip too, so that they touch. */}
      <div
        aria-hidden="true"
        className={`tw:pointer-events-none tw:absolute tw:inset-x-0 tw:top-0 ${border}`}
        style={{
          bottom: -edgeHeight,
          borderRadius: width * CARD_CORNER_PER_WIDTH,
        }}
      />
      {suit !== undefined && suit.clueColors.length > 1 && (
        <DualColorTriangles
          colorblindMode={colorblindMode}
          colors={suit.clueColors}
          width={width}
        />
      )}

      {arrow !== undefined && suit !== undefined && (
        <DirectionArrow
          colorblindMode={colorblindMode}
          direction={arrow}
          suit={suit}
        />
      )}

      {invertedSign && (
        <InvertedSign
          besideArrow={arrow !== undefined}
          colorblindMode={colorblindMode}
          suit={suit}
        />
      )}

      {statusBadge !== undefined && (
        <StatusBadge badge={statusBadge} width={width} />
      )}

      {note && (
        <NoteBadge
          pencil={identityFromNote}
          reducedMotion={reducedMotion}
          unread={noteUnread}
          width={width}
        />
      )}

      {pips !== undefined && (
        <Possibilities
          badgeShown={
            statusBadge !== undefined || arrow !== undefined || invertedSign
          }
          pips={pips}
          rankShown={rank !== undefined}
          variant={variant}
          width={width}
        />
      )}

      {noteMarks.length > 0 && (
        <NoteMarkIcons marks={noteMarks} width={width} />
      )}

      <PossibleCardsBubble
        anchor={faceElement}
        bubble={bubble}
        // A held card is drawn larger as it lifts, but its bubble stays the size of a card.
        cardWidth={width}
        colorblindMode={colorblindMode}
        open={(showPossibleCards && hovered) || openPossibleCards}
        variant={variant}
      />
    </div>
  );

  // A faded card lets the felt show through it. A blurred copy of the felt sits behind it, so that
  // the card blends into smooth green rather than into the texture. The wrapper is there for every
  // card, so that the face stays the same element when a card starts or stops being trash. A new
  // element would never get the "pointerleave" of the old one, and its bubble would stay open.
  return (
    <div className="tw:relative tw:shrink-0" ref={tiltRef}>
      {trash && (
        <div
          aria-hidden="true"
          className={`tw:pointer-events-none tw:absolute tw:inset-0 tw:backdrop-blur-lg tw:transition-transform ${CARD_RISE_TIMING_CLASS}`}
          style={{
            borderRadius: width * CARD_CORNER_PER_WIDTH,
            transform: `translateY(${-raise}px)`,
          }}
        />
      )}
      {/* A faded card blurs the felt behind it, but not its own art. */}
      <Card3d
        art={art3d}
        controlRef={control3d}
        onPose={(pose) => {
          tiltRef.current?.style.setProperty(
            "--card-tilt",
            getLeanTransform(pose),
          );
        }}
        opacity={trash ? TRASH_CARD_OPACITY : 1}
        perspective={CARD_PERSPECTIVE_PIXELS}
        pile={pile}
        raise={raise}
        rest={rest}
        width={width}
      />
      {face}
      {/* The white outline and the clue tokens are outside of the face, so that they do not fade
          with a trash card. They move with the face as it rises. The layer is there for every card,
          so that a token that goes away can fade out in it. */}
      <div
        aria-hidden="true"
        className={`tw:pointer-events-none tw:absolute tw:inset-0 ${CARD_RISE_CLASS}`}
        style={leanStyle}
      >
        {/* The outline is a layer of its own, so that it can fade in and out while the viewer
            changes the clue in the menu, as fast as a tooltip opens and closes. Only its opacity
            changes. */}
        <span
          className="tw:absolute tw:inset-x-0 tw:top-0 tw:outline-4 tw:outline-offset-4 tw:outline-white"
          style={{
            bottom: -edgeHeight,
            borderRadius: width * CARD_CORNER_PER_WIDTH,
            opacity: highlighted ? 1 : 0,
            transition: reducedMotion
              ? undefined
              : getOpacityTransition(highlighted),
          }}
        />
        {clueMarker !== undefined && (
          <ClueMarker
            hidden={clueMarkerHidden}
            marker={clueMarker}
            reducedMotion={reducedMotion}
            width={width}
          />
        )}
        {previewMarker !== undefined && (
          // The token of another clue is a new element, so that it fades in and the old one fades
          // out.
          <ClueMarker
            key={getClueMarkerLabel(previewMarker.marker)}
            marker={previewMarker}
            preview
            reducedMotion={reducedMotion}
            width={width}
          />
        )}
      </div>
    </div>
  );
}
