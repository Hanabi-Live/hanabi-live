import { CURATED_VARIANT_GROUPS } from "@hanabi-live/data";
import { getRecipeName } from "@hanabi-live/game";
import { expect, test } from "vitest";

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
