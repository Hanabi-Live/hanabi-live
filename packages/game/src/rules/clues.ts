// Functions related to the clue objects themselves: converting, getting names, etc.

import { assertDefined } from "complete-common";
import { EVEN_CARD_RANKS, ODD_CARD_RANKS } from "../constants.ts";
import {
  EVEN_RANK_CLUE,
  MIN_RANK,
  ODD_RANK_CLUE,
  START_CARD_RANK,
} from "../generated/protocol.ts";
import type { Color } from "../interfaces/Color.ts";
import type { Suit } from "../interfaces/Suit.ts";
import type { Variant } from "../interfaces/Variant.ts";
import type { CardOrder } from "../types/CardOrder.ts";
import type { Clue } from "../types/Clue.ts";
import { newColorClue, newRankClue } from "../types/Clue.ts";
import type { ClueRank } from "../types/ClueRank.ts";
import type { ClueType } from "../types/ClueType.ts";
import type { ColorIndex } from "../types/ColorIndex.ts";
import type { HiddenClue, MsgClue } from "../types/HiddenClue.ts";
import type { Rank } from "../types/Rank.ts";
import type { SuitIndex } from "../types/SuitIndex.ts";
import type { ActionClue } from "../types/gameActions.ts";
import { getSpecialRank } from "./variants/variantIdentity.ts";

/** The clue's type, unless the server hid it from the recipient. */
export function getVisibleClueType(
  clue: MsgClue | HiddenClue,
): ClueType | undefined {
  return clue.type ?? clue.visibleType;
}

export function getClueName(
  clue: MsgClue | HiddenClue,
  variant: Variant,
): string {
  if (variant.cowAndPig) {
    switch (getVisibleClueType(clue)) {
      case "color": {
        return "Moo";
      }

      case "rank": {
        return "Oink";
      }

      case undefined: {
        break;
      }
    }
  }

  if (clue.type === undefined || variant.duck) {
    return "Quack";
  }

  if (variant.oddsAndEvens && clue.type === "rank") {
    if (clue.rank === ODD_RANK_CLUE) {
      return "Odd";
    }

    if (clue.rank === EVEN_RANK_CLUE) {
      return "Even";
    }
  }

  switch (clue.type) {
    case "color": {
      const color = variant.clueColors[clue.color];
      return color === undefined ? "Unknown" : color.name;
    }

    case "rank": {
      return clue.rank.toString();
    }
  }
}

/** The short label of a rank clue: "O" and "E" in "Odds and Evens" variants, else the rank. */
export function getRankClueLabel(variant: Variant, rank: ClueRank): string {
  if (variant.oddsAndEvens) {
    return rank === EVEN_RANK_CLUE ? "E" : "O";
  }
  return rank.toString();
}

/**
 * Convert a clue from the format used by the server to the format used by the client. On the
 * client, the color is a rich object. On the server, the color is a simple integer mapping.
 */
export function msgClueToClue(msgClue: MsgClue, variant: Variant): Clue {
  switch (msgClue.type) {
    case "color": {
      const color = variant.clueColors[msgClue.color];
      assertDefined(
        color,
        `Failed to get the variant clue color at index: ${msgClue.color}`,
      );

      return newColorClue(color);
    }

    case "rank": {
      return newRankClue(msgClue.rank);
    }
  }
}

/**
 * Convert a clue from the format used by the client to the format used by the server: the inverse
 * of `msgClueToClue`. Returns undefined for a color that is not a clue color of the variant. Colors
 * match by name, because a color object can come from another copy of the game data.
 */
export function clueToMsgClue(
  clue: Clue,
  variant: Variant,
): MsgClue | undefined {
  switch (clue.type) {
    case "color": {
      const colorIndex = variant.clueColors.findIndex(
        (color) => color.name === clue.value.name,
      );
      return colorIndex === -1
        ? undefined
        : {
            type: "color",
            color: colorIndex as ColorIndex,
          };
    }

    case "rank": {
      return {
        type: "rank",
        rank: clue.value,
      };
    }
  }
}

export function isCardTouchedByClue(
  variant: Variant,
  clue: Clue,
  cardSuitIndex: SuitIndex,
  cardRank: Rank,
): boolean {
  return (
    !touchesNothing(variant, clue.type)
    && doesCardMatchClue(variant, clue, cardSuitIndex, cardRank)
  );
}

/** Whether the clues of a type touch no card, as in Color Blind and Number Blind. */
function touchesNothing(variant: Variant, clueType: ClueType): boolean {
  return clueType === "color"
    ? variant.colorCluesTouchNothing
    : variant.rankCluesTouchNothing;
}

/**
 * Whether a card matches a clue: the clue would touch the card if the variant were not Color Blind
 * or Number Blind. A clue must match a card in the hand, unless the variant has Empty Clues. This
 * mirrors `does_card_match_clue` in the server engine.
 */
export function doesCardMatchClue(
  variant: Variant,
  clue: Clue,
  cardSuitIndex: SuitIndex,
  cardRank: Rank,
): boolean {
  const suit = variant.suits[cardSuitIndex];
  if (suit === undefined) {
    return false;
  }

  switch (clue.type) {
    case "color": {
      return doesCardMatchClueColor(variant, clue.value, suit, cardRank);
    }

    case "rank": {
      return doesCardMatchClueRank(
        variant,
        clue.value,
        cardSuitIndex,
        suit,
        cardRank,
      );
    }
  }
}

export function isCardTouchedByClueColor(
  variant: Variant,
  clueColor: Color,
  cardSuit: Suit,
  cardRank: Rank,
): boolean {
  return (
    !touchesNothing(variant, "color")
    && doesCardMatchClueColor(variant, clueColor, cardSuit, cardRank)
  );
}

/** Whether a card matches a color clue (see `doesCardMatchClue`). */
export function doesCardMatchClueColor(
  variant: Variant,
  clueColor: Color,
  cardSuit: Suit,
  cardRank: Rank,
): boolean {
  if (variant.synesthesia && !cardSuit.noClueRanks) {
    // A card matches if it would match a prism card, in addition to normal color matches. This
    // applies even to suits that color clues do not touch, such as White.
    const color = getColorForRank(variant, cardRank);
    if (color !== undefined && clueColor.name === color.name) {
      return true;
    }
  }

  if (cardSuit.allClueColors) {
    return true;
  }

  if (cardSuit.noClueColors) {
    return false;
  }

  const specialRank = getSpecialRank(variant, cardRank);
  if (specialRank !== undefined) {
    if (specialRank.allClueColors) {
      return true;
    }

    if (specialRank.noClueColors) {
      return false;
    }
  }

  if (cardSuit.prism) {
    const prismColor = getColorForPrismCard(variant, cardRank);
    return clueColor.name === prismColor.name;
  }

  const suitClueColorNames = cardSuit.clueColors.map(
    (suitClueColor) => suitClueColor.name,
  );
  return suitClueColorNames.includes(clueColor.name);
}

/**
 * The clue color that a rank contributes in Synesthesia variants and that touches a prism card of
 * the rank: the ranks cycle through the variant's clue colors in order.
 */
export function getColorForRank(
  variant: Variant,
  rank: number,
): Color | undefined {
  return variant.clueColors[(rank - MIN_RANK) % variant.clueColors.length];
}

/** The color that touches a prism card is contingent upon the card's rank. */
export function getColorForPrismCard(variant: Variant, rank: number): Color {
  // "START" cards count as rank 0, so they are touched by the final color.
  const prismColor =
    rank === START_CARD_RANK
      ? variant.clueColors.at(-1)
      : getColorForRank(variant, rank);
  assertDefined(
    prismColor,
    `Failed to get the color corresponding to a prism card of rank ${rank} for variant: ${variant.name}`,
  );

  return prismColor;
}

export function isCardTouchedByClueRank(
  variant: Variant,
  clueRank: ClueRank,
  cardSuitIndex: SuitIndex,
  cardSuit: Suit,
  cardRank: Rank,
): boolean {
  return (
    !touchesNothing(variant, "rank")
    && doesCardMatchClueRank(
      variant,
      clueRank,
      cardSuitIndex,
      cardSuit,
      cardRank,
    )
  );
}

/** Whether a card matches a rank clue (see `doesCardMatchClue`). */
export function doesCardMatchClueRank(
  variant: Variant,
  clueRank: ClueRank,
  cardSuitIndex: SuitIndex,
  cardSuit: Suit,
  cardRank: Rank,
): boolean {
  if (cardSuit.allClueRanks) {
    return true;
  }

  if (cardSuit.noClueRanks) {
    return false;
  }

  if (variant.funnels) {
    // Rank clues in Funnels also touch all lower-ranked cards.
    return cardRank <= clueRank;
  }

  if (variant.chimneys) {
    // Rank clues in Chimneys also touch all higher-ranked cards.
    return cardRank >= clueRank;
  }

  // Clue ranks in Odds and Evens can only be odd or even.
  if (variant.oddsAndEvens) {
    const touchedRanks: readonly number[] =
      clueRank === ODD_RANK_CLUE ? ODD_CARD_RANKS : EVEN_CARD_RANKS;
    return touchedRanks.includes(cardRank);
  }

  const specialRank = getSpecialRank(variant, cardRank);
  if (specialRank !== undefined) {
    if (specialRank.allClueRanks) {
      return true;
    }

    if (specialRank.noClueRanks) {
      return false;
    }

    if (specialRank.deceptive) {
      return clueRank === getDeceptiveClueRank(variant, cardSuitIndex);
    }
  }

  return clueRank === cardRank;
}

/**
 * The rank clue that touches the deceptive cards of a suit. It depends on the suit: the first suit
 * takes the lowest rank clue, the second suit the next one, and so on.
 */
export function getDeceptiveClueRank(
  variant: Variant,
  suitIndex: number,
): ClueRank | undefined {
  return variant.clueRanks[suitIndex % variant.clueRanks.length];
}

/** Whether a clue's receiver learns from it which cards it touches and what it says. */
export function shouldApplyClue(variant: Variant): boolean {
  return !variant.cowAndPig && !variant.duck;
}

/** The cards of the receiver's hand that a clue did not touch, which learn from it. */
export function getNegativeList(
  hand: readonly CardOrder[],
  action: ActionClue,
): readonly CardOrder[] {
  return action.ignoreNegative === true
    ? []
    : hand.filter((order) => !action.orders.includes(order));
}
