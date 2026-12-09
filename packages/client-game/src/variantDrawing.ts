// What a variant changes about how the game screens draw it.

import { getSuitPip } from "@hanabi-live/client-core/cardArt/drawPip.ts";
import type { Suit, Variant } from "@hanabi-live/game";
import {
  Pip,
  RECIPE_SUIT_FLAG_SEPARATOR,
  suitFlagSchema,
} from "@hanabi-live/game";

/**
 * Whether the elements in the corners of a card move inward. A dual-color suit shows its colors in
 * a triangle in the corner, which would overlap them (such as the note indicator).
 */
export function shouldOffsetCornerElements(variant: Variant): boolean {
  return variant.suits.some((suit) => suit.clueColors.length > 1);
}

/**
 * The Uno reverse sign on the cards of an inverted suit, as SVG path data centered on the origin:
 * the shape of the orange suit's pip (see "drawPipFunctions.ts"), two bent arrows that point to
 * opposite corners.
 */
export const INVERTED_SIGN = {
  path: [
    "M 0 -8.125 L 1.25 -6.875 L -3.75 -1.875 C -5 -0.625 -5 1.875 -3.75 3.125",
    "L -1.25 0.625 L 3.75 -4.375 L 5 -3.125 L 5 -8.125 Z",
    "M 0 8.125 L -1.25 6.875 L 3.75 1.875 C 5 0.625 5 -1.875 3.75 -3.125",
    "L 1.25 -0.625 L -3.75 4.375 L -5 3.125 L -5 8.125 Z",
  ].join(" "),
  width: 10,
  height: 16.25,
} as const;

/**
 * The size of the Uno reverse sign beside the arrow of a reversed suit, as a fraction of the
 * arrow's height. Alone, the sign is as tall as the arrow. Beside it, the sign is smaller, so that
 * both fit beside the pips of a card.
 */
export const INVERTED_SIGN_BESIDE_ARROW_SCALE = 0.6;

/**
 * Whether the cards of a suit show a small Uno reverse sign, which says that the suit is inverted.
 * The pips of the orange suit are this sign already, so its cards do not show it again.
 */
export function showsInvertedSign(suit: Suit, variant: Variant): boolean {
  return suit.inverted && getSuitPip(suit, variant).pip !== Pip.unoReverse;
}

/**
 * Whether the game screens show the names of the suits, since a glance would not tell them apart.
 */
export function shouldShowSuitNames(variant: Variant): boolean {
  // A dark suit looks like its light suit, and an "Ambiguous" suit is touched by a color whose name
  // it does not have. Thus, these suits are not easily identifiable at a glance, and we want to
  // show the suit names for the variant.
  const darkSuffix = `${RECIPE_SUIT_FLAG_SEPARATOR}${suitFlagSchema.enum.dark}`;
  const hasHardToIdentifySuit = variant.suits.some(
    (suit) =>
      suit.id.endsWith(darkSuffix)
      || (suit.clueColors.length === 1
        && suit.clueColors[0]?.name !== suit.name),
  );
  if (hasHardToIdentifySuit) {
    return true;
  }

  // Dual-color suits are not easily identifiable at a glance. Thus, we want to show the suit names
  // for the variant in this case.
  const hasSuitThatIsTouchedByTwoOrMoreClueColors = variant.suits.some(
    (suit) => suit.clueColors.length >= 2,
  );
  if (hasSuitThatIsTouchedByTwoOrMoreClueColors) {
    return true;
  }

  // If a variant has a reversed suit, or in "Up or Down" and "Sudoku" variants, we want to show the
  // suit names so that the stack directions and status are easily identifiable.
  const variantHasReversedSuits = variant.suits.some(
    (suit: Suit) => suit.reversed,
  );
  return variantHasReversedSuits || variant.upOrDown || variant.sudoku;
}
