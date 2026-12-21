import type { CardState } from "../interfaces/CardState.ts";
import type { Variant } from "../interfaces/Variant.ts";
import type { PlayStacksState } from "../rules/card.ts";
import { isAllCardPossibilitiesTrash } from "../rules/card.ts";
import type { CardCounts } from "../rules/deck.ts";

export function knownTrashReducer(
  stacks: PlayStacksState,
  variant: Variant,
  cardCounts: CardCounts,
): readonly CardState[] {
  return stacks.deck.map((card) => {
    const isKnownTrashFromEmpathy = isAllCardPossibilitiesTrash(
      card,
      stacks,
      variant,
      cardCounts,
      true,
    );

    // Keep the same object for a card that does not change, so that Immer does not walk it again.
    return card.isKnownTrashFromEmpathy === isKnownTrashFromEmpathy
      ? card
      : {
          ...card,
          isKnownTrashFromEmpathy,
        };
  });
}
