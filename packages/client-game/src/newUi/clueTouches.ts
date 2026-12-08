import type { CardOrder, Clue, PlayerIndex, Variant } from "@hanabi-live/game";
import { doesCardMatchClue, isCardTouchedByClue } from "@hanabi-live/game";
import { getHypotheticalClueTouches } from "../hypothetical.ts";
import type { ClientAction, ClientClue } from "../types/ClientAction.ts";
import type { State } from "../types/State.ts";
import { getShownIdentities } from "./screenView.ts";
import { getTouchedCards } from "./tableView.ts";

/** The move that gives a clue, as the server takes it. */
export function getClueAction(
  receiverIndex: PlayerIndex,
  clue: Clue,
  variant: Variant,
): Extract<ClientAction, { type: "clue" }> {
  if (clue.type === "color") {
    const colorIndex = variant.clueColors.findIndex(
      (color) => color.name === clue.value.name,
    ) as Extract<ClientClue, { type: "color" }>["color"];
    return {
      type: "clue",
      receiverIndex,
      clue: {
        type: "color",
        color: colorIndex,
      },
    };
  }

  return {
    type: "clue",
    receiverIndex,
    clue: {
      type: "rank",
      rank: clue.value,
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
