// What the suits and rules of the variant builder do, in sentences for its tooltips and for the
// menu of curated variants.

import { joinList, pluralize } from "@hanabi-live/client-core/utils.ts";
import type { RecipeFlag, Suit } from "@hanabi-live/game";
import { getSuitsById, MAX_CLUES, MAX_RANK } from "@hanabi-live/game";
import { capitalizeFirstLetter } from "complete-common";

/** What each rule that takes no rank does, and its icon. */
export const FLAGS = {
  emptyclues: {
    icon: "fa-expand",
    description: "A player can give a clue that touches no cards.",
  },
  starved: {
    icon: "fa-circle-half-stroke",
    description: `A discard or a finished stack gives back half a clue. The team still starts with ${MAX_CLUES} clues.`,
  },
  alt: {
    icon: "fa-right-left",
    description:
      "After the first clue, each clue must be of a different type from the clue before it. For example: color, then rank, then color.",
  },
  cowpig: {
    icon: "fa-cow",
    description:
      'A clue shows the cards that it touches, and only "moo" for a color clue or "oink" for a rank clue.',
  },
  duck: {
    icon: "fa-dove",
    description:
      'A clue shows the cards that it touches, and only "quack". It does not tell its color or rank.',
  },
  cb: {
    icon: "fa-eye-slash",
    description:
      "Color clues touch no cards. A player can give a color clue only when the hand has a card of that color, unless Empty Clues is on.",
  },
  cm: {
    icon: "fa-comment-slash",
    description: "No one can give a color clue.",
  },
  nb: {
    icon: "fa-eye-low-vision",
    description:
      "Rank clues touch no cards. A player can give a rank clue only when the hand has a card of that rank, unless Empty Clues is on.",
  },
  nm: {
    icon: "fa-comment-slash",
    description: "No one can give a rank clue.",
  },
  oe: {
    icon: "fa-divide",
    description:
      'The only rank clues are "odd", which touches 1s, 3s, and 5s, and "even", which touches 2s and 4s.',
  },
  syn: {
    icon: "fa-palette",
    description:
      "There are no rank clues. Each color clue also touches one rank: the first color touches the 1s, the second color the 2s, and so on.",
  },
  funnels: {
    icon: "fa-filter",
    description: "A rank clue also touches every card of a lower rank.",
  },
  chimneys: {
    icon: "fa-industry",
    description: "A rank clue also touches every card of a higher rank.",
  },
  allornothing: {
    icon: "fa-layer-group",
    description:
      "The game ends only when every stack is complete. The team scores 0 if it gets 3 strikes, loses a critical card, or cannot move.",
  },
  deckplays: {
    icon: "fa-hourglass-end",
    description:
      "When 1 card is left in the deck, the player who would draw it can blind-play it instead.",
  },
  updown: {
    icon: "fa-arrows-up-down",
    description:
      "Each stack starts with a 1, a 5, or a START card, and goes up or down from there. Each suit has one 1 and one START card.",
  },
  hole: {
    icon: "fa-circle-dot",
    description:
      "Played cards stay face down, so the score shows only at the end. A 5 gives back no clue.",
  },
  sudoku: {
    icon: "fa-table-cells",
    description:
      "A stack can start at any rank and wraps around, but no two stacks start at the same rank. Each card has two copies, and there are as many ranks as suits.",
  },
  extracard: {
    icon: "fa-circle-plus",
    description: "Each player gets one more card at the start of the game.",
  },
  lesscard: {
    icon: "fa-circle-minus",
    description: "Each player gets one less card at the start of the game.",
  },
} as const satisfies Record<
  RecipeFlag,
  {
    /** The Font Awesome icon of the rule, in the variant builder and the curated variants. */
    readonly icon: string;
    readonly description: string;
  }
>;

/** The Font Awesome icon of a rule, such as "fa-cow" for Cow and Pig. */
export function getFlagIcon(flag: RecipeFlag): string {
  return FLAGS[flag].icon;
}

/** Whether clues touch the cards of a suit in a special way, such as every color clue. */
export function touchesSpecially(suit: Suit): boolean {
  return (
    suit.allClueColors
    || suit.allClueRanks
    || suit.noClueColors
    || suit.noClueRanks
  );
}

/**
 * What a special rank does, with the rule of a suit, or of Deceptive when the suit is `undefined`.
 * The builder shows it before the player picks the rank, so without a rank it says "one rank".
 */
export function getSpecialRankDescription(
  suit: Suit | undefined,
  rank: number | undefined,
): string {
  if (suit === undefined) {
    const start =
      rank === undefined
        ? "There is no clue for one rank. Instead, one other rank clue touches each card of that rank"
        : `There is no ${rank} clue. Instead, one other rank clue touches each ${rank}`;
    return `${start}: the lowest for the first suit, the next for the second suit, and so on.`;
  }
  if (!touchesSpecially(suit)) {
    const card = rank === undefined ? "a card of one rank" : `a ${rank}`;
    return `Playing ${card} discards it, and discarding one plays it, as for ${suit.displayName} cards.`;
  }
  const cards = rank === undefined ? "the cards of one rank" : `the ${rank}s`;
  const noClue =
    rank === undefined ? NO_RANK_CLUE : `There is no ${rank} clue.`;
  // The rank keeps the colors of its own suit, unless every color clue or none touches it.
  const colorText =
    suit.allClueColors || suit.noClueColors
      ? ` ${getColorText(suit, "them")}`
      : "";
  const removesRankClue = suit.allClueRanks || suit.noClueRanks;
  return `${capitalizeFirstLetter(cards)} are touched like ${suit.displayName} cards.${colorText}${getRankText(suit, "them")}${removesRankClue ? ` ${noClue}` : ""}`;
}

/** What a suit does in a game, for its tooltip. */
export function getSuitDescription(suit: Suit): string {
  return describeSuit(suit, getSharedColorText(suit) ?? getClueText(suit));
}

/** What a suit does, after the sentences about the clues that touch it. */
export function describeSuit(suit: Suit, clueText: string): string {
  const sentences = [clueText];
  if (suit.oneOfEach) {
    sentences.push("It has one card of each rank, so every card is critical.");
  }
  if (suit.inverted) {
    sentences.push(getInvertedDescription("one of its cards"));
  }
  return sentences.join(" ");
}

/** The most suits that share a color that a tooltip names. */
const MAX_NAMED_SUITS = 3;

/**
 * For a suit that takes the clues of colors other than its own, such as Tomato (Red) or Tangerine
 * (Red and Yellow), why a variant uses it: color clues touch other suits too, so they do not tell
 * the suits apart. A dark suit takes the color of its light suit, so it is left out.
 */
function getSharedColorText(suit: Suit): string | undefined {
  if (!sharesColors(suit)) {
    return undefined;
  }
  const colors = suit.clueColors.map(({ name }) => name);
  const ranks = getRankText(suit, "its cards");
  const [color] = colors;
  if (color === undefined || colors.length > 1) {
    // Other suits that take exactly the same colors, such as Peach for Tangerine.
    const key = getColorKey(suit);
    const twins = [...getSuitsById().values()]
      .filter(
        (other) =>
          other.name !== suit.name
          && !other.oneOfEach
          && getColorKey(other) === key,
      )
      .map(({ displayName }) => displayName);
    const twinText =
      twins.length === 0
        ? ""
        : ` ${joinList(twins)} ${pluralize(twins.length, "takes", "take")} the same clues. With two of these suits in a game, no color clue tells their cards apart.`;
    return `${joinList(colors)} clues all touch its cards, and each of them touches other suits too. One color clue does not tell which suit a card is, but two can.${twinText}${ranks}`;
  }
  const others = [...getSuitsById().values()]
    .filter(
      (other) =>
        other.name !== suit.name
        && !other.oneOfEach
        && other.clueColors.length === 1
        && other.clueColors[0]?.name === color,
    )
    .slice(0, MAX_NAMED_SUITS)
    .map(({ displayName }) => displayName);
  const shade = color.toLowerCase();
  return `${color} clues touch its cards, and the cards of other ${shade} suits, such as ${joinList(others)}. With two ${shade} suits in a game, a ${color} clue cannot tell them apart, so the players must find the suit another way.${ranks}`;
}

/** Which clues touch the cards of a suit, as sentences. */
export function getClueText(suit: Suit): string {
  const cards = "its cards";
  return `${getColorText(suit, cards)}${getRankText(suit, cards)}`;
}

function getColorText(suit: Suit, cards: string): string {
  if (suit.allClueColors) {
    return `Every color clue touches ${cards}.`;
  }
  if (suit.noClueColors) {
    return `No color clue touches ${cards}.`;
  }
  if (suit.prism) {
    return `Each color touches one rank of ${cards}: the first color the 1s, the second color the 2s, and so on.`;
  }
  return `${joinList(suit.clueColors.map(({ name }) => name))} clues touch ${cards}.`;
}

/** How rank clues touch the cards of a suit, or nothing when they touch them as usual. */
function getRankText(suit: Suit, cards: string): string {
  if (suit.allClueRanks) {
    return ` Every rank clue touches ${cards}.`;
  }
  if (suit.noClueRanks) {
    return ` No rank clue touches ${cards}.`;
  }
  return "";
}

/** Says that a special rank takes away the clue of its own rank. */
const NO_RANK_CLUE = "There is no clue for that rank.";

/**
 * What a play and a discard of an inverted card do. `cards` names the card, such as "a Red card".
 */
export function getInvertedDescription(cards = "an inverted card"): string {
  return `Playing ${cards} discards it, and discarding one plays it.`;
}

/** The order of a reversed suit and its copies of each rank. */
export function getReversedDescription(name?: string): string {
  return name === undefined
    ? `Reversed suits play from ${MAX_RANK} down to 1. They have one 1 and three ${MAX_RANK}s.`
    : `${name} plays from ${MAX_RANK} down to 1. It has one 1 and three ${MAX_RANK}s.`;
}

export function getCriticalDescription(rank: number): string {
  return `Each suit has one ${rank}, so every ${rank} is critical.`;
}

export function getAbundantDescription(rank: number): string {
  return `Each suit has one more ${rank} than usual.`;
}

export const SCARCE_ONES_DESCRIPTION = "Each suit has two 1s instead of three.";

/** The Font Awesome icons of the rank rules, in the variant builder and the curated variants. */
export const CRITICAL_ICON = "fa-triangle-exclamation";

export const SCARCE_ICON = "fa-battery-quarter";

export const ABUNDANT_ICON = "fa-battery-full";

/**
 * Whether a suit takes the clues of colors other than its own, such as Tomato (Red), so that its
 * color clues also touch other suits. A dark suit takes the color of its light suit, so it does not
 * count.
 */
export function sharesColors(suit: Suit): boolean {
  const colors = suit.clueColors.map(({ name }) => name);
  return (
    !suit.allClueColors
    && !suit.noClueColors
    && !suit.prism
    && !suit.oneOfEach
    && colors.length > 0
    && !colors.includes(suit.name)
  );
}

/** The suit's clue colors in one string, the same for each order of the colors. */
export function getColorKey(suit: Suit): string {
  return suit.clueColors
    .map(({ name }) => name)
    .toSorted()
    .join(",");
}

/** What a suit does in a game, by its ID. See `getSuitDescription`. */
export function getSuitDescriptionById(id: string): string {
  const suit = getSuitsById().get(id);
  return suit === undefined ? "" : getSuitDescription(suit);
}
