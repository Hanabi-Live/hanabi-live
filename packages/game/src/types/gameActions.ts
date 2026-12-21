import type { z } from "zod";
import type {
  gameEventSchema,
  hypotheticalEventSchema,
} from "../generated/protocol.ts";
import type { HiddenClue, MsgClue } from "./HiddenClue.ts";

/**
 * An in-game action that can mutate a game state. This includes the 3 in-game actions of cluing,
 * playing, and discarding, but also includes things like drawing cards. (An action such as playing
 * a card will not automatically draw a card for the player.)
 */
export type GameAction =
  | ActionClue
  | ActionDiscard
  | ActionDraw
  | ActionGameOver
  | ActionMisplay
  | ActionPlay
  | ActionTurn;

// ------------
// Game actions
// ------------

// The server sends these events, so their types come from its wire contracts. Unknown suits and
// ranks are absent: the card is hidden from the recipient, or the variant does not reveal it.

type GameEvent = z.output<typeof gameEventSchema>;

/** A move in a hypothetical, as the server relays it. */
export type HypotheticalWireEvent = z.output<typeof hypotheticalEventSchema>;

type Event<Type extends GameEvent["type"]> = Readonly<
  Extract<GameEvent, { type: Type }>
>;

export type ActionDiscard = Event<"discard">;
export type ActionDraw = Event<"draw">;

/**
 * `playerIndex` is undefined when no player caused the end of the game. `voters` holds the players
 * who voted to terminate the game. It is empty when no vote ended the game, and in a replay,
 * because the server does not store who voted to kill the game in the database.
 */
export type ActionGameOver = Event<"gameOver">;

export type ActionPlay = Event<"play">;

/** A play that fails, which discards the card and adds a strike. */
export type ActionMisplay = Event<"misplay">;

/** `currentPlayerIndex` is absent once the game has ended. */
export type ActionTurn = Event<"turn">;

/**
 * A clue's giver, receiver, and the card orders that it touched. Where the server omits a clue that
 * the recipient may not see, the game state keeps a `HiddenClue` with the type that the server
 * sent.
 */
export type ActionClue = Readonly<
  Omit<Extract<HypotheticalWireEvent, { type: "clue" }>, "clue">
> & {
  readonly clue: MsgClue | HiddenClue;
};

/** Whether the action is one of the 3 main actions: a clue, a discard, or a play (or misplay). */
export function isMainAction(
  action: GameAction,
): action is ActionClue | ActionDiscard | ActionMisplay | ActionPlay {
  return action.type === "clue" || isCardAction(action);
}

/** Whether the action moves a card out of a hand: a play, a misplay, or a discard. */
export function isCardAction(
  action: GameAction,
): action is ActionDiscard | ActionMisplay | ActionPlay {
  return (
    action.type === "play"
    || action.type === "discard"
    || action.type === "misplay"
  );
}
