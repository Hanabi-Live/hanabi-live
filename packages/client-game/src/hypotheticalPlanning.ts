import type {
  ActionDraw,
  CardIdentity,
  CardOrder,
  CardState,
  Clue,
  GameMetadata,
  GameState,
  MsgClue,
  PlayerIndex,
  Rank,
  SuitIndex,
  SuitRankTuple,
  Variant,
} from "@hanabi-live/game";
import {
  START_CARD_RANK,
  StackDirection,
  getInitialCardState,
  getNextPlayableRanks,
  getNextPlayableRanksAfter,
  getTotalCardsInDeck,
  identityField,
  isCardInverted,
  isCardTouchedByClue,
  msgClueToClue,
} from "@hanabi-live/game";
import { assertDefined } from "complete-common";
import { possibleCardsFromNoteAndClues } from "./cardPresentation.ts";
import type { HypotheticalGameAction } from "./hypotheticalState.ts";
import type { CardNote } from "./types/CardNote.ts";
import type { ClientAction } from "./types/ClientAction.ts";

/** Plain data from a card view needed to reproduce its hypothetical behavior. */
export interface HypotheticalCardView {
  readonly state: CardState;
  readonly isStackBase: boolean;
  readonly visibleSuitIndex: SuitIndex | undefined;
  readonly visibleRank: CardState["rank"];
}

/** A UI-independent representation of a card while planning a hypothetical action. */
export interface HypotheticalCard {
  readonly order: CardOrder;
  readonly identity: CardIdentity;
  readonly possibilities: readonly SuitRankTuple[];
  readonly visibleSuitIndex: SuitIndex | undefined;
  readonly visibleRank: CardState["rank"];
}

export interface HypotheticalCardInput extends HypotheticalCardView {
  readonly identity: CardIdentity;
  readonly morphedIdentity: CardIdentity | undefined;
  readonly note: CardNote;
  readonly playing: boolean;
}

/**
 * While playing, a player's note identifies a card in a hypothetical when the note and the clues
 * leave only one possibility.
 */
export function getIdentityFromNote(
  note: CardNote,
  state: CardState,
  playing: boolean,
): CardIdentity | undefined {
  if (!playing) {
    return undefined;
  }

  const possibilities = possibleCardsFromNoteAndClues(note, state);
  if (possibilities.length !== 1) {
    return undefined;
  }

  const possibility = possibilities[0];
  assertDefined(possibility, "Expected one note and clue possibility.");
  const [suitIndex, rank] = possibility;
  return {
    suitIndex,
    rank,
  };
}

/**
 * A card's identity in a hypothetical, and the cards that it can be. Both game screens and the
 * planner of hypothetical moves use this rule.
 */
export function getHypotheticalCard(
  input: HypotheticalCardInput,
): HypotheticalCard {
  const {
    identity,
    morphedIdentity,
    note,
    playing,
    state,
    isStackBase,
    visibleSuitIndex,
    visibleRank,
  } = input;

  // A morph wins over the note. A blank morph (such as on a card drawn during the hypothetical)
  // keeps the card blank.
  const noteIdentity = getIdentityFromNote(note, state, playing);
  let morphedCardIdentity: CardIdentity;
  if (morphedIdentity !== undefined) {
    morphedCardIdentity = morphedIdentity;
  } else if (noteIdentity !== undefined) {
    morphedCardIdentity = noteIdentity;
  } else if (isStackBase) {
    morphedCardIdentity = {
      suitIndex: state.suitIndex,
      rank: state.rank,
    };
  } else {
    morphedCardIdentity = identity;
  }

  if (
    morphedCardIdentity.suitIndex !== undefined
    && morphedCardIdentity.rank !== undefined
  ) {
    return {
      order: state.order,
      identity: morphedCardIdentity,
      possibilities: [
        [morphedCardIdentity.suitIndex, morphedCardIdentity.rank],
      ],
      visibleSuitIndex,
      visibleRank,
    };
  }

  const possibleCardsWithoutObservation = playing
    ? possibleCardsFromNoteAndClues(note, state)
    : state.possibleCardsFromClues;
  const possibilities = possibleCardsWithoutObservation.filter(
    ([suitIndexA, rankA]) =>
      state.possibleCards.some(
        ([suitIndexB, rankB]) => suitIndexA === suitIndexB && rankA === rankB,
      ),
  );

  return {
    order: state.order,
    identity: morphedCardIdentity,
    possibilities,
    visibleSuitIndex,
    visibleRank,
  };
}

/**
 * Whether every card that the card can be matches the clue, and the card shows the rank or the suit
 * that the clue names. `isTouched` decides whether the clue touches an identity.
 */
export function doCardPossibilitiesMatchClue(
  card: HypotheticalCard,
  clue: Clue,
  variant: Variant,
  isTouched: typeof isCardTouchedByClue = isCardTouchedByClue,
): boolean {
  const visible =
    clue.type === "rank" ? card.visibleRank : card.visibleSuitIndex;
  return card.possibilities.every(
    ([suitIndex, rank]) =>
      isTouched(variant, clue, suitIndex, rank) && visible !== undefined,
  );
}

/**
 * Whether a clue touches a card in a hypothetical. A clue never touches a card of unknown identity,
 * such as a blank morph, even when every card that it can be matches the clue.
 */
export function isHypotheticalCardTouched(
  card: HypotheticalCard,
  clue: Clue,
  variant: Variant,
  isTouched: typeof isCardTouchedByClue = isCardTouchedByClue,
): boolean {
  const { suitIndex, rank } = card.identity;
  return (
    (suitIndex !== undefined || rank !== undefined)
    && doCardPossibilitiesMatchClue(card, clue, variant, isTouched)
  );
}

/**
 * The cards that a clue touches in a hypothetical (see `isHypotheticalCardTouched`). `isTouched`
 * decides whether the clue touches an identity; `doesCardMatchClue` finds the cards that the clue
 * matches.
 */
export function getHypotheticalTouchedCards(
  cards: readonly HypotheticalCard[],
  clue: MsgClue,
  variant: Variant,
  isTouched: typeof isCardTouchedByClue = isCardTouchedByClue,
): readonly CardOrder[] {
  const fullClue = msgClueToClue(clue, variant);
  return cards
    .filter((card) =>
      isHypotheticalCardTouched(card, fullClue, variant, isTouched),
    )
    .map((card) => card.order);
}

export interface PlanHypotheticalActionContext {
  readonly gameState: GameState;
  readonly metadata: GameMetadata;
  readonly variant: Variant;
  readonly cardIdentities: readonly CardIdentity[];
  readonly morphedIdentities: ReadonlyArray<CardIdentity | undefined>;
  readonly showDrawnCards: boolean;
  readonly startingPlayerIndex: PlayerIndex | undefined;
  readonly notes: readonly CardNote[];
  readonly playing: boolean;
  readonly cardViews: readonly HypotheticalCardView[];
}

/**
 * In a hypothetical, a stack base can be morphed into a card of its suit to pretend that the stack
 * has already been played up to that card. This lasts until a card is played on the stack. In "Up
 * or Down" variants, a stack whose direction is still undecided can only have the start card on it,
 * so other ranks are ambiguous and are ignored.
 *
 * @returns The morphed rank, or undefined if the stack base is not morphed in this way.
 */
function getMorphedStackBaseRank(
  suitIndex: SuitIndex,
  playStack: readonly CardOrder[],
  playStackDirection: StackDirection,
  context: PlanHypotheticalActionContext,
): Rank | undefined {
  if (playStack.length > 0) {
    return undefined;
  }

  // Stack bases use the card orders after the final card in the deck.
  const stackBaseOrder = (getTotalCardsInDeck(context.variant)
    + suitIndex) as CardOrder;
  const morphedIdentity = context.morphedIdentities[stackBaseOrder];
  return morphedIdentity?.suitIndex !== suitIndex
    || morphedIdentity.rank === undefined
    || (playStackDirection === StackDirection.Undecided
      && morphedIdentity.rank !== START_CARD_RANK)
    ? undefined
    : morphedIdentity.rank;
}

/** Returns the game actions for a hypothetical intent, or undefined when it cannot be planned. */
export function planHypotheticalAction(
  intent: ClientAction,
  context: PlanHypotheticalActionContext,
): readonly HypotheticalGameAction[] | undefined {
  const { gameState, metadata, variant } = context;
  const playerIndex = gameState.turn.currentPlayerIndex;
  if (playerIndex === undefined) {
    return undefined;
  }

  // With the rule of Bottom-Deck Blind Plays, the last card of the deck can be played before it is
  // drawn. It has no view then, so it is a card that no one knows anything about.
  const bottomOrder = gameState.deck.length as CardOrder;
  const canPlayBottomCard =
    variant.deckPlays
    && gameState.cardsRemainingInTheDeck === 1
    && gameState.deck.length === context.cardIdentities.length - 1;

  function cardAt(order: CardOrder): HypotheticalCard | undefined {
    const view =
      context.cardViews.find((candidate) => candidate.state.order === order)
      ?? (canPlayBottomCard && order === bottomOrder
        ? {
            state: getInitialCardState(
              order,
              variant,
              metadata.options.numPlayers,
            ),
            isStackBase: false,
            visibleSuitIndex: undefined,
            visibleRank: undefined,
          }
        : undefined);
    const cardIdentity = context.cardIdentities[order];
    const note = context.notes[order];
    if (
      view === undefined
      || note === undefined
      || (cardIdentity === undefined && !view.isStackBase)
    ) {
      return undefined;
    }
    const identity = cardIdentity ?? {
      suitIndex: undefined,
      rank: undefined,
    };
    return getHypotheticalCard({
      ...view,
      identity,
      morphedIdentity: context.morphedIdentities[order],
      note,
      playing: context.playing,
    });
  }

  const actions: HypotheticalGameAction[] = [];
  if (intent.type === "play" || intent.type === "discard") {
    // Reject cards held by other players to prevent duplicated card orders.
    const isInOtherHand = gameState.hands.some(
      (hand, otherPlayerIndex) =>
        otherPlayerIndex !== playerIndex && hand.includes(intent.order),
    );
    if (isInOtherHand) {
      return undefined;
    }

    const card = cardAt(intent.order);
    if (
      card === undefined
      || card.identity.suitIndex === undefined
      || card.identity.rank === undefined
    ) {
      return undefined;
    }

    const { suitIndex, rank } = card.identity;
    let actionType: "play" | "discard" = intent.type;
    if (isCardInverted(variant, suitIndex, rank)) {
      actionType = actionType === "play" ? "discard" : "play";
    }

    let failed = false;
    if (actionType === "play") {
      const playStack = gameState.playStacks[suitIndex];
      assertDefined(playStack, "Expected a play stack for the card suit.");
      const playStackDirection = gameState.playStackDirections[suitIndex];
      assertDefined(
        playStackDirection,
        "Expected a play stack direction for the card suit.",
      );
      const morphedTopRank = getMorphedStackBaseRank(
        suitIndex,
        playStack,
        playStackDirection,
        context,
      );
      const nextRanks =
        morphedTopRank === undefined
          ? getNextPlayableRanks(
              suitIndex,
              playStack,
              playStackDirection,
              gameState.playStackStarts,
              variant,
              gameState.deck,
            )
          : getNextPlayableRanksAfter(
              suitIndex,
              morphedTopRank,
              playStackDirection,
              gameState.playStackStarts,
              variant,
            );
      if (!nextRanks.includes(rank)) {
        failed = true;
      }
    }

    const movedCard = {
      playerIndex,
      order: intent.order,
      ...identityField({
        suitIndex,
        rank,
      }),
    };
    const moveAction: HypotheticalGameAction = failed
      ? {
          type: "misplay",
          ...movedCard,
        }
      : {
          type: actionType,
          ...movedCard,
        };

    if (gameState.deck.length < context.cardIdentities.length) {
      const nextCardOrder = gameState.deck.length as CardOrder;
      const nextCard = context.cardIdentities[nextCardOrder];
      const drawAction: ActionDraw = {
        type: "draw",
        order: nextCardOrder,
        playerIndex,
        ...identityField({
          suitIndex: nextCard?.suitIndex,
          rank: nextCard?.rank,
        }),
      };
      const isBottomDeckAction =
        context.variant.deckPlays
        && gameState.deck.length === context.cardIdentities.length - 1
        && intent.order === nextCardOrder;
      if (isBottomDeckAction) {
        // The final card must exist in state before it can be played or discarded.
        actions.push(drawAction, moveAction);
      } else {
        actions.push(moveAction, drawAction);
      }
    } else {
      actions.push(moveAction);
    }
  } else {
    const { clue } = intent;
    const targetCards: HypotheticalCard[] = [];
    const targetHand = gameState.hands[intent.receiverIndex];
    assertDefined(targetHand, "Expected a hand for the clue target.");
    for (const order of targetHand) {
      const card = cardAt(order);
      if (card === undefined) {
        return undefined;
      }
      targetCards.push(card);
    }
    actions.push({
      type: "clue",
      clue,
      playerIndex,
      orders: getHypotheticalTouchedCards(targetCards, clue, variant),
      receiverIndex: intent.receiverIndex,
      // While drawn cards are hidden, negative information could reveal the starting player's
      // hidden cards.
      ignoreNegative:
        !context.showDrawnCards
        && intent.receiverIndex === context.startingPlayerIndex,
    });
  }

  let nextPlayerIndex = playerIndex + 1;
  if (nextPlayerIndex === metadata.options.numPlayers) {
    nextPlayerIndex = 0;
  }
  actions.push({
    type: "turn",
    turn: gameState.turn.turnNum + 1,
    currentPlayerIndex: nextPlayerIndex as PlayerIndex,
  });

  return actions;
}
