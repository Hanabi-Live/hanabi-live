// Users can chat in the lobby, in the pregame, and in a game. Logic for the game chat box is
// located separately in "client-game/src/chat.ts".

import type { ServerEventData, TableId } from "@hanabi-live/data";
import {
  CHAT_EMOJIS as emojis,
  CHAT_EMOTES as emotes,
  MAX_CHAT_LENGTH,
  PROJECT_NAME,
  SERVER_CHAT_COMMAND_NAMES,
  TYPING_TIMEOUT_MS,
} from "@hanabi-live/data";
import { eRange, isArray, trimPrefix } from "complete-common";
import { flushSync } from "react-dom";
import type { ChatLine, LocalPart } from "./ChatBox.tsx";
import { globals } from "./Globals.ts";
import type { LengthLimit } from "./LengthCounter.tsx";
import { countCharacters, rejectTooLong } from "./LengthCounter.tsx";
import { chatCommands } from "./chatCommands.ts";
import { LobbyChatDeletionState } from "./chatDeletion.ts";
import type { ChatRoom } from "./chatDraftsSlice.ts";
import { chatDraftChanged } from "./chatDraftsSlice.ts";
import { chatHistoryId, withoutShown } from "./chatHistory.ts";
import type { SuggestedSettings } from "./chatKind.ts";
import { chatAuthor, chatAuthorName, chatRecipient } from "./chatKind.ts";
import { LOCAL_STORAGE_KEY, TYPED_HISTORY_MAX_LENGTH } from "./constants.ts";
import { getJoinedTableId, getTableId } from "./joinedTable.ts";
import * as modals from "./modals.ts";
import { getOnlineUsernames } from "./onlineUsers.ts";
import { store } from "./store.ts";
import { Screen } from "./types/Screen.ts";
import { typingStopped } from "./typingSlice.ts";

/** Formats chat timestamps as 24-hour "HH:MM" regardless of the browser's locale. */
const chatTimeFormatter = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export type ChatData = ServerEventData["chat"];

/** The chat boxes that a message can go to (see `getChatBox`). */
type ChatBoxName = "lobby" | "pregame" | "game";

/** A chat box that the chat writes its lines to. The lobby and the game add theirs. */
export interface ChatBoxTarget {
  /** The lines that the box shows. */
  readonly getLines: () => readonly ChatLine[];
  /**
   * Adds a line, which shows the message `data`. With `beforeKey`, the line goes above the line
   * that has this key. Otherwise, it goes last.
   */
  readonly addLine: (
    line: ChatLine,
    data: ChatData,
    beforeKey: number | undefined,
  ) => void;
  /**
   * Whether the screen of the box shows no chat now, as a solo replay does. Then a private message
   * goes to the lobby chat, where we see it after we leave the screen.
   */
  readonly hidden?: () => boolean;
}

const chatBoxes = new Map<ChatBoxName, ChatBoxTarget>();

/** Lets the chat write the lines of a chat box. The app adds every box when the page starts. */
export function addChatBox(name: ChatBoxName, target: ChatBoxTarget): void {
  chatBoxes.set(name, target);
}

export enum SelfChatMessageType {
  Normal = "Normal",
  Info = "Info",
  Error = "Error",
}

/**
 * The least time between the typing reports that we send to the server. It is shorter than the
 * server's typing timeout so that the indicator does not flicker while we keep typing.
 */
const TYPING_REPORT_INTERVAL_MS = TYPING_TIMEOUT_MS / 2;

const SHRUG_COMMAND = "/shrug";

/** The "/shrug" command at the start of a message, in any case. */
const SHRUG_COMMAND_AT_START = /^\/shrug(?=\s|$)/iu;

// eslint-disable-next-line complete/require-ascii
const SHRUG = String.raw`¯\_(ツ)_/¯`;

/**
 * The limit of a chat message, which the server counts after it trims the message. The server
 * receives the message with its emojis and its shrug filled in.
 */
export const CHAT_LENGTH_LIMIT = {
  max: MAX_CHAT_LENGTH,
  left: (text) => MAX_CHAT_LENGTH - countCharacters(fillShortcuts(text.trim())),
  tooLongText: "Message is too long.",
} as const satisfies LengthLimit;

const emojiMap = new Map<string, string>();
const emojiList: string[] = [];
const emoteList: string[] = [];
let chatLineNum = 1;
const lobbyChatDeletionState = new LobbyChatDeletionState();
let lastPrivateMessageSender: string | undefined;

/** The player who sent us the last private message, whom "/r" replies to. */
export function getLastPrivateMessageSender(): string | undefined {
  return lastPrivateMessageSender;
}
let datetimeLastChatInput = Date.now();
let typedChatHistory: string[] = [];
/**
 * The state of browsing the typed history with the arrow keys, or undefined when not browsing.
 * `prefix` is the text typed before browsing started. `index` is the history entry shown, or
 * undefined when `prefix` is shown. `shown` is the text that browsing last put in the input.
 */
let typedChatHistoryBrowse:
  | { readonly prefix: string; index: number | undefined; shown: string }
  | undefined;
let tabCompleteWordListIndex: number | undefined;
let tabCompleteWordList: readonly string[] = [];
let tabCompleteOriginalText = "";
/** The text box that the matches above are for: a chat, or another input, such as a note's. */
let tabCompleteBox: ChatRoom | HTMLInputElement | undefined;
/**
 * The text that the last completion wrote. Code such as the emoji picker can change the text
 * without an "input" event, so a different text starts a new completion.
 */
let tabCompleteText: string | undefined;

export function init(): void {
  // (The chat inputs are React components that attach themselves.)

  // Make an emoji list/map and ensure that there are no overlapping emoji.
  for (const [emojiName, emoji] of Object.entries(emojis)) {
    if (emojiMap.has(emojiName)) {
      throw new Error(`Duplicate emoji found: ${emojiName}`);
    }
    emojiMap.set(emojiName, emoji);
    emojiList.push(`:${emojiName}:`);
    // (We use surrounding colons since that is the way that emoji are detected.)
  }

  // Make an emote list/map and ensure that there are no overlapping emotes.
  const emoteMap = new Map<string, boolean>(); // The map can be ephemeral.
  for (const emotesInCategory of Object.values(emotes)) {
    for (const emoteName of emotesInCategory) {
      if (emoteMap.has(emoteName)) {
        throw new Error(`Duplicate emote found: ${emoteName}`);
      }
      emoteMap.set(emoteName, true);
      emoteList.push(emoteName);
    }
  }

  // Retrieve the contents of the typed chat list from local storage (cookie).
  const typedChatHistoryString = localStorage.getItem(
    LOCAL_STORAGE_KEY.TYPED_CHAT_HISTORY,
  );
  if (
    typedChatHistoryString === null
    || typedChatHistoryString === ""
    || typedChatHistoryString === "[]"
  ) {
    return;
  }

  let potentialArray: unknown;
  try {
    potentialArray = JSON.parse(typedChatHistoryString);
  } catch {
    return;
  }

  if (isArray(potentialArray)) {
    typedChatHistory = potentialArray as string[];
  }
}

function getDraft(room: ChatRoom): string {
  return store.getState().chatDrafts[room];
}

/**
 * Changes what a chat input shows. The input shows it at once, so that the caller can then place
 * the caret. (A new text moves the caret to the end.)
 */
function setDraft(room: ChatRoom, text: string) {
  flushSync(() => {
    store.dispatch(
      chatDraftChanged({
        room,
        text,
      }),
    );
  });
}

/** Handles a change to a chat input's text. */
export function onChatInput(
  element: HTMLTextAreaElement,
  room: ChatRoom,
): void {
  // We have typed something new, so reset the tab-complete variables.
  tabResetAutoCompleteList();
  typedChatHistoryBrowse = undefined;
  input(element, room);
}

/** Handles a key in a chat input: Enter sends, and the arrows and Tab browse and complete. */
export function onChatKeyDown(
  element: HTMLTextAreaElement,
  room: ChatRoom,
  event: KeyboardEvent,
): void {
  // Sending and the history change the text without an "input" event, so they start a new
  // completion.
  if (
    event.key === "Enter"
    || event.key === "ArrowUp"
    || event.key === "ArrowDown"
  ) {
    tabResetAutoCompleteList();
  }

  // Enter also ends the composition of an input method, which must not send the message.
  if (event.key === "Enter" && !event.isComposing) {
    // Sending can open a modal, which focuses its button. Without this, the key press that follows
    // would press that button.
    event.preventDefault();
    send(room, element);
    return;
  }
  keydown(element, room, event);
}

function input(element: HTMLTextAreaElement, room: ChatRoom) {
  // A message is one line. Enter sends it, but a pasted text can have line breaks, which become
  // spaces.
  const text = element.value.replaceAll(/\r?\n/gu, " ");

  // If this is a pregame or game input, report to the server that we are typing. (But do not spam
  // the server with more than one message per interval.) The input of a table that we left can
  // still have the focus while it is hidden.
  if (room !== "lobby" && getTableId() !== undefined) {
    const datetimeNow = Date.now();
    if (datetimeNow - datetimeLastChatInput >= TYPING_REPORT_INTERVAL_MS) {
      datetimeLastChatInput = datetimeNow;
      globals.connection.send("chatTyping", {
        tableId: getJoinedTableId(),
      });
    }
  }

  // /r - A PM reply.
  if (text === "/r " && lastPrivateMessageSender !== undefined) {
    setDraft(room, `/pm ${lastPrivateMessageSender} `);
    return;
  }

  // /shrug, in any case, as with the other commands.
  if (text.toLowerCase() === SHRUG_COMMAND) {
    setDraft(room, SHRUG);
    return;
  }

  // Check for emoji substitution.
  // eslint-disable-next-line complete/require-ascii
  // For example, :100: --> 💯
  const newText = substituteEmoji(text);
  if (newText === undefined) {
    setDraft(room, text);
    return;
  }

  // A new value moves the caret to the end. Put it back after the text that was before it.
  const caret = element.selectionStart;
  setDraft(room, newText);
  const textBefore = text.slice(0, caret);
  const newCaret = Math.min(
    (substituteEmoji(textBefore) ?? textBefore).length,
    newText.length,
  );
  element.setSelectionRange(newCaret, newCaret);
}

function send(room: ChatRoom, element: HTMLTextAreaElement) {
  // A hidden input of a table that we left can still have the focus.
  if (room !== "lobby" && getTableId() === undefined) {
    return;
  }

  // Keep a message that is too long, so that the player can shorten it.
  if (rejectTooLong(element, getDraft(room), CHAT_LENGTH_LIMIT)) {
    return;
  }

  const msg = getDraft(room).trim();

  if (msg === "") {
    setDraft(room, "");
    return;
  }

  // Keep a message that cannot go now, so that the player can send it again. This includes the
  // commands that the client runs, such as "/pm".
  if (globals.muted) {
    modals.showWarning("You have been muted by an administrator.");
    return;
  }
  if (!globals.connection.canSend()) {
    showNotSent(room === "lobby" ? undefined : getTableId());
    return;
  }

  // Clear the chat box. A message that does not reach the server comes back, so that the player can
  // send it again.
  setDraft(room, "");

  sendText(room, msg, (tableId) => {
    if (getDraft(room) === "") {
      setDraft(room, msg);
    }
    showNotSent(tableId);
  });
}

function showNotSent(tableId: TableId | undefined) {
  sendSelfPmFromServer(
    "Your message was not sent, because you are not connected to the server.",
    tableId,
    SelfChatMessageType.Error,
  );
}

/** The text that a typed message sends: its emojis and a "/shrug" at its start are filled in. */
function fillShortcuts(text: string): string {
  return fillEmojis(text).replace(SHRUG_COMMAND_AT_START, SHRUG);
}

function sendText(
  room: ChatRoom,
  msgRaw: string,
  onNotSent: (tableId: TableId | undefined) => void,
) {
  // Emojis are normally replaced before the user presses Enter. However, if they tab-complete an
  // emoji and then press Enter before entering in any other keystrokes, then the non-replaced emoji
  // will be sent over the wire. Replace any non-replaced emoji before that happens. In the same
  // way, the chat box replaces "/shrug" as the user types it. It does not see the command when a
  // phone keyboard adds a space after it, or when a paste has text after it, so replace it here.
  const msg = fillShortcuts(msgRaw);

  const tableId = room === "lobby" ? undefined : getJoinedTableId();

  // Add the chat message to the start of the typed history so that we can use the up arrow later,
  // and remove its older copy. Keep the history at its maximum length.
  typedChatHistory = [
    msg,
    ...typedChatHistory.filter((typedMsg) => typedMsg !== msg),
  ].slice(0, TYPED_HISTORY_MAX_LENGTH);

  // Save the typed chat history to local storage (cookie).
  localStorage.setItem(
    LOCAL_STORAGE_KEY.TYPED_CHAT_HISTORY,
    JSON.stringify(typedChatHistory),
  );

  // Stop browsing the typed history.
  typedChatHistoryBrowse = undefined;

  // Check for chat commands. Split on every kind of space, as the server does.
  const [firstArg, ...args] = msg.split(/\s+/u);
  if (firstArg !== undefined && firstArg.startsWith("/")) {
    const command = trimPrefix(firstArg, "/").toLowerCase();

    const chatCommandFunction = chatCommands.get(command);
    if (chatCommandFunction !== undefined) {
      chatCommandFunction(tableId, args);
      return;
    }

    // The server refuses every other command, so do not send it. Bots read commands that start with
    // another character, such as "!setall".
    if (command !== "" && !SERVER_CHAT_COMMAND_NAMES.has(command)) {
      sendSelfPmFromServer(
        [
          "The chat command of ",
          { code: `/${command}` },
          " is not valid. Use ",
          { code: "/commands" },
          " to get a list of available commands.",
        ],
        tableId,
        SelfChatMessageType.Error,
      );
      return;
    }
  }

  // This is not a command, so send the chat message to the server.
  globals.connection.send(
    "chat",
    {
      text: msg,
      ...(tableId !== undefined && { tableId }),
    },
    (reply) => {
      if (!reply.ok && !reply.refused) {
        onNotSent(tableId);
      }
    },
  );
}

function keydown(
  element: HTMLTextAreaElement,
  room: ChatRoom,
  event: KeyboardEvent,
) {
  // The up and down arrows are only caught in the "keydown" event:
  // https://stackoverflow.com/questions/5597060/detecting-arrow-key-presses-in-javascript
  // The Tab key is only caught in the "keydown" event because it switches the input focus.
  switch (event.key) {
    case "Backspace":
    case "Delete": {
      typedChatHistoryBrowse = undefined;
      break;
    }

    case "Tab": {
      event.preventDefault();
      setDraft(room, completeFinalWord(room, getDraft(room), event.shiftKey));
      break;
    }

    case "ArrowUp": {
      event.preventDefault();
      arrowUp(element, room);
      break;
    }

    case "ArrowDown": {
      event.preventDefault();
      arrowDown(element, room);
      break;
    }

    default: {
      break;
    }
  }
}

/**
 * Moves to the next older or newer history entry that starts with the text typed before browsing.
 * Returns the text to show, or undefined when moving newer without browsing.
 */
function historyMatchNext(current: string, older: boolean): string | undefined {
  // The text can change without a key, such as when the picker adds an emoji. Then it is a new
  // text, not a history entry.
  if (typedChatHistoryBrowse?.shown !== current) {
    typedChatHistoryBrowse = undefined;
  }
  if (typedChatHistoryBrowse === undefined) {
    if (!older) {
      return undefined;
    }
    typedChatHistoryBrowse = {
      prefix: current,
      index: undefined,
      shown: current,
    };
  }
  const browse = typedChatHistoryBrowse;

  browse.shown = getHistoryMatch(browse, current, older);
  return browse.shown;
}

/** The text that browsing shows next, which also moves `browse` to its entry. */
function getHistoryMatch(
  browse: { readonly prefix: string; index: number | undefined },
  current: string,
  older: boolean,
): string {
  if (older) {
    const start = browse.index === undefined ? 0 : browse.index + 1;
    for (let index = start; index < typedChatHistory.length; index++) {
      if (typedChatHistory[index]!.startsWith(browse.prefix)) {
        browse.index = index;
        return typedChatHistory[index]!;
      }
    }

    // There is no older match, so keep showing the current entry.
    return current;
  }

  if (browse.index !== undefined) {
    for (let index = browse.index - 1; index >= 0; index--) {
      if (typedChatHistory[index]!.startsWith(browse.prefix)) {
        browse.index = index;
        return typedChatHistory[index]!;
      }
    }
  }

  // There is no newer match, so go back to what was typed.
  browse.index = undefined;
  return browse.prefix;
}

/**
 * When typed text is shown (not a history entry), the up arrow first moves the caret to the start
 * of the text, as in Discord. Only a second press browses the history.
 */
function arrowUp(element: HTMLTextAreaElement, room: ChatRoom) {
  if (
    typedChatHistoryBrowse === undefined
    && (element.selectionStart !== 0 || element.selectionEnd !== 0)
  ) {
    element.setSelectionRange(0, 0);
    return;
  }

  const text = getDraft(room);
  setDraft(room, historyMatchNext(text, true) ?? text);
}

/**
 * When typed text is shown (not a history entry), the down arrow only moves the caret to the end of
 * the text. It never removes the text.
 */
function arrowDown(element: HTMLTextAreaElement, room: ChatRoom) {
  const text = getDraft(room);
  const retrievedHistory = historyMatchNext(text, false);
  if (retrievedHistory === undefined) {
    element.setSelectionRange(text.length, text.length);
    return;
  }

  setDraft(room, retrievedHistory);
}

/**
 * Returns the text of a text box with its final word completed, for a press on Tab. Shift-Tab goes
 * backwards through the matches. `box` is the room of a chat input, or another text box, such as a
 * note's. Each box has its own matches.
 */
export function completeFinalWord(
  box: ChatRoom | HTMLInputElement,
  text: string,
  shiftKey: boolean,
): string {
  // Parse the final word from what we have typed so far.
  const message = text.trim();
  const messageWords = message.split(" ");
  const finalWord = messageWords.at(-1)!;

  // The matches of another text box, or of a text that changed since, are not for this one.
  if (tabCompleteBox !== box || text !== tabCompleteText) {
    tabResetAutoCompleteList();
    tabCompleteBox = box;
  }

  // Increment the tab counter.
  if (tabCompleteWordListIndex === undefined) {
    tabInitAutoCompleteList(shiftKey, finalWord);
    if (tabCompleteWordList.length === 0) {
      // Nothing matches, so the text stays as it is, with the spaces around it.
      tabCompleteText = text;
      return text;
    }
  } else if (shiftKey) {
    // Shift-Tab goes backwards.
    tabCompleteWordListIndex =
      tabCompleteWordListIndex === 0 ? undefined : tabCompleteWordListIndex - 1;
  } else {
    // Tab goes forwards.
    tabCompleteWordListIndex++;
    if (tabCompleteWordListIndex === tabCompleteWordList.length) {
      tabCompleteWordListIndex = undefined;
    }
  }

  if (tabCompleteWordListIndex === undefined) {
    // We have rotated through all of the possible auto-complete entries (or there are no
    // auto-complete matches for this particular sequence of text), so return the original text.
    messageWords[messageWords.length - 1] = tabCompleteOriginalText;
    tabCompleteText = messageWords.join(" ");
    return tabCompleteText;
  }

  // Replace the final word with the new auto-complete word.
  const autoCompleteWord = tabCompleteWordList[tabCompleteWordListIndex]!;
  messageWords[messageWords.length - 1] = autoCompleteWord;
  tabCompleteText = messageWords.join(" ");
  return tabCompleteText;
}

/**
 * Whether Tab would complete the final word of a text box: a completion of it is going on, or its
 * final word starts a name, an emote, or an emoji. A text box that is not a chat can let Tab move
 * the focus when it would not.
 */
export function canCompleteFinalWord(
  box: ChatRoom | HTMLInputElement,
  text: string,
): boolean {
  if (tabCompleteBox === box && text === tabCompleteText) {
    return true;
  }
  const finalWord = text.trim().split(" ").at(-1)!;
  return finalWord !== "" && getCompletions(finalWord).length > 0;
}

/** This is the first time we are pressing Tab on this particular sequence of text. */
function tabInitAutoCompleteList(shiftKey: boolean, finalWord: string) {
  // Save our current partially-completed word in case we need to cycle back to it later.
  tabCompleteOriginalText = finalWord;
  tabCompleteWordList = getCompletions(finalWord);

  // If there were no possible matches, keep the "tabCompleteWordListIndex" as undefined and return.
  if (tabCompleteWordList.length === 0) {
    return;
  }

  // Set the starting index, depending on whether or not we are pressing Shift:
  // - Shift-Tab goes backwards.
  // - Tab goes forwards.
  tabCompleteWordListIndex = shiftKey ? tabCompleteWordList.length - 1 : 0;
}

/** The names, emotes, and emoji that start with a word, in the order that Tab goes through them. */
function getCompletions(finalWord: string): readonly string[] {
  // Make a list of the currently connected users.
  const userList = getOnlineUsernames();

  // Combine it with the list of emotes and the list of emoji.
  const usersAndEmojisAndEmotesList = [...userList, ...emojiList, ...emoteList];
  usersAndEmojisAndEmotesList.sort(
    // We want to do a case-insensitive sort, which will not occur by default.
    (a, b) => a.toLowerCase().localeCompare(b.toLowerCase()),
  );
  fixCustomEmotePriority(usersAndEmojisAndEmotesList);

  // Create a list of all the things that could match what we have typed thus far.
  return usersAndEmojisAndEmotesList.filter(
    (word) =>
      word.slice(0, finalWord.length).toLowerCase() === finalWord.toLowerCase(),
  );
}

export function tabResetAutoCompleteList(): void {
  tabCompleteWordList = [];
  tabCompleteWordListIndex = undefined;
  tabCompleteText = undefined;
}

// eslint-disable-next-line complete/prefer-readonly-parameter-types
function fixCustomEmotePriority(usersAndEmotesList: string[]) {
  // Prioritize the more commonly used NotLikeThis over NootLikeThis.
  const notLikeThisIndex = usersAndEmotesList.indexOf("NotLikeThis");
  const nootLikeThisIndex = usersAndEmotesList.indexOf("NootLikeThis");
  usersAndEmotesList[notLikeThisIndex] = "NootLikeThis";
  usersAndEmotesList[nootLikeThisIndex] = "NotLikeThis";

  // Prioritize the more commonly used Kappa over Kadda.
  const kappaIndex = usersAndEmotesList.indexOf("Kappa");
  const kaddaIndex = usersAndEmotesList.indexOf("Kadda");
  usersAndEmotesList[kaddaIndex] = "Kappa";
  usersAndEmotesList[kappaIndex] = "Kadda";

  let tempEmote1: string;

  // Prioritize the more commonly used FrankerZ over all the other Franker emotes.
  const frankerBIndex = usersAndEmotesList.indexOf("FrankerB");
  const frankerZIndex = usersAndEmotesList.indexOf("FrankerZ");
  tempEmote1 = usersAndEmotesList[frankerBIndex]!;
  usersAndEmotesList[frankerBIndex] = "FrankerZ";
  for (const i of eRange(frankerBIndex, frankerZIndex)) {
    const tempEmote2 = usersAndEmotesList[i + 1]!;
    usersAndEmotesList[i + 1] = tempEmote1;
    tempEmote1 = tempEmote2;
  }

  // Prioritize the more commonly used monkaS over all the other monka emotes.
  const monkaEyesIndex = usersAndEmotesList.indexOf("monkaEyes");
  const monkaSIndex = usersAndEmotesList.indexOf("monkaS");
  tempEmote1 = usersAndEmotesList[monkaEyesIndex]!;
  usersAndEmotesList[monkaEyesIndex] = "monkaS";
  for (const i of eRange(monkaEyesIndex, monkaSIndex)) {
    const tempEmote2 = usersAndEmotesList[i + 1]!;
    usersAndEmotesList[i + 1] = tempEmote1;
    tempEmote1 = tempEmote2;
  }
}

/** What the client writes itself in a chat line, in place of a message's text. */
interface LocalLine {
  readonly parts?: readonly LocalPart[];
  readonly tone?: ChatLine["tone"];

  /** The settings that a button in the line applies. */
  readonly suggestion?: SuggestedSettings;
}

export function add(data: ChatData, fast: boolean): void {
  addInternal(data, fast, true);
}

/**
 * Adds the past messages of the lobby or of a table. The server sends them again after each
 * reconnect, so this skips the messages that the chat already shows. The lines that the client
 * wrote itself stay, such as the notice about a message that was not sent.
 */
export function addList(messages: readonly ChatData[]): void {
  const first = messages[0];
  const box = first === undefined ? undefined : getChatBox(first);
  if (box === undefined) {
    return;
  }

  // A message can arrive before the list that holds it, such as while a game loads. The older
  // messages of the list go above its line, so that the chat stays in the order of time.
  const lines = getChatBoxLines(box);
  const missing = new Set(
    withoutShown(
      messages,
      lines.flatMap((line) => line.historyId ?? []),
    ),
  );
  /** The keys of the lines that show each message, from the top of the chat. */
  const shownKeys = new Map<string, number[]>();
  for (const line of lines) {
    if (line.historyId === undefined) {
      continue;
    }

    const keys = shownKeys.get(line.historyId) ?? [];
    keys.push(line.key);
    shownKeys.set(line.historyId, keys);
  }
  /** How many lines of each message the list has matched so far. */
  const matched = new Map<string, number>();
  let above: ChatData[] = [];
  for (const message of messages) {
    if (missing.has(message)) {
      above.push(message);
      continue;
    }

    const id = chatHistoryId(message);
    const numMatched = matched.get(id) ?? 0;
    matched.set(id, numMatched + 1);
    const beforeKey = shownKeys.get(id)?.[numMatched];
    for (const older of above) {
      addInternal(older, true, true, undefined, beforeKey);
    }
    above = [];
  }
  for (const message of above) {
    addInternal(message, true, true);
  }
}

function getChatBoxLines(box: ChatBoxName) {
  return chatBoxes.get(box)?.getLines() ?? [];
}

/**
 * Shows the owner of a table the settings that the server suggests, with a button to apply them.
 */
export function addSettingsSuggestion(
  data: ServerEventData["tableSettingsSuggestion"],
  fast: boolean,
): void {
  addInternal(
    {
      text: "settings suggestion",
      sentAt: new Date().toISOString(),
      tableId: data.tableId,
      kind: {
        type: "private",
        author: {
          type: "server",
        },
        recipient: store.getState().session.username,
      },
    },
    fast,
    true,
    { suggestion: data.settings },
  );
}

/**
 * Remembers a lobby message that a moderator deleted, so that a late live message or list cannot
 * show it again. The lobby removes its line.
 */
export function markLobbyMessageDeleted(chatId: number): void {
  lobbyChatDeletionState.markDeleted(chatId);
}

/** Shows the private messages that a "/pmhistory" command asked for. */
export function showPmHistory(messages: readonly ChatData[]): void {
  if (messages.length === 0) {
    // A private notice outside of a table shows in the chat that the user has open.
    sendSelfPmFromServer(
      "No private messages found.",
      undefined,
      SelfChatMessageType.Info,
    );
    return;
  }

  for (const message of messages) {
    addInternal(message, true, false);
  }
}

function addInternal(
  data: ChatData,
  fast: boolean,
  updateLiveState: boolean,
  local?: LocalLine,
  beforeKey?: number,
) {
  if (lobbyChatDeletionState.shouldSkipMessage(data.tableId, data.chatId)) {
    return;
  }

  // If we are receiving a private message (PM), record who it is from.
  const author = chatAuthor(data);
  const authorName = chatAuthorName(data);
  const recipient = chatRecipient(data);
  const suggestion = local?.suggestion;
  if (
    updateLiveState
    && author.type === "user"
    && recipient === store.getState().session.username
  ) {
    lastPrivateMessageSender = author.username;
  }

  const box = getChatBox(data);
  if (box === undefined) {
    return;
  }

  const key = chatLineNum;
  chatLineNum++;
  const fromServer = author.type === "server";
  const line: ChatLine = {
    key,
    // A line that the client wrote itself is in no list of past messages.
    ...(local === undefined && { historyId: chatHistoryId(data) }),
    fadeIn: !fast,
    time: chatTimeFormatter.format(new Date(data.sentAt)),
    ...(recipient !== undefined && {
      privateMessage:
        recipient === store.getState().session.username
          ? {
              direction: "from",
              name: authorName ?? PROJECT_NAME,
            }
          : {
              direction: "to",
              name: recipient,
            },
    }),
    ...(!fromServer
      && recipient === undefined
      && authorName !== undefined && { author: authorName }),
    fromServer,
    text: data.text,
    ...(local?.parts !== undefined && { localParts: local.parts }),
    ...(local?.tone !== undefined && { tone: local.tone }),
    ...(suggestion !== undefined && { suggestion }),
  };
  chatBoxes.get(box)?.addLine(line, data, beforeKey);

  // Someone who sends a message has stopped typing.
  if (
    updateLiveState
    && authorName !== undefined
    && store.getState().typing.includes(authorName)
  ) {
    store.dispatch(typingStopped(authorName));
  }
}

/** Finds out which chat box we should add the new chat message to. */
function getChatBox(data: ChatData): ChatBoxName | undefined {
  // A private message (PM) or private notice outside of a table has no room, so we display it on
  // the chat window that the user currently has open.
  const isPm = data.tableId === undefined && chatRecipient(data) !== undefined;
  if (!isPm && data.tableId === undefined) {
    return "lobby";
  }

  // A message from a table that we just left must not show in the chat of the next one.
  if (data.tableId !== undefined && data.tableId !== getTableId()) {
    return undefined;
  }

  if (store.getState().session.screen === Screen.PreGame) {
    return "pregame";
  }

  if (store.getState().session.screen === Screen.Game) {
    return isPm && chatBoxes.get("game")?.hidden?.() === true
      ? "lobby"
      : "game";
  }

  // Ignore table chat if we are not in a pre-game and not in a game.
  return isPm ? "lobby" : undefined;
}

export function fillEmojis(message: string): string {
  let filledMessage = message;

  // Search through the text for each emoji.
  for (const [emojiName, emoji] of Object.entries(emojis)) {
    const emojiTag = `:${emojiName}:`;
    if (message.includes(emojiTag)) {
      filledMessage = filledMessage.replaceAll(emojiTag, emoji);
    }
  }

  return filledMessage;
}

/**
 * Replaces each emoji name between colons with its emoji. A name has no colon in it, so two names
 * that touch, as in ":a::b:", are two names. Returns undefined if the text has no emoji name.
 */
export function substituteEmoji(text: string): string | undefined {
  // Each name is replaced in its own place. Thus, the text before the caret gives the same result
  // alone as it does inside the whole text.
  const newText = text.replaceAll(
    /:(?<emojiName>[^\s:]+):/gu,
    (match, emojiName: string) => emojiMap.get(emojiName) ?? match,
  );

  return newText === text ? undefined : newText;
}

/** Shows a private notice that the client writes itself, as if the server sent it. */
export function sendSelfPmFromServer(
  msg: string | readonly LocalPart[],
  tableId: TableId | undefined,
  type = SelfChatMessageType.Normal,
): void {
  addInternal(
    {
      // The line shows the parts instead.
      text: "",
      sentAt: new Date().toISOString(),
      ...(tableId !== undefined && { tableId }),
      kind: {
        type: "private",
        author: {
          type: "server",
        },
        recipient: store.getState().session.username,
      },
    },
    false,
    true,
    {
      parts: typeof msg === "string" ? [msg] : msg,
      ...(SELF_CHAT_TONES[type] !== undefined && {
        tone: SELF_CHAT_TONES[type],
      }),
    },
  );
}

/** The color of each type of message that the client writes to itself. */
const SELF_CHAT_TONES = {
  [SelfChatMessageType.Normal]: undefined,
  [SelfChatMessageType.Info]: "info",
  [SelfChatMessageType.Error]: "error",
} as const satisfies Record<SelfChatMessageType, ChatLine["tone"]>;
