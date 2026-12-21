// The variant builder of Create Game. A player picks a variant's suits and rules, and the builder
// writes its recipe. Every recipe that the server accepts is a variant: the server gives a recipe
// that the catalog does not have an ID and a name the first time that a table uses it.

import { pluralize } from "@hanabi-live/client-core/utils.ts";
import type {
  BasicRank,
  catalogSpecialRankSchema,
  ClueRank,
  RankModifier,
  RecipeFlag,
  RecipeSuit,
  Suit,
  SuitFlag,
  Variant,
} from "@hanabi-live/game";
import {
  COLORS_MAP,
  createSuitsVariant,
  createVariant,
  DARK_SUIT_KEY_SUFFIX,
  DEFAULT_CARD_RANKS,
  DEFAULT_VARIANT_ID,
  EVEN_RANK_CLUE,
  formatRecipe,
  getKeyRecipeSuit,
  getRecipeSuitKey,
  getRecipeSuitNames,
  getSuitsById,
  MAX_RANK,
  MAX_SUITS,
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
} from "@hanabi-live/game";
import { ReadonlySet } from "complete-common";
import type { z } from "zod";
import {
  describeSuit,
  FLAGS,
  getAbundantDescription,
  getClueText,
  getColorKey,
  getCriticalDescription,
  getSpecialRankDescription,
  joinNames,
  SCARCE_ONES_DESCRIPTION,
  touchesSpecially,
} from "./variantDescriptions.ts";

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
export const RANK_CLUE_FLAGS = [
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

function getSuitGroup(id: string, suit: Suit): SuitGroup {
  if (id.endsWith(DARK_SUIT_KEY_SUFFIX)) {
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
      && !other.id.endsWith(DARK_SUIT_KEY_SUFFIX)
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

export function hasSuitFlag(
  choice: Choice,
  id: string,
  flag: SuitFlag,
): boolean {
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
export function setSuitFlag(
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

/** The most suits that the deck of a choice can have. A Sudoku stack has one rank for each suit. */
export function getMaxSuits(choice: Choice): number {
  return choice.flags.has("sudoku") ? MAX_RANK : MAX_SUITS;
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
  const other = id.endsWith(DARK_SUIT_KEY_SUFFIX)
    ? id.slice(0, -DARK_SUIT_KEY_SUFFIX.length)
    : `${id}${DARK_SUIT_KEY_SUFFIX}`;
  return getSuitsById().has(other) ? other : undefined;
}

export function isDark(id: string): boolean {
  return id.endsWith(DARK_SUIT_KEY_SUFFIX);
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

/**
 * The ranks of each stack of a deck. A Sudoku stack has one rank for each suit. The server decides
 * this stack size, so the builder has to know it.
 */
export function getStackRanks(choice: Choice): readonly BasicRank[] {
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
export function getRulesVariant(choice: Choice): Variant {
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
        suits: getRecipeSuitNames(choice.suits),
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
export const ONE_WAY_FLAGS = new ReadonlySet<RecipeFlag>(["sudoku", "updown"]);

/** The special rank rule of a rank, if it has one. */
export function getSpecialRule(
  choice: Choice,
  rank: number,
): SpecialRankRule | undefined {
  const code = choice.specialRanks.find(
    (special) => special.rank === rank,
  )?.code;
  return code === undefined ? undefined : getSpecialRankRule(code);
}

/** The special rank rule that has this code. */
export function getSpecialRankRule(code: string): SpecialRankRule | undefined {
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

export function countSuits(numSuits: number): string {
  return `${numSuits} ${pluralize(numSuits, "suit")}`;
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
  // The variant has no ID until the server creates it. Nothing reads the ID of this one.
  return createSuitsVariant(
    choice.suits,
    name,
    DEFAULT_VARIANT_ID,
    getRecipe(choice),
  );
}
