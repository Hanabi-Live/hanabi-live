import type { CardOrder } from "../types/CardOrder.ts";
import type { EndCondition } from "../types/EndCondition.ts";
import type {
  ActionClue,
  ActionDiscard,
  ActionMisplay,
  ActionPlay,
} from "../types/gameActions.ts";
import type { Perspective } from "../types/Perspective.ts";
import type { PlayerIndex } from "../types/PlayerIndex.ts";

/**
 * A line of the action log. The game records what happened and the facts that the line needs, and
 * the client writes its words.
 */
export type LogEntry =
  | LogEntryClue
  | LogEntryPlay
  | LogEntryDiscard
  | LogEntryGoesFirst
  | LogEntryGameOver
  | LogEntryPlayerTime
  | LogEntryGameDuration;

interface LogEntryBase {
  /** The turn that the line belongs to, from 1. */
  readonly turn: number;
}

export interface LogEntryClue extends LogEntryBase {
  readonly type: "clue";
  readonly action: ActionClue;

  /** The hand that received the clue, as it was then. */
  readonly targetHand: readonly CardOrder[];
  readonly perspective: Perspective;
}

/** A card that a player played or failed to play. */
export interface LogEntryPlay extends LogEntryBase {
  readonly type: "play";
  readonly action: ActionPlay | ActionMisplay;

  /** The slot of the card (1 is the newest card), or `undefined` for a card from the deck. */
  readonly slot: number | undefined;

  /** Whether a clue touched the card. */
  readonly touched: boolean;
  readonly perspective: Perspective;
}

export interface LogEntryDiscard extends LogEntryBase {
  readonly type: "discard";
  readonly action: ActionDiscard;

  /** The slot of the card (1 is the newest card), or `undefined` for a card from the deck. */
  readonly slot: number | undefined;

  /** Whether a clue touched the card. */
  readonly touched: boolean;

  /** Whether the card was the last copy that the team still needed. */
  readonly critical: boolean;
  readonly perspective: Perspective;
}

/** The initial deal finished, so the first player starts. */
export interface LogEntryGoesFirst extends LogEntryBase {
  readonly type: "goesFirst";
  readonly playerIndex: PlayerIndex | undefined;
}

export interface LogEntryGameOver extends LogEntryBase {
  readonly type: "gameOver";
  readonly endCondition: EndCondition;
  readonly playerIndex: PlayerIndex | undefined;
  readonly score: number;
  readonly voters: readonly PlayerIndex[];
}

/** How long a player took, or how much time they had left in a timed game. */
export interface LogEntryPlayerTime extends LogEntryBase {
  readonly type: "playerTime";
  readonly playerIndex: PlayerIndex;
  readonly milliseconds: number;
}

export interface LogEntryGameDuration extends LogEntryBase {
  readonly type: "gameDuration";
  readonly milliseconds: number;
}
