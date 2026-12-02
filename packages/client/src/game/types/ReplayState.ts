import type { GameAction, GameState } from "@hanabi-live/game";
import type {
  ActionIncludingHypothetical,
  HypotheticalState,
} from "../hypotheticalState.ts";
import type { SharedReplayState } from "./SharedReplayState.ts";

interface OwnHypotheticalLog {
  /** The segment of the game that the hypothetical started on. */
  readonly segment: number;
  readonly actions: readonly ActionIncludingHypothetical[];
}

export interface ReplayState {
  /** The segment that the replay shows. Absent when we are not in a replay. */
  readonly segment: number | undefined;
  readonly states: readonly GameState[]; // Indexed by segment.

  // All of the individual game actions are stored alongside the computed states for each turn. This
  // is used so that we can re-compute the game state for each turn at the end of an ongoing game.
  readonly actions: readonly GameAction[];

  /** Absent when the game is not in the database, such as an ongoing or imported game. */
  readonly gameId: number | undefined;
  readonly shared: SharedReplayState | undefined;

  /**
   * Our own hypothetical, which only we control. This is any hypothetical outside of a shared
   * replay. It can also be one that we were in when our game ended.
   */
  readonly ownHypothetical: HypotheticalState | undefined;

  /**
   * The place on the timeline of our own hypothetical that we show (see "hypotheticalTimeline.ts").
   * Absent while we show its newest move, where we can make moves.
   */
  readonly ownTimelinePosition: number | undefined;

  /**
   * Where our own hypothetical started and the actions that it has now. If we become the leader of
   * the shared replay, the others get the hypothetical from these.
   */
  readonly ownHypotheticalLog: OwnHypotheticalLog | undefined;

  /**
   * The hypothetical that we show: our own, or else the leader's while we use the shared segments.
   * At an earlier place on its timeline, it is a copy without the moves after that place.
   */
  readonly hypothetical: HypotheticalState | undefined;
}
