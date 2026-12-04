// The Hanabi game UI.

import { chatDraftChanged } from "@hanabi-live/client-core/chatDraftsSlice.ts";
import { HISTORY_HASH, PATH } from "@hanabi-live/client-core/constants.ts";
import {
  fadeIn,
  hideElement,
  holdElement,
  releaseElement,
  revealElement,
  showElement,
} from "@hanabi-live/client-core/elementVisibility.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import * as modals from "@hanabi-live/client-core/modals.ts";
import { screenChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import * as startupScreen from "@hanabi-live/client-core/startupScreen.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import * as tooltips from "@hanabi-live/client-core/tooltips.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import {
  getHtmlElement,
  setBrowserAddressBarPath,
} from "@hanabi-live/client-core/utils.ts";
import { setHideGameScreen } from "./backToLobby.ts";
import { getClassicScreen, withClassicScreen } from "./classicScreen.ts";
import * as clock from "./clock.ts";
import { CLASSIC_MAX_SUITS, CLASSIC_MAX_SUITS_MESSAGE } from "./constants.ts";
import { gameChatCleared } from "./gameChatSlice.ts";
import { loadGameInit } from "./gameCommands.ts";
import { releaseGameObservers } from "./gameObservers.ts";
import * as gameSession from "./gameSession.ts";
import { gameCleared } from "./gameSlice.ts";
import * as keyboard from "./keyboard.ts";
import * as newUi from "./newUi/newUi.ts";
import { setPlayStartSound } from "./soundEffects.ts";

/** The history screen's address (such as "#history"), if a replay was opened from one. */
let historyHash = "";

/** The screen that a game or replay returns to: the lobby, or the history screen it came from. */
let screenBeforeGame = Screen.Lobby;

/**
 * Counts the games that the game screen showed. The classic screen loads while the game is open, so
 * it checks that the same game is still open when it has loaded.
 */
let shownGames = 0;

/** Whether the game that was shown as the given count is still open. */
function isShown(game: number): boolean {
  return game === shownGames && gameSession.isOpen();
}

export function init(): void {
  setHideGameScreen(hide);

  const gameElement = getHtmlElement("#game");
  for (const type of ["mouseenter", "mouseleave"]) {
    gameElement.addEventListener(type, () => {
      if (globals.ui !== undefined) {
        globals.ui.focusLost();
      }
    });
  }
}

/** Keeps the browser's menu from opening when a player right-clicks the game screen. */
function preventContextMenu(event: MouseEvent) {
  event.preventDefault();
}

export function show(justStarted: boolean): void {
  // A new table can open while the previous game is still open, such as when a replay's leader
  // returns the table to its pre-game and starts a new game. Until the new classic screen draws its
  // canvas, the old canvas stays on the page, and its cards read the new game's state.
  if (gameSession.isOpen()) {
    closeGame();
  }

  // After a reconnect, the game opens again while its screen still shows. Then the screen to return
  // to stays the same.
  const { screen } = store.getState().session;
  if (screen !== Screen.Game) {
    const { hash, pathname } = globalThis.location;
    historyHash =
      pathname === PATH.LOBBY && hash.startsWith(HISTORY_HASH) ? hash : "";
    screenBeforeGame = screen;
  }

  tooltips.clearPlayerTimeTooltips();
  store.dispatch(screenChanged(Screen.Game));
  document.body.dataset["screen"] = "game";
  // When the page loads, the login screen's wait stays up while the game draws itself out of sight.
  // "revealHeldGame" shows it.
  const held = startupScreen.isWaiting();
  if (!held) {
    hideElement(getHtmlElement("#page-wrapper")); // We can't fade this out as it will overlap
  }
  store.dispatch(gameChatCleared()); // Clear the in-game chat box of any previous content
  document.body.addEventListener("contextmenu", preventContextMenu);

  // Every time a new game is opened, the UI is rebuilt from scratch.
  gameSession.openGame();
  shownGames++;
  const game = shownGames;
  clock.reset();
  setPlayStartSound(justStarted);
  const classic = getClassicScreen();
  if (classic === undefined) {
    store.dispatch(gameCleared());
  } else {
    classic.resetGlobals();
  }
  const { newUi: usesNewUi } = store.getState().session.settings;
  if (usesNewUi) {
    newUi.mount();
  } else {
    fadeIn(getHtmlElement("#game"));
  }
  if (held) {
    holdElement(getHtmlElement("#game-new-ui"));
    holdElement(getHtmlElement("#game"));
  }

  // Request what we need to start drawing the UI, such as the number of players and the variant. We
  // request the game's state once the UI is drawn.
  const { connection } = globals;
  const joinedTableId = getJoinedTableId();
  if (usesNewUi) {
    loadGameInit(connection, joinedTableId, showNewUiInsteadOfClassic);
    return;
  }
  withClassicScreen((loaded) => {
    if (!isShown(game)) {
      return;
    }
    globals.ui = new loaded.HanabiUi();
    loadGameInit(connection, joinedTableId, showNewUiInsteadOfClassic);
  });
}

/**
 * Replaces the login screen with the game that `show` drew out of sight, once it shows its state.
 */
export function revealHeldGame(): void {
  hideElement(getHtmlElement("#page-wrapper"));
  revealElement(getHtmlElement("#game-new-ui"));
  revealElement(getHtmlElement("#game"));
}

/** Shows the redesigned game screen in place of the classic one, for the rest of this game. */
function showNewUi() {
  // The new screen has its own chat panel, which takes the chat box from the classic chat window.
  hideElement(getHtmlElement("#game-chat-modal"));
  hideElement(getHtmlElement("#game"));
  newUi.mount();
}

/** Shows the New UI for a game that the classic screen has no room for, and says why. */
function showNewUiInsteadOfClassic() {
  globals.ui?.destroy();
  globals.ui = undefined;
  showNewUi();
  modals.showWarning(CLASSIC_MAX_SUITS_MESSAGE);
}

/** Shows the classic game screen in place of the new one, for the rest of this game. */
function switchToClassic() {
  if (gameSession.currentVariant().suits.length > CLASSIC_MAX_SUITS) {
    modals.showWarning(CLASSIC_MAX_SUITS_MESSAGE);
    return;
  }
  const game = shownGames;
  withClassicScreen((classic) => {
    // React cannot render again while it is rendering, so wait until it finishes.
    setTimeout(() => {
      if (!isShown(game) || !store.getState().newUi.shown) {
        return;
      }

      newUi.unmount();
      showElement(getHtmlElement("#game"));
      classic.buildForOpenGame();
    }, 0);
  });
}

/** Swaps the open game between the classic screen and the New UI. */
export function swapUi(): void {
  if (store.getState().newUi.shown) {
    switchToClassic();
  } else {
    showNewUi();
  }
}

/**
 * Closes the open game without leaving the game screen: it stops the game's observers and clocks,
 * and removes the classic screen.
 */
export function closeGame(): void {
  // A prompt or a confirmation of the game must not answer the next game on this screen.
  modals.closeModalOfScreen(Screen.Game);
  gameSession.closeGame();
  releaseGameObservers();
  clock.reset();
  keyboard.destroy();
  if (globals.ui === undefined) {
    return;
  }

  globals.ui.destroy();
  globals.ui = undefined;
}

/** Leaves the game screen for the screen that was open before it. */
export function hide(): void {
  // The game can close before it shows, such as when its table ends.
  startupScreen.leave();
  modals.closeIdleWarning();

  // We could be going back to one of the history screens, since we can enter a solo replay from
  // them. We leave the history to watch a shared replay with others, so it goes to the lobby. (The
  // history stays until the shared replay opens, so that the lobby does not show in between.)
  const shared = store.getState().game.current?.replay.shared !== undefined;
  store.dispatch(
    screenChanged(
      !shared
        && (screenBeforeGame === Screen.History
          || screenBeforeGame === Screen.HistoryOtherScores)
        ? screenBeforeGame
        : Screen.Lobby,
    ),
  );
  if (
    historyHash !== ""
    && store.getState().session.screen !== Screen.Lobby
    && globalThis.location.pathname === PATH.LOBBY
  ) {
    setBrowserAddressBarPath(PATH.LOBBY, historyHash);
  }
  document.body.dataset["screen"] = "lobby";

  // What we typed belongs to this table, so it does not carry over to the next one.
  store.dispatch(
    chatDraftChanged({
      room: "game",
      text: "",
    }),
  );

  newUi.unmount();
  closeGame();
  releaseElement(getHtmlElement("#game-new-ui"));
  releaseElement(getHtmlElement("#game"));

  hideElement(getHtmlElement("#game")); // We can't fade this out as it will overlap
  document.body.removeEventListener("contextmenu", preventContextMenu);
  fadeIn(getHtmlElement("#page-wrapper"));

  // Make sure that there are not any game-related modals showing.
  hideElement(getHtmlElement("#game-chat-modal"));

  // Make sure that there are not any game-related tooltips showing.
  tooltips.closeAllTooltips();

  for (const listener of hiddenListeners) {
    listener();
  }
}

/** The functions to call when the game screen gives way to the screen before it. */
const hiddenListeners: Array<() => void> = [];

/**
 * Calls the function each time the game screen gives way to the screen before it, after the page
 * shows that screen. The app uses it to show the newest lines of the lobby chat.
 */
export function onHidden(listener: () => void): void {
  hiddenListeners.push(listener);
}
