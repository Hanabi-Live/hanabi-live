import { store } from "@hanabi-live/client-core/store.ts";
import { areReplayAnimationsOn } from "../replayAnimations.ts";
import { globals } from "./UiGlobals.ts";

/**
 * Whether to skip an animation that decorates the game, such as the celebration of a completed
 * stack: while the screen catches up (see `globals.animateFast`), with reduced motion, or in a
 * replay (unless the `animations()` console command is on).
 */
export function skipsDecorativeAnimation(): boolean {
  return (
    globals.animateFast
    || store.getState().session.settings.reducedMotion
    || (globals.state.replay.segment !== undefined && !areReplayAnimationsOn())
  );
}
