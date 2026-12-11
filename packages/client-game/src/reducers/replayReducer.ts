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
} from "../hypotheticalTimeline.ts";
import type { ReplayState } from "../types/ReplayState.ts";
import type { ReplayAction } from "../types/actions.ts";
import { snapshot } from "./stateReducerHelpers.ts";

export const replayReducer = produce(replayReducerFunction, {} as ReplayState);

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

    if (!Number.isSafeInteger(action.segment)) {
      throw new TypeError(
        `The "${action.type}" action segment was not an integer.`,
      );
    }
    if (action.segment < 0) {
      throw new Error(`The "${action.type}" action segment was less than 0.`);
    }
    state.segment = action.segment;
    return;
  }

  // A follower can have no turn of its own, which has happened right after a game ended (for an
  // unknown reason). The leader's turn then becomes the follower's turn, so the screen follows the
  // leader again.
  if (action.type === "replaySharedSegment") {
    assertDefined(
      state.shared,
      `A "${action.type}" action was dispatched, but we are not in a shared replay.`,
    );

    if (!Number.isSafeInteger(action.segment)) {
      throw new TypeError(
        `The "${action.type}" action segment was not an integer.`,
      );
    }

    if (action.segment < 0) {
      throw new Error(`The "${action.type}" action segment was less than 0.`);
    }

    state.shared.segment = action.segment;

    if (state.shared.useSharedSegments || state.segment === undefined) {
      state.segment = action.segment;
    }
    return;
  }

  // Who declines to play again does not depend on our turn. (A player can have no turn of their own
  // in a shared replay; see above.)
  if (action.type === "restartDeclined") {
    assertDefined(
      state.shared,
      `A "${action.type}" action was dispatched, but we are not in a shared replay.`,
    );

    state.shared.restartDeclined = castDraft(action.restartDeclined);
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
      if (!Number.isSafeInteger(action.segment)) {
        throw new TypeError(
          `The "${action.type}" action segment was not an integer.`,
        );
      }
      if (action.segment < 0) {
        throw new Error(`The "${action.type}" action segment was less than 0.`);
      }
      state.segment = action.segment;

      // We look at a turn of the game now, not at the leader's hypothetical.
      if (state.shared !== undefined) {
        state.shared.ownHypotheticalPosition = undefined;
      }

      break;
    }

    case "replayUseSharedSegments": {
      assertDefined(
        state.shared,
        `A "${action.type}" action was dispatched, but we are not in a shared replay.`,
      );

      // The leader always shows the shared turns.
      if (state.shared.amLeader && !action.useSharedSegments) {
        break;
      }

      state.shared.useSharedSegments = action.useSharedSegments;

      // We follow the leader again, or we leave their hypothetical to look at the game's turns.
      state.shared.ownHypotheticalPosition = undefined;

      // If we are the replay leader and we are re-enabling shared segments, we also want to update
      // the shared segment to our current segment.
      if (state.shared.amLeader && state.shared.useSharedSegments) {
        state.shared.segment = segment;
      }

      // A follower who follows the leader again leaves their own hypothetical, so that they see
      // what the leader shows. Only the leader's hypothetical involves the server.
      if (!state.shared.amLeader && state.shared.useSharedSegments) {
        state.ownHypothetical = undefined;
      }

      break;
    }

    case "replayHypotheticalPosition": {
      assertDefined(
        state.shared,
        `A "${action.type}" action was dispatched, but we are not in a shared replay.`,
      );
      const { hypothetical } = state.shared;
      assertDefined(
        hypothetical,
        `A "${action.type}" action was dispatched, but the leader is not in a hypothetical.`,
      );

      if (!Number.isSafeInteger(action.position)) {
        throw new TypeError(
          `The "${action.type}" action position was not an integer.`,
        );
      }

      state.shared.useSharedSegments = false;
      state.shared.ownHypotheticalPosition = clamp(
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

      if (!Number.isSafeInteger(action.position)) {
        throw new TypeError(
          `The "${action.type}" action position was not an integer.`,
        );
      }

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
      assertDefined(
        state.shared,
        `A "${action.type}" action was dispatched, but we are not in a shared replay.`,
      );

      const changed = state.shared.leader !== action.username;
      state.shared.leader = action.username;
      state.shared.amLeader = action.username === metadata.ourUsername;

      // A new leader shows the newest move of the hypothetical, where they can make moves. They
      // follow the hypothetical's timeline again, so that they show what the others see. Thus, they
      // leave the turn that they looked at and their own hypothetical, as a follower does who
      // follows the leader again.
      if (changed && state.shared.hypothetical !== undefined) {
        state.shared.hypotheticalPosition = undefined;
        if (state.shared.amLeader) {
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
      if (getHypothetical(state, action.shared) !== undefined) {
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
      setHypothetical(state, action.shared, castDraft(hypothetical));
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
        getHypothetical(state, action.shared),
        `A "${action.type}" action was dispatched with an undefined hypothetical state.`,
      );

      setHypothetical(state, action.shared, undefined);
      break;
    }

    case "hypotheticalBack":
    case "hypotheticalShowDrawnCards":
    case "hypotheticalActions": {
      const hypotheticalDraft = getHypothetical(state, action.shared);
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
        action.shared,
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
  state.hypothetical =
    getOwnHypotheticalShown(state) ?? getSharedHypotheticalShown(state);
}

/**
 * Our own hypothetical, as we see it: at the place on its timeline that we show, or at its newest
 * move.
 */
function getOwnHypotheticalShown(
  state: Draft<ReplayState>,
): Draft<HypotheticalState> | undefined {
  const { ownHypothetical, ownTimelinePosition } = state;
  return ownHypothetical === undefined || ownTimelinePosition === undefined
    ? ownHypothetical
    : castDraft(
        getHypotheticalAt(ownHypothetical, state.states, ownTimelinePosition),
      );
}

/**
 * The leader's hypothetical, as we see it. We see it at the place on its timeline that the leader
 * shows while we follow them, and at our own place while we look at it on our own. We do not see it
 * while we look at the game's turns.
 */
function getSharedHypotheticalShown(
  state: Draft<ReplayState>,
): Draft<HypotheticalState> | undefined {
  const { shared } = state;
  if (shared?.hypothetical === undefined) {
    return undefined;
  }

  const position = shared.useSharedSegments
    ? shared.hypotheticalPosition
    : shared.ownHypotheticalPosition;
  if (position === undefined) {
    return shared.useSharedSegments ? shared.hypothetical : undefined;
  }

  return castDraft(
    getHypotheticalAt(shared.hypothetical, state.states, position),
  );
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

function getHypothetical(
  state: Draft<ReplayState>,
  shared: boolean,
): Draft<HypotheticalState> | undefined {
  if (!shared) {
    return state.ownHypothetical;
  }

  assertDefined(
    state.shared,
    "A shared hypothetical action was dispatched, but we are not in a shared replay.",
  );
  return state.shared.hypothetical;
}

function setHypothetical(
  state: Draft<ReplayState>,
  shared: boolean,
  hypothetical: Draft<HypotheticalState> | undefined,
  wentBack = false,
) {
  if (!shared) {
    // A move shows the newest move, and a new hypothetical shows its only place. Going back keeps
    // an earlier place that is still there, since a change there goes back to it first.
    state.ownHypothetical = hypothetical;
    state.ownTimelinePosition =
      wentBack && hypothetical !== undefined
        ? getShownPosition(snapshot(hypothetical), state.ownTimelinePosition)
        : undefined;
    return;
  }

  assertDefined(
    state.shared,
    "A shared hypothetical action was dispatched, but we are not in a shared replay.",
  );
  state.shared.hypothetical = hypothetical;

  // When the leader starts or ends a hypothetical, we stop looking at the places of the one before.
  // When they go back, a place that we look at can be gone, so we look at the last one that is
  // left.
  if (hypothetical === undefined) {
    state.shared.hypotheticalPosition = undefined;
    state.shared.ownHypotheticalPosition = undefined;
  } else if (state.shared.ownHypotheticalPosition !== undefined) {
    state.shared.ownHypotheticalPosition = Math.min(
      state.shared.ownHypotheticalPosition,
      getLastHypotheticalPosition(hypothetical),
    );
  }
}
