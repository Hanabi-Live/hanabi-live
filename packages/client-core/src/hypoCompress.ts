import { replayGameSchema } from "@hanabi-live/data";
import type { EndCondition } from "@hanabi-live/game";
import {
  DEFAULT_PLAYER_NAMES,
  DEFAULT_VARIANT_RECIPE,
  endConditionSchema,
  MAX_PLAYERS,
  MIN_PLAYERS,
} from "@hanabi-live/game";
import { assertDefined, parseIntSafe } from "complete-common";
import equal from "fast-deep-equal";
import * as z from "zod";

/** A game in the replay format, generated from the server's contract. */
export type GameJson = z.input<typeof replayGameSchema>;
/** A deck card as parsing gives it, with the suit that a missing one defaults to. */
type DeckCard = NonNullable<z.output<typeof replayGameSchema>["deck"]>[number];
type Action = NonNullable<GameJson["actions"]>[number];

// Compressed games in shared links store these numbers.
/* eslint-disable complete/no-number-enums */
/** The type of an action in a compressed game. */
enum CompactType {
  Play = 0,
  Discard = 1,
  ColorClue = 2,
  RankClue = 3,
  GameOver = 4,
}
/* eslint-enable complete/no-number-enums */

/**
 * An action with numbers for its type and value, which is the form that a compressed game holds.
 */
interface CompactAction {
  readonly type: CompactType;
  readonly target: number | undefined;
  readonly value: number | undefined;
}

const actionSchema = replayGameSchema
  .unwrap()
  .shape.actions.unwrap()
  .unwrap().element;
const deckCardSchema = replayGameSchema
  .unwrap()
  .shape.deck.unwrap()
  .unwrap().element;

interface MinMax {
  min: number;
  max: number;
}

/**
 * The number of comma-separated parts that every compressed game has: the players and deck, the
 * actions, the recipe of the variant, and the seed.
 */
const COMPRESSED_PARTS = 4;

/** The recipe of the variant comes after the parts that hyphens wrap. */
const RECIPE_PART = 2;

/** The seed is the last of the parts that every compressed game has. */
const SEED_PART = COMPRESSED_PARTS - 1;

/**
 * The optional part after the seed: the players' notes, as base64url-encoded JSON. A game without
 * notes leaves it out.
 */
const NOTES_PART = COMPRESSED_PARTS;

/**
 * The optional part after the notes: the number of actions before a hypothetical, in decimal (see
 * `hypotheticalStart` of the replay format). A game with a hypothetical and without notes has an
 * empty notes part before it.
 */
const HYPOTHETICAL_START_PART = NOTES_PART + 1;

/** The characters of base64url without padding, which a replay URL can hold. */
const BASE64URL_PATTERN = /^[\w-]+$/u;

const notesSchema = replayGameSchema.unwrap().shape.notes;
const hypotheticalStartSchema = replayGameSchema
  .unwrap()
  .shape.hypotheticalStart.unwrap();

/** The characters of a recipe, such as "r-y-g-b-p_cm". */
const RECIPE_PATTERN = /^[\d\-._a-z]+$/u;

/** How often a hyphen is inserted so that a long compressed game wraps when it is posted. */
const HYPHEN_INTERVAL = 20;

/** The length of the min and max digits that start a compressed deck or list of actions. */
const RANGE_HEADER_LENGTH = 2;

/** The characters that a seed can have, so that it fits in a link. */
const SEED_PATTERN = /^[\d\-A-Za-z]*$/u;

const BASE62 = "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * The number of characters of an action's target, which can hold an absent target and every card
 * order.
 */
const TARGET_LENGTH = 2;

/** The length of a compressed action: one character for its type and value, then its target. */
const COMPRESSED_ACTION_LENGTH = 1 + TARGET_LENGTH;

/** A compressed game-over action stores its end condition as its position in this list. */
const END_CONDITIONS: readonly EndCondition[] = endConditionSchema.options;

/** The end condition that a compressed action names, or undefined when it names none. */
function endCondition(index: number | undefined): EndCondition | undefined {
  return index === undefined ? undefined : END_CONDITIONS[index];
}

/**
 * Compresses a string representing a `GameJson` object. Returns undefined if the compression fails.
 *
 * The resulting string is composed of four substrings separated by commas:
 * - The first substring represents the number of players and the deck.
 * - The second substring represents the actions.
 * - The third substring is the recipe of the variant.
 * - The fourth substring is the seed (empty for an unspecified seed).
 * - An optional fifth substring has the players' notes, as base64url-encoded JSON.
 * - An optional sixth substring has the number of actions before a hypothetical, in decimal. The
 *   actions after them are the moves of the hypothetical. Then the fifth substring is empty when
 *   there are no notes.
 *
 * Hyphens are added to the first two substrings to make URL text wrap when posting. The recipe and
 * the seed are appended verbatim, because their hyphens have a meaning.
 */
export function shrink(jsonString: string): string | undefined {
  const gameDataJson = parseGameJson(jsonString);
  if (gameDataJson === undefined) {
    return undefined;
  }

  const compressed = gameJsonCompress(gameDataJson);
  if (compressed === undefined) {
    return undefined;
  }

  // Check if compression succeeded.
  const decompressed = expand(compressed);
  return decompressed === undefined
    || !equal(gameDataJson, parseGameJson(decompressed))
    ? undefined
    : compressed;
}

function parseGameJson(jsonString: string) {
  try {
    const result = replayGameSchema.safeParse(JSON.parse(jsonString));
    return result.success ? result.data : undefined;
  } catch {
    return undefined;
  }
}

/** Decompresses a string into a `GameJson` object. Returns undefined if decompression fails. */
export function expand(data: string): string | undefined {
  const parts = data.split(",");
  const seed = parts[SEED_PART];
  const recipe = parts[RECIPE_PART];
  if (
    seed === undefined
    || recipe === undefined
    || !RECIPE_PATTERN.test(recipe)
    || parts.length < COMPRESSED_PARTS
    || parts.length > HYPOTHETICAL_START_PART + 1
    || !SEED_PATTERN.test(seed)
  ) {
    return undefined;
  }
  const notesPart = parts[NOTES_PART];
  const hypotheticalStartPart = parts[HYPOTHETICAL_START_PART];
  // Only a game with a hypothetical has an empty notes part.
  const notes =
    notesPart === undefined
    || (notesPart === "" && hypotheticalStartPart !== undefined)
      ? []
      : decodeNotes(notesPart);
  if (notes === undefined) {
    return undefined;
  }
  const hypotheticalStart =
    hypotheticalStartPart === undefined
      ? undefined
      : decodeHypotheticalStart(hypotheticalStartPart);
  if (hypotheticalStartPart !== undefined && hypotheticalStart === undefined) {
    return undefined;
  }
  // Remove wrapping hyphens from the compressed data, never from the recipe or the seed.
  const normal = parts.slice(0, RECIPE_PART).join(",").replaceAll("-", "");

  const [playersAndDeck, actionsString] = normal.split(",", RECIPE_PART);
  assertDefined(
    playersAndDeck,
    "Failed to parse the players and deck from the compressed hypothetical string.",
  );
  assertDefined(
    actionsString,
    "Failed to parse the actions from the compressed hypothetical string.",
  );

  const numberPlayersString = playersAndDeck.charAt(0);
  const numPlayers = parseIntSafe(numberPlayersString);
  if (numPlayers === undefined) {
    return undefined;
  }

  const players = getPlayers(numPlayers);
  if (players.length === 0) {
    return undefined;
  }

  const deckString = playersAndDeck.slice(1);
  const deck = decompressDeck(deckString);
  if (deck === undefined) {
    return undefined;
  }

  const actions = decompressActions(actionsString);
  if (
    actions === undefined
    || (hypotheticalStart !== undefined && hypotheticalStart > actions.length)
  ) {
    return undefined;
  }

  // The server checks the recipe when it creates the replay.
  const original: GameJson = {
    playerNames: [...players],
    deck: [...deck],
    actions: [...actions],
    options: {
      variantRecipe: recipe,
    },
    notes,
    ...(seed !== "" && { seed }),
    ...(hypotheticalStart !== undefined && { hypotheticalStart }),
  };

  return JSON.stringify(original);
}

/** Compresses a `GameJson` object into a string. Returns undefined if compression fails. */
function gameJsonCompress(
  data: z.output<typeof replayGameSchema>,
): string | undefined {
  // An empty last part is a game without a seed.
  const seed = data.seed ?? "";
  if (!SEED_PATTERN.test(seed)) {
    return undefined;
  }

  // Number of players
  const numberOfPlayers = data.playerNames?.length ?? 0;
  if (numberOfPlayers < MIN_PLAYERS || numberOfPlayers > MAX_PLAYERS) {
    return undefined;
  }
  let out = numberOfPlayers.toString();

  // Deck
  const deck = compressDeck(data.deck ?? []);
  if (deck === undefined) {
    return undefined;
  }
  out += `${deck},`;

  // Actions
  const actions = compressActions(data.actions ?? []);
  out += actions;

  // Add hyphens for URL posting (hyphens make the text wrap).
  out = out.match(new RegExp(`.{1,${HYPHEN_INTERVAL}}`, "gu"))!.join("-");

  const recipe = data.options?.variantRecipe ?? DEFAULT_VARIANT_RECIPE;
  if (!RECIPE_PATTERN.test(recipe)) {
    return undefined;
  }
  const notes =
    data.notes === undefined || data.notes.length === 0
      ? ""
      : encodeNotes(data.notes);
  let optional = notes === "" ? "" : `,${notes}`;
  if (data.hypotheticalStart !== undefined) {
    optional = `,${notes},${data.hypotheticalStart}`;
  }
  return `${out},${recipe},${seed}${optional}`;
}

/** Reads the number of actions before a hypothetical. Returns undefined if it is invalid. */
function decodeHypotheticalStart(data: string): number | undefined {
  if (!/^\d+$/u.test(data)) {
    return undefined;
  }
  const result = hypotheticalStartSchema.safeParse(parseIntSafe(data));
  return result.success ? result.data : undefined;
}

/** Encodes bytes as base64url, without the padding. */
export function encodeBase64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, (byte) => String.fromCodePoint(byte)).join(
    "",
  );
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

/** Encodes the players' notes as base64url JSON, without padding. */
function encodeNotes(notes: ReadonlyArray<readonly string[]>): string {
  return encodeBase64Url(new TextEncoder().encode(JSON.stringify(notes)));
}

/** Decodes the players' notes that `encodeNotes` wrote. Returns undefined if they are invalid. */
function decodeNotes(
  data: string,
): ReadonlyArray<readonly string[]> | undefined {
  if (!BASE64URL_PATTERN.test(data)) {
    return undefined;
  }
  try {
    const binary = atob(data.replaceAll("-", "+").replaceAll("_", "/"));
    const bytes = Uint8Array.from(binary, (char) => char.codePointAt(0)!);
    const json = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const result = notesSchema.safeParse(JSON.parse(json));
    return result.success ? result.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Compresses an array of `DeckCard` into a string. The first two characters of the string are
 * numbers containing the min and max values of `DeckCard.rank`. The rest of the string contains a
 * series of strings one character long, each representing a `DeckCard`.
 */
function compressDeck(deck: readonly DeckCard[]): string | undefined {
  const rankRange = getMinMax(deck.map((card) => card.rank));
  if (rankRange === undefined || !isMinMaxValid(rankRange)) {
    return undefined;
  }

  let out = `${rankRange.min}${rankRange.max}`;
  for (const card of deck) {
    out += deckCardToString(card, rankRange);
  }

  return out;
}

/**
 * Decompresses a string into an array of `DeckCard`. The first two characters of the string must be
 * numbers containing the min and max values of `DeckCard.rank`. The rest of the string must be
 * composed of a series of strings one character long, each representing a `DeckCard`.
 */
function decompressDeck(src: string): readonly DeckCard[] | undefined {
  const deck: DeckCard[] = [];

  const rankRange = parseRangeHeader(src);
  if (rankRange === undefined || !isMinMaxValid(rankRange)) {
    return undefined;
  }

  let s = RANGE_HEADER_LENGTH;
  while (s < src.length) {
    const compressedDeckCard = src.charAt(s);
    const deckCard = stringToDeckCard(compressedDeckCard, rankRange);
    if (deckCard === undefined) {
      return undefined;
    }
    deck.push(deckCard);
    s++;
  }
  return deck;
}

/**
 * Converts a `DeckCard` into a string. The returned string is one character long, representing
 * `DeckCard.suitIndex` and `DeckCard.rank`.
 */
function deckCardToString(card: DeckCard, rankRange: MinMax): string {
  const r = rankRange.max - rankRange.min + 1;
  const index = card.suitIndex * r + (card.rank - rankRange.min);
  return BASE62.charAt(index);
}

/**
 * Converts a compressed string into a `DeckCard`. The string must be one character long,
 * representing `DeckCard.suitIndex` and `DeckCard.rank`.
 */
function stringToDeckCard(
  src: string,
  rankRange: MinMax,
): DeckCard | undefined {
  const r = rankRange.max - rankRange.min + 1;
  const index = BASE62.indexOf(src);
  const rank = (index % r) + rankRange.min;
  const suitIndex = Math.floor(index / r);

  const result = deckCardSchema.safeParse({
    suitIndex,
    rank,
  });
  return result.success ? result.data : undefined;
}

/**
 * Compresses an array of `Action` into a string. The first two characters of the string are numbers
 * containing the min and max values of `Action.type`. The rest of the string contains one `Action`
 * after another, each `COMPRESSED_ACTION_LENGTH` characters long.
 */
function compressActions(actions: readonly Action[]): string {
  const compactActions = actions.map(toCompactAction);

  // Find min/max values of Action.type.
  const typeRange = getMinMax(compactActions.map((action) => action.type));
  if (typeRange === undefined || !isMinMaxValid(typeRange)) {
    // Empty actions still require min/max values.
    return "00";
  }

  const actionStrings = compactActions.map((action) =>
    actionToString(action, typeRange),
  );
  return `${typeRange.min}${typeRange.max}${actionStrings.join("")}`;
}

/**
 * Decompresses a string into an array of `Action`. The first two characters of the string must be
 * numbers containing the min and max values of `Action.type`. The rest of the string must be one
 * `Action` after another, as `compressActions` writes them.
 */
function decompressActions(src: string): readonly Action[] | undefined {
  const actions: Action[] = [];

  const typeRange = parseRangeHeader(src);
  if (typeRange === undefined) {
    return undefined;
  }
  if (!isMinMaxValid(typeRange)) {
    return [];
  }

  let s = RANGE_HEADER_LENGTH;
  while (s < src.length) {
    const compressedAction = src.slice(s, s + COMPRESSED_ACTION_LENGTH);
    if (compressedAction.length < COMPRESSED_ACTION_LENGTH) {
      return undefined;
    }
    const action = stringToAction(compressedAction, typeRange);
    if (action === undefined) {
      return undefined;
    }
    actions.push(action);
    s += COMPRESSED_ACTION_LENGTH;
  }

  return actions;
}

/**
 * Converts an `Action` into a string: one character for `Action.type` and `Action.value`, then
 * `TARGET_LENGTH` characters for `Action.target`.
 */
function actionToString(action: CompactAction, typeRange: MinMax): string {
  const r = typeRange.max - typeRange.min + 1;
  const index = encodeOptional(action.value) * r + action.type - typeRange.min;
  let target = encodeOptional(action.target);
  let targetString = "";
  for (let i = 0; i < TARGET_LENGTH; i++) {
    targetString = BASE62.charAt(target % BASE62.length) + targetString;
    target = Math.floor(target / BASE62.length);
  }
  return BASE62.charAt(index) + targetString;
}

/** A compressed action stores a number that may be absent as 0 when absent, or as one more. */
function encodeOptional(value: number | undefined): number {
  return value === undefined ? 0 : value + 1;
}

function decodeOptional(encoded: number): number | undefined {
  return encoded === 0 ? undefined : encoded - 1;
}

/**
 * Converts a compressed string into an `Action`. Its first character represents `Action.type` and
 * `Action.value`, and the rest represents `Action.target`.
 */
function stringToAction(src: string, typeRange: MinMax): Action | undefined {
  const r = typeRange.max - typeRange.min + 1;
  const index = BASE62.indexOf(src.charAt(0));
  let type = index % r;
  const val = Math.floor((index - type) / r);
  type += typeRange.min;
  let target = 0;
  for (const character of src.slice(1)) {
    const digit = BASE62.indexOf(character);
    if (digit === -1) {
      return undefined;
    }
    target = target * BASE62.length + digit;
  }
  const recordedType = z.enum(CompactType).safeParse(type);
  if (!recordedType.success) {
    return undefined;
  }

  return fromCompactAction({
    type: recordedType.data,
    target: decodeOptional(target),
    value: decodeOptional(val),
  });
}

/** The compact form of an action. */
function toCompactAction(action: Action): CompactAction {
  switch (action.type) {
    case "play": {
      return {
        type: CompactType.Play,
        target: action.order,
        value: undefined,
      };
    }

    case "discard": {
      return {
        type: CompactType.Discard,
        target: action.order,
        value: undefined,
      };
    }

    case "clue": {
      return {
        type:
          action.clue.type === "color"
            ? CompactType.ColorClue
            : CompactType.RankClue,
        target: action.receiverIndex,
        value:
          action.clue.type === "color" ? action.clue.color : action.clue.rank,
      };
    }

    case "gameOver": {
      return {
        type: CompactType.GameOver,
        target: action.playerIndex,
        value: END_CONDITIONS.indexOf(action.endCondition),
      };
    }
  }
}

function fromCompactAction(action: CompactAction): Action | undefined {
  const { target, value } = action;
  let named: unknown;
  switch (action.type) {
    case CompactType.Play: {
      named = {
        type: "play",
        order: target,
      };
      break;
    }

    case CompactType.Discard: {
      named = {
        type: "discard",
        order: target,
      };
      break;
    }

    case CompactType.ColorClue: {
      named = {
        type: "clue",
        receiverIndex: target,
        clue: {
          type: "color",
          color: value,
        },
      };
      break;
    }

    case CompactType.RankClue: {
      named = {
        type: "clue",
        receiverIndex: target,
        clue: {
          type: "rank",
          rank: value,
        },
      };
      break;
    }

    case CompactType.GameOver: {
      named = {
        type: "gameOver",
        endCondition: endCondition(value),
        ...(target !== undefined && { playerIndex: target }),
      };
      break;
    }
  }
  const result = actionSchema.safeParse(named);
  return result.success ? result.data : undefined;
}

/** Returns a string array of hypothetical players (Alice, Bob, etc.). */
function getPlayers(size: number): readonly string[] {
  return size < MIN_PLAYERS || size > MAX_PLAYERS
    ? []
    : DEFAULT_PLAYER_NAMES.slice(0, size);
}

/** Returns the minimum and maximum of the values, or undefined if there are none. */
function getMinMax(values: readonly number[]): MinMax | undefined {
  const [first, ...rest] = values;
  if (first === undefined) {
    return undefined;
  }

  const range: MinMax = {
    min: first,
    max: first,
  };
  for (const value of rest) {
    range.min = Math.min(range.min, value);
    range.max = Math.max(range.max, value);
  }

  return range;
}

/** Reads the min and max digits that start a compressed deck or list of actions. */
function parseRangeHeader(src: string): MinMax | undefined {
  const min = parseIntSafe(src.charAt(0));
  const max = parseIntSafe(src.charAt(1));
  return min === undefined || max === undefined
    ? undefined
    : {
        min,
        max,
      };
}

function isMinMaxValid(range: MinMax): boolean {
  return range.min >= 0 && range.min <= range.max;
}
