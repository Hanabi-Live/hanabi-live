import type { HypotheticalState } from "../hypotheticalState.ts";

export interface SharedReplayState {
  readonly segment: number;
  readonly useSharedSegments: boolean;
  readonly leader: string;
  readonly amLeader: boolean;

  /** When the shared replay began. We do not use a `Date` object to speed up state copying. */
  readonly replayStartedAt: string;

  /**
   * Hides what happens later in the game: the turn slider, jumping to the end, and future strikes.
   */
  readonly spoilerFree: boolean;

  /**
   * Whether we played this game at this table and can play it again: as the leader by restarting,
   * and otherwise by telling the leader whether we are ready.
   */
  readonly canPlayAgain: boolean;

  /** The players who will not play again if the leader restarts. */
  readonly restartDeclined: readonly string[];

  /**
   * The leader's hypothetical. We only show it (as `ReplayState.hypothetical`) while we use the
   * shared segments, so that it does not interrupt us while we look at other turns.
   */
  readonly hypothetical: HypotheticalState | undefined;

  /**
   * The place on the timeline of the leader's hypothetical that the leader shows (see
   * "hypotheticalTimeline.ts"). Absent while they show its newest move, where they can make moves.
   */
  readonly hypotheticalPosition: number | undefined;

  /**
   * The place on the timeline of the leader's hypothetical that we look at on our own. We do not
   * follow the leader then. Absent while we follow the leader or look at the game's turns.
   */
  readonly ownHypotheticalPosition: number | undefined;
}
