// Shows and hides the pre-game screen.

import { chatDraftChanged } from "@hanabi-live/client-core/chatDraftsSlice.ts";
import { PATH } from "@hanabi-live/client-core/constants.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import {
  creatingTableChanged,
  lobbyPanelChanged,
  screenChanged,
} from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { typingCleared } from "@hanabi-live/client-core/typingSlice.ts";
import { setBrowserAddressBarPath } from "@hanabi-live/client-core/utils.ts";
import * as lobbyPage from "../lobbyPage.ts";
import { gameChanged, pregameChatCleared } from "./pregameSlice.ts";

/**
 * Shows the pre-game screen. With `stillShown`, we already show this pre-game, and the server took
 * us back to it after a reconnect. Then the page that is open over it, such as "Change Game
 * Options", and the panel of a small screen stay as they are.
 */
export function show(stillShown = false): void {
  if (!stillShown) {
    lobbyPage.hide();
    store.dispatch(screenChanged(Screen.PreGame));

    // Small screens show the table first.
    store.dispatch(lobbyPanelChanged("tables"));
  }

  // Clear the pregame chat box of any previous content.
  store.dispatch(pregameChatCleared());

  // The "Create Game" button in the nav was disabled after we clicked the "Create" button, so
  // re-enable it now that we have received a message back from the server.
  store.dispatch(creatingTableChanged(false));

  // Set the browser address bar.
  setBrowserAddressBarPath(
    `${PATH.PRE_GAME}/${getJoinedTableId()}`,
    undefined,
    globalThis.location.pathname === PATH.LOBBY ? "push" : "replace",
  );
}

export function hide(updateUrl = true): void {
  lobbyPage.hide();

  // What we typed belongs to this table, so it does not carry over to the next one.
  store.dispatch(
    chatDraftChanged({
      room: "pregame",
      text: "",
    }),
  );
  store.dispatch(screenChanged(Screen.Lobby));

  // Small screens show the tables first.
  store.dispatch(lobbyPanelChanged("tables"));

  // Clear the typing list.
  store.dispatch(typingCleared());

  // We no longer see the table, so what we know about it is out of date.
  store.dispatch(gameChanged(undefined));

  // Set the browser address bar.
  if (updateUrl) {
    setBrowserAddressBarPath(PATH.LOBBY);
  }
}
