// The variant builder of Create Game. A player picks a variant's suits and rules, and the builder
// writes its recipe. Every recipe that the server accepts is a variant: the server gives a recipe
// that the catalog does not have an ID and a name the first time that a table uses it.

import type {
  BasicRank,
  catalogSpecialRankSchema,
  ClueRank,
  Rank,
  Suit,
  SuitIndex,
  Variant,
} from "@hanabi-live/game";
import {
  COLORS_MAP,
  createVariant,
  DEFAULT_CARD_RANKS,
  DEFAULT_VARIANT_ID,
  EVEN_RANK_CLUE,
  getNumCopiesOfCard,
  getRankWord,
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
  RECIPE_ABUNDANT_RANK,
  RECIPE_CRITICAL_RANK,
  RECIPE_DECEPTIVE_RANK,
  RECIPE_FLAG_NAMES,
  RECIPE_MODIFIER_SEPARATOR,
  RECIPE_SCARCE_RANK,
  RECIPE_SUIT_FLAG_SEPARATOR,
  RECIPE_SUIT_SEPARATOR,
  recipeFlagSchema,
  suitFlagSchema,
  SUITS_MAP,
  UNKNOWN_SUIT_ID,
  VALID_SUIT_INDEXES,
} from "@hanabi-live/game";
import { ReadonlySet } from "complete-common";
import type { z } from "zod";

export type RecipeFlag = z.infer<typeof recipeFlagSchema>;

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
const INVERTED_SUFFIX = `${RECIPE_SUIT_FLAG_SEPARATOR}${suitFlagSchema.enum.inv}`;
const REVERSED_SUFFIX = `${RECIPE_SUIT_FLAG_SEPARATOR}${suitFlagSchema.enum.rev}`;

/** What each rule that takes no rank does. */
const FLAGS = {
  starved: {
    description: `A discard or a finished stack gives back half a clue. The team still starts with ${MAX_CLUES} clues.`,
  },
  cb: {
    description:
      "Color clues touch no cards. A player can give a color clue that touches nothing.",
  },
  nb: {
    description:
      "Rank clues touch no cards. A player can give a rank clue that touches nothing.",
  },
  cm: {
    description: "No one can give a color clue.",
  },
  nm: {
    description: "No one can give a rank clue.",
  },
  alt: {
    description:
      "After the first clue, each clue must be of a different type from the clue before it. For example: color, then rank, then color.",
  },
  cowpig: {
    description:
      'A clue shows the cards that it touches, and only "moo" for a color clue or "oink" for a rank clue.',
  },
  duck: {
    description:
      'A clue shows the cards that it touches, and only "quack". It does not tell its color or rank.',
  },
  oe: {
    description:
      'The only rank clues are "odd", which touches 1s, 3s, and 5s, and "even", which touches 2s and 4s.',
  },
  syn: {
    description:
      "There are no rank clues. Each color clue also touches one rank: the first color touches the 1s, the second color the 2s, and so on.",
  },
  updown: {
    description:
      "Each stack starts with a 1, a 5, or a START card, and goes up or down from there. Each suit has one 1 and one START card.",
  },
  hole: {
    description:
      "Played cards stay face down, so the score shows only at the end. A 5 gives back no clue.",
  },
  funnels: {
    description: "A rank clue also touches every card of a lower rank.",
  },
  chimneys: {
    description: "A rank clue also touches every card of a higher rank.",
  },
  sudoku: {
    description:
      "A stack can start at any rank and wraps around, but no two stacks start at the same rank. Each card has two copies, and there are as many ranks as suits.",
  },
} as const satisfies Record<
  RecipeFlag,
  {
    readonly description: string;
  }
>;

/** The rules that take away the rank clues, or leave them touching nothing. */
const NO_RANK_CLUE_FLAGS = [
  "nm",
  "nb",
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
 * touches.
 */
const RANK_CLUE_FLAGS = [
  ...NO_RANK_CLUE_FLAGS,
  ...RANK_TOUCH_FLAGS,
] as const satisfies readonly RecipeFlag[];

function isRankClueFlag(flag: RecipeFlag): boolean {
  return (RANK_CLUE_FLAGS as readonly RecipeFlag[]).includes(flag);
}

/** The rules about color clues. */
const COLOR_CLUE_FLAGS = new ReadonlySet<RecipeFlag>(["cb", "cm"]);

/** The rules about every clue, of either type. */
const ALL_CLUE_FLAGS = new ReadonlySet<RecipeFlag>([
  "alt",
  "cowpig",
  "duck",
  "starved",
]);

/** The groups of suits that the builder shows, in order. */
export type SuitGroup =
  | "special"
  | "dark"
  | "ambiguous"
  | "dualColor"
  | "ambiguousDualColor"
  | "matryoshka";

/** A suit that a player can add to a deck. */
interface SuitPart {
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
  readonly description: string;
}

/** The parts that a variant can have. */
export interface Parts {
  readonly suits: readonly SuitPart[];
  readonly specialRanks: readonly SpecialRankRule[];
  readonly allClueFlags: readonly FlagPart[];
  readonly colorClueFlags: readonly FlagPart[];
  readonly rankClueFlags: readonly FlagPart[];
  /** The rules that change how cards are played. */
  readonly playFlags: readonly FlagPart[];
}

/** A rank with a special rule. */
interface SpecialRankChoice {
  /** The code of a `SpecialRankRule`. */
  readonly code: string;
  readonly rank: number;
}

/** What the player chose. */
export interface Choice {
  readonly numSuits: number;
  /**
   * The normal suits, in the order that they fill the deck: the normal suits of the recipe that the
   * choice started from, then the others. The server can give a table a recipe that leaves out the
   * first normal suits, such as "y-g-tomato-mahogany-carrot".
   */
  readonly normalSuits: readonly string[];
  /** The suits other than the normal ones that fill the deck, by ID, in the order of `Parts`. */
  readonly suits: readonly string[];
  /** The suits of the deck whose cards are inverted, by ID. */
  readonly inverted: ReadonlySet<string>;
  /** The suits of the deck that play from 5 down to 1, by ID. */
  readonly reversed: ReadonlySet<string>;
  /** The special ranks, in the order that the player added them. */
  readonly specialRanks: readonly SpecialRankChoice[];
  /** The ranks with one copy in each suit, from the lowest up. */
  readonly criticalRanks: readonly number[];
  /** The ranks with one more copy in each suit, from the lowest up. */
  readonly abundantRanks: readonly number[];
  readonly scarceOnes: boolean;
  readonly flags: ReadonlySet<RecipeFlag>;
}

const EMPTY_CHOICE = {
  numSuits: 5,
  normalSuits: NORMAL_SUIT_IDS,
  suits: [],
  inverted: new Set(),
  reversed: new Set(),
  specialRanks: [],
  criticalRanks: [],
  abundantRanks: [],
  scarceOnes: false,
  flags: new Set(),
} as const satisfies Choice;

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
    const touchedSpecially =
      suit.allClueColors
      || suit.allClueRanks
      || suit.noClueColors
      || suit.noClueRanks;
    if (!(touchedSpecially || suit.inverted) || suit.oneOfEach || suit.prism) {
      continue;
    }
    const removesRankClue = suit.allClueRanks || suit.noClueRanks;
    specialRanks.push({
      code: id,
      name: suit.displayName,
      suit,
      description: touchedSpecially
        ? `The cards of one rank are touched like ${suit.displayName} cards. ${getClueText(suit, "them")}${removesRankClue ? ` ${NO_RANK_CLUE}` : ""}`
        : `Playing a card of one rank discards it, and discarding one plays it, as for ${suit.displayName} cards.`,
      removesRankClue,
    });
  }
  specialRanks.push({
    code: RECIPE_DECEPTIVE_RANK,
    name: "Deceptive",
    suit: undefined,
    description: `The clue of their own rank does not touch the cards of one rank. Instead, one other rank clue touches each of them: the lowest for the first suit, the next for the second suit, and so on. ${NO_RANK_CLUE}`,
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
        && !isRankClueFlag(flag),
    ),
  };
}

/** What a suit does in a game, for its tooltip. */
export function getSuitDescription(suit: Suit): string {
  const sentences = [
    getSharedColorText(suit) ?? getClueText(suit, "its cards"),
  ];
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

/** Which clues touch the cards of a suit, as sentences about `cards`, such as "its cards". */
function getClueText(suit: Suit, cards: string): string {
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

/** The IDs of the deck's suits: the normal suits that fill it, then the chosen ones. */
export function getDeckSuitIds(choice: Choice): readonly string[] {
  // The normal suits fill the deck: as many of the first ones as it needs. The server gives a
  // variant the first suits that play its game, so a deck that it has gets its recipe.
  const fill = getFillSuitIds(choice).slice(
    0,
    Math.max(0, choice.numSuits - choice.suits.length),
  );
  return [...fill, ...choice.suits];
}

/**
 * The normal suits that can fill the deck of a choice, in order. A normal suit whose dark version
 * the player chose, such as Red for Dark Red, cannot.
 */
function getFillSuitIds(
  choice: Pick<Choice, "normalSuits" | "suits">,
): readonly string[] {
  return choice.normalSuits.filter(
    (id) => !choice.suits.includes(`${id}${DARK_SUFFIX}`),
  );
}

/** The recipe of a choice, such as "r-y-g-b-ra_1pi". */
export function getRecipe(choice: Choice): string {
  const suits = getDeckSuitIds(choice).map(
    (id) =>
      `${id}${choice.inverted.has(id) ? INVERTED_SUFFIX : ""}${choice.reversed.has(id) ? REVERSED_SUFFIX : ""}`,
  );
  const modifiers: string[] = [];
  for (const { code, rank } of choice.specialRanks.toSorted(
    (x, y) => x.rank - y.rank,
  )) {
    modifiers.push(`${rank}${code}`);
  }
  for (const rank of choice.criticalRanks) {
    modifiers.push(`${rank}${RECIPE_CRITICAL_RANK}`);
  }
  for (const rank of choice.abundantRanks) {
    modifiers.push(`${rank}${RECIPE_ABUNDANT_RANK}`);
  }
  if (choice.scarceOnes) {
    modifiers.push(`1${RECIPE_SCARCE_RANK}`);
  }
  for (const flag of recipeFlagSchema.options) {
    if (choice.flags.has(flag)) {
      modifiers.push(flag);
    }
  }
  return [suits.join(RECIPE_SUIT_SEPARATOR), ...modifiers].join(
    RECIPE_MODIFIER_SEPARATOR,
  );
}

/** The choice that a recipe makes. */
export function getChoice(recipe: string): Choice {
  const [suitsText = "", ...modifiers] = recipe.split(
    RECIPE_MODIFIER_SEPARATOR,
  );
  const known = new Set(getParts().suits.map(({ id }) => id));
  const suitTokens = suitsText.split(RECIPE_SUIT_SEPARATOR);
  const suits: string[] = [];
  const normalSuits: string[] = [];
  const inverted = new Set<string>();
  const reversed = new Set<string>();
  for (const token of suitTokens) {
    const isReversed = token.endsWith(REVERSED_SUFFIX);
    const withoutReversed = isReversed
      ? token.slice(0, -REVERSED_SUFFIX.length)
      : token;
    const isInverted = withoutReversed.endsWith(INVERTED_SUFFIX);
    const id = isInverted
      ? withoutReversed.slice(0, -INVERTED_SUFFIX.length)
      : withoutReversed;
    if (known.has(id)) {
      suits.push(id);
    }
    if (NORMAL_SUITS.has(id)) {
      normalSuits.push(id);
    }
    if (isInverted) {
      inverted.add(id);
    }
    if (isReversed) {
      reversed.add(id);
    }
  }

  let choice: Choice = {
    ...EMPTY_CHOICE,
    numSuits: suitTokens.length,
    normalSuits: [
      ...normalSuits,
      ...NORMAL_SUIT_IDS.filter((id) => !normalSuits.includes(id)),
    ],
    suits: sortSuits(suits),
    inverted,
    reversed,
  };
  const flags = new Set<RecipeFlag>();
  for (const modifier of modifiers) {
    // A rank modifier starts with its rank, such as "1pi". A flag has no digits.
    const digits = /^\d+/u.exec(modifier)?.[0];
    if (digits === undefined) {
      const flag = recipeFlagSchema.safeParse(modifier);
      if (flag.success) {
        flags.add(flag.data);
      }
      continue;
    }
    const rank = Number(digits);
    const code = modifier.slice(digits.length);
    switch (code) {
      case RECIPE_CRITICAL_RANK: {
        choice = {
          ...choice,
          criticalRanks: [...choice.criticalRanks, rank],
        };
        break;
      }

      case RECIPE_ABUNDANT_RANK: {
        choice = {
          ...choice,
          abundantRanks: [...choice.abundantRanks, rank],
        };
        break;
      }

      case RECIPE_SCARCE_RANK: {
        choice = {
          ...choice,
          scarceOnes: true,
        };
        break;
      }

      default: {
        choice = {
          ...choice,
          specialRanks: [
            ...choice.specialRanks,
            {
              code,
              rank,
            },
          ],
        };
        break;
      }
    }
  }
  return {
    ...choice,
    flags,
  };
}

/**
 * Suits in the order of their recipes, as the catalog writes them: ambiguous and multi-color suits
 * first, such as the suits of a themed set, then the special and dark suits. Each group keeps the
 * order of `Parts`.
 */
function sortSuits(ids: readonly string[]): readonly string[] {
  // The order of "suits.json", not the order that the builder shows the suits in.
  const order = [...getSuitsById().keys()];
  function getKey(id: string): number {
    const suit = getSuitsById().get(id);
    const group = suit === undefined ? undefined : getSuitGroup(id, suit);
    const leads =
      group === "ambiguous"
      || group === "matryoshka"
      || (group !== undefined && isDualColorGroup(group));
    return (leads ? 0 : order.length) + order.indexOf(id);
  }
  return ids.toSorted((a, b) => getKey(a) - getKey(b));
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

/** Why the deck of a choice cannot have another normal suit, or `undefined` when it can. */
export function getAddSuitBlockReason(choice: Choice): string | undefined {
  if (choice.numSuits >= getMaxSuits(choice)) {
    return choice.flags.has("sudoku")
      ? SUDOKU_SUITS_REASON
      : `A deck has at most ${MAX_SUITS} suits.`;
  }
  if (choice.numSuits - choice.suits.length >= getFillSuitIds(choice).length) {
    return `A deck has at most ${MAX_NORMAL_SUITS} normal suits. Pick another suit to make it larger.`;
  }
  return undefined;
}

/** Whether the deck can take this suit: it has room, or it already has a version of the suit. */
export function canAddSuit(choice: Choice, id: string): boolean {
  const base = getBaseId(id);
  return (
    choice.suits.length < getMaxSuits(choice)
    || choice.suits.some((other) => getBaseId(other) === base)
  );
}

/**
 * Adds a suit, or removes it. A suit counts as in the deck while either of its versions is, such as
 * Rainbow while Dark Rainbow is, so a click removes that version. A full deck grows by one suit, up
 * to the most that a deck has.
 */
export function toggleSuit(choice: Choice, id: string): Choice {
  const present = getChosenVersion(choice, id);
  if (present !== undefined) {
    const suits = choice.suits.filter((other) => other !== present);
    return {
      ...choice,
      // A normal suit cannot take its place in a deck that has the most normal suits.
      numSuits: Math.min(
        choice.numSuits,
        suits.length
          + getFillSuitIds({
            ...choice,
            suits,
          }).length,
      ),
      suits,
      inverted: without(choice.inverted, present),
      reversed: without(choice.reversed, present),
    };
  }
  const suits = sortSuits([...choice.suits, id]);
  return withSuits(
    {
      ...choice,
      numSuits: Math.max(choice.numSuits, suits.length),
      suits,
    },
    choice,
  );
}

/** The version of a suit that the choice has, such as "ra.dark" for "ra", if any. */
export function getChosenVersion(
  choice: Choice,
  id: string,
): string | undefined {
  const base = getBaseId(id);
  return choice.suits.find((other) => getBaseId(other) === base);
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
 * Swaps a suit of the deck for its dark version, or back. It stays inverted or reversed if it was.
 * A suit without another version stays as it is. A dark normal suit, such as Dark Red, is a chosen
 * suit, and its light version is a normal suit again, which fills the deck.
 */
export function toggleDark(choice: Choice, id: string): Choice {
  const other = getOtherVersion(id);
  if (other === undefined) {
    return choice;
  }
  let suits: readonly string[];
  if (NORMAL_SUITS.has(id)) {
    if (!getDeckSuitIds(choice).includes(id)) {
      return choice;
    }
    suits = [...choice.suits, other];
  } else if (choice.suits.includes(id)) {
    suits = NORMAL_SUITS.has(other)
      ? choice.suits.filter((suit) => suit !== id)
      : choice.suits.map((suit) => (suit === id ? other : suit));
  } else {
    return choice;
  }
  const inverted = new Set(choice.inverted);
  if (inverted.delete(id)) {
    inverted.add(other);
  }
  const reversed = new Set(choice.reversed);
  if (reversed.delete(id)) {
    reversed.add(other);
  }
  return withSuits(
    {
      ...choice,
      suits: sortSuits(suits),
    },
    {
      ...choice,
      inverted,
      reversed,
    },
  );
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

/** Changes the number of suits. It cannot be fewer than the chosen suits. */
export function setNumSuits(choice: Choice, numSuits: number): Choice {
  return withSuits(
    {
      ...choice,
      numSuits: Math.max(numSuits, choice.suits.length),
    },
    choice,
  );
}

/** Keeps a suit inverted or reversed only while it is in the deck. */
function withSuits(next: Choice, previous: Choice): Choice {
  const deck = new Set(getDeckSuitIds(next));
  const inverted = new Set([...previous.inverted].filter((id) => deck.has(id)));
  const reversed = new Set([...previous.reversed].filter((id) => deck.has(id)));
  return {
    ...next,
    inverted,
    reversed,
  };
}

export function toggleInverted(choice: Choice, id: string): Choice {
  return {
    ...choice,
    inverted: choice.inverted.has(id)
      ? without(choice.inverted, id)
      : new Set(choice.inverted).add(id),
  };
}

export function toggleReversed(choice: Choice, id: string): Choice {
  return {
    ...choice,
    reversed: choice.reversed.has(id)
      ? without(choice.reversed, id)
      : new Set(choice.reversed).add(id),
  };
}

/** The rule of the lowest special rank, if there is one. */
function getFirstSpecialRule(
  specialRanks: readonly SpecialRankChoice[],
): string | undefined {
  return specialRanks.toSorted((x, y) => x.rank - y.rank)[0]?.code;
}

/** The lowest rank that has no special rule, if there is one. */
export function getFreeSpecialRank(choice: Choice): number | undefined {
  return DEFAULT_CARD_RANKS.find((rank) =>
    choice.specialRanks.every((special) => special.rank !== rank),
  );
}

/** Adds a special rank with a rule, on the lowest rank that has no rule. */
export function addSpecialRank(choice: Choice, code: string): Choice {
  const rank = getFreeSpecialRank(choice);
  return rank === undefined
    ? choice
    : {
        ...choice,
        specialRanks: [
          ...choice.specialRanks,
          {
            code,
            rank,
          },
        ],
      };
}

/** Moves the special rank at `index` to another rank that has no rule. */
export function setSpecialRank(
  choice: Choice,
  index: number,
  rank: number,
): Choice {
  if (choice.specialRanks.some((special) => special.rank === rank)) {
    return choice;
  }
  return {
    ...choice,
    specialRanks: choice.specialRanks.map((special, i) =>
      i === index
        ? {
            ...special,
            rank,
          }
        : special,
    ),
  };
}

export function removeSpecialRank(choice: Choice, index: number): Choice {
  return {
    ...choice,
    specialRanks: choice.specialRanks.filter((_, i) => i !== index),
  };
}

/** The tooltip of a rank in the row of a special rank. */
export function getSpecialRankTooltip(
  rule: SpecialRankRule,
  rank: number,
): string {
  return rule.removesRankClue
    ? `The ${rule.name} rule changes the ${rank}s. There is no ${rank} clue.`
    : `The ${rule.name} rule changes the ${rank}s.`;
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
    ? DEFAULT_CARD_RANKS.filter((rank) => rank <= choice.numSuits)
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
        stackSize: stackRanks.at(-1),
        criticalRanks: stackRanks.filter((rank) =>
          choice.criticalRanks.includes(rank),
        ),
        abundantRanks: stackRanks.filter((rank) =>
          choice.abundantRanks.includes(rank),
        ),
        scarceOnes: choice.scarceOnes || undefined,
        upOrDown: choice.flags.has("updown") || undefined,
        sudoku: choice.flags.has("sudoku") || undefined,
        // A variant without color clues has no clue colors.
        clueColors: flags.has("cm") ? [] : undefined,
        clueRanks: getClueRanks(choice),
        specialRanks: getSpecialRanks(choice, stackRanks),
        colorCluesTouchNothing: flags.has("cb") || undefined,
        rankCluesTouchNothing: flags.has("nb") || undefined,
        synesthesia: flags.has("syn") || undefined,
        oddsAndEvens: flags.has("oe") || undefined,
        funnels: flags.has("funnels") || undefined,
        chimneys: flags.has("chimneys") || undefined,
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
  // Synesthesia needs color clues that touch cards.
  ["cb", "syn"],
  // With only one type of clue, players know each clue's type, so Cow and Pig shows no more than
  // Duck.
  ["cowpig", "cm"],
  ["cowpig", "nm"],
  ["cowpig", "syn"],
  // A Sudoku stack plays up from any rank, so it cannot also go either way.
  ["sudoku", "updown"],
] as const satisfies ReadonlyArray<readonly [RecipeFlag, RecipeFlag]>;

/** The rules that each rule turns off when it turns on. */
const EXCLUDED_FLAGS: ReadonlyMap<RecipeFlag, readonly RecipeFlag[]> = (() => {
  const excluded = new Map<RecipeFlag, RecipeFlag[]>();
  const pairs: Array<readonly [RecipeFlag, RecipeFlag]> = [...EXCLUSIVE_PAIRS];
  for (const [index, a] of RANK_CLUE_FLAGS.entries()) {
    for (const b of RANK_CLUE_FLAGS.slice(index + 1)) {
      pairs.push([a, b]);
    }
  }
  for (const [a, b] of pairs) {
    excluded.set(a, [...(excluded.get(a) ?? []), b]);
    excluded.set(b, [...(excluded.get(b) ?? []), a]);
  }
  return excluded;
})();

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
function getSpecialRule(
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
 * then the rank clues.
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
  return [...colorTouches, ...rankTouches]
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
  const reversed = {
    ...choice,
    reversed: new Set(choice.reversed).add(id),
  };
  const normal = {
    ...choice,
    reversed: without(choice.reversed, id),
  };
  const variant = getRulesVariant(normal);
  const mirrored = DEFAULT_CARD_RANKS.toReversed();
  const mirrors = DEFAULT_CARD_RANKS.every((rank, index) => {
    const other = mirrored[index];
    return (
      other !== undefined
      && getCopies(reversed, id, rank) === getCopies(normal, id, other)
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
  const inverted = [...choice.inverted].filter(
    (id) => getUselessInvertReason(choice, id) === undefined,
  );
  return inverted.length === choice.inverted.size
    ? choice
    : {
        ...choice,
        inverted: new Set(inverted),
      };
}

/**
 * Turns off each reversed suit that a change left with nothing to change, which the server refuses.
 */
export function dropUselessReversals(choice: Choice): Choice {
  const reversed = [...choice.reversed].filter(
    (id) => getUselessReverseReason(choice, id) === undefined,
  );
  return reversed.length === choice.reversed.size
    ? choice
    : {
        ...choice,
        reversed: new Set(reversed),
      };
}

/**
 * Turns off the copy rules and the inverted and reversed suits that a change left with nothing to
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
  return NO_TOUCH_FLAGS[kind].find((flag) => choice.flags.has(flag));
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

/** The ID of the Rainbow suit, which every color clue touches. */
const RAINBOW_SUIT_ID = "ra";

function getColorNames(suit: Suit | undefined): readonly string[] {
  return suit?.clueColors.map(({ name }) => name) ?? [];
}

/**
 * Why a suit of the deck of a choice that shares its clue colors plays like a simpler suit, or
 * `undefined` when none does. The server refuses such a deck: Emerald without another green suit
 * plays like Green, and Magenta with only Red and Blue plays like Rainbow. With one clue color, the
 * Ambiguous suits stay.
 */
function getSharedColorProblem(choice: Choice): string | undefined {
  const ids = getDeckSuitIds(choice);
  const suits = ids.map((id) => getSuitsById().get(id));
  const deckColors = new Set(suits.flatMap(getColorNames));
  for (const [index, suit] of suits.entries()) {
    if (suit === undefined || !sharesColors(suit)) {
      continue;
    }
    const others = new Set(
      suits.filter((_, other) => other !== index).flatMap(getColorNames),
    );
    const colors = getColorNames(suit);
    const own = colors.filter((color) => !others.has(color)).length;
    if (own === 1 && colors.length === 1) {
      return `${suit.displayName} shares its clue color with no other suit, so it would play like a normal suit.`;
    }
    if (
      own === 0
      && deckColors.size > 1
      && ids.every((id) => getBaseId(id) !== RAINBOW_SUIT_ID)
      && [...deckColors].every((color) => colors.includes(color))
    ) {
      return `Every color clue touches ${suit.displayName}, so it would play like Rainbow.`;
    }
  }
  return undefined;
}

/**
 * Why a change would leave a suit that shares its clue colors playing like a simpler suit, or
 * `undefined` when it would not. A problem that the choice already has does not block a change.
 */
export function getSharedColorBlockReason(
  choice: Choice,
  next: Choice,
): string | undefined {
  const problem = getSharedColorProblem(next);
  return problem === getSharedColorProblem(choice) ? undefined : problem;
}

/** Why a special rank rule cannot join a choice, or `undefined` when it can. */
export function getSpecialRankBlockReason(
  choice: Choice,
  rule: SpecialRankRule,
): string | undefined {
  const flag = getRankRuleBlocker(choice, rule);
  if (flag !== undefined) {
    return getRankRuleConflict(flag, rule);
  }
  const mootReason =
    rule.suit === undefined
      ? undefined
      : getMootRuleReason(choice, rule.suit, rule.name, ["color"]);
  return (
    mootReason ?? getRulesBlockReason(choice, addSpecialRank(choice, rule.code))
  );
}

/**
 * The rule of a choice that a special rank's rank rule cannot be on with, if any. Funnels,
 * Chimneys, and Number Blind refuse every rank rule, as the server does. The other rules about rank
 * clues leave a rank rule nothing to change, unless the special rank also changes the color clues,
 * such as Omni.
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
  return blockers.find((flag) => choice.flags.has(flag));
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
  for (const { code, rank } of choice.specialRanks) {
    const rule = getParts().specialRanks.find((part) => part.code === code);
    if (rule !== undefined && !stackRanks.includes(rank)) {
      return `A Sudoku deck with ${countSuits(choice.numSuits)} has the ranks 1 to ${topRank}, so the ${rule.name} rule on the ${rank}s would change nothing.`;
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

/** Why a rule cannot turn on, or `undefined` when it can. */
export function getFlagBlockReason(
  choice: Choice,
  flag: RecipeFlag,
): string | undefined {
  if (choice.flags.has(flag)) {
    return undefined;
  }
  if (flag === "sudoku" && choice.numSuits > MAX_RANK) {
    return SUDOKU_SUITS_REASON;
  }
  const next = toggleFlag(choice, flag);
  const changeReason = getChangeBlockReason(choice, next);
  if (changeReason !== undefined) {
    return changeReason;
  }
  for (const { code } of choice.specialRanks) {
    const rule = getParts().specialRanks.find((other) => other.code === code);
    if (rule !== undefined && getRankRuleBlocker(next, rule) === flag) {
      return getRankRuleConflict(flag, rule);
    }
  }
  const kind = (["color", "rank"] as const).find((k) =>
    (NO_TOUCH_FLAGS[k] as readonly RecipeFlag[]).includes(flag),
  );
  if (kind === undefined) {
    return undefined;
  }
  const blockers = [
    ...choice.suits.map((id) => getSuitsById().get(id)),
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
  return blocker === undefined
    ? undefined
    : `${blocker.displayName} has a ${kind} rule, which needs ${kind} clues that touch cards.`;
}

/**
 * The tooltip of a rule's chip: what the rule does, and what turning it on would turn off, such as
 * "Turns off Number Blind.", so that the switch is not a surprise.
 */
export function getFlagTooltip(choice: Choice, flag: RecipeFlag): string {
  const sentences: string[] = [FLAGS[flag].description];
  if (!choice.flags.has(flag)) {
    const turnedOff = (EXCLUDED_FLAGS.get(flag) ?? []).filter((other) =>
      choice.flags.has(other),
    );
    if (turnedOff.length > 0) {
      sentences.push(
        `Turns off ${joinNames(turnedOff.map((other) => RECIPE_FLAG_NAMES[other]))}.`,
      );
    }
    if (ONE_WAY_FLAGS.has(flag) && choice.reversed.size > 0) {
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
  const excludedFlags = EXCLUDED_FLAGS.get(flag);
  if (excludedFlags !== undefined) {
    for (const excluded of excludedFlags) {
      flags.delete(excluded);
    }
  }
  return {
    ...choice,
    reversed: ONE_WAY_FLAGS.has(flag) ? new Set() : choice.reversed,
    flags,
  };
}

function without<T>(set: ReadonlySet<T>, item: T): ReadonlySet<T> {
  const next = new Set(set);
  next.delete(item);
  return next;
}

/** A suit's color, or the stripes of its colors for a suit with several, such as Rainbow. */
export function getSuitBackground(suit: Suit): string {
  if (suit.fillColors === undefined) {
    return suit.fill;
  }
  const step = 100 / suit.fillColors.length;
  const stops = suit.fillColors.map(
    (color, index) => `${color} ${index * step}% ${(index + 1) * step}%`,
  );
  return `linear-gradient(180deg, ${stops.join(", ")})`;
}

/**
 * The suit that a recipe is about, for its color in a menu: the suit of its lowest special rank,
 * such as Pink for Pink-Ones, or else its last special suit, such as Black for Black.
 */
export function getRecipeSuit(recipe: string): Suit | undefined {
  const choice = getChoice(recipe);
  const id = getFirstSpecialRule(choice.specialRanks) ?? choice.suits.at(-1);
  return id === undefined ? undefined : getSuitsById().get(id);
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
  return getDeckSuitIds(choice).map((id) => {
    const suitName = getSuitsById().get(id)?.name ?? id;
    return `${suitName}${getChoiceSuitSuffix(choice, id)}`;
  });
}

/** What follows the name of a suit of the deck of a choice, such as " Inverted Reversed". */
function getChoiceSuitSuffix(choice: Choice, id: string): string {
  return getSuitFlagsSuffix([
    ...(choice.inverted.has(id) ? [suitFlagSchema.enum.inv] : []),
    ...(choice.reversed.has(id) ? [suitFlagSchema.enum.rev] : []),
  ]);
}
