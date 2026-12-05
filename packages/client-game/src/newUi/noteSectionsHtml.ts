// The HTML of a card's notes in the tooltip of the New UI. Each note shows as sections, one for
// each turn (see "noteSections.ts"). In a replay, the sections after the turn that shows are faint,
// and the last section up to it is bold, so that the viewer sees what the writer knew on that turn.

import { chatTextHtml } from "@hanabi-live/client-core/chatText.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import type { CardOrder } from "@hanabi-live/game";
import { currentState } from "../gameSession.ts";
import type { NoteSection } from "../noteSections.ts";
import { parseNoteSections, sortSections } from "../noteSections.ts";

/** The note of one writer. */
interface WriterNote {
  readonly username: string;
  readonly sections: readonly NoteSection[];
}

/**
 * The cells go in a grid, not a table, since the site's table rules add lines and space. The first
 * column holds the turns. The columns have no gap, so that the line under the names does not break
 * between them. A column of notes has space on its left instead.
 */
const GRID_CLASS = "tw:grid tw:gap-y-1";
const LABEL_CLASS = "tw:text-right tw:tabular-nums tw:opacity-60";
/**
 * A word that is too long for the tooltip breaks, since the tooltip closes when the pointer leaves
 * the card, so it cannot be scrolled. A grid column is at least as wide as its longest word unless
 * the word can break anywhere.
 */
const NOTE_CLASS = "tw:pl-4 tw:wrap-anywhere";
/**
 * The names are smaller and fainter than the notes, which are what the viewer reads. The line under
 * them spans the whole column.
 */
const NAME_CLASS =
  "tw:overflow-hidden tw:border-b tw:border-current/25 tw:pb-1 tw:text-[0.8em] tw:font-semibold tw:opacity-70";
/** A long name is cut short, so that its column is not wider than its notes need. */
const NAME_TEXT_CLASS = "tw:block tw:max-w-[9em] tw:truncate";
const LATER_CLASS = "tw:opacity-40";
const LATEST_CLASS = "tw:font-bold";

/**
 * The HTML of the notes of a card: the viewer's own note when they play in the game, and otherwise
 * a grid of the notes of every player and spectator, with a row for each turn.
 */
export function getNoteSectionsHtml(order: CardOrder): string {
  const state = currentState();
  // The turn that a replay shows, counted from 1.
  const replayTurn =
    state.finished || state.replay.segment !== undefined
      ? (state.visibleState?.turn.turnNum ?? 0) + 1
      : undefined;

  if (state.playing) {
    const sections = parseNoteSections(state.notes.ourNotes[order]?.text ?? "");
    return sections.length === 0
      ? ""
      : getNotesGridHtml(
          [
            {
              username: "",
              sections,
            },
          ],
          replayTurn,
          false,
        );
  }

  // Players come before spectators, as the server sends them.
  const writers = (state.notes.allNotes[order] ?? [])
    .map((note) => ({
      username: note.username,
      sections: parseNoteSections(note.text),
    }))
    .filter((writer) => writer.sections.length > 0);
  return writers.length === 0
    ? ""
    : getNotesGridHtml(writers, replayTurn, true);
}

function getNotesGridHtml(
  writers: readonly WriterNote[],
  replayTurn: number | undefined,
  showNames: boolean,
): string {
  const turns = [
    ...new Set(
      sortSections(writers.flatMap((writer) => writer.sections)).map(
        (section) => section.turn,
      ),
    ),
  ];
  const latestSections = new Set(
    writers.map((writer) => getLatestSection(writer.sections, replayTurn)),
  );

  const cells: string[] = [];
  if (showNames) {
    cells.push(
      `<span class="${NAME_CLASS}"></span>`,
      ...writers.map(
        (writer) =>
          `<span class="${NAME_CLASS} ${NOTE_CLASS}"><span class="${NAME_TEXT_CLASS}">${escapeHtml(writer.username)}</span></span>`,
      ),
    );
  }
  for (const turn of turns) {
    const later = isLater(turn, replayTurn) ? LATER_CLASS : "";
    cells.push(
      `<span class="${LABEL_CLASS} ${later}">${turn === undefined ? "" : `#${turn}`}</span>`,
    );
    for (const writer of writers) {
      const section = writer.sections.find((s) => s.turn === turn);
      const latest =
        section !== undefined && latestSections.has(section)
          ? LATEST_CLASS
          : "";
      cells.push(
        `<span class="${NOTE_CLASS} ${later} ${latest}">${section === undefined ? "" : chatTextHtml(section.text)}</span>`,
      );
    }
  }

  return `<div class="${GRID_CLASS}" style="grid-template-columns: auto repeat(${writers.length}, auto)">${cells.join("")}</div>`;
}

/**
 * The section that holds what the writer knew on the turn that a replay shows: their last one up to
 * it. It is `undefined` outside of a replay, and when the note has only one section, since bold
 * text would then mean nothing.
 */
function getLatestSection(
  sections: readonly NoteSection[],
  replayTurn: number | undefined,
): NoteSection | undefined {
  return replayTurn === undefined || sections.length < 2
    ? undefined
    : sections.findLast((section) => !isLater(section.turn, replayTurn));
}

function isLater(
  turn: number | undefined,
  replayTurn: number | undefined,
): boolean {
  return turn !== undefined && replayTurn !== undefined && turn > replayTurn;
}
