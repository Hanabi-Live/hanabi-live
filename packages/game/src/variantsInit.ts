import { assertDefined } from "complete-common";
import {
  DEFAULT_CLUE_RANKS,
  DEFAULT_FINISHED_STACK_LENGTH,
} from "./constants.ts";
import { Pip } from "./enums/Pip.ts";
import {
  DEFAULT_CARD_RANKS,
  START_CARD_RANK,
  SUIT_INVERTED_SUFFIX,
  SUIT_REVERSED_SUFFIX,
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

/**
 * The suit that a variant lists by this name. The suits map has each suit and its reversed version.
 * A name can also have `SUIT_INVERTED_SUFFIX` before the reversed suffix, such as "Rainbow Inverted
 * Reversed", for the suit with inverted cards.
 */
function getVariantSuit(
  suitsMap: ReadonlyMap<string, Suit>,
  suitName: string,
): Suit | undefined {
  const suit = suitsMap.get(suitName);
  if (suit !== undefined) {
    return suit;
  }
  const reversed = suitName.endsWith(SUIT_REVERSED_SUFFIX);
  const withoutReversed = reversed
    ? suitName.slice(0, -SUIT_REVERSED_SUFFIX.length)
    : suitName;
  if (!withoutReversed.endsWith(SUIT_INVERTED_SUFFIX)) {
    return undefined;
  }
  const baseName = withoutReversed.slice(0, -SUIT_INVERTED_SUFFIX.length);
  const baseSuit = suitsMap.get(
    reversed ? `${baseName}${SUIT_REVERSED_SUFFIX}` : baseName,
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

  // If "clueStarved" is not specified, assume false.
  const clueStarved = variantDescription.clueStarved ?? false;

  // If "alternatingClues" is not specified, assume false.
  const alternatingClues = variantDescription.alternatingClues ?? false;

  // If "cowAndPig" is not specified, assume false.
  const cowAndPig = variantDescription.cowAndPig ?? false;

  // If "duck" is not specified, assume false.
  const duck = variantDescription.duck ?? false;

  // If "emptyClues" is not specified, assume false.
  const emptyClues = variantDescription.emptyClues ?? false;

  // If "colorCluesTouchNothing" is not specified, assume false (that is, cluing colors in this
  // variant works normally).
  const colorCluesTouchNothing =
    variantDescription.colorCluesTouchNothing ?? false;

  // If "rankCluesTouchNothing" is not specified, assume false (that is, cluing ranks in this
  // variant works normally).
  const rankCluesTouchNothing =
    variantDescription.rankCluesTouchNothing ?? false;

  // If "oddsAndEvens" is not specified, assume false (that is, cluing ranks in this variant works
  // normally).
  const oddsAndEvens = variantDescription.oddsAndEvens ?? false;

  // If "synesthesia" is not specified, assume false.
  const synesthesia = variantDescription.synesthesia ?? false;

  // If "funnels" is not specified, assume false (that is, cluing ranks in this variant works
  // normally).
  const funnels = variantDescription.funnels ?? false;

  // If "chimneys" is not specified, assume false (that is, cluing ranks in this variant works
  // normally).
  const chimneys = variantDescription.chimneys ?? false;

  // If "upOrDown" is not specified, assume false.
  const upOrDown = variantDescription.upOrDown ?? false;

  // If "throwItInAHole" is not specified, assume false.
  const throwItInAHole = variantDescription.throwItInAHole ?? false;

  // If "sudoku" is not specified, assume false (that is, the play stacks work normally).
  const sudoku = variantDescription.sudoku ?? false;

  // If "deckPlays" is not specified, assume false.
  const deckPlays = variantDescription.deckPlays ?? false;

  // If "allOrNothing" is not specified, assume false.
  const allOrNothing = variantDescription.allOrNothing ?? false;

  // If "oneExtraCard" is not specified, assume false.
  const oneExtraCard = variantDescription.oneExtraCard ?? false;

  // If "oneLessCard" is not specified, assume false.
  const oneLessCard = variantDescription.oneLessCard ?? false;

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
    clueStarved,
    alternatingClues,
    cowAndPig,
    duck,
    emptyClues,
    colorCluesTouchNothing,
    rankCluesTouchNothing,
    oddsAndEvens,
    synesthesia,
    funnels,
    chimneys,
    upOrDown,
    throwItInAHole,
    sudoku,
    deckPlays,
    allOrNothing,
    oneExtraCard,
    oneLessCard,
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
  // If the clue colors were not specified in the JSON, derive them from the suits.
  if (variantDescription.clueColors === undefined) {
    const clueColors: Color[] = [];

    for (const suit of suits) {
      if (suit.allClueColors) {
        // If a suit is touched by all colors, then we do not want to add every single clue color to
        // the variant clue list.
        continue;
      }

      for (const color of suit.clueColors) {
        if (!clueColors.includes(color)) {
          clueColors.push(color);
        }
      }
    }

    return clueColors;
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
