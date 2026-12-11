import type {
  ActionClue,
  ActionDiscard,
  ActionDraw,
  ActionMisplay,
  ActionPlay,
  ActionTurn,
  CardIdentity,
  GameMetadata,
  GameOver,
  GameState,
  hypotheticalEventSchema,
  HypotheticalWireEvent,
  PlayerIndex,
} from "@hanabi-live/game";
import {
  cardCountsReducer,
  eventClueToClue,
  gameReducer,
  getGameOver,
  getTotalCardsInDeck,
  getVariantByRecipe,
  isCardPotentiallyNextOnPlayStack,
  recalculateDeductions,
} from "@hanabi-live/game";
import { newArray } from "complete-common";
import type { Draft } from "immer";
import { castDraft, produce } from "immer";
import type { z } from "zod";
import { getNumCardOrders } from "./cardOrders.ts";
import type { State } from "./types/State.ts";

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
   * The identity that each card is shown as, indexed by card order, with an entry for every order.
   * The entry is undefined for a card that is shown as itself. A card whose identity has an
   * undefined suit and rank is shown as blank.
   */
  readonly morphedIdentities: ReadonlyArray<CardIdentity | undefined>;

  /**
   * The identities of the deck's cards as the replay knows them, indexed by card order. A morphed
   * card counts as the card that it is shown as instead of as this card.
   */
  readonly cardIdentities: readonly CardIdentity[];

  readonly startingPlayerIndex: PlayerIndex | undefined;

  /** Whether empathy has been deduced from cards shown as other identities. */
  readonly deducedFromShownIdentities: boolean;

  /** How the hypothetical ended, if it did. */
  readonly gameOver: GameOver | undefined;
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
  cardIdentities: readonly CardIdentity[],
): HypotheticalState {
  let state: HypotheticalState = {
    ongoing,
    states: [ongoing],
    showDrawnCards,
    drawnCardsInHypothetical: [],
    morphedIdentities: newArray(
      getNumCardOrders(getVariantByRecipe(metadata.options.variantRecipe)),
      undefined,
    ),
    cardIdentities,
    startingPlayerIndex: ongoing.turn.currentPlayerIndex,
    deducedFromShownIdentities: false,
    gameOver: undefined,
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
  const oldMetadata = getHypotheticalMetadata(state, metadata);
  const produced = produceHypotheticalState(state, action, oldMetadata);
  const newMetadata = getHypotheticalMetadata(produced, metadata);
  const newState = haveSameCardCounts(oldMetadata, newMetadata)
    ? produced
    : withCardCounts(produced, newMetadata);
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
    newMetadata,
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

/**
 * The game's metadata for the hypothetical's deck, in which each morphed card counts as the card
 * that it is shown as. A card whose identity we do not know, such as in a spoiler-free replay, only
 * adds the copy that it is shown as. A card shown as blank does not change the deck.
 */
function getHypotheticalMetadata(
  state: Pick<HypotheticalState, "cardIdentities" | "morphedIdentities">,
  metadata: GameMetadata,
): GameMetadata {
  const variant = getVariantByRecipe(metadata.options.variantRecipe);
  const numDeckCards = getTotalCardsInDeck(variant);
  let cardCounts: number[][] | undefined;
  for (const [order, morph] of state.morphedIdentities.entries()) {
    if (
      order >= numDeckCards
      || morph?.suitIndex === undefined
      || morph.rank === undefined
    ) {
      continue;
    }

    cardCounts ??= metadata.cardCounts.map((counts) => [...counts]);
    const original = state.cardIdentities[order];
    if (original?.suitIndex !== undefined && original.rank !== undefined) {
      const originalCounts = cardCounts[original.suitIndex];
      if (originalCounts !== undefined) {
        originalCounts[original.rank] = Math.max(
          (originalCounts[original.rank] ?? 0) - 1,
          0,
        );
      }
    }
    const morphCounts = cardCounts[morph.suitIndex];
    if (morphCounts !== undefined) {
      morphCounts[morph.rank] = (morphCounts[morph.rank] ?? 0) + 1;
    }
  }

  return cardCounts === undefined
    ? metadata
    : {
        ...metadata,
        cardCounts,
      };
}

/**
 * The game's metadata for the state that the screen shows. In a hypothetical, its morphed cards
 * change the cards of the deck. A hypothetical that hides the drawn cards shows the hand of the
 * player who started it only as the clues show it, so the deck is seen from that player's seat.
 * Otherwise, the deck would give away the cards of that hand.
 */
export function getVisibleMetadata(
  state: Pick<State, "metadata" | "replay" | "visibleState">,
): GameMetadata {
  const { hypothetical } = state.replay;
  if (
    hypothetical === undefined
    || state.visibleState !== hypothetical.ongoing
  ) {
    return state.metadata;
  }

  const metadata = getHypotheticalMetadata(hypothetical, state.metadata);
  return hypothetical.showDrawnCards
    || hypothetical.startingPlayerIndex === undefined
    ? metadata
    : {
        ...metadata,
        ourPlayerIndex: hypothetical.startingPlayerIndex,
      };
}

function haveSameCardCounts(a: GameMetadata, b: GameMetadata): boolean {
  return (
    a.cardCounts === b.cardCounts
    || JSON.stringify(a.cardCounts) === JSON.stringify(b.cardCounts)
  );
}

/**
 * A morph changes the cards of the deck, so what depends on their copies, such as the critical
 * cards and the max score, changes with it. The saved states change too, so that "back" restores a
 * state with the same cards.
 */
function withCardCounts(
  state: HypotheticalState,
  metadata: GameMetadata,
): HypotheticalState {
  const states = state.states.map((gameState) =>
    cardCountsReducer(gameState, "hypothetical", metadata),
  );
  const ongoingIndex = state.states.indexOf(state.ongoing);

  return {
    ...state,
    states,
    ongoing:
      states[ongoingIndex]
      ?? cardCountsReducer(state.ongoing, "hypothetical", metadata),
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
      // Only the last state can be one in which the hypothetical ended.
      state.gameOver = undefined;
      const lastState = state.states.at(-1);
      if (lastState !== undefined) {
        state.ongoing = lastState;
      }
      return;
    }

    case "showDrawnCards": {
      state.showDrawnCards = action.showDrawnCards;
      for (const order of state.drawnCardsInHypothetical) {
        state.morphedIdentities[order] = action.showDrawnCards
          ? undefined
          : {
              rank: undefined,
              suitIndex: undefined,
            };
      }
      return;
    }

    case "morph": {
      // A persisted shared replay action can name a card order that does not exist.
      if (action.order >= state.morphedIdentities.length) {
        return;
      }
      state.morphedIdentities[action.order] = {
        suitIndex: action.identity.suitIndex,
        rank: action.identity.rank,
      };
      return;
    }

    case "unmorph": {
      if (action.order >= state.morphedIdentities.length) {
        return;
      }
      state.morphedIdentities[action.order] = undefined;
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

  const gameOver = getHypotheticalGameOver(state, newState, metadata);
  const over = gameOver !== undefined;
  if (over) {
    state.ongoing.turn.currentPlayerIndex = undefined;
    state.gameOver = gameOver;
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
 * How a real game would end in this state, if it would. Cards shown as other identities are played
 * as those identities, and a hidden card or a stack pretending to be played up could be anything.
 */
function getHypotheticalGameOver(
  state: Draft<HypotheticalState>,
  gameState: GameState,
  metadata: GameMetadata,
): GameOver | undefined {
  const variant = getVariantByRecipe(metadata.options.variantRecipe);
  const stackBaseOrder = getTotalCardsInDeck(variant);
  const isStackBaseMorphed = variant.suits.some(
    (_suit, suitIndex) =>
      state.morphedIdentities[stackBaseOrder + suitIndex] !== undefined,
  );

  if (isStackBaseMorphed) {
    return getGameOver(gameState, metadata, () => true);
  }

  return getGameOver(gameState, metadata, (card) => {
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
