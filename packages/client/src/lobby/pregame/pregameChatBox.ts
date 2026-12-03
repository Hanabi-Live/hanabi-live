// The chat of the pre-game, as the chat of the page writes to it.

import { addChatBox, onChatMessageFrom } from "../../chat.ts";
import { store } from "../../store.ts";
import { pregameChatLineAdded, typingStopped } from "./pregameSlice.ts";

/** Lets the chat write the lines of the pre-game chat. */
export function addPregameChatBox(): void {
  addChatBox("pregame", {
    getLines: () => store.getState().pregame.chatLines,
    // Only the pre-game chat suggests commands.
    addLine: (line) => {
      store.dispatch(
        pregameChatLineAdded({
          ...line,
          commands: true,
        }),
      );
    },
  });

  // Someone who sends a message has stopped typing.
  onChatMessageFrom((authorName) => {
    if (store.getState().pregame.typing.includes(authorName)) {
      store.dispatch(typingStopped(authorName));
    }
  });
}
