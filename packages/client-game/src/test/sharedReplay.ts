import { newSharedReplayState } from "../reducers/stateReducerHelpers.ts";
import type { SharedReplayState } from "../types/SharedReplayState.ts";

/** A shared replay that a test changes only in the fields that it is about. */
export function testSharedReplay(
  fields: Partial<Parameters<typeof newSharedReplayState>[0]> = {},
): SharedReplayState {
  return newSharedReplayState({
    segment: 0,
    useSharedSegments: true,
    leader: "leader",
    amLeader: false,
    replayStartedAt: "2026-01-01T00:00:00.000Z",
    spoilerFree: false,
    canPlayAgain: false,
    ...fields,
  });
}
