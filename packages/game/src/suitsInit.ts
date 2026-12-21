import { assertDefined, assertEnumValue } from "complete-common";
import { withFalseDefaults } from "./defaultFalse.ts";
import { Pip } from "./enums/Pip.ts";
import {
  RECIPE_SUIT_FLAG_SEPARATOR,
  SUIT_REVERSED_SUFFIX,
  suitFlagSchema,
} from "./generated/protocol.ts";
import type { Color } from "./interfaces/Color.ts";
import type { Suit, SuitFill } from "./interfaces/Suit.ts";
import type { SuitJson } from "./interfaces/SuitJson.ts";
import suitsJson from "./json/suits.json" with { type: "json" };

/** What follows the ID of a dark suit in `getSuitsById`, such as in "ra.dark" for Dark Rainbow. */
export const DARK_SUIT_KEY_SUFFIX = `${RECIPE_SUIT_FLAG_SEPARATOR}${suitFlagSchema.enum.dark}`;

/** Whether a key of `getSuitsById` names a dark suit, such as "ra.dark". */
export function isDarkSuitKey(key: string): boolean {
  return key.endsWith(DARK_SUIT_KEY_SUFFIX);
}

/** The key of the light version of a suit, such as "ra" for "ra.dark". */
export function getLightSuitKey(key: string): string {
  return isDarkSuitKey(key) ? key.slice(0, -DARK_SUIT_KEY_SUFFIX.length) : key;
}

/** The rules of a suit that are on or off. */
const SUIT_RULE_KEYS = [
  "oneOfEach",
  "allClueColors",
  "noClueColors",
  "allClueRanks",
  "noClueRanks",
  "prism",
  "inverted",
] as const satisfies ReadonlyArray<keyof Suit>;

/**
 * The suits of `suits.json`, or of the entries given, such as the suits of a variant's rules from
 * the server. Each suit also has a reversed version.
 */
export function suitsInit(
  COLORS: ReadonlyMap<string, Color>,
  // A test validates the file against the server's catalog contract.
  entries: readonly SuitJson[] = suitsJson as readonly SuitJson[],
): ReadonlyMap<string, Suit> {
  const suits = new Map<string, Suit>();

  for (const suitJson of withDarkSuits(entries, COLORS)) {
    const { id, name, pip } = suitJson;

    // Validate the "pip" property.
    if (pip !== "none" && pip !== "auto") {
      assertEnumValue(
        pip,
        Pip,
        `The "${name}" suit has an invalid pip of: ${pip}`,
      );
    }

    const abbreviation =
      suitJson.abbreviation ?? getDefaultAbbreviation(COLORS, name);

    // Validate the abbreviation.
    if (abbreviation !== abbreviation.toUpperCase()) {
      throw new Error(
        `The "${suitJson.name}" suit has an abbreviation of "${abbreviation}" that is not an uppercase letter.`,
      );
    }

    // The display name is optional; if not specified, then use the normal suit name.
    const displayName = suitJson.displayName ?? suitJson.name;

    // Validate the clue colors (the colors that touch this suit) and convert the string array to a
    // color object array. If the clue colors are not specified, use the color of the same name.
    // (This has to be before the fill validation.)
    const clueColors = getSuitClueColors(suitJson, COLORS);

    const fill = getSuitFill(suitJson, COLORS, clueColors);

    // Optional gameplay modification properties. If these are not specified, the suit functions
    // normally.
    const rules = withFalseDefaults(suitJson, SUIT_RULE_KEYS);

    // Construct the suit object and add it to the map.
    const suit: Suit = {
      // Mandatory properties
      name,
      id,
      pip,

      // Optional properties
      abbreviation,
      displayName,
      ...fill,

      // Optional gameplay modification properties.
      clueColors,
      ...rules,

      reversed: false,
    };
    suits.set(suitJson.name, suit);

    // Additionally, add the reversed version of this suit.
    const suitReversed: Suit = {
      ...suit,
      reversed: true,
    };
    suits.set(suitJson.name + SUIT_REVERSED_SUFFIX, suitReversed);
  }

  return suits;
}

/**
 * The suits, then the dark version of each suit that has one, as the server lists them. Each suit
 * is as the rules of a variant list it, without its `dark` field.
 */
export function withDarkSuits(
  entries: readonly SuitJson[],
  COLORS: ReadonlyMap<string, Color>,
): readonly SuitJson[] {
  const darkEntries = entries.flatMap((light) => {
    const dark = getDarkSuitJson(light, COLORS);
    return dark === undefined ? [] : [dark];
  });
  return [...entries.map(({ dark: _dark, ...suit }) => suit), ...darkEntries];
}

/**
 * The dark version of a suit, if it has one: its rules, with one card of each rank. The server
 * makes it the same way in `catalog.rs`.
 */
function getDarkSuitJson(
  light: SuitJson,
  COLORS: ReadonlyMap<string, Color>,
): SuitJson | undefined {
  const { dark: look, ...rest } = light;
  if (look === undefined) {
    return undefined;
  }
  if ((look.fill === undefined) === (look.fillColors === undefined)) {
    throw new Error(
      `The dark version of the "${light.name}" suit must have a fill or fill colors, but not both.`,
    );
  }

  // A suit without clue colors takes the color of its name, which the dark name does not have.
  const clueColors =
    light.clueColors ?? (takesOwnColor(light) ? [light.name] : undefined);

  const abbreviation =
    look.abbreviation
    ?? light.abbreviation
    ?? getDefaultAbbreviation(COLORS, light.name);

  const { displayName, fill: _fill, fillColors: _fillColors, ...rules } = rest;
  const darkDisplayName =
    displayName !== undefined && look.name === undefined
      ? `Dark ${displayName}`
      : undefined;
  return {
    ...rules,
    name: look.name ?? `Dark ${light.name}`,
    id: `${light.id}${DARK_SUIT_KEY_SUFFIX}`,
    abbreviation,
    ...(darkDisplayName !== undefined && { displayName: darkDisplayName }),
    ...(look.fill !== undefined && { fill: look.fill }),
    ...(look.fillColors !== undefined && { fillColors: look.fillColors }),
    oneOfEach: true,
    ...(clueColors !== undefined && { clueColors }),
  };
}

/**
 * The abbreviation of a suit that does not specify one: the abbreviation of the color with the same
 * name, or else the first letter of the suit.
 */
function getDefaultAbbreviation(
  COLORS: ReadonlyMap<string, Color>,
  name: string,
): string {
  return COLORS.get(name)?.abbreviation ?? name.charAt(0);
}

/**
 * Whether a suit that lists no clue colors has the color of its name: unless every clue, no clue,
 * or the rank of the card picks its color.
 */
function takesOwnColor(suitJson: SuitJson): boolean {
  return (
    suitJson.allClueColors !== true
    && suitJson.noClueColors !== true
    && suitJson.prism !== true
  );
}

function getSuitClueColors(
  suitJson: SuitJson,
  COLORS: ReadonlyMap<string, Color>,
): readonly Color[] {
  if (suitJson.clueColors !== undefined) {
    // Convert the color name strings to color objects.
    return suitJson.clueColors.map((colorName) => {
      const color = COLORS.get(colorName);
      assertDefined(
        color,
        `The clue color "${colorName}" for the suit "${suitJson.name}" does not exist.`,
      );

      return color;
    });
  }

  // Some special suits do not have clue colors explicitly assigned to them.
  if (!takesOwnColor(suitJson)) {
    return [];
  }

  // The clue colors were not specified; by default, use the color of the same name.
  const color = COLORS.get(suitJson.name);
  if (color !== undefined) {
    return [color];
  }

  throw new Error(
    `Failed to derive the clue colors for the "${suitJson.name}" suit. (There is no corresponding color named "${suitJson.name}".)`,
  );
}

/**
 * A suit with "fillColors" has a gradient. Otherwise, if the fill is not specified, use the fill of
 * the color with the same name (specifically, the same display name, for a suit that has one).
 * Otherwise, assume the fill of the first clue color. (For example, "Red" does not have any clue
 * colors specified, so the intermediate condition is necessary.)
 *
 * We also need to compute a "fillColorblind" property for a suit with one color.
 */
function getSuitFill(
  suitJson: SuitJson,
  COLORS: ReadonlyMap<string, Color>,
  clueColors: readonly Color[],
): SuitFill {
  if (suitJson.fillColors !== undefined) {
    if (suitJson.fill !== undefined) {
      throw new Error(
        `The "${suitJson.name}" suit has both a "fill" and "fillColors".`,
      );
    }
    return { fillColors: suitJson.fillColors };
  }

  if (suitJson.fill !== undefined) {
    return {
      fill: suitJson.fill,
      fillColorblind: suitJson.fill,
    };
  }

  /**
   * For example, for the "Ice EA" suit, we need to check for the existence of the "Ice" color so
   * that it can match.
   */
  const potentialMatchingColorName = suitJson.displayName ?? suitJson.name;
  const color = COLORS.get(potentialMatchingColorName) ?? clueColors[0];
  if (color !== undefined) {
    // The catalog contract (`catalogColorSchema`) does not allow an empty "fill" or
    // "fillColorblind".
    return {
      fill: color.fill,
      fillColorblind: color.fillColorblind,
    };
  }

  throw new Error(
    `Failed to find the fill for the "${suitJson.name}" suit. (There is no corresponding color named "${suitJson.name}" and this suit has no clue colors specified.)`,
  );
}
