// Rules related to properties of variants.

import type { SpecialRank, Variant } from "../../interfaces/Variant.ts";
import type { Perspective } from "../../types/Perspective.ts";
import type { Rank } from "../../types/Rank.ts";
import type { SuitIndex } from "../../types/SuitIndex.ts";

export function isDualColor(variant: Variant): boolean {
  return variant.suits.some((suit) => suit.clueColors.length >= 2);
}

/** The special rule of a rank, if it has one. */
export function getSpecialRank(
  variant: Variant,
  rank: Rank,
): SpecialRank | undefined {
  return variant.specialRanks.find((special) => special.rank === rank);
}

/**
 * Whether a play request discards the card, and a discard request plays it, as for the cards of
 * Orange and of Orange-Ones.
 */
export function isCardInverted(
  variant: Variant,
  suitIndex: SuitIndex,
  rank: Rank,
): boolean {
  return (
    variant.suits[suitIndex]?.inverted === true
    || getSpecialRank(variant, rank)?.inverted === true
  );
}

export function isColorMute(variant: Variant): boolean {
  return variant.clueColors.length === 0;
}

export function isNumberMute(variant: Variant): boolean {
  return variant.clueRanks.length === 0;
}

export function hasReversedSuits(variant: Variant): boolean {
  return variant.upOrDown || variant.suits.some((suit) => suit.reversed);
}

/**
 * Whether the plays and misplays of the game are hidden, which they are for a seat in an ongoing
 * "Throw It in a Hole" game.
 */
export function hidesPlayResults(
  variant: Variant,
  perspective: Perspective,
): boolean {
  return perspective === "seat" && variant.throwItInAHole;
}
