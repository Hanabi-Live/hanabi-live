import { StackDirection } from "../enums/StackDirection.ts";
import { MAX_RANK, MIN_RANK, START_CARD_RANK } from "../generated/protocol.ts";
import type { CardState } from "../interfaces/CardState.ts";
import type { GameState } from "../interfaces/GameState.ts";
import type { Variant } from "../interfaces/Variant.ts";
import type { Rank } from "../types/Rank.ts";
import type { SuitIndex } from "../types/SuitIndex.ts";
import { sudokuGetUnusedStackStartRanks } from "./variants/sudoku.ts";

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
        ? [MIN_RANK + 1, MAX_RANK - 1]
        : [MIN_RANK, MAX_RANK, START_CARD_RANK];
    }

    case StackDirection.Up: {
      if (!variant.sudoku) {
        // In non-Sudoku variants, the next playable card is 1 if the stack is not started yet or
        // the N+1 rank.
        return [
          currentlyPlayedRank === undefined
            ? MIN_RANK
            : currentlyPlayedRank + 1,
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
        ? sudokuGetUnusedStackStartRanks(playStackStarts, variant)
        : [playStackStart];
    }

    case StackDirection.Down: {
      // In non-Sudoku variants, the next playable card is 5 if the stack is not started yet or the
      // N-1 rank.
      return [
        currentlyPlayedRank === undefined ? MAX_RANK : currentlyPlayedRank - 1,
      ];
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

/** The direction of a play stack before any card is played on it. */
export function getInitialStackDirection(
  suitIndex: SuitIndex,
  variant: Variant,
): StackDirection {
  if (variant.upOrDown) {
    return StackDirection.Undecided;
  }

  return variant.suits[suitIndex]?.reversed === true
    ? StackDirection.Down
    : StackDirection.Up;
}

/**
 * The direction of a play stack after a card is played on it. It depends only on the direction
 * before the play and on the played card, not on the cards that are on the stack. Thus, it also
 * works in a hypothetical where a stack base stands in for cards that are not on the stack.
 *
 * In Sudoku variants, `playStackStart` is the rank that the stack starts with, which counts the
 * played card.
 */
export function getStackDirectionAfterPlay(
  direction: StackDirection,
  playedRank: Rank,
  playStackStart: Rank | undefined,
  variant: Variant,
): StackDirection {
  if (variant.sudoku) {
    return playStackStart !== undefined
      && playedRank === getPreviousSudokuRank(playStackStart, variant)
      ? StackDirection.Finished
      : direction;
  }

  switch (direction) {
    case StackDirection.Undecided: {
      if (playedRank === MIN_RANK || playedRank === MIN_RANK + 1) {
        return StackDirection.Up;
      }
      if (playedRank === MAX_RANK || playedRank === MAX_RANK - 1) {
        return StackDirection.Down;
      }
      return StackDirection.Undecided;
    }

    case StackDirection.Up: {
      return playedRank === MAX_RANK
        ? StackDirection.Finished
        : StackDirection.Up;
    }

    case StackDirection.Down: {
      return playedRank === MIN_RANK
        ? StackDirection.Finished
        : StackDirection.Down;
    }

    case StackDirection.Finished: {
      return StackDirection.Finished;
    }
  }
}

/** The rank before the given rank in a Sudoku stack, which wraps around from 1 to the top rank. */
function getPreviousSudokuRank(rank: Rank, variant: Variant): Rank {
  return rank === MIN_RANK ? variant.stackSize : ((rank - 1) as Rank);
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
