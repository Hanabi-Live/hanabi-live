import type {
  CardIdentity,
  CardOrder,
  CardState,
  Clue,
  ColorIndex,
  GameMetadata,
  GameState,
  PlayerIndex,
  Variant,
} from "@hanabi-live/game";
import {
  cardsReducer,
  clueToMsgClue,
  doesCardMatchClue,
  isCardTouchedByClue,
} from "@hanabi-live/game";
import { getHypotheticalClueTouches } from "../hypothetical.ts";
import type { ClientAction } from "../types/ClientAction.ts";
import type { State } from "../types/State.ts";
import { getShownIdentities } from "./screenView.ts";

/** The color index that a color clue gets when its color is not a clue color of the variant. */
const MISSING_COLOR_INDEX = -1 as ColorIndex;

/** The move that gives a clue, as the server takes it. */
export function getClueAction(
  receiverIndex: PlayerIndex,
  clue: Clue,
  variant: Variant,
): Extract<ClientAction, { type: "clue" }> {
  return {
    type: "clue",
    receiverIndex,
    clue: clueToMsgClue(clue, variant) ?? {
      type: "color",
      color: MISSING_COLOR_INDEX,
    },
  };
}

/**
 * The cards of a player's hand that a clue would touch, as the clue menu shows them. In a game, a
 * clue touches the cards that we see. In a hypothetical, it also touches a card that we do not see
 * when what we know of the card is enough, such as a card of our hand whose rank a clue told us.
 * `isTouched` decides whether the clue touches an identity.
 */
export function getClueTouches(
  state: State,
  variant: Variant,
  target: PlayerIndex,
  clue: Clue,
  isTouched: typeof isCardTouchedByClue = isCardTouchedByClue,
): readonly CardOrder[] {
  const inHypothetical = getHypotheticalClueTouches(
    state,
    target,
    getClueAction(target, clue, variant).clue,
    isTouched,
  );
  if (inHypothetical !== undefined) {
    return inHypothetical;
  }

  const hand = state.visibleState?.hands[target];
  return hand === undefined
    ? []
    : getTouchedCards(
        variant,
        hand,
        getShownIdentities(state),
        clue,
        isTouched,
      );
}

/**
 * The cards of a player's hand that a clue matches (see `doesCardMatchClue`), found as
 * `getClueTouches` finds the cards that it touches. A clue may be given only when it matches a
 * card, unless the variant has Empty Clues.
 */
export function getClueMatches(
  state: State,
  variant: Variant,
  target: PlayerIndex,
  clue: Clue,
): readonly CardOrder[] {
  return getClueTouches(state, variant, target, clue, doesCardMatchClue);
}

/**
 * Returns the cards in a hand that a clue would touch, from the identities that we can see.
 * `isTouched` decides whether the clue touches an identity.
 */
export function getTouchedCards(
  variant: Variant,
  hand: readonly CardOrder[],
  cardIdentities: readonly CardIdentity[],
  clue: Clue,
  isTouched: typeof isCardTouchedByClue = isCardTouchedByClue,
): readonly CardOrder[] {
  return hand.filter((order) => {
    const identity = cardIdentities[order];
    return (
      identity?.suitIndex !== undefined
      && identity.rank !== undefined
      && isTouched(variant, clue, identity.suitIndex, identity.rank)
    );
  });
}

/**
 * Returns the cards of the game as they would be after a clue that the viewer is choosing, so that
 * the target's hand can show what the clue would tell them, as on the classic screen.
 */
export function getCluePreviewDeck(
  gameState: GameState,
  metadata: GameMetadata,
  variant: Variant,
  {
    giver,
    target,
    clue,
    touched,
  }: {
    readonly giver: PlayerIndex;
    readonly target: PlayerIndex;
    readonly clue: Clue;
    readonly touched: readonly CardOrder[];
  },
): readonly CardState[] {
  return cardsReducer(
    gameState.deck,
    {
      type: "clue",
      clue: getClueAction(target, clue, variant).clue,
      playerIndex: giver,
      orders: touched,
      receiverIndex: target,
      ignoreNegative: false,
    },
    gameState,
    metadata,
  );
}
