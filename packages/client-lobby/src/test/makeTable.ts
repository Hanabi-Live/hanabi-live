import type { Table } from "@hanabi-live/client-core/tablesSlice.ts";
import { tableIdSchema, userIdSchema } from "@hanabi-live/data";
import { DEFAULT_VARIANT_NAME, defaultOptions } from "@hanabi-live/game";

/**
 * A table of the lobby's list: Alice's pre-game of No Variant, with table ID 1. `fields` change it.
 * `name` is the name in its settings.
 */
export function makeTable(
  fields: Partial<Table> & { readonly name?: string } = {},
): Table {
  const { name = "table", ...tableFields } = fields;
  return {
    tableId: tableIdSchema.parse(1),
    owner: {
      userId: userIdSchema.parse(1),
      username: "alice",
    },
    passwordProtected: false,
    phase: {
      type: "pregame",
    },
    playerNames: ["alice"],
    settings: {
      name,
      maxPlayers: 5,
      options: defaultOptions,
    },
    spectators: [],
    variantName: DEFAULT_VARIANT_NAME,
    ...tableFields,
  };
}
