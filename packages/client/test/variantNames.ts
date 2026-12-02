/* eslint-disable @typescript-eslint/no-restricted-imports, import-x/no-relative-packages */

// Gives tests the names that the server sends, from the catalog. The catalog's files are not part
// of the game library's interface, so this reads them directly.

import type { VariantJson } from "@hanabi-live/game";
import variantsJson from "../../game/src/json/variants.json" with { type: "json" };
import { setVariantNames } from "../src/variantNames.ts";

export function setCatalogVariantNames(): void {
  setVariantNames(
    Object.fromEntries(
      (variantsJson as readonly VariantJson[]).map(({ id, name }) => [
        String(id),
        name,
      ]),
    ),
  );
}
