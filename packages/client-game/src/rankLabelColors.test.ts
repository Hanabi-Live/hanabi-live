import type { ClueRank, SuitIndex } from "@hanabi-live/game";
import { getVariant, isCardTouchedByClueRank } from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import { getDeceptiveRank } from "./rankLabelColors.ts";

const variant = getVariant("Deceptive-Ones & Pink (5 Suits)");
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
