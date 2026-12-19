// A hypothetical's timeline: the game's segments before the segment where the hypothetical started,
// and then the hypothetical's states. The player who controls the hypothetical can show any place
// on it, without changing the hypothetical. So can the players who follow the leader of a shared
// hypothetical. A move at an earlier place of the hypothetical undoes the moves after it first. The
// server calls a place on the timeline of a shared hypothetical a "position".

import type { GameState } from "@hanabi-live/game";
import type { HypotheticalState } from "./hypotheticalState.ts";
import type { ReplayState } from "./types/ReplayState.ts";

/**
 * The newest state that a click can show a turn of: the newest move of the hypothetical that the
 * screen shows, or the newest turn of the game. A hypothetical has discards and strikes of its own,
 * which are on its timeline.
 */
export function getNewestState(
  replay: ReplayState,
  ongoingGame: GameState,
): GameState {
  return replay.hypothetical === undefined
    ? ongoingGame
    : (getTimelineHypothetical(replay)?.ongoing ?? ongoingGame);
}

/** The hypothetical whose timeline we can show a place of: our own, or else the leader's. */
export function getTimelineHypothetical(
  replay: ReplayState,
): HypotheticalState | undefined {
  return replay.ownHypothetical ?? replay.shared?.hypothetical;
}

/**
 * The place that we show on the timeline of `getTimelineHypothetical`. Undefined for its newest
 * move. For the leader's hypothetical, it is the place that the leader shows while we follow them,
 * and our own place while we do not. The leader always follows (see `keepLeaderOnSharedSegments`).
 */
export function getShownTimelinePosition(
  replay: ReplayState,
): number | undefined {
  const { shared, ownHypothetical, ownTimelinePosition } = replay;
  if (ownHypothetical !== undefined) {
    return ownTimelinePosition;
  }
  if (shared === undefined) {
    return undefined;
  }
  return shared.useSharedSegments
    ? shared.hypotheticalPosition
    : shared.ownHypotheticalPosition;
}

/** The segment of the game where a hypothetical started. */
export function getHypotheticalStartSegment(
  hypothetical: HypotheticalState,
): number {
  return hypothetical.states[0]?.turn.segment ?? 0;
}

/** The number of the turn on which a hypothetical starts, as the players count turns (from 1). */
export function getHypotheticalStartTurn(
  hypothetical: HypotheticalState,
): number {
  // The turn numbers of the states start at 0.
  return (hypothetical.states[0]?.turn.turnNum ?? 0) + 1;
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
