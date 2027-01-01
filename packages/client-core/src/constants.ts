import type { Rank } from "@hanabi-live/game";
import { START_CARD_RANK } from "@hanabi-live/game";

// Time constants

/** How long an element takes to fade, grow, or shrink in or out, in milliseconds. */
export const FADE_TIME_MS = 350;

/** The opacity of a lobby element that is disabled or inactive. */
export const DIMMED_OPACITY = 0.3;

/** The time left at which the current player hears the low-time warning on every tick. */
export const LOW_TIME_WARNING_SECONDS = 10;

/** What follows our name to name a table when we do not choose a name. */
export const DEFAULT_TABLE_NAME_SUFFIX = "'s table";

/** The repository of the site's code. */
export const GITHUB_URL = "https://github.com/Hanabi-Live/hanabi-live";

/** The folder of the site's manual, followed by a page such as "/features.md". */
export const DOCS_URL = `${GITHUB_URL}/blob/main/docs`;

/** The video that teaches the rules of the game. */
export const RULES_VIDEO_URL = "https://www.youtube.com/watch?v=VrFCekQb4nY";

/** The H-Group convention guide. */
export const H_GROUP_URL = "https://hanabi.github.io";

/** Where each level of the H-Group convention guide is, followed by the level number. */
export const H_GROUP_LEVEL_URL_PREFIX = `${H_GROUP_URL}/level-`;

/** What a cell or a statistic shows when it has no value, such as no score. */
export const NONE_TEXT = "\u{2013}";

/** A space where the browser does not break the line. */
export const NO_BREAK_SPACE = "\u{A0}";

/** How the start card's rank is written on cards, in notes, and in the morph dialog. */
export const START_CARD_RANK_LABEL = "S";

/** How a rank is written on cards, such as "1" or "S". */
export function getRankLabel(rank: Rank): string {
  return rank === START_CARD_RANK ? START_CARD_RANK_LABEL : String(rank);
}

/**
 * The `localStorage` keys that remember lobby and chat inputs, the `animations()` console command,
 * and the account settings that a page needs before the server sends them, between visits.
 */
export const LOCAL_STORAGE_KEY = {
  CHAT_WINDOW_WIDTH: "chatWindowWidth",
  CHAT_WINDOW_HEIGHT: "chatWindowHeight",
  CHAT_WINDOW_RIGHT: "chatWindowRight",
  CHAT_WINDOW_TOP: "chatWindowTop",
  CREATE_TABLE_NAME: "createTableName",
  CREATE_TABLE_PASSWORD: "createTablePassword",
  JOIN_TABLE_PASSWORD: "joinTablePassword",
  REDUCED_MOTION: "reducedMotion",
  REPLAY_ANIMATIONS: "replayAnimations",

  /** It must match "server/templates/theme-init.html". */
  THEME: "theme",
  TYPED_CHAT_HISTORY: "typedChatHistory",
  WATCH_REPLAY_ID: "watchReplayId",
  WATCH_REPLAY_JSON: "watchReplayJson",
  WATCH_REPLAY_SOURCE: "watchReplaySource",
  WATCH_REPLAY_SPOILER_FREE: "watchReplaySpoilerFree",
  WATCH_REPLAY_VISIBILITY: "watchReplayVisibility",
} as const;

/** The site paths that the client navigates to, links to, or reads from the address bar. */
export const PATH = {
  LOBBY: "/lobby",
  CREATE_TABLE: "/create-table",
  PRE_GAME: "/pre-game",
  GAME: "/game",
  REPLAY: "/replay",
  SHARED_REPLAY: "/shared-replay",
  HISTORY: "/history",
  SEED: "/seed",
  PROFILE: "/profile",
  PASSWORD_RESET: "/password-reset",
} as const;

/** The lobby address hash of the history screen. */
export const HISTORY_HASH = "#history";
