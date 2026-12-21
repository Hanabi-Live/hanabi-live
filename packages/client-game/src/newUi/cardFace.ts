// The colors and the sizes of a card's face that the card and its possible cards share.

import { START_CARD_RANK_LABEL } from "@hanabi-live/client-core/constants.ts";
import { useAppSelector } from "@hanabi-live/client-core/store.ts";
import type { Color, Rank, Suit, Variant } from "@hanabi-live/game";
import { START_CARD_RANK, getColorForPrismCard } from "@hanabi-live/game";

/**
 * How far the rank and the badges in the corners of a card are from its edges, as a fraction of its
 * width. It is the same from the side and from the top, so the corners look even.
 */
export const CORNER_INSET_PER_WIDTH = 0.09;

/** How much of a suit's color tints a card face. The rest is white. */
const FACE_TINT_PERCENT = 44;

/** How much of its rank's color a prism card's tint has. The rest is white, or black if dark. */
const PRISM_TINT_PERCENT = 50;

/** How much of a suit's color is in the rank and the possible ranks. The rest is black. */
const INK_PERCENT = 80;

/** The size of a badge in the corner of a card, per card width. */
export const BADGE_SIZE_PER_WIDTH = 0.2;

/** The fill of a clue color or of a suit of one color, in colorblind mode or not. */
export function getFill(
  color: Pick<Color, "fill" | "fillColorblind">,
  colorblindMode: boolean,
): string {
  return colorblindMode ? color.fillColorblind : color.fill;
}

/** The colors of a suit: the stops of its gradient, or its one fill. */
export function getSuitColors(
  suit: Suit,
  colorblindMode: boolean,
): readonly string[] {
  return suit.fillColors ?? [getFill(suit, colorblindMode)];
}

/** Mixes a color with white, for the face of a card. */
export function getFaceTint(color: string): string {
  return `color-mix(in srgb, ${color} ${FACE_TINT_PERCENT}%, white)`;
}

/** Darkens a suit's color, so that it reads on the light face of a card. */
export function getInk(color: string): string {
  return `color-mix(in srgb, ${color} ${INK_PERCENT}%, black)`;
}

/**
 * Returns the colors of a card face for a suit, or the colors of an unknown card. The colors that
 * come from the theme are classes, since the theme does not define them as CSS variables.
 */
export function getFaceColors(
  variant: Variant,
  suit: Suit | undefined,
  rank: Rank | undefined,
  colorblindMode: boolean,
): { className: string; background?: string; ink?: string } {
  if (suit === undefined) {
    return { className: "tw:bg-card-unknown tw:text-card-ink" };
  }

  if (suit.fillColors !== undefined) {
    const stops = suit.fillColors.map(getFaceTint);
    return {
      className: "tw:text-card-ink",
      background: `linear-gradient(135deg, ${stops.join(", ")})`,
    };
  }

  const fill = getFill(suit, colorblindMode);

  // A prism card is tinted with the color that touches it, which depends on its rank. As on the
  // classic screen, that color is first mixed evenly with white (or with black for a dark suit), so
  // that a prism card looks paler than a card of that color. A card of unknown rank uses the suit
  // color.
  let tint = fill;
  if (rank !== undefined && suit.prism) {
    const prismColor = getColorForPrismCard(variant, rank);
    const rankTint = getFill(prismColor, colorblindMode);
    const mixColor = suit.oneOfEach ? "black" : "white";
    tint = `color-mix(in srgb, ${rankTint} ${PRISM_TINT_PERCENT}%, ${mixColor})`;
  }

  return {
    className: "",
    background: getFaceTint(tint),
    ink: getInk(fill),
  };
}

export function getRankLabel(rank: Rank): string {
  return rank === START_CARD_RANK ? START_CARD_RANK_LABEL : rank.toString();
}

/** Whether the player turned on the "Colorblind mode" setting. */
export function useColorblindMode(): boolean {
  return useAppSelector((root) => root.session.settings.colorblindMode);
}
