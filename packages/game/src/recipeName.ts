// A copy of `recipe_name` in `server/engine/src/naming.rs`. A test checks that both give each test
// variant the same name.

import { ReadonlyMap, ReadonlySet } from "complete-common";
import type { z } from "zod";
import {
  DEFAULT_VARIANT_NAME,
  DEFAULT_VARIANT_RECIPE,
  RECIPE_ABUNDANT_RANK,
  RECIPE_CRITICAL_RANK,
  RECIPE_DECEPTIVE_RANK,
  RECIPE_MODIFIER_SEPARATOR,
  RECIPE_SCARCE_RANK,
  RECIPE_SUIT_FLAG_SEPARATOR,
  RECIPE_SUIT_SEPARATOR,
  recipeFlagSchema,
  SUIT_REVERSED_SUFFIX,
  suitFlagSchema,
  USUAL_SUITS,
} from "./generated/protocol.ts";
import { getSuitsById } from "./recipeDeck.ts";

type RecipeFlag = z.infer<typeof recipeFlagSchema>;

/** The name of each rule that takes no rank. */
export const RECIPE_FLAG_NAMES = {
  starved: "Clue Starved",
  cb: "Color Blind",
  nb: "Number Blind",
  cm: "Color Mute",
  nm: "Number Mute",
  alt: "Alternating Clues",
  cowpig: "Cow and Pig",
  duck: "Duck",
  oe: "Odds and Evens",
  syn: "Synesthesia",
  updown: "Up or Down",
  hole: "Throw It in a Hole",
  funnels: "Funnels",
  chimneys: "Chimneys",
  sudoku: "Sudoku",
} as const satisfies Record<RecipeFlag, string>;

/**
 * The suits that fill a deck beside its other suits. A name leaves them out, unless they are
 * reversed.
 */
const NORMAL_SUIT_IDS = new ReadonlySet(["b", "g", "p", "r", "t", "y"]);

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
  ["Extremely Ambiguous", ["berry", "navy", "sky", "iceea", "aquaea", "skyea"]],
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
  ["r-y-g-peach-gold-lime", "RGB Mix (6 Suits)"],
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
 * Whether a suit counts for the name of its suit set. A reversed suit is named by itself, so that
 * the name tells that it is reversed.
 */
function inSet(suit: {
  readonly id: string;
  readonly suitFlags: readonly string[];
}): boolean {
  return (
    SET_SUIT_IDS.has(suit.id)
    && !suit.suitFlags.includes(suitFlagSchema.enum.rev)
  );
}

/**
 * The name of the variant that a recipe describes, as the server names it. It names the game rules
 * in the order of the recipe, then the rank rules, then each suit other than the normal ones, then
 * the number of suits, such as "Throw It in a Hole & Pink-Ones & Black & Rainbow (6 Suits)". A
 * reversed suit is named even when it is a normal one, such as "Purple Reversed". Color Blind and
 * Number Blind together are "Totally Blind", a set of `SUIT_SETS` takes its one name, and the
 * default recipe is "No Variant".
 */
export function getRecipeName(recipe: string): string {
  if (recipe === DEFAULT_VARIANT_RECIPE) {
    return DEFAULT_VARIANT_NAME;
  }
  const mixName = MIX_NAMES.get(recipe);
  if (mixName !== undefined) {
    return mixName;
  }

  const [suitsText = "", ...modifiers] = recipe.split(
    RECIPE_MODIFIER_SEPARATOR,
  );
  const rankNames: string[] = [];
  const flags: RecipeFlag[] = [];
  for (const modifier of modifiers) {
    const match = /^(?<digits>\d+)(?<code>[a-z]+)$/u.exec(modifier);
    if (match === null) {
      flags.push(recipeFlagSchema.parse(modifier));
      continue;
    }
    const { digits = "", code = "" } = match.groups ?? {};
    const word = getRankWord(Number(digits));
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

  const suits = suitsText.split(RECIPE_SUIT_SEPARATOR).map((text) => {
    const [id = "", ...suitFlags] = text.split(RECIPE_SUIT_FLAG_SEPARATOR);
    return {
      id,
      suitFlags,
    };
  });
  const groupSuitIds = suits.filter((suit) => inSet(suit)).map(({ id }) => id);
  const hasNormalSuit = suits.some(({ id }) => NORMAL_SUIT_IDS.has(id));
  const groupName = SUIT_SETS.find(
    ([, ids]) =>
      !hasNormalSuit
      && ids.length === groupSuitIds.length
      && ids.every((id) => groupSuitIds.includes(id)),
  )?.[0];
  let groupNamed = false;
  for (const suit of suits) {
    const { id, suitFlags } = suit;
    if (groupName !== undefined && inSet(suit)) {
      // The set's name goes where its first suit is.
      if (!groupNamed) {
        names.push(groupName);
        groupNamed = true;
      }
      continue;
    }
    const reversed = suitFlags.includes(suitFlagSchema.enum.rev);
    if (!reversed && NORMAL_SUIT_IDS.has(id)) {
      continue;
    }
    const name = getSuitName(
      suitFlags.includes(suitFlagSchema.enum.dark)
        ? `${id}${RECIPE_SUIT_FLAG_SEPARATOR}${suitFlagSchema.enum.dark}`
        : id,
    );
    names.push(reversed ? `${name}${SUIT_REVERSED_SUFFIX}` : name);
  }

  const count = `${suits.length} ${suits.length === 1 ? "Suit" : "Suits"}`;
  if (names.length === 0) {
    return count;
  }
  return suits.length === USUAL_SUITS
    ? names.join(" & ")
    : `${names.join(" & ")} (${count})`;
}
