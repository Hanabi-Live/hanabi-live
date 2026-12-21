// The New UI shows a card's note as sections, one for each turn in which the player wrote about the
// card. The note is still one string: a section starts with its turn, such as "#3 r2", and the
// sections are joined with " | ", as the note box writes them.

/** The part of a note that the player wrote on one turn. */
export interface NoteSection {
  /** The turn, counted from 1, or `undefined` for text before the first turn, as in old notes. */
  readonly turn: number | undefined;

  readonly text: string;
}

/** What splits a note into its parts. */
export const NOTE_PART_DELIMITER = "|";

/** What joins the sections of a note, and the parts of a note on the classic screen. */
export const NOTE_SEPARATOR = ` ${NOTE_PART_DELIMITER} `;

/** The turn at the start of a section, such as "#3". */
export const TURN_PATTERN = /^#(?<turn>\d+)(?:\s+|$)/u;

/** Returns the last part of a note, which is the whole note when it has one part. */
export function getLastNotePart(note: string): string {
  return note.slice(note.lastIndexOf(NOTE_PART_DELIMITER) + 1);
}

/** Returns the text of a note without its last part. */
export function removeLastNotePart(note: string): string {
  return note.slice(0, Math.max(note.lastIndexOf(NOTE_PART_DELIMITER), 0));
}

/**
 * Splits a part of a note into the turn at its start, such as "#3", and the text after it. The text
 * has no spaces at its ends. The turn is `undefined` when the part does not start with one.
 */
export function splitSectionTurn(part: string): NoteSection {
  const trimmed = part.trim();
  const turnMatch = TURN_PATTERN.exec(trimmed);
  return turnMatch === null
    ? {
        turn: undefined,
        text: trimmed,
      }
    : {
        turn: Number(turnMatch.groups!["turn"]),
        text: trimmed.slice(turnMatch[0].length),
      };
}

/**
 * The turn at the start of a text that the player types, such as "#5 " in "#5 r2", and the text
 * after it. The turn must end with a space, so that the player can still type more digits. It is
 * `undefined` when the text does not start with a turn.
 */
export function splitTypedTurn(
  text: string,
): { readonly turn: number; readonly text: string } | undefined {
  const turnMatch = /^\s*#(?<turn>\d+)\s/u.exec(text);
  if (turnMatch === null) {
    return undefined;
  }
  return {
    turn: Number(turnMatch.groups!["turn"]),
    text: text.slice(turnMatch[0].length).trimStart(),
  };
}

/** Splits a note into its sections. A part with no turn belongs to the section before it. */
export function parseNoteSections(note: string): readonly NoteSection[] {
  const sections: NoteSection[] = [];
  for (const part of note.split(NOTE_PART_DELIMITER)) {
    const section = splitSectionTurn(part);
    if (section.turn !== undefined) {
      sections.push(section);
      continue;
    }

    const trimmed = section.text;
    if (trimmed === "") {
      continue;
    }

    const last = sections.pop();
    sections.push(
      last === undefined
        ? {
            turn: undefined,
            text: trimmed,
          }
        : {
            turn: last.turn,
            text:
              last.text === ""
                ? trimmed
                : `${last.text}${NOTE_SEPARATOR}${trimmed}`,
          },
    );
  }
  return sections;
}

/**
 * Reads a section as the player typed it. Text that starts with a turn, such as "#5 r2", moves the
 * section to that turn.
 */
export function readTypedSection(section: NoteSection): NoteSection {
  const typed = splitSectionTurn(section.text);
  return typed.turn === undefined
    ? {
        turn: section.turn,
        text: typed.text,
      }
    : typed;
}

/**
 * Joins sections into a note. It leaves out empty sections, puts the others in the order of their
 * turns, and joins sections of the same turn.
 */
export function joinNoteSections(sections: readonly NoteSection[]): string {
  const turnTexts = new Map<number | undefined, string[]>();
  for (const { turn, text } of sections) {
    const trimmed = text.trim();
    if (trimmed === "") {
      continue;
    }
    const texts = turnTexts.get(turn) ?? [];
    texts.push(trimmed);
    turnTexts.set(turn, texts);
  }

  return sortSections(
    [...turnTexts].map(([turn, texts]) => ({
      turn,
      text: texts.join(NOTE_SEPARATOR),
    })),
  )
    .map(({ turn, text }) => (turn === undefined ? text : `#${turn} ${text}`))
    .join(NOTE_SEPARATOR);
}

/** The sections of a note to edit on a turn: those of the note, and an empty one for the turn. */
export function getEditedSections(
  note: string,
  turn: number,
): readonly NoteSection[] {
  const sections = parseNoteSections(note);
  if (sections.some((section) => section.turn === turn)) {
    return sections;
  }
  return sortSections([
    ...sections,
    {
      turn,
      text: "",
    },
  ]);
}

/**
 * Returns the note after a change to the section of a turn, such as a shortcut word added to it.
 * The change gets an empty text when the note has no section for the turn yet.
 */
export function changeTurnSection(
  note: string,
  turn: number,
  change: (text: string) => string,
): string {
  const sections = getEditedSections(note, turn);
  return joinNoteSections(
    sections.map((section) =>
      section.turn === turn
        ? {
            turn,
            text: change(section.text),
          }
        : section,
    ),
  );
}

/** Puts sections in the order of their turns. Text before the first turn goes first. */
export function sortSections(
  sections: readonly NoteSection[],
): readonly NoteSection[] {
  return sections.toSorted(
    (section1, section2) => (section1.turn ?? 0) - (section2.turn ?? 0),
  );
}
