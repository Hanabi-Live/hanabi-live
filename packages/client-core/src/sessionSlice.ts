// State about our own session. React components read it with `useAppSelector`, and other code reads
// it with `store.getState()`.

import type { Settings, TableId, UserId } from "@hanabi-live/data";
import { defaultSettings } from "@hanabi-live/data";
import { BASIC_VARIANT_RECIPES, MAX_RECENT_VARIANTS } from "@hanabi-live/game";
import type { PayloadAction } from "@reduxjs/toolkit";
import { createSlice } from "@reduxjs/toolkit";
import type { LobbyPage } from "./types/LobbyPage.ts";
import type { LobbyPanel } from "./types/LobbyPanel.ts";
import { Screen } from "./types/Screen.ts";

/** The screens that a lobby page, such as "Create Game" or "Settings", can replace. */
type ScreenWithPages = Screen.Lobby | Screen.PreGame;

function hasPages(screen: Screen): screen is ScreenWithPages {
  return screen === Screen.Lobby || screen === Screen.PreGame;
}

/**
 * The screen that shows, and the lobby page that replaces it. Only the lobby and the pre-game have
 * pages, and a page closes when the screen changes.
 */
type ScreenState =
  | {
      readonly screen: ScreenWithPages;
      readonly lobbyPage: LobbyPage | undefined;
    }
  | {
      readonly screen: Exclude<Screen, ScreenWithPages>;
      readonly lobbyPage: undefined;
    };

type SessionState = ScreenState & {
  /** `undefined` until the server's "welcome" message arrives. */
  readonly userId: UserId | undefined;
  readonly username: string;
  readonly friends: readonly string[];

  /** The users whom we have blocked. */
  readonly blocked: readonly string[];
  readonly settings: Settings;

  /**
   * The recipes of the variants of our last games, newest first, without the basic ones. "Create
   * Game" offers them.
   */
  readonly recentVariants: readonly string[];

  /** The table that we are joined to, if any (see "joinedTable.ts"). */
  readonly tableId: TableId | undefined;

  /** The half of the lobby that small screens show. */
  readonly lobbyPanel: LobbyPanel;

  /** Whether we asked the server to create a table and it has not answered yet. */
  readonly creatingTable: boolean;

  /** Whether the error modal is showing, which the page cannot recover from. */
  readonly errorOccurred: boolean;

  /**
   * Whether the connection to the server dropped and the client is getting it back. Until it does,
   * the server receives nothing that the player sends.
   */
  readonly reconnecting: boolean;

  /**
   * Whether the server said that it restarts, before the connection dropped. It stays until the
   * client is connected again.
   */
  readonly serverRestarting: boolean;
};

// A function, so that the type of the state is the whole union and not the login screen's part.
function getInitialState(): SessionState {
  return {
    userId: undefined,
    username: "",
    friends: [],
    blocked: [],
    settings: defaultSettings,
    recentVariants: [],
    screen: Screen.Login,
    tableId: undefined,
    lobbyPage: undefined,
    lobbyPanel: "tables",
    creatingTable: false,
    errorOccurred: false,
    reconnecting: false,
    serverRestarting: false,
  };
}

const sessionSlice = createSlice({
  name: "session",
  initialState: getInitialState,
  reducers: {
    userIdChanged(state, action: PayloadAction<UserId | undefined>) {
      state.userId = action.payload;
    },
    usernameChanged(state, action: PayloadAction<string>) {
      state.username = action.payload;
    },
    friendsChanged(state, action: PayloadAction<readonly string[]>) {
      state.friends = [...action.payload];
    },
    blockedChanged(state, action: PayloadAction<readonly string[]>) {
      state.blocked = [...action.payload];
    },
    settingsChanged(state, action: PayloadAction<Settings>) {
      state.settings = action.payload;
    },
    recentVariantsChanged(state, action: PayloadAction<readonly string[]>) {
      state.recentVariants = [...action.payload];
    },

    /** We started to play a game of this variant, so it becomes the newest recent variant. */
    variantPlayed(state, action: PayloadAction<string>) {
      const recipe = action.payload;
      if ((BASIC_VARIANT_RECIPES as readonly string[]).includes(recipe)) {
        return;
      }
      state.recentVariants = [
        recipe,
        ...state.recentVariants.filter((recent) => recent !== recipe),
      ].slice(0, MAX_RECENT_VARIANTS);
    },
    screenChanged(state, action: PayloadAction<Screen>) {
      if (state.screen === action.payload) {
        return;
      }
      Object.assign(state, {
        screen: action.payload,
        lobbyPage: undefined,
      } satisfies ScreenState);
    },
    joinedTableChanged(state, action: PayloadAction<TableId | undefined>) {
      state.tableId = action.payload;
    },

    /** A page shows only over the lobby and the pre-game. Elsewhere, the action does nothing. */
    lobbyPageChanged(state, action: PayloadAction<LobbyPage | undefined>) {
      if (hasPages(state.screen)) {
        Object.assign(state, {
          screen: state.screen,
          lobbyPage: action.payload,
        } satisfies ScreenState);
      }
    },
    lobbyPanelChanged(state, action: PayloadAction<LobbyPanel>) {
      state.lobbyPanel = action.payload;
    },
    creatingTableChanged(state, action: PayloadAction<boolean>) {
      state.creatingTable = action.payload;
    },
    errorOccurredChanged(state, action: PayloadAction<boolean>) {
      state.errorOccurred = action.payload;
    },
    reconnectingChanged(state, action: PayloadAction<boolean>) {
      state.reconnecting = action.payload;
      if (!action.payload) {
        state.serverRestarting = false;
      }
    },
    serverRestartStarted(state) {
      state.serverRestarting = true;
    },
  },
});

export const {
  userIdChanged,
  usernameChanged,
  friendsChanged,
  blockedChanged,
  settingsChanged,
  recentVariantsChanged,
  variantPlayed,
  screenChanged,
  joinedTableChanged,
  lobbyPageChanged,
  lobbyPanelChanged,
  creatingTableChanged,
  errorOccurredChanged,
  reconnectingChanged,
  serverRestartStarted,
} = sessionSlice.actions;
export const sessionReducer = sessionSlice.reducer;
