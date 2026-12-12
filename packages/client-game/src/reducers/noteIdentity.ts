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
  RANK_GROUP_NAMES,
  SQUISH_GROUP_NAME,
  SUIT_GROUP_NAMES,
  getIdentityNotePattern,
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

/** One card identity of a keyword, as a note writes it, such as `r1` or `!3`. */
interface WrittenIdentity {
  readonly text: string;
  readonly isNegative: boolean;
  readonly suitIndex: SuitIndex | undefined;
  readonly rank: Rank | undefined;
}

/**
 * Writes a keyword of card identities in one form, such as `ry1`, `yr1`, or `r1,y1` to `r1, y1`, or
 * returns `undefined` when the keyword is not only card identities. Squished letters become one
 * identity for each suit and rank that they name. The identities are in the order of the suits of
 * the variant and then of the ranks, with the identities that remove possibilities last. A comma
 * and a space separate them. The keyword keeps its meaning.
 */
export function normalizeIdentityKeyword(
  variant: Variant,
  keyword: string,
): string | undefined {
  const pattern = identityPattern(getIdentityNotePattern(variant));
  const identities: WrittenIdentity[] = [];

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
    if (extractSquishText(match) === undefined) {
      const { suitIndices, ranks } = parseIdentities(variant, lowercaseSegment);
      identities.push({
        text: `${prefix}${positiveSegment}`,
        isNegative,
        suitIndex: suitIndices[0],
        rank: ranks[0],
      });
      continue;
    }

    // Keep the case of the letters that the player typed.
    const suits: Array<{ letter: string; suitIndex: SuitIndex }> = [];
    const ranks: Array<{ letter: string; rank: Rank }> = [];
    // A squished segment has only ASCII letters and digits.
    for (let i = 0; i < lowercaseSegment.length; i++) {
      const letter = positiveSegment.charAt(i);
      const suitIndex = parseSuit(variant, lowercaseSegment.charAt(i));
      const rank = parseRank(lowercaseSegment.charAt(i));
      if (suitIndex !== undefined) {
        suits.push({
          letter,
          suitIndex,
        });
      } else if (rank !== undefined) {
        ranks.push({
          letter,
          rank,
        });
      }
    }

    for (const suit of suits.length > 0 ? suits : [undefined]) {
      for (const rank of ranks.length > 0 ? ranks : [undefined]) {
        identities.push({
          text: `${prefix}${suit?.letter ?? ""}${rank?.letter ?? ""}`,
          isNegative,
          suitIndex: suit?.suitIndex,
          rank: rank?.rank,
        });
      }
    }
  }

  const texts = identities
    .toSorted((a, b) => compareIdentities(variant, a, b))
    .map((identity) => identity.text);
  return [...new Set(texts)].join(", ");
}

/**
 * Orders the identities of a keyword: the ones that add possibilities first, then by suit, with
 * ranks without a suit last, and then by rank, with a suit without a rank first.
 */
function compareIdentities(
  variant: Variant,
  a: WrittenIdentity,
  b: WrittenIdentity,
): number {
  const aKeys = identitySortKeys(variant, a);
  const bKeys = identitySortKeys(variant, b);
  const index = aKeys.findIndex((key, i) => key !== bKeys[i]);
  return index === -1 ? 0 : aKeys[index]! - bKeys[index]!;
}

function identitySortKeys(
  variant: Variant,
  identity: WrittenIdentity,
): readonly number[] {
  return [
    Number(identity.isNegative),
    identity.suitIndex ?? variant.suits.length,
    rankOrder(identity.rank),
  ];
}

/** The START card comes before the 1. A suit without a rank comes before both. */
function rankOrder(rank: Rank | undefined): number {
  if (rank === undefined) {
    return -1;
  }
  return rank === START_CARD_RANK ? 0 : rank;
}
