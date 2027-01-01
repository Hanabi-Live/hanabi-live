// The token that a clue puts on the top edge of a card that it touched, and the symbol of a color
// that clue tokens and buttons show.

import { Pip } from "@hanabi-live/client-core/cardArt/Pip.tsx";
import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import { getOpacityFadeStyle } from "@hanabi-live/client-core/FadeLayer.tsx";
import { useRef } from "react";
import { AnimalEmoji } from "./AnimalEmoji.tsx";
import {
  CLUE_TOKEN_PART_ABOVE_CARD,
  CLUE_TOKEN_SIZE_PER_WIDTH,
} from "./layoutSizes.ts";
import { useFade } from "./motion.ts";
import type {
  CardClueMarker,
  ClueBadgeView,
  ClueMarkerView,
  ColorSymbol,
} from "./viewTypes.ts";

/**
 * The size of the dot on a card that an earlier clue touched too, as a fraction of the full token.
 * The dot has no point, so that the pins of the cards that the clue touches for the first time
 * stand out.
 */
const CLUE_DOT_SCALE = 0.8;

/** How much of the dot is above the card's top edge. It sits on the edge. */
const CLUE_DOT_PART_ABOVE_CARD = 0.5;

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

/** The color that stands for a clue on the screen: its own color, or white for a rank. */
export function getClueMarkerColor(marker: ClueMarkerView): string {
  return marker.type === "color" ? marker.fill : "white";
}

/**
 * The size of the animal on a clue token, per the token's width. It is smaller than a number, since
 * an emoji fills its whole box, and it must fit inside the white ring.
 */
const CLUE_EMOJI_FONT_PER_SIZE = 0.55;

/** The font size of the label of a clue on a token, such as its rank, per the token's width. */
const CLUE_LABEL_FONT_PER_SIZE = 0.66;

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

/**
 * How far the badge sticks out past the right and the bottom of the token, and its font size, per
 * the badge's width.
 */
const CLUE_BADGE = {
  outRight: 0.3,
  outBottom: 0.15,
  font: 0.75,
} as const;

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
        right: -badgeSize * CLUE_BADGE.outRight,
        bottom: -badgeSize * CLUE_BADGE.outBottom,
        width: badgeSize,
        height: badgeSize,
        fontSize: badgeSize * CLUE_BADGE.font,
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
export function ClueMarker({
  marker: { marker, touchedBefore, chopMoved = false },
  width,
  hidden = false,
  preview = false,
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
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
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
        ...getOpacityFadeStyle(!hidden, reducedMotion),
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
        style={{ fontSize: size * CLUE_LABEL_FONT_PER_SIZE }}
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
