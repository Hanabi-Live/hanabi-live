// The variant builder of Create Game. A player picks a variant's suits and rules, and the builder
// writes its recipe. Every recipe that the server accepts is a variant: the server gives a recipe
// that the catalog does not have an ID and a name the first time that a table uses it.

import type {
  BasicRank,
  catalogSpecialRankSchema,
  ClueRank,
  Rank,
  RankModifier,
  RecipeFlag,
  RecipeSuit,
  Suit,
  SuitFlag,
  SuitIndex,
  Variant,
} from "@hanabi-live/game";
import {
  COLORS_MAP,
  createVariant,
  DEFAULT_CARD_RANKS,
  DEFAULT_VARIANT_ID,
  doesCardMatchClueColor,
  doesCardMatchClueRank,
  EVEN_RANK_CLUE,
  formatRecipe,
  getKeyRecipeSuit,
  getNumCopiesOfCard,
  getRankWord,
  getRecipeSuitKey,
  getSuitFlagsSuffix,
  getSuitsById,
  getTotalCardsInDeck,
  isCardTouchedByClueColor,
  isCardTouchedByClueRank,
  MAX_CLUES,
  MAX_RANK,
  MAX_SUITS,
  MIN_CARDS_DEALT,
  MIN_PLAYERS,
  NORMAL_SUIT_IDS,
  ODD_RANK_CLUE,
  parseRecipe,
  RECIPE_ABUNDANT_RANK,
  RECIPE_CRITICAL_RANK,
  RECIPE_DECEPTIVE_RANK,
  RECIPE_FLAG_NAMES,
  RECIPE_SCARCE_RANK,
  RECIPE_SUIT_FLAG_SEPARATOR,
  recipeFlagSchema,
  suitFlagSchema,
  SUITS_MAP,
  UNKNOWN_SUIT_ID,
  VALID_SUIT_INDEXES,
} from "@hanabi-live/game";
import { ReadonlySet } from "complete-common";
import type { z } from "zod";

export type { RecipeFlag } from "@hanabi-live/game";

/** The most normal suits that a deck can have. A larger deck needs another suit. */
const MAX_NORMAL_SUITS = NORMAL_SUIT_IDS.length;

const NORMAL_SUITS = new ReadonlySet<string>(NORMAL_SUIT_IDS);

/** The suits that the builder lists first, since many variants use them. */
const SPECIAL_SUIT_IDS = new ReadonlySet([
  "bk",
  "br",
  "brra",
  "nu",
  "om",
  "or",
  "pi",
  "pr",
  "ra",
  "wh",
  "whpi",
]);

const DARK_SUFFIX = `${RECIPE_SUIT_FLAG_SEPARATOR}${suitFlagSchema.enum.dark}`;

/** What each rule that takes no rank does, and its icon. */
const FLAGS = {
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

/** The rules about every clue, of either type. */
const ALL_CLUE_FLAGS = new ReadonlySet<RecipeFlag>([
  "alt",
  "cowpig",
  "duck",
  "emptyclues",
  "starved",
]);

/** The rules about color clues. */
const COLOR_CLUE_FLAGS = new ReadonlySet<RecipeFlag>(["cb", "cm"]);

/** The rules that take away the rank clues, or leave them touching nothing. */
const NO_RANK_CLUE_FLAGS = [
  "nb",
  "nm",
  "syn",
] as const satisfies readonly RecipeFlag[];

/** The rules that decide which cards a rank clue touches. */
const RANK_TOUCH_FLAGS = [
  "oe",
  "funnels",
  "chimneys",
] as const satisfies readonly RecipeFlag[];

/**
 * The rules about rank clues, of which at most one can be on. Without rank clues that touch cards,
 * another such rule changes nothing, and two rules cannot both decide which cards a rank clue
 * touches. Number Blind is the exception: see `EMPTY_CLUES_PAIRS`.
 */
const RANK_CLUE_FLAGS = [
  ...NO_RANK_CLUE_FLAGS,
  ...RANK_TOUCH_FLAGS,
] as const satisfies readonly RecipeFlag[];

function isRankClueFlag(flag: RecipeFlag): boolean {
  return (RANK_CLUE_FLAGS as readonly RecipeFlag[]).includes(flag);
}

/** The rules that change the number of cards in each hand. */
const HAND_FLAGS = new ReadonlySet<RecipeFlag>(["extracard", "lesscard"]);

/** The groups of suits that the builder shows, in order. */
export type SuitGroup =
  | "special"
  | "dark"
  | "ambiguous"
  | "dualColor"
  | "ambiguousDualColor"
  | "matryoshka";

/** A suit that a player can add to a deck. */
export interface SuitPart {
  /** The suit's ID in a recipe, such as "ra.dark". */
  readonly id: string;
  readonly suit: Suit;
  readonly group: SuitGroup;
}

/**
 * A rule that gives a rank the rule of a suit, such as Pink for Pink-Ones or Orange for
 * Orange-Ones, or Deceptive.
 */
export interface SpecialRankRule {
  /** The suit's ID, or the code of Deceptive. */
  readonly code: string;
  readonly name: string;
  /** The suit whose rule the rank takes. Deceptive has none. */
  readonly suit: Suit | undefined;
  readonly description: string;
  /**
   * Whether the variant has no clue for the rank, as the engine decides: a rank that every rank
   * clue touches, or none, or that Deceptive touches with other clues.
   */
  readonly removesRankClue: boolean;
}

export interface FlagPart {
  readonly flag: RecipeFlag;
  readonly name: string;
  readonly icon: string;
  readonly description: string;
}

/** The Font Awesome icon of a rule, such as "fa-cow" for Cow and Pig. */
export function getFlagIcon(flag: RecipeFlag): string {
  return FLAGS[flag].icon;
}

/** The parts that a variant can have. */
export interface Parts {
  readonly suits: readonly SuitPart[];
  readonly specialRanks: readonly SpecialRankRule[];
  readonly allClueFlags: readonly FlagPart[];
  readonly colorClueFlags: readonly FlagPart[];
  readonly rankClueFlags: readonly FlagPart[];
  /** The rules that change how cards are played, and when the game ends. */
  readonly playFlags: readonly FlagPart[];
  readonly handFlags: readonly FlagPart[];
}

/**
 * What the player chose. The deck is the list of its suits, in the order of the recipe, so that the
 * builder writes back each recipe that it reads.
 */
export interface Choice {
  /**
   * The number of suits that the player wants. The deck has fewer suits when there are not enough
   * normal suits to fill it, such as for 8 suits without a special suit.
   */
  readonly numSuits: number;
  /**
   * The suits of the deck. The builder names each by its key in `getSuitsById`, such as "ra.dark"
   * (see `getRecipeSuitKey`).
   */
  readonly suits: readonly RecipeSuit[];
  /** The special ranks, in the order that the player added them. */
  readonly specialRanks: readonly RankModifier[];
  /** The ranks with one copy in each suit, from the lowest up. */
  readonly criticalRanks: readonly number[];
  readonly scarceOnes: boolean;
  /** The ranks with one more copy in each suit, from the lowest up. */
  readonly abundantRanks: readonly number[];
  readonly flags: ReadonlySet<RecipeFlag>;
}

let parts: Parts | undefined;

/** The suits and rules that recipes can use. */
export function getParts(): Parts {
  parts ??= readParts();
  return parts;
}

function readParts(): Parts {
  const suits: SuitPart[] = [];
  const specialRanks: SpecialRankRule[] = [];
  for (const suit of SUITS_MAP.values()) {
    const { id } = suit;
    if (id === UNKNOWN_SUIT_ID || suit.reversed || NORMAL_SUITS.has(id)) {
      continue;
    }
    suits.push({
      id,
      suit,
      group: getSuitGroup(id, suit),
    });

    // A rank can take the rule of a suit that clues touch in a special way, or of an inverted suit,
    // as the engine allows.
    if (
      !(touchesSpecially(suit) || suit.inverted)
      || suit.oneOfEach
      || suit.prism
    ) {
      continue;
    }
    specialRanks.push({
      code: id,
      name: suit.displayName,
      suit,
      description: getSpecialRankDescription(suit, undefined),
      removesRankClue: suit.allClueRanks || suit.noClueRanks,
    });
  }
  specialRanks.push({
    code: RECIPE_DECEPTIVE_RANK,
    name: "Deceptive",
    suit: undefined,
    description: getSpecialRankDescription(undefined, undefined),
    removesRankClue: true,
  });

  const flags = recipeFlagSchema.options.map((flag) => ({
    flag,
    name: RECIPE_FLAG_NAMES[flag],
    ...FLAGS[flag],
  }));
  return {
    // The builder shows each group in a row of its own, so their order in the list does not matter.
    suits: [
      ...suits.filter(({ group }) => !isDualColorGroup(group)),
      ...suits
        .filter(({ group }) => isDualColorGroup(group))
        .toSorted(compareDualColors),
    ],
    specialRanks,
    allClueFlags: flags.filter(({ flag }) => ALL_CLUE_FLAGS.has(flag)),
    colorClueFlags: flags.filter(({ flag }) => COLOR_CLUE_FLAGS.has(flag)),
    rankClueFlags: flags.filter(({ flag }) => isRankClueFlag(flag)),
    playFlags: flags.filter(
      ({ flag }) =>
        !ALL_CLUE_FLAGS.has(flag)
        && !COLOR_CLUE_FLAGS.has(flag)
        && !isRankClueFlag(flag)
        && !HAND_FLAGS.has(flag),
    ),
    handFlags: flags.filter(({ flag }) => HAND_FLAGS.has(flag)),
  };
}

/** Whether clues touch the cards of a suit in a special way, such as every color clue. */
function touchesSpecially(suit: Suit): boolean {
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
function getSpecialRankDescription(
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
  return `${cards.charAt(0).toUpperCase()}${cards.slice(1)} are touched like ${suit.displayName} cards.${colorText}${getRankText(suit, "them")}${removesRankClue ? ` ${noClue}` : ""}`;
}

/** What a suit does in a game, for its tooltip. */
export function getSuitDescription(suit: Suit): string {
  return describeSuit(suit, getSharedColorText(suit) ?? getClueText(suit));
}

/** What a suit does, after the sentences about the clues that touch it. */
function describeSuit(suit: Suit, clueText: string): string {
  const sentences = [clueText];
  if (suit.oneOfEach) {
    sentences.push("It has one card of each rank, so every card is critical.");
  }
  if (suit.inverted) {
    sentences.push(
      "Playing one of its cards discards it, and discarding one plays it.",
    );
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
        : ` ${joinNames(twins)} ${twins.length === 1 ? "takes" : "take"} the same clues. With two of these suits in a game, no color clue tells their cards apart.`;
    return `${joinNames(colors)} clues all touch its cards, and each of them touches other suits too. One color clue does not tell which suit a card is, but two can.${twinText}${ranks}`;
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
  return `${color} clues touch its cards, and the cards of other ${shade} suits, such as ${joinNames(others)}. With two ${shade} suits in a game, a ${color} clue cannot tell them apart, so the players must find the suit another way.${ranks}`;
}

/** Which clues touch the cards of a suit, as sentences. */
function getClueText(suit: Suit): string {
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
  return `${joinNames(suit.clueColors.map(({ name }) => name))} clues touch ${cards}.`;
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

/** Names joined as in a sentence, such as "Red, Yellow, and Blue". */
function joinNames(names: readonly string[]): string {
  return names.length <= 2
    ? names.join(" and ")
    : `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`;
}

/** Says that a special rank takes away the clue of its own rank. */
const NO_RANK_CLUE = "There is no clue for that rank.";

export const INVERTED_DESCRIPTION =
  "A play discards an inverted card, and a discard plays it.";

export const REVERSED_DESCRIPTION =
  "Reversed suits play from 5 down to 1. They have one 1 and three 5s.";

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
 * What a variant adds to a game without a variant, one sentence or more for each part, for its
 * tooltip in the menu of curated variants. A suit's line says only which clues touch it, since the
 * menu has no room for why a variant uses it. It starts with the suit's name when the deck has more
 * than one special suit. Otherwise, the variant's name already names the suit, as the builder's
 * tooltip of a suit does.
 */
export function getRecipeDescription(recipe: string): readonly string[] {
  const choice = getChoice(recipe);
  const lines: string[] = [];
  const namesSuits = choice.suits.filter((suit) => !isNormal(suit)).length > 1;
  for (const recipeSuit of choice.suits) {
    const suit = getSuitsById().get(getRecipeSuitKey(recipeSuit));
    if (suit === undefined) {
      continue;
    }
    const name = suit.displayName;
    if (!isNormal(recipeSuit)) {
      const description = describeSuit(suit, getClueText(suit));
      lines.push(namesSuits ? `${name}: ${description}` : description);
    }
    if (recipeSuit.flags.includes(suitFlagSchema.enum.rev)) {
      lines.push(
        `${name} plays from ${MAX_RANK} down to 1. It has one 1 and three ${MAX_RANK}s.`,
      );
    }
    if (recipeSuit.flags.includes(suitFlagSchema.enum.inv)) {
      lines.push(
        `Playing a ${name} card discards it, and discarding one plays it.`,
      );
    }
  }
  for (const { rank, code } of choice.specialRanks) {
    lines.push(getSpecialRankDescription(getSuitsById().get(code), rank));
  }
  for (const rank of choice.criticalRanks) {
    lines.push(getCriticalDescription(rank));
  }
  if (choice.scarceOnes) {
    lines.push(SCARCE_ONES_DESCRIPTION);
  }
  for (const rank of choice.abundantRanks) {
    lines.push(getAbundantDescription(rank));
  }
  for (const flag of choice.flags) {
    lines.push(FLAGS[flag].description);
  }
  return lines;
}

/**
 * Whether a suit takes the clues of colors other than its own, such as Tomato (Red), so that its
 * color clues also touch other suits. A dark suit takes the color of its light suit, so it does not
 * count.
 */
function sharesColors(suit: Suit): boolean {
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

function getSuitGroup(id: string, suit: Suit): SuitGroup {
  if (id.endsWith(DARK_SUFFIX)) {
    return "dark";
  }
  if (SPECIAL_SUIT_IDS.has(id)) {
    return "special";
  }
  // Every other suit takes the clues of other colors: one, such as Tomato (Red), or several, such
  // as Tangerine (Red and Yellow).
  if (MATRYOSHKA_SUIT_IDS.has(id)) {
    return "matryoshka";
  }
  if (suit.clueColors.length === 1) {
    return "ambiguous";
  }
  return hasEarlierTwin(id, suit) ? "ambiguousDualColor" : "dualColor";
}

function isDualColorGroup(group: SuitGroup): boolean {
  return group === "dualColor" || group === "ambiguousDualColor";
}

/**
 * Whether a dual-color suit that comes earlier in "suits.json" takes the same colors, such as Peach
 * for Tangerine. The builder shows the first suit of such a pair with the other dual-color suits,
 * and the second one apart, as it shows Tomato apart from Red.
 */
function hasEarlierTwin(id: string, suit: Suit): boolean {
  const key = getColorKey(suit);
  for (const other of SUITS_MAP.values()) {
    if (other.id === id) {
      return false;
    }
    if (
      !other.reversed
      && !other.id.endsWith(DARK_SUFFIX)
      && !SPECIAL_SUIT_IDS.has(other.id)
      && !MATRYOSHKA_SUIT_IDS.has(other.id)
      && other.clueColors.length > 1
      && getColorKey(other) === key
    ) {
      return true;
    }
  }
  return false;
}

/** The suit's clue colors in one string, the same for each order of the colors. */
function getColorKey(suit: Suit): string {
  return suit.clueColors
    .map(({ name }) => name)
    .toSorted()
    .join(",");
}

/** The suits of the Matryoshka set, which nest one inside the next: Ruby has 1 color, Taupe 6. */
const MATRYOSHKA_SUIT_IDS = new ReadonlySet([
  "beatnik",
  "geas",
  "plum",
  "ruby",
  "taupe",
  "yam",
]);

/** The position of each color in "colors.json", such as 0 for Red and 1 for Yellow. */
function getColorIndex(name: string): number {
  return [...COLORS_MAP.keys()].indexOf(name);
}

/**
 * Sorts the dual-color suits by their colors, so that the suits that share a color sit together,
 * such as the suits with Red first.
 */
function compareDualColors(a: SuitPart, b: SuitPart): number {
  const [a1 = 0, a2 = 0] = a.suit.clueColors.map(({ name }) =>
    getColorIndex(name),
  );
  const [b1 = 0, b2 = 0] = b.suit.clueColors.map(({ name }) =>
    getColorIndex(name),
  );
  return a1 === b1 ? a2 - b2 : a1 - b1;
}

/** The suit without its dark version, so that a deck has each suit once. */
function getBaseId(id: string): string {
  return id.split(RECIPE_SUIT_FLAG_SEPARATOR)[0] ?? id;
}

/** Whether a suit of a deck is a normal suit, such as Red, and not its dark version. */
function isNormal(suit: RecipeSuit): boolean {
  return NORMAL_SUITS.has(getRecipeSuitKey(suit));
}

/** The keys of the deck's suits, in order, such as "r" and "ra.dark". */
export function getDeckSuitIds(choice: Choice): readonly string[] {
  return choice.suits.map(getRecipeSuitKey);
}

/** The keys of the suits of the deck that are not normal, which the player picked. */
export function getChosenSuitIds(choice: Choice): readonly string[] {
  return choice.suits.filter((suit) => !isNormal(suit)).map(getRecipeSuitKey);
}

/** The number of suits that the player wants. See `Choice.numSuits`. */
export function getNumSuits(choice: Choice): number {
  return choice.numSuits;
}

/** How many suits the deck lacks, since there are not enough normal suits to fill it. */
export function getMissingSuits(choice: Choice): number {
  return choice.numSuits - choice.suits.length;
}

/** Why the deck of a choice is not a variant yet, or `undefined` when it is. */
export function getIncompleteReason(choice: Choice): string | undefined {
  const missing = getMissingSuits(choice);
  if (missing <= 0) {
    return undefined;
  }
  const more =
    missing === 1 ? "one more special suit" : `${missing} more special suits`;
  return `A deck has at most ${MAX_NORMAL_SUITS} normal suits. Pick ${more} to fill this deck.`;
}

function hasSuitFlag(choice: Choice, id: string, flag: SuitFlag): boolean {
  return (
    choice.suits
      .find((suit) => getRecipeSuitKey(suit) === id)
      ?.flags.includes(flag) === true
  );
}

/** The keys of the suits of the deck whose cards are inverted. */
export function getInvertedIds(choice: Choice): ReadonlySet<string> {
  return new Set(
    getDeckSuitIds(choice).filter((id) =>
      hasSuitFlag(choice, id, suitFlagSchema.enum.inv),
    ),
  );
}

/** The keys of the suits of the deck that play from 5 down to 1. */
export function getReversedIds(choice: Choice): ReadonlySet<string> {
  return new Set(
    getDeckSuitIds(choice).filter((id) =>
      hasSuitFlag(choice, id, suitFlagSchema.enum.rev),
    ),
  );
}

/** Turns a flag of a suit of the deck on or off. The flags stay in the order of a recipe. */
function setSuitFlag(
  choice: Choice,
  id: string,
  flag: SuitFlag,
  on: boolean,
): Choice {
  return {
    ...choice,
    suits: choice.suits.map((suit) =>
      getRecipeSuitKey(suit) === id
        ? {
            ...suit,
            flags: suitFlagSchema.options.filter((other) =>
              other === flag ? on : suit.flags.includes(other),
            ),
          }
        : suit,
    ),
  };
}

/** The recipe of a choice, such as "r-y-g-b-ra_1pi". */
export function getRecipe(choice: Choice): string {
  return formatRecipe({
    suits: choice.suits,
    ranks: [
      ...choice.specialRanks,
      ...choice.criticalRanks.map((rank) => ({
        rank,
        code: RECIPE_CRITICAL_RANK,
      })),
      ...(choice.scarceOnes
        ? [
            {
              rank: 1,
              code: RECIPE_SCARCE_RANK,
            },
          ]
        : []),
      ...choice.abundantRanks.map((rank) => ({
        rank,
        code: RECIPE_ABUNDANT_RANK,
      })),
    ],
    flags: [...choice.flags],
  });
}

/** The choice that a recipe makes. It throws on a recipe that the server cannot read. */
export function getChoice(recipe: string): Choice {
  const { suits, ranks, flags } = parseRecipe(recipe);
  function ranksOf(code: string): readonly number[] {
    return ranks
      .filter((modifier) => modifier.code === code)
      .map(({ rank }) => rank);
  }
  return {
    numSuits: suits.length,
    suits,
    specialRanks: ranks.filter(
      ({ code }) =>
        code !== RECIPE_CRITICAL_RANK
        && code !== RECIPE_ABUNDANT_RANK
        && code !== RECIPE_SCARCE_RANK,
    ),
    criticalRanks: ranksOf(RECIPE_CRITICAL_RANK),
    scarceOnes: ranksOf(RECIPE_SCARCE_RANK).length > 0,
    abundantRanks: ranksOf(RECIPE_ABUNDANT_RANK),
    flags: new Set(flags),
  };
}

/**
 * Where a suit goes in a deck, as the catalog writes recipes: the normal suits first, then the
 * ambiguous and multi-color suits, such as the suits of a themed set, then the special and dark
 * suits. Each group keeps the order of "suits.json".
 */
function getSuitOrder(suit: RecipeSuit): number {
  const id = getRecipeSuitKey(suit);
  const normalIndex = NORMAL_SUIT_IDS.findIndex((normal) => normal === id);
  if (normalIndex !== -1) {
    return normalIndex;
  }
  // The order of "suits.json", not the order that the builder shows the suits in.
  const order = [...getSuitsById().keys()];
  const found = getSuitsById().get(id);
  const group = found === undefined ? undefined : getSuitGroup(id, found);
  const leads =
    group === "ambiguous"
    || group === "matryoshka"
    || (group !== undefined && isDualColorGroup(group));
  return (
    NORMAL_SUIT_IDS.length + (leads ? 0 : order.length) + order.indexOf(id)
  );
}

/**
 * Adds a suit to a deck, before the first suit that comes after it (see `getSuitOrder`). A deck
 * that the builder made keeps that order. A deck from another recipe keeps its own order.
 */
function insertSuit(choice: Choice, suit: RecipeSuit): Choice {
  const order = getSuitOrder(suit);
  const index = choice.suits.findIndex((other) => getSuitOrder(other) > order);
  const suits = [...choice.suits];
  suits.splice(index === -1 ? suits.length : index, 0, suit);
  return {
    ...choice,
    suits,
  };
}

function removeSuit(choice: Choice, id: string): Choice {
  return {
    ...choice,
    suits: choice.suits.filter((suit) => getRecipeSuitKey(suit) !== id),
  };
}

/**
 * The first normal suit that the deck can take: one that is not in it, in any version. Dark Red
 * keeps Red out.
 */
function getFreeNormalSuit(choice: Choice): string | undefined {
  const bases = new Set(choice.suits.map(({ id }) => id));
  return NORMAL_SUIT_IDS.find((id) => !bases.has(id));
}

/** The last normal suit of the deck, which goes first when the deck needs room. */
function getLastNormalSuit(choice: Choice): string | undefined {
  return choice.suits.findLast(isNormal)?.id;
}

/** Adds the first normal suits that the deck can take, until it has the number of suits. */
function fillDeck(choice: Choice): Choice {
  let current = choice;
  while (current.suits.length < current.numSuits) {
    const id = getFreeNormalSuit(current);
    if (id === undefined) {
      break;
    }
    current = insertSuit(current, getKeyRecipeSuit(id));
  }
  return current;
}

/** How many cards the deck of a choice has. */
function getDeckSize(choice: Choice): number {
  return getTotalCardsInDeck(getRulesVariant(choice));
}

/**
 * Why a change would leave a deck too small for any game, or `undefined` when it would not. The
 * server refuses a deck that cannot deal to the fewest players with one less card.
 */
export function getSmallDeckBlockReason(
  choice: Choice,
  next: Choice,
): string | undefined {
  const cards = getDeckSize(next);
  return cards <= MIN_CARDS_DEALT && cards < getDeckSize(choice)
    ? `This deck would have ${cards} ${cards === 1 ? "card" : "cards"}, too few to deal to ${MIN_PLAYERS} players.`
    : undefined;
}

/** Why a Sudoku deck cannot have more suits. */
const SUDOKU_SUITS_REASON = `Sudoku has at most ${MAX_RANK} suits, since a Sudoku stack has one rank for each suit.`;

/** The most suits that the deck of a choice can have. A Sudoku stack has one rank for each suit. */
export function getMaxSuits(choice: Choice): number {
  return choice.flags.has("sudoku") ? MAX_RANK : MAX_SUITS;
}

/** Why a number of suits is not possible for the deck of a choice, or `undefined` when it is. */
export function getNumSuitsBlockReason(
  choice: Choice,
  numSuits: number,
): string | undefined {
  if (numSuits === choice.numSuits) {
    return undefined;
  }
  if (numSuits > getMaxSuits(choice)) {
    return SUDOKU_SUITS_REASON;
  }
  const numChosen = getChosenSuitIds(choice).length;
  if (numChosen > numSuits) {
    const extra = numChosen - numSuits;
    return `This deck has ${numChosen} special suits. Remove ${extra === 1 ? "one" : extra} of them first.`;
  }
  return getChangeBlockReason(choice, setNumSuits(choice, numSuits));
}

/**
 * The normal suit that a new suit takes the place of: its own normal version, such as Red for Dark
 * Red, or else the last normal suit. It is `undefined` when the deck has an empty place.
 */
function getReplacedSuit(choice: Choice, id: string): string | undefined {
  const base = getBaseId(id);
  if (
    NORMAL_SUITS.has(base)
    && choice.suits.some((suit) => getRecipeSuitKey(suit) === base)
  ) {
    return base;
  }
  return getMissingSuits(choice) > 0 ? undefined : getLastNormalSuit(choice);
}

/**
 * Why the deck has no room for a suit, or `undefined` when it has. A suit has room when the deck
 * has a version of it, an empty place, or a normal suit that it can take the place of.
 */
export function getNoRoomReason(
  choice: Choice,
  id: string,
): string | undefined {
  const hasRoom =
    getChosenVersion(choice, id) !== undefined
    || getReplacedSuit(choice, id) !== undefined
    || getMissingSuits(choice) > 0;
  if (hasRoom) {
    return undefined;
  }
  return choice.numSuits === 1
    ? "The only suit of this deck is special. Remove it, or pick more suits."
    : `All ${countSuits(choice.numSuits)} of this deck are special. Remove one, or pick more suits.`;
}

/**
 * Adds a suit, or removes it. A suit counts as in the deck while either of its versions is, such as
 * Rainbow while Dark Rainbow is, so a click removes that version. A new suit takes the place of its
 * own normal version, such as Dark Red of Red, or fills an empty place, or else takes the place of
 * the last normal suit. A deck without room stays as it is. A normal suit takes the place of a
 * removed suit, when the deck can take one.
 */
export function toggleSuit(choice: Choice, id: string): Choice {
  const present = getChosenVersion(choice, id);
  if (present !== undefined) {
    return fillDeck(removeSuit(choice, present));
  }
  if (getNoRoomReason(choice, id) !== undefined) {
    return choice;
  }
  const replaced = getReplacedSuit(choice, id);
  return insertSuit(
    replaced === undefined ? choice : removeSuit(choice, replaced),
    getKeyRecipeSuit(id),
  );
}

/** The version of a suit that the deck has and the player picked, such as "ra.dark" for "ra". */
export function getChosenVersion(
  choice: Choice,
  id: string,
): string | undefined {
  const base = getBaseId(id);
  return getChosenSuitIds(choice).find((other) => getBaseId(other) === base);
}

/** The ID of the dark version of a suit, or of the light version of a dark suit, if it has one. */
export function getOtherVersion(id: string): string | undefined {
  const other = id.endsWith(DARK_SUFFIX)
    ? id.slice(0, -DARK_SUFFIX.length)
    : `${id}${DARK_SUFFIX}`;
  return getSuitsById().has(other) ? other : undefined;
}

export function isDark(id: string): boolean {
  return id.endsWith(DARK_SUFFIX);
}

/**
 * Swaps a suit of the deck for its dark version, or back. It stays reversed or inverted if it was.
 * A suit without another version stays as it is. Each version goes to its own place in the deck
 * (see `insertSuit`), so Dark Red goes with the special suits, and Red with the normal ones.
 */
export function toggleDark(choice: Choice, id: string): Choice {
  const other = getOtherVersion(id);
  const suit = choice.suits.find(
    (deckSuit) => getRecipeSuitKey(deckSuit) === id,
  );
  return other === undefined || suit === undefined
    ? choice
    : insertSuit(removeSuit(choice, id), getKeyRecipeSuit(other, suit.flags));
}

/** The name of a suit as a game shows it, such as "Ice" for the suit "Ice EA". */
export function getSuitName(id: string): string {
  return getSuitsById().get(id)?.displayName ?? id;
}

/** What a suit does in a game, by its ID. See `getSuitDescription`. */
export function getSuitDescriptionById(id: string): string {
  const suit = getSuitsById().get(id);
  return suit === undefined ? "" : getSuitDescription(suit);
}

/**
 * Changes the number of suits by adding or removing normal suits. It removes the last normal suits,
 * and adds the first normal suits that the deck can take. It keeps the suits that the player
 * picked, so the number does not go below theirs.
 */
export function setNumSuits(choice: Choice, numSuits: number): Choice {
  let current: Choice = {
    ...choice,
    numSuits: Math.max(numSuits, getChosenSuitIds(choice).length),
  };
  while (current.suits.length > current.numSuits) {
    const last = getLastNormalSuit(current);
    if (last === undefined) {
      break;
    }
    current = removeSuit(current, last);
  }
  return fillDeck(current);
}

export function toggleInverted(choice: Choice, id: string): Choice {
  return setSuitFlag(
    choice,
    id,
    suitFlagSchema.enum.inv,
    !hasSuitFlag(choice, id, suitFlagSchema.enum.inv),
  );
}

export function toggleReversed(choice: Choice, id: string): Choice {
  return setSuitFlag(
    choice,
    id,
    suitFlagSchema.enum.rev,
    !hasSuitFlag(choice, id, suitFlagSchema.enum.rev),
  );
}

/** The rule of the lowest special rank, if there is one. */
function getFirstSpecialRule(
  specialRanks: readonly RankModifier[],
): string | undefined {
  return specialRanks.toSorted((x, y) => x.rank - y.rank)[0]?.code;
}

/**
 * Gives a rank a special rule, in place of the rule that it had, or takes its rule away when `code`
 * is `undefined`.
 */
export function setRankRule(
  choice: Choice,
  rank: number,
  code: string | undefined,
): Choice {
  const others = choice.specialRanks.filter((special) => special.rank !== rank);
  return {
    ...choice,
    // A recipe lists the special ranks from the lowest rank up.
    specialRanks:
      code === undefined
        ? others
        : [
            ...others,
            {
              rank,
              code,
            },
          ].toSorted((a, b) => a.rank - b.rank),
  };
}

/** How many copies of a rank a suit of the deck has. */
function getCopies(choice: Choice, id: string, rank: number): number {
  const variant = getRulesVariant(choice);
  const suit = variant.suits[getDeckSuitIds(choice).indexOf(id)];
  const stackRank = variant.ranks.find((other) => other === rank);
  return suit === undefined || stackRank === undefined
    ? 0
    : getNumCopiesOfCard(suit, stackRank, variant);
}

/**
 * The ranks of each stack of a deck. A Sudoku stack has one rank for each suit. The server decides
 * this stack size, so the builder has to know it.
 */
function getStackRanks(choice: Choice): readonly BasicRank[] {
  return choice.flags.has("sudoku")
    ? DEFAULT_CARD_RANKS.filter((rank) => rank <= getNumSuits(choice))
    : DEFAULT_CARD_RANKS;
}

const rulesVariants = new WeakMap<Choice, Variant>();

/**
 * A variant that has the deck and the rules of a choice, so that the engine can count its cards and
 * tell which clues touch them. The server decides some of its rules, such as its rank clues, so the
 * builder works them out as the server does.
 */
function getRulesVariant(choice: Choice): Variant {
  let variant = rulesVariants.get(choice);
  if (variant === undefined) {
    const { flags } = choice;
    const stackRanks = getStackRanks(choice);
    const recipe = getRecipe(choice);
    variant = createVariant(
      COLORS_MAP,
      SUITS_MAP,
      {
        name: recipe,
        suits: getDeckSuitNames(choice),
        // A variant without color clues has no clue colors.
        clueColors: flags.has("cm") ? [] : undefined,
        clueRanks: getClueRanks(choice),
        stackSize: stackRanks.at(-1),
        specialRanks: getSpecialRanks(choice, stackRanks),
        criticalRanks: stackRanks.filter((rank) =>
          choice.criticalRanks.includes(rank),
        ),
        scarceOnes: choice.scarceOnes || undefined,
        abundantRanks: stackRanks.filter((rank) =>
          choice.abundantRanks.includes(rank),
        ),
        colorCluesTouchNothing: flags.has("cb") || undefined,
        rankCluesTouchNothing: flags.has("nb") || undefined,
        oddsAndEvens: flags.has("oe") || undefined,
        synesthesia: flags.has("syn") || undefined,
        funnels: flags.has("funnels") || undefined,
        chimneys: flags.has("chimneys") || undefined,
        upOrDown: flags.has("updown") || undefined,
        sudoku: flags.has("sudoku") || undefined,
      },
      DEFAULT_VARIANT_ID,
      recipe,
    );
    rulesVariants.set(choice, variant);
  }
  return variant;
}

/**
 * Whether a critical rank changes the deck: some suit has more than one copy of the rank. For
 * example, every 5 already has one copy, unless its suit is reversed or the variant is Sudoku.
 */
export function canBeCritical(choice: Choice, rank: number): boolean {
  const withoutRank = {
    ...choice,
    criticalRanks: choice.criticalRanks.filter((other) => other !== rank),
  };
  return getDeckSuitIds(choice).some(
    (id) => getCopies(withoutRank, id, rank) > 1,
  );
}

/** Why a rank cannot be critical in a deck, or `undefined` when it can. */
export function getCriticalRankBlockReason(
  choice: Choice,
  rank: number,
): string | undefined {
  if (choice.abundantRanks.includes(rank)) {
    return `Every ${rank} is abundant.`;
  }
  if (rank === 1 && choice.scarceOnes) {
    return "Every 1 is scarce.";
  }
  if (choice.criticalRanks.includes(rank)) {
    return undefined;
  }
  return canBeCritical(choice, rank)
    ? getSmallDeckBlockReason(choice, toggleCriticalRank(choice, rank))
    : getCriticalBlockReason(rank);
}

/** Why a critical rank would change nothing in a deck. */
function getCriticalBlockReason(rank: number): string {
  return rank === DEFAULT_CARD_RANKS.at(-1)
    ? `Every ${rank} is already critical. Critical ${getRankWord(rank)} changes only Sudoku and decks with a reversed suit.`
    : `Every ${rank} is already critical in this deck.`;
}

/**
 * Why a rank cannot be abundant in a deck, or `undefined` when it can. The server refuses a rule
 * that changes nothing, or that cancels another rule out.
 */
export function getAbundantBlockReason(
  choice: Choice,
  rank: number,
): string | undefined {
  if (choice.criticalRanks.includes(rank)) {
    return `Every ${rank} is critical.`;
  }
  if (rank === 1 && choice.scarceOnes) {
    return "Scarce Ones takes away the 1 that Abundant Ones would add.";
  }
  const withoutRank = {
    ...choice,
    abundantRanks: choice.abundantRanks.filter((other) => other !== rank),
  };
  return getDeckSuitIds(choice).every(
    (id) =>
      getCopies(withoutRank, id, rank) === 0
      || getSuitsById().get(id)?.oneOfEach === true,
  )
    ? `No suit of this deck can have another ${rank}.`
    : undefined;
}

export function toggleAbundantRank(choice: Choice, rank: number): Choice {
  return {
    ...choice,
    abundantRanks: choice.abundantRanks.includes(rank)
      ? choice.abundantRanks.filter((other) => other !== rank)
      : [...choice.abundantRanks, rank].toSorted((a, b) => a - b),
  };
}

export function toggleCriticalRank(choice: Choice, rank: number): Choice {
  return {
    ...choice,
    criticalRanks: choice.criticalRanks.includes(rank)
      ? choice.criticalRanks.filter((other) => other !== rank)
      : [...choice.criticalRanks, rank].toSorted((a, b) => a - b),
  };
}

/**
 * Why Scarce Ones would change nothing in a deck, or `undefined` when it changes the deck. It
 * changes the deck when some suit has three 1s without it.
 */
export function getScarceBlockReason(choice: Choice): string | undefined {
  if (choice.criticalRanks.includes(1)) {
    return "Every 1 is already critical.";
  }
  if (choice.abundantRanks.includes(1)) {
    return "Abundant Ones adds the 1 that Scarce Ones would take away.";
  }
  const withoutScarce = {
    ...choice,
    scarceOnes: false,
  };
  return getDeckSuitIds(choice).some(
    (id) => getCopies(withoutScarce, id, 1) === 3,
  )
    ? getSmallDeckBlockReason(choice, toggleScarceOnes(choice))
    : "No suit of this deck has three 1s.";
}

/**
 * Turns off the copy rules that a change left with nothing to change, which the server refuses. For
 * example, Up or Down turns off Scarce Ones.
 */
export function dropUselessCopyRules(choice: Choice): Choice {
  const withCritical = {
    ...choice,
    criticalRanks: choice.criticalRanks.filter((rank) =>
      canBeCritical(choice, rank),
    ),
  };
  const withAbundant = {
    ...withCritical,
    abundantRanks: withCritical.abundantRanks.filter(
      (rank) => getAbundantBlockReason(withCritical, rank) === undefined,
    ),
  };
  return {
    ...withAbundant,
    scarceOnes:
      withAbundant.scarceOnes
      && getScarceBlockReason(withAbundant) === undefined,
  };
}

export function toggleScarceOnes(choice: Choice): Choice {
  return {
    ...choice,
    scarceOnes: !choice.scarceOnes,
  };
}

/** Pairs of rules that cannot be on together, since the server refuses them. */
const EXCLUSIVE_PAIRS = [
  // Duck hides all of a clue, so Cow and Pig, which hides only its value, would change nothing.
  ["cowpig", "duck"],
  // A clue that cannot be given touches nothing anyway.
  ["cb", "cm"],
  // With only one type of clue, the second clue could never be given.
  ["alt", "cm"],
  ["alt", "nm"],
  ["alt", "syn"],
  // With no type of clue, no clue could be given.
  ["cm", "nm"],
  ["cm", "syn"],
  // With only one type of clue, players know each clue's type, so Cow and Pig shows no more than
  // Duck.
  ["cowpig", "cm"],
  ["cowpig", "nm"],
  ["cowpig", "syn"],
  // A Sudoku stack plays up from any rank, so it cannot also go either way.
  ["sudoku", "updown"],
  // Together, they leave the usual hand size.
  ["extracard", "lesscard"],
] as const satisfies ReadonlyArray<readonly [RecipeFlag, RecipeFlag]>;

/**
 * The rules whose clues touch no cards, but must match a card in the hand, unless Empty Clues is
 * on.
 */
const BLIND_FLAGS = new ReadonlySet<RecipeFlag>(["cb", "nb"]);

/**
 * Pairs of a blind rule and a rule for which cards its clues touch, which cannot be on together
 * with Empty Clues. Without Empty Clues, a blind clue must match a card, so the rule still changes
 * which hands may get the clue.
 */
const EMPTY_CLUES_PAIRS = [
  ["cb", "syn"],
  ["nb", "oe"],
  ["nb", "funnels"],
  ["nb", "chimneys"],
] as const satisfies ReadonlyArray<readonly [RecipeFlag, RecipeFlag]>;

/**
 * Whether a rule of a choice leaves the clues of its type touching no cards, so that a rule for
 * which cards those clues touch changes nothing. A blind rule does so only with Empty Clues.
 */
function leavesNoTouch(choice: Choice, flag: RecipeFlag): boolean {
  return (
    choice.flags.has(flag)
    && (!BLIND_FLAGS.has(flag) || choice.flags.has("emptyclues"))
  );
}

/** The rules that each rule turns off when it turns on, whatever the other rules are. */
const EXCLUDED_FLAGS: ReadonlyMap<RecipeFlag, readonly RecipeFlag[]> = (() => {
  const excluded = new Map<RecipeFlag, RecipeFlag[]>();
  const pairs: Array<readonly [RecipeFlag, RecipeFlag]> = [...EXCLUSIVE_PAIRS];
  for (const [index, a] of RANK_CLUE_FLAGS.entries()) {
    for (const b of RANK_CLUE_FLAGS.slice(index + 1)) {
      const pairedWithEmptyClues = EMPTY_CLUES_PAIRS.some(
        ([blind, other]) => blind === a && other === b,
      );
      if (!pairedWithEmptyClues) {
        pairs.push([a, b]);
      }
    }
  }
  for (const [a, b] of pairs) {
    excluded.set(a, [...(excluded.get(a) ?? []), b]);
    excluded.set(b, [...(excluded.get(b) ?? []), a]);
  }
  return excluded;
})();

/**
 * The rules that a rule turns off when it turns on in a choice. Empty Clues turns off a blind rule
 * that a rule for which cards its clues touch needs.
 */
function getExcludedFlags(
  choice: Choice,
  flag: RecipeFlag,
): readonly RecipeFlag[] {
  const excluded = [...(EXCLUDED_FLAGS.get(flag) ?? [])];
  for (const [blind, other] of EMPTY_CLUES_PAIRS) {
    if (flag === "emptyclues") {
      if (choice.flags.has(blind) && choice.flags.has(other)) {
        excluded.push(blind);
      }
    } else if (choice.flags.has("emptyclues")) {
      if (flag === blind) {
        excluded.push(other);
      } else if (flag === other) {
        excluded.push(blind);
      }
    }
  }
  return excluded;
}

/** The rules that play every suit one way, so that no suit can be reversed. */
const ONE_WAY_FLAGS = new ReadonlySet<RecipeFlag>(["sudoku", "updown"]);

/**
 * The rule of a choice that stops a suit from being reversed, if any: "Up or Down" plays every suit
 * both ways, and "Sudoku" plays every stack up.
 */
export function getReverseBlocker(choice: Choice): RecipeFlag | undefined {
  return [...ONE_WAY_FLAGS].find((flag) => choice.flags.has(flag));
}

/** The special rank rule of a rank, if it has one. */
export function getSpecialRule(
  choice: Choice,
  rank: number,
): SpecialRankRule | undefined {
  const code = choice.specialRanks.find(
    (special) => special.rank === rank,
  )?.code;
  return getParts().specialRanks.find((rule) => rule.code === code);
}

/** The special ranks of a deck, as a variant lists them. */
function getSpecialRanks(
  choice: Choice,
  stackRanks: readonly BasicRank[],
): ReadonlyArray<z.infer<typeof catalogSpecialRankSchema>> {
  const specialRanks: Array<z.infer<typeof catalogSpecialRankSchema>> = [];
  for (const rank of stackRanks) {
    const rule = getSpecialRule(choice, rank);
    if (rule === undefined) {
      continue;
    }
    const { suit } = rule;
    specialRanks.push(
      suit === undefined
        ? {
            rank,
            deceptive: true,
          }
        : {
            rank,
            allClueColors: suit.allClueColors || undefined,
            allClueRanks: suit.allClueRanks || undefined,
            noClueColors: suit.noClueColors || undefined,
            noClueRanks: suit.noClueRanks || undefined,
          },
    );
  }
  return specialRanks;
}

/** The rank clues of a deck, as the server lists them. */
function getClueRanks(choice: Choice): readonly ClueRank[] {
  if (choice.flags.has("nm") || choice.flags.has("syn")) {
    return [];
  }
  if (choice.flags.has("oe")) {
    return [ODD_RANK_CLUE, EVEN_RANK_CLUE];
  }
  return getStackRanks(choice).filter(
    (rank) => getSpecialRule(choice, rank)?.removesRankClue !== true,
  );
}

/**
 * Which clues touch a card of a suit of the deck, with one letter for each clue: the color clues,
 * then the rank clues. Without Empty Clues, a clue must match a card, so the letters that follow
 * tell which clues match it (see `doesCardMatchClue`).
 */
function getTouches(
  variant: Variant,
  suitIndex: SuitIndex,
  suit: Suit,
  rank: Rank,
): string {
  const colorTouches = variant.clueColors.map((color) =>
    isCardTouchedByClueColor(variant, color, suit, rank),
  );
  const rankTouches = variant.clueRanks.map((clueRank) =>
    isCardTouchedByClueRank(variant, clueRank, suitIndex, suit, rank),
  );
  const matches = variant.emptyClues
    ? []
    : [
        ...variant.clueColors.map((color) =>
          doesCardMatchClueColor(variant, color, suit, rank),
        ),
        ...variant.clueRanks.map((clueRank) =>
          doesCardMatchClueRank(variant, clueRank, suitIndex, suit, rank),
        ),
      ];
  return [...colorTouches, ...rankTouches, ...matches]
    .map((touched) => (touched ? "1" : "0"))
    .join("");
}

/**
 * Why a suit of the deck cannot be reversed because it would change nothing, or `undefined` when it
 * can. A reversed suit has the copies of a normal one from the top down, and plays from the top
 * down. When no rule tells its ranks apart, it plays like the normal suit with its ranks swapped
 * end to end, and the server refuses it.
 */
export function getUselessReverseReason(
  choice: Choice,
  id: string,
): string | undefined {
  const suitIndex = VALID_SUIT_INDEXES.find(
    (index) => index === getDeckSuitIds(choice).indexOf(id),
  );
  const suit = getSuitsById().get(id);
  if (suit === undefined || suitIndex === undefined) {
    return undefined;
  }
  const reversed = setSuitFlag(choice, id, suitFlagSchema.enum.rev, true);
  const normal = setSuitFlag(choice, id, suitFlagSchema.enum.rev, false);
  const variant = getRulesVariant(normal);
  const mirrored = DEFAULT_CARD_RANKS.toReversed();
  // An inverted special rank tells its rank apart from the others, unless the whole suit is
  // inverted.
  const suitInverted = suit.inverted || getInvertedIds(choice).has(id);
  function isInverted(rank: number): boolean {
    return (
      suitInverted || getSpecialRule(choice, rank)?.suit?.inverted === true
    );
  }
  const mirrors = DEFAULT_CARD_RANKS.every((rank, index) => {
    const other = mirrored[index];
    return (
      other !== undefined
      && getCopies(reversed, id, rank) === getCopies(normal, id, other)
      && isInverted(rank) === isInverted(other)
      && getTouches(variant, suitIndex, suit, rank)
        === getTouches(variant, suitIndex, suit, other)
    );
  });
  return mirrors
    ? `No rule tells the ranks of ${suit.displayName} apart, so reversing it changes nothing.`
    : undefined;
}

/**
 * Why a suit of the deck cannot be inverted because it would change nothing, or `undefined` when it
 * can: its cards are inverted already, as the cards of Orange are, or each of its ranks is an
 * inverted special rank.
 */
export function getUselessInvertReason(
  choice: Choice,
  id: string,
): string | undefined {
  const suit = getSuitsById().get(id);
  if (suit === undefined) {
    return undefined;
  }
  if (suit.inverted) {
    return `${suit.displayName} is inverted already.`;
  }
  const everyRankInverted = getStackRanks(choice).every(
    (rank) => getSpecialRule(choice, rank)?.suit?.inverted === true,
  );
  return everyRankInverted
    ? "Each rank is inverted already, so inverting a suit changes nothing."
    : undefined;
}

/**
 * Turns off each inverted suit that a change left with nothing to change, which the server refuses.
 */
function dropUselessInversions(choice: Choice): Choice {
  let current = choice;
  for (const id of getInvertedIds(choice)) {
    if (getUselessInvertReason(choice, id) !== undefined) {
      current = setSuitFlag(current, id, suitFlagSchema.enum.inv, false);
    }
  }
  return current;
}

/**
 * Turns off each reversed suit that a change left with nothing to change, which the server refuses.
 */
export function dropUselessReversals(choice: Choice): Choice {
  let current = choice;
  for (const id of getReversedIds(choice)) {
    if (getUselessReverseReason(choice, id) !== undefined) {
      current = setSuitFlag(current, id, suitFlagSchema.enum.rev, false);
    }
  }
  return current;
}

/**
 * Turns off the copy rules and the reversed and inverted suits that a change left with nothing to
 * change. One can depend on the other: Critical Fives changes only the 5s of a reversed suit. So
 * this repeats until nothing more turns off.
 */
export function dropUselessRules(choice: Choice): Choice {
  let current = choice;
  for (;;) {
    const next = dropUselessInversions(
      dropUselessReversals(dropUselessCopyRules(current)),
    );
    if (getRecipe(next) === getRecipe(current)) {
      return next;
    }
    current = next;
  }
}

/** A type of clue. */
type ClueKind = "color" | "rank";

/** The rules that leave no clue of a type that touches a card. */
const NO_TOUCH_FLAGS = {
  color: ["cb", "cm"],
  rank: ["nb", "nm"],
} as const satisfies Record<ClueKind, readonly RecipeFlag[]>;

/** Whether a suit has a rule for which cards clues of a type touch, such as Rainbow for color. */
function hasClueRule(suit: Suit, kind: ClueKind): boolean {
  return kind === "color"
    ? suit.allClueColors
        || suit.noClueColors
        || suit.prism
        || sharesColors(suit)
    : suit.allClueRanks || suit.noClueRanks;
}

/** The rule of a choice that leaves no clue of a type that touches a card, if any. */
function getNoTouchFlag(
  choice: Choice,
  kind: ClueKind,
): RecipeFlag | undefined {
  return NO_TOUCH_FLAGS[kind].find((flag) => leavesNoTouch(choice, flag));
}

/**
 * Why a rule of a suit would change nothing in a choice, or `undefined` when it changes the game.
 * The server refuses a rule for which cards clues of a type touch when no such clue touches a card:
 * without color clues, Rainbow plays like a normal suit. A special rank's rank rule is not checked
 * here.
 */
function getMootRuleReason(
  choice: Choice,
  suit: Suit,
  name: string,
  kinds: readonly ClueKind[],
): string | undefined {
  for (const kind of kinds) {
    const flag = getNoTouchFlag(choice, kind);
    if (flag !== undefined && hasClueRule(suit, kind)) {
      return `${RECIPE_FLAG_NAMES[flag]} leaves no ${kind} clue that touches a card, so the ${kind} rule of ${name} would change nothing.`;
    }
  }
  return undefined;
}

/** Why a suit cannot join the deck of a choice, or `undefined` when it can. */
export function getSuitBlockReason(
  choice: Choice,
  suit: Suit,
): string | undefined {
  return getMootRuleReason(choice, suit, suit.displayName, ["color", "rank"]);
}

/**
 * Why the chip of a suit cannot add the suit to the deck or remove it, or `undefined` when it can.
 */
export function getSuitToggleBlockReason(
  choice: Choice,
  { id, suit }: SuitPart,
): string | undefined {
  const changeReason = getChangeBlockReason(choice, toggleSuit(choice, id));
  return getChosenVersion(choice, id) === undefined
    ? (getNoRoomReason(choice, id)
        ?? getSuitBlockReason(choice, suit)
        ?? changeReason)
    : changeReason;
}

/** Why a rank cannot take a special rank rule, or `undefined` when it can. */
export function getSpecialRankBlockReason(
  choice: Choice,
  rank: number,
  rule: SpecialRankRule,
): string | undefined {
  const flag = getRankRuleBlocker(choice, rule);
  if (flag !== undefined) {
    return getRankRuleConflict(flag, rule);
  }
  // Orange is the only inverted suit, and it has no other rule.
  const everySuitInverted = getDeckSuitIds(choice).every(
    (id) =>
      getSuitsById().get(id)?.inverted === true
      || hasSuitFlag(choice, id, suitFlagSchema.enum.inv),
  );
  if (everySuitInverted && rule.suit?.inverted === true) {
    return `Each suit is inverted already, so ${rule.name} would change nothing.`;
  }
  const mootReason =
    rule.suit === undefined
      ? undefined
      : getMootRuleReason(choice, rule.suit, rule.name, ["color"]);
  return (
    mootReason
    ?? getRulesBlockReason(choice, setRankRule(choice, rank, rule.code))
  );
}

/**
 * The rule of a choice that a special rank's rank rule cannot be on with, if any. Funnels,
 * Chimneys, and Number Blind with Empty Clues refuse every rank rule, as the server does. The other
 * rules about rank clues leave a rank rule nothing to change, unless the special rank also changes
 * the color clues, such as Omni.
 */
function getRankRuleBlocker(
  choice: Choice,
  rule: SpecialRankRule,
): RecipeFlag | undefined {
  if (!rule.removesRankClue) {
    return undefined;
  }
  const changesColors =
    rule.suit !== undefined
    && (rule.suit.allClueColors || rule.suit.noClueColors);
  const blockers: readonly RecipeFlag[] = changesColors
    ? ["nb", "funnels", "chimneys"]
    : RANK_CLUE_FLAGS;
  return blockers.find((flag) => leavesNoTouch(choice, flag));
}

/** Why a special rank's rank rule cannot be on with a rule about rank clues. */
function getRankRuleConflict(flag: RecipeFlag, rule: SpecialRankRule): string {
  const name = RECIPE_FLAG_NAMES[flag];
  return flag === "funnels" || flag === "chimneys"
    ? `${name} decides which cards a rank clue touches, so the ${rule.name} rule cannot.`
    : `With ${name}, the ${rule.name} rule changes nothing.`;
}

/** "1 clue" or "2 clues", with the type of the clues if one is given. */
function countClues(count: number, kind?: ClueKind): string {
  const noun = kind === undefined ? "clue" : `${kind} clue`;
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/**
 * Why the server refuses the rules of a choice, or `undefined` when this function finds no problem.
 * It covers the problems that come from how many ranks and clues the deck has. The other block
 * reasons cover the rest.
 */
function getRulesProblem(choice: Choice): string | undefined {
  const { flags } = choice;
  const stackRanks: readonly number[] = getStackRanks(choice);

  // The server refuses a part of a recipe that changes nothing.
  const topRank = stackRanks.at(-1);
  for (const { rank, code } of choice.specialRanks) {
    const rule = getParts().specialRanks.find((part) => part.code === code);
    if (rule !== undefined && !stackRanks.includes(rank)) {
      return `A Sudoku deck with ${countSuits(getNumSuits(choice))} has the ranks 1 to ${topRank}, so the ${rule.name} rule on the ${rank}s would change nothing.`;
    }
  }

  const variant = getRulesVariant(choice);
  const numColors = variant.clueColors.length;
  const numRanks = variant.clueRanks.length;
  const hasRankClues = !flags.has("nm") && !flags.has("syn");
  if (hasRankClues && numRanks === 0) {
    return `Each rank would have a rule that removes its rank clue, so the deck would have no rank clue. Turn on ${RECIPE_FLAG_NAMES.nm} to play without rank clues.`;
  }

  // Duck hides which clue a player gave, and Cow and Pig hides which clue of its type.
  if (flags.has("duck") && numColors + numRanks <= 1) {
    return `This deck would have ${countClues(numColors + numRanks)}, so ${RECIPE_FLAG_NAMES.duck} would hide nothing.`;
  }
  if (flags.has("cowpig") && numColors <= 1 && numRanks <= 1) {
    return `This deck would have ${countClues(numColors, "color")} and ${countClues(numRanks, "rank")}, so ${RECIPE_FLAG_NAMES.cowpig} would hide nothing.`;
  }
  return undefined;
}

function countSuits(numSuits: number): string {
  return `${numSuits} suit${numSuits === 1 ? "" : "s"}`;
}

/**
 * Why a change would leave rules that the server refuses, or `undefined` when it would not. A
 * problem that the choice already has does not block a change.
 */
function getRulesBlockReason(choice: Choice, next: Choice): string | undefined {
  // A change also turns off the rules that it leaves useless.
  const problem = getRulesProblem(dropUselessRules(next));
  return problem === getRulesProblem(choice) ? undefined : problem;
}

/**
 * Why a change to the deck or to its rules would leave a variant that the server refuses, or
 * `undefined` when this function finds no problem: a deck too small for any game, or rules that the
 * ranks and the clues of the deck leave nothing to change.
 */
export function getChangeBlockReason(
  choice: Choice,
  next: Choice,
): string | undefined {
  return (
    getSmallDeckBlockReason(choice, next) ?? getRulesBlockReason(choice, next)
  );
}

/** Why a rule cannot turn on, or cannot turn off, or `undefined` when it can. */
export function getFlagBlockReason(
  choice: Choice,
  flag: RecipeFlag,
): string | undefined {
  if (choice.flags.has(flag)) {
    return getChangeBlockReason(choice, toggleFlag(choice, flag));
  }
  if (flag === "sudoku" && getNumSuits(choice) > MAX_RANK) {
    return SUDOKU_SUITS_REASON;
  }
  const next = toggleFlag(choice, flag);
  const changeReason = getChangeBlockReason(choice, next);
  if (changeReason !== undefined) {
    return changeReason;
  }
  for (const { code } of choice.specialRanks) {
    const rule = getParts().specialRanks.find((other) => other.code === code);
    const blocker =
      rule === undefined ? undefined : getRankRuleBlocker(next, rule);
    if (
      rule !== undefined
      && blocker !== undefined
      && blocker !== getRankRuleBlocker(choice, rule)
    ) {
      return flag === "emptyclues"
        ? `With ${RECIPE_FLAG_NAMES[blocker]} and ${RECIPE_FLAG_NAMES.emptyclues}, the ${rule.name} rule would change nothing.`
        : getRankRuleConflict(blocker, rule);
    }
  }
  // Turning on a rule, or Empty Clues, can leave the clues of a type touching no cards.
  const kind = (["color", "rank"] as const).find(
    (k) =>
      getNoTouchFlag(next, k) !== undefined
      && getNoTouchFlag(choice, k) === undefined,
  );
  if (kind === undefined) {
    return undefined;
  }
  const blockers = [
    ...getChosenSuitIds(choice).map((id) => getSuitsById().get(id)),
    ...(kind === "color"
      ? choice.specialRanks.map(
          ({ code }) =>
            getParts().specialRanks.find((rule) => rule.code === code)?.suit,
        )
      : []),
  ];
  const blocker = blockers.find(
    (suit) => suit !== undefined && hasClueRule(suit, kind),
  );
  if (blocker === undefined) {
    return undefined;
  }
  const noTouchFlag = getNoTouchFlag(next, kind);
  return flag === "emptyclues" && noTouchFlag !== undefined
    ? `With ${RECIPE_FLAG_NAMES[noTouchFlag]} and ${RECIPE_FLAG_NAMES.emptyclues}, the ${kind} rule of ${blocker.displayName} would change nothing.`
    : `${blocker.displayName} has a ${kind} rule, which needs ${kind} clues that touch cards.`;
}

/**
 * The tooltip of a rule's chip: what the rule does, and what turning it on would turn off, such as
 * "Turns off Number Blind.", so that the switch is not a surprise.
 */
export function getFlagTooltip(choice: Choice, flag: RecipeFlag): string {
  const sentences: string[] = [FLAGS[flag].description];
  if (!choice.flags.has(flag)) {
    const turnedOff = getExcludedFlags(choice, flag).filter((other) =>
      choice.flags.has(other),
    );
    if (turnedOff.length > 0) {
      sentences.push(
        `Turns off ${joinNames(turnedOff.map((other) => RECIPE_FLAG_NAMES[other]))}.`,
      );
    }
    if (ONE_WAY_FLAGS.has(flag) && getReversedIds(choice).size > 0) {
      sentences.push("Ends every reversed suit.");
    }
  }
  return sentences.join(" ");
}

/**
 * Turns a rule on or off. A rule turns off the rules that cannot be on with it, and a rule that
 * stops reversal ends any reversal.
 */
export function toggleFlag(choice: Choice, flag: RecipeFlag): Choice {
  if (choice.flags.has(flag)) {
    return {
      ...choice,
      flags: without(choice.flags, flag),
    };
  }
  const flags = new Set(choice.flags).add(flag);
  for (const excluded of getExcludedFlags(choice, flag)) {
    flags.delete(excluded);
  }
  return {
    ...choice,
    suits: ONE_WAY_FLAGS.has(flag)
      ? choice.suits.map((suit) => ({
          ...suit,
          flags: suit.flags.filter(
            (other) => other !== suitFlagSchema.enum.rev,
          ),
        }))
      : choice.suits,
    flags,
  };
}

function without<T>(set: ReadonlySet<T>, item: T): ReadonlySet<T> {
  const next = new Set(set);
  next.delete(item);
  return next;
}

/**
 * The suit that a recipe is about, for its color in a menu: the suit of its lowest special rank,
 * such as Pink for Pink-Ones, or else its last special suit, such as Black for Black.
 */
export function getRecipeSuit(recipe: string): Suit | undefined {
  const choice = getChoice(recipe);
  const id =
    getFirstSpecialRule(choice.specialRanks) ?? getChosenSuitIds(choice).at(-1);
  return id === undefined ? undefined : getSuitsById().get(id);
}

/**
 * The suits of a recipe's deck, including the normal suits, in order, for their colors in a menu.
 */
export function getRecipeDeckSuits(recipe: string): readonly Suit[] {
  return getChoice(recipe).suits.flatMap((suit) => {
    const deckSuit = getSuitsById().get(getRecipeSuitKey(suit));
    return deckSuit === undefined ? [] : [deckSuit];
  });
}

/**
 * A variant that has the deck of a choice, for drawing its cards. It leaves out the choice's rules,
 * since the server decides them.
 */
export function getDeckVariant(choice: Choice, name: string): Variant {
  return createVariant(
    COLORS_MAP,
    SUITS_MAP,
    {
      name,
      suits: getDeckSuitNames(choice),
    },
    // The variant has no ID until the server creates it. Nothing reads the ID of this one.
    DEFAULT_VARIANT_ID,
    getRecipe(choice),
  );
}

/** The names of the suits of the deck of a choice, as a variant lists them. */
function getDeckSuitNames(choice: Choice): readonly string[] {
  return choice.suits.map((suit) => {
    const id = getRecipeSuitKey(suit);
    const suitName = getSuitsById().get(id)?.name ?? id;
    return `${suitName}${getSuitFlagsSuffix(suit.flags)}`;
  });
}
