// The chat command that copies the game.

import { chatCommands } from "@hanabi-live/client-core/chatCommands.ts";
import type { TableId } from "@hanabi-live/data";
import { createJsonFromReplay } from "./createReplayJson.ts";

/** Adds "/copy" to the chat commands. */
export function addGameChatCommands(): void {
  chatCommands.set("copy", (tableId: TableId | undefined) => {
    createJsonFromReplay(tableId);
  });
}
