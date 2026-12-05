import type {
  ClueRank,
  SuitIndex,
  Variant,
  VariantDescription,
  VariantId,
} from "@hanabi-live/game";
import {
  COLORS_MAP,
  SUITS_MAP,
  createVariant,
  getSuit,
  getVariantByRecipe,
  isCardTouchedByClueRank,
} from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import { getDeceptiveRank, getRankLabelFill } from "./rankLabelColors.ts";

const variant = getVariantByRecipe("r-y-g-b-pi_1de");
const RED = 0 as SuitIndex;
const PINK = variant.suits.findIndex(
  (suit) => suit.name === "Pink",
) as SuitIndex;

/** The rank clues that touch a card, by the rules. */
function touchingRanksOfOne(suitIndex: SuitIndex): readonly ClueRank[] {
  return variant.clueRanks.filter((clueRank) =>
    isCardTouchedByClueRank(
      variant,
      clueRank,
      suitIndex,
      variant.suits[suitIndex]!,
      1,
    ),
  );
}

describe("a pink 1 in a Deceptive-Ones variant", () => {
  test("a red 1 is touched only by the rank that its corner shows", () => {
    expect(touchingRanksOfOne(RED)).toEqual([2]);
    expect(getDeceptiveRank(variant, RED, 1)).toBe(2);
  });

  // Every rank clue touches a pink card, also a pink 1 (the engine checks `allClueRanks` before the
  // special rank). But the corner of the pink 1 shows one rank that it "pretends to be", as for a
  // card that only this rank touches.
  test("the corner of the card shows no deceptive rank, because every rank touches it", () => {
    expect(touchingRanksOfOne(PINK)).toEqual(variant.clueRanks);

    expect(getDeceptiveRank(variant, PINK, 1)).toBeUndefined();
  });
});

describe("a variant with two deceptive ranks", () => {
  const twoDeceptive = getVariantByRecipe("r-y-g-b-p_1de_5de");

  test("both ranks pretend to be the same remaining rank in each suit", () => {
    expect(twoDeceptive.clueRanks).toEqual([2, 3, 4]);
    for (const [suitIndex, suit] of twoDeceptive.suits.entries()) {
      const deceptiveRank =
        twoDeceptive.clueRanks[suitIndex % twoDeceptive.clueRanks.length];
      for (const rank of [1, 5] as const) {
        expect(getDeceptiveRank(twoDeceptive, suitIndex, rank)).toBe(
          deceptiveRank,
        );
        expect(
          twoDeceptive.clueRanks.filter((clueRank) =>
            isCardTouchedByClueRank(
              twoDeceptive,
              clueRank,
              suitIndex as SuitIndex,
              suit,
              rank,
            ),
          ),
        ).toEqual([deceptiveRank]);
      }
      expect(getDeceptiveRank(twoDeceptive, suitIndex, 3)).toBeUndefined();
    }
  });
});

describe("an inverted rank in Orange-Ones", () => {
  test("the corner of a Brown 1 has the color of Orange", () => {
    // The function only needs the special ranks of the variant, so a Brown suit beside the variant
    // stands for a variant that has Brown.
    const orangeOnes = getVariantByRecipe("r-y-g-b-p_1or");
    const orange = getSuit("Orange");

    expect(getRankLabelFill(orangeOnes, getSuit("Brown"), 1)).toEqual({
      fill: orange.fill,
    });
  });
});

/** A variant of four normal suits and one other suit, with a special rule on its 1s. */
function createTestVariant(
  suitName: string,
  specialRank: NonNullable<VariantDescription["specialRanks"]>[number],
  rules: Partial<VariantDescription>,
): Variant {
  return createVariant(
    COLORS_MAP,
    SUITS_MAP,
    {
      name: "Test",
      suits: ["Red", "Yellow", "Green", "Blue", suitName],
      specialRanks: [specialRank],
      ...rules,
    },
    0 as VariantId,
    "test",
  );
}

/** The fill of a suit, as `getRankLabelFill` returns it. */
function getSuitFill(suitName: string) {
  const suit = getSuit(suitName);
  return suit.fillColors === undefined
    ? { fill: suit.fill }
    : { fillColors: suit.fillColors };
}

describe("a special rank in Synesthesia", () => {
  test("the corner of an inverted 1 has the color of Orange", () => {
    const testVariant = createTestVariant(
      "Purple",
      {
        rank: 1,
        inverted: true,
      },
      { synesthesia: true },
    );

    expect(getRankLabelFill(testVariant, testVariant.suits[0]!, 1)).toEqual(
      getSuitFill("Orange"),
    );
  });

  test("the corner of a 1 that every color clue touches has the colors of Rainbow", () => {
    const testVariant = createTestVariant(
      "Brown",
      {
        rank: 1,
        allClueColors: true,
      },
      { synesthesia: true },
    );

    expect(getRankLabelFill(testVariant, testVariant.suits[0]!, 1)).toEqual(
      getSuitFill("Rainbow"),
    );
    expect(getRankLabelFill(testVariant, testVariant.suits[4]!, 1)).toEqual(
      getSuitFill("Muddy Rainbow"),
    );
  });
});

describe("a special rank in Odds and Evens", () => {
  // Odds and Evens decides which cards a rank clue touches, so an Omni 1 follows the clues of
  // Rainbow.
  test("the corner of an Omni 1 has the colors of Rainbow", () => {
    const testVariant = createTestVariant(
      "Purple",
      {
        rank: 1,
        allClueColors: true,
        allClueRanks: true,
      },
      { oddsAndEvens: true },
    );
    const red = testVariant.suits[0]!;

    expect(
      testVariant.clueRanks.filter((clueRank) =>
        isCardTouchedByClueRank(testVariant, clueRank, RED, red, 1),
      ),
    ).toHaveLength(1);
    expect(getRankLabelFill(testVariant, red, 1)).toEqual(
      getSuitFill("Rainbow"),
    );
  });
});
