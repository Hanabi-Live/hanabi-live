import type { Tuple } from "complete-common";
import { assertDefined, eRange, iRange, newArray } from "complete-common";
import type { CardState } from "../../interfaces/CardState.ts";
import type { GameState } from "../../interfaces/GameState.ts";
import type { Variant } from "../../interfaces/Variant.ts";
import type { NumSuits } from "../../types/NumSuits.ts";
import type { Rank } from "../../types/Rank.ts";
import type { SuitIndex } from "../../types/SuitIndex.ts";
import type { CardCounts } from "../deck.ts";
import { getAllDiscardedSetForSuit, getDiscardHelpers } from "../deck.ts";

/**
 * Check if the card can still be played in a Sudoku variant. A stack without a start can start at
 * any unused rank, but only a start that still lets the game reach its max score counts.
 */
export function sudokuIsCardNeededForMaxScore(
  suitIndex: SuitIndex,
  rank: Rank,
  deck: readonly CardState[],
  playStackStarts: GameState["playStackStarts"],
  variant: Variant,
  cardCounts: CardCounts,
): boolean {
  function maxScoresOfSuit(i: SuitIndex) {
    return sudokuWalkUpAll(
      getAllDiscardedSetForSuit(variant, cardCounts, deck, i),
      variant,
    ).maxScoresForEachStartingValueOfSuit;
  }
  const maxScores = maxScoresOfSuit(suitIndex);

  // Here, we check if we can play the specified card if we start the stack at `stackStart`. For
  // this, note that we can compare the difference of our card and the start with the longest play
  // sequence starting at the start, thereby checking if the specified rank is included.
  function isReached(stackStart: Rank) {
    const longestSequence =
      (rank - stackStart + variant.stackSize) % variant.stackSize;
    const score = maxScores[stackStart - 1];
    assertDefined(
      score,
      `Failed to find the max score for starting suit index ${suitIndex} at start rank: ${stackStart}`,
    );
    return score > longestSequence;
  }

  // Undefined until the suit's first card decides where the stack starts.
  const playStackStart = playStackStarts[suitIndex];
  if (playStackStart !== undefined) {
    return isReached(playStackStart);
  }

  // The other stacks without a start share the unused starts with this one.
  const otherMaxScores: Array<readonly number[]> = [];
  for (const [i, stackStart] of playStackStarts.entries()) {
    if (i !== suitIndex && stackStart === undefined) {
      otherMaxScores.push(maxScoresOfSuit(i as SuitIndex));
    }
  }
  const unusedStarts = sudokuGetUnusedStackStartRanks(playStackStarts, variant);
  const scores = unusedStarts.map(
    (stackStart) =>
      (maxScores[stackStart - 1] ?? 0)
      + bestAssignmentScore(
        otherMaxScores,
        unusedStarts.filter((start) => start !== stackStart),
      ),
  );
  const maxScore = Math.max(...scores);

  return unusedStarts.some(
    (stackStart, i) => isReached(stackStart) && scores[i] === maxScore,
  );
}

/**
 * Whether a card is critical in a Sudoku variant: it is the last copy, and losing it lowers the max
 * score. A stack without a start can start at any unused rank. When two starts give the same max
 * score, losing a card that only one of them needs does not lower it.
 */
export function sudokuIsCardCritical(
  suitIndex: SuitIndex,
  rank: Rank,
  deck: readonly CardState[],
  playStackStarts: GameState["playStackStarts"],
  variant: Variant,
  cardCounts: CardCounts,
): boolean {
  const { isLastCopy } = getDiscardHelpers(cardCounts, deck);
  if (!isLastCopy(suitIndex, rank)) {
    return false;
  }

  if (playStackStarts[suitIndex] !== undefined) {
    return true;
  }

  // The stacks without a start share the unused starts.
  const unusedStarts = sudokuGetUnusedStackStartRanks(playStackStarts, variant);
  function bestScore(discardedSetOfSuit: ReadonlySet<Rank>) {
    const maxScoresPerStack: Array<readonly number[]> = [];
    for (const [i, stackStart] of playStackStarts.entries()) {
      if (stackStart !== undefined) {
        continue;
      }
      const discardedSet =
        i === suitIndex
          ? discardedSetOfSuit
          : getAllDiscardedSetForSuit(
              variant,
              cardCounts,
              deck,
              i as SuitIndex,
            );
      maxScoresPerStack.push(
        sudokuWalkUpAll(discardedSet, variant)
          .maxScoresForEachStartingValueOfSuit,
      );
    }
    return bestAssignmentScore(maxScoresPerStack, unusedStarts);
  }

  const allDiscardedSet = getAllDiscardedSetForSuit(
    variant,
    cardCounts,
    deck,
    suitIndex,
  );
  const withCard = new Set([...allDiscardedSet, rank]);
  return bestScore(withCard) < bestScore(allDiscardedSet);
}

/** The highest total score of the stacks, with each stack at a different one of the starts. */
function bestAssignmentScore(
  maxScoresPerStack: ReadonlyArray<readonly number[]>,
  starts: readonly Rank[],
): number {
  const [first, ...rest] = maxScoresPerStack;
  if (first === undefined) {
    return 0;
  }

  let best = 0;
  for (const start of starts) {
    const score =
      (first[start - 1] ?? 0)
      + bestAssignmentScore(
        rest,
        starts.filter((other) => other !== start),
      );
    best = Math.max(best, score);
  }

  return best;
}

/**
 * For Sudoku variants, given the set of the ranks [1, 2, 3, 4, 5] that are all discarded, returns
 * an array for these ranks of the longest play sequences starting at these ranks (indexed 0 through
 * 4), and a boolean stating whether all ranks are still available, that is, whether the returned
 * array is [5, 5, 5, 5, 5].
 */
export function sudokuWalkUpAll(
  allDiscardedSet: ReadonlySet<Rank>,
  variant: Variant,
): {
  allMax: boolean;
  maxScoresForEachStartingValueOfSuit: Tuple<number, Rank>;
} {
  const maxScoresForEachStartingValueOfSuit = newArray(
    variant.stackSize,
    variant.stackSize,
  ) as Tuple<number, Rank>;
  let lastDead = 0;

  for (const currentRank of variant.ranks) {
    if (!allDiscardedSet.has(currentRank)) {
      continue;
    }

    // We hit a new dead rank.
    for (const writeRank of eRange(lastDead + 1, currentRank)) {
      const maxScore = currentRank - writeRank;
      maxScoresForEachStartingValueOfSuit[writeRank - 1] = maxScore;
    }

    maxScoresForEachStartingValueOfSuit[currentRank - 1] = 0;
    lastDead = currentRank;
  }

  // If no value was dead, we did not write anything so far, so we can just return.
  if (lastDead === 0) {
    return {
      allMax: true,
      maxScoresForEachStartingValueOfSuit,
    };
  }

  if (lastDead !== variant.stackSize) {
    // Here, we still need to write all "higher" values, adding the longest sequence starting at 1
    // to them.
    for (const writeRank of iRange(lastDead + 1, variant.stackSize)) {
      const scoreForStartingAt1 = maxScoresForEachStartingValueOfSuit[0];
      const scoreForPlayingUpToLargestRank = variant.stackSize + 1 - writeRank;
      const scoreWithWraparound =
        scoreForStartingAt1 + scoreForPlayingUpToLargestRank;
      const maxScore = Math.min(scoreWithWraparound, variant.stackSize);
      maxScoresForEachStartingValueOfSuit[writeRank - 1] = maxScore;
    }
  }

  return {
    allMax: false,
    maxScoresForEachStartingValueOfSuit,
  };
}

function sudokuGetUnusedStackStartRanks(
  playStackStarts: GameState["playStackStarts"],
  variant: Variant,
): readonly Rank[] {
  return variant.ranks.filter((rank) => !playStackStarts.includes(rank));
}

type FiveStackIndex = 0 | 1 | 2 | 3 | 4;

function incrementFiveStackIndex(i: FiveStackIndex): FiveStackIndex {
  const val = i + 1;
  assertFiveStackIndex(val);
  return val;
}

function decrementFiveStackIndex(i: FiveStackIndex): FiveStackIndex {
  const val = i - 1;
  assertFiveStackIndex(val);
  return val;
}

function assertFiveStackIndex(val: number): asserts val is FiveStackIndex {
  if (val < 0 || val > 4) {
    throw new TypeError(
      `A FiveStackIndex was ${val}, but it must be between 0 and 4.`,
    );
  }
}

/**
 * This is a more specialized version of `eRange` that only works with `FiveStackIndex`. (See the
 * documentation for the `eRange` function.)
 */
function* eRange5(
  start: FiveStackIndex,
  end: number,
): Generator<FiveStackIndex> {
  for (let cur: number = start; cur < end; cur++) {
    assertFiveStackIndex(cur);
    yield cur;
  }
}

function evaluateAssignment(
  curAssignment: Tuple<FiveStackIndex | undefined, 5>,
  unassignedSuits: readonly number[],
  possibleStackStarts: readonly number[],
  maxPartialScores: ReadonlyArray<readonly number[]>,
): {
  assignmentValue: number;
  assignment: number[];
} {
  let assignmentValue = 0;
  const assignment: number[] = [];

  for (const [
    assignedLocalSuitIndex,
    assignedStackStartIndex,
  ] of curAssignment.entries()) {
    // Note that since the 'curAssignment' always has length 5, but potentially we are dealing with
    // fewer suits, it is expected that this can be undefined (because we never assigned the other
    // suits), so we don't throw an error here but just stop the loop.
    if (assignedStackStartIndex === undefined) {
      continue;
    }

    const assignedSuit = unassignedSuits[assignedLocalSuitIndex];
    assertDefined(
      assignedSuit,
      `Unexpected assigned local suit index ${assignedLocalSuitIndex} encountered while evaluating assignment.`,
    );

    const assignedStackStart = possibleStackStarts[assignedStackStartIndex];

    assertDefined(
      assignedStackStart,
      "Failed to retrieve the stack start while solving the assignment problem since the index access was out of range.",
    );

    const maxPartialScoresForThisSuit = maxPartialScores[assignedSuit];
    assertDefined(
      maxPartialScoresForThisSuit,
      `Failed to retrieve the max partial scores for suit: ${assignedSuit}`,
    );

    // Note the '-1' here, since the array access starts at 0, while the assigned ranks start at 1.
    const value = maxPartialScoresForThisSuit[assignedStackStart - 1];
    assertDefined(
      value,
      `Failed to retrieve the max score for starting suit ${assignedSuit} at rank: ${assignedStackStart}`,
    );
    assignmentValue += value;
    assignment[assignedLocalSuitIndex] = value;
  }

  return {
    assignmentValue,
    assignment,
  };
}

/**
 * Whether the assignment is better than the previously known best: it has a higher maximum score or
 * has the same score, but is lexicographically smaller.
 *
 * @param assignmentValue Value of new assignment.
 * @param assignmentSorted New assignment, sorted in ascending order.
 * @param bestAssignmentSum Value of the currently best-known assignment.
 * @param bestAssignmentSorted Currently best-known assignment, sorted in ascending order.
 */
function isAssignmentBetter(
  assignmentValue: number,
  assignmentSorted: readonly number[],
  bestAssignmentSum: number,
  bestAssignmentSorted: readonly number[],
): boolean {
  if (
    assignmentValue > bestAssignmentSum
    || bestAssignmentSorted.length === 0
  ) {
    return true;
  }

  if (assignmentValue === bestAssignmentSum) {
    // If the values are the same, we want to update if the assignment is lexicographically smaller.
    for (const [i, val] of assignmentSorted.entries()) {
      const valBestAssignment = bestAssignmentSorted[i];
      assertDefined(
        valBestAssignment,
        "Failed to retrieve the currently best stored assignment entry.",
      );
      if (val !== valBestAssignment) {
        return val < valBestAssignment;
      }
    }
  }

  return false;
}

function findNextAssignment(
  curAssignedStackStartIndex: FiveStackIndex | undefined,
  possibleStackStarts: readonly number[],
  assignedStackStarts: Tuple<boolean, 5>,
): FiveStackIndex | undefined {
  if (curAssignedStackStartIndex !== 4) {
    // If the assignment was undefined before, we start at 0, otherwise start at the next value.
    const firstStackStartToTry =
      curAssignedStackStartIndex === undefined
        ? 0
        : incrementFiveStackIndex(curAssignedStackStartIndex);

    for (const nextAssignment of eRange5(
      firstStackStartToTry,
      possibleStackStarts.length,
    )) {
      if (!assignedStackStarts[nextAssignment]) {
        return nextAssignment;
      }
    }
  }

  return undefined;
}

/**
 * Returns the maximum score per stack (this is needed for endgame calculations, since the
 * distribution of playable cards to the stacks matters for how many clues we can get back before
 * the extra round starts). We find an optimum solution (in terms of score) such that the
 * distribution of the played cards to the stacks is lexicographically minimal (after sorting the
 * values) as well, since this allows for the most clues to be gotten back before the extra round.
 */
export function sudokuGetMaxScorePerStack(
  deck: readonly CardState[],
  playStackStarts: GameState["playStackStarts"],
  variant: Variant,
  cardCounts: CardCounts,
): Tuple<number, NumSuits> {
  const independentPartOfMaxScore: number[] = [];
  const maxPartialScores: number[][] = [];
  const unassignedSuits: number[] = [];

  // Find the suits for which we need to solve the assignment problem.
  for (const [i, stackStart] of playStackStarts.entries()) {
    const suitIndex = i as SuitIndex;

    const allDiscardedSet = getAllDiscardedSetForSuit(
      variant,
      cardCounts,
      deck,
      suitIndex,
    );
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );

    if (allMax) {
      independentPartOfMaxScore[suitIndex] = variant.stackSize;
      continue;
    }

    if (stackStart !== undefined) {
      const score = maxScoresForEachStartingValueOfSuit[stackStart - 1];
      assertDefined(
        score,
        `Failed to find the max score for the starting suit index ${suitIndex} at start: ${stackStart}`,
      );
      independentPartOfMaxScore[suitIndex] = score;
      continue;
    }

    maxPartialScores[suitIndex] = maxScoresForEachStartingValueOfSuit;
    unassignedSuits.push(suitIndex);
  }

  if (unassignedSuits.length === 0) {
    return independentPartOfMaxScore as Tuple<number, NumSuits>;
  }

  // Solve the assignment problem.
  const possibleStackStarts = sudokuGetUnusedStackStartRanks(
    playStackStarts,
    variant,
  );

  // Value of the best assignment found so far.
  let bestAssignmentSum = 0;

  // This denotes the actual values of the best assignment found.
  let bestAssignment: number[] = [];

  // Same, but sorted in ascending order.
  let bestAssignmentSorted: number[] = [];

  // This will denote a 'local' index and refers to the index in the unassignedSuits array. We will
  // therefore iterate this over 0, ..., unassignedSuits.length - 1.
  let localSuitIndex: FiveStackIndex = 0;

  // A map (unassignedSuits) -> (index in possibleStackStarts) that denotes the current assignment
  // of the stacks to their starting values. We use local suit indices to access into this.
  const curAssignment: Tuple<FiveStackIndex | undefined, 5> = [
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ];

  // A map (index of stackStart) -> bool, denoting whether some suit is currently assigned to this
  // stack start.
  const assigned: Tuple<boolean, 5> = [false, false, false, false, false];

  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  while (true) {
    // The goal of each iteration is to increase the assignment of 'localSuitIndex' to the next free
    // stack start. (Specifically, the next number available and not yet assigned to some other
    // suit.)

    // Thus, we will first unassign the current suit.
    const curAssignedStackStartIndex = curAssignment[localSuitIndex];
    if (curAssignedStackStartIndex !== undefined) {
      assigned[curAssignedStackStartIndex] = false;
    }

    const nextAssignment = findNextAssignment(
      curAssignedStackStartIndex,
      possibleStackStarts,
      assigned,
    );

    if (nextAssignment !== undefined) {
      // Update the assignment
      curAssignment[localSuitIndex] = nextAssignment;
      assigned[nextAssignment] = true;

      // If this was a full assignment, we need to check whether it was better.
      if (localSuitIndex === unassignedSuits.length - 1) {
        const { assignmentValue, assignment } = evaluateAssignment(
          curAssignment,
          unassignedSuits,
          possibleStackStarts,
          maxPartialScores,
        );

        const assignmentSorted = [...assignment];
        assignmentSorted.sort((a, b) => a - b);

        if (
          isAssignmentBetter(
            assignmentValue,
            assignmentSorted,
            bestAssignmentSum,
            bestAssignmentSorted,
          )
        ) {
          bestAssignmentSum = assignmentValue;
          bestAssignment = assignment;
          bestAssignmentSorted = assignmentSorted;
        }
      }

      if (localSuitIndex < unassignedSuits.length - 1) {
        // Reset all assignments of the higher-indexed suits.
        for (const higherLocalSuitIndex of eRange5(
          incrementFiveStackIndex(localSuitIndex),
          unassignedSuits.length,
        )) {
          const assignment = curAssignment[higherLocalSuitIndex];
          if (assignment !== undefined) {
            assigned[assignment] = false;
          }
          curAssignment[higherLocalSuitIndex] = undefined;
        }
        localSuitIndex = incrementFiveStackIndex(localSuitIndex);
      }
    } else if (localSuitIndex > 0) {
      // This suit has no free stack start left. Forget its old start, which is free again, so that
      // a later reset does not free the start that an earlier suit takes next.
      curAssignment[localSuitIndex] = undefined;
      localSuitIndex = decrementFiveStackIndex(localSuitIndex);
    } else {
      break;
    }
  }

  // Now, we just need to put the found assignment together with the independent parts found
  // already.
  const maxScorePerStack = independentPartOfMaxScore;
  for (const [
    unassignedLocalSuitIndex,
    unassignedSuit,
  ] of unassignedSuits.entries()) {
    // Note the "??" here, since it can be that there is actually no feasible assignment. In this
    // case, these values are still undefined at this point, so we replace them with 0.
    const maxScore = bestAssignment[unassignedLocalSuitIndex] ?? 0;
    maxScorePerStack[unassignedSuit] = maxScore;
  }

  return maxScorePerStack as Tuple<number, NumSuits>;
}
