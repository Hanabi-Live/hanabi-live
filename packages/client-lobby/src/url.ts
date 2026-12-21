import {
  HISTORY_HASH,
  LOCAL_STORAGE_KEY,
  PATH,
} from "@hanabi-live/client-core/constants.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import { expand } from "@hanabi-live/client-core/hypoCompress.ts";
import * as modals from "@hanabi-live/client-core/modals.ts";
import { setReplayHypothetical } from "@hanabi-live/client-core/replayHypothetical.ts";
import { setBrowserAddressBarPath } from "@hanabi-live/client-core/utils.ts";
import type { ServerEventData, TableId } from "@hanabi-live/data";
import {
  DEFAULT_MAX_PLAYERS,
  gameIdSchema,
  tableIdSchema,
} from "@hanabi-live/data";
import type { PlayerIndex } from "@hanabi-live/game";
import { DEFAULT_VARIANT_RECIPE, isValidPlayerIndex } from "@hanabi-live/game";
import { parseIntSafe } from "complete-common";
import type * as z from "zod";
import { DEFAULT_TIME_CONTROL, getDefaultTableName } from "./createGameForm.ts";
import { parseGameJson } from "./gameJson.ts";
import * as history from "./history.ts";
import { getOtherScoresSeed } from "./historyHash.ts";
import { replayVisibility } from "./replayVisibility.ts";
import { sendReattend } from "./tables/tableActions.ts";

/** A "/replay" or "/shared-replay" path, as a regular expression. */
const REPLAY_PATH_PATTERN = `(?:${PATH.REPLAY}|${PATH.SHARED_REPLAY})`;

/** The server's answer to a request to go to a table. */
type GotoReply =
  { readonly ok: true } | { readonly ok: false; readonly refused: boolean };

/** Gets the server's answer to a request to go to a table. */
type OnReply = (reply: GotoReply) => void;

/**
 * Goes to the table or screen that the URL or the server names. Returns whether we asked the server
 * to take us to a table. `onRefused` runs if the server does not take us there. It gets whether the
 * server refused, rather than the request not reaching the server. Without a URL, we go back only
 * to the tables in `returnTo`.
 */
export function parseAndGoto(
  data: ServerEventData["welcome"],
  onRefused: (refused: boolean) => void,
  returnTo: ServerEventData["welcome"] = data,
): boolean {
  const requestedPath = globalThis.location.pathname;
  function onReply(reply: GotoReply) {
    if (reply.ok) {
      return;
    }
    // A refused URL leaves the address bar, so that a reconnect does not send it again. A request
    // that did not reach the server keeps its URL, so that it goes again after the next reconnect.
    if (reply.refused && globalThis.location.pathname === requestedPath) {
      setBrowserAddressBarPath(PATH.LOBBY);
    }
    onRefused(reply.refused);
  }

  // A link to a specific game or replay takes precedence over returning to the table that we were
  // at before we disconnected. (Custom paths are disabled for first-time users.)
  if (!data.firstTimeUser && gotoPath(data, onReply)) {
    return true;
  }

  // Otherwise, go back to the table that we were at. Do nothing else when we restore a lobby
  // history view.
  if (reconnectToTable(returnTo, onReply)) {
    return true;
  }
  if (!data.firstTimeUser && restoreLobbyHistoryView()) {
    return false;
  }

  // Otherwise, we will stay in the lobby.
  setBrowserAddressBarPath(PATH.LOBBY);
  return false;
}

/** Returns whether the server informed us of a table that we were at and we went back to it. */
function reconnectToTable(
  data: ServerEventData["welcome"],
  onReply: OnReply,
): boolean {
  // If the server has informed us that we are currently playing in an ongoing game, automatically
  // reconnect to that game.
  const firstTableId = data.playingAtTables[0];
  if (firstTableId !== undefined) {
    sendReattend(firstTableId, onReply);
    return true;
  }

  // If the server has informed us that we were previously spectating a table, automatically
  // spectate the newest one.
  const spectatedTable = data.spectatingAtTables[0];
  if (spectatedTable !== undefined) {
    globals.connection.send("tableSpectate", spectatedTable, onReply);
    return true;
  }

  return false;
}

/** Returns whether the URL path specifies somewhere to go and we went there. */
function gotoPath(data: ServerEventData["welcome"], onReply: OnReply): boolean {
  // Automatically create a table if we are using a "/create-table" URL.
  if (globalThis.location.pathname === PATH.CREATE_TABLE) {
    const urlParams = new URLSearchParams(globalThis.location.search);
    // Without a name, the table is named after us.
    const nameParam = urlParams.get("name")?.trim() ?? "";
    const name =
      nameParam === "" ? getDefaultTableName(data.username) : nameParam;
    // The server refuses a recipe that is not valid, and says why.
    const variantRecipe =
      urlParams.get("variantRecipe") ?? DEFAULT_VARIANT_RECIPE;
    const timeControl =
      urlParams.get("timed") === "true"
        ? {
            baseSeconds:
              parseIntSafe(urlParams.get("timeBaseSeconds") ?? "")
              ?? DEFAULT_TIME_CONTROL.baseSeconds,
            perTurnSeconds:
              parseIntSafe(urlParams.get("timePerTurnSeconds") ?? "")
              ?? DEFAULT_TIME_CONTROL.perTurnSeconds,
          }
        : undefined;
    const password = urlParams.get("password") ?? "";
    // A blank seed deals one that none of the players have played.
    const seedSuffix = urlParams.get("seed") ?? "";

    globals.connection.send(
      "tableCreate",
      {
        settings: {
          name,
          maxPlayers: DEFAULT_MAX_PLAYERS,
          options: {
            variantRecipe,
            timeControl,
          },
          ...(seedSuffix !== "" && { seedSuffix }),
        },
        ...(password !== "" && { password }),
      },
      onReply,
    );
    return true;
  }

  // Automatically join a pre-game if we are using a "/pre-game/123" URL. If we already joined it or
  // were spectating it (such as before a page refresh), go back to it instead.
  const preGameTableId = new RegExp(
    String.raw`${PATH.PRE_GAME}/(?<tableId>\d+)`,
    "u",
  ).exec(globalThis.location.pathname)?.groups?.["tableId"];
  if (preGameTableId !== undefined) {
    const tableId = parseTableId(preGameTableId);
    if (tableId !== undefined) {
      if (reattendIfPlaying(data, tableId, onReply)) {
        return true;
      }

      // We can be listed at other tables that we spectated, so look for this one.
      const spectatedTable = data.spectatingAtTables.find(
        (table) => table.tableId === tableId,
      );
      if (spectatedTable !== undefined) {
        globals.connection.send("tableSpectate", spectatedTable, onReply);
        return true;
      }

      // The server refuses a join without the password, so ask for it, as a click on the table
      // does. The password box sends the request, and we stay in the lobby until then.
      const table = data.tables.find((value) => value.tableId === tableId);
      if (table?.passwordProtected === true) {
        modals.askForPassword(tableId);
        return false;
      }

      // Here we unconditionally send the password from cookies. If the game has no password, the
      // server will ignore it.
      const password =
        localStorage.getItem(LOCAL_STORAGE_KEY.JOIN_TABLE_PASSWORD) ?? "";
      globals.connection.send(
        "tableJoin",
        {
          tableId,
          ...(password !== "" && { password }),
        },
        onReply,
      );
      return true;
    }
  }

  // Automatically spectate a game if we are using a "/game/123" URL (or reattend it if we are one
  // of its players). We can also shadow a player in a seat with "/game/123/shadow/0".
  const gameTableId = new RegExp(
    String.raw`${PATH.GAME}/(?<tableId>\d+)`,
    "u",
  ).exec(globalThis.location.pathname)?.groups?.["tableId"];
  if (gameTableId !== undefined) {
    const tableId = parseTableId(gameTableId);
    if (tableId !== undefined) {
      if (reattendIfPlaying(data, tableId, onReply)) {
        return true;
      }

      let shadowingPlayerIndex: PlayerIndex | undefined;
      const shadowingPlayerIndexString = /\/shadow\/(?<playerIndex>\d+)/u.exec(
        globalThis.location.pathname,
      )?.groups?.["playerIndex"];
      if (shadowingPlayerIndexString !== undefined) {
        const shadowingPlayerIndexInt = parseIntSafe(
          shadowingPlayerIndexString,
        );
        if (isValidPlayerIndex(shadowingPlayerIndexInt)) {
          shadowingPlayerIndex = shadowingPlayerIndexInt;
        }
      }
      globals.connection.send(
        "tableSpectate",
        {
          tableId,
          shadowingPlayerIndex,
        },
        onReply,
      );
      return true;
    }
  }

  // Automatically go into a replay if we are using a "/(shared-)?replay/123" URL.
  const gameIdString = new RegExp(
    String.raw`${REPLAY_PATH_PATTERN}/(?<gameId>\d+)`,
    "u",
  ).exec(globalThis.location.pathname)?.groups?.["gameId"];
  if (gameIdString !== undefined) {
    const gameId = parseGameId(gameIdString);
    if (gameId !== undefined) {
      globals.connection.send(
        "replayCreate",
        {
          source: {
            type: "saved",
            gameId,
          },
          // A link to a shared replay should join the one that people are already watching.
          visibility: replayVisibility(
            globalThis.location.pathname.includes("shared-"),
            { joinExisting: true },
          ),
        },
        onReply,
      );
      return true;
    }
  }

  // Automatically go into a replay if we are using a "/replay-json/string" or
  // "/shared-replay-json/string" URL.
  const gameJsonStringCompressed =
    // The text has the game's recipe, such as "r-y-g-b-p.rev_2crit".
    new RegExp(
      String.raw`${REPLAY_PATH_PATTERN}-json/(?<gameJson>[\w,\-.]+)$`,
      "u",
    ).exec(globalThis.location.pathname)?.groups?.["gameJson"];
  if (gameJsonStringCompressed !== undefined) {
    // The server expects the uncompressed JSON.
    const gameJsonString = expand(gameJsonStringCompressed);
    if (gameJsonString === undefined) {
      warnInvalidReplayLink();
      return false;
    }

    const parsed = parseGameJson(gameJsonString);
    if ("error" in parsed) {
      warnInvalidReplayLink();
      return false;
    }
    const { gameJson } = parsed;

    const shared = globalThis.location.pathname.includes("shared-");

    localStorage.setItem(LOCAL_STORAGE_KEY.WATCH_REPLAY_JSON, gameJsonString);
    localStorage.setItem(
      LOCAL_STORAGE_KEY.WATCH_REPLAY_VISIBILITY,
      shared ? "shared" : "solo",
    );

    // The game screen starts the game's hypothetical, if it has one, when the replay loads.
    setReplayHypothetical(gameJson);
    globals.connection.send(
      "replayCreate",
      {
        source: {
          type: "imported",
          game: gameJson,
        },
        visibility: replayVisibility(shared),
      },
      (reply) => {
        if (!reply.ok) {
          setReplayHypothetical(undefined);
        }
        onReply(reply);
      },
    );
    return true;
  }

  // Without a warning, a replay link that we cannot read would leave us in the lobby with no
  // reason.
  if (
    new RegExp(`^${REPLAY_PATH_PATTERN}(?:-json)?(?:/|$)`, "u").test(
      globalThis.location.pathname,
    )
  ) {
    warnInvalidReplayLink();
  }

  return false;
}

/** Goes back to the table if we are one of its players. Returns whether we do. */
function reattendIfPlaying(
  data: ServerEventData["welcome"],
  tableId: TableId,
  onReply: OnReply,
): boolean {
  if (!data.playingAtTables.includes(tableId)) {
    return false;
  }
  sendReattend(tableId, onReply);
  return true;
}

function warnInvalidReplayLink() {
  modals.showWarning("That replay link is not valid.");
}

/** The game that a link or a field names, or `undefined` when the text cannot be a game's ID. */
export function parseGameId(
  text: string,
): z.infer<typeof gameIdSchema> | undefined {
  if (!/^\d+$/u.test(text)) {
    return undefined;
  }
  const result = gameIdSchema.safeParse(parseIntSafe(text));
  return result.success ? result.data : undefined;
}

/** The table that a link names, or `undefined` when its number cannot be a table's ID. */
function parseTableId(text: string): TableId | undefined {
  const result = tableIdSchema.safeParse(parseIntSafe(text));
  return result.success ? result.data : undefined;
}

/** Replaces a "/game/123" or "/pre-game/123" path for the given table with the lobby path. */
export function leaveTableLink(tableId: number): void {
  const tableIdString = new RegExp(
    String.raw`^(?:${PATH.GAME}|${PATH.PRE_GAME})/(?<tableId>\d+)(?:/|$)`,
    "u",
  ).exec(globalThis.location.pathname)?.groups?.["tableId"];
  if (tableIdString !== undefined && parseIntSafe(tableIdString) === tableId) {
    setBrowserAddressBarPath(PATH.LOBBY);
  }
}

function restoreLobbyHistoryView(): boolean {
  if (globalThis.location.pathname !== PATH.LOBBY) {
    return false;
  }

  const seed = getOtherScoresSeed(globalThis.location.hash);
  if (seed !== undefined) {
    history.showOtherScores(seed);
    return true;
  }

  if (globalThis.location.hash === HISTORY_HASH) {
    history.show();
    return true;
  }

  return false;
}
