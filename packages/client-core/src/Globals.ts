// These are exported global variables to be shared between all of the TypeScript code.

import type { TableId } from "@hanabi-live/data";
import { assertDefined } from "complete-common";
import type { ClassicScreen } from "./ClassicScreen.ts";
import type { Connection } from "./Connection.ts";
import { Loader } from "./Loader.ts";
import { getJoinedTableId, getTableId } from "./joinedTable.ts";
import { joinedTableChanged } from "./sessionSlice.ts";
import { store } from "./store.ts";

class Globals {
  /** The WebSocket connection (set in "client/src/websocketInit.ts"). */
  conn: Connection | undefined = undefined;

  // ----------------------------------------
  // Values from the server "welcome" message
  // ----------------------------------------

  muted = false;

  // -----------------------
  // Miscellaneous variables
  // -----------------------

  /**
   * The table that we returned to the lobby from, until the server answers that we left it. A
   * message about it that the server sent before can arrive after we left.
   */
  leftTableId: TableId | undefined = undefined;

  /**
   * The table that we left while the connection was down, so that our "tableUnattend" did not reach
   * the server.
   */
  droppedUnattendTableId: TableId | undefined = undefined;

  /**
   * The pre-game table that we leave as a player to spectate it instead. The "tableLeft" that
   * answers the leave must not hide the pre-game, because we stay at the table.
   */
  spectatingInsteadTableId: TableId | undefined = undefined;

  // ------------
  // UI variables
  // ------------

  /** Downloads the classic game screen's images. `undefined` until something needs them. */
  loader: Loader | undefined = undefined;
  ui: ClassicScreen | undefined = undefined;

  /** The WebSocket connection, for code that only runs once the client has connected. */
  get connection(): Connection {
    assertDefined(this.conn, "The WebSocket connection is not open yet.");
    return this.conn;
  }

  /** The image loader of the classic game screen. */
  get imageLoader(): Loader {
    return this.preloadImages();
  }

  /** Starts to download the classic game screen's images, unless it already has. */
  preloadImages(): Loader {
    this.loader ??= new Loader();
    return this.loader;
  }

  /**
   * Tells the server that we no longer look at our table, and forgets the table. Every way that we
   * leave a table ourselves goes through here. After it, `getJoinedTableId` throws, so a caller
   * that still needs the table must read it first.
   */
  unattendTable(): void {
    const tableId = getJoinedTableId();
    // A message about the table can still be on its way, and must not put us back at it. The server
    // sends its answer after every such message.
    this.leftTableId = tableId;
    store.dispatch(joinedTableChanged(undefined));
    sendUnattend(this, tableId, () => {
      if (this.leftTableId === tableId) {
        this.leftTableId = undefined;
      }
    });
  }

  /**
   * After a reconnect, tells the server again that we left a table, if the connection dropped the
   * request. `spectatedTableIds` are the tables where the server still has us as a spectator. It
   * would take us back to them on the next page load.
   */
  resendDroppedUnattend(spectatedTableIds: readonly TableId[]): void {
    const tableId = this.droppedUnattendTableId;
    this.droppedUnattendTableId = undefined;
    if (
      tableId !== undefined
      && tableId !== getTableId()
      && spectatedTableIds.includes(tableId)
    ) {
      sendUnattend(this, tableId);
    }
  }
}

/**
 * Tells the server that we left a table. Records a request that did not reach the server, so that
 * it goes again after the next reconnect.
 */
function sendUnattend(target: Globals, tableId: TableId, onReply?: () => void) {
  target.connection.send("tableUnattend", { tableId }, (reply) => {
    onReply?.();
    if (!reply.ok && !reply.refused) {
      target.droppedUnattendTableId = tableId;
    }
  });
}

export const globals = new Globals();

// Also make the globals available to the window (so that we can access them from the JavaScript
// console for debugging purposes).
// https://stackoverflow.com/questions/56457935/typescript-error-property-x-does-not-exist-on-type-window
declare global {
  interface Window {
    globals2: Globals;
  }
}
// We set the UI globals to `globals`, so the lobby globals take `globals2`.
// eslint-disable-next-line unicorn/prefer-global-this, unicorn/no-global-object-property-assignment
window.globals2 = globals;
