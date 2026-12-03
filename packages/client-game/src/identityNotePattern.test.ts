import {
  COLORS_MAP,
  createVariant,
  DEFAULT_VARIANT_ID,
  getVariantByRecipe,
  SUITS_MAP,
  variantIdSchema,
} from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
// eslint-disable-next-line import-x/no-relative-packages -- The game library has no catalog.
import { TEST_VARIANT_RECIPES } from "../../game/test/testVariants.ts";
import { ALL_RESERVED_NOTES, getSuitAbbreviations } from "./abbreviations.ts";
import { getIdentityNotePattern } from "./identityNotePattern.ts";

describe("getIdentityNotePattern", () => {
  test("detects Up or Down from metadata instead of the variant name", () => {
    const customUpOrDown = createVariant(
      COLORS_MAP,
      SUITS_MAP,
      {
        name: "Custom with Up or Down",
        suits: ["Red", "Green", "Blue"],
        upOrDown: true,
      },
      DEFAULT_VARIANT_ID,
      "custom-up-or-down",
    );
    const customPattern = new RegExp(
      getIdentityNotePattern(customUpOrDown),
      "u",
    );
    expect(customPattern.test("start")).toBe(true);
    expect(customPattern.test("0")).toBe(true);

    const nameOnly = createVariant(
      COLORS_MAP,
      SUITS_MAP,
      {
        name: "Up or Down (3 Suits)",
        suits: ["Red", "Green", "Blue"],
      },
      variantIdSchema.parse(1),
      "custom-normal",
    );
    const nameOnlyPattern = new RegExp(getIdentityNotePattern(nameOnly), "u");
    expect(nameOnlyPattern.test("start")).toBe(false);
    expect(nameOnlyPattern.test("0")).toBe(false);
  });
});

describe("the suit abbreviations", () => {
  test("no suit's abbreviation is a reserved note word", () => {
    const reserved = [...SUITS_MAP.values()]
      .filter((suit) => ALL_RESERVED_NOTES.has(suit.abbreviation.toLowerCase()))
      .map((suit) => suit.name);
    expect(reserved).toStrictEqual([]);
  });

  test("the START letter is not a suit's abbreviation in Up or Down", () => {
    const recipe = {
      name: "Sky test",
      suits: ["Red", "Sky", "Green"],
    };
    const normal = createVariant(
      COLORS_MAP,
      SUITS_MAP,
      recipe,
      DEFAULT_VARIANT_ID,
      "sky-normal",
    );
    expect(getSuitAbbreviations(normal)).toStrictEqual(["R", "S", "G"]);

    const upOrDown = createVariant(
      COLORS_MAP,
      SUITS_MAP,
      {
        ...recipe,
        upOrDown: true,
      },
      DEFAULT_VARIANT_ID,
      "sky-up-or-down",
    );
    expect(getSuitAbbreviations(upOrDown)).toStrictEqual(["R", "K", "G"]);
  });

  test("every variant has an abbreviation for each suit and an identity note pattern", () => {
    for (const recipe of TEST_VARIANT_RECIPES) {
      const variant = getVariantByRecipe(recipe);
      expect(getSuitAbbreviations(variant)).toHaveLength(variant.suits.length);
      expect(
        () => new RegExp(getIdentityNotePattern(variant), "u"),
      ).not.toThrow();
    }
  });
});
