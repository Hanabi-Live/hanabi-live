import { START_CARD_RANK_LABEL } from "@hanabi-live/client-core/constants.ts";
import type {
  CardIdentity,
  Rank,
  SuitIndex,
  SuitRankTuple,
  Variant,
} from "@hanabi-live/game";
import { DEFAULT_CARD_RANKS, START_CARD_RANK } from "@hanabi-live/game";
import { eRange, newArray } from "complete-common";
import { ALL_RESERVED_NOTES, getSuitAbbreviations } from "../abbreviations.ts";
import {
  getIdentityNotePattern,
  RANK_GROUP_NAMES,
  SQUISH_GROUP_NAME,
  SUIT_GROUP_NAMES,
} from "../identityNotePattern.ts";

/**
 * Represents the card identities that a card could possibly be.
 *
 * For example, in a "No Variant" game:
 *
 * ```ts
 * {
 *   suitIndices: [0, 1],
 *   ranks: [1],
 * }
 * ```
 *
 * This means that the card can possibly be a red 1 or a yellow 1.
 */
interface CardIdentities {
  readonly suitIndices: SuitIndex[];
  readonly ranks: Rank[];
}

function parseSuit(variant: Variant, suitText: string): SuitIndex | undefined {
  const suitAbbreviationIndex = getSuitAbbreviations(variant).findIndex(
    (abbreviation) => abbreviation.toLowerCase() === suitText,
  );
  if (suitAbbreviationIndex !== -1) {
    return suitAbbreviationIndex as SuitIndex;
  }

  const suitNameIndex = variant.suits.findIndex(
    (suit) => suit.displayName.toLowerCase() === suitText,
  );
  return suitNameIndex === -1 ? undefined : (suitNameIndex as SuitIndex);
}

function parseRank(rankText: string): Rank | undefined {
  switch (rankText) {
    case "0":
    case START_CARD_RANK_LABEL.toLowerCase():
    case START_CARD_RANK_LABEL: {
      return START_CARD_RANK;
    }

    default: {
      return (
        DEFAULT_CARD_RANKS.find((rank) => rank.toString() === rankText)
        ?? undefined
      );
    }
  }
}

const identityPatterns = new Map<string, RegExp>();

/** Variant identity patterns are large, so compile each one once. */
function identityPattern(pattern: string): RegExp {
  let regExp = identityPatterns.get(pattern);
  if (regExp === undefined) {
    regExp = new RegExp(pattern);
    identityPatterns.set(pattern, regExp);
  }
  return regExp;
}

/**
 * Parse a string into a `CardIdentity`.
 *
 * @param variant The game variant.
 * @param keyword The string to be parsed.
 * @returns The identity, "original" to undo a morph, or undefined if the string is not an identity.
 */
export function parseIdentity(
  variant: Variant,
  keyword: string,
): CardIdentity | "original" | undefined {
  if (keyword.toLowerCase() === "blank") {
    // Create a blank morph.
    return {
      suitIndex: undefined,
      rank: undefined,
    };
  }

  if (keyword === "") {
    // Return morph to original.
    return "original";
  }

  const identityMatch = identityPattern(
    getIdentityNotePattern(variant).toLowerCase(),
  ).exec(keyword.toLowerCase());

  if (identityMatch !== null) {
    const suitText = extractSuitText(identityMatch);
    const rankText = extractRankText(identityMatch);
    if (suitText !== undefined && rankText !== undefined) {
      return {
        suitIndex: parseSuit(variant, suitText),
        rank: parseRank(rankText),
      };
    }
  }

  return undefined;
}

function parseIdentities(variant: Variant, keyword: string): CardIdentities {
  const identityMatch = identityPattern(getIdentityNotePattern(variant)).exec(
    keyword,
  );
  let suitIndex: SuitIndex | undefined;
  let rank: Rank | undefined;
  if (identityMatch !== null) {
    const squishText = extractSquishText(identityMatch);
    const suitIndices: SuitIndex[] = [];
    const ranks: Rank[] = [];
    if (squishText !== undefined) {
      for (const letter of squishText) {
        suitIndex = parseSuit(variant, letter);
        rank = parseRank(letter);
        if (suitIndex !== undefined) {
          suitIndices.push(suitIndex);
        } else if (rank !== undefined) {
          ranks.push(rank);
        }
      }

      if (suitIndices.length + ranks.length > 0) {
        return {
          suitIndices,
          ranks,
        };
      }
    }
    const suitText = extractSuitText(identityMatch);
    if (suitText !== undefined) {
      suitIndex = parseSuit(variant, suitText);
    }
    const rankText = extractRankText(identityMatch);
    if (rankText !== undefined) {
      rank = parseRank(rankText);
    }
  }

  return {
    suitIndices: suitIndex === undefined ? [] : [suitIndex],
    ranks: rank === undefined ? [] : [rank],
  };
}

/**
 * Whether a keyword declares card identities, such as `r3`, `rb23`, or `r,!2`. The keyword must
 * already be lowercase.
 */
export function isIdentityKeyword(variant: Variant, keyword: string): boolean {
  const pattern = identityPattern(getIdentityNotePattern(variant));
  return keyword.split(",").every((segmentRaw) => {
    const segment = segmentRaw.trim();
    const positiveSegment = segment.startsWith("!")
      ? segment.slice(1).trim()
      : segment;
    return positiveSegment !== "" && pattern.test(positiveSegment);
  });
}

function identityMapToArray(
  variant: Variant,
  identityMap: ReadonlyArray<readonly boolean[]>,
): readonly SuitRankTuple[] {
  const possibilities: SuitRankTuple[] = [];

  for (const rank of variant.ranks) {
    const suitArray = identityMap[rank];
    if (suitArray === undefined) {
      continue;
    }

    for (const [i, isRankSuitCombinationPossible] of suitArray.entries()) {
      const suitIndex = i as SuitIndex;
      if (isRankSuitCombinationPossible) {
        possibilities.push([suitIndex, rank]);
      }
    }
  }

  return possibilities;
}

/**
 * Examines a single square-bracket-enclosed part of a note (a keyword) and returns the set of card
 * possibilities that it declares.
 *
 * Examples:
 * - `red` --> `[[0,1], [0,2], [0,3], [0,4], [0,5]]`
 * - `red 3, blue 3` --> `[[0,3], [3,3]]`
 * - `rb23` --> `[[0,2], [3,2], [0,3], [3,3]]`
 * - `r,b,2,3` --> all reds, blues, 2's, and 3's
 * - `r,!2,!3` --> `[[0,1], [0,4], [0,5]]`
 */
function getPossibilitiesFromKeyword(
  variant: Variant,
  keyword: string,
): readonly SuitRankTuple[] {
  const { positiveCardIdentities, negativeCardIdentities } =
    getCardIdentitiesFromKeyword(variant, keyword);

  /**
   * The first index is the rank, the second index is the suit. (Unlike a standard array, there
   * should not be an element at the 0th index, because there is no 0th rank.)
   */
  const identityMap: boolean[][] = [];

  const positiveRanks = new Set(
    positiveCardIdentities.length > 0 ? [] : variant.ranks,
  );

  // Fill the identity map with an array for each rank.
  for (const rank of variant.ranks) {
    const identityArrayValue = positiveRanks.has(rank);
    const identityArray = newArray(variant.suits.length, identityArrayValue);
    identityMap[rank] = identityArray as boolean[];
  }

  // Add positive items and remove negative items.
  for (const cardIdentitiesArray of [
    positiveCardIdentities,
    negativeCardIdentities,
  ]) {
    const isPositive = cardIdentitiesArray === positiveCardIdentities;
    for (const cardIdentities of cardIdentitiesArray) {
      const ranks =
        cardIdentities.ranks.length > 0 ? cardIdentities.ranks : variant.ranks;
      const suitIndices =
        cardIdentities.suitIndices.length > 0
          ? cardIdentities.suitIndices
          : [...eRange(variant.suits.length)];

      for (const rank of ranks) {
        for (const suitIndex of suitIndices) {
          identityMap[rank]![suitIndex] = isPositive;
        }
      }
    }
  }

  return identityMapToArray(variant, identityMap);
}

function getCardIdentitiesFromKeyword(variant: Variant, keyword: string) {
  const positiveCardIdentities: CardIdentities[] = []; // Any combination of suits and ranks
  const negativeCardIdentities: CardIdentities[] = []; // Any negative cluing, such as `!r1` or `!3`

  for (const keywordSegmentRaw of keyword.split(",")) {
    const keywordSegment = keywordSegmentRaw.trim();
    const isNegative = keywordSegment.startsWith("!");
    const keywordSegmentWithoutExclamationPoint = isNegative
      ? keywordSegment.slice(1).trim()
      : keywordSegment;
    const cardIdentities = parseIdentities(
      variant,
      keywordSegmentWithoutExclamationPoint,
    );
    if (isNegative) {
      negativeCardIdentities.push(cardIdentities);
    } else {
      positiveCardIdentities.push(cardIdentities);
    }
  }

  return {
    positiveCardIdentities,
    negativeCardIdentities,
  };
}

/**
 * Examines a whole note and for each keyword that declares card possibilities, merges them into one
 * list.
 */
export function getPossibilitiesFromKeywords(
  variant: Variant,
  keywords: readonly string[],
): readonly SuitRankTuple[] {
  let possibilities: readonly SuitRankTuple[] = [];

  // Empty keyword list returns all possibilities.
  for (const keyword of keywords.length > 0 ? keywords : [""]) {
    if (keyword === "!") {
      continue;
    }
    const newPossibilities = getPossibilitiesFromKeyword(variant, keyword);
    const oldPossibilities = possibilities;
    const intersection = newPossibilities.filter(([newSuitIndex, newRank]) =>
      oldPossibilities.some(
        ([oldSuitIndex, oldRank]) =>
          newSuitIndex === oldSuitIndex && newRank === oldRank,
      ),
    );

    // If this new term completely conflicts with the previous terms, then reset our state to just
    // the new term.
    possibilities = intersection.length === 0 ? newPossibilities : intersection;
  }

  return possibilities;
}

function extractSuitText(match: RegExpMatchArray): string | undefined {
  return firstGroup(match, SUIT_GROUP_NAMES);
}

function extractRankText(match: RegExpMatchArray): string | undefined {
  return firstGroup(match, RANK_GROUP_NAMES);
}

/** Only one alternative of an identity note pattern matches, so at most one group is defined. */
function firstGroup(
  match: RegExpMatchArray,
  groupNames: readonly string[],
): string | undefined {
  for (const groupName of groupNames) {
    const text = match.groups?.[groupName];
    if (text !== undefined) {
      return text;
    }
  }

  return undefined;
}

function extractSquishText(match: RegExpMatchArray): string | undefined {
  const text = match.groups?.[SQUISH_GROUP_NAME]?.trim();

  return text === undefined || ALL_RESERVED_NOTES.has(text.toLowerCase())
    ? undefined
    : text;
}

/**
 * Writes a keyword of card identities with the abbreviation of each suit before the rank and with a
 * comma and a space between the identities, such as `1r,yellow 1` to `r1, y1`, or returns
 * `undefined` when the keyword is not only card identities. Each identity keeps the other letters
 * that the player typed.
 */
export function spaceIdentityKeyword(
  variant: Variant,
  keyword: string,
): string | undefined {
  const pattern = identityPattern(getIdentityNotePattern(variant));
  const segments: string[] = [];

  for (const segmentRaw of keyword.split(",")) {
    const segment = segmentRaw.trim();
    const isNegative = segment.startsWith("!");
    const positiveSegment = isNegative ? segment.slice(1).trim() : segment;
    const lowercaseSegment = positiveSegment.toLowerCase();
    if (ALL_RESERVED_NOTES.has(lowercaseSegment)) {
      return undefined;
    }

    const match = pattern.exec(lowercaseSegment);
    if (match === null) {
      return undefined;
    }

    const prefix = isNegative ? "!" : "";
    segments.push(
      `${prefix}${suitFirst(variant, match, positiveSegment, lowercaseSegment)}`,
    );
  }

  return segments.join(", ");
}

/** Writes a suit name as the abbreviation of the suit, such as `red` to `r`. */
function writeSuit(
  variant: Variant,
  suitText: string,
  typedSuit: string,
): string {
  const suitAbbreviations = getSuitAbbreviations(variant);
  if (
    suitAbbreviations.some(
      (abbreviation) => abbreviation.toLowerCase() === suitText,
    )
  ) {
    return typedSuit;
  }
  const suitIndex = parseSuit(variant, suitText);
  return suitIndex === undefined
    ? typedSuit
    : (suitAbbreviations[suitIndex] ?? typedSuit).toLowerCase();
}

/** Writes one identity with its suit before its rank, such as `1r` to `r1` or `12r` to `r12`. */
function suitFirst(
  variant: Variant,
  match: RegExpMatchArray,
  typedSegment: string,
  lowercaseSegment: string,
): string {
  const suitText = firstGroup(match, SUIT_GROUP_NAMES);
  if (suitText !== undefined) {
    const rankText = firstGroup(match, RANK_GROUP_NAMES) ?? "";
    const isRankFirst = match.groups?.[RANK_GROUP_NAMES[1]] !== undefined;
    const typedSuit = isRankFirst
      ? typedSegment.slice(-suitText.length)
      : typedSegment.slice(0, suitText.length);
    const typedRank = isRankFirst
      ? typedSegment.slice(0, rankText.length)
      : typedSegment.slice(typedSegment.length - rankText.length);
    return `${writeSuit(variant, suitText, typedSuit)}${typedRank}`;
  }

  if (extractSquishText(match) === undefined) {
    return typedSegment;
  }

  // A squished identity has only ASCII letters and digits.
  let suitLetters = "";
  let rankLetters = "";
  for (let i = 0; i < typedSegment.length; i++) {
    const typedLetter = typedSegment.charAt(i);
    if (parseSuit(variant, lowercaseSegment.charAt(i)) === undefined) {
      rankLetters += typedLetter;
    } else {
      suitLetters += typedLetter;
    }
  }
  return `${suitLetters}${rankLetters}`;
}
