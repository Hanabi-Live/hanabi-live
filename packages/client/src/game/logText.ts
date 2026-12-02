import type {
  ActionClue,
  ActionDiscard,
  ActionMisplay,
  ActionPlay,
  EndCondition,
  GameMetadata,
  HiddenClue,
  LogEntry,
  MsgClue,
  NumPlayers,
  Perspective,
  PlayerIndex,
  Variant,
} from "@hanabi-live/game";
import {
  getCardName,
  getCardSlot,
  getClueName,
  getVariantById,
  getVisibleClueType,
  isPassTurnClue,
} from "@hanabi-live/game";
import type { Tuple } from "complete-common";
import {
  HOUR_IN_MILLISECONDS,
  MINUTE_IN_MILLISECONDS,
  SECOND_IN_MILLISECONDS,
  assertDefined,
} from "complete-common";

const SECONDS_PER_MINUTE = MINUTE_IN_MILLISECONDS / SECOND_IN_MILLISECONDS;
const SECONDS_PER_HOUR = HOUR_IN_MILLISECONDS / SECOND_IN_MILLISECONDS;

// The words of the action log. The game records what happened (see `LogEntry`), and these functions
// write it as the lines that the screens show.

export const HYPO_PREFIX = "[Hypo] ";
const NUMBER_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
] as const;

/** Returns a small number as a word, such as "three", or "unknown" when it has no word. */
export function getNumberWord(number: number): string {
  return NUMBER_WORDS[number] ?? "unknown";
}

export function getGoesFirstText(
  playerIndex: PlayerIndex | undefined,
  playerNames: Readonly<Tuple<string, NumPlayers>>,
): string {
  const playerName =
    playerIndex === undefined
      ? "[unknown]"
      : (playerNames[playerIndex] ?? "[unknown]");

  return `${playerName} goes first`;
}

function getClueText(
  action: ActionClue,
  targetHand: readonly number[],
  perspective: Perspective,
  metadata: GameMetadata,
): string {
  const giver = metadata.playerNames[action.playerIndex] ?? "unknown";
  const target = metadata.playerNames[action.receiverIndex] ?? "unknown";
  const word = getNumberWord(action.orders.length);
  const variant = getVariantById(metadata.options.variantId);
  const hypoPrefix = perspective === "hypothetical" ? HYPO_PREFIX : "";

  if (isPassTurnClue(action)) {
    return `${hypoPrefix}${giver} passes the turn`;
  }

  // First, handle the case of clue text in some special variants.
  if (action.clue.type === undefined || variant.cowAndPig || variant.duck) {
    const actionName = getClueActionName(action.clue, variant);
    const targetSuffix = target.endsWith("s") ? "'" : "'s";

    // Create a list of slot numbers that correspond to the cards touched.
    const slots: number[] = [];
    for (const order of action.orders) {
      const slot = getCardSlot(order, targetHand);
      assertDefined(slot, `Failed to get the slot for card: ${order}`);

      slots.push(slot);
    }
    slots.sort((a, b) => a - b);

    const slotWord = slots.length === 1 ? "slot" : "slots";
    const slotsText = slots.join("/");

    return `${hypoPrefix}${giver} ${actionName} at ${target}${targetSuffix} ${slotWord} ${slotsText}`;
  }

  // Handle the default case of a normal clue.
  let clueName = getClueName(action.clue, variant);
  if (action.orders.length !== 1) {
    clueName += "s";
  }

  return `${hypoPrefix}${giver} tells ${target} about ${word} ${clueName}`;
}

function getClueActionName(
  msgClue: MsgClue | HiddenClue,
  variant: Variant,
): string {
  const visibleType = getVisibleClueType(msgClue);
  if (visibleType === undefined) {
    return "quacks";
  }
  if (variant.cowAndPig) {
    switch (visibleType) {
      case "color": {
        return "moos";
      }

      case "rank": {
        return "oinks";
      }
    }
  }

  return variant.duck ? "quacks" : "clues";
}

/** The subject of a line of the action log about the whole team. */
const TEAM = "Players";

/** The voters of a game that the players voted to end, when they are not known. */
const UNKNOWN_VOTERS = "The players";

/** How each line about the whole team starts. No line about one player starts like this. */
const TEAM_TEXT_STARTS = [
  `${TEAM} score `,
  `${TEAM} were idle `,
  `${TEAM} lose!`,
  `${UNKNOWN_VOTERS} voted `,
] as const;

/**
 * Whether a line of the action log is about the whole team (see `getGameOverText`), and not about
 * the action of one player. A player can have a name that starts such a line, such as "Players".
 */
export function isTeamLogText(text: string): boolean {
  return TEAM_TEXT_STARTS.some((start) => text.startsWith(start));
}

function getGameOverText(
  endCondition: EndCondition,
  playerIndex: PlayerIndex | undefined,
  score: number,
  metadata: GameMetadata,
  votes: readonly PlayerIndex[],
): string {
  const playerName = getPlayerName(playerIndex, metadata);

  switch (endCondition) {
    case "normal": {
      return `${TEAM} score ${score} points.`;
    }

    case "strikeout": {
      break;
    }

    case "timeout": {
      return `${playerName} ran out of time!`;
    }

    case "terminatedByPlayer": {
      return `${playerName} terminated the game!`;
    }

    case "terminatedByVote": {
      const playerNames = getPlayerNames(votes, metadata);
      return `${playerNames} voted to terminate the game!`;
    }

    case "idleTimeout": {
      return `${TEAM} were idle for too long.`;
    }

    case "allOrNothingFail": {
      break;
    }

    case "allOrNothingSoftlock": {
      return `${playerName} was left with 0 cards and no clue to give!`;
    }
  }

  return `${TEAM} lose!`;
}

/** Returns the names of the players in order, such as "Alice, Bob, and Carol". */
export function getPlayerNames(
  playerIndices: readonly PlayerIndex[],
  metadata: GameMetadata,
): string {
  // A replay does not know who voted.
  if (playerIndices.length === 0) {
    return UNKNOWN_VOTERS;
  }

  const playerNames = playerIndices.map((i) => getPlayerName(i, metadata));
  playerNames.sort();

  if (playerNames.length === 2) {
    return `${playerNames[0]} and ${playerNames[1]}`;
  }

  const playerNamesExceptLast = playerNames.slice(0, -1);
  return `${playerNamesExceptLast.join(", ")}, and ${playerNames.at(-1)}`;
}

function getPlayText(
  action: ActionPlay | ActionMisplay,
  slot: number | undefined,
  touched: boolean,
  perspective: Perspective,
  metadata: GameMetadata,
): string {
  const variant = getVariantById(metadata.options.variantId);
  const playerName = getPlayerName(action.playerIndex, metadata);

  const cardIsHidden =
    action.identity === undefined
    || (variant.throwItInAHole && perspective === "seat");

  const cardName = cardIsHidden
    ? "a card"
    : getCardName(action.identity.suitIndex, action.identity.rank, variant);

  const location = slot === undefined ? "the deck" : `slot #${slot}`;
  const suffix = touched ? "" : " (blind)";
  const hypoPrefix = perspective === "hypothetical" ? HYPO_PREFIX : "";
  const playText =
    !cardIsHidden && action.type === "misplay" ? "fails to play" : "plays";

  return `${hypoPrefix}${playerName} ${playText} ${cardName} from ${location}${suffix}`;
}

function getDiscardText(
  action: ActionDiscard,
  slot: number | undefined,
  touched: boolean,
  critical: boolean,
  perspective: Perspective,
  metadata: GameMetadata,
): string {
  const variant = getVariantById(metadata.options.variantId);
  const playerName = getPlayerName(action.playerIndex, metadata);

  // A discarded card is face up, also in "Throw It in a Hole" variants. (A failed play there is a
  // play, not a discard.)
  const cardName =
    action.identity === undefined
      ? "a card"
      : getCardName(action.identity.suitIndex, action.identity.rank, variant);

  const location = slot === undefined ? "the deck" : `slot #${slot}`;
  const suffix = getDiscardTextSuffix(touched, critical);
  const hypoPrefix = perspective === "hypothetical" ? HYPO_PREFIX : "";

  return `${hypoPrefix}${playerName} discards ${cardName} from ${location}${suffix}`;
}

function getDiscardTextSuffix(touched: boolean, critical: boolean): string {
  // The critical suffix takes precedence over the clued suffix.
  if (critical) {
    return " (critical)";
  }

  if (touched) {
    return " (clued)";
  }

  return "";
}

export function getPlayerName(
  playerIndex: PlayerIndex | undefined,
  metadata: GameMetadata,
): string {
  return playerIndex === undefined
    ? "[unknown]"
    : (metadata.playerNames[playerIndex] ?? "[unknown]");
}

/** Formats a duration in milliseconds as `secondsToClockString` does. A negative one is 0. */
export function millisecondsToClockString(milliseconds: number): string {
  const time = Math.max(milliseconds, 0);
  return secondsToClockString(Math.ceil(time / SECOND_IN_MILLISECONDS));
}

/** Formats a duration as "m:ss", or as "h:mm:ss" when it is at least an hour long. */
export function secondsToClockString(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR);
  const minutes = Math.floor(
    (totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE,
  );
  const seconds = padTwoDigits(totalSeconds % SECONDS_PER_MINUTE);

  return hours > 0
    ? `${hours}:${padTwoDigits(minutes)}:${seconds}`
    : `${minutes}:${seconds}`;
}

function padTwoDigits(value: number): string {
  return value.toString().padStart(2, "0");
}

/** A line of the action log, as the screens show it. */
export interface LogLine {
  readonly turn: number;
  readonly text: string;
}

/** The line of each entry, so that an entry has the same line object in every state. */
const logLines = new WeakMap<LogEntry, LogLine>();

/** The line that an entry of the action log shows. */
export function getLogLine(entry: LogEntry, metadata: GameMetadata): LogLine {
  let line = logLines.get(entry);
  if (line === undefined) {
    line = {
      turn: entry.turn,
      text: getLogText(entry, metadata),
    };
    logLines.set(entry, line);
  }
  return line;
}

/** The lines of the action log. */
export function getLogLines(
  log: readonly LogEntry[],
  metadata: GameMetadata,
): readonly LogLine[] {
  return log.map((entry) => getLogLine(entry, metadata));
}

function getLogText(entry: LogEntry, metadata: GameMetadata): string {
  switch (entry.type) {
    case "clue": {
      return getClueText(
        entry.action,
        entry.targetHand,
        entry.perspective,
        metadata,
      );
    }

    case "play": {
      return getPlayText(
        entry.action,
        entry.slot,
        entry.touched,
        entry.perspective,
        metadata,
      );
    }

    case "discard": {
      return getDiscardText(
        entry.action,
        entry.slot,
        entry.touched,
        entry.critical,
        entry.perspective,
        metadata,
      );
    }

    case "goesFirst": {
      return getGoesFirstText(entry.playerIndex, metadata.playerNames);
    }

    case "gameOver": {
      return getGameOverText(
        entry.endCondition,
        entry.playerIndex,
        entry.score,
        metadata,
        entry.voters,
      );
    }

    case "playerTime": {
      const playerName = getPlayerName(entry.playerIndex, metadata);
      const duration = millisecondsToClockString(entry.milliseconds);
      return metadata.options.timeControl === undefined
        ? `${playerName} took: ${duration}`
        : `${playerName} had ${duration} left`;
    }

    case "gameDuration": {
      return `The total game duration was: ${millisecondsToClockString(entry.milliseconds)}`;
    }
  }
}
