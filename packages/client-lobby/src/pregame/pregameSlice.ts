// The table that we are at before its game starts: its players and options, and its chat.

import type { ChatLine } from "@hanabi-live/client-core/ChatBox.tsx";
import { withChatLine } from "@hanabi-live/client-core/chatHistory.ts";
import { joinedTableChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { addSlice } from "@hanabi-live/client-core/store.ts";
import type { ServerEventData, TableId } from "@hanabi-live/data";
import type { PayloadAction } from "@reduxjs/toolkit";
import { createSlice } from "@reduxjs/toolkit";
import { castDraft } from "immer";

export type Game = ServerEventData["pregame"];

interface PregameState {
  /** From the "pregame" message. */
  readonly game: Game | undefined;

  readonly chatLines: readonly ChatLine[];

  /** Whether we asked the server to start the game since its last "pregame" message. */
  readonly startGameSent: boolean;

  /**
   * Whether we asked the server to join, spectate, return to, or leave a table, and it has not
   * answered. The buttons that send these wait for the answer, since the server refuses a second
   * request for the same, such as from a double-click.
   */
  readonly tableRequestSent: boolean;

  /** Whether the player count changed a short time ago, which disables "Start Game". */
  readonly startGameCooldown: boolean;

  /**
   * The table that we went back to, where we already had a seat. Our seat pops in only at a table
   * where we take a seat. It is set when we ask to go back (see `sendReattend`), and it lasts while
   * that table is our table.
   */
  readonly returnedTableId: TableId | undefined;
}

const initialState: PregameState = {
  game: undefined,
  chatLines: [],
  startGameSent: false,
  tableRequestSent: false,
  startGameCooldown: false,
  returnedTableId: undefined,
};

const pregameSlice = createSlice({
  name: "pregame",
  initialState,
  reducers: {
    gameChanged: (state, action: PayloadAction<Game | undefined>) => ({
      ...state,
      game: action.payload,
      startGameSent: false,
    }),
    pregameChatLineAdded: {
      reducer(
        state,
        action: PayloadAction<ChatLine, string, number | undefined>,
      ) {
        state.chatLines = castDraft(
          withChatLine(state.chatLines, action.payload, action.meta),
        );
      },
      /** With `beforeKey`, the line goes above the line that has this key. */
      prepare: (line: ChatLine, beforeKey?: number) => ({
        payload: line,
        meta: beforeKey,
      }),
    },
    pregameChatCleared(state) {
      state.chatLines = [];
    },
    startGameSentChanged(state, action: PayloadAction<boolean>) {
      state.startGameSent = action.payload;
    },
    tableRequestSentChanged(state, action: PayloadAction<boolean>) {
      state.tableRequestSent = action.payload;
    },
    startGameCooldownChanged(state, action: PayloadAction<boolean>) {
      state.startGameCooldown = action.payload;
    },
    returnedTableIdChanged(state, action: PayloadAction<TableId | undefined>) {
      state.returnedTableId = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder.addCase(joinedTableChanged, (state, action) => {
      if (action.payload !== state.returnedTableId) {
        state.returnedTableId = undefined;
      }
    });
  },
});

export const {
  gameChanged,
  pregameChatLineAdded,
  pregameChatCleared,
  startGameSentChanged,
  tableRequestSentChanged,
  startGameCooldownChanged,
  returnedTableIdChanged,
} = pregameSlice.actions;
const pregameReducer = pregameSlice.reducer;

declare module "@hanabi-live/client-core/store.ts" {
  interface AddedSlices {
    pregame: ReturnType<typeof pregameReducer>;
  }
}

addSlice("pregame", pregameReducer);
