import { START_CARD_RANK_LABEL } from "@hanabi-live/client-core/constants.ts";
import type { Suit, Variant } from "@hanabi-live/game";
import { ReadonlySet, trimPrefix } from "complete-common";

export const KNOWN_TRASH_NOTES = ["kt", "trash", "stale", "bad"] as const;
export const QUESTION_MARK_NOTES = ["?"] as const;
export const EXCLAMATION_MARK_NOTES = ["!"] as const;
export const SPOOK_NOTES = ["spook", "spk"] as const;

export const CHOP_MOVED_NOTES = [
  "cm",
  "chop move",
  "chop moved",
  "5cm", // 5's Chop Move
  "e5cm", // Early 5's Chop Move
  "tcm", // Trash Chop Move
  "tccm", // Tempo Clue Chop Move
  "sdcm", // Scream Discard Chop Move
  "esdcm", // Echo Scream Discard Chop Move
  "sbpcm", // Scream Blind Play Chop Move
  "ocm", // Order Chop Move
  "tocm", // Trash Order Chop Move
  "mcm", // Misplay Chop Move
  "uutdcm", // Unnecessary Unknown Trash Discharge Chop Move
  "uuddcm", // Unnecessary Unknown Dupe Discharge Chop Move
  "dtccm", // Duplicitous Tempo Clue Chop Move
  "atcm", // Assisted Trash Chop Move
  "ttcm", // Time Travel Chop Move
  "bd", // Baton Discard
] as const;

export const FINESSED_NOTES = [
  "f", // Finesse
  "xf", // Unclued Finesse / Call To Play
  "ctp", // Call To Play
  "hf", // Hidden Finesse
  "sf", // Sarcastic Finesse
  "cf", // Certain Finesse / Composition Finesse
  "pf", // Priority Finesse
  "gd", // Gentleman's Discard
] as const;

export const DISCARD_PERMISSION_NOTES = ["ptd", "ctd", "discard"] as const;
export const NEEDS_FIX_NOTES = ["fix", "fixme"] as const;
export const BLANK_NOTES = ["blank", "unknown"] as const;
export const CLUED_NOTES = ["clued", "cl"] as const;
export const UNCLUED_NOTES = ["unclued", "x", "xf", "ctp"] as const;

/**
 * Contains only lowercase letters. Thus, when checking against the set, the input must also be
 * lowercase.
 */
export const ALL_RESERVED_NOTES = new ReadonlySet<string>([
  ...KNOWN_TRASH_NOTES,
  ...QUESTION_MARK_NOTES,
  ...EXCLAMATION_MARK_NOTES,
  ...SPOOK_NOTES,
  ...CHOP_MOVED_NOTES,
  ...FINESSED_NOTES,
  ...DISCARD_PERMISSION_NOTES,
  ...NEEDS_FIX_NOTES,
  ...BLANK_NOTES,
  ...CLUED_NOTES,
  ...UNCLUED_NOTES,
]);

const ALPHABET = "abcdefghijklmnopqrstuvwxyz";

/** The letter that means the START card in a note of an Up or Down variant. */
export const START_NOTE_LETTER = START_CARD_RANK_LABEL.toLowerCase();

/**
 * Suit abbreviations are hard-coded in the "suits.json" file. In some variants, two or more suits
 * can have overlapping letter abbreviations. If this is the case, we dynamically find a new
 * abbreviation by using the left-most unused letter.
 *
 * Note that we cannot simply hard-code an alternate abbreviation in the "suits.json" file because
 * there are too many overlapping possibilities.
 *
 * In an Up or Down variant, no suit gets the letter of the START card, such as Sky. In a note, that
 * letter always means the START card.
 */
function getUppercaseSuitAbbreviationsForVariant(
  variantName: string,
  suits: readonly Suit[],
  isUpOrDown: boolean,
): readonly string[] {
  const lowercaseAbbreviations: string[] = [];
  const takenLetters = isUpOrDown ? [START_NOTE_LETTER] : [];

  for (const suit of suits) {
    const lowercaseAbbreviationToUse = getLowercaseSuitAbbreviationToUse(
      variantName,
      suit,
      [...takenLetters, ...lowercaseAbbreviations],
    );
    lowercaseAbbreviations.push(lowercaseAbbreviationToUse);
  }

  // Validate that each suit has a valid abbreviation.
  for (const abbreviation of lowercaseAbbreviations) {
    if (abbreviation.trim() === "") {
      throw new Error(
        `The variant "${variantName}" has an invalid suit abbreviation.`,
      );
    }
  }

  // Validate that each suit has a unique abbreviation.
  const abbreviationSet = new Set(lowercaseAbbreviations);
  if (abbreviationSet.size !== lowercaseAbbreviations.length) {
    throw new Error(
      `The variant "${variantName}" has two suits with the same abbreviation: ${lowercaseAbbreviations}`,
    );
  }

  return lowercaseAbbreviations.map((abbreviation) =>
    abbreviation.toUpperCase(),
  );
}

function getLowercaseSuitAbbreviationToUse(
  variantName: string,
  suit: Suit,
  lowercaseAbbreviationsUsedSoFar: readonly string[],
): string {
  const lowercaseAbbreviation = suit.abbreviation.toLowerCase();
  if (!lowercaseAbbreviationsUsedSoFar.includes(lowercaseAbbreviation)) {
    return lowercaseAbbreviation;
  }

  // There is an overlap with the normal abbreviation. Earlier suits can use every letter of the
  // name, such as "Gray" after red, yellow, green, and aqua. Then the suit gets the first free
  // letter of the alphabet.
  const suitCharactersToConsider =
    trimPrefix(suit.displayName, "Dark ") + ALPHABET;
  for (const suitCharacter of suitCharactersToConsider) {
    if (suitCharacter === " ") {
      continue;
    }

    const suitLetterLowercase = suitCharacter.toLowerCase();
    if (
      !lowercaseAbbreviationsUsedSoFar.includes(suitLetterLowercase)
      && !ALL_RESERVED_NOTES.has(suitLetterLowercase) // For example, ban "f"
    ) {
      return suitLetterLowercase;
    }
  }

  throw new Error(
    `Failed to find a suit abbreviation for "${suit.name}" in the variant of "${variantName}". (We went through every letter and did not find a match.)`,
  );
}

/** The suit abbreviations of each variant, made when they are first needed. */
const suitAbbreviations = new WeakMap<Variant, readonly string[]>();

/** The uppercase abbreviation of each suit of the variant, in the order of its suits. */
export function getSuitAbbreviations(variant: Variant): readonly string[] {
  let abbreviations = suitAbbreviations.get(variant);
  if (abbreviations === undefined) {
    abbreviations = getUppercaseSuitAbbreviationsForVariant(
      variant.name,
      variant.suits,
      variant.upOrDown,
    );
    suitAbbreviations.set(variant, abbreviations);
  }
  return abbreviations;
}

/** The suit's letter in colorblind mode for a card whose suit is not known. */
export const UNKNOWN_SUIT_ABBREVIATION = "?";

/**
 * Given an existing variant, find the suit abbreviation for a suit. (Suit abbreviations are dynamic
 * and depend on the specific variant.)
 *
 * It is possible for this function to take in the "Unknown" suit, so we want to provide a fallback
 * without throwing an error.
 */
export function getSuitAbbreviationForVariant(
  suitToMatch: Suit,
  variant: Variant,
): string {
  const suitIndex = variant.suits.findIndex(
    (suit) => suit.name === suitToMatch.name,
  );

  if (suitIndex === -1) {
    return UNKNOWN_SUIT_ABBREVIATION;
  }

  const suitAbbreviation = getSuitAbbreviations(variant)[suitIndex];
  return suitAbbreviation ?? UNKNOWN_SUIT_ABBREVIATION;
}
