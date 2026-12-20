// The actions of a player, read from the action log, for the list of their actions (see
// "PlayerLog.tsx").

import type {
  GameMetadata,
  GameState,
  LogEntry,
  PlayerIndex,
  Rank,
  SuitIndex,
  Variant,
} from "@hanabi-live/game";
import { getVariantByRecipe } from "@hanabi-live/game";
import { getLogEntryPlayerIndex, getLogLine, HYPO_PREFIX } from "../logText.ts";
import type { State } from "../types/State.ts";
import type { ClueLogEntry } from "./viewTypes.ts";

/**
 * The entries of the action log that a player's actions wrote (see `getLogEntryPlayerIndex`). The
 * entry that says who goes first is not an action, so the list leaves it out.
 */
export function getPlayerLog(
  log: readonly LogEntry[],
  playerIndex: PlayerIndex,
): readonly LogEntry[] {
  return log.filter(
    (entry) =>
      entry.type !== "goesFirst"
      && getLogEntryPlayerIndex(entry) === playerIndex,
  );
}

/**
 * The states that the log on screen comes from, indexed by segment, for `getLogSegments`. In a
 * hypothetical, they are the game's states up to the turn where it started, and then its own
 * states. A hypothetical numbers its segments on from the turn where it started.
 */
export function getLogStates(
  state: State,
): ReadonlyArray<GameState | undefined> {
  const { hypothetical } = state.replay;
  const startSegment = hypothetical?.states[0]?.turn.segment;
  if (hypothetical === undefined || startSegment === undefined) {
    return state.replay.states;
  }

  const states: Array<GameState | undefined> = state.replay.states.slice(
    0,
    startSegment,
  );
  for (const hypotheticalState of hypothetical.states) {
    const { segment } = hypotheticalState.turn;
    if (segment !== undefined) {
      states[segment] = hypotheticalState;
    }
  }
  return states;
}

/**
 * For each line of the log, the segment that shows the game just after it: the first segment whose
 * log has the line. During the game, it is the turn of the line. At the end of the game, it can
 * differ: some ends of a game get a segment without a new turn. `states` are the states by segment
 * (see `getLogStates`). A line that they do not have is not in the result.
 */
export function getLogSegments(
  log: readonly LogEntry[],
  states: ReadonlyArray<{ readonly log: readonly LogEntry[] } | undefined>,
  metadata: GameMetadata,
): ReadonlyMap<LogEntry, number> {
  const segments = new Map<LogEntry, number>();
  for (const [segment, state] of states.entries()) {
    if (state === undefined) {
      continue;
    }

    const end = Math.min(state.log.length, log.length);
    for (let i = segments.size; i < end; i++) {
      const entry = log[i]!;
      const line = getLogLine(entry, metadata);
      const stored = getLogLine(state.log[i]!, metadata);
      // From here, the log is not the log of the game, as in a hypothetical.
      if (stored.turn !== line.turn || stored.text !== line.text) {
        return segments;
      }
      segments.set(entry, segment);
    }
  }
  return segments;
}

/** A card that left a hand: played, misplayed, or discarded. */
export type CardMove = "play" | "misplay" | "discard";

/** What the log adds about a card that left a hand. */
export type CardNote = "clued" | "critical" | "blind";

export type PlayerAction =
  | {
      readonly type: CardMove;
      /** The card, or nothing if the viewer may not know it (as in "Throw It in a Hole"). */
      readonly card:
        { readonly suitIndex: SuitIndex; readonly rank: Rank } | undefined;
      /** The slot that the card left (1 is the newest card), or nothing for the deck. */
      readonly slot: number | undefined;
      readonly note: CardNote | undefined;
    }
  | { readonly type: "clue"; readonly clue: ClueLogEntry }
  | {
      readonly type: "other";
      /** The line of the log, without the player's name. */
      readonly text: string;
    };

export interface PlayerActionEntry {
  readonly turn: number;
  /** The segment that shows the game just after the action. */
  readonly segment: number;
  readonly action: PlayerAction;
  /** How long the player took on the turn, in milliseconds, if it is known. */
  readonly time: number | undefined;
}

/**
 * Reads a player's entries of the log (from `getPlayerLog`) as actions, with what the viewer may
 * know: the card that left a hand, or the clue that the clue log shows for the turn. An entry that
 * is neither stays as the text of its line. `segments` has the segment of each entry (see
 * `getLogSegments`). Without it, the segment of an entry is its turn. `getTurnTime` gives how long
 * a turn took, from 0. An entry of a hypothetical gets no time.
 */
export function getPlayerActions(
  entries: readonly LogEntry[],
  metadata: GameMetadata,
  clues: readonly ClueLogEntry[],
  segments: ReadonlyMap<LogEntry, number> = new Map(),
  getTurnTime: (turn: number) => number | undefined = () => undefined,
): readonly PlayerActionEntry[] {
  const variant = getVariantByRecipe(metadata.options.variantRecipe);
  return entries.map((entry) => {
    const hypothetical =
      "perspective" in entry && entry.perspective === "hypothetical";
    // The segment of an action is one less than the turn that the log gives it.
    const segment = entry.turn - 1;
    const shown = {
      turn: entry.turn,
      segment: segments.get(entry) ?? entry.turn,
      time: hypothetical ? undefined : getTurnTime(segment),
    };

    if (entry.type === "play" || entry.type === "discard") {
      return {
        ...shown,
        action: getCardMove(entry, variant),
      };
    }

    if (entry.type === "clue") {
      const giverName = metadata.playerNames[entry.action.playerIndex];
      const targetName = metadata.playerNames[entry.action.receiverIndex];
      const clue = clues.find(
        (clueEntry) =>
          clueEntry.segment === segment
          && clueEntry.giverName === giverName
          && clueEntry.targetName === targetName,
      );
      if (clue !== undefined) {
        return {
          ...shown,
          action: {
            type: "clue",
            clue,
          },
        };
      }
    }

    return {
      ...shown,
      action: {
        type: "other",
        text: getTextWithoutName(entry, metadata),
      },
    };
  });
}

/**
 * A card that left a hand, as the viewer may know it. A failed play in "Throw It in a Hole" looks
 * like a play to the players, who do not see the card.
 */
function getCardMove(
  entry: Extract<LogEntry, { type: "play" | "discard" }>,
  variant: Variant,
): PlayerAction {
  const { identity } = entry.action;
  const hidden =
    identity === undefined
    || (entry.type === "play"
      && variant.throwItInAHole
      && entry.perspective === "seat");
  const card = hidden
    ? undefined
    : {
        suitIndex: identity.suitIndex,
        rank: identity.rank,
      };

  if (entry.type === "discard") {
    return {
      type: "discard",
      card,
      slot: entry.slot,
      note: getDiscardNote(entry),
    };
  }

  return {
    type: !hidden && entry.action.type === "misplay" ? "misplay" : "play",
    card,
    slot: entry.slot,
    note: entry.touched ? undefined : "blind",
  };
}

/**
 * What the log adds about a discarded card. The critical note takes precedence over the clued note.
 */
function getDiscardNote(
  entry: Extract<LogEntry, { type: "discard" }>,
): CardNote | undefined {
  if (entry.critical) {
    return "critical";
  }
  return entry.touched ? "clued" : undefined;
}

/** The line of an entry, without the prefix of a hypothetical or the name of its player. */
function getTextWithoutName(entry: LogEntry, metadata: GameMetadata): string {
  const { text } = getLogLine(entry, metadata);
  const line = text.startsWith(HYPO_PREFIX)
    ? text.slice(HYPO_PREFIX.length)
    : text;
  const playerIndex = getLogEntryPlayerIndex(entry);
  const name =
    playerIndex === undefined ? undefined : metadata.playerNames[playerIndex];
  const rest = (
    name !== undefined && line.startsWith(name) ? line.slice(name.length) : line
  ).trim();
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** Counts the actions of each type, as words, such as "2 plays, 1 discard, 4 clues". */
export function getTally(entries: readonly PlayerActionEntry[]): string {
  const words = [
    ["play", "play", "plays"],
    ["misplay", "misplay", "misplays"],
    ["discard", "discard", "discards"],
    ["clue", "clue", "clues"],
  ] as const;
  return words
    .map(([type, one, many]) => {
      const count = entries.filter(
        (entry) => entry.action.type === type,
      ).length;
      return count === 0 ? "" : `${count} ${count === 1 ? one : many}`;
    })
    .filter((part) => part !== "")
    .join(", ");
}
