// Helper methods for variants where suits may have a different direction than up. This is currently
// used for "Up or Down" and "Reversed" variants.

import type { Tuple } from "complete-common";
import { newArray } from "complete-common";
import { StackDirection } from "../../enums/StackDirection.ts";
import {
  MAX_RANK,
  MIN_RANK,
  START_CARD_RANK,
} from "../../generated/protocol.ts";
import type { CardState } from "../../interfaces/CardState.ts";
import type { GameState } from "../../interfaces/GameState.ts";
import type { Variant } from "../../interfaces/Variant.ts";
import type { NumSuits } from "../../types/NumSuits.ts";
import type { Rank } from "../../types/Rank.ts";
import type { SuitIndex } from "../../types/SuitIndex.ts";
import type { CardCounts } from "../deck.ts";
import { getAllDiscardedSetForSuit, getDiscardHelpers } from "../deck.ts";
import { getLastPlayedRank } from "../playStacks.ts";

/**
 * Returns true if this card still needs to be played in order to get the maximum score (taking the
 * stack direction into account). (Before reaching this function, we have already checked to see if
 * the card has been played.)
 */
export function reversibleIsCardNeededForMaxScore(
  suitIndex: SuitIndex,
  rank: Rank,
  deck: readonly CardState[],
  playStacks: GameState["playStacks"],
  playStackDirections: GameState["playStackDirections"],
  variant: Variant,
  cardCounts: CardCounts,
): boolean {
  const playStack = playStacks[suitIndex];
  if (playStack === undefined) {
    return false;
  }
  const lastPlayedRank = getLastPlayedRank(playStack, deck);
  const allDiscardedSet = getAllDiscardedSetForSuit(
    variant,
    cardCounts,
    deck,
    suitIndex,
  );
  const direction = playStackDirections[suitIndex];
  const usefulRanks = reversibleGetRanksUsefulForMaxScore(
    lastPlayedRank,
    allDiscardedSet,
    direction,
    variant.upOrDown,
  );
  return usefulRanks.has(rank);
}

export function reversibleGetRanksUsefulForMaxScore(
  lastPlayed: Rank | undefined,
  allDiscardedSet: ReadonlySet<Rank>,
  direction: StackDirection | undefined,
  upOrDown: boolean,
): ReadonlySet<Rank> {
  if (direction === StackDirection.Undecided) {
    const upSet = reversibleGetRanksUsefulForMaxScore(
      lastPlayed,
      allDiscardedSet,
      StackDirection.Up,
      upOrDown,
    );
    const downSet = reversibleGetRanksUsefulForMaxScore(
      lastPlayed,
      allDiscardedSet,
      StackDirection.Down,
      upOrDown,
    );
    // A card helps only in a direction that can still reach the most cards. Playing it in the other
    // direction would lower the stack's maximum.
    const up = walkLength(upSet, MIN_RANK);
    const down = walkLength(downSet, MAX_RANK);
    if (up > down) {
      return upSet;
    }
    if (down > up) {
      return downSet;
    }
    return new Set<Rank>([...upSet, ...downSet]);
  }
  if (direction !== StackDirection.Up && direction !== StackDirection.Down) {
    return new Set<Rank>();
  }

  const { first, last, step } = getWalk(direction);
  const ranksSet = new Set<Rank>();
  // We first deal with the first rank and START. If both are discarded, then no other cards can be
  // played.
  if (
    allDiscardedSet.has(first)
    && (!upOrDown || allDiscardedSet.has(START_CARD_RANK))
  ) {
    return ranksSet;
  }
  let nextToPlay = first + step;
  if (lastPlayed === undefined) {
    // A card whose every copy is gone cannot start the stack. The other card still can.
    if (!allDiscardedSet.has(first)) {
      ranksSet.add(first);
    }
    if (upOrDown && !allDiscardedSet.has(START_CARD_RANK)) {
      ranksSet.add(START_CARD_RANK);
    }
  } else if (lastPlayed !== START_CARD_RANK) {
    nextToPlay = lastPlayed + step;
  }
  // Then we walk from `nextToPlay`, which is past the first rank.
  for (let rank = nextToPlay; (last - rank) * step >= 0; rank += step) {
    if (allDiscardedSet.has(rank as Rank)) {
      break;
    }
    ranksSet.add(rank as Rank);
  }

  return ranksSet;
}

/** The first and last ranks of a stack that goes up or down, and the step between its ranks. */
function getWalk(direction: StackDirection.Up | StackDirection.Down): {
  first: Rank;
  last: Rank;
  step: 1 | -1;
} {
  return direction === StackDirection.Up
    ? {
        first: MIN_RANK,
        last: MAX_RANK,
        step: 1,
      }
    : {
        first: MAX_RANK,
        last: MIN_RANK,
        step: -1,
      };
}

/**
 * The number of cards that a direction can still play, from its useful ranks. The first card of an
 * empty stack can be either the start rank or START, so the two count once. (After START, both
 * directions count one card too many, which does not change which is longer.)
 */
function walkLength(usefulRanks: ReadonlySet<Rank>, startRank: Rank): number {
  if (usefulRanks.size === 0) {
    return 0;
  }
  let length = 1;
  for (const rank of usefulRanks) {
    if (rank !== startRank && rank !== START_CARD_RANK) {
      length++;
    }
  }
  return length;
}

/**
 * Calculates what the maximum score is, accounting for stacks that cannot be completed due to
 * discarded cards. It returns one maximum score for each stack.
 */
export function reversibleGetMaxScorePerStack(
  deck: readonly CardState[],
  playStackDirections: GameState["playStackDirections"],
  variant: Variant,
  cardCounts: CardCounts,
): Tuple<number, NumSuits> {
  const maxScorePerStack = newArray(variant.suits.length, 0) as Tuple<
    number,
    NumSuits
  >;

  for (const i of variant.suits.keys()) {
    const suitIndex = i as SuitIndex;

    const allDiscardedSet = getAllDiscardedSetForSuit(
      variant,
      cardCounts,
      deck,
      suitIndex,
    );

    const stackDirection = playStackDirections[suitIndex];
    if (stackDirection === undefined) {
      continue;
    }

    switch (stackDirection) {
      case StackDirection.Undecided: {
        const upWalk = walk(allDiscardedSet, variant, StackDirection.Up);
        const downWalk = walk(allDiscardedSet, variant, StackDirection.Down);
        maxScorePerStack[suitIndex] += Math.max(upWalk, downWalk);

        break;
      }

      case StackDirection.Up: {
        maxScorePerStack[suitIndex] += walk(
          allDiscardedSet,
          variant,
          StackDirection.Up,
        );

        break;
      }

      case StackDirection.Down: {
        maxScorePerStack[suitIndex] += walk(
          allDiscardedSet,
          variant,
          StackDirection.Down,
        );

        break;
      }

      case StackDirection.Finished: {
        maxScorePerStack[suitIndex] += variant.stackSize;

        break;
      }
    }
  }

  return maxScorePerStack;
}

/**
 * The number of cards that a stack can still play in a direction, from its first rank. A helper
 * function for `reversibleGetMaxScorePerStack` and `reversibleIsCardCritical`.
 */
function walk(
  allDiscardedSet: ReadonlySet<Rank>,
  variant: Variant,
  direction: StackDirection.Up | StackDirection.Down,
): number {
  const { first, last, step } = getWalk(direction);

  // First, check to see if the stack can still be started. In "Up or Down" variants, it can also
  // start with START.
  if (
    allDiscardedSet.has(first)
    && (!variant.upOrDown || allDiscardedSet.has(START_CARD_RANK))
  ) {
    return 0;
  }
  let cardsThatCanStillBePlayed = 1;

  // Second, walk to the last rank.
  for (let rank = first + step; (last - rank) * step >= 0; rank += step) {
    if (allDiscardedSet.has(rank as Rank)) {
      break;
    }
    cardsThatCanStillBePlayed++;
  }

  return cardsThatCanStillBePlayed;
}

/** This does not mirror any function on the server. */
export function reversibleIsCardCritical(
  suitIndex: SuitIndex,
  rank: Rank,
  deck: readonly CardState[],
  playStackDirections: GameState["playStackDirections"],
  variant: Variant,
  cardCounts: CardCounts,
): boolean {
  const { isLastCopy } = getDiscardHelpers(cardCounts, deck);

  const lastCopy = isLastCopy(suitIndex, rank);
  if (!variant.upOrDown) {
    return lastCopy;
  }

  if (!lastCopy) {
    // There are more copies of this card.
    return false;
  }

  const direction = playStackDirections[suitIndex];

  // A stack without a direction can still go either way. The card is critical only if the loss of
  // it lowers the stack's maximum. When both directions reach the same maximum, the loss of a card
  // from one of them does not.
  if (direction === StackDirection.Undecided) {
    const allDiscardedSet = getAllDiscardedSetForSuit(
      variant,
      cardCounts,
      deck,
      suitIndex,
    );
    const withCard = new Set([...allDiscardedSet, rank]);
    return (
      Math.max(
        walk(withCard, variant, StackDirection.Up),
        walk(withCard, variant, StackDirection.Down),
      )
      < Math.max(
        walk(allDiscardedSet, variant, StackDirection.Up),
        walk(allDiscardedSet, variant, StackDirection.Down),
      )
    );
  }

  // 1's and 5's are critical to end if the direction requires them in the end.
  if (rank === MIN_RANK) {
    return direction === StackDirection.Down;
  }

  if (rank === MAX_RANK) {
    return direction === StackDirection.Up;
  }

  // The default case is all other ranks.
  return true;
}
