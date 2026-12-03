// The chat of the pre-game, as the chat of the page writes to it.

import { addChatBox } from "@hanabi-live/client-core/chat.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { pregameChatLineAdded } from "./pregameSlice.ts";

/** Lets the chat write the lines of the pre-game chat. */
export function addPregameChatBox(): void {
  addChatBox("pregame", {
    getLines: () => store.getState().pregame.chatLines,
    // Only the pre-game chat suggests commands.
    addLine: (line, _data, beforeKey) => {
      store.dispatch(
        pregameChatLineAdded(
          {
            ...line,
            commands: true,
          },
          beforeKey,
        ),
      );
    },
  });
}
