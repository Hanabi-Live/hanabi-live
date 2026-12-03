// These are exported global variables to be shared between all of the TypeScript code.

import type { TableId } from "@hanabi-live/data";
import { assertDefined } from "complete-common";
import type { ClassicScreen } from "./ClassicScreen.ts";
import type { Connection } from "./Connection.ts";
import type { Loader } from "./Loader.ts";

class Globals {
  /** The WebSocket connection (set in "app/websocketInit.ts"). */
  conn: Connection | undefined = undefined;

  // ----------------------------------------
  // Values from the server "welcome" message
  // ----------------------------------------

  muted = false;

  // -----------------------
  // Miscellaneous variables
  // -----------------------

  /** The table we are joined to, if any. */
  tableId: TableId | undefined = undefined;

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

  /** Preloads the game screen's images (set in "main.ts"). */
  loader: Loader | undefined = undefined;
  ui: ClassicScreen | undefined = undefined;

  /** The WebSocket connection, for code that only runs once the client has connected. */
  get connection(): Connection {
    assertDefined(this.conn, "The WebSocket connection is not open yet.");
    return this.conn;
  }

  /** The image loader, for code that only runs after the page has loaded. */
  get imageLoader(): Loader {
    assertDefined(this.loader, "The image loader has not been created yet.");
    return this.loader;
  }

  /** The table we are joined to, for code that only runs at a table. */
  get joinedTableId(): TableId {
    assertDefined(this.tableId, "We are not joined to a table.");
    return this.tableId;
  }

  /**
   * Tells the server that we no longer look at our table, and forgets the table. Every way that we
   * leave a table ourselves goes through here. After it, `joinedTableId` throws, so a caller that
   * still needs the table must read it first.
   */
  unattendTable(): void {
    const tableId = this.joinedTableId;
    // A message about the table can still be on its way, and must not put us back at it. The server
    // sends its answer after every such message.
    this.leftTableId = tableId;
    this.tableId = undefined;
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
      && tableId !== this.tableId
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
