import type {
  ActionClue,
  ActionDiscard,
  ActionDraw,
  ActionMisplay,
  ActionPlay,
  ActionTurn,
  CardIdentity,
  GameMetadata,
  GameState,
  hypotheticalEventSchema,
  HypotheticalWireEvent,
  PlayerIndex,
} from "@hanabi-live/game";
import {
  eventClueToClue,
  gameReducer,
  getTotalCardsInDeck,
  getVariantByRecipe,
  isCardPotentiallyNextOnPlayStack,
  isGameOver,
  recalculateDeductions,
} from "@hanabi-live/game";
import type { Draft } from "immer";
import { castDraft, produce } from "immer";
import type { z } from "zod";

export interface HypotheticalState {
  readonly ongoing: GameState;

  /**
   * This will have 1 element if we have entered a hypothetical but not made any moves yet, 2
   * elements if we have made 1 move, etc.
   */
  readonly states: readonly GameState[];

  readonly showDrawnCards: boolean;
  readonly drawnCardsInHypothetical: readonly number[];

  /**
   * A sparse array indexed by card order.
   *
   * If a card is in this array, it is being shown with an alternate identity. If the alternate
   * identity is undefined/undefined, it is shown as blank.
   */
  readonly morphedIdentities: ReadonlyArray<CardIdentity | undefined>;

  readonly startingPlayerIndex: PlayerIndex | undefined;

  /** Whether empathy has been deduced from cards shown as other identities. */
  readonly deducedFromShownIdentities: boolean;
}

/** Shows a card as another identity, or as blank when its suit and rank are absent. */
type ActionHypotheticalMorph = Readonly<
  Extract<HypotheticalWireEvent, { type: "morph" }>
>;

/** Shows a morphed card as its original identity again. */
type ActionHypotheticalUnmorph = Readonly<
  Extract<HypotheticalWireEvent, { type: "unmorph" }>
>;

/** A game action that a hypothetical move can produce. */
export type HypotheticalGameAction =
  | ActionClue
  | ActionDiscard
  | ActionDraw
  | ActionMisplay
  | ActionPlay
  | ActionTurn;

/** An action that a hypothetical can contain: a move's game actions, or a changed identity. */
export type ActionIncludingHypothetical =
  HypotheticalGameAction | ActionHypotheticalMorph | ActionHypotheticalUnmorph;

export type HypotheticalStateAction =
  | ActionIncludingHypothetical
  | { readonly type: "back" }
  | { readonly type: "showDrawnCards"; readonly showDrawnCards: boolean };

/**
 * Returns the actions of a hypothetical without the moves of its last turn, which is what going
 * back removes. Changed identities stay, because going back keeps them. The server does the same to
 * the shared hypothetical (`undo_hypothetical_turn`).
 */
export function undoHypotheticalTurn(
  actions: readonly ActionIncludingHypothetical[],
): readonly ActionIncludingHypothetical[] {
  // The turns of the hypothetical, from the newest one.
  const turns: number[] = [];
  for (let i = actions.length - 1; i >= 0 && turns.length < 2; i--) {
    if (actions[i]?.type === "turn") {
      turns.push(i);
    }
  }
  const [lastTurn, turnBefore] = turns;
  if (lastTurn === undefined) {
    return actions;
  }

  const start = turnBefore === undefined ? 0 : turnBefore + 1;
  return actions.filter(
    (action, i) =>
      i < start
      || i > lastTurn
      || action.type === "morph"
      || action.type === "unmorph",
  );
}

/** Starts from the game state selected by the caller, then applies any initial actions in order. */
export function initializeHypotheticalState(
  ongoing: GameState,
  showDrawnCards: boolean,
  actions: readonly ActionIncludingHypothetical[],
  metadata: GameMetadata,
): HypotheticalState {
  let state: HypotheticalState = {
    ongoing,
    states: [ongoing],
    showDrawnCards,
    drawnCardsInHypothetical: [],
    morphedIdentities: [],
    startingPlayerIndex: ongoing.turn.currentPlayerIndex,
    deducedFromShownIdentities: false,
  };

  for (const action of actions) {
    state = hypotheticalStateReducer(state, action, metadata);
  }

  return state;
}

/** Applies a hypothetical action, restores a saved state, or toggles drawn card identities. */
export function hypotheticalStateReducer(
  state: HypotheticalState,
  action: HypotheticalStateAction,
  metadata: GameMetadata,
): HypotheticalState {
  const newState = produceHypotheticalState(state, action, metadata);
  // The array is sparse, so reading a card without an entry gives undefined.
  const shownIdentities: ReadonlyArray<CardIdentity | undefined> =
    newState.morphedIdentities;

  // Empathy should match the identities that cards in hands are shown as. Once it has been deduced
  // from them, changing them or restoring an earlier state needs a recalculation as well.
  const { ongoing } = newState;
  const showsOtherIdentities = shownIdentities.some(
    (identity, order) =>
      identity !== undefined
      && typeof ongoing.deck[order]?.location === "number",
  );
  const shownIdentitiesChanged =
    action.type === "morph"
    || action.type === "unmorph"
    || action.type === "back"
    // Showing or hiding the drawn cards removes or replaces their morphs.
    || action.type === "showDrawnCards";
  if (
    !showsOtherIdentities
    && !(shownIdentitiesChanged && newState.deducedFromShownIdentities)
  ) {
    return newState;
  }

  const deck = recalculateDeductions(
    ongoing.deck,
    ongoing.hands,
    shownIdentities,
    metadata,
  );
  if (deck === ongoing.deck && newState.deducedFromShownIdentities) {
    return newState;
  }

  return {
    ...newState,
    ongoing:
      deck === ongoing.deck
        ? ongoing
        : {
            ...ongoing,
            deck,
          },
    deducedFromShownIdentities: true,
  };
}

const produceHypotheticalState = produce(hypotheticalStateReducerFunction);

function hypotheticalStateReducerFunction(
  state: Draft<HypotheticalState>,
  action: HypotheticalStateAction,
  metadata: GameMetadata,
) {
  switch (action.type) {
    case "back": {
      // The server also sends a Back that has no move to undo, such as a second one that the leader
      // sent before the first came back. The starting state stays.
      if (state.states.length <= 1) {
        return;
      }
      state.states.pop();
      const lastState = state.states.at(-1);
      if (lastState !== undefined) {
        state.ongoing = lastState;
      }
      return;
    }

    case "showDrawnCards": {
      state.showDrawnCards = action.showDrawnCards;
      if (action.showDrawnCards) {
        state.morphedIdentities = castDraft(
          withoutMorphs(
            state.morphedIdentities,
            state.drawnCardsInHypothetical,
          ),
        );
      } else {
        for (const order of state.drawnCardsInHypothetical) {
          state.morphedIdentities[order] = {
            rank: undefined,
            suitIndex: undefined,
          };
        }
      }
      return;
    }

    case "morph": {
      state.morphedIdentities[action.order] = {
        suitIndex: action.identity.suitIndex,
        rank: action.identity.rank,
      };
      return;
    }

    case "unmorph": {
      state.morphedIdentities = castDraft(
        withoutMorphs(state.morphedIdentities, [action.order]),
      );
      return;
    }

    default: {
      break;
    }
  }

  // Ignore invalid draws from persisted shared replay actions.
  if (
    action.type === "draw"
    && (!Number.isSafeInteger(action.playerIndex)
      || action.playerIndex < 0
      || action.playerIndex >= state.ongoing.hands.length
      || action.order !== state.ongoing.deck.length
      || state.ongoing.cardsRemainingInTheDeck <= 0)
  ) {
    return;
  }

  // The hypothetical is over, so persisted replay actions cannot continue it.
  if (state.ongoing.turn.currentPlayerIndex === undefined) {
    return;
  }

  // Validate persisted replay actions, which bypass the local action planner. A card outside the
  // acting player's hand would end up in two collections, or does not exist yet.
  if (
    action.type === "play"
    || action.type === "discard"
    || action.type === "misplay"
  ) {
    if (
      state.ongoing.hands[action.playerIndex]?.includes(action.order) !== true
    ) {
      return;
    }
  } else if (action.type === "draw") {
    // Store every draw to be able to show/hide the cards in the future.
    state.drawnCardsInHypothetical.push(action.order);
    if (!state.showDrawnCards) {
      state.morphedIdentities[action.order] = {
        suitIndex: undefined,
        rank: undefined,
      };
    }
  }

  const oldSegment = state.ongoing.turn.segment;
  const newState = gameReducer(state.ongoing, action, "hypothetical", metadata);
  state.ongoing = castDraft(newState);

  const over = isHypotheticalOver(state, newState, metadata);
  if (over) {
    state.ongoing.turn.currentPlayerIndex = undefined;
  }

  if (oldSegment !== newState.turn.segment) {
    // Save the new segment in case we want to go backwards.
    state.states.push(castDraft(newState));
  } else if (over && oldSegment !== undefined) {
    // With cards left in the deck, the draw after a move ends its segment. No draw follows the move
    // that ends the hypothetical, so the segment ends here.
    state.ongoing.turn.segment = oldSegment + 1;
    state.states.push(state.ongoing);
  }
}

/**
 * Returns the sparse array of shown identities without the entries of `orders`. Immer turns
 * `delete` on an array into an `undefined` entry, which a reader that lists the entries would show
 * as an unknown card, so this builds a new array.
 */
function withoutMorphs(
  morphedIdentities: ReadonlyArray<CardIdentity | undefined>,
  orders: readonly number[],
): readonly CardIdentity[] {
  const result: CardIdentity[] = [];
  for (const [order, identity] of morphedIdentities.entries()) {
    if (identity !== undefined && !orders.includes(order)) {
      result[order] = identity;
    }
  }
  return result;
}

/**
 * Whether a real game would end in this state. Cards shown as other identities are played as those
 * identities, and a hidden card or a stack pretending to be played up could be anything.
 */
function isHypotheticalOver(
  state: Draft<HypotheticalState>,
  gameState: GameState,
  metadata: GameMetadata,
): boolean {
  const variant = getVariantByRecipe(metadata.options.variantRecipe);
  const stackBaseOrder = getTotalCardsInDeck(variant);
  const isStackBaseMorphed = variant.suits.some(
    (_suit, suitIndex) =>
      state.morphedIdentities[stackBaseOrder + suitIndex] !== undefined,
  );

  if (isStackBaseMorphed) {
    return isGameOver(gameState, metadata, () => true);
  }

  return isGameOver(gameState, metadata, (card) => {
    const morphedIdentity = state.morphedIdentities[card.order];
    let shownCard = card;
    if (morphedIdentity !== undefined) {
      const { suitIndex, rank } = morphedIdentity;
      if (suitIndex === undefined || rank === undefined) {
        return true;
      }
      shownCard = {
        ...card,
        possibleCards: [[suitIndex, rank]],
      };
    }

    return isCardPotentiallyNextOnPlayStack(
      shownCard,
      gameState.deck,
      gameState.playStacks,
      gameState.playStackDirections,
      gameState.playStackStarts,
      variant,
    );
  });
}

/** Converts a hypothetical event into the action that the game state applies. */
export function toHypotheticalAction(
  event: z.output<typeof hypotheticalEventSchema>,
): ActionIncludingHypothetical {
  if (event.type !== "clue") {
    return event;
  }
  const { clue, ...rest } = event;
  return {
    ...rest,
    clue: eventClueToClue(clue),
  };
}
