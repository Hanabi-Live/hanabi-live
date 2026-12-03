/* eslint-disable @typescript-eslint/no-restricted-imports */

// The variants that the tests use, as the engine builds them from their recipes. The game library
// has no catalog: a client knows the variants whose rules the server sends. The test runners load
// this file before each test file, which adds these variants, so that the tests read them by their
// names. "scripts/dev/generate-test-variants.sh" writes "variants.json".

import { addCatalogVariants } from "../src/gameData.ts";
import { catalogVariantSchema } from "../src/generated/protocol.ts";
import type { VariantJson } from "../src/interfaces/VariantJson.ts";
import variantsJson from "./variants.json" with { type: "json" };

export const TEST_VARIANTS: readonly VariantJson[] = catalogVariantSchema
  .array()
  .parse(variantsJson);

export const TEST_VARIANT_NAMES: readonly string[] = TEST_VARIANTS.map(
  (variant) => variant.name,
);

/** Adds every test variant, so that `getVariant` and `getVariantByRecipe` find it. */
export function addTestVariants(): void {
  addCatalogVariants(TEST_VARIANTS);
}

addTestVariants();
