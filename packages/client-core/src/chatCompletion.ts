// The completion of a word with Tab in a text box, such as a chat input or a note, and the emojis
// that replace their names.

import {
  CHAT_EMOJIS as emojis,
  CHAT_EMOTES as emotes,
} from "@hanabi-live/data";
import { eRange } from "complete-common";
import type { ChatRoom } from "./chatDraftsSlice.ts";
import { getOnlineUsernames } from "./onlineUsers.ts";

const emojiMap = new Map<string, string>();
const emojiList: string[] = [];
const emoteList: string[] = [];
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
