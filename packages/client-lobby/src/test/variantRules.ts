/* eslint-disable @typescript-eslint/no-restricted-imports, import-x/no-relative-packages */

// The rules of a test variant, as the server sends them, for tests that build server payloads. The
// game library's files are not part of its interface, so this reads them directly.

import type { SuitJson, VariantRules } from "@hanabi-live/game";
import {
  COLORS_MAP,
  SUIT_REVERSED_SUFFIX,
  withDarkSuits,
} from "@hanabi-live/game";
import { assertDefined } from "complete-common";
import colorsJson from "../../../game/src/json/colors.json" with { type: "json" };
import suitsJson from "../../../game/src/json/suits.json" with { type: "json" };
import { TEST_VARIANTS } from "../../../game/test/testVariants.ts";

/** The rules of the test variant with this name, with the suits that it uses. */
export function getVariantRules(name: string): VariantRules {
  const variant = TEST_VARIANTS.find((entry) => entry.name === name);
  assertDefined(variant, `No test variant is named: ${name}`);
  const suitNames = new Set(
    variant.suits.map((suit) => suit.replace(SUIT_REVERSED_SUFFIX, "")),
  );
  return {
    variant,
    suits: withDarkSuits(suitsJson as readonly SuitJson[], COLORS_MAP).filter(
      (suit) => suitNames.has(suit.name),
    ),
    colors: colorsJson,
  };
}
