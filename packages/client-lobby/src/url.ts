import {
  DEFAULT_TABLE_NAME_SUFFIX,
  HISTORY_HASH,
  LOCAL_STORAGE_KEY,
  PATH,
} from "@hanabi-live/client-core/constants.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import { expand } from "@hanabi-live/client-core/hypoCompress.ts";
import * as modals from "@hanabi-live/client-core/modals.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import {
  escapeHtml,
  setBrowserAddressBarPath,
} from "@hanabi-live/client-core/utils.ts";
import type { ServerEventData, TableId } from "@hanabi-live/data";
import { DEFAULT_MAX_PLAYERS, tableIdSchema } from "@hanabi-live/data";
import type { PlayerIndex } from "@hanabi-live/game";
import { DEFAULT_VARIANT_NAME, isValidPlayerIndex } from "@hanabi-live/game";
import { parseIntSafe } from "complete-common";
import { DEFAULT_TIME_CONTROL } from "./createGameForm.ts";
import { parseGameJson } from "./gameJson.ts";
import * as history from "./history.ts";
import { getOtherScoresSeed } from "./historyHash.ts";
import { returnedTableIdChanged } from "./pregame/pregameSlice.ts";
import { replayVisibility } from "./replayVisibility.ts";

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
  // at before we disconnected. (Custom paths are disabled for first time users.)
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
    store.dispatch(returnedTableIdChanged(firstTableId));
    globals.connection.send(
      "tableReattend",
      { tableId: firstTableId },
      onReply,
    );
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
      nameParam === ""
        ? `${data.username}${DEFAULT_TABLE_NAME_SUFFIX}`
        : nameParam;
    // The URL names its variant, as people write it.
    const variantName = urlParams.get("variantName") ?? DEFAULT_VARIANT_NAME;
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
    const deckPlays = urlParams.get("deckPlays") === "true";
    const emptyClues = urlParams.get("emptyClues") === "true";
    const oneExtraCard = urlParams.get("oneExtraCard") === "true";
    const oneLessCard = urlParams.get("oneLessCard") === "true";
    const allOrNothing = urlParams.get("allOrNothing") === "true";
    const password = urlParams.get("password") ?? "";
    // A blank seed deals one that none of the players have played.
    const seedSuffix = urlParams.get("seed") ?? "";

    // The server knows every variant, including the ones that it created. The link must name one in
    // full, in any case.
    globals.connection.send(
      "variantPreview",
      {
        type: "name",
        name: variantName,
      },
      (preview) => {
        const recipe =
          preview.ok
          && preview.data.name.toLowerCase()
            === variantName.trim().toLowerCase()
            ? preview.data.recipe
            : undefined;
        if (recipe === undefined) {
          // The warning is HTML, and the name comes from the URL.
          modals.showWarning(
            `The variant of "${escapeHtml(variantName)}" does not exist.`,
          );
          // The link is refused, like a table that the server refuses.
          onReply({
            ok: false,
            refused: true,
          });
          return;
        }
        globals.connection.send(
          "tableCreate",
          {
            settings: {
              name,
              maxPlayers: DEFAULT_MAX_PLAYERS,
              options: {
                variantRecipe: recipe,
                timeControl,
                deckPlays,
                emptyClues,
                oneExtraCard,
                oneLessCard,
                allOrNothing,
              },
              ...(seedSuffix !== "" && { seedSuffix }),
            },
            ...(password !== "" && { password }),
          },
          onReply,
        );
      },
    );
    return true;
  }

  // Automatically join a pre-game if we are using a "/pre-game/123" URL. If we already joined it or
  // were spectating it (such as before a page refresh), go back to it instead.
  const preGameTableId = /\/pre-game\/(?<tableId>\d+)/u.exec(
    globalThis.location.pathname,
  )?.groups?.["tableId"];
  if (preGameTableId !== undefined) {
    const tableId = parseTableId(preGameTableId);
    if (tableId !== undefined) {
      if (data.playingAtTables.includes(tableId)) {
        store.dispatch(returnedTableIdChanged(tableId));
        globals.connection.send("tableReattend", { tableId }, onReply);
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

      // Here we unconditionally send password from cookies. If the game has no password, the server
      // will ignore it.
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
  const gameTableId = /\/game\/(?<tableId>\d+)/u.exec(
    globalThis.location.pathname,
  )?.groups?.["tableId"];
  if (gameTableId !== undefined) {
    const tableId = parseTableId(gameTableId);
    if (tableId !== undefined) {
      if (data.playingAtTables.includes(tableId)) {
        store.dispatch(returnedTableIdChanged(tableId));
        globals.connection.send("tableReattend", { tableId }, onReply);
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
  const gameIdString = /\/(?:shared-)?replay\/(?<gameId>\d+)/u.exec(
    globalThis.location.pathname,
  )?.groups?.["gameId"];
  if (gameIdString !== undefined) {
    const gameId = parseIntSafe(gameIdString);
    if (gameId !== undefined && gameId > 0) {
      const visibility = globalThis.location.pathname.includes("shared-")
        ? "shared"
        : "solo";
      globals.connection.send(
        "replayCreate",
        {
          source: {
            type: "saved",
            gameId,
          },
          // A link to a shared replay should join the one that people are already watching.
          visibility: replayVisibility(visibility === "shared", {
            joinExisting: true,
          }),
        },
        onReply,
      );
      return true;
    }
  }

  // Automatically go into a replay if we are using a "/replay-json/string" or
  // "/shared-replay-json/string" URL.
  const gameJsonStringCompressed =
    /\/(?:shared-)?replay-json\/(?<gameJson>[\d,\-A-Za-z]+)$/u.exec(
      globalThis.location.pathname,
    )?.groups?.["gameJson"];
  if (gameJsonStringCompressed !== undefined) {
    // The server expects the uncompressed JSON.
    const gameJsonString = expand(gameJsonStringCompressed);
    if (gameJsonString === undefined) {
      return false;
    }

    const parsed = parseGameJson(gameJsonString);
    if ("error" in parsed) {
      return false;
    }
    const { gameJson } = parsed;

    const visibility = globalThis.location.pathname.includes("shared-")
      ? "shared"
      : "solo";

    localStorage.setItem(LOCAL_STORAGE_KEY.WATCH_REPLAY_JSON, gameJsonString);
    localStorage.setItem(LOCAL_STORAGE_KEY.WATCH_REPLAY_VISIBILITY, visibility);

    globals.connection.send(
      "replayCreate",
      {
        source: {
          type: "imported",
          game: gameJson,
        },
        visibility: replayVisibility(visibility === "shared"),
      },
      onReply,
    );
    return true;
  }

  return false;
}

/** The table that a link names, or `undefined` when its number cannot be a table's ID. */
function parseTableId(text: string): TableId | undefined {
  const result = tableIdSchema.safeParse(parseIntSafe(text));
  return result.success ? result.data : undefined;
}

/** Replaces a "/game/123" or "/pre-game/123" path for the given table with the lobby path. */
export function leaveTableLink(tableId: number): void {
  const tableIdString = /^(?:\/game|\/pre-game)\/(?<tableId>\d+)(?:\/|$)/u.exec(
    globalThis.location.pathname,
  )?.groups?.["tableId"];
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
