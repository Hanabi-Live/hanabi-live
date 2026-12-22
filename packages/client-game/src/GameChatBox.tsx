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

/**
 * `onAcceptSuggestion` applies the settings that the server suggests to the owner of the table (see
 * `ChatTextBox`).
 */
export function GameChatBox({
  onAcceptSuggestion,
  emojiPicker,
}: {
  readonly onAcceptSuggestion: (suggestion: SuggestedSettings) => void;

  /** See `ChatInput`. */
  readonly emojiPicker?: boolean;
}): React.JSX.Element {
  const lines = useAppSelector((state) => state.gameChat.lines);
  const typing = useAppSelector((state) => state.typing);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  return (
    <>
      <ChatTextBox
        id={GAME_CHAT_TEXT_ID}
        lines={lines}
        onAcceptSuggestion={onAcceptSuggestion}
      />
      <ChatInput emojiPicker={emojiPicker} ref={inputRef} room="game" />
      {/* It goes in the space below the chat, so that it does not resize the chat. */}
      <div
        className="tw:relative tw:bottom-[0.3em] tw:h-0 tw:text-[0.75em]"
        data-chat-typing
        id="game-chat-istyping"
      >
        <TypingMessage typing={typing} />
      </div>
    </>
  );
}
