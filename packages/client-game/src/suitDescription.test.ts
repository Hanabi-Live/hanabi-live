// Each test compares the tooltip of a play stack with the clues that touch the cards of its suit by
// the rules.

import type { Color, Rank, SuitIndex, Variant } from "@hanabi-live/game";
import {
  getVariantByRecipe,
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

/** The names of the color clues that touch the 1 of a suit, by the rules. */
function touchingColorsOfOne(
  variant: Variant,
  suitIndex: SuitIndex,
): readonly string[] {
  return variant.clueColors
    .filter((color: Color) =>
      isCardTouchedByClueColor(variant, color, variant.suits[suitIndex]!, 1),
    )
    .map((color) => color.name);
}

/** A variant with the one special rank of a test variant copied to more ranks. */
function withRanks(recipe: string, ranks: readonly Rank[]): Variant {
  const variant = getVariantByRecipe(recipe);
  const specialRank = variant.specialRanks[0]!;
  return {
    ...variant,
    specialRanks: ranks.map((rank) => ({
      ...specialRank,
      rank,
    })),
  };
}

describe("getSuitDescriptionHtml", () => {
  // Every rank clue touches a pink card, also a pink 1 (the rules check `allClueRanks` before the
  // special rank). The tooltip said so, and then gave a deceptive rank for the pink 1.
  test("has no deceptive rank for a pink suit, because every rank clue touches a pink 1", () => {
    const variant = getVariantByRecipe("r-y-g-b-pi_1de");
    const pink = suitIndexOf(variant, "Pink");
    const touchingRanks = variant.clueRanks.filter((clueRank) =>
      isCardTouchedByClueRank(variant, clueRank, pink, variant.suits[pink]!, 1),
    );
    expect(touchingRanks).toEqual(variant.clueRanks);

    expect(getSuitDescriptionHtml(variant, pink)).not.toContain("Deceptive");
  });

  // In "Synesthesia" variants, the color of its rank touches a white card (see the comment in
  // `isCardTouchedByClueColor`). The tooltip said "Not touched by any color clue.".
  test("does not say that no color clue touches the white suit in a Synesthesia variant", () => {
    const variant = getVariantByRecipe("r-y-g-b-wh_syn");
    const white = suitIndexOf(variant, "White");
    expect(touchingColorsOfOne(variant, white)).toHaveLength(1);

    expect(getSuitDescriptionHtml(variant, white)).not.toContain(
      "Not touched by any color clue.",
    );
  });

  // In "Rainbow-Ones" variants, every color clue touches a prism 1, as it touches every other 1.
  // The tooltip said "1 is Red".
  test("does not give one color to a prism card of the special rank", () => {
    const variant = getVariantByRecipe("r-y-g-b-pr_1ra");
    const prism = suitIndexOf(variant, "Prism");
    expect(touchingColorsOfOne(variant, prism)).toEqual(
      variant.clueColors.map((color) => color.name),
    );

    expect(getSuitDescriptionHtml(variant, prism)).not.toMatch(
      /1 is <span[^>]*>Red<\/span>/u,
    );
  });

  // A "Sudoku" variant with 4 suits has the ranks 1 to 4. The tooltip also gave the color of a
  // prism 5.
  test("lists only the ranks of the variant for a prism suit", () => {
    const variant = getVariantByRecipe("r-y-g-pr_sudoku");
    const prism = suitIndexOf(variant, "Prism");
    expect(variant.ranks).toEqual([1, 2, 3, 4]);

    expect(getSuitDescriptionHtml(variant, prism)).not.toContain("5 is ");
  });

  test("lists the START card of a prism suit once, and first", () => {
    const variant = getVariantByRecipe("r-y-g-b-pr_updown");
    const prism = suitIndexOf(variant, "Prism");

    expect(getSuitDescriptionHtml(variant, prism)).toMatch(
      /Colors: START is [^S]*5 is [^S]*$/u,
    );
  });

  // A suit of two colors listed them with only a comma: "Touched by Red, Yellow color clues."
  test("joins the colors of a suit with and", () => {
    const variant = getVariantByRecipe("peach-gold-magenta-lime-jade-cyan");
    const description = getSuitDescriptionHtml(
      variant,
      suitIndexOf(variant, "Peach"),
    );
    expect(description).toContain("Red</span> and <span");
    expect(description).toContain("Yellow</span> color clues.");
  });

  test("lists three or more special ranks with commas", () => {
    const deceptive = withRanks("r-y-g-b-p_1de", [1, 3, 5]);
    expect(getSuitDescriptionHtml(deceptive, 0)).toContain(
      "Deceptive: 1, 3, and 5 are touched by",
    );

    const inverted = withRanks("r-y-g-b-p_1or", [1, 2, 3]);
    expect(getSuitDescriptionHtml(inverted, 0)).toContain(
      "Inverted 1, 2, and 3:",
    );
  });
});
