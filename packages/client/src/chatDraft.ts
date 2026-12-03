import { setChatInputText } from "@hanabi-live/client-core/chat.ts";
import { GAME_CHAT_INPUT_ID } from "@hanabi-live/client-game/GameChatBox.tsx";
import { PREGAME_CHAT_INPUT_ID } from "@hanabi-live/client-lobby/pregame/PregameChat.tsx";

/** Moves what we typed in the pre-game chat to the game chat, when the game starts. */
export function moveChatDraftToGame(): void {
  const text =
    document.querySelector<HTMLInputElement>(`#${PREGAME_CHAT_INPUT_ID}`)?.value
    ?? "";
  setChatInputText(GAME_CHAT_INPUT_ID, text);
  setChatInputText(PREGAME_CHAT_INPUT_ID, "");
}
