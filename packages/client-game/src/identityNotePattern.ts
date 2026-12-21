import type { Suit, Variant } from "@hanabi-live/game";
import { START_CARD_RANK } from "@hanabi-live/game";
import { assertDefined } from "complete-common";
import { getSuitAbbreviations, START_NOTE_LETTER } from "./abbreviations.ts";

/**
 * The names of the groups in an identity note pattern that capture a suit, one for each alternative
 * that has a suit. They are lowercase because callers may lowercase the whole pattern.
 */
export const SUIT_GROUP_NAMES = ["suit1", "suit2", "suit3"] as const;

/** The names of the groups in an identity note pattern that capture a rank. */
export const RANK_GROUP_NAMES = ["rank1", "rank2", "rank3"] as const;

/**
 * The name of the group in an identity note pattern that captures squished letters (such as `r1b`).
 */
export const SQUISH_GROUP_NAME = "squish";

/** The identity note pattern of each variant, made when it is first needed. */
const identityNotePatterns = new WeakMap<Variant, RegExp>();

/**
 * The regular expression that detects "identity notes" in a variant: notes about the possible
 * identities of a card, such as `this is a [red 1]`. The variant's metadata, not its name, turns on
 * the Up or Down shorthands.
 */
export function getIdentityNotePattern(variant: Variant): RegExp {
  let pattern = identityNotePatterns.get(variant);
  if (pattern === undefined) {
    // The pattern is all lowercase, so it matches lowercase text.
    pattern = new RegExp(
      createIdentityNotePattern(
        variant.suits,
        // The START card has its own words. Its internal rank is not a rank in a note.
        variant.ranks.filter((rank) => rank !== START_CARD_RANK),
        getSuitAbbreviations(variant),
        variant.upOrDown,
      ),
    );
    identityNotePatterns.set(variant, pattern);
  }
  return pattern;
}

function createIdentityNotePattern(
  suits: readonly Suit[],
  ranks: readonly number[],
  suitAbbreviations: readonly string[],
  isUpOrDown: boolean,
): string {
  const suitAlternation = createSuitAlternation(suits, suitAbbreviations);
  const rankAlternation = createRankAlternation(ranks, isUpOrDown);
  const squishPattern = createSquishPattern(
    suitAbbreviations,
    ranks,
    isUpOrDown,
  );

  // A regular expression cannot reuse a group name, so each alternative gets its own groups.
  const [suitThenRankSuit, rankThenSuitSuit, suitOnly] = SUIT_GROUP_NAMES;
  const [suitThenRankRank, rankThenSuitRank, rankOnly] = RANK_GROUP_NAMES;
  const suitThenRank = `(?<${suitThenRankSuit}>${suitAlternation}) ?(?<${suitThenRankRank}>${rankAlternation})`;
  const rankThenSuit = `(?<${rankThenSuitRank}>${rankAlternation}) ?(?<${rankThenSuitSuit}>${suitAlternation})`;
  const squish = `(?<${SQUISH_GROUP_NAME}>${squishPattern})`;

  return `^(?:${suitThenRank}|${rankThenSuit}|(?<${suitOnly}>${suitAlternation})|(?<${rankOnly}>${rankAlternation})|${squish})$`;
}

function createSuitAlternation(
  suits: readonly Suit[],
  suitAbbreviations: readonly string[],
): string {
  if (suits.length !== suitAbbreviations.length) {
    throw new Error(
      "The number of suits was not the same as the number of suit abbreviations.",
    );
  }

  let alternation = "";

  for (const [suitIndex, suit] of suits.entries()) {
    if (suitIndex !== 0) {
      alternation += "|";
    }

    const suitAbbreviation = suitAbbreviations[suitIndex];
    assertDefined(
      suitAbbreviation,
      `Failed to find the suit abbreviation for index: ${suitIndex}`,
    );

    alternation += suitAbbreviation.toLowerCase();
    alternation += "|";
    alternation += suit.displayName.toLowerCase();
  }

  return alternation;
}

/** The letters and numbers that stand for a rank in a note. */
function getRankStrings(
  ranks: readonly number[],
  isUpOrDown: boolean,
): readonly string[] {
  const rankStrings = ranks.map((r) => r.toString());
  return isUpOrDown ? [...rankStrings, "0", START_NOTE_LETTER] : rankStrings;
}

function createRankAlternation(
  ranks: readonly number[],
  isUpOrDown: boolean,
): string {
  const rankStrings = getRankStrings(ranks, isUpOrDown);
  return (isUpOrDown ? [...rankStrings, "start"] : rankStrings).join("|");
}

function createSquishPattern(
  suitAbbreviations: readonly string[],
  ranks: readonly number[],
  isUpOrDown: boolean,
): string {
  const allNoteLetters = [
    ...getRankStrings(ranks, isUpOrDown),
    ...suitAbbreviations,
  ];
  return `[${allNoteLetters.join("").toLowerCase()}]+`;
}
