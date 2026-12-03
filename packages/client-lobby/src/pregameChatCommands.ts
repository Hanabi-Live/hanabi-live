// The chat command that changes the variant of the table in its pre-game.

import { globals } from "@hanabi-live/client-core/Globals.ts";
import {
  SelfChatMessageType,
  sendSelfPmFromServer,
} from "@hanabi-live/client-core/chat.ts";
import {
  chatCommands,
  getVariantFromArgs,
} from "@hanabi-live/client-core/chatCommands.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import type { TableId } from "@hanabi-live/data";
import { rememberVariant } from "./createGame.ts";

/** Adds "/setvariant" and its short form "/sv" to the chat commands. */
export function addPregameChatCommands(): void {
  chatCommands.set("sv", setVariant);
  chatCommands.set("setvariant", setVariant);
}

// /setvariant [variant]
function setVariant(tableId: TableId | undefined, args: readonly string[]) {
  if (globals.tableId === undefined) {
    sendSelfPmFromServer(
      [
        "You are not currently at a table, so you cannot use the ",
        { code: "/setvariant" },
        " command.",
      ],
      tableId,
      SelfChatMessageType.Error,
    );
    return;
  }

  const variantName = getVariantFromArgs(args);
  if (variantName === "") {
    sendSelfPmFromServer(
      `The variant of "${args.join(" ")}" is not valid.`,
      tableId,
      SelfChatMessageType.Error,
    );
    return;
  }

  // The table's details stay while a pre-game shows.
  const { game } = store.getState().pregame;
  if (
    game === undefined
    || store.getState().session.screen !== Screen.PreGame
  ) {
    sendSelfPmFromServer(
      "You can only change the variant before the game starts.",
      tableId,
      SelfChatMessageType.Error,
    );
    return;
  }
  const joinedTableId = globals.tableId;
  // The server finds the variant that the name, or the start of it, names. It explains a name that
  // names none.
  globals.connection.send(
    "variantPreview",
    {
      type: "name",
      name: variantName,
    },
    (preview) => {
      const variantId = preview.ok ? preview.data.variantId : undefined;
      if (variantId === undefined) {
        return;
      }
      globals.connection.send(
        "tableUpdate",
        {
          tableId: joinedTableId,
          settings: {
            ...game.settings,
            options: {
              ...game.settings.options,
              variantId,
            },
          },
        },
        (reply) => {
          // Update our stored create table setting to be equal to this variant.
          if (reply.ok) {
            rememberVariant(variantId);
          }
        },
      );
    },
  );
}
