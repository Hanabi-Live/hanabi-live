import type {
  CardIdentity,
  CardOrder,
  CardState,
  CardStatus,
} from "@hanabi-live/game";
import { getTotalCardsInDeck } from "@hanabi-live/game";
import { eRange } from "complete-common";
import { getCardIdentityToShow } from "../../../cardPresentation.ts";
import { gameStateSource } from "../../../gameStateSource.ts";
import type {
  Listener,
  Selector,
  Subscription,
} from "../../../observeStore.ts";
import { observeStore, SKIP } from "../../../observeStore.ts";
import type { State } from "../../../types/State.ts";
import { HanabiCard } from "../../HanabiCard.ts";
import { globals } from "../../UiGlobals.ts";
import { getCardOrStackBase } from "../../getCardOrStackBase.ts";
import { changeStartingHandVisibility } from "../../hypotheticalHands.ts";

export function onCardsPossiblyAdded(length: number): void {
  const totalCardsInDeck = getTotalCardsInDeck(globals.variant);

  // Subscribe the new cards.
  for (const i of eRange(globals.cardSubscriptions.length, length)) {
    if (globals.deck.length <= i) {
      const newCard = new HanabiCard(
        i as CardOrder,
        undefined,
        undefined,
        false,
        globals.variant,
        globals.options.numPlayers,
      );
      globals.deck.push(newCard);
      if (globals.deck.length > totalCardsInDeck) {
        throw new Error(
          `Unexpected card of order ${i} added to globals.deck: Deck too long.`,
        );
      }
    }

    const subscription = subscribeToCardChanges(i as CardOrder);
    globals.cardSubscriptions.push(subscription);
  }
}

export function onCardsPossiblyRemoved(length: number): void {
  // Unsubscribe the removed cards.
  while (globals.cardSubscriptions.length > length) {
    // The card was removed from the visible state. Ensure the position of the card is correctly
    // reset.
    const card = globals.deck[globals.cardSubscriptions.length - 1];
    if (card !== undefined) {
      card.moveToDeckPosition();
    }

    const unsubscribe = globals.cardSubscriptions.pop();
    if (unsubscribe !== undefined) {
      unsubscribe();
    }
  }
}

export function onMorphedIdentitiesChanged(
  data: {
    hypotheticalActive: boolean;
    morphedIdentities: ReadonlyArray<CardIdentity | undefined> | undefined;
  },
  previousData:
    | {
        hypotheticalActive: boolean;
        morphedIdentities: ReadonlyArray<CardIdentity | undefined> | undefined;
      }
    | undefined,
): void {
  changeStartingHandVisibility();
  if (previousData === undefined || !previousData.hypotheticalActive) {
    // Initializing or entering a hypothetical. Hide the starting player's hand. A hypothetical that
    // we join can already have morphed cards.
    updateMorphedCardVisuals(data.morphedIdentities);
    return;
  }

  if (!data.hypotheticalActive) {
    // Exiting hypothetical, update all morphed cards.
    updateMorphedCardVisuals(previousData.morphedIdentities);
    return;
  }

  // Update the card visuals when a card is morphed.
  const currentLength = data.morphedIdentities!.length;
  const previousLength = previousData.morphedIdentities!.length;
  const maxLength = Math.max(currentLength, previousLength);
  if (
    data.morphedIdentities !== undefined
    && previousData.morphedIdentities !== undefined
  ) {
    for (const i of eRange(maxLength)) {
      if (data.morphedIdentities[i] !== previousData.morphedIdentities[i]) {
        updateCardVisuals(i as CardOrder);
      }
    }
  }
}

function updateMorphedCardVisuals(
  morphedIdentities: ReadonlyArray<CardIdentity | undefined> | undefined,
) {
  if (morphedIdentities === undefined) {
    return;
  }

  for (const i of morphedIdentities.keys()) {
    // Since `morphedIdentities` is a sparse array, we need to check for undefined.
    if (morphedIdentities[i] !== undefined) {
      updateCardVisuals(i as CardOrder);
    }
  }
}

function subscribeToCardChanges(order: CardOrder) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const subscriptions: Array<Subscription<State, any>> = [];

  // Validates that a card exists in the visible state before firing a listener.
  function checkOrderAndSelect<T>(s: Selector<State, T>): Selector<State, T> {
    return (state) =>
      // Skip the listener if this card was removed from the visible state.
      order >= state.visibleState!.deck.length ? SKIP : s(state);
  }

  // Subscribes to a set of property changes from cards.
  function sub<T>(s: Selector<CardState, T>, l: Listener<T>) {
    // eslint-disable-next-line func-style
    const cardSelector = (state: State) => s(state.visibleState!.deck[order]!);
    subscriptions.push({
      select: checkOrderAndSelect(cardSelector),
      onChange: l,
    });
  }

  // Subscribes to a set of property changes from cards as well as anywhere else in state.
  function subFullState<T>(s: Selector<State, T>, l: Listener<T>) {
    subscriptions.push({
      select: checkOrderAndSelect(s),
      onChange: l,
    });
  }

  // Borders
  sub(
    (c) => ({
      numPositiveClues: c.numPositiveClues,
      location: c.location,
    }),
    () => {
      updateBorder(order);
    },
  );

  // Card fade and critical indicator.
  subFullState(
    (s) => {
      const card = s.visibleState!.deck[order]!;
      return {
        status: getShownCardStatus(s, order),
        clued: card.numPositiveClues >= 1,
        location: card.location,
        doubleDiscard: card.inDoubleDiscard,
      };
    },
    () => {
      updateCardStatus(order);
    },
  );

  // Notes
  sub(
    (c) => ({ possibleCards: c.possibleCards.length }),
    () => {
      checkNoteDisproved(order);
    },
  );

  // Pips
  sub(
    (c) => ({
      numPossibleCardsFromClues: c.possibleCardsFromClues.length,
      possibleCards: c.possibleCards.length,
      possibleCardsForEmpathy: c.possibleCardsForEmpathy.length,
      numPositiveColorClues: c.positiveColorClues.length,
      numPositiveRankClues: c.positiveRankClues.length,
    }),
    () => {
      updatePips(order);
    },
  );

  // Status
  sub(
    (c) => ({
      isKnownTrashFromEmpathy: c.isKnownTrashFromEmpathy,
    }),
    () => {
      updateCardStatus(order);
    },
  );

  // Card visuals
  subFullState(
    (s) => {
      const card = s.visibleState!.deck[order]!;
      return {
        rank: card.rank,
        suitIndex: card.suitIndex,
        location: card.location,
        suitDetermined: card.suitDetermined,
        rankDetermined: card.rankDetermined,
        numPossibleCardsFromClues: card.possibleCardsFromClues.length,
        identity: s.cardIdentities[order],
      };
    },
    () => {
      updateCardVisuals(order);
    },
  );

  return observeStore(gameStateSource, subscriptions);
}

function updateBorder(order: CardOrder) {
  const card = getCardOrStackBase(order);
  if (!card) {
    return;
  }

  // When cards have one or more positive clues, they get a special border.
  card.setBorder();

  // When cards have one or more positive clues, they are raised up in the hand.
  card.setRaiseAndShadowOffset();

  globals.layers.card.batchDraw();
}

function updatePips(order: CardOrder) {
  const card = getCardOrStackBase(order);
  if (!card) {
    return;
  }

  card.updatePips();
  globals.layers.card.batchDraw();
}

export function updateCardVisuals(order: CardOrder): void {
  const card = getCardOrStackBase(order);
  if (!card) {
    return;
  }

  card.setBareImage();
  globals.layers.card.batchDraw();
}

function checkNoteDisproved(order: CardOrder) {
  const card = getCardOrStackBase(order);
  if (!card) {
    return;
  }

  card.checkNoteDisproved();
  globals.layers.card.batchDraw();
}

function updateCardStatus(order: CardOrder) {
  const card = getCardOrStackBase(order);
  if (!card) {
    return;
  }

  card.setStatus();
  globals.layers.card.batchDraw();
}

/**
 * The status of the identity that a card shows, such as whether it is critical, which decides its
 * fade and its critical indicator. Absent when the card does not show a full identity.
 */
export function getShownCardStatus(
  s: State,
  order: CardOrder,
): CardStatus | undefined {
  const card = s.visibleState!.deck[order]!;
  const morphedIdentity = s.replay.hypothetical?.morphedIdentities[order];
  const cardIdentity =
    card.suitIndex === undefined || card.rank === undefined
      ? s.cardIdentities[order]
      : {
          suitIndex: card.suitIndex,
          rank: card.rank,
        };
  const note = s.notes.ourNotes[order];
  // Our note can give an identity to a card that we do not know, and the card shows it.
  const identity =
    morphedIdentity
    ?? (cardIdentity === undefined || note === undefined
      ? cardIdentity
      : getCardIdentityToShow({
          cardIdentity,
          state: card,
          note,
          empathy: false,
          morphedIdentity: undefined,
          isStackBase: false,
          finished: s.finished,
        }));

  return identity === undefined
    || identity.suitIndex === undefined
    || identity.rank === undefined
    ? undefined
    : s.visibleState!.cardStatus[identity.suitIndex][identity.rank];
}
