// The recipe of a variant: the text that names its suits and modifiers, such as `r-y-g-b-p-ra_1pi`.
// A copy of `server/protocol/src/recipe.rs`, which has the grammar. Both read and write the recipes
// of "server/protocol/fixtures/recipes.json" the same way. Every client module that reads or writes
// a recipe uses this one, so that none of them can read a recipe in another way.

import type { z } from "zod";
import {
  MAX_RANK,
  MAX_SUITS,
  MIN_RANK,
  RECIPE_ABUNDANT_RANK,
  RECIPE_CRITICAL_RANK,
  RECIPE_MODIFIER_SEPARATOR,
  RECIPE_SCARCE_RANK,
  RECIPE_SUIT_FLAG_SEPARATOR,
  RECIPE_SUIT_SEPARATOR,
  recipeFlagSchema,
  suitFlagSchema,
} from "./generated/protocol.ts";

export type RecipeFlag = z.infer<typeof recipeFlagSchema>;
export type SuitFlag = z.infer<typeof suitFlagSchema>;

/**
 * A suit of a recipe. `dark` names the dark version of the suit, `rev` plays it from 5 down to 1,
 * and `inv` makes its cards inverted. The flags are in the order of `suitFlagSchema`.
 */
export interface RecipeSuit {
  readonly id: string;
  readonly flags: readonly SuitFlag[];
}

/**
 * A modifier that applies to one rank. Its code is the ID of a suit whose clues the rank takes,
 * such as "pi", or `RECIPE_DECEPTIVE_RANK`, `RECIPE_CRITICAL_RANK`, `RECIPE_ABUNDANT_RANK`, or
 * `RECIPE_SCARCE_RANK`.
 */
export interface RankModifier {
  readonly rank: number;
  readonly code: string;
}

/** A parsed recipe. `formatRecipe` writes it back as the same text. */
export interface Recipe {
  /** The suits, in the order of the deck. */
  readonly suits: readonly RecipeSuit[];
  readonly ranks: readonly RankModifier[];
  readonly flags: readonly RecipeFlag[];
}

/**
 * The rank rules that follow the special ranks in a recipe, in their order. This is the variant
 * order (see `AGENTS.md`).
 */
const LATER_RANK_CODES = [
  RECIPE_CRITICAL_RANK,
  RECIPE_SCARCE_RANK,
  RECIPE_ABUNDANT_RANK,
] as const;

/**
 * The order of rank modifiers in a recipe: the special ranks from the lowest rank up, then the
 * critical ranks from the lowest rank up, then the scarce rank, then the abundant ranks from the
 * lowest rank up.
 */
function compareRankModifiers(a: RankModifier, b: RankModifier): number {
  const kindA = LATER_RANK_CODES.findIndex((code) => code === a.code);
  const kindB = LATER_RANK_CODES.findIndex((code) => code === b.code);
  return kindA === kindB ? a.rank - b.rank : kindA - kindB;
}

function compareFlags<T extends string>(all: readonly T[]) {
  return (a: T, b: T) => all.indexOf(a) - all.indexOf(b);
}

/** Checks that each item comes after the one before it, so that none repeats or is out of order. */
function checkOrder<T>(
  items: readonly T[],
  compare: (a: T, b: T) => number,
  what: string,
  recipe: string,
) {
  for (const [index, item] of items.entries()) {
    const previous = items[index - 1];
    if (previous !== undefined && compare(previous, item) >= 0) {
      throw new Error(
        `The ${what} of recipe "${recipe}" repeat or are out of order.`,
      );
    }
  }
}

/** Whether a text is lowercase ASCII letters, and not empty. */
function isWord(text: string): boolean {
  return /^[a-z]+$/u.test(text);
}

function parseSuit(token: string, recipe: string): RecipeSuit {
  const [id = "", ...flagTexts] = token.split(RECIPE_SUIT_FLAG_SEPARATOR);
  if (!isWord(id)) {
    throw new Error(
      `Recipe "${recipe}" has a suit ID that is not lowercase letters: "${id}"`,
    );
  }
  const flags = flagTexts.map((text) => {
    const flag = suitFlagSchema.safeParse(text);
    if (!flag.success) {
      throw new Error(`Recipe "${recipe}" has an unknown suit flag: "${text}"`);
    }
    return flag.data;
  });
  checkOrder(
    flags,
    compareFlags(suitFlagSchema.options),
    `flags of suit "${id}"`,
    recipe,
  );
  return {
    id,
    flags,
  };
}

function parseRankModifier(token: string, recipe: string): RankModifier {
  const digits = /^\d+/u.exec(token)?.[0] ?? "";
  const code = token.slice(digits.length);
  if (!isWord(code)) {
    throw new Error(
      `Recipe "${recipe}" has a rank modifier without a code: "${token}"`,
    );
  }
  const rank = Number(digits);
  if (String(rank) !== digits || rank < MIN_RANK || rank > MAX_RANK) {
    throw new Error(
      `Recipe "${recipe}" has a rank modifier whose rank is not ${MIN_RANK} to ${MAX_RANK}: "${token}"`,
    );
  }
  if (code === RECIPE_SCARCE_RANK && rank !== MIN_RANK) {
    throw new Error(
      `Recipe "${recipe}" has a scarce rank other than ${MIN_RANK}: "${token}"`,
    );
  }
  return {
    rank,
    code,
  };
}

/**
 * Reads a recipe. It throws on a recipe that the server refuses to read, such as one with its
 * modifiers out of order. It does not check that the suits exist, or that the rules make a game.
 */
export function parseRecipe(recipe: string): Recipe {
  const [suitsText = "", ...tokens] = recipe.split(RECIPE_MODIFIER_SEPARATOR);
  const suits = suitsText
    .split(RECIPE_SUIT_SEPARATOR)
    .map((token) => parseSuit(token, recipe));
  if (suits.length > MAX_SUITS) {
    throw new Error(`Recipe "${recipe}" has more than ${MAX_SUITS} suits.`);
  }

  const ranks: RankModifier[] = [];
  const flags: RecipeFlag[] = [];
  for (const token of tokens) {
    if (/^\d/u.test(token)) {
      if (flags.length > 0) {
        throw new Error(
          `Recipe "${recipe}" has a rank modifier after a flag: "${token}"`,
        );
      }
      ranks.push(parseRankModifier(token, recipe));
      continue;
    }
    const flag = recipeFlagSchema.safeParse(token);
    if (!flag.success) {
      throw new Error(`Recipe "${recipe}" has an unknown modifier: "${token}"`);
    }
    flags.push(flag.data);
  }
  // Two special rules on one rank compare as equal, so this also refuses them.
  checkOrder(ranks, compareRankModifiers, "rank modifiers", recipe);
  checkOrder(flags, compareFlags(recipeFlagSchema.options), "flags", recipe);

  return {
    suits,
    ranks,
    flags,
  };
}

/** The text of a suit of a recipe, such as "ra.dark.rev". */
export function formatRecipeSuit(suit: RecipeSuit): string {
  const flags = [...suit.flags];
  flags.sort(compareFlags(suitFlagSchema.options));
  return [suit.id, ...flags].join(RECIPE_SUIT_FLAG_SEPARATOR);
}

/**
 * Writes a recipe. It writes the suits in their order, and the modifiers in the order that a recipe
 * needs, so a caller can list them in any order.
 */
export function formatRecipe(recipe: Recipe): string {
  const ranks = [...recipe.ranks];
  ranks.sort(compareRankModifiers);
  const flags = [...recipe.flags];
  flags.sort(compareFlags(recipeFlagSchema.options));
  const modifiers = [
    ...ranks.map(({ rank, code }) => `${rank}${code}`),
    ...flags,
  ];
  return [
    recipe.suits.map(formatRecipeSuit).join(RECIPE_SUIT_SEPARATOR),
    ...modifiers,
  ].join(RECIPE_MODIFIER_SEPARATOR);
}
