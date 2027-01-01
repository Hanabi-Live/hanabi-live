// What we have typed in each chat input and not sent yet. The inputs show it, and every change to
// it, such as a tab completion or an emoji from the picker, goes through these actions.

import type { PayloadAction } from "@reduxjs/toolkit";
import { createSlice } from "@reduxjs/toolkit";

/** The chat of a chat input: the lobby's, or that of the table that we are at. */
export type ChatRoom = "lobby" | "pregame" | "game";

/** The ID of the input of each chat. */
export const CHAT_INPUT_ID = {
  lobby: "lobby-chat-input",
  pregame: "lobby-chat-pregame-input",
  game: "game-chat-input",
} as const satisfies Record<ChatRoom, string>;

type ChatDraftsState = Readonly<Record<ChatRoom, string>>;

const initialState: ChatDraftsState = {
  lobby: "",
  pregame: "",
  game: "",
};

const chatDraftsSlice = createSlice({
  name: "chatDrafts",
  initialState,
  reducers: {
    chatDraftChanged(
      state,
      action: PayloadAction<{ readonly room: ChatRoom; readonly text: string }>,
    ) {
      state[action.payload.room] = action.payload.text;
    },

    /** What we typed in the pre-game goes to the game chat when the game starts. */
    chatDraftMovedToGame(state) {
      state.game = state.pregame;
      state.pregame = "";
    },
  },
});

export const { chatDraftChanged, chatDraftMovedToGame } =
  chatDraftsSlice.actions;
export const chatDraftsReducer = chatDraftsSlice.reducer;
