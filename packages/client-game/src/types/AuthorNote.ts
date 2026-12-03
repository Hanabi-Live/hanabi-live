import type { ServerEventData } from "@hanabi-live/data";

/** One author's note on a single card. */
export type AuthorNote = ServerEventData["note"]["note"];

/** One author's notes on every card. */
export type AuthorNotes = ServerEventData["gameState"]["notes"][number];
