/* eslint-disable @typescript-eslint/no-restricted-imports, import-x/no-relative-packages */

// The rules of a catalog variant, as the server sends them, for tests that build server payloads.
// The catalog's files are not part of the game library's interface, so this reads them directly.

import type { SuitJson, VariantJson, VariantRules } from "@hanabi-live/game";
import { SUIT_REVERSED_SUFFIX } from "@hanabi-live/game";
import { assertDefined } from "complete-common";
import colorsJson from "../../game/src/json/colors.json" with { type: "json" };
import suitsJson from "../../game/src/json/suits.json" with { type: "json" };
import variantsJson from "../../game/src/json/variants.json" with { type: "json" };

/** The rules of the catalog's variant with this name, with the suits that it uses. */
export function getVariantRules(name: string): VariantRules {
  const variant = (variantsJson as readonly VariantJson[]).find(
    (entry) => entry.name === name,
  );
  assertDefined(variant, `The catalog has no variant named: ${name}`);
  const suitNames = new Set(
    variant.suits.map((suit) => suit.replace(SUIT_REVERSED_SUFFIX, "")),
  );
  return {
    variant,
    suits: (suitsJson as readonly SuitJson[]).filter((suit) =>
      suitNames.has(suit.name),
    ),
    colors: colorsJson,
  };
}
