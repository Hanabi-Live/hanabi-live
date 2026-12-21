import * as sounds from "@hanabi-live/client-core/sounds.ts";
import { SoundType } from "@hanabi-live/client-core/SoundType.ts";
import { globals } from "./UiGlobals.ts";

/** Buzz and flash the clue count when the clue tokens do not allow an action. */
export function rejectClueTokenAction(): void {
  sounds.play(SoundType.Error);
  globals.elements.cluesNumberLabelPulse?.play();
}
