// Why the variant builder cannot make a change, such as adding a suit, and the rules that a change
// drops because they would do nothing.

import { pluralize } from "@hanabi-live/client-core/utils.ts";
import type {
  Rank,
  RecipeFlag,
  Suit,
  SuitIndex,
  Variant,
} from "@hanabi-live/game";
import {
  DEFAULT_CARD_RANKS,
  doesCardMatchClueColor,
  doesCardMatchClueRank,
  getNumCopiesOfCard,
  getRankWord,
  getSuitsById,
  getTotalCardsInDeck,
  isCardTouchedByClueColor,
  isCardTouchedByClueRank,
  MAX_RANK,
  MIN_CARDS_DEALT,
  MIN_PLAYERS,
  RECIPE_FLAG_NAMES,
  suitFlagSchema,
  VALID_SUIT_INDEXES,
} from "@hanabi-live/game";
import { ReadonlySet } from "complete-common";
import type { Choice, SpecialRankRule, SuitPart } from "./variantBuilder.ts";
import {
  countSuits,
  getChosenSuitIds,
  getChosenVersion,
  getDeckSuitIds,
  getInvertedIds,
  getMaxSuits,
  getNoRoomReason,
  getNumSuits,
  getParts,
  getRecipe,
  getReversedIds,
  getRulesVariant,
  getSpecialRule,
  getStackRanks,
  hasSuitFlag,
  ONE_WAY_FLAGS,
  RANK_CLUE_FLAGS,
  setNumSuits,
  setRankRule,
  setSuitFlag,
  toggleCriticalRank,
  toggleFlag,
  toggleScarceOnes,
  toggleSuit,
} from "./variantBuilder.ts";
import { sharesColors } from "./variantDescriptions.ts";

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
    ? `This deck would have ${cards} ${pluralize(cards, "card")}, too few to deal to ${MIN_PLAYERS} players.`
    : undefined;
}

/** Why a Sudoku deck cannot have more suits. */
const SUDOKU_SUITS_REASON = `Sudoku has at most ${MAX_RANK} suits, since a Sudoku stack has one rank for each suit.`;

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

/**
 * The rules whose clues touch no cards, but must match a card in the hand, unless Empty Clues is
 * on.
 */
const BLIND_FLAGS = new ReadonlySet<RecipeFlag>(["cb", "nb"]);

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

/**
 * The rule of a choice that stops a suit from being reversed, if any: "Up or Down" plays every suit
 * both ways, and "Sudoku" plays every stack up.
 */
export function getReverseBlocker(choice: Choice): RecipeFlag | undefined {
  return [...ONE_WAY_FLAGS].find((flag) => choice.flags.has(flag));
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
  return `${count} ${pluralize(count, noun)}`;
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
