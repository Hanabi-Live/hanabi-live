// A shared hypothetical's timeline: the game's segments before the segment where the hypothetical
// started, and then the hypothetical's states. The leader and the players who follow them can show
// any place on it, without changing the hypothetical. The leader makes moves only from its newest
// move. The server calls a place on it a "position".

import type { GameState, HypotheticalState } from "@hanabi-live/game";

/** The segment of the game where a hypothetical started. */
function getHypotheticalStartSegment(hypothetical: HypotheticalState): number {
  return hypothetical.states[0]?.turn.segment ?? 0;
}

/** The place of a hypothetical's newest move on its timeline. */
export function getLastHypotheticalPosition(
  hypothetical: HypotheticalState,
): number {
  return (
    getHypotheticalStartSegment(hypothetical) + hypothetical.states.length - 1
  );
}

/**
 * The hypothetical as the screen shows it at a place on its timeline. After its start, the moves
 * after that place are left out. Before its start, it shows the game's state at that segment, and
 * the hypothetical's changed cards. At its newest move, it is the hypothetical itself.
 */
export function getHypotheticalAt(
  hypothetical: HypotheticalState,
  gameStates: readonly GameState[],
  position: number,
): HypotheticalState {
  if (position >= getLastHypotheticalPosition(hypothetical)) {
    return hypothetical;
  }

  const startSegment = getHypotheticalStartSegment(hypothetical);
  if (position >= startSegment) {
    const index = position - startSegment;
    return {
      ...hypothetical,
      ongoing: hypothetical.states[index]!,
      states: hypothetical.states.slice(0, index + 1),
    };
  }

  const gameState = gameStates[Math.max(position, 0)];
  if (gameState === undefined) {
    return hypothetical;
  }
  return {
    ...hypothetical,
    ongoing: gameState,
    states: [gameState],
  };
}

/**
 * The place on a hypothetical's timeline of a segment, such as the segment of a line of its log.
 * The hypothetical numbers its segments on from the segment where it started. Undefined if the
 * timeline does not have the segment.
 */
export function getHypotheticalPositionOfSegment(
  hypothetical: HypotheticalState,
  segment: number,
): number | undefined {
  const startSegment = getHypotheticalStartSegment(hypothetical);
  if (segment < startSegment) {
    return segment < 0 ? undefined : segment;
  }

  const index = hypothetical.states.findIndex(
    (state) => state.turn.segment === segment,
  );
  return index === -1 ? undefined : startSegment + index;
}
