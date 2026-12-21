import { millisecondsToClockString } from "@hanabi-live/client-core/clockString.ts";
import { pluralize } from "@hanabi-live/client-core/utils.ts";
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
  Perspective,
  PlayerIndex,
  Variant,
} from "@hanabi-live/game";
import {
  getCardName,
  getCardSlot,
  getClueName,
  getVariantByRecipe,
  MAX_STRIKES,
} from "@hanabi-live/game";
import { assertDefined } from "complete-common";
import type { ClueAnimal } from "./clueAnimal.ts";
import { getClueAnimal } from "./clueAnimal.ts";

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
function getNumberWord(number: number): string {
  return NUMBER_WORDS[number] ?? "unknown";
}

function getClueText(
  action: ActionClue,
  targetHand: readonly number[],
  perspective: Perspective,
  metadata: GameMetadata,
): string {
  const giver = getPlayerName(action.playerIndex, metadata);
  const target = getPlayerName(action.receiverIndex, metadata);
  const word = getNumberWord(action.orders.length);
  const variant = getVariantByRecipe(metadata.options.variantRecipe);
  const hypoPrefix = getHypoPrefix(perspective);

  // First, handle the case of clue text in some special variants.
  if (action.clue.type === undefined || variant.cowAndPig || variant.duck) {
    const actionName = getClueActionName(action.clue, variant);

    // Create a list of slot numbers that correspond to the cards touched.
    const slots: number[] = [];
    for (const order of action.orders) {
      const slot = getCardSlot(order, targetHand);
      assertDefined(slot, `Failed to get the slot for card: ${order}`);

      slots.push(slot);
    }
    slots.sort((a, b) => a - b);

    const slotWord = pluralize(slots.length, "slot");
    const slotsText = slots.join("/");

    return `${hypoPrefix}${giver} ${actionName} at ${getPossessive(target)} ${slotWord} ${slotsText}`;
  }

  // Handle the default case of a normal clue.
  let clueName = getClueName(action.clue, variant);
  if (action.orders.length !== 1) {
    clueName += "s";
  }

  return `${hypoPrefix}${giver} tells ${target} about ${word} ${clueName}`;
}

/** The verb of a clue that sounds like an animal. */
const ANIMAL_ACTION_NAMES = {
  quack: "quacks",
  moo: "moos",
  oink: "oinks",
} as const satisfies Record<ClueAnimal, string>;

function getClueActionName(
  msgClue: MsgClue | HiddenClue,
  variant: Variant,
): string {
  const animal = getClueAnimal(msgClue, variant);
  return animal === undefined ? "clues" : ANIMAL_ACTION_NAMES[animal];
}

/** The subject of a line of the action log about the whole team. */
const TEAM = "Players";

/** The voters of a game that the players voted to end, when they are not known. */
const UNKNOWN_VOTERS = "The players";

/**
 * The player whose action an entry of the action log records, if any. The end of a game that one
 * player caused belongs to that player. A vote by several players, and a line about the whole team,
 * belong to no one.
 */
export function getLogEntryPlayerIndex(
  entry: LogEntry,
): PlayerIndex | undefined {
  switch (entry.type) {
    case "clue":
    case "play":
    case "discard": {
      return entry.action.playerIndex;
    }

    case "goesFirst":
    case "playerTime": {
      return entry.playerIndex;
    }

    case "gameOver": {
      return getGameOverPlayerIndex(entry);
    }

    case "gameDuration": {
      return undefined;
    }
  }
}

function getGameOverPlayerIndex(
  entry: Extract<LogEntry, { type: "gameOver" }>,
): PlayerIndex | undefined {
  switch (entry.endCondition) {
    case "timeout":
    case "terminatedByPlayer":
    case "allOrNothingSoftlock": {
      return entry.playerIndex;
    }

    case "terminatedByVote": {
      return entry.voters.length === 1 ? entry.voters[0] : undefined;
    }

    case "normal":
    case "strikeout":
    case "idleTimeout":
    case "allOrNothingFail": {
      return undefined;
    }
  }
}

function getGameOverText(
  endCondition: EndCondition,
  playerIndex: PlayerIndex | undefined,
  score: number,
  metadata: GameMetadata,
  votes: readonly PlayerIndex[],
): string {
  switch (endCondition) {
    case "normal": {
      return `${TEAM} score ${score} ${pluralize(score, "point")}.`;
    }

    case "strikeout":
    case "allOrNothingFail": {
      return `${TEAM} lose.`;
    }

    case "timeout": {
      return `${getPlayerName(playerIndex, metadata)} ran out of time.`;
    }

    case "terminatedByPlayer":
    case "terminatedByVote":
    case "idleTimeout":
    case "allOrNothingSoftlock": {
      const description = getGameOverDescription(
        endCondition,
        playerIndex,
        metadata,
        votes,
      );
      assertDefined(
        description,
        `Failed to get the description of the end condition: ${endCondition}`,
      );
      return description;
    }
  }
}

/**
 * A sentence that explains how a game ended, for the tooltip of its summary. The classic screen's
 * action log uses the same sentences where it can (see `getGameOverText`).
 */
export function getGameOverDescription(
  endCondition: EndCondition,
  playerIndex: PlayerIndex | undefined,
  metadata: GameMetadata,
  voters: readonly PlayerIndex[],
): string | undefined {
  const playerName = getPlayerName(playerIndex, metadata);

  switch (endCondition) {
    case "normal": {
      return "Players finished the game normally.";
    }

    case "strikeout": {
      return `Players had ${getNumberWord(MAX_STRIKES)} misplayed cards.`;
    }

    // The summary already says who ran out of time.
    case "timeout": {
      return undefined;
    }

    case "terminatedByPlayer": {
      return `${playerName} terminated the game.`;
    }

    case "terminatedByVote": {
      return `${getPlayerNames(voters, metadata)} voted to terminate the game.`;
    }

    case "idleTimeout": {
      return "Players were idle for too long.";
    }

    // The game ends as soon as the maximum score drops below a perfect score.
    case "allOrNothingFail": {
      return "A perfect score was no longer possible.";
    }

    case "allOrNothingSoftlock": {
      return `${playerName} was left with 0 cards and no clue to give.`;
    }
  }
}

/** Returns the names of the players in alphabetical order, such as "Alice, Bob, and Carol". */
function getPlayerNames(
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
  const variant = getVariantByRecipe(metadata.options.variantRecipe);
  const playerName = getPlayerName(action.playerIndex, metadata);

  const cardIsHidden =
    action.identity === undefined
    || (variant.throwItInAHole && perspective === "seat");

  const cardName = cardIsHidden
    ? "a card"
    : getCardName(action.identity.suitIndex, action.identity.rank, variant);

  const playText =
    !cardIsHidden && action.type === "misplay" ? "fails to play" : "plays";

  return getCardMoveText(
    perspective,
    playerName,
    playText,
    cardName,
    slot,
    touched ? "" : " (blind)",
  );
}

function getDiscardText(
  action: ActionDiscard,
  slot: number | undefined,
  touched: boolean,
  critical: boolean,
  perspective: Perspective,
  metadata: GameMetadata,
): string {
  const variant = getVariantByRecipe(metadata.options.variantRecipe);
  const playerName = getPlayerName(action.playerIndex, metadata);

  // A discarded card is face up, also in "Throw It in a Hole" variants. (A failed play there is a
  // play, not a discard.)
  const cardName =
    action.identity === undefined
      ? "a card"
      : getCardName(action.identity.suitIndex, action.identity.rank, variant);

  return getCardMoveText(
    perspective,
    playerName,
    "discards",
    cardName,
    slot,
    getDiscardTextSuffix(touched, critical),
  );
}

/** A line about a card that a player plays or discards from a slot of their hand or the deck. */
function getCardMoveText(
  perspective: Perspective,
  playerName: string,
  verb: string,
  cardName: string,
  slot: number | undefined,
  suffix: string,
): string {
  const location = slot === undefined ? "the deck" : `slot #${slot}`;
  return `${getHypoPrefix(perspective)}${playerName} ${verb} ${cardName} from ${location}${suffix}`;
}

/** The start of a line about a move in a hypothetical. */
function getHypoPrefix(perspective: Perspective): string {
  return perspective === "hypothetical" ? HYPO_PREFIX : "";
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

/** The name of a player whom the game does not know. */
const UNKNOWN_PLAYER_NAME = "[unknown]";

export function getPlayerName(
  playerIndex: PlayerIndex | undefined,
  metadata: GameMetadata,
): string {
  return playerIndex === undefined
    ? UNKNOWN_PLAYER_NAME
    : (metadata.playerNames[playerIndex] ?? UNKNOWN_PLAYER_NAME);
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
      return `${getPlayerName(entry.playerIndex, metadata)} goes first`;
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

/** Returns the possessive of a name, such as "Alice's" or "James'". */
export function getPossessive(name: string): string {
  return name.endsWith("s") ? `${name}'` : `${name}'s`;
}
