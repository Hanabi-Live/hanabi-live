import { StackDirection } from "../enums/StackDirection.ts";
import { START_CARD_RANK } from "../generated/protocol.ts";
import type { CardState } from "../interfaces/CardState.ts";
import type { GameState } from "../interfaces/GameState.ts";
import type { Variant } from "../interfaces/Variant.ts";
import type { Rank } from "../types/Rank.ts";
import type { SuitIndex } from "../types/SuitIndex.ts";
import { hasReversedSuits } from "./variants/variantIdentity.ts";

/**
 * Returns an array since it is possible in some variants to have two or more possible cards that
 * are legal next plays.
 */
export function getNextPlayableRanks(
  suitIndex: SuitIndex,
  playStack: readonly number[],
  playStackDirection: StackDirection,
  playStackStarts: GameState["playStackStarts"],
  variant: Variant,
  deck: readonly CardState[],
): readonly number[] {
  return getNextPlayableRanksAfter(
    suitIndex,
    getLastPlayedRank(playStack, deck),
    playStackDirection,
    playStackStarts,
    variant,
  );
}

/**
 * Like `getNextPlayableRanks`, but takes the rank of the card on top of the play stack (or
 * undefined if no card has been played on it) instead of reading it from the deck.
 */
export function getNextPlayableRanksAfter(
  suitIndex: SuitIndex,
  currentlyPlayedRank: Rank | undefined,
  playStackDirection: StackDirection,
  playStackStarts: GameState["playStackStarts"],
  variant: Variant,
): readonly number[] {
  switch (playStackDirection) {
    case StackDirection.Undecided: {
      return currentlyPlayedRank === START_CARD_RANK
        ? [2, 4]
        : [1, 5, START_CARD_RANK];
    }

    case StackDirection.Up: {
      if (!variant.sudoku) {
        // In non-Sudoku variants, the next playable card is 1 if the stack is not stared yet or the
        // N+1 rank.
        return [
          currentlyPlayedRank === undefined ? 1 : currentlyPlayedRank + 1,
        ];
      }

      // In Sudoku variants, determining the next playable ranks is more complicated. If the stack
      // is already started, then we go up, wrapping around from 5 to 1 (unless the stack was
      // started at 1, in which case 5 will be the last card of this suit).
      if (currentlyPlayedRank !== undefined) {
        // We mod by the stack size and then add to obtain values [1, ..., stackSize].
        return [(currentlyPlayedRank % variant.stackSize) + 1];
      }

      // The stack is not started yet. As a special case, we might already know the start of the
      // play stack, even when no cards have been played when this is the last suit. In that case,
      // only the (known) stack start can be played.
      const playStackStart = playStackStarts[suitIndex];
      // Otherwise, it can be started with any rank that is not the starting rank of another stack.
      return playStackStart === undefined
        ? variant.ranks.filter((rank) => !playStackStarts.includes(rank))
        : [playStackStart];
    }

    case StackDirection.Down: {
      // In non-Sudoku variants, the next playable card is 5 if the stack is not stared yet or the
      // N-1 rank.
      return [currentlyPlayedRank === undefined ? 5 : currentlyPlayedRank - 1];
    }

    case StackDirection.Finished: {
      return [];
    }
  }
}

/** @returns `undefined` if there are no cards played on the stack. */
export function getLastPlayedRank(
  playStack: readonly number[],
  deck: readonly CardState[],
): Rank | undefined {
  const orderOfTopCard = playStack.at(-1);
  if (orderOfTopCard === undefined) {
    return undefined;
  }

  const card = deck[orderOfTopCard];
  return card === undefined ? undefined : card.rank;
}

/** @returns `undefined` if there are no cards played on the stack. */
function getFirstPlayedRank(
  playStack: readonly number[],
  deck: readonly CardState[],
): Rank | undefined {
  const orderOfFirstCard = playStack[0];
  return orderOfFirstCard === undefined
    ? undefined
    : deck[orderOfFirstCard]?.rank;
}

export function getStackDirection(
  suitIndex: SuitIndex,
  playStack: readonly number[],
  deck: readonly CardState[],
  variant: Variant,
): StackDirection {
  // In a hypothetical of an Up or Down game, a stack base can stand in for the START card. The
  // first card of its stack is then a 2 or a 4, which no stack of a real game starts with. Such a
  // stack counts the START card that is not on it.
  const firstRank = getFirstPlayedRank(playStack, deck);
  const startIsImplied =
    variant.upOrDown && (firstRank === 2 || firstRank === 4);
  const numPlayed = playStack.length + (startIsImplied ? 1 : 0);

  if (numPlayed === variant.stackSize) {
    return StackDirection.Finished;
  }

  if (!hasReversedSuits(variant)) {
    return StackDirection.Up;
  }

  if (!variant.upOrDown) {
    const suit = variant.suits[suitIndex];
    if (suit === undefined) {
      return StackDirection.Up;
    }

    return suit.reversed ? StackDirection.Down : StackDirection.Up;
  }

  const top = getLastPlayedRank(playStack, deck);
  if (top === undefined || top === START_CARD_RANK) {
    return StackDirection.Undecided;
  }

  // For example, if top is 4 and there are 2 cards on the stack, it's going down.
  if (top !== numPlayed) {
    return StackDirection.Down;
  }

  if (top !== 3) {
    return StackDirection.Up;
  }

  // The only remaining case is if the top is 3, in which case there will always be 3 cards.
  const secondCardOrder = playStack[startIsImplied ? 0 : 1];
  if (secondCardOrder === undefined) {
    return StackDirection.Up;
  }

  const secondCard = deck[secondCardOrder];
  if (secondCard === undefined) {
    return StackDirection.Up;
  }

  return secondCard.rank === 2 ? StackDirection.Up : StackDirection.Down;
}

/** Returns the rank of the bottom card of the stack. */
export function getStackStartRank(
  playStack: readonly number[],
  deck: readonly CardState[],
): Rank | undefined {
  const bottomCardOrder = playStack[0];
  if (bottomCardOrder === undefined) {
    return undefined;
  }

  const bottomCard = deck[bottomCardOrder];
  return bottomCard === undefined ? undefined : bottomCard.rank;
}
