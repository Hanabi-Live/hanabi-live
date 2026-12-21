// The reducer for replays and hypotheticals.

import type { CardIdentity, GameMetadata } from "@hanabi-live/game";
import { assertDefined, clamp } from "complete-common";
import type { Draft } from "immer";
import { castDraft, produce } from "immer";
import type {
  HypotheticalState,
  HypotheticalStateAction,
} from "../hypotheticalState.ts";
import {
  hypotheticalStateReducer,
  initializeHypotheticalState,
  undoHypotheticalTurn,
} from "../hypotheticalState.ts";
import {
  getHypotheticalAt,
  getLastHypotheticalPosition,
  getShownTimelinePosition,
  getTimelineHypothetical,
} from "../hypotheticalTimeline.ts";
import { isFollowingLeader, isLeadingSharedTurns } from "../sharedReplay.ts";
import type { ReplayState } from "../types/ReplayState.ts";
import type { SharedReplayState } from "../types/SharedReplayState.ts";
import type { ReplayAction } from "../types/actions.ts";
import { snapshot } from "./stateReducerHelpers.ts";

const produceReplay = produce(replayReducerFunction, {} as ReplayState);

/**
 * Applies a replay action. The game's state reducer passes its draft of the replay. A draft made
 * from that draft would read the outer draft's parts as its own, and Immer then fails to change a
 * part that the outer draft has read, such as the identity of a hidden card. Thus, it starts from
 * the replay as it is now.
 */
export function replayReducer(
  state: ReplayState | Draft<ReplayState>,
  action: ReplayAction,
  metadata: GameMetadata,
  cardIdentities: readonly CardIdentity[],
): ReplayState {
  return produceReplay(
    snapshot<ReplayState>(state),
    action,
    metadata,
    cardIdentities,
  );
}

/**
 * The leader always shows the shared turns, so that the others always see what the leader shows. A
 * player who becomes the leader goes to the turn that the others see. (A leader who was in their
 * own hypothetical shares it next; see `shareOwnHypothetical`.)
 */
export function keepLeaderOnSharedSegments(state: Draft<ReplayState>): void {
  const { shared } = state;
  if (shared === undefined || !shared.amLeader || shared.useSharedSegments) {
    return;
  }

  shared.useSharedSegments = true;
  shared.ownHypotheticalPosition = undefined;
  state.segment = shared.segment;
}

function replayReducerFunction(
  state: Draft<ReplayState>,
  action: ReplayAction,
  metadata: GameMetadata,
  cardIdentities: readonly CardIdentity[],
) {
  if (action.type === "replayEnter") {
    if (state.segment !== undefined) {
      throw new Error(
        `A "${action.type}" action was dispatched, but we are already in a replay.`,
      );
    }

    assertSegment(action);
    state.segment = action.segment;
    return;
  }

  // A follower can have no turn of its own, which has happened right after a game ended (for an
  // unknown reason). The leader's turn then becomes the follower's turn, so the screen follows the
  // leader again.
  if (action.type === "replaySharedSegment") {
    const shared = getShared(state, action.type);
    assertSegment(action);
    shared.segment = action.segment;

    if (shared.useSharedSegments || state.segment === undefined) {
      state.segment = action.segment;
    }
    return;
  }

  // Who declines to play again does not depend on our turn. (A player can have no turn of their own
  // in a shared replay; see above.)
  if (action.type === "restartDeclined") {
    getShared(state, action.type).restartDeclined = castDraft(
      action.restartDeclined,
    );
    return;
  }

  // Validate current state
  const { segment } = state;
  if (segment === undefined) {
    throw new Error(
      `A "${action.type}" action was dispatched, but we are not in a replay.`,
    );
  }

  switch (action.type) {
    // --------------
    // Replay actions
    // --------------

    case "replayExit": {
      state.segment = undefined;

      break;
    }

    case "replaySegment": {
      assertSegment(action);
      state.segment = action.segment;

      // We look at a turn of the game now, not at the leader's hypothetical.
      if (state.shared !== undefined) {
        state.shared.ownHypotheticalPosition = undefined;
      }

      break;
    }

    case "replayUseSharedSegments": {
      const shared = getShared(state, action.type);

      // The leader always shows the shared turns.
      if (shared.amLeader && !action.useSharedSegments) {
        break;
      }

      shared.useSharedSegments = action.useSharedSegments;

      // We follow the leader again, or we leave their hypothetical to look at the game's turns.
      shared.ownHypotheticalPosition = undefined;

      // If we are the replay leader and we are re-enabling shared segments, we also want to update
      // the shared segment to our current segment.
      if (isLeadingSharedTurns(shared)) {
        shared.segment = segment;
      }

      // A follower who follows the leader again leaves their own hypothetical, so that they see
      // what the leader shows. Only the leader's hypothetical involves the server.
      if (isFollowingLeader(shared)) {
        state.ownHypothetical = undefined;
      }

      break;
    }

    case "replayHypotheticalPosition": {
      const shared = getShared(state, action.type);
      const { hypothetical } = shared;
      assertDefined(
        hypothetical,
        `A "${action.type}" action was dispatched, but the leader is not in a hypothetical.`,
      );

      assertPosition(action);

      shared.useSharedSegments = false;
      shared.ownHypotheticalPosition = clamp(
        action.position,
        0,
        getLastHypotheticalPosition(hypothetical),
      );
      break;
    }

    case "replayOwnHypotheticalPosition": {
      assertDefined(
        state.ownHypothetical,
        `A "${action.type}" action was dispatched, but we are not in our own hypothetical.`,
      );

      assertPosition(action);

      state.ownTimelinePosition = getShownPosition(
        snapshot(state.ownHypothetical),
        action.position,
      );
      break;
    }

    case "hypotheticalShow": {
      // The leader can show another place just after the hypothetical ends, before the end reaches
      // us.
      if (state.shared?.hypothetical === undefined) {
        break;
      }
      const { hypothetical } = state.shared;

      state.shared.hypotheticalPosition = getShownPosition(
        hypothetical,
        action.position,
      );
      break;
    }

    case "replayLeader": {
      const shared = getShared(state, action.type);

      const changed = shared.leader !== action.username;
      shared.leader = action.username;
      shared.amLeader = action.username === metadata.ourUsername;

      // A new leader shows the newest move of the hypothetical, where they can make moves. They
      // follow the hypothetical's timeline again, so that they show what the others see. Thus, they
      // leave the turn that they looked at and their own hypothetical, as a follower does who
      // follows the leader again.
      if (changed && shared.hypothetical !== undefined) {
        shared.hypotheticalPosition = undefined;
        if (shared.amLeader) {
          state.ownHypothetical = undefined;
        }
      }
      keepLeaderOnSharedSegments(state);
      break;
    }

    // --------------------
    // Hypothetical actions
    // --------------------

    case "hypotheticalStart": {
      if (getHypothetical(state, action) !== undefined) {
        throw new Error(
          `A "${action.type}" action was dispatched with a non-null hypothetical state.`,
        );
      }

      // The leader's hypothetical starts on the shared segment, even if we are looking at a
      // different segment.
      let startSegment = segment;
      if (action.shared && state.shared !== undefined) {
        startSegment = state.shared.segment;
        if (state.shared.useSharedSegments) {
          state.segment = startSegment;
        }
      }
      const ongoing = state.states[startSegment];
      assertDefined(
        ongoing,
        `Failed to get the game state for segment: ${startSegment}`,
      );

      const hypothetical = initializeHypotheticalState(
        snapshot(ongoing),
        action.showDrawnCards,
        action.actions,
        metadata,
        cardIdentities,
      );
      setHypothetical(state, action, castDraft(hypothetical));
      if (!action.shared) {
        state.ownHypotheticalLog = {
          segment: startSegment,
          actions: castDraft(action.actions),
        };
      }

      break;
    }

    case "hypotheticalEnd": {
      assertDefined(
        getHypothetical(state, action),
        `A "${action.type}" action was dispatched with an undefined hypothetical state.`,
      );

      setHypothetical(state, action, undefined);
      break;
    }

    case "hypotheticalBack":
    case "hypotheticalShowDrawnCards":
    case "hypotheticalActions": {
      const hypotheticalDraft = getHypothetical(state, action);
      assertDefined(
        hypotheticalDraft,
        `A "${action.type}" action was dispatched with an undefined hypothetical state.`,
      );

      let hypothetical: HypotheticalState = snapshot(hypotheticalDraft);
      let coreActions: readonly HypotheticalStateAction[];
      if (action.type === "hypotheticalActions") {
        coreActions = action.actions;
      } else if (action.type === "hypotheticalBack") {
        coreActions = [{ type: "back" }];
      } else {
        coreActions = [
          {
            type: "showDrawnCards",
            showDrawnCards: action.showDrawnCards,
          },
        ];
      }
      for (const coreAction of coreActions) {
        hypothetical = hypotheticalStateReducer(
          hypothetical,
          coreAction,
          metadata,
        );
      }
      setHypothetical(
        state,
        action,
        castDraft(hypothetical),
        action.type === "hypotheticalBack",
      );
      if (!action.shared && state.ownHypotheticalLog !== undefined) {
        const { actions } = state.ownHypotheticalLog;
        if (action.type === "hypotheticalActions") {
          actions.push(...castDraft(action.actions));
        } else if (action.type === "hypotheticalBack") {
          state.ownHypotheticalLog.actions = castDraft(
            undoHypotheticalTurn(snapshot(actions)),
          );
        }
      }

      // A move shows the newest move to everyone again. A change at an earlier place undoes the
      // moves after it first, and the place stays on the screen until it is the newest move.
      if (action.shared && state.shared !== undefined) {
        if (action.type === "hypotheticalActions") {
          state.shared.hypotheticalPosition = undefined;
        } else if (action.type === "hypotheticalBack") {
          state.shared.hypotheticalPosition = getShownPosition(
            hypothetical,
            state.shared.hypotheticalPosition,
          );
        }
      }
      break;
    }
  }

  if (state.ownHypothetical === undefined) {
    state.ownHypotheticalLog = undefined;
    state.ownTimelinePosition = undefined;
  }
  state.hypothetical = getHypotheticalShown(state);
}

/**
 * The hypothetical that we see, at the place on its timeline that we show (see
 * "hypotheticalTimeline.ts"). We see our own hypothetical, or else the leader's. We do not see the
 * leader's hypothetical while we look at the game's turns: we do not follow the leader, and we show
 * no place of our own.
 */
function getHypotheticalShown(
  state: Draft<ReplayState>,
): Draft<HypotheticalState> | undefined {
  const hypothetical = getTimelineHypothetical(state);
  if (hypothetical === undefined) {
    return undefined;
  }

  const position = getShownTimelinePosition(state);
  if (position === undefined) {
    const atNewestMove =
      state.ownHypothetical !== undefined
      || state.shared?.useSharedSegments === true;
    return atNewestMove ? castDraft(hypothetical) : undefined;
  }

  return castDraft(getHypotheticalAt(hypothetical, state.states, position));
}

/**
 * The place that the player who controls a hypothetical shows, from a place that they asked for.
 * The newest move is undefined, because they can make moves only there.
 */
function getShownPosition(
  hypothetical: HypotheticalState,
  position: number | undefined,
): number | undefined {
  return position === undefined
    || position >= getLastHypotheticalPosition(hypothetical)
    ? undefined
    : Math.max(position, 0);
}

/** An action that changes our own hypothetical or the leader's. */
interface HypotheticalAction {
  readonly type: string;
  readonly shared: boolean;
}

/** The shared replay that an action of this type changes. */
export function getShared(
  state: Draft<ReplayState>,
  actionType: string,
): Draft<SharedReplayState> {
  assertDefined(
    state.shared,
    `A "${actionType}" action was dispatched, but we are not in a shared replay.`,
  );
  return state.shared;
}

function assertSegment(action: { type: string; segment: number }) {
  if (!Number.isSafeInteger(action.segment)) {
    throw new TypeError(
      `The "${action.type}" action segment was not an integer.`,
    );
  }
  if (action.segment < 0) {
    throw new Error(`The "${action.type}" action segment was less than 0.`);
  }
}

function assertPosition(action: { type: string; position: number }) {
  if (!Number.isSafeInteger(action.position)) {
    throw new TypeError(
      `The "${action.type}" action position was not an integer.`,
    );
  }
}

function getHypothetical(
  state: Draft<ReplayState>,
  action: HypotheticalAction,
): Draft<HypotheticalState> | undefined {
  return action.shared
    ? getShared(state, action.type).hypothetical
    : state.ownHypothetical;
}

function setHypothetical(
  state: Draft<ReplayState>,
  action: HypotheticalAction,
  hypothetical: Draft<HypotheticalState> | undefined,
  wentBack = false,
) {
  if (!action.shared) {
    // A move shows the newest move, and a new hypothetical shows its only place. Going back keeps
    // an earlier place that is still there, since a change there goes back to it first.
    state.ownHypothetical = hypothetical;
    state.ownTimelinePosition =
      wentBack && hypothetical !== undefined
        ? getShownPosition(snapshot(hypothetical), state.ownTimelinePosition)
        : undefined;
    return;
  }

  const shared = getShared(state, action.type);
  shared.hypothetical = hypothetical;

  // When the leader starts or ends a hypothetical, we stop looking at the places of the one before.
  // When they go back, a place that we look at can be gone, so we look at the last one that is
  // left.
  if (hypothetical === undefined) {
    shared.hypotheticalPosition = undefined;
    shared.ownHypotheticalPosition = undefined;
  } else if (shared.ownHypotheticalPosition !== undefined) {
    shared.ownHypotheticalPosition = Math.min(
      shared.ownHypotheticalPosition,
      getLastHypotheticalPosition(hypothetical),
    );
  }
}
