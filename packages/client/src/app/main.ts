// This is the main entry point for the client code. The client code is split up into multiple files
// and then bundled together as a single JavaScript file to serve to end-users.

import "../zodConfig.ts"; // eslint-disable-line import-x/no-unassigned-import

import { globals } from "../Globals.ts";
import { Loader } from "../Loader.ts";
import * as chat from "../chat.ts";
import { HISTORY_HASH, PATH } from "../constants.ts";
import { initErrorListener } from "../errors.ts";
import { backToLobby } from "../game/backToLobby.ts";
import * as gameChat from "../game/chat.ts";
import * as game from "../game/main.ts";
import { replayActivityInit } from "../game/replayActivity.ts";
import * as lobbyHistory from "../lobby/history.ts";
import { getOtherScoresSeed } from "../lobby/historyHash.ts";
import { lobbyIdleInit } from "../lobby/lobbyIdleInit.ts";
import { lobbyKeyboardInit } from "../lobby/lobbyKeyboardInit.ts";
import * as lobbyLogin from "../lobby/login.ts";
import * as lobbyPregame from "../lobby/pregame/pregame.ts";
import * as modals from "../modals.ts";
import {
  cacheReducedMotion,
  loadCachedReducedMotion,
} from "../reducedMotionCache.ts";
import * as sounds from "../sounds.ts";
import { store } from "../store.ts";
import * as tooltips from "../tooltips.ts";
import { allowTranslators } from "../translators.ts";
import { Screen } from "../types/Screen.ts";
import { setBrowserAddressBarPath } from "../utils.ts";
import { mountApp } from "./App.tsx";

// Console commands for development.
import { addGameChatCommands } from "../game/gameChatCommands.ts";
import { scrollLobbyChatToBottom } from "../lobby/chat/LobbyChat.tsx";
import { addLobbyChatBox } from "../lobby/chat/lobbyChatBox.ts";
import { addPregameChatBox } from "../lobby/pregame/pregameChatBox.ts";
import { addPregameChatCommands } from "../lobby/pregameChatCommands.ts";
import "../lobby/users/fakeBot.ts"; // eslint-disable-line import-x/no-unassigned-import
import { connectStartupScreen } from "../startupScreen.ts";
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
  chat.init();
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
  tooltips.initGame();
  lobbyIdleInit();
  replayActivityInit();
  lobbyKeyboardInit();
  sounds.init();

  // Start preloading some images that we will need for when a game starts.
  globals.loader = new Loader();

  // Now that the UI is initialized, automatically login if the user has cached credentials.
  lobbyLogin.automaticLogin(websocketInit);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
