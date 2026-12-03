// The description of a suit that both game screens show on its play stack: its name, and the rules
// that make it special.

import type { Color, Rank, SuitIndex, Variant } from "@hanabi-live/game";
import {
  START_CARD_RANK,
  getColorForPrismCard,
  getSpecialRank,
} from "@hanabi-live/game";
import { getSuitAbbreviationForVariant } from "./abbreviations.ts";
import {
  getDeceptiveRankOfSuit,
  getDeceptiveRanks,
} from "./rankLabelColors.ts";

function getColorHtml(color: Color): string {
  return `<span style="color: ${color.fillColorblind}">${color.name}</span>`;
}

/**
 * The color that touches a prism card of a rank, as HTML. The rule of a special rank wins over the
 * color of the prism card.
 */
function getPrismColorHtml(variant: Variant, rank: Rank): string {
  const specialRank = getSpecialRank(variant, rank);
  if (specialRank?.allClueColors === true) {
    return "every color";
  }
  if (specialRank?.noClueColors === true) {
    return "no color";
  }

  return getColorHtml(getColorForPrismCard(variant, rank));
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
    lines.push(`Touched by ${colors.join(", ")} color clues.`);
  }

  if (suit.prism) {
    // The START card of "Up or Down" comes first.
    const ranks = [
      ...variant.ranks.filter((rank) => rank === START_CARD_RANK),
      ...variant.ranks.filter((rank) => rank !== START_CARD_RANK),
    ];
    const cards = ranks.map((rank) => {
      const rankName = rank === START_CARD_RANK ? "START" : rank.toString();
      return `${rankName} is ${getPrismColorHtml(variant, rank)}`;
    });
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
    const verb = ranks.length === 1 ? "is" : "are";
    lines.push(
      `Deceptive: ${ranks.join(" and ")} ${verb} touched by number ${deceptiveRank} clue.`,
    );
  }

  if (suit.inverted) {
    lines.push("Inverted: Plays on at attempted discard and vice-versa.");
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
