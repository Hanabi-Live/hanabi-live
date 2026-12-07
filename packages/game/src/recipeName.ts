// A copy of `recipe_name` in `server/engine/src/naming.rs`. A test checks that both give each test
// variant the same name.

import { ReadonlyMap, ReadonlySet } from "complete-common";
import {
  DEFAULT_VARIANT_NAME,
  DEFAULT_VARIANT_RECIPE,
  NORMAL_SUIT_IDS,
  RECIPE_ABUNDANT_RANK,
  RECIPE_CRITICAL_RANK,
  RECIPE_DECEPTIVE_RANK,
  RECIPE_SCARCE_RANK,
  recipeFlagSchema,
  SUIT_INVERTED_SUFFIX,
  SUIT_REVERSED_SUFFIX,
  suitFlagSchema,
  UNKNOWN_SUIT_ID,
  USUAL_SUITS,
} from "./generated/protocol.ts";
import type {
  RankModifier,
  RecipeFlag,
  RecipeSuit,
  SuitFlag,
} from "./recipe.ts";
import { formatRecipe, parseRecipe } from "./recipe.ts";
import {
  getKeyRecipeSuit,
  getRecipeSuitKey,
  getSuitFlagsSuffix,
  getSuitsById,
} from "./recipeDeck.ts";

/** The name of each rule that takes no rank, in the variant order (see `AGENTS.md`). */
export const RECIPE_FLAG_NAMES = {
  emptyclues: "Empty Clues",
  starved: "Clue Starved",
  alt: "Alternating Clues",
  cowpig: "Cow and Pig",
  duck: "Duck",
  cb: "Color Blind",
  cm: "Color Mute",
  nb: "Number Blind",
  nm: "Number Mute",
  oe: "Odds and Evens",
  syn: "Synesthesia",
  funnels: "Funnels",
  chimneys: "Chimneys",
  allornothing: "All or Nothing",
  deckplays: "Bottom-Deck Blind Plays",
  updown: "Up or Down",
  hole: "Throw It in a Hole",
  sudoku: "Sudoku",
  extracard: "One Extra Card",
  lesscard: "One Less Card",
} as const satisfies Record<RecipeFlag, string>;

const NORMAL_SUITS = new ReadonlySet<string>(NORMAL_SUIT_IDS);

/**
 * The sets of suits that a name calls by one name, such as "Matryoshka" for Ruby, Yam, and Geas. A
 * deck takes the name when its suits from these sets are exactly one of them and it has no normal
 * suits. A set's name does not tell how many of its suits a deck has, so a deck with normal suits
 * names each of the set's suits. Otherwise, "r-y-g-b-ruby-yam" and "r-g-b-ruby-yam-geas" would both
 * be "Matryoshka (6 Suits)".
 */
const SUIT_SETS = [
  ["Ambiguous", ["tomato", "mahogany"]],
  ["Ambiguous", ["tomato", "mahogany", "emerald", "olive"]],
  ["Ambiguous", ["tomato", "mahogany", "emerald", "olive", "berry", "navy"]],
  ["Very Ambiguous", ["tomato", "mahogany", "carrot"]],
  ["Very Ambiguous", ["tomato", "mahogany", "carrot", "berry", "navy", "sky"]],
  ["Extremely Ambiguous", ["tomato", "mahogany", "carrot", "ruby"]],
  ["Extremely Ambiguous", ["berry", "navy", "sky", "iceea", "aquaea"]],
  [
    "Extremely Ambiguous",
    ["berry", "navy", "sky", "iceea", "aquaea", "oceanea"],
  ],
  ["Matryoshka", ["ruby", "yam", "geas"]],
  ["Matryoshka", ["ruby", "yam", "geas", "beatnik"]],
  ["Matryoshka", ["ruby", "yam", "geas", "beatnik", "plum"]],
  ["Matryoshka", ["ruby", "yam", "geas", "beatnik", "plum", "taupe"]],
  ["Dual-Color", ["peach", "gold", "lime"]],
  ["Dual-Color", ["peach", "cardinal", "lime", "cyan", "indigo"]],
  ["Dual-Color", ["peach", "gold", "magenta", "lime", "jade", "cyan"]],
] as const satisfies ReadonlyArray<readonly [string, readonly string[]]>;

const SET_SUIT_IDS = new ReadonlySet<string>(
  SUIT_SETS.flatMap(([, ids]) => ids),
);

/** The names of the curated variants whose suits were picked by hand, which no rule makes. */
const MIX_NAMES = new ReadonlyMap([
  ["peach-tangerine-magenta-violet-lime-jungle", "Ambiguous & Dual-Color Mix"],
  ["r-y-emerald-olive-wh-whpi", "Holiday Mix (6 Suits)"],
]);

/** The words for the ranks in a name, such as "Ones" in "Pink-Ones". */
const RANK_WORDS = ["Ones", "Twos", "Threes", "Fours", "Fives"] as const;

/** The name of the rules that together blind both kinds of clue. */
const TOTALLY_BLIND = "Totally Blind";

export function getRankWord(rank: number): string {
  return RANK_WORDS[rank - 1] ?? `${rank}s`;
}

/** The name of a suit as a game shows it, by its ID, such as "Ice" for `iceea`. */
function getSuitName(id: string): string {
  const suit = getSuitsById().get(id);
  if (suit === undefined) {
    throw new Error(`There is no suit with the ID "${id}".`);
  }
  return suit.displayName;
}

/**
 * Whether a suit counts for the name of its suit set. An reversed or inverted suit is named by
 * itself, so that the name tells what it does.
 */
function inSet(suit: RecipeSuit): boolean {
  return (
    SET_SUIT_IDS.has(suit.id)
    && !suit.flags.includes(suitFlagSchema.enum.inv)
    && !suit.flags.includes(suitFlagSchema.enum.rev)
  );
}

/**
 * The name of the variant that a recipe describes, as the server names it. It names the game rules
 * in the order of the recipe, then the rank rules, then each suit other than the normal ones, then
 * the number of suits, such as "Throw It in a Hole & Pink-Ones & Black & Rainbow (6 Suits)". A
 * dark, reversed, or inverted suit is named even when it is a normal one, such as "Purple
 * Reversed". A name names the normal suits too when the other suits would not give them (see
 * `getDefaultNormalSuits`), such as "Green & Lime & Jungle & Jade & Geas". Color Blind and Number
 * Blind together are "Totally Blind", a set of `SUIT_SETS` takes its one name, and the default
 * recipe is "No Variant".
 */
export function getRecipeName(recipe: string): string {
  if (recipe === DEFAULT_VARIANT_RECIPE) {
    return DEFAULT_VARIANT_NAME;
  }
  const mixName = MIX_NAMES.get(recipe);
  if (mixName !== undefined) {
    return mixName;
  }

  const { suits, ranks, flags } = parseRecipe(recipe);
  const rankNames: string[] = [];
  for (const { rank, code } of ranks) {
    const word = getRankWord(rank);
    switch (code) {
      case RECIPE_DECEPTIVE_RANK: {
        rankNames.push(`Deceptive-${word}`);
        break;
      }

      case RECIPE_CRITICAL_RANK: {
        rankNames.push(`Critical ${word}`);
        break;
      }

      case RECIPE_ABUNDANT_RANK: {
        rankNames.push(`Abundant ${word}`);
        break;
      }

      case RECIPE_SCARCE_RANK: {
        rankNames.push(`Scarce ${word}`);
        break;
      }

      default: {
        rankNames.push(`${getSuitName(code).replaceAll(" ", "-")}-${word}`);
        break;
      }
    }
  }

  const names: string[] = [];
  const totallyBlind = flags.includes("cb") && flags.includes("nb");
  for (const flag of flags) {
    // "Totally Blind" takes the place of the first of the two.
    if (totallyBlind && flag === "cb") {
      names.push(TOTALLY_BLIND);
    } else if (!(totallyBlind && flag === "nb")) {
      names.push(RECIPE_FLAG_NAMES[flag]);
    }
  }
  names.push(...rankNames);

  const groupSuitIds = suits.filter((suit) => inSet(suit)).map(({ id }) => id);
  const hasNormalSuit = suits.some(({ id }) => NORMAL_SUITS.has(id));
  const groupName = SUIT_SETS.find(
    ([, ids]) =>
      !hasNormalSuit
      && ids.length === groupSuitIds.length
      && ids.every((id) => groupSuitIds.includes(id)),
  )?.[0];
  const nameNormalSuits = namesNormalSuits(suits);
  let groupNamed = false;
  for (const suit of suits) {
    if (groupName !== undefined && inSet(suit)) {
      // The set's name goes where its first suit is.
      if (!groupNamed) {
        names.push(groupName);
        groupNamed = true;
      }
      continue;
    }
    if (!nameNormalSuits && isPlainNormal(suit)) {
      continue;
    }
    names.push(
      `${getSuitName(getRecipeSuitKey(suit))}${getSuitFlagsSuffix(suit.flags)}`,
    );
  }

  const count = `${suits.length} ${suits.length === 1 ? "Suit" : "Suits"}`;
  if (names.length === 0) {
    return count;
  }
  return suits.length === USUAL_SUITS
    ? names.join(" & ")
    : `${names.join(" & ")} (${count})`;
}

/** The rule of each name in a variant's name that sets no suit, by its lowercase spelling. */
let nameFlags: ReadonlyMap<string, readonly RecipeFlag[]> | undefined;

function getNameFlags(): ReadonlyMap<string, readonly RecipeFlag[]> {
  nameFlags ??= new ReadonlyMap<string, readonly RecipeFlag[]>([
    ...Object.entries(RECIPE_FLAG_NAMES).map(
      ([flag, name]) =>
        [name.toLowerCase(), [recipeFlagSchema.parse(flag)]] as const,
    ),
    [TOTALLY_BLIND.toLowerCase(), ["cb", "nb"]],
  ]);
  return nameFlags;
}

/**
 * The recipe ID of each suit, by the lowercase spelling of its name. A name that two suits have,
 * such as "Berry", means the first of them, which is the one that players choose.
 */
let suitIdsByName: ReadonlyMap<string, string> | undefined;

function getSuitIdsByName(): ReadonlyMap<string, string> {
  if (suitIdsByName === undefined) {
    const ids = new Map<string, string>();
    for (const [id, suit] of getSuitsById()) {
      const name = suit.displayName.toLowerCase();
      if (id !== UNKNOWN_SUIT_ID && !ids.has(name)) {
        ids.set(name, id);
      }
    }
    suitIdsByName = ids;
  }
  return suitIdsByName;
}

/** The rank of a word such as "Ones" or "6s", ignoring case. */
function getWordRank(word: string): number | undefined {
  const index = RANK_WORDS.findIndex(
    (rankWord) => rankWord.toLowerCase() === word,
  );
  if (index !== -1) {
    return index + 1;
  }
  const digits = /^(?<digits>\d+)s$/u.exec(word)?.groups?.["digits"];
  return digits === undefined ? undefined : Number(digits);
}

/** The codes of the rank rules whose names put a space before the rank, such as "Critical Ones". */
const SPACED_RANK_CODES = new ReadonlyMap([
  ["critical", RECIPE_CRITICAL_RANK],
  ["abundant", RECIPE_ABUNDANT_RANK],
  ["scarce", RECIPE_SCARCE_RANK],
]);

/** The rank rule of a part of a variant's name, such as "Pink-Ones". */
function getRankModifier(part: string): RankModifier | undefined {
  const spaced = /^(?<rule>\S+) (?<word>\S+)$/u.exec(part)?.groups;
  if (spaced !== undefined) {
    const code = SPACED_RANK_CODES.get(spaced["rule"] ?? "");
    const rank = getWordRank(spaced["word"] ?? "");
    return code === undefined || rank === undefined
      ? undefined
      : {
          rank,
          code,
        };
  }
  const hyphened = /^(?<rule>.+)-(?<word>[^-]+)$/u.exec(part)?.groups;
  if (hyphened === undefined) {
    return undefined;
  }
  const rank = getWordRank(hyphened["word"] ?? "");
  // A name writes the spaces of a suit's name as hyphens, such as "Light-Pink-Ones".
  const rule = hyphened["rule"] ?? "";
  const code =
    rule === "deceptive"
      ? RECIPE_DECEPTIVE_RANK
      : [...getSuitIdsByName()].find(
          ([suitName]) => suitName.replaceAll(" ", "-") === rule,
        )?.[1];
  return code === undefined || rank === undefined
    ? undefined
    : {
        rank,
        code,
      };
}

/** A suit in a variant's name, such as "Rainbow Inverted". */
function getNamedSuit(part: string): RecipeSuit | undefined {
  const invertedSuffix = SUIT_INVERTED_SUFFIX.toLowerCase();
  const inverted = part.endsWith(invertedSuffix);
  const withoutInverted = inverted
    ? part.slice(0, -invertedSuffix.length)
    : part;
  const reversedSuffix = SUIT_REVERSED_SUFFIX.toLowerCase();
  const reversed = withoutInverted.endsWith(reversedSuffix);
  const id = getSuitIdsByName().get(
    reversed
      ? withoutInverted.slice(0, -reversedSuffix.length)
      : withoutInverted,
  );
  if (id === undefined) {
    return undefined;
  }
  const flags: SuitFlag[] = [
    ...(reversed ? [suitFlagSchema.enum.rev] : []),
    ...(inverted ? [suitFlagSchema.enum.inv] : []),
  ];
  return getKeyRecipeSuit(id, flags);
}

/** Whether a suit of a recipe is a normal suit with no flags, which a name can leave out. */
function isPlainNormal(suit: RecipeSuit): boolean {
  return suit.flags.length === 0 && NORMAL_SUITS.has(suit.id);
}

/** The names of the clue colors that touch a suit of a recipe. */
function getClueColorNames(suit: RecipeSuit): readonly string[] {
  const found = getSuitsById().get(getRecipeSuitKey(suit));
  return found === undefined ? [] : found.clueColors.map(({ name }) => name);
}

/**
 * The normal suits that a name gives when it does not name them, in their usual order: the first
 * normal suits that the named suits do not use. A normal suit of a color that a suit other than a
 * normal one has as its only color, such as red for Tomato, comes last when another named suit also
 * has the color. The most canonical recipe of a game has as few of these suits as it can (see
 * `recipe_order` in `server/engine/src/equivalence.rs`). A copy of `default_normal_suits` in
 * `server/engine/src/naming.rs`.
 */
function getDefaultNormalSuits(
  named: readonly RecipeSuit[],
  count: number,
): readonly string[] {
  const shared = new Set<string>();
  for (const suit of named) {
    if (
      NORMAL_SUITS.has(suit.id)
      || suit.flags.includes(suitFlagSchema.enum.dark)
    ) {
      continue;
    }
    const ownColors = getClueColorNames(suit);
    const [color] = ownColors;
    if (
      color !== undefined
      && ownColors.length === 1
      && named.some(
        (other) => other !== suit && getClueColorNames(other).includes(color),
      )
    ) {
      shared.add(color);
    }
  }
  const unnamed = NORMAL_SUIT_IDS.filter(
    (id) => named.every((suit) => suit.id !== id),
  );
  const fill = new Set(
    [
      ...unnamed.filter((id) => !shared.has(getSuitName(id))),
      ...unnamed.filter((id) => shared.has(getSuitName(id))),
    ].slice(0, Math.max(count, 0)),
  );
  return unnamed.filter((id) => fill.has(id));
}

/**
 * Whether a name names the normal suits of a recipe with no flags. It does when they are not the
 * ones that `getDefaultNormalSuits` gives. Otherwise, two games that differ only in their normal
 * suits would have the same name, such as "r-y-g-b-jade-pr" and "r-y-g-p-jade-pr".
 */
function namesNormalSuits(suits: readonly RecipeSuit[]): boolean {
  const plain = new Set(suits.filter(isPlainNormal).map(({ id }) => id));
  const fill = getDefaultNormalSuits(
    suits.filter((suit) => !isPlainNormal(suit)),
    plain.size,
  );
  return fill.length !== plain.size || fill.some((id) => !plain.has(id));
}

/**
 * The suits of a deck from the suits of its name, or `undefined` when they cannot have the number
 * of suits. A name that names no normal suit with no flags gets the normal suits of
 * `getDefaultNormalSuits`. A set's name, such as "Matryoshka", stands for all of the set's suits,
 * and then the deck has no normal suits.
 */
function getNamedDeck(
  named: ReadonlyArray<RecipeSuit | string>,
  groupName: string | undefined,
  numSuits: number,
): readonly RecipeSuit[] | undefined {
  let suits: readonly RecipeSuit[];
  if (groupName === undefined) {
    const namedSuits = named.filter((suit) => typeof suit !== "string");
    const fill = namedSuits.some((suit) => isPlainNormal(suit))
      ? []
      : getDefaultNormalSuits(namedSuits, numSuits - named.length).map(
          (id) => ({
            id,
            flags: [],
          }),
        );
    suits = [...fill, ...namedSuits];
  } else {
    const groupSize = numSuits - named.length + 1;
    const group = SUIT_SETS.find(
      ([candidate, ids]) => candidate === groupName && ids.length === groupSize,
    );
    if (group === undefined) {
      return undefined;
    }
    suits = named.flatMap((suit) =>
      typeof suit === "string"
        ? group[1].map((id) => ({
            id,
            flags: [],
          }))
        : [suit],
    );
  }
  return suits.length === numSuits ? suits : undefined;
}

/**
 * The recipe of a variant's name, the reverse of `getRecipeName`, or `undefined` when the text is
 * not a name. It ignores case and the spaces around each part. The name can list its parts in any
 * order, but the recipe has its rules in the usual order. Its suits are the normal suits that fill
 * the deck (see `getNamedDeck`), then the named suits in the order of the name. The server checks
 * that the recipe makes a game.
 */
export function getNameRecipe(name: string): string | undefined {
  const text = name.trim().toLowerCase();
  if (text === DEFAULT_VARIANT_NAME.toLowerCase()) {
    return DEFAULT_VARIANT_RECIPE;
  }
  for (const [recipe, mixName] of MIX_NAMES) {
    if (mixName.toLowerCase() === text) {
      return recipe;
    }
  }

  // The number of suits ends the name, such as "(6 Suits)", unless the deck has the usual number. A
  // name with no other part is only the number, such as "6 Suits".
  const countStart = text.endsWith(")") ? text.lastIndexOf("(") : -1;
  const countText = countStart === -1 ? text : text.slice(countStart + 1, -1);
  const count = /^(?<count>\d+) suits?$/u.exec(countText)?.groups?.["count"];
  const numSuits = count === undefined ? USUAL_SUITS : Number(count);
  let rest = text;
  if (count !== undefined) {
    rest = countStart === -1 ? "" : text.slice(0, countStart).trim();
  }
  const parts = rest === "" ? [] : rest.split("&").map((part) => part.trim());

  const flags = new Set<RecipeFlag>();
  const ranks: RankModifier[] = [];
  // The suits of the name, and the name of its set, such as "Matryoshka", where the set is.
  const named: Array<RecipeSuit | string> = [];
  let groupName: string | undefined;
  for (const part of parts) {
    const partFlags = getNameFlags().get(part);
    if (partFlags !== undefined) {
      for (const flag of partFlags) {
        flags.add(flag);
      }
      continue;
    }
    const group = SUIT_SETS.find(
      ([candidate]) => candidate.toLowerCase() === part,
    )?.[0];
    if (group !== undefined) {
      // A name has at most one set.
      if (groupName !== undefined) {
        return undefined;
      }
      groupName = group;
      named.push(group);
      continue;
    }
    const suit = getNamedSuit(part);
    if (suit !== undefined) {
      named.push(suit);
      continue;
    }
    const rankModifier = getRankModifier(part);
    if (rankModifier === undefined) {
      return undefined;
    }
    ranks.push(rankModifier);
  }

  const suits = getNamedDeck(named, groupName, numSuits);
  if (suits === undefined) {
    return undefined;
  }
  return formatRecipe({
    suits,
    ranks,
    flags: [...flags],
  });
}
