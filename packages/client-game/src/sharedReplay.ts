import type { SharedReplayState } from "./types/SharedReplayState.ts";

/** Whether we lead a shared replay and show its shared turns, which the followers then see. */
export function isLeadingSharedTurns(
  shared: SharedReplayState | undefined,
): boolean {
  return shared !== undefined && shared.amLeader && shared.useSharedSegments;
}

/** Whether we follow someone else's lead in a shared replay, so that the turn moves without us. */
export function isFollowingLeader(
  shared: SharedReplayState | undefined,
): shared is SharedReplayState & {
  readonly amLeader: false;
  readonly useSharedSegments: true;
} {
  return shared !== undefined && shared.useSharedSegments && !shared.amLeader;
}

/** Whether we decide which turn the replay shows: in a solo replay, or as the shared leader. */
export function controlsReplay(
  shared: SharedReplayState | undefined,
): shared is (SharedReplayState & { readonly amLeader: true }) | undefined {
  return shared === undefined || shared.amLeader;
}
