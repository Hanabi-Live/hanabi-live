// The colors of the rank in the corner of a card, when they are not the suit's own colors. Both
// game screens use them.

import type { Rank, SpecialRank, Suit, Variant } from "@hanabi-live/game";
import {
  DARK_OMNI_SUIT_NAME,
  OMNI_SUIT_NAME,
  getColorForRank,
  getDeceptiveClueRank,
  getSpecialRank,
  getSuit,
} from "@hanabi-live/game";

/** One color, or the colors of a gradient from top to bottom. */
export type RankLabelFill =
  { readonly fill: string } | { readonly fillColors: readonly string[] };

/**
 * Returns the colors of the rank on a card, when its variant gives the rank other colors than its
 * suit:
 *
 * - In "Synesthesia" variants, the rank has the color that it adds to the card, unless it is
 *   inverted or every color clue touches it.
 * - A special rank of a variant (such as "Rainbow-Ones") has the colors of the suit whose clues it
 *   follows, such as the colors of a rainbow. An inverted rank (such as in "Orange-Ones") has the
 *   color of Orange, also in a suit with its own clue rules, such as Brown.
 *
 * Returns `undefined` for a rank that has its suit's colors.
 */
export function getRankLabelFill(
  variant: Variant,
  suit: Suit,
  rank: Rank | undefined,
): RankLabelFill | undefined {
  const specialRank =
    rank === undefined ? undefined : getSpecialRank(variant, rank);

  // An inverted rank has the color of Orange, as in other variants, since the order in which the
  // card plays matters more than the color clue of its rank. Every color clue touches a card of a
  // rank such as in "Rainbow-Ones", so the color clue of its rank tells nothing about it.
  const touchedByEveryColor =
    specialRank?.allClueColors === true && !suit.noClueColors;
  if (
    !touchedByEveryColor
    && variant.synesthesia
    && specialRank?.inverted !== true
  ) {
    // A card of unknown rank has no rank color. If the suit does not get clued by its rank, then
    // coloring the rank is misleading, so use the suit color.
    const rankColor =
      rank === undefined || suit.noClueRanks
        ? undefined
        : getColorForRank(variant, rank);
    if (rankColor !== undefined) {
      return { fill: rankColor.fill };
    }
    return suit.fillColors === undefined
      ? { fill: suit.fill }
      : { fillColors: suit.fillColors };
  }

  if (specialRank === undefined) {
    return undefined;
  }

  const specialSuitName = getSpecialRankSuitName(variant, specialRank, suit);
  if (specialSuitName === undefined) {
    return undefined;
  }

  const specialSuit = getSuit(specialSuitName);
  return specialSuit.fillColors === undefined
    ? { fill: specialSuit.fill }
    : { fillColors: specialSuit.fillColors };
}

/** The suit whose rule an inverted rank takes. */
const ORANGE_SUIT_NAME = "Orange";

/** The suit whose rule a special rank of a suit follows, such as "Rainbow", "Pink", or "Orange". */
function getSpecialRankSuitName(
  variant: Variant,
  specialRank: SpecialRank,
  suit: Suit,
): string | undefined {
  // An inverted rank changes the order in which the card plays, which matters more than how clues
  // touch it. The card itself still shows its suit's clue rules.
  if (specialRank.inverted) {
    return ORANGE_SUIT_NAME;
  }

  const allClueColors =
    suit.allClueColors || (specialRank.allClueColors && !suit.noClueColors);
  const noClueColors =
    suit.noClueColors || (specialRank.noClueColors && !suit.allClueColors);
  // Odds and Evens decides which cards a rank clue touches, unless the suit does, so the rank rule
  // of a special rank changes nothing.
  const rankRuleApplies = !variant.oddsAndEvens;
  const allClueRanks =
    suit.allClueRanks
    || (rankRuleApplies && specialRank.allClueRanks && !suit.noClueRanks);
  const noClueRanks =
    suit.noClueRanks
    || (rankRuleApplies && specialRank.noClueRanks && !suit.allClueRanks);
  const dark = suit.oneOfEach;

  if (allClueColors) {
    if (allClueRanks) {
      return dark ? DARK_OMNI_SUIT_NAME : OMNI_SUIT_NAME;
    }
    if (noClueRanks) {
      return dark ? "Cocoa Rainbow" : "Muddy Rainbow";
    }
    return dark ? "Dark Rainbow" : "Rainbow";
  }

  if (noClueColors) {
    if (allClueRanks) {
      return dark ? "Gray Pink" : "Light Pink";
    }
    if (noClueRanks) {
      return dark ? "Dark Null" : "Null";
    }
    return dark ? "Gray" : "White";
  }

  if (allClueRanks) {
    return dark ? "Dark Pink" : "Pink";
  }

  if (noClueRanks) {
    return dark ? "Dark Brown" : "Brown";
  }

  return undefined;
}

/**
 * Returns the rank that a card of a deceptive rank pretends to be in "Deceptive" variants, which
 * its corner shows beside its real rank. Returns `undefined` for other cards.
 */
export function getDeceptiveRank(
  variant: Variant,
  suitIndex: number,
  rank: Rank | undefined,
): Rank | undefined {
  const deceptive =
    rank !== undefined && getSpecialRank(variant, rank)?.deceptive === true;
  return deceptive ? getDeceptiveRankOfSuit(variant, suitIndex) : undefined;
}

/** The ranks of a variant that are deceptive, from the lowest to the highest. */
export function getDeceptiveRanks(variant: Variant): readonly Rank[] {
  return variant.specialRanks
    .filter((specialRank) => specialRank.deceptive)
    .map((specialRank) => specialRank.rank);
}

/**
 * Returns the rank that the cards of the deceptive ranks pretend to be in a suit of a "Deceptive"
 * variant. Returns `undefined` for a suit whose own rule decides which rank clues touch it, such as
 * Pink or Brown.
 */
export function getDeceptiveRankOfSuit(
  variant: Variant,
  suitIndex: number,
): Rank | undefined {
  const suit = variant.suits[suitIndex];
  const deceptive =
    getDeceptiveRanks(variant).length > 0
    && suit !== undefined
    && !suit.allClueRanks
    && !suit.noClueRanks;
  return deceptive ? getDeceptiveClueRank(variant, suitIndex) : undefined;
}
