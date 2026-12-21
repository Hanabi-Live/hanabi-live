import type { HiddenClue, MsgClue, Variant } from "@hanabi-live/game";
import { getVisibleClueType } from "@hanabi-live/game";

/** The animal that a clue sounds like. */
export type ClueAnimal = "quack" | "moo" | "oink";

/**
 * The animal that a clue sounds like, or undefined for a clue that players see. A clue whose type
 * is hidden quacks. In a "Cow & Pig" variant, a color clue moos and a rank clue oinks. In a "Duck"
 * variant, every clue quacks.
 */
export function getClueAnimal(
  clue: MsgClue | HiddenClue,
  variant: Variant,
): ClueAnimal | undefined {
  const visibleType = getVisibleClueType(clue);
  if (visibleType === undefined) {
    return "quack";
  }
  if (variant.cowAndPig) {
    return visibleType === "color" ? "moo" : "oink";
  }
  return variant.duck ? "quack" : undefined;
}
