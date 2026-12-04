/* eslint-disable @typescript-eslint/no-restricted-imports */

// The variants that the tests use, as the engine builds them from their recipes. The game library
// has no catalog: a client knows the variants whose rules the server sends. The test runners load
// this file before each test file, which adds these variants, so that the tests read them by their
// recipes. "scripts/dev/generate-test-variants.sh" writes "testVariants.json".

import { addCatalogVariants } from "../src/gameData.ts";
import { catalogVariantSchema } from "../src/generated/protocol.ts";
import type { VariantJson } from "../src/interfaces/VariantJson.ts";
import testVariantsJson from "./testVariants.json" with { type: "json" };

export const TEST_VARIANTS: readonly VariantJson[] = catalogVariantSchema
  .array()
  .parse(testVariantsJson);

export const TEST_VARIANT_RECIPES: readonly string[] = TEST_VARIANTS.map(
  (variant) => variant.recipe,
);

/** Adds every test variant, so that `getVariantByRecipe` finds it. */
export function addTestVariants(): void {
  addCatalogVariants(TEST_VARIANTS);
}

addTestVariants();
