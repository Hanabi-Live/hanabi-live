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
import { getTableId } from "@hanabi-live/client-core/joinedTable.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import {
  findVariant,
  findVariantByStart,
  loadVariantNames,
} from "@hanabi-live/client-core/variantNames.ts";
import type { TableId } from "@hanabi-live/data";
import { getNameRecipe, getRecipeName } from "@hanabi-live/game";
import { rememberVariant } from "./createGame.ts";

/** Adds "/setvariant" and its short form "/sv" to the chat commands. */
export function addPregameChatCommands(): void {
  chatCommands.set("sv", setVariant);
  chatCommands.set("setvariant", setVariant);
}

// /setvariant [variant]
function setVariant(tableId: TableId | undefined, args: readonly string[]) {
  const joinedTableId = getTableId();
  if (joinedTableId === undefined) {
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
  // The variant that the name names, even one that no table has used yet. Otherwise, the first
  // variant whose name starts with the text.
  loadVariantNames()
    .then(() => {
      const recipe =
        findVariant(variantName)?.recipe
        ?? getNameRecipe(variantName)
        ?? findVariantByStart(variantName)?.recipe;
      if (recipe === undefined) {
        sendSelfPmFromServer(
          `There is no variant named "${variantName}".`,
          tableId,
          SelfChatMessageType.Error,
        );
        return;
      }
      if (recipe === game.settings.options.variantRecipe) {
        sendSelfPmFromServer(
          `The table already has this variant: ${getRecipeName(recipe)}`,
          tableId,
          SelfChatMessageType.Error,
        );
        return;
      }
      // The server makes the command of a player who is not the owner a proposal to the owner.
      globals.connection.send(
        "tableUpdate",
        {
          tableId: joinedTableId,
          settings: {
            ...game.settings,
            options: {
              ...game.settings.options,
              variantRecipe: recipe,
            },
          },
        },
        (reply) => {
          // Update our stored create table setting to be equal to this variant.
          if (reply.ok) {
            rememberVariant(recipe);
          }
        },
      );
    })
    .catch((error: unknown) => {
      console.error(error);
      sendSelfPmFromServer(
        "Failed to load the variant names.",
        tableId,
        SelfChatMessageType.Error,
      );
    });
}
