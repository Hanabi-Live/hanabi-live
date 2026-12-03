// Rules related to properties of variants.

import type { SpecialRank, Variant } from "../../interfaces/Variant.ts";
import type { Rank } from "../../types/Rank.ts";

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

export function isColorMute(variant: Variant): boolean {
  return variant.clueColors.length === 0;
}

export function isNumberMute(variant: Variant): boolean {
  return variant.clueRanks.length === 0;
}

export function hasReversedSuits(variant: Variant): boolean {
  return variant.upOrDown || variant.suits.some((suit) => suit.reversed);
}
