// The "Create Game" page, which also changes the options of an unstarted game. The form itself is
// in "createGame/CreateGame.tsx".

import type { SuggestedSettings } from "@hanabi-live/client-core/chatKind.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import { settingsChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import {
  getVariantName,
  loadVariantNames,
} from "@hanabi-live/client-core/variantNames.ts";
import type { VariantId } from "@hanabi-live/game";
import { DEFAULT_VARIANT_ID } from "@hanabi-live/game";
import equal from "fast-deep-equal";
import type { CreateTable } from "./createGameForm.ts";
import * as lobbyPage from "./lobbyPage.ts";

/**
 * Shows the page from the lobby (to create a game) or the pre-game screen (to change options), once
 * the names of the variants have loaded. If they cannot load, the page shows without them.
 */
export function showCreateGame(): void {
  loadVariantNames()
    .then(forgetUnknownVariant)
    .catch((error: unknown) => {
      console.error(error);
    })
    .finally(() => {
      lobbyPage.show("createGame");
    });
}

/** Makes a remembered variant that no longer exists the default one. */
function forgetUnknownVariant() {
  const { createTable } = store.getState().session.settings;
  if (getVariantName(createTable.options.variantId) === undefined) {
    store.dispatch(
      settingsChanged({
        ...store.getState().session.settings,
        createTable: {
          ...createTable,
          options: {
            ...createTable.options,
            variantId: DEFAULT_VARIANT_ID,
          },
        },
      }),
    );
  }
}

export function acceptOptionsFromGuest(suggestion: SuggestedSettings): void {
  globals.connection.send("tableUpdate", {
    tableId: globals.joinedTableId,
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
export function rememberVariant(variantId: VariantId): void {
  const { createTable } = store.getState().session.settings;
  remember({
    ...createTable,
    options: {
      ...createTable.options,
      variantId,
    },
  });
}
