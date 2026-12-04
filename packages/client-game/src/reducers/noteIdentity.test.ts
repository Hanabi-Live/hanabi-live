import type { SuitRankTuple } from "@hanabi-live/game";
import {
  COLORS_MAP,
  createVariant,
  DEFAULT_VARIANT_ID,
  getDefaultVariant,
  getVariantByRecipe,
  START_CARD_RANK,
  SUITS_MAP,
} from "@hanabi-live/game";
import { iRange } from "complete-common";
import { describe, expect, test } from "vitest";
import {
  getPossibilitiesFromKeywords,
  isIdentityKeyword,
  parseIdentity,
} from "./noteIdentity.ts";

const DEFAULT_VARIANT = getDefaultVariant();
const UP_OR_DOWN_VARIANT = getVariantByRecipe("r-y-g-b-p_updown");

const ZEROES = [0, 0, 0, 0, 0, 0] as const;
const ONES = [1, 1, 1, 1, 1, 1] as const;

describe("noteIdentity", () => {
  describe("getPossibilitiesFromKeyword", () => {
    // The note keyword `red` should return `[[0,1], [0,2], [0,3], [0,4], [0,5]]`.
    test("positive suit full", () => {
      const possibilities = getPossibilitiesFromKeywords(DEFAULT_VARIANT, [
        "red",
      ]);
      expect(possibilities).toEqual([
        [0, 1],
        [0, 2],
        [0, 3],
        [0, 4],
        [0, 5],
      ]);
    });

    test("positive suit short", () => {
      const possibilities = getPossibilitiesFromKeywords(DEFAULT_VARIANT, [
        "r",
      ]);
      expect(possibilities).toEqual([
        [0, 1],
        [0, 2],
        [0, 3],
        [0, 4],
        [0, 5],
      ]);
    });

    test("positive suit with Up or Down", () => {
      const possibilities = getPossibilitiesFromKeywords(UP_OR_DOWN_VARIANT, [
        "red",
      ]);
      expect(possibilities).toEqual([
        [0, 1],
        [0, 2],
        [0, 3],
        [0, 4],
        [0, 5],
        [0, 7],
      ]);
    });

    // The note keyword `red 3, blue 3` should return `[[0,3], [3,3]]`.
    test("positive conjunct full", () => {
      const possibilities = getPossibilitiesFromKeywords(DEFAULT_VARIANT, [
        "red 3, blue 3",
      ]);
      expect(possibilities).toEqual([
        [0, 3],
        [3, 3],
      ]);
    });

    test("positive conjunct short", () => {
      const possibilities = getPossibilitiesFromKeywords(DEFAULT_VARIANT, [
        "r3,b3",
      ]);
      expect(possibilities).toEqual([
        [0, 3],
        [3, 3],
      ]);
    });

    test("positive conjunct with Up or Down", () => {
      const possibilities = getPossibilitiesFromKeywords(UP_OR_DOWN_VARIANT, [
        "red 3, blue 3",
      ]);
      expect(possibilities).toEqual([
        [0, 3],
        [3, 3],
      ]);
    });

    // It is not possible to represent "r3,bs" as "red 3, blue start". Thus, we only test the short
    // version.
    test("positive conjunct with START card short", () => {
      const possibilities = getPossibilitiesFromKeywords(UP_OR_DOWN_VARIANT, [
        "r3,bs",
      ]);
      expect(possibilities).toEqual([
        [0, 3],
        [3, 7],
      ]);
    });

    test("negative conjunct", () => {
      const possibilities = getPossibilitiesFromKeywords(DEFAULT_VARIANT, [
        "!2, !3",
      ]);
      const identityMap = getRankMap(
        new Set([1, 4, 5]),
        UP_OR_DOWN_VARIANT.suits.length,
      );
      expect(
        identityArrayToMap(possibilities, UP_OR_DOWN_VARIANT.suits.length),
      ).toEqual(identityMap);
    });

    test("negative conjunct with Up or Down", () => {
      const possibilities = getPossibilitiesFromKeywords(UP_OR_DOWN_VARIANT, [
        "!2, !3",
      ]);
      const identityMap = getRankMap(
        new Set([1, 4, 5, 7]),
        UP_OR_DOWN_VARIANT.suits.length,
      );
      expect(
        identityArrayToMap(possibilities, UP_OR_DOWN_VARIANT.suits.length),
      ).toEqual(identityMap);
    });

    test("negative conjunct with space", () => {
      const possibilities = getPossibilitiesFromKeywords(DEFAULT_VARIANT, [
        "! 2, ! 3",
      ]);
      const identityMap = getRankMap(
        new Set([1, 4, 5]),
        UP_OR_DOWN_VARIANT.suits.length,
      );
      expect(
        identityArrayToMap(possibilities, UP_OR_DOWN_VARIANT.suits.length),
      ).toEqual(identityMap);
    });

    // The note keyword `r,3,b,2` would return all red cards, blue cards, 2's, or 3's.
    test("positive suit and rank", () => {
      const possibilities = getPossibilitiesFromKeywords(DEFAULT_VARIANT, [
        "r,3,b,2",
      ]);
      expect(possibilities).toEqual([
        [0, 1],
        [3, 1],
        [0, 2],
        [1, 2],
        [2, 2],
        [3, 2],
        [4, 2],
        [0, 3],
        [1, 3],
        [2, 3],
        [3, 3],
        [4, 3],
        [0, 4],
        [3, 4],
        [0, 5],
        [3, 5],
      ]);
    });

    test("positive suit and rank with Up or Down", () => {
      const possibilities = getPossibilitiesFromKeywords(UP_OR_DOWN_VARIANT, [
        "r,3,b,2",
      ]);
      expect(possibilities).toEqual([
        [0, 1],
        [3, 1],
        [0, 2],
        [1, 2],
        [2, 2],
        [3, 2],
        [4, 2],
        [0, 3],
        [1, 3],
        [2, 3],
        [3, 3],
        [4, 3],
        [0, 4],
        [3, 4],
        [0, 5],
        [3, 5],
        [0, 7],
        [3, 7],
      ]);
    });

    // The note keyword `r3b2` would return all red cards, 3's, blue cards, or 2's. (A player would
    // probably conventionally write this as `rb23`, but we test for the more complicated case.)
    test("positive squish", () => {
      const possibilities = getPossibilitiesFromKeywords(DEFAULT_VARIANT, [
        "r3b2",
      ]);
      expect(possibilities).toEqual([
        [0, 2],
        [3, 2],
        [0, 3],
        [3, 3],
      ]);
    });

    test("positive squish in Up or Down", () => {
      const possibilities = getPossibilitiesFromKeywords(UP_OR_DOWN_VARIANT, [
        "r3b2",
      ]);
      expect(possibilities).toEqual([
        [0, 2],
        [3, 2],
        [0, 3],
        [3, 3],
      ]);
    });

    // The note keyword `r,!2,!3` would return `[[0,1], [0,4], [0,5]]`.
    test("positive and negative", () => {
      const possibilities = getPossibilitiesFromKeywords(DEFAULT_VARIANT, [
        "r,!2,!3",
      ]);
      expect(possibilities).toEqual([
        [0, 1],
        [0, 4],
        [0, 5],
      ]);
    });

    test("positive and negative in Up or Down", () => {
      const possibilities = getPossibilitiesFromKeywords(UP_OR_DOWN_VARIANT, [
        "r,!2,!3",
      ]);
      expect(possibilities).toEqual([
        [0, 1],
        [0, 4],
        [0, 5],
        [0, 7],
      ]);
    });
  });

  describe("a suit whose letter is the START letter in Up or Down", () => {
    const variant = createVariant(
      COLORS_MAP,
      SUITS_MAP,
      {
        name: "Sky test",
        suits: ["Red", "Sky", "Green"],
        upOrDown: true,
      },
      DEFAULT_VARIANT_ID,
      "sky-up-or-down",
    );

    test("s means the START card of any suit", () => {
      expect(getPossibilitiesFromKeywords(variant, ["s"])).toEqual([
        [0, START_CARD_RANK],
        [1, START_CARD_RANK],
        [2, START_CARD_RANK],
      ]);
    });

    test("the other letter of the suit means the suit", () => {
      expect(getPossibilitiesFromKeywords(variant, ["k"])).toEqual(
        getPossibilitiesFromKeywords(variant, ["sky"]),
      );
      expect(parseIdentity(variant, "ks")).toEqual({
        suitIndex: 1,
        rank: START_CARD_RANK,
      });
    });
  });

  describe("the internal rank of the START card", () => {
    test.each(["7", "r7", "7r", "r 7", "r17"])(
      "%s is not an identity keyword in Up or Down",
      (keyword) => {
        expect(isIdentityKeyword(UP_OR_DOWN_VARIANT, keyword)).toBe(false);
      },
    );

    test("r7 does not morph a card in Up or Down", () => {
      expect(parseIdentity(UP_OR_DOWN_VARIANT, "r7")).toBeUndefined();
    });
  });
});

function getRankMap(
  ranks: ReadonlySet<number>,
  numSuits: number,
): ReadonlyArray<readonly number[]> {
  const cardMap: number[][] = Array.from([1, 2, 3, 4, 5, 6, 7], (rank) =>
    (ranks.has(rank) ? ONES : ZEROES).slice(0, numSuits),
  );

  return cardMap;
}

function identityArrayToMap(
  possibilities: readonly SuitRankTuple[],
  numSuits: number,
): ReadonlyArray<readonly number[]> {
  const cardMap: number[][] = Array.from(iRange(1, 7), (_rank) =>
    ZEROES.slice(0, numSuits),
  );

  for (const [suitIndex, rank] of possibilities) {
    cardMap[rank - 1]![suitIndex] = 1;
  }

  return cardMap;
}
