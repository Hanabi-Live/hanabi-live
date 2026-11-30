// Each test compares the tooltip of a play stack with the clues that touch the cards of its suit by
// the rules.

import type { Color, Rank, SuitIndex, Variant } from "@hanabi-live/game";
import {
  getVariant,
  isCardTouchedByClueColor,
  isCardTouchedByClueRank,
} from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import { getSuitDescriptionHtml } from "./suitDescription.ts";

function suitIndexOf(variant: Variant, suitName: string): SuitIndex {
  const suitIndex = variant.suits.findIndex((suit) => suit.name === suitName);
  expect(suitIndex).not.toBe(-1);
  return suitIndex as SuitIndex;
}

/** The names of the color clues that touch a card, by the rules. */
function touchingColors(
  variant: Variant,
  suitIndex: SuitIndex,
  rank: Rank,
): readonly string[] {
  return variant.clueColors
    .filter((color: Color) =>
      isCardTouchedByClueColor(variant, color, variant.suits[suitIndex]!, rank),
    )
    .map((color) => color.name);
}

describe("getSuitDescriptionHtml", () => {
  // Every rank clue touches a pink card, also a pink 1 (the rules check `allClueRanks`
  // before the special rank). The tooltip says both "Touched by every number clue." and "Deceptive:
  // 1 is touched by number 2 clue.".
  test("has no deceptive rank for a pink suit, because every rank clue touches a pink 1", () => {
    const variant = getVariant("Deceptive-Ones & Pink (5 Suits)");
    const pink = suitIndexOf(variant, "Pink");
    const touchingRanks = variant.clueRanks.filter((clueRank) =>
      isCardTouchedByClueRank(
        variant,
        clueRank,
        pink,
        variant.suits[pink]!,
        1,
      ),
    );
    expect(touchingRanks).toEqual(variant.clueRanks);

    expect(getSuitDescriptionHtml(variant, pink)).not.toContain("Deceptive");
  });

  // In "Synesthesia" variants, the color of its rank touches a white card (see the comment
  // in `isCardTouchedByClueColor`). The tooltip says "Not touched by any color clue.".
  test("does not say that no color clue touches the white suit in a Synesthesia variant", () => {
    const variant = getVariant("Synesthesia & White (5 Suits)");
    const white = suitIndexOf(variant, "White");
    expect(touchingColors(variant, white, 1)).toHaveLength(1);

    expect(getSuitDescriptionHtml(variant, white)).not.toContain(
      "Not touched by any color clue.",
    );
  });

  // In "Rainbow-Ones" variants, every color clue touches a prism 1, as it touches every
  // other 1. The tooltip says "1 is Red".
  test("does not give one color to a prism card of the special rank", () => {
    const variant = getVariant("Rainbow-Ones & Prism (5 Suits)");
    const prism = suitIndexOf(variant, "Prism");
    expect(touchingColors(variant, prism, 1)).toEqual(
      variant.clueColors.map((color) => color.name),
    );

    expect(getSuitDescriptionHtml(variant, prism)).not.toMatch(
      /1 is <span[^>]*>Red<\/span>/u,
    );
  });
});
