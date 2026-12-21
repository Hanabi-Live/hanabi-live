// How a finished game ended, for the turn on which it ended. The classic screen writes this in its
// action log. The New UI has no action log, so it shows it in other places.

import { millisecondsToClockString } from "@hanabi-live/client-core/clockString.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import type {
  ActionGameOver,
  EndCondition,
  GameMetadata,
  PlayerIndex,
} from "@hanabi-live/game";
import { getGameOverDescription, getPlayerName } from "./logText.ts";
import type { State } from "./types/State.ts";

export interface GameEnd {
  /** A few words about how the game ended, such as "Strikeout". */
  readonly summary: string;
  readonly endCondition: EndCondition;

  /**
   * A sentence that explains the summary, such as "Players had three misplayed cards.". It is
   * `undefined` when the summary already says it all.
   */
  readonly description: string | undefined;

  /**
   * Each player's clock when the game ended, in seat order: the time left in a timed game, or the
   * time taken in an untimed one. It is `undefined` when the server did not send the times.
   */
  readonly playerTimesMs: readonly number[] | undefined;

  /** How long the game took, if the server sent it. */
  readonly durationMs: number | undefined;
}

/**
 * Returns how the game ended, when the screen shows the turn on which it ended. In a hypothetical,
 * it is how the hypothetical ended, without times. It is `undefined` on the other turns and in a
 * game that has not ended.
 */
export function getShownGameEnd(state: State): GameEnd | undefined {
  // The game is over from the turn of the "gameOver" action on (see "turnReducer.ts"). A
  // hypothetical is over from the move that ends it on (see "hypotheticalState.ts").
  const onLastTurn =
    state.visibleState !== undefined
    && state.visibleState.turn.currentPlayerIndex === undefined;
  if (!onLastTurn) {
    return undefined;
  }

  const { hypothetical } = state.replay;
  if (hypothetical === undefined) {
    return getGameEnd(state);
  }

  const { gameOver } = hypothetical;
  return gameOver === undefined
    ? undefined
    : toGameEnd(gameOver, state.metadata, [], undefined);
}

/**
 * Returns how a finished game ended, on any turn of its replay. It is `undefined` in a game that
 * has not ended.
 */
export function getGameEnd(state: State): GameEnd | undefined {
  if (!state.finished) {
    return undefined;
  }

  const gameOver = state.replay.actions.findLast(
    (action) => action.type === "gameOver",
  );
  return gameOver === undefined
    ? undefined
    : toGameEnd(gameOver, state.metadata, gameOver.voters, gameOver.timing);
}

/** How a game or a hypothetical ended. A hypothetical has no voters and no times. */
function toGameEnd(
  gameOver: Pick<ActionGameOver, "endCondition" | "playerIndex">,
  metadata: GameMetadata,
  voters: readonly PlayerIndex[],
  timing: ActionGameOver["timing"],
): GameEnd {
  return {
    endCondition: gameOver.endCondition,
    summary: getGameOverSummary(
      gameOver.endCondition,
      gameOver.playerIndex,
      metadata,
    ),
    description: getGameOverDescription(
      gameOver.endCondition,
      gameOver.playerIndex,
      metadata,
      voters,
    ),
    playerTimesMs: timing?.playerTimesMs,
    durationMs: timing?.durationMs,
  };
}

/** A few words about how a game ended, for the heading of its tooltip. */
function getGameOverSummary(
  endCondition: EndCondition,
  playerIndex: PlayerIndex | undefined,
  metadata: GameMetadata,
): string {
  const playerName = getPlayerName(playerIndex, metadata);

  switch (endCondition) {
    case "normal": {
      return "Finished";
    }

    case "strikeout": {
      return "Strikeout";
    }

    case "timeout": {
      return `${playerName} ran out of time`;
    }

    case "terminatedByPlayer": {
      return `Ended by ${playerName}`;
    }

    case "terminatedByVote": {
      return "Ended by a vote";
    }

    case "idleTimeout": {
      return "Idle for too long";
    }

    case "allOrNothingFail": {
      return "All or Nothing failed";
    }

    case "allOrNothingSoftlock": {
      return `${playerName} could not move`;
    }
  }
}

/**
 * The tooltip of the game's result, as HTML: how the game ended, what happened, and how long the
 * game took.
 */
export function getGameEndTooltipHtml(gameEnd: GameEnd): string {
  const lines = [`<strong>${escapeHtml(gameEnd.summary)}</strong>`];
  if (gameEnd.description !== undefined) {
    lines.push(escapeHtml(gameEnd.description));
  }
  if (gameEnd.durationMs !== undefined) {
    lines.push(
      `The game took: <strong>${millisecondsToClockString(gameEnd.durationMs)}</strong>`,
    );
  }
  return lines.join("<br />");
}
