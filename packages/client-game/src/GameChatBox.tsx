// The chat box of the game that we are in. The classic screen shows it in its chat window, and the
// redesigned screen borrows it for its chat panel.

import {
  ChatInput,
  ChatTextBox,
  TypingMessage,
} from "@hanabi-live/client-core/ChatBox.tsx";
import type { SuggestedSettings } from "@hanabi-live/client-core/chatKind.ts";
import { useAppSelector } from "@hanabi-live/client-core/store.ts";
import { useRef } from "react";

export const GAME_CHAT_TEXT_ID = "game-chat-text";
export const GAME_CHAT_INPUT_ID = "game-chat-input";

/**
 * `onAcceptSuggestion` applies the settings that the server suggests to the owner of the table (see
 * `ChatTextBox`).
 */
export function GameChatBox({
  onAcceptSuggestion,
}: {
  readonly onAcceptSuggestion: (suggestion: SuggestedSettings) => void;
}): React.JSX.Element {
  const lines = useAppSelector((state) => state.gameChat.lines);
  const typing = useAppSelector((state) => state.typing);
  const poppedOut = useAppSelector((state) => state.newUi.chatPoppedOut);
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <>
      <ChatTextBox
        id={GAME_CHAT_TEXT_ID}
        lines={lines}
        onAcceptSuggestion={onAcceptSuggestion}
      />
      <ChatInput
        emojiPicker={!poppedOut}
        id={GAME_CHAT_INPUT_ID}
        ref={inputRef}
        room="table"
      />
      {/* It goes in the space below the chat, so that it does not resize the chat. */}
      <div
        className="tw:relative tw:bottom-[0.3em] tw:h-0 tw:text-[0.75em]"
        id="game-chat-istyping"
      >
        <TypingMessage typing={typing} />
      </div>
    </>
  );
}
