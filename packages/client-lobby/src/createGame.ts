// The "Create Game" page, which also changes the options of an unstarted game. The form itself is
// in "createGame/CreateGame.tsx".

import type { SuggestedSettings } from "@hanabi-live/client-core/chatKind.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import { settingsChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { DEFAULT_VARIANT_RECIPE, getRecipeName } from "@hanabi-live/game";
import equal from "fast-deep-equal";
import type { CreateTable } from "./createGameForm.ts";
import * as lobbyPage from "./lobbyPage.ts";

/** Shows the page from the lobby (to create a game) or the pre-game screen (to change options). */
export function showCreateGame(): void {
  forgetInvalidVariant();
  lobbyPage.show("createGame");
}

/**
 * Makes a remembered recipe that the client cannot read, such as one with a removed suit, the
 * default one.
 */
function forgetInvalidVariant() {
  const { createTable } = store.getState().session.settings;
  if (!isValidRecipe(createTable.options.variantRecipe)) {
    store.dispatch(
      settingsChanged({
        ...store.getState().session.settings,
        createTable: withVariantRecipe(createTable, DEFAULT_VARIANT_RECIPE),
      }),
    );
  }
}

function isValidRecipe(recipe: string): boolean {
  try {
    getRecipeName(recipe);
    return true;
  } catch {
    return false;
  }
}

export function acceptOptionsFromGuest(suggestion: SuggestedSettings): void {
  globals.connection.send("tableUpdate", {
    tableId: getJoinedTableId(),
    settings: suggestion,
  });
}

/** Remembers the table that the form starts from next time, if it changed. */
export function remember(table: CreateTable): void {
  if (equal(table, store.getState().session.settings.createTable)) {
    return;
  }

  store.dispatch(
    settingsChanged({
      ...store.getState().session.settings,
      createTable: table,
    }),
  );
  globals.connection.send("settings", {
    settings: {
      createTable: table,
    },
  });
}

/** Remembers a variant that a chat command chose. */
export function rememberVariant(recipe: string): void {
  const { createTable } = store.getState().session.settings;
  remember(withVariantRecipe(createTable, recipe));
}

function withVariantRecipe(table: CreateTable, recipe: string): CreateTable {
  return {
    ...table,
    options: {
      ...table.options,
      variantRecipe: recipe,
    },
  };
}
