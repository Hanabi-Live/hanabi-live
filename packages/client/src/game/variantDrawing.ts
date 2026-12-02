// What a variant changes about how the game screens draw it.

import type { Suit, Variant } from "@hanabi-live/game";
import { RECIPE_SUIT_FLAG_SEPARATOR, suitFlagSchema } from "@hanabi-live/game";

/**
 * Whether the elements in the corners of a card move inward. A dual-color suit shows its colors in
 * a triangle in the corner, which would overlap them (such as the note indicator).
 */
export function shouldOffsetCornerElements(variant: Variant): boolean {
  return variant.suits.some((suit) => suit.clueColors.length > 1);
}

/**
 * Whether the game screens show the names of the suits, since a glance would not tell them apart.
 */
export function shouldShowSuitNames(variant: Variant): boolean {
  // A dark suit looks like its light suit, and an "Ambiguous" suit is touched by a color whose name
  // it does not have. Thus, these suits are not easily identifiable from a glance, and we want to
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

  // Dual-color suits are not easily identifiable from a glance. Thus, we want to show the suit
  // names for the variant in this case.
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
