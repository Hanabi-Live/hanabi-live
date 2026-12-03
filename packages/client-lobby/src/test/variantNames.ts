/* eslint-disable import-x/no-relative-packages */

// Gives tests the names of the variants that the server sends, from the test variants. The game
// library's test files are not part of its interface, so this reads them directly.

import { setVariantNames } from "@hanabi-live/client-core/variantNames.ts";
import { TEST_VARIANTS } from "../../../game/test/testVariants.ts";

export function setTestVariantNames(): void {
  setVariantNames(
    TEST_VARIANTS.map(({ name, recipe }) => ({
      name,
      recipe,
    })),
  );
}
