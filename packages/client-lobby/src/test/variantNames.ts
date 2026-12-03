/* eslint-disable import-x/no-relative-packages */

// Gives tests the variants that the server sends, from the catalog. The catalog's files are not
// part of the game library's interface, so this reads them directly.

import { setVariantNames } from "@hanabi-live/client-core/variantNames.ts";
import { CATALOG_VARIANTS } from "../../../game/test/catalog.ts";

export function setCatalogVariantNames(): void {
  setVariantNames(
    Object.fromEntries(
      CATALOG_VARIANTS.map(({ id, name, recipe }) => [
        String(id),
        {
          name,
          recipe,
        },
      ]),
    ),
  );
}
