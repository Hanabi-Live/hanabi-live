/* eslint-disable @typescript-eslint/no-restricted-imports, import-x/no-relative-packages */

// The server's catalog of variants, for tests and tools. The game library has no catalog: a client
// knows the variants whose rules the server sends. The test runners load this file before each test
// file, which adds the catalog's variants, so that the tests read them by their names.

import variantsJson from "../../../server/engine/data/variants.json" with { type: "json" };
import { addCatalogVariants } from "../src/gameData.ts";
import type { VariantJson } from "../src/interfaces/VariantJson.ts";

export const CATALOG_VARIANTS: readonly VariantJson[] = variantsJson;

export const VARIANT_NAMES: readonly string[] = CATALOG_VARIANTS.map(
  (variant) => variant.name,
);

/** Adds every variant of the catalog, so that `getVariant` and `getVariantById` find it. */
export function addCatalog(): void {
  addCatalogVariants(CATALOG_VARIANTS);
}

addCatalog();
