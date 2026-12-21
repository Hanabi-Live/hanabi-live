// What the viewer can do on the redesigned game screen now.

import type { CardOrder, PlayerIndex, Variant } from "@hanabi-live/game";
import { getClueCost, isDiscardAllowed } from "@hanabi-live/game";
import { canPlayLastDeckCard } from "../bottomDeckPlay.ts";
import { movesInHypothetical } from "../controlsHypothetical.ts";
import {
  canMoveOwnCards,
  getActionState,
  isOurTurnInOngoingGame,
} from "../isOurTurn.ts";
import type { ClientAction } from "../types/ClientAction.ts";
import type { State } from "../types/State.ts";

export interface ViewerActions {
  /** Whether a replay shows, such as the in-game replay. */
  readonly inReplay: boolean;
  /** The player whose moves the viewer makes. */
  readonly actingPlayerIndex: PlayerIndex | undefined;
  /** Whether the viewer can move now, in the game or in a hypothetical. */
  readonly ourTurn: boolean;
  /** The move that waits for the server, if any. */
  readonly sendingMove: ClientAction | undefined;
  readonly pausedBy: string | undefined;
  readonly paused: boolean;
  readonly canSendMove: boolean;
  readonly canMoveCards: boolean;
  /** Whether a card that the player moves is queued for their turn. */
  readonly queueingMove: boolean;
  readonly movableCards: ReadonlySet<CardOrder>;
  readonly canDiscard: boolean;
  /** Whether there are enough clue tokens for a clue. */
  readonly clueAvailable: boolean;
  /** Whether the viewer could clue if there were enough clue tokens. */
  readonly couldClue: boolean;
  readonly canClue: boolean;
  /** Whether the viewer can play the last card of the deck. */
  readonly deckPlayable: boolean;
}

export function getViewerActions(
  state: State,
  variant: Variant,
  settings: { readonly preplay: boolean; readonly speedrunFeatures: boolean },
  {
    editingCards,
    reconnecting,
    sentMove,
  }: {
    readonly editingCards: boolean;
    readonly reconnecting: boolean;
    readonly sentMove:
      { readonly move: ClientAction; readonly turnNum: number } | undefined;
  },
): ViewerActions {
  const inReplay = state.replay.segment !== undefined;
  const hypo = state.replay.hypothetical;
  const { ongoingGame, metadata } = state;
  // In a hypothetical that the viewer controls, they make every player's moves in turn.
  const controlsHypo = movesInHypothetical(state);
  const actionState = getActionState(state);
  const actingPlayerIndex =
    hypo === undefined
      ? metadata.ourPlayerIndex
      : actionState.turn.currentPlayerIndex;
  const ourTurn =
    hypo === undefined
      ? isOurTurnInOngoingGame(state) && !inReplay
      : controlsHypo && actingPlayerIndex !== undefined;
  // The move that the player sent on this turn, while it waits for the server. Until it arrives,
  // the player cannot make another move.
  const sendingMove =
    hypo === undefined && sentMove?.turnNum === ongoingGame.turn.turnNum
      ? sentMove.move
      : undefined;
  const pausedBy =
    state.pause.pausingPlayerIndex === undefined
      ? undefined
      : metadata.playerNames[state.pause.pausingPlayerIndex];
  // A hypothetical goes on while the game is paused.
  const paused = hypo === undefined && pausedBy !== undefined;
  // Whether a move can go to the server now.
  const canSendMove = !paused && sendingMove === undefined && !reconnecting;
  // A queued move must be canceled before another card moves. In the in-game replay, the player can
  // still play or discard a card from their hand, as on the classic screen. The move ends the
  // replay.
  const canMoveCards =
    hypo === undefined
      ? canSendMove && canMoveOwnCards(state, settings)
      : ourTurn && !editingCards;
  // On another player's turn, a card that the player moves is queued (a "premove").
  const queueingMove =
    hypo === undefined
    && ongoingGame.turn.currentPlayerIndex !== metadata.ourPlayerIndex;
  // The cards that can move: those in the acting player's hand now. A replay shows cards that have
  // since left the hand.
  const movableCards = new Set(
    actingPlayerIndex === undefined ? [] : actionState.hands[actingPlayerIndex],
  );
  const canDiscard = isDiscardAllowed(actionState.clueTokens, variant);
  const clueAvailable = actionState.clueTokens >= getClueCost(variant);
  // At 0 clues, the clue buttons still show, crossed out, so that the viewer sees that they cannot
  // clue.
  const couldClue = ourTurn && !editingCards && canSendMove;
  const canClue = couldClue && clueAvailable;
  // With the "Bottom-Deck Blind Plays" option, the player whose turn it is can play the last card
  // of the deck instead of drawing it.
  const deckPlayable =
    ourTurn
    && !editingCards
    && canSendMove
    && canPlayLastDeckCard(state, variant);

  return {
    inReplay,
    actingPlayerIndex,
    ourTurn,
    sendingMove,
    pausedBy,
    paused,
    canSendMove,
    canMoveCards,
    queueingMove,
    movableCards,
    canDiscard,
    clueAvailable,
    couldClue,
    canClue,
    deckPlayable,
  };
}
