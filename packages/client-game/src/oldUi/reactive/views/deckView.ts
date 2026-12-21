import { stopEmptyDeckAnimation } from "../../signalAnimations.ts";
import { globals } from "../../UiGlobals.ts";

export function onCardsRemainingChanged(cardsRemainingInTheDeck: number): void {
  stopEmptyDeckAnimation();
  // Update the deck label. This also hides the question mark icon on the deck if there are 0 cards
  // left in the deck (because it interferes with the "Turns left" text).
  globals.elements.deck?.setCount(cardsRemainingInTheDeck);

  // If we dragged the deck to the play stacks, then it will remain there until it is explicitly
  // reset.
  globals.elements.deck?.resetCardBack();
}

/** Cards that leave the deck or gain clues can change which cards can still be in the deck. */
export function onDeckChanged(): void {
  globals.elements.deck?.updateEmpathy();
}
