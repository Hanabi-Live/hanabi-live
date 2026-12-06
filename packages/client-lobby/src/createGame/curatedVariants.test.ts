import { CURATED_VARIANT_GROUPS } from "@hanabi-live/data";
import { getRecipeName } from "@hanabi-live/game";
import { expect, test } from "vitest";
import { RULE_ICONS } from "./CuratedVariants.tsx";
import { getRecipeDescription } from "./variantBuilder.ts";

const CURATED_VARIANT_RECIPES: readonly string[] =
  CURATED_VARIANT_GROUPS.flatMap(({ recipes }) => recipes);

test("the client names every curated variant, which is listed once", () => {
  for (const recipe of CURATED_VARIANT_RECIPES) {
    expect(() => getRecipeName(recipe), recipe).not.toThrow();
  }
  expect(new Set(CURATED_VARIANT_RECIPES).size).toBe(
    CURATED_VARIANT_RECIPES.length,
  );
});

test("each rule of the menu has an icon, and each icon has a rule", () => {
  const rules = CURATED_VARIANT_GROUPS.find(({ label }) => label === "Rules");
  expect([...RULE_ICONS.keys()].toSorted()).toEqual(rules?.recipes.toSorted());
});

test("the tooltip of each curated variant says what the variant adds", () => {
  for (const { label, recipes } of CURATED_VARIANT_GROUPS) {
    if (label === undefined) {
      continue;
    }
    for (const recipe of recipes) {
      expect(getRecipeDescription(recipe), recipe).not.toHaveLength(0);
    }
  }
});

test("the tooltip of a special rank names the rank", () => {
  expect(getRecipeDescription("r-y-g-b-p_1pi")).toEqual([
    "The 1s are touched like Pink cards. Every rank clue touches them. There is no 1 clue.",
  ]);
});

test("the tooltip of a variant with one special suit does not repeat its name", () => {
  expect(getRecipeDescription("r-y-g-b-om")).toEqual([
    "Every color clue touches its cards. Every rank clue touches its cards.",
  ]);
});
