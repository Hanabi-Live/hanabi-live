import type { GameAction, Perspective, PlayerIndex } from "@hanabi-live/game";
import { endsByTermination } from "@hanabi-live/game";
import type { Draft } from "immer";
import { current, isDraft } from "immer";
import type { SharedReplayState } from "../types/SharedReplayState.ts";
import type { State } from "../types/State.ts";

/**
 * The value of a part of the state as it is now, outside of the draft. A reducer that applies
 * several updates at once sees the earlier ones. A value that one of them put in the draft is not a
 * draft, so it is already plain.
 */
export function snapshot<T>(value: Draft<T> | T): T {
  return (isDraft(value) ? current(value as Draft<T>) : value) as T;
}

/** Where we see the game from: our seat, a seat that we shadow, or outside of the seats. */
export function getPerspective(
  state: Pick<State, "playing" | "shadowing">,
): Perspective {
  return state.playing || state.shadowing ? "seat" : "spectator";
}

/**
 * When the game state reducer sets "segment" to a new number, it is a signal to record the current
 * state of the game (for the purposes of replays).
 */
function shouldStoreSegment(
  segment: number | undefined,
  previousSegment: number | undefined,
  action: GameAction,
): segment is number {
  if (segment === undefined) {
    // The game is still doing the initial deal.
    return false;
  }

  // A game over that follows from the last move replaces the segment of that move.
  if (action.type === "gameOver" && !endsByTermination(action.endCondition)) {
    return true;
  }

  // By default, store a new segment whenever the turn reducer changes the segment number.
  return segment !== previousSegment;
}

/** Records the state of the game after an action at its segment, if the action starts a segment. */
export function storeSegment<
  T extends { readonly turn: { readonly segment: number | undefined } },
>(
  // eslint-disable-next-line complete/prefer-readonly-parameter-types
  states: T[],
  nextState: T,
  previousSegment: number | undefined,
  action: GameAction,
): void {
  const { segment } = nextState.turn;
  if (shouldStoreSegment(segment, previousSegment, action)) {
    states[segment] = nextState;
  }
}

/** The names of the players in these seats. The server names players by seat. */
export function playerNamesAt(
  playerNames: readonly string[],
  seats: readonly PlayerIndex[],
): readonly string[] {
  return seats.map((seat) => playerNames[seat] ?? "");
}

/** A shared replay that the leader shows no hypothetical in. */
export function newSharedReplayState(
  fields: Omit<
    SharedReplayState,
    | "restartDeclined"
    | "hypothetical"
    | "hypotheticalPosition"
    | "ownHypotheticalPosition"
  >,
  restartDeclined: readonly string[] = [],
): SharedReplayState {
  return {
    ...fields,
    restartDeclined,
    hypothetical: undefined,
    hypotheticalPosition: undefined,
    ownHypotheticalPosition: undefined,
  };
}
