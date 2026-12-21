// The typing in a chat input: the keys, the history of typed messages, and sending. Logic for the
// game chat box is located separately in "client-game/src/chat.ts".

import type { TableId } from "@hanabi-live/data";
import {
  MAX_CHAT_LENGTH,
  SERVER_CHAT_COMMAND_NAMES,
  TYPING_TIMEOUT_MS,
} from "@hanabi-live/data";
import { isArray, trimPrefix } from "complete-common";
import { flushSync } from "react-dom";
import { globals } from "./Globals.ts";
import type { LengthLimit } from "./LengthCounter.tsx";
import { countCharacters, rejectTooLong } from "./LengthCounter.tsx";
import {
  getLastPrivateMessageSender,
  SelfChatMessageType,
  sendSelfPmFromServer,
} from "./chat.ts";
import { chatCommands } from "./chatCommands.ts";
import {
  completeFinalWord,
  substituteEmoji,
  tabResetAutoCompleteList,
} from "./chatCompletion.ts";
import type { ChatRoom } from "./chatDraftsSlice.ts";
import { chatDraftChanged } from "./chatDraftsSlice.ts";
import { LOCAL_STORAGE_KEY, TYPED_HISTORY_MAX_LENGTH } from "./constants.ts";
import { getJoinedTableId, getTableId } from "./joinedTable.ts";
import * as modals from "./modals.ts";
import { store } from "./store.ts";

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

export function init(): void {
  // (The chat inputs are React components that attach themselves.)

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
  const lastPrivateMessageSender = getLastPrivateMessageSender();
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
  return (substituteEmoji(text) ?? text).replace(SHRUG_COMMAND_AT_START, SHRUG);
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
