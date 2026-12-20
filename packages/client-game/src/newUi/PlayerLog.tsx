import { CARD_HEIGHT_PER_WIDTH } from "@hanabi-live/client-core/cardArt/constants.ts";
import { millisecondsToClockString } from "@hanabi-live/client-core/clockString.ts";
import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import {
  CLOSE_DURATION_IN_MILLISECONDS,
  OPEN_DURATION_IN_MILLISECONDS,
} from "@hanabi-live/client-core/Tooltip.ts";
import { tooltipRef } from "@hanabi-live/client-core/tooltipRef.ts";
import type {
  GameMetadata,
  GameState,
  LogEntry,
  PlayerIndex,
  Rank,
  SuitIndex,
  Variant,
} from "@hanabi-live/game";
import { getCardName, getVariantByRecipe } from "@hanabi-live/game";
import { useEffect, useLayoutEffect, useRef } from "react";
import { getLogEntryPlayerIndex, getLogLine, HYPO_PREFIX } from "../logText.ts";
import type { State } from "../types/State.ts";
import { CardFace } from "./Card.tsx";
import { ClueDisc, getClueText } from "./ClueLog.tsx";
import { onEscapeKey } from "./escapeKey.ts";
import { fadeOutCopy } from "./motion.ts";
import type { ClueLogEntry } from "./viewTypes.ts";

/** The width of the card at the start of a row, in CSS pixels. */
const ROW_CARD_WIDTH = 30;

/** The size of the disc at the start of the row of a clue, in CSS pixels. */
const ROW_DISC_SIZE = 22;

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
type CardMove = "play" | "misplay" | "discard";

/** What the log adds about a card that left a hand. */
type CardNote = "clued" | "critical" | "blind";

type PlayerAction =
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

/** The name of a card whose identity the viewer may not know. */
const HIDDEN_CARD_NAME = "a card";

/** The verb at the start of each row, and its color. */
const ACTION_VERB = {
  play: {
    text: "Played",
    className: "tw:text-[rgb(134_239_172)]",
  },
  misplay: {
    text: "Misplayed",
    className: "tw:text-[rgb(252_165_165)]",
  },
  discard: {
    text: "Discarded",
    className: "tw:text-game-text",
  },
  clue: {
    text: "Clued",
    className: "tw:text-game-text",
  },
} as const satisfies Record<
  CardMove | "clue",
  { readonly text: string; readonly className: string }
>;

/** The tag after the slot of a card, and its colors. */
const NOTE_TAG = {
  clued: {
    text: "Clued",
    className: "tw:bg-clue/20 tw:text-clue",
  },
  critical: {
    text: "Critical",
    className: "tw:bg-[rgb(248_113_113/22%)] tw:text-[rgb(252_165_165)]",
  },
  blind: {
    text: "Blind",
    className: "tw:bg-game-turn/20 tw:text-game-turn",
  },
} as const satisfies Record<
  CardNote,
  { readonly text: string; readonly className: string }
>;

/** Counts the actions of each type, as words, such as "2 plays, 1 discard, 4 clues". */
function getTally(entries: readonly PlayerActionEntry[]): string {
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

/** How large the list of a player's actions starts as it fades in, before it grows to its size. */
const OPENING_SCALE = 0.97;

/**
 * A list of every action that one player took up to the turn that shows. Clicking a player's name
 * opens it. Each row shows the card that the player played or discarded, or the clue that they
 * gave, and is a button that shows the turn after it. Clicking outside of the list or pressing
 * Escape closes it.
 */
export function PlayerLog({
  name,
  entries,
  variant,
  colorblindMode,
  onShowSegment,
  onClose,
}: {
  readonly name: string;
  readonly entries: readonly PlayerActionEntry[];
  readonly variant: Variant;
  readonly colorblindMode: boolean;
  /** Shows the state of the game after an action, which is a segment of the game. */
  readonly onShowSegment: (segment: number) => void;
  readonly onClose: () => void;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const backdropRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    panelRef.current?.focus();
    return onEscapeKey(onClose);
  }, [onClose]);

  // The newest action is the one that a player most often wants, so the list starts at its end. The
  // screen makes a new array of entries each time that it draws, such as when a clock ticks, so the
  // list scrolls only when the number of entries changes. Otherwise, the player could not scroll
  // up.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list !== null) {
      list.scrollTop = list.scrollHeight;
    }
  }, [entries.length]);

  // The list fades in over the table and grows a little, as fast as a tooltip opens. When it
  // closes, a copy of it fades out, as fast as a tooltip closes. The "Reduced motion" setting
  // leaves out both. The list takes the focus at once, without waiting for the fade.
  useLayoutEffect(() => {
    const backdrop = backdropRef.current;
    const panel = panelRef.current;
    if (backdrop === null || panel === null || reducedMotion) {
      return undefined;
    }
    const opening = {
      duration: OPEN_DURATION_IN_MILLISECONDS,
      easing: "ease-out",
    };
    backdrop.animate([{ opacity: 0 }, { opacity: 1 }], opening);
    panel.animate(
      [{ transform: `scale(${OPENING_SCALE})` }, { transform: "none" }],
      opening,
    );
    return () => {
      fadeOutCopy(
        backdrop,
        [
          { opacity: Number(getComputedStyle(backdrop).opacity) },
          { opacity: 0 },
        ],
        {
          duration: CLOSE_DURATION_IN_MILLISECONDS,
          easing: "ease-in",
        },
      );
    };
  }, [reducedMotion]);

  const tally = getTally(entries);
  // The times have a column only when an action has one.
  const timed = entries.some((entry) => entry.time !== undefined);

  return (
    <div
      className="tw:absolute tw:inset-0 tw:z-40 tw:flex tw:items-center tw:justify-center tw:bg-[rgb(0_0_0/50%)] tw:p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      ref={backdropRef}
    >
      <div
        aria-label={`${name}'s actions`}
        aria-modal="true"
        className="tw:flex tw:max-h-full tw:w-[440px] tw:max-w-full tw:flex-col tw:rounded-game-panel tw:bg-game-panel tw:shadow-2xl tw:ring-1 tw:ring-game-line tw:outline-none"
        ref={panelRef}
        role="dialog"
        tabIndex={-1}
      >
        <div className="tw:flex tw:items-start tw:gap-3 tw:py-3 tw:pr-2 tw:pl-5">
          <div className="tw:min-w-0 tw:flex-1">
            <h2 className="tw:m-0 tw:truncate tw:text-[18px] tw:leading-tight tw:font-bold tw:text-game-text">
              {name}&apos;s actions
            </h2>
            {tally !== "" && (
              <p className="tw:m-0 tw:mt-0.5 tw:text-[13px] tw:text-game-muted">
                {tally}
              </p>
            )}
          </div>
          <button
            aria-label="Close"
            className="tw:flex tw:size-9 tw:shrink-0 tw:cursor-pointer tw:items-center tw:justify-center tw:rounded-full tw:border-0 tw:bg-transparent tw:text-game-muted tw:hover:bg-white/10 tw:hover:text-game-text"
            onClick={onClose}
            type="button"
          >
            <i aria-hidden="true" className="fas fa-xmark" />
          </button>
        </div>
        {entries.length === 0 ? (
          <p className="tw:m-0 tw:px-5 tw:pt-1 tw:pb-6 tw:text-game-muted">
            {name} has not taken any actions yet.
          </p>
        ) : (
          <ol
            // The rows sit in a well, like the clue log, so that they read as a record and not as a
            // menu of choices.
            className={`tw:m-0 tw:mx-3 tw:mb-3 tw:grid tw:min-h-0 tw:list-none ${timed ? "tw:grid-cols-[auto_auto_minmax(0,1fr)_auto]" : "tw:grid-cols-[auto_auto_minmax(0,1fr)]"} tw:content-start tw:gap-y-px tw:overflow-y-auto tw:rounded-game-control tw:bg-game-well tw:p-1.5 tw:[scrollbar-color:var(--game-screen-line)_transparent] tw:[scrollbar-width:thin]`}
            ref={listRef}
          >
            {entries.map((entry, i) => (
              <li
                className="tw:col-span-full tw:grid tw:grid-cols-subgrid"
                key={i}
              >
                <button
                  className="tw:col-span-full tw:grid tw:cursor-pointer tw:grid-cols-subgrid tw:items-center tw:gap-x-3 tw:rounded-game-control tw:border-0 tw:bg-transparent tw:py-1.5 tw:pr-3 tw:pl-2 tw:text-left tw:text-game-text tw:hover:bg-white/10"
                  onClick={() => {
                    onShowSegment(entry.segment);
                  }}
                  type="button"
                >
                  <span className="tw:min-w-[3ch] tw:text-right tw:text-[13px] tw:text-game-muted tw:tabular-nums">
                    #{entry.turn}
                  </span>
                  <ActionMark
                    action={entry.action}
                    colorblindMode={colorblindMode}
                    variant={variant}
                  />
                  <ActionText action={entry.action} variant={variant} />
                  {timed && (
                    <span
                      className="tw:text-right tw:text-[13px] tw:text-game-muted tw:tabular-nums"
                      ref={tooltipRef(
                        entry.time === undefined
                          ? undefined
                          : "Time taken on this turn",
                      )}
                    >
                      {entry.time === undefined
                        ? ""
                        : millisecondsToClockString(entry.time)}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

/** The picture at the start of a row: the card, the clue, or an icon for any other action. */
function ActionMark({
  action,
  variant,
  colorblindMode,
}: {
  readonly action: PlayerAction;
  readonly variant: Variant;
  readonly colorblindMode: boolean;
}): React.JSX.Element {
  // Every mark takes the room of a card, so that the text of the rows lines up.
  const box = {
    width: ROW_CARD_WIDTH,
    height: ROW_CARD_WIDTH * CARD_HEIGHT_PER_WIDTH,
  };

  switch (action.type) {
    case "play":
    case "misplay":
    case "discard": {
      return (
        <span aria-hidden="true" className="tw:relative tw:flex" style={box}>
          <CardFace
            colorblindMode={colorblindMode}
            rank={action.card?.rank}
            suitIndex={action.card?.suitIndex}
            variant={variant}
            width={ROW_CARD_WIDTH}
          />
          {/* A misplay costs a strike, so its card gets the strike's mark. */}
          {action.type === "misplay" && (
            <span className="tw:absolute tw:-right-1.5 tw:-bottom-1.5 tw:flex tw:size-4.5 tw:items-center tw:justify-center tw:rounded-full tw:bg-[rgb(220_38_38)] tw:text-[10px] tw:text-white tw:ring-2 tw:ring-game-panel">
              <i className="fas fa-xmark" />
            </span>
          )}
        </span>
      );
    }

    case "clue": {
      return (
        <span className="tw:flex tw:items-center tw:justify-center" style={box}>
          <ClueDisc
            clueName={action.clue.clueName}
            marker={action.clue.marker}
            size={ROW_DISC_SIZE}
          />
        </span>
      );
    }

    case "other": {
      return (
        <span
          aria-hidden="true"
          className="tw:flex tw:items-center tw:justify-center tw:text-game-muted"
          style={box}
        >
          <i className="fas fa-circle tw:text-[6px]" />
        </span>
      );
    }
  }
}

/** The words of a row: what the player did on the first line, and the details on the second. */
function ActionText({
  action,
  variant,
}: {
  readonly action: PlayerAction;
  readonly variant: Variant;
}): React.JSX.Element {
  switch (action.type) {
    case "play":
    case "misplay":
    case "discard": {
      const verb = ACTION_VERB[action.type];
      const cardName =
        action.card === undefined
          ? HIDDEN_CARD_NAME
          : getCardName(action.card.suitIndex, action.card.rank, variant);
      return (
        <span className="tw:min-w-0">
          <span className="tw:block tw:truncate tw:text-[15px]">
            <span className={`tw:font-bold ${verb.className}`}>
              {verb.text}
            </span>{" "}
            {cardName}
          </span>
          <span className="tw:mt-0.5 tw:flex tw:items-center tw:gap-2 tw:text-[13px] tw:text-game-muted">
            {action.slot === undefined
              ? "From the deck"
              : `Slot ${action.slot}`}
            {action.note !== undefined && (
              <span
                className={`tw:rounded-full tw:px-2 tw:text-[12px] tw:leading-[18px] tw:font-semibold ${NOTE_TAG[action.note].className}`}
              >
                {NOTE_TAG[action.note].text}
              </span>
            )}
          </span>
        </span>
      );
    }

    case "clue": {
      const { clue } = action;
      const touched = clue.touchedCards.length;
      return (
        <span className="tw:min-w-0">
          <span className="tw:block tw:truncate tw:text-[15px]">
            <span className={`tw:font-bold ${ACTION_VERB.clue.className}`}>
              {ACTION_VERB.clue.text}
            </span>{" "}
            {clue.targetName}
          </span>
          <span className="tw:mt-0.5 tw:block tw:text-[13px] tw:text-game-muted">
            {getClueText(clue)},{" "}
            {touched === 0
              ? "touching no cards"
              : `touching ${touched} ${touched === 1 ? "card" : "cards"}`}
          </span>
        </span>
      );
    }

    case "other": {
      return <span className="tw:text-[15px]">{action.text}</span>;
    }
  }
}
