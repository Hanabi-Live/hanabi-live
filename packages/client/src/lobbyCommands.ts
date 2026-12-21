// We will receive WebSocket messages / commands from the server that tell us to do things.

import { chatDraftMovedToGame } from "@hanabi-live/client-core/chatDraftsSlice.ts";
import { PATH } from "@hanabi-live/client-core/constants.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import { getTableId } from "@hanabi-live/client-core/joinedTable.ts";
import * as modals from "@hanabi-live/client-core/modals.ts";
import { noticeHtml } from "@hanabi-live/client-core/notice.ts";
import { ServerHandlers } from "@hanabi-live/client-core/serverHandlers.ts";
import {
  blockedChanged,
  friendsChanged,
  joinedTableChanged,
  recentVariantsChanged,
  settingsChanged,
  userIdChanged,
  usernameChanged,
} from "@hanabi-live/client-core/sessionSlice.ts";
import * as sounds from "@hanabi-live/client-core/sounds.ts";
import { SoundType } from "@hanabi-live/client-core/SoundType.ts";
import * as startupScreen from "@hanabi-live/client-core/startupScreen.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import {
  tableChanged,
  tableGone,
  tablesListed,
} from "@hanabi-live/client-core/tablesSlice.ts";
import * as theme from "@hanabi-live/client-core/theme.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { typingCleared } from "@hanabi-live/client-core/typingSlice.ts";
import {
  userChanged,
  userLeft,
  usersListed,
} from "@hanabi-live/client-core/usersSlice.ts";
import { setBrowserAddressBarPath } from "@hanabi-live/client-core/utils.ts";
import { getClassicScreen } from "@hanabi-live/client-game/classicScreen.ts";
import * as gameMain from "@hanabi-live/client-game/main.ts";
import { lobbyChatIntroEnded } from "@hanabi-live/client-lobby/chat/lobbyChatSlice.ts";
import * as lobbyLogin from "@hanabi-live/client-lobby/login.ts";
import {
  shouldPlayAwayJoinSound,
  shouldPlayJoinSound,
} from "@hanabi-live/client-lobby/pregame/joinSound.ts";
import * as pregame from "@hanabi-live/client-lobby/pregame/pregame.ts";
import {
  gameChanged,
  startGameCooldownChanged,
} from "@hanabi-live/client-lobby/pregame/pregameSlice.ts";
import * as url from "@hanabi-live/client-lobby/url.ts";
import type { ServerEventData, TableId } from "@hanabi-live/data";
import { setTabAccount } from "@hanabi-live/data";
import { addVariant } from "@hanabi-live/game";

/** How long the start game button stays disabled after the player count changes. */
const START_GAME_BUTTON_DISABLED_MILLISECONDS = 500;

let startGameCooldownTimeout: ReturnType<typeof setTimeout> | undefined;

// Define a command handler map.
export const lobbyCommands = new ServerHandlers();

lobbyCommands.set("lobbyStatus", (data) => {
  if (data.type !== "loading") {
    store.dispatch(lobbyChatIntroEnded());
  }
  if (data.type === "error") {
    modals.showWarning(noticeHtml(data));
  }
});

lobbyCommands.set("recentVariants", (data) => {
  store.dispatch(recentVariantsChanged(data.recipes));
});

lobbyCommands.set("blocked", (data) => {
  store.dispatch(blockedChanged(data.blocked));
});

lobbyCommands.set("friends", (data) => {
  // The server has sent us a new list of our friends; store this locally.
  store.dispatch(friendsChanged([...data.friends]));

  // Since our list of friends has changed, we need to redraw the spectators of the game so that
  // users that happen to be our friends will be shown in the correct color.
  const state = store.getState().game.current;
  if (
    state !== undefined
    && store.getState().session.screen === Screen.Game
    && globals.ui !== undefined
  ) {
    getClassicScreen()?.onSpectatorsChanged({
      spectators: state.spectators,
      finished: state.finished,
    });
  }
});

lobbyCommands.set("pregame", (data) => {
  // A message about the table that we just left can still be on its way. It must not put us back at
  // that table, or replace the pre-game of the table that we joined after it.
  if (data.tableId === globals.leftTableId) {
    return;
  }

  // The pre-game screen reads the variant by its recipe, and the client knows only the variants
  // whose rules the server sent.
  addVariant(data.variant);

  const previous = store.getState().pregame.game;
  const previousPlayers = previous?.players;
  if (
    shouldPlayJoinSound(
      previous,
      data,
      store.getState().session.userId,
      Date.now(),
    )
  ) {
    sounds.play(SoundType.SomeoneJoined);
  }
  store.dispatch(gameChanged(data));
  store.dispatch(joinedTableChanged(data.tableId));
  if (previousPlayers?.length === data.players.length) {
    return;
  }

  // Disable the start game button for a short time after the player count changes.
  clearTimeout(startGameCooldownTimeout);
  store.dispatch(startGameCooldownChanged(true));
  startGameCooldownTimeout = setTimeout(() => {
    store.dispatch(startGameCooldownChanged(false));
  }, START_GAME_BUTTON_DISABLED_MILLISECONDS);
});

lobbyCommands.set("tableJoined", (data) => {
  // The server sent this to everyone at the table before it read that we left, such as when the
  // game started. It must not take us back to the table.
  if (data.tableId === globals.leftTableId) {
    return;
  }

  // After a reconnect, the server takes us back to the pre-game that we still show.
  const stillShown =
    store.getState().session.screen === Screen.PreGame
    && getTableId() === data.tableId;

  // Record the table ID for later.
  store.dispatch(joinedTableChanged(data.tableId));
  globals.spectatingInsteadTableId = undefined;

  // Transition between screens.
  if (data.stage === "pregame") {
    startupScreen.leave();
    // The leader of a shared replay remade the table. The server moves us from the replay to the
    // pre-game without "tableLeft", so that the lobby does not show in between.
    if (store.getState().session.screen === Screen.Game) {
      gameMain.hide();
      // The server does not say that the people in the replay stopped typing.
      store.dispatch(typingCleared());
    }
    pregame.show(stillShown);
    return;
  }
  if (
    data.stage !== "replay"
    && store.getState().session.screen === Screen.PreGame
  ) {
    store.dispatch(chatDraftMovedToGame());
    pregame.hide(false);
  }
  // The leader of a shared replay restarted the game. The game screen stays, and shows the new
  // game.
  if (
    data.stage === "justStarted"
    && store.getState().session.screen === Screen.Game
  ) {
    store.dispatch(typingCleared());
  }
  gameMain.show(data.stage === "justStarted");
});

// Received when we leave a table, or when the server takes us out of one, such as when the owner
// kicks us or the table fails.
lobbyCommands.set("tableLeft", (data) => {
  // We left the table as a player to spectate it, so we stay on its pre-game screen.
  if (data.tableId === globals.spectatingInsteadTableId) {
    globals.spectatingInsteadTableId = undefined;
    return;
  }
  // After we leave a table ourselves, we have already returned to the lobby or a history screen,
  // and we may have joined another table since.
  if (data.tableId !== getTableId()) {
    return;
  }
  if (store.getState().session.screen === Screen.PreGame) {
    pregame.hide();
  } else if (store.getState().session.screen === Screen.Game) {
    // The URL of the game must not stay, or the next reconnect or refresh opens it again.
    setBrowserAddressBarPath(PATH.LOBBY);
    gameMain.hide();
    // The server does not say that the people at the table stopped typing.
    store.dispatch(typingCleared());
  }
  store.dispatch(joinedTableChanged(undefined));
});

// Received by the client when a table is created or modified.
lobbyCommands.set("table", (data) => {
  // At the pre-game that we look at, the "pregame" message plays the join sound.
  const state = store.getState();
  if (
    getTableId() !== data.tableId
    && shouldPlayAwayJoinSound(
      state.tables.entities[data.tableId],
      data,
      state.session.username,
      Date.now(),
    )
  ) {
    sounds.play(SoundType.SomeoneJoined);
  }
  store.dispatch(tableChanged(data));
});

// Received by the client when a table no longer has any members present.
lobbyCommands.set("tableRemoved", (data) => {
  store.dispatch(tableGone(data.tableId));

  // If we were spectating the pre-game of this table, return to the lobby.
  if (
    store.getState().session.screen === Screen.PreGame
    && getTableId() === data.tableId
  ) {
    pregame.hide();
    store.dispatch(joinedTableChanged(undefined));
  }

  // If we followed a link to this table, it no longer exists, so stay in the lobby.
  if (store.getState().session.screen === Screen.Lobby) {
    url.leaveTableLink(data.tableId);
  }
});

// Received by the client when a user connects or has a new status.
lobbyCommands.set("user", (data) => {
  store.dispatch(userChanged(data));
});

lobbyCommands.set("userRemoved", (data) => {
  store.dispatch(userLeft(data.userId));
});

// Received by the client upon first connecting.
lobbyCommands.set("welcome", (data) => {
  welcome(data, false);
});

/**
 * Handles the "welcome" of a connection that came back while we were not on the game screen. We
 * stay where we were: a short drop is no reason to go back to a table that we left for the lobby.
 * Only the pre-game that we still show goes on.
 */
export function welcomeAfterReconnect(data: ServerEventData["welcome"]): void {
  welcome(data, true);
}

/** Takes our account's settings and lists, and the users and tables, from a "welcome". */
export function applyWelcome(data: ServerEventData["welcome"]): void {
  globals.muted = data.muted;
  store.dispatch(settingsChanged(data.settings));
  theme.setDarkMode(data.settings.darkMode);
  store.dispatch(friendsChanged(data.friends));
  store.dispatch(blockedChanged(data.blocked));
  store.dispatch(usersListed(data.users));
  store.dispatch(tablesListed(data.tables));
}

function welcome(data: ServerEventData["welcome"], reconnect: boolean) {
  // Store some variables (mostly relating to our user account).
  store.dispatch(userIdChanged(data.userId));
  setTabAccount(data.userId);
  store.dispatch(usernameChanged(data.username)); // We might have logged in with a different stylization
  applyWelcome(data);

  // Download what a game needs while we are in the lobby. The page does not download it before the
  // login, so that it does not slow down the first load. The New UI uses none of the classic
  // screen's images.
  sounds.preload(data.settings.volume);
  if (!data.settings.newUi) {
    globals.preloadImages();
  }

  // When the page loads and we go to a table, the login screen's wait stays up until the table
  // shows. A first-time user goes to the tutorial, which a reconnect does not end. An account is
  // still new for some seconds, so a reconnect in the lobby must not show the tutorial again.
  const loginPage = store.getState().login.page;
  if (loginPage === "login" && !data.firstTimeUser) {
    startupScreen.wait();
  } else if (loginPage !== "tutorial") {
    lobbyLogin.hide(data.firstTimeUser && loginPage === "login");
  }

  // After a reconnect, we can still show the pre-game of a table. The server took us out of it.
  const pregameTableId =
    store.getState().session.screen === Screen.PreGame
      ? getTableId()
      : undefined;
  function stayInLobby(refused: boolean) {
    startupScreen.leave();
    // A request that did not reach the server goes again after the next reconnect.
    if (refused) {
      leaveStalePregame(pregameTableId);
    }
  }

  // Go to the table that we were at before we disconnected, or somewhere specific if we have
  // entered a specific URL. If the server refuses, we stay in the lobby. A URL that still names a
  // table is one that we did not get to yet, such as when the connection closed first.
  const returnTo = reconnect
    ? {
        ...data,
        playingAtTables: data.playingAtTables.filter(
          (tableId) => tableId === pregameTableId,
        ),
        spectatingAtTables: data.spectatingAtTables.filter(
          (table) => table.tableId === pregameTableId,
        ),
      }
    : data;
  if (reconnect) {
    globals.resendDroppedUnattend(
      data.spectatingAtTables.map((table) => table.tableId),
    );
  }
  if (!url.parseAndGoto(data, stayInLobby, returnTo)) {
    stayInLobby(true);
  }
}

/**
 * Leaves the pre-game screen of a table that the server did not take us back to, such as when its
 * game started without us. Otherwise, the screen would show a table that we are not at.
 */
function leaveStalePregame(tableId: TableId | undefined) {
  if (
    store.getState().session.screen !== Screen.PreGame
    || getTableId() !== tableId
  ) {
    return;
  }
  pregame.hide();
  store.dispatch(joinedTableChanged(undefined));
}
