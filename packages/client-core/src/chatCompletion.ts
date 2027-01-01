// The completion of a word with Tab in a text box, such as a chat input or a note, and the emojis
// that replace their names.

import {
  CHAT_EMOJIS as emojis,
  CHAT_EMOTES as emotes,
} from "@hanabi-live/data";
import type { ChatRoom } from "./chatDraftsSlice.ts";
import { getOnlineUsernames } from "./onlineUsers.ts";

const emojiMap: ReadonlyMap<string, string> = new Map(Object.entries(emojis));

/** The emoji names, with the colons that detect them, and the emotes, which Tab completes. */
const emojiList = Object.keys(emojis).map((emojiName) => `:${emojiName}:`);
const emoteList = Object.values(emotes).flat();

/**
 * Common emotes that Tab offers before the less common ones that sort before them, such as
 * NotLikeThis before NootLikeThis. Each sorts as its value.
 */
const EMOTE_SORT_KEYS: ReadonlyMap<string, string> = new Map([
  ["FrankerZ", "franker"],
  ["Kappa", "kadda"],
  ["monkaS", "monka"],
  ["NotLikeThis", "nootlikethis"],
]);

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
  usersAndEmojisAndEmotesList.sort(compareCompletions);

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

/** Sorts without case, and puts each emote of `EMOTE_SORT_KEYS` first among its key's matches. */
function compareCompletions(a: string, b: string): number {
  const aKey = EMOTE_SORT_KEYS.get(a) ?? a.toLowerCase();
  const bKey = EMOTE_SORT_KEYS.get(b) ?? b.toLowerCase();
  const order = aKey.localeCompare(bKey);
  return order === 0
    ? Number(EMOTE_SORT_KEYS.has(b)) - Number(EMOTE_SORT_KEYS.has(a))
    : order;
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
