/* eslint-disable import-x/no-relative-packages */

// Gives tests the names of the variants that the server sends, from the test variants. The game
// library's test files are not part of its interface, so this reads them directly.

import { setVariantNames } from "@hanabi-live/client-core/variantNames.ts";
import { TEST_VARIANTS } from "../../../game/test/testVariants.ts";

/** The server lists only its catalog. It gives the variants that it creates IDs from this one. */
const FIRST_CREATED_VARIANT_ID = 10_000;

export function setTestVariantNames(): void {
  setVariantNames(
    TEST_VARIANTS.filter(({ id }) => id < FIRST_CREATED_VARIANT_ID).map(
      ({ name, recipe }) => ({
        name,
        recipe,
      }),
    ),
  );
}

/** The recipe of each test variant. */
export const TEST_RECIPES: readonly string[] = TEST_VARIANTS.map(
  ({ recipe }) => recipe,
);
