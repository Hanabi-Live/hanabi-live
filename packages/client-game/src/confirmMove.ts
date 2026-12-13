import { askForConfirmation } from "@hanabi-live/client-core/modals.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { CardState, SuitRankTuple } from "@hanabi-live/game";
import {
  CardStatus,
  MAX_STRIKES,
  isCardInverted,
  isCardPotentiallyNextOnPlayStack,
  isCardPotentiallyPlayable,
} from "@hanabi-live/game";
import { currentState, currentVariant } from "./gameSession.ts";
import { isOurSeat } from "./ourSeat.ts";

/**
 * Plays a card, first asking the user for confirmation if the card is known to be unplayable, if
 * the identities written in our note on it are all unplayable, or if the play is known to discard a
 * critical card (a play discards an inverted card, such as an orange one).
 *
 * @param cardState The state of the card being played.
 * @param play Called if the play should proceed.
 * @param cancel Called if the user cancels the play.
 */
export function confirmPlay(
  cardState: CardState,
  play: () => void,
  cancel?: () => void,
): void {
  const state = currentState();
  const { ongoingGame, metadata } = state;
  const { currentPlayerIndex } = ongoingGame.turn;

  const shouldWarn =
    state.replay.hypothetical === undefined
    && !currentVariant().throwItInAHole
    // Do not use warnings for preplays unless the next strike would end the game.
    && (isOurSeat(currentPlayerIndex, metadata)
      || ongoingGame.strikes.length === MAX_STRIKES - 1);
  if (!shouldWarn) {
    play();
    return;
  }

  if (playDiscardsCriticalCard(cardState)) {
    askForConfirmation(
      {
        title: "This card is critical.",
        description:
          "A play discards a card of this suit. The clues on it and the cards that you can see show that it is the last copy of a card that the team still needs.",
        confirmText: "Play anyway",
      },
      play,
      cancel,
    );
    return;
  }

  if (!isPlayable(cardState, cardState.possibleCards)) {
    askForConfirmation(
      {
        title: "This card is not playable.",
        description:
          "The clues on it and the cards that you can see show that it cannot be played now.",
        confirmText: "Play anyway",
      },
      play,
      cancel,
    );
    return;
  }

  // Ignore note identities that contradict what we know about the card, since the note is then
  // already wrong.
  const notePossibilities = (
    state.notes.ourNotes[cardState.order]?.possibilities ?? []
  ).filter(([noteSuitIndex, noteRank]) =>
    cardState.possibleCards.some(
      ([suitIndex, rank]) => suitIndex === noteSuitIndex && rank === noteRank,
    ),
  );
  if (
    notePossibilities.length > 0
    && !isPlayable(cardState, notePossibilities)
  ) {
    askForConfirmation(
      {
        title: "Your note says that this card is not playable.",
        description: "If your note is right, this play is a misplay.",
        confirmText: "Play anyway",
      },
      play,
      cancel,
    );
    return;
  }

  play();
}

/**
 * Discards a card, first asking the user for confirmation if the card is known to be critical or if
 * the hand has a card that is known to be playable. The second warning needs the H-Group
 * conventions setting. It does not appear when the card could be of an inverted suit (such as
 * orange), since discarding such a card can play it. The first does not appear when the discard
 * could play the card, as a play warns only when the card is known to be unplayable.
 *
 * @param cardState The state of the card being discarded.
 * @param discard Called if the discard should proceed.
 * @param cancel Called if the user cancels the discard.
 */
export function confirmDiscard(
  cardState: CardState,
  discard: () => void,
  cancel?: () => void,
): void {
  const state = currentState();

  if (state.replay.hypothetical !== undefined) {
    discard();
    return;
  }

  if (isKnownCritical(cardState) && !discardCouldPlayCard(cardState)) {
    askForConfirmation(
      {
        title: "This card is critical.",
        description:
          "The clues on it and the cards that you can see show that it is the last copy of a card that the team still needs.",
        confirmText: "Discard anyway",
      },
      discard,
      cancel,
    );
    return;
  }

  if (
    store.getState().session.settings.hGroupConventions
    && !couldBeInverted(cardState)
    && handHasKnownPlayableCard(cardState)
  ) {
    askForConfirmation(
      {
        title: "You have a playable card.",
        description:
          "The clues and the cards that you can see show that a card in your hand can be played now.",
        confirmText: "Discard anyway",
      },
      discard,
      cancel,
    );
    return;
  }

  discard();
}

/**
 * Whether the hand that holds the card has another card whose every possible identity can be played
 * now. The play stacks are hidden in "Throw It in a Hole" variants, so no card is known to be
 * playable there.
 */
function handHasKnownPlayableCard(cardState: CardState): boolean {
  const { ongoingGame } = currentState();
  const { location } = cardState;
  if (typeof location !== "number" || currentVariant().throwItInAHole) {
    return false;
  }

  const hand = ongoingGame.hands[location] ?? [];
  return hand.some((order) => {
    const card = ongoingGame.deck[order];
    return (
      order !== cardState.order
      && card !== undefined
      && card.possibleCards.length > 0
      && card.possibleCards.every((possibleCard) =>
        isCardPotentiallyNextOnPlayStack(
          {
            ...card,
            possibleCards: [possibleCard],
          },
          ongoingGame.deck,
          ongoingGame.playStacks,
          ongoingGame.playStackDirections,
          ongoingGame.playStackStarts,
          currentVariant(),
        ),
      )
    );
  });
}

/**
 * Whether the discard could play the card: one of its possible identities is inverted (such as an
 * orange card) and can be played now.
 */
function discardCouldPlayCard(cardState: CardState): boolean {
  const { ongoingGame } = currentState();
  const variant = currentVariant();
  return cardState.possibleCards.some(
    (possibleCard) =>
      isCardInverted(variant, possibleCard[0], possibleCard[1])
      && isCardPotentiallyNextOnPlayStack(
        {
          ...cardState,
          possibleCards: [possibleCard],
        },
        ongoingGame.deck,
        ongoingGame.playStacks,
        ongoingGame.playStackDirections,
        ongoingGame.playStackStarts,
        variant,
      ),
  );
}

/** Whether every possible identity of the card is critical. */
function isKnownCritical(cardState: CardState): boolean {
  const { cardStatus } = currentState().ongoingGame;
  return (
    cardState.possibleCards.length > 0
    && cardState.possibleCards.every(
      ([suitIndex, rank]) =>
        cardStatus[suitIndex][rank] === CardStatus.Critical,
    )
  );
}

/**
 * Whether the play is known to discard a critical card: its every possible identity is critical and
 * inverted (such as an orange card), which a play discards.
 */
function playDiscardsCriticalCard(cardState: CardState): boolean {
  const variant = currentVariant();
  return (
    isKnownCritical(cardState)
    && cardState.possibleCards.every(([suitIndex, rank]) =>
      isCardInverted(variant, suitIndex, rank),
    )
  );
}

function couldBeInverted(cardState: CardState): boolean {
  const variant = currentVariant();
  return cardState.possibleCards.some(([suitIndex, rank]) =>
    isCardInverted(variant, suitIndex, rank),
  );
}

function isPlayable(
  cardState: CardState,
  possibleCards: readonly SuitRankTuple[],
): boolean {
  const { ongoingGame } = currentState();
  return isCardPotentiallyPlayable(
    {
      ...cardState,
      possibleCards,
    },
    ongoingGame.deck,
    ongoingGame.playStacks,
    ongoingGame.playStackDirections,
    ongoingGame.playStackStarts,
    currentVariant(),
  );
}
