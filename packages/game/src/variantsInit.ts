import { assertDefined } from "complete-common";
import {
  DEFAULT_CLUE_RANKS,
  DEFAULT_FINISHED_STACK_LENGTH,
} from "./constants.ts";
import { withFalseDefaults } from "./defaultFalse.ts";
import { Pip } from "./enums/Pip.ts";
import {
  DEFAULT_CARD_RANKS,
  START_CARD_RANK,
  SUIT_INVERTED_SUFFIX,
} from "./generated/protocol.ts";
import type { Color } from "./interfaces/Color.ts";
import type { Suit } from "./interfaces/Suit.ts";
import type { Variant } from "./interfaces/Variant.ts";
import type { VariantDescription } from "./interfaces/VariantDescription.ts";
import type { Rank } from "./types/Rank.ts";
import type { VariantId } from "./types/VariantId.ts";

const AUTO_PIP_PRIORITY = [
  Pip.hanabiRed1,
  Pip.hanabiYellow2,
  Pip.hanabiGreen3,
  Pip.hanabiBlue4,
  Pip.hanabiWhite5,
  Pip.hanabiAltWhite6,
  Pip.hanabiAltBlue7,
  // A deck can have more suits than there are Hanabi pips, so the other pips come after them.
  ...Object.values(Pip),
] as const;

/** The rules of a variant that are on or off, in the variant order (see `AGENTS.md`). */
const RULE_KEYS = [
  "emptyClues",
  "clueStarved",
  "alternatingClues",
  "cowAndPig",
  "duck",
  "colorCluesTouchNothing",
  "rankCluesTouchNothing",
  "oddsAndEvens",
  "synesthesia",
  "funnels",
  "chimneys",
  "allOrNothing",
  "deckPlays",
  "upOrDown",
  "throwItInAHole",
  "sudoku",
  "oneExtraCard",
  "oneLessCard",
] as const satisfies ReadonlyArray<keyof Variant>;

/**
 * The suit that a variant lists by this name. The suits map has each suit and its reversed version.
 * A name can also end with `SUIT_INVERTED_SUFFIX`, after the reversed suffix, such as "Rainbow
 * Reversed Inverted", for the suit with inverted cards.
 */
function getVariantSuit(
  suitsMap: ReadonlyMap<string, Suit>,
  suitName: string,
): Suit | undefined {
  const suit = suitsMap.get(suitName);
  if (suit !== undefined) {
    return suit;
  }
  if (!suitName.endsWith(SUIT_INVERTED_SUFFIX)) {
    return undefined;
  }
  const baseSuit = suitsMap.get(
    suitName.slice(0, -SUIT_INVERTED_SUFFIX.length),
  );
  return baseSuit === undefined
    ? undefined
    : {
        ...baseSuit,
        inverted: true,
      };
}

export function createVariant(
  colorsMap: ReadonlyMap<string, Color>,
  suitsMap: ReadonlyMap<string, Suit>,
  variantDescription: VariantDescription,
  id: VariantId,
  recipe: string,
): Variant {
  // Fields are validated in the order that they appear in `CatalogVariant` (in
  // "server/protocol/src/catalog.rs"), which follows the variant order (see `AGENTS.md`).

  // ---------------
  // Core properties
  // ---------------

  // Validate the name.
  if (variantDescription.name === "") {
    throw new Error("Attempted to create a variant with an empty name.");
  }
  const { name } = variantDescription;

  // Validate the suits.
  if (variantDescription.suits.length === 0) {
    throw new Error(`The "${name}" variant has an empty suits array.`);
  }

  // The suits are specified as an array of strings. Convert the strings to objects.
  const suits = variantDescription.suits.map((suitName) => {
    const suit = getVariantSuit(suitsMap, suitName);
    assertDefined(
      suit,
      `The "${name}" variant has a "${suitName}" suit, which does not exist.`,
    );

    return suit;
  });

  // Validate the clue colors (the colors available to clue in this variant) and convert the string
  // array to a color object array.
  const clueColors = getVariantClueColors(variantDescription, colorsMap, suits);

  // The ranks available to clue in this variant. If it is not specified, assume that players can
  // clue the normal ranks.
  const clueRanks = variantDescription.clueRanks ?? [...DEFAULT_CLUE_RANKS];

  // The catalog omits the default stack size.
  const stackSize =
    variantDescription.stackSize ?? DEFAULT_FINISHED_STACK_LENGTH;

  // --------------------------------------
  // Computed `Variant` properties (part 1)
  // --------------------------------------

  // Derive the ranks that the cards of each suit will be. (This must be before validating the
  // special rank properties.)
  const ranks: Rank[] = [...DEFAULT_CARD_RANKS].slice(0, stackSize);
  if (variantDescription.upOrDown === true) {
    // The "Up or Down" variants have START cards.
    ranks.push(START_CARD_RANK);
  }

  const pips: Pip[] = [];
  for (const suit of suits) {
    const { pip } = suit;
    if (pip === "none") {
      throw new Error(`The "${suit.name}" suit has no pip.`);
    }

    if (pip === "auto") {
      const match = AUTO_PIP_PRIORITY.find(
        (candidatePip) => !pips.includes(candidatePip),
      );
      assertDefined(
        match,
        `Failed to find an automatic pip for suit: ${suit.name}`,
      );
      pips.push(match);
    } else {
      pips.push(pip);
    }
  }

  // --------------------------------------------
  // Special rank properties (from `VariantJson`)
  // --------------------------------------------

  // Validate the "specialRanks" property (such as for "Rainbow-Ones" or "Orange-Ones"). If it is
  // not specified, assume that there are no special ranks.
  const specialRanks = (variantDescription.specialRanks ?? []).map(
    (special) => {
      if (!ranks.includes(special.rank)) {
        throw new Error(
          `The "specialRanks" property for the variant "${variantDescription.name}" has an invalid rank: ${special.rank}`,
        );
      }

      return {
        rank: special.rank,
        allClueColors: special.allClueColors ?? false,
        allClueRanks: special.allClueRanks ?? false,
        noClueColors: special.noClueColors ?? false,
        noClueRanks: special.noClueRanks ?? false,
        deceptive: special.deceptive ?? false,
        inverted: special.inverted ?? false,
      };
    },
  );

  // Validate the "criticalRanks" property. If it is not specified, assume an empty array (that is,
  // there are no critical ranks).
  const criticalRanks = variantDescription.criticalRanks ?? [];
  for (const criticalRank of criticalRanks) {
    if (!ranks.includes(criticalRank)) {
      throw new Error(
        `The "criticalRanks" property for the variant "${variantDescription.name}" has an invalid rank: ${criticalRank}`,
      );
    }
  }

  // If "scarceOnes" is not specified, assume false (that is, there is the usual number of ones per
  // suit).
  const scarceOnes = variantDescription.scarceOnes ?? false;

  // Validate the "abundantRanks" property. If it is not specified, assume an empty array (that is,
  // there are no abundant ranks).
  const abundantRanks = variantDescription.abundantRanks ?? [];
  for (const abundantRank of abundantRanks) {
    if (!ranks.includes(abundantRank)) {
      throw new Error(
        `The "abundantRanks" property for the variant "${variantDescription.name}" has an invalid rank: ${abundantRank}`,
      );
    }
  }

  // -------------------------------------
  // Rule properties (from `VariantJson`)
  // -------------------------------------

  // A rule that the description leaves out is off.
  const rules = withFalseDefaults(variantDescription, RULE_KEYS);

  // --------------------------------------
  // Computed `Variant` properties (part 2)
  // --------------------------------------

  const maxScore = suits.length * stackSize;

  const hasInverted =
    suits.some((suit: Suit) => suit.inverted)
    || specialRanks.some((special) => special.inverted);

  // Add it to the map.
  const variant: Variant = {
    name,
    suits,
    ranks,
    pips,

    clueColors,
    clueRanks,
    stackSize,

    specialRanks,

    criticalRanks,
    scarceOnes,
    abundantRanks,
    ...rules,
    hasInverted,

    id,
    recipe,

    maxScore,
  };

  return variant;
}

function getVariantClueColors(
  variantDescription: VariantDescription,
  COLORS: ReadonlyMap<string, Color>,
  suits: readonly Suit[],
): readonly Color[] {
  // If the clue colors were not specified in the JSON, derive them from the suits, in the order of
  // "colors.json". (A suit that every color touches does not add every color.)
  if (variantDescription.clueColors === undefined) {
    return [...COLORS.values()].filter((color) =>
      suits.some(
        (suit) => !suit.allClueColors && suit.clueColors.includes(color),
      ),
    );
  }

  // The clue colors are specified as an array of strings. Convert the strings to objects.
  return variantDescription.clueColors.map((colorString) => {
    const color = COLORS.get(colorString);
    assertDefined(
      color,
      `The "${variantDescription.name}" variant has a clue color of "${colorString}", which does not exist.`,
    );

    return color;
  });
}
