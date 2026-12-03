import { CURATED_VARIANT_GROUPS } from "@hanabi-live/data";
import { expect, test } from "vitest";
import { setTestVariantNames } from "../test/variantNames.ts";
import { getCatalogName, getChoice, getRecipe } from "./variantBuilder.ts";

const CURATED_VARIANT_RECIPES: readonly string[] =
  CURATED_VARIANT_GROUPS.flatMap(({ recipes }) => recipes);

// The server sends the names of the variants.
setTestVariantNames();

test("every curated variant is in the catalog or one that the builder makes, once", () => {
  for (const recipe of CURATED_VARIANT_RECIPES) {
    const known =
      getCatalogName(recipe) !== undefined
      || getRecipe(getChoice(recipe)) === recipe;
    expect(known, recipe).toBe(true);
  }
  expect(new Set(CURATED_VARIANT_RECIPES).size).toBe(
    CURATED_VARIANT_RECIPES.length,
  );
});
