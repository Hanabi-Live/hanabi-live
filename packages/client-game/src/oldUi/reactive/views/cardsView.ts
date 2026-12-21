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
  const current = data.morphedIdentities;
  const previous = previousData.morphedIdentities;
  if (current === undefined || previous === undefined) {
    return;
  }
  for (const i of eRange(Math.max(current.length, previous.length))) {
    if (current[i] !== previous[i]) {
      updateCardVisuals(i as CardOrder);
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

  // Subscribes to a set of property changes from cards as well as anywhere else in state.
  function subFullState<T>(s: Selector<State, T>, l: Listener<T>) {
    subscriptions.push({
      select: checkOrderAndSelect(s),
      onChange: l,
    });
  }

  // Subscribes to a set of property changes from cards.
  function sub<T>(s: Selector<CardState, T>, l: Listener<T>) {
    subFullState((state) => s(state.visibleState!.deck[order]!), l);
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

/** Updates the card (or the stack base) of an order, and then draws the cards. */
function withCard(order: CardOrder, update: (card: HanabiCard) => void) {
  const card = getCardOrStackBase(order);
  if (card === undefined) {
    return;
  }

  update(card);
  globals.layers.card.batchDraw();
}

function updateBorder(order: CardOrder) {
  withCard(order, (card) => {
    // When cards have one or more positive clues, they get a special border, and they are raised up
    // in the hand.
    card.setBorder();
    card.setRaiseAndShadowOffset();
  });
}

function updatePips(order: CardOrder) {
  withCard(order, (card) => {
    card.updatePips();
  });
}

export function updateCardVisuals(order: CardOrder): void {
  withCard(order, (card) => {
    card.setBareImage();
  });
}

function checkNoteDisproved(order: CardOrder) {
  withCard(order, (card) => {
    card.checkNoteDisproved();
  });
}

function updateCardStatus(order: CardOrder) {
  withCard(order, (card) => {
    card.setStatus();
  });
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
