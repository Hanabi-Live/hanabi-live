/* eslint-disable @typescript-eslint/no-restricted-imports, import-x/no-relative-packages */

// Gives tests the names that the server sends, from the catalog. The catalog's files are not part
// of the game library's interface, so this reads them directly.

import { CATALOG_VARIANTS } from "../../game/test/catalog.ts";
import { setVariantNames } from "../src/variantNames.ts";

export function setCatalogVariantNames(): void {
  setVariantNames(
    Object.fromEntries(
      CATALOG_VARIANTS.map(({ id, name }) => [String(id), name]),
    ),
  );
}
