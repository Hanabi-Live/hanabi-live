// A shared hypothetical's timeline: the game's segments before the segment where the hypothetical
// started, and then the hypothetical's states. The leader and the players who follow them can show
// any place on it, without changing the hypothetical. The leader makes moves only from its newest
// move. The server calls a place on it a "position".

import type { GameState, HypotheticalState } from "@hanabi-live/game";
import type { ReplayState } from "./types/ReplayState.ts";

/**
 * Whether the screen shows the leader's hypothetical, which has a timeline. Our own hypothetical
 * has none.
 */
function showsHypotheticalTimeline(replay: ReplayState): boolean {
  return (
    replay.hypothetical !== undefined
    && replay.ownHypothetical === undefined
    && replay.shared?.hypothetical !== undefined
  );
}

/**
 * Whether a click on a card, a strike, or a line of a log can show its turn: a turn of the game, or
 * a place on the timeline of the leader's hypothetical. Our own hypothetical has no turn to show.
 */
export function canShowTurns(replay: ReplayState): boolean {
  return replay.hypothetical === undefined || showsHypotheticalTimeline(replay);
}

/**
 * The newest state that a click can show a turn of: the newest move of the leader's hypothetical,
 * or the newest turn of the game.
 */
export function getNewestState(
  replay: ReplayState,
  ongoingGame: GameState,
): GameState {
  return showsHypotheticalTimeline(replay)
    ? (replay.shared?.hypothetical?.ongoing ?? ongoingGame)
    : ongoingGame;
}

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
