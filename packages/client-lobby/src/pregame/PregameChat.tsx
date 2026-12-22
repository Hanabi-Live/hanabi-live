// The chat for the people at the table that we are at, before its game starts.

import {
  ChatInput,
  ChatTextBox,
  TypingMessage,
} from "@hanabi-live/client-core/ChatBox.tsx";
import { chatDraftChanged } from "@hanabi-live/client-core/chatDraftsSlice.ts";
import { store, useAppSelector } from "@hanabi-live/client-core/store.ts";
import { useEffect, useRef } from "react";
import { acceptOptionsFromGuest } from "../createGame.ts";

export function PregameChat({
  emojiPicker,
}: {
  /** See `ChatInput`. */
  readonly emojiPicker?: boolean;
}): React.JSX.Element {
  const lines = useAppSelector((state) => state.pregame.chatLines);
  const typing = useAppSelector((state) => state.typing);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // The chat shows when we join a table, and takes the focus.
  useEffect(() => {
    inputRef.current!.focus();
  }, []);

  return (
    <>
      <h3 className="tw:text-[1.3em]">Pre-game Chat</h3>
      <ChatTextBox
        id="lobby-chat-pregame-text"
        lines={lines}
        onAcceptSuggestion={acceptOptionsFromGuest}
        onClick={(event) => {
          // A suggested chat command, which we can edit before we send it.
          const suggestion = (event.target as Element).closest("a.suggestion");
          if (suggestion === null) {
            return;
          }

          event.preventDefault();
          store.dispatch(
            chatDraftChanged({
              room: "pregame",
              text: suggestion.textContent,
            }),
          );
          inputRef.current!.focus();
        }}
      />
      <ChatInput emojiPicker={emojiPicker} ref={inputRef} room="pregame" />
      <div
        className="tw:relative tw:bottom-[0.3em] tw:h-0 tw:text-[0.75em]"
        data-chat-typing
        id="lobby-chat-pregame-istyping"
      >
        <TypingMessage typing={typing} />
      </div>
    </>
  );
}
