// While the screen shows something other than the game as it stands, it is in a mode. Each mode has
// its own color, which no other part of the screen uses. So the color tells the player what they
// look at. The game screen sets "--game-screen-mode" and "--game-screen-mode-panel" to the colors
// of its mode, and the mode's elements use them as "tw:text-game-mode", "tw:bg-game-mode-panel",
// and so on. When the mode changes, all of them change color together. A hypothetical keeps the
// colors of the replay that it is in, and changes the table instead (see "GameScreen.tsx").

import type { State } from "../types/State.ts";

export type ScreenMode = "inGameReplay" | "finishedReplay" | "hypothetical";

export function getScreenMode(state: State): ScreenMode | undefined {
  if (state.replay.hypothetical !== undefined) {
    return "hypothetical";
  }
  if (state.finished) {
    return "finishedReplay";
  }
  return state.replay.segment === undefined ? undefined : "inGameReplay";
}

/** The style that gives the screen the colors of its mode. */
export function getScreenModeStyle(
  state: State,
):
  | Record<"--game-screen-mode" | "--game-screen-mode-panel", string>
  | undefined {
  if (getScreenMode(state) === undefined) {
    return undefined;
  }
  // The prefix of the colors in "public/css/tokens.css".
  const token = state.finished
    ? "--game-screen-finished-replay"
    : "--game-screen-in-game-replay";
  return {
    "--game-screen-mode": `var(${token})`,
    "--game-screen-mode-panel": `var(${token}-panel)`,
  };
}
