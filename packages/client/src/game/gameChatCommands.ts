// The chat command that copies the game.

import type { TableId } from "@hanabi-live/data";
import { chatCommands } from "../chatCommands.ts";
import { createJsonFromReplay } from "./createReplayJson.ts";

/** Adds "/copy" to the chat commands. */
export function addGameChatCommands(): void {
  chatCommands.set("copy", (tableId: TableId | undefined) => {
    createJsonFromReplay(tableId);
  });
}
