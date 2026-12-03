// The people at our table who are typing. The pre-game chat and the game chat show them.

import type { PayloadAction } from "@reduxjs/toolkit";
import { createSlice } from "@reduxjs/toolkit";

const initialState: readonly string[] = [];

const typingSlice = createSlice({
  name: "typing",
  initialState,
  reducers: {
    typingStarted: (state: readonly string[], action: PayloadAction<string>) =>
      state.includes(action.payload) ? state : [...state, action.payload],
    typingStopped: (state: readonly string[], action: PayloadAction<string>) =>
      state.filter((name) => name !== action.payload),
    typingCleared: () => [],
  },
});

export const { typingStarted, typingStopped, typingCleared } =
  typingSlice.actions;
export const typingReducer = typingSlice.reducer;
