import { movesInHypothetical } from "../controlsHypothetical.ts";
import { globals } from "./UiGlobals.ts";

/**
 * Whether a click on a card changes it into another card: the "Edit cards" box is checked, and we
 * can change the hypothetical. The box stays checked when we stop controlling the hypothetical,
 * such as when another player becomes the leader, and then it is hidden.
 */
export function isEditingCards(): boolean {
  return (
    globals.elements.editCardsCheckbox?.checked === true
    && movesInHypothetical(globals.state)
  );
}
