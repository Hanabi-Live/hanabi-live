// The description of a suit that both game screens show on its play stack: its name, and the rules
// that make it special.

import { pluralize } from "@hanabi-live/client-core/utils.ts";
import type { Color, Rank, Suit, SuitIndex, Variant } from "@hanabi-live/game";
import {
  START_CARD_RANK,
  getRankName,
  isCardTouchedByClueColor,
} from "@hanabi-live/game";
import { getSuitAbbreviationForVariant } from "./abbreviations.ts";
import {
  getDeceptiveRankOfSuit,
  getDeceptiveRanks,
} from "./rankLabelColors.ts";

const LIST_FORMAT = new Intl.ListFormat("en", { type: "conjunction" });

function getColorHtml(color: Color): string {
  return `<span style="color: ${color.fillColorblind}">${color.name}</span>`;
}

/** The colors that touch a prism card of a rank, as HTML. */
function getPrismColorHtml(variant: Variant, suit: Suit, rank: Rank): string {
  const colors = variant.clueColors.filter((color) =>
    isCardTouchedByClueColor(variant, color, suit, rank),
  );
  if (colors.length === 0) {
    return "no color";
  }
  if (colors.length > 1 && colors.length === variant.clueColors.length) {
    return "every color";
  }
  return colors.map((color) => getColorHtml(color)).join(", ");
}

/** The lines that describe what makes a suit special, as HTML. A plain suit has none. */
function getSuitRuleLines(
  variant: Variant,
  suitIndex: SuitIndex,
): readonly string[] {
  const suit = variant.suits[suitIndex];
  if (suit === undefined) {
    return [];
  }
  const lines: string[] = [];

  if (suit.oneOfEach) {
    lines.push("Every card is unique.");
  }

  if (suit.clueColors.length > 1) {
    const colors = suit.clueColors.map((color) => getColorHtml(color));
    lines.push(`Touched by ${LIST_FORMAT.format(colors)} color clues.`);
  }

  if (suit.prism) {
    // The START card of "Up or Down" comes first.
    const ranks = [
      ...variant.ranks.filter((rank) => rank === START_CARD_RANK),
      ...variant.ranks.filter((rank) => rank !== START_CARD_RANK),
    ];
    const cards = ranks.map(
      (rank) =>
        `${getRankName(rank)} is ${getPrismColorHtml(variant, suit, rank)}`,
    );
    lines.push(`Colors: ${cards.join(", ")}`);
  }

  if (suit.allClueColors) {
    lines.push("Touched by every color clue.");
  }

  if (suit.noClueColors) {
    // In a Synesthesia variant, a rank also has a color, which touches the card.
    lines.push(
      variant.synesthesia && !suit.noClueRanks
        ? "Touched only by the color clue of its number."
        : "Not touched by any color clue.",
    );
  }

  if (suit.allClueRanks) {
    lines.push("Touched by every number clue.");
  }

  if (suit.noClueRanks) {
    lines.push("Not touched by any number clue.");
  }

  const deceptiveRank = getDeceptiveRankOfSuit(variant, suitIndex);
  if (deceptiveRank !== undefined) {
    const ranks = getDeceptiveRanks(variant);
    const verb = pluralize(ranks.length, "is", "are");
    lines.push(
      `Deceptive: ${LIST_FORMAT.format(ranks.map(String))} ${verb} touched by the number ${deceptiveRank} clue.`,
    );
  }

  if (suit.inverted) {
    lines.push("Inverted: Plays on an attempted discard and vice versa.");
  } else {
    const invertedRanks = variant.specialRanks
      .filter((specialRank) => specialRank.inverted)
      .map((specialRank) => specialRank.rank);
    if (invertedRanks.length > 0) {
      lines.push(
        `Inverted ${LIST_FORMAT.format(invertedRanks.map(String))}: Plays on an attempted discard and vice versa.`,
      );
    }
  }

  return lines;
}

/**
 * The description of a suit, as the HTML of a tooltip: its name, its abbreviation, and its rules.
 */
export function getSuitDescriptionHtml(
  variant: Variant,
  suitIndex: SuitIndex,
): string | undefined {
  const suit = variant.suits[suitIndex];
  if (suit === undefined) {
    return undefined;
  }
  const abbreviation = getSuitAbbreviationForVariant(suit, variant);
  const lines = getSuitRuleLines(variant, suitIndex);

  return `
    <div class="tw:font-semibold tw:text-text">
      ${suit.displayName} (${abbreviation})
    </div>
    ${lines.join("<br>")}
  `.trim();
}
