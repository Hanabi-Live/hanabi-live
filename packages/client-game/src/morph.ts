import { showPrompt } from "@hanabi-live/client-core/modals.ts";
import type {
  CardIdentity,
  CardOrder,
  SuitRankTuple,
  Variant,
} from "@hanabi-live/game";
import { morphCard } from "./hypothetical.ts";
import * as noteIdentity from "./reducers/noteIdentity.ts";

/** A card that the morph dialog changes into another card in a hypothetical. */
export interface MorphTarget {
  readonly order: CardOrder;
  /** The identity that the dialog starts with. */
  readonly identity: CardIdentity;
  /** The cards that the card can be, which the dialog marks. */
  readonly possibilities: readonly SuitRankTuple[];
}

/**
 * Asks which card a card in a hypothetical is, and changes it into that card. A card of unknown
 * identity that is played or discarded in a hypothetical asks for its identity first: then `onMove`
 * gets whether the card changed, after the dialog closes, so that the move goes on only if it did.
 */
export function askForMorph(
  target: MorphTarget,
  variant: Variant,
  onMove?: (changed: boolean) => void,
): void {
  showPrompt(
    {
      type: "morph",
      description:
        onMove === undefined
          ? "Choose the card that this card becomes."
          : "Choose what this card is in the hypothetical.",
      variantRecipe: variant.recipe,
      startSuitIndex: target.identity.suitIndex ?? 0,
      startRank: target.identity.rank ?? 1,
      possibilities: target.possibilities,
    },
    (answer) => {
      const cardIdentity = noteIdentity.parseIdentity(variant, answer);
      if (cardIdentity !== undefined) {
        morphCard(target.order, cardIdentity);
      }
      onMove?.(cardIdentity !== undefined);
    },
    () => {
      onMove?.(false);
    },
    false,
  );
}
