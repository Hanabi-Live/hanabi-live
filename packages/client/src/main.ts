// The client's entry point. The build bundles the client into one file, except for the game
// screens, which load when a game first shows them (see "lazyScreens.test.ts").

import "@hanabi-live/client-core/zodConfig.ts"; // eslint-disable-line import-x/no-unassigned-import

import { globals } from "@hanabi-live/client-core/Globals.ts";
import * as chatCompletion from "@hanabi-live/client-core/chatCompletion.ts";
import * as chatInput from "@hanabi-live/client-core/chatInput.ts";
import { HISTORY_HASH, PATH } from "@hanabi-live/client-core/constants.ts";
import * as modals from "@hanabi-live/client-core/modals.ts";
import {
  cacheReducedMotion,
  loadCachedReducedMotion,
} from "@hanabi-live/client-core/reducedMotionCache.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { allowTranslators } from "@hanabi-live/client-core/translators.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { setBrowserAddressBarPath } from "@hanabi-live/client-core/utils.ts";
import { backToLobby } from "@hanabi-live/client-game/backToLobby.ts";
import * as gameChat from "@hanabi-live/client-game/chat.ts";
import * as game from "@hanabi-live/client-game/main.ts";
import { replayActivityInit } from "@hanabi-live/client-game/replayActivity.ts";
import * as lobbyHistory from "@hanabi-live/client-lobby/history.ts";
import { getOtherScoresSeed } from "@hanabi-live/client-lobby/historyHash.ts";
import { lobbyIdleInit } from "@hanabi-live/client-lobby/lobbyIdleInit.ts";
import { lobbyKeyboardInit } from "@hanabi-live/client-lobby/lobbyKeyboardInit.ts";
import * as lobbyLogin from "@hanabi-live/client-lobby/login.ts";
import * as lobbyPregame from "@hanabi-live/client-lobby/pregame/pregame.ts";
import { mountApp } from "./App.tsx";
import { initErrorListener } from "./errors.ts";

// Console commands for development.
import { connectStartupScreen } from "@hanabi-live/client-core/startupScreen.ts";
import { addGameChatCommands } from "@hanabi-live/client-game/gameChatCommands.ts";
import { scrollLobbyChatToBottom } from "@hanabi-live/client-lobby/chat/LobbyChat.tsx";
import { addLobbyChatBox } from "@hanabi-live/client-lobby/chat/lobbyChatBox.ts";
import { addPregameChatBox } from "@hanabi-live/client-lobby/pregame/pregameChatBox.ts";
import { addPregameChatCommands } from "@hanabi-live/client-lobby/pregameChatCommands.ts";
import "@hanabi-live/client-lobby/users/fakeBot.ts"; // eslint-disable-line import-x/no-unassigned-import
import { websocketInit } from "./websocketInit.ts";

initErrorListener();
allowTranslators();
loadCachedReducedMotion();
cacheReducedMotion();

/** Starts the client once the page has loaded. */
function init() {
  globalThis.addEventListener("popstate", () => {
    if (globalThis.location.pathname !== PATH.LOBBY) {
      globalThis.location.reload();
      return;
    }

    const { hash } = globalThis.location;
    if (store.getState().session.screen === Screen.Game) {
      backToLobby();
      setBrowserAddressBarPath(PATH.LOBBY, hash);
    } else if (store.getState().session.screen === Screen.PreGame) {
      lobbyPregame.hide(false);
      globals.unattendTable();
    }

    if (hash.startsWith(HISTORY_HASH)) {
      const seed = getOtherScoresSeed(hash);
      if (seed === undefined) {
        lobbyHistory.show();
      } else {
        lobbyHistory.showOtherScores(seed);
      }
    } else if (
      store.getState().session.screen === Screen.History
      || store.getState().session.screen === Screen.HistoryOtherScores
    ) {
      lobbyHistory.hide();
    }
  });

  // Set an event handler for when the entire window loses focus. Firefox can send this event while
  // a reducer runs, when Redux does not let us read the store. "globals.ui" exists only on the
  // classic game screen.
  globalThis.addEventListener("blur", () => {
    if (globals.ui !== undefined) {
      globals.ui.focusLost();
    }
  });

  // Now that the page has loaded, initialize and define the functionality of various UI elements.
  modals.init();
  mountApp();
  addLobbyChatBox();
  addPregameChatBox();
  gameChat.addGameChatBox();
  addGameChatCommands();
  addPregameChatCommands();
  chatCompletion.init();
  chatInput.init();
  game.init();
  connectStartupScreen({
    leaveLogin: () => {
      lobbyLogin.hide(false);
    },
    revealHeldGame: game.revealHeldGame,
  });
  // The lobby chat shows its newest lines when we come back from a game.
  game.onHidden(scrollLobbyChatToBottom);
  gameChat.init();
  lobbyIdleInit();
  replayActivityInit();
  lobbyKeyboardInit();

  // Now that the UI is initialized, automatically log in if the user has cached credentials.
  lobbyLogin.automaticLogin(websocketInit);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
