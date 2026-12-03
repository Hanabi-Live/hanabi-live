import { globals } from "@hanabi-live/client-core/Globals.ts";
import { replayVisibility } from "../replayVisibility.ts";

/** A replay that the server is opening: the game, and whether the replay is shared. */
export interface OpeningReplay {
  readonly gameId: number;
  readonly shared: boolean;
}

/** The replay that `watchReplay` asked the server for, until it answers. */
let opening: OpeningReplay | undefined;

/** The functions to call when `opening` changes. */
const listeners = new Set<() => void>();

function setOpening(replay: OpeningReplay | undefined) {
  opening = replay;
  for (const listener of listeners) {
    listener();
  }
}

/** For `useSyncExternalStore`: the button of the replay that opens looks disabled until then. */
export function subscribeToOpeningReplay(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getOpeningReplay(): OpeningReplay | undefined {
  return opening;
}

/**
 * Opens the replay of a game from the history. The history stays until the replay opens. Leaving a
 * shared replay goes to the lobby (see "hide" in "client-game/src/main.ts").
 *
 * Clicks while the server opens a replay do nothing. Otherwise a double-click would open two
 * replays, and the first shared one would stay in the lobby.
 */
export function watchReplay(gameId: number, shared: boolean): void {
  if (opening !== undefined) {
    return;
  }

  setOpening({
    gameId,
    shared,
  });
  globals.connection.send(
    "replayCreate",
    {
      source: {
        type: "saved",
        gameId,
      },
      visibility: replayVisibility(shared),
    },
    () => {
      setOpening(undefined);
    },
  );
}
