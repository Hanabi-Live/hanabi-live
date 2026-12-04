// The table that we are joined to, which the session slice holds.

import type { TableId } from "@hanabi-live/data";
import { assertDefined } from "complete-common";
import { store } from "./store.ts";

/** The table that we are joined to, if any. */
export function getTableId(): TableId | undefined {
  return store.getState().session.tableId;
}

/** The table that we are joined to, for code that only runs at a table. */
export function getJoinedTableId(): TableId {
  const tableId = getTableId();
  assertDefined(tableId, "We are not joined to a table.");
  return tableId;
}
