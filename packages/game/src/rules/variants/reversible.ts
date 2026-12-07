// Helper methods for variants where suits may have a different direction than up. This is currently
// used for "Up or Down" and "Reversed" variants.

import type { Tuple } from "complete-common";
import { iRange, newArray } from "complete-common";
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
  const ranksSet = new Set<Rank>();
  if (direction === StackDirection.Finished) {
    return ranksSet;
  }
  if (direction === StackDirection.Up) {
    // We first deal with S and 1. If both are discarded, then no other cards can be played:
    if (
      allDiscardedSet.has(MIN_RANK)
      && (!upOrDown || allDiscardedSet.has(START_CARD_RANK))
    ) {
      return ranksSet;
    }
    let nextToPlay = MIN_RANK + 1;
    if (lastPlayed === undefined) {
      // A card whose every copy is gone cannot start the stack. The other card still can.
      if (!allDiscardedSet.has(MIN_RANK)) {
        ranksSet.add(MIN_RANK);
      }
      if (upOrDown && !allDiscardedSet.has(START_CARD_RANK)) {
        ranksSet.add(START_CARD_RANK);
      }
    } else if (lastPlayed !== START_CARD_RANK) {
      nextToPlay = lastPlayed + 1;
    }
    // Then we walk up from `nextToPlay` (at least 2 as we dealt with S and 1 already):
    for (let rank = nextToPlay; rank <= MAX_RANK; rank++) {
      if (allDiscardedSet.has(rank as Rank)) {
        break;
      }
      ranksSet.add(rank as Rank);
    }
  }

  // Same logic as Up, but reversed.
  if (direction === StackDirection.Down) {
    if (
      allDiscardedSet.has(MAX_RANK)
      && (!upOrDown || allDiscardedSet.has(START_CARD_RANK))
    ) {
      return ranksSet;
    }
    let nextToPlay = MAX_RANK - 1;
    if (lastPlayed === undefined) {
      // A card whose every copy is gone cannot start the stack. The other card still can.
      if (!allDiscardedSet.has(MAX_RANK)) {
        ranksSet.add(MAX_RANK);
      }
      if (upOrDown && !allDiscardedSet.has(START_CARD_RANK)) {
        ranksSet.add(START_CARD_RANK);
      }
    } else if (lastPlayed !== START_CARD_RANK) {
      nextToPlay = lastPlayed - 1;
    }
    for (let rank = nextToPlay; rank >= MIN_RANK; rank--) {
      if (allDiscardedSet.has(rank as Rank)) {
        break;
      }
      ranksSet.add(rank as Rank);
    }
  }

  return ranksSet;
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
        const upWalk = walkUp(allDiscardedSet, variant);
        const downWalk = walkDown(allDiscardedSet, variant);
        maxScorePerStack[suitIndex] += Math.max(upWalk, downWalk);

        break;
      }

      case StackDirection.Up: {
        maxScorePerStack[suitIndex] += walkUp(allDiscardedSet, variant);

        break;
      }

      case StackDirection.Down: {
        maxScorePerStack[suitIndex] += walkDown(allDiscardedSet, variant);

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

/** A helper function for `reversibleGetMaxScorePerStack` and `reversibleIsCardCritical`. */
function walkUp(allDiscardedSet: ReadonlySet<Rank>, variant: Variant): number {
  let cardsThatCanStillBePlayed = 0;

  // First, check to see if the stack can still be started.
  if (variant.upOrDown) {
    // In "Up or Down" variants, you can start with 1 or START when going up.
    if (allDiscardedSet.has(MIN_RANK) && allDiscardedSet.has(START_CARD_RANK)) {
      return 0;
    }
  } else if (allDiscardedSet.has(MIN_RANK)) {
    // Otherwise, only 1.
    return 0;
  }
  cardsThatCanStillBePlayed++;

  // Second, walk upwards.
  for (const rank of iRange(MIN_RANK + 1, MAX_RANK)) {
    if (allDiscardedSet.has(rank as Rank)) {
      break;
    }
    cardsThatCanStillBePlayed++;
  }

  return cardsThatCanStillBePlayed;
}

/** A helper function for `reversibleGetMaxScorePerStack` and `reversibleIsCardCritical`. */
function walkDown(allDiscardedSet: ReadonlySet<Rank>, variant: Variant) {
  let cardsThatCanStillBePlayed = 0;

  // First, check to see if the stack can still be started.
  if (variant.upOrDown) {
    if (allDiscardedSet.has(MAX_RANK) && allDiscardedSet.has(START_CARD_RANK)) {
      // In "Up or Down" variants, you can start with 5 or START when going down.
      return 0;
    }
  } else if (allDiscardedSet.has(MAX_RANK)) {
    // Otherwise, only 5.
    return 0;
  }
  cardsThatCanStillBePlayed++;

  // Second, walk downwards.
  for (let rank = MAX_RANK - 1; rank >= MIN_RANK; rank--) {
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
      Math.max(walkUp(withCard, variant), walkDown(withCard, variant))
      < Math.max(
        walkUp(allDiscardedSet, variant),
        walkDown(allDiscardedSet, variant),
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
