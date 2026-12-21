import type { PlayStack } from "./PlayStack.ts";
import { globals } from "./UiGlobals.ts";

/** The play stack of a suit of the variant. */
export function getPlayStack(suitIndex: number): PlayStack {
  const suit = globals.variant.suits[suitIndex]!;
  return globals.elements.playStacks.get(suit)!;
}
