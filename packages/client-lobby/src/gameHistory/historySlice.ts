// The seed whose other games the lobby shows, and the replay that the lobby opens. The lists
// themselves load from the HTTP API each time a screen opens (see "HistoryLists.tsx").

import type { RootState } from "@hanabi-live/client-core/store.ts";
import { addSlice } from "@hanabi-live/client-core/store.ts";
import type { PayloadAction } from "@reduxjs/toolkit";
import { createSlice } from "@reduxjs/toolkit";

/** A replay that the server is opening: the game, and whether the replay is shared. */
export interface OpeningReplay {
  readonly gameId: number;
  readonly shared: boolean;
}

interface HistoryState {
  readonly otherScoresSeed: string | undefined;

  /** The replay that `watchReplay` asked the server for, until it answers. */
  readonly openingReplay: OpeningReplay | undefined;
}

const initialState: HistoryState = {
  otherScoresSeed: undefined,
  openingReplay: undefined,
};

const historySlice = createSlice({
  name: "history",
  initialState,
  reducers: {
    otherScoresShown(state, action: PayloadAction<string>) {
      state.otherScoresSeed = action.payload;
    },
    openingReplayChanged(
      state,
      action: PayloadAction<OpeningReplay | undefined>,
    ) {
      state.openingReplay = action.payload;
    },
  },
});

export const { otherScoresShown, openingReplayChanged } = historySlice.actions;
const historyReducer = historySlice.reducer;

declare module "@hanabi-live/client-core/store.ts" {
  interface AddedSlices {
    history: ReturnType<typeof historyReducer>;
  }
}

addSlice("history", historyReducer);

/**
 * The replay that the server is opening. Its button looks disabled until then. The public pages
 * open no replay here, so it is always `undefined` there.
 */
export function selectOpeningReplay(
  state: RootState,
): OpeningReplay | undefined {
  return state.history.openingReplay;
}
