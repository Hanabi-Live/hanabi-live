import { globals } from "@hanabi-live/client-core/Globals.ts";
import { replayVisibility } from "../replayVisibility.ts";

/** Whether the server is still opening a replay that `watchReplay` asked for. */
let opening = false;

/**
 * Opens the replay of a game from the history. The history stays until the replay opens. Leaving a
 * shared replay goes to the lobby (see "hide" in "client-game/src/main.ts").
 *
 * Clicks while the server opens a replay do nothing. Otherwise a double-click would open two
 * replays, and the first shared one would stay in the lobby.
 */
export function watchReplay(gameId: number, shared: boolean): void {
  if (opening) {
    return;
  }

  opening = true;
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
      opening = false;
    },
  );
}
