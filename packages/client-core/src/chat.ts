// Users can chat in the lobby, in the pregame, and in a game. This shows the messages in their chat
// boxes. Logic for the game chat box is located separately in "client-game/src/chat.ts".

import type { ServerEventData, TableId } from "@hanabi-live/data";
import { PROJECT_NAME } from "@hanabi-live/data";
import type { ChatLine, LocalPart } from "./ChatBox.tsx";
import { LobbyChatDeletionState } from "./chatDeletion.ts";
import { chatHistoryId, withoutShown } from "./chatHistory.ts";
import type { SuggestedSettings } from "./chatKind.ts";
import { chatAuthor, chatAuthorName, chatRecipient } from "./chatKind.ts";
import { getTableId } from "./joinedTable.ts";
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

let chatLineNum = 1;
const lobbyChatDeletionState = new LobbyChatDeletionState();
let lastPrivateMessageSender: string | undefined;

/** The player who sent us the last private message, whom "/r" replies to. */
export function getLastPrivateMessageSender(): string | undefined {
  return lastPrivateMessageSender;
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
