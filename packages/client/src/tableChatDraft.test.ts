// @vitest-environment jsdom

import {
  chatDraftChanged,
  chatDraftMovedToGame,
} from "@hanabi-live/client-core/chatDraftsSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { hide } from "@hanabi-live/client-lobby/pregame/pregame.ts";
import { describe, expect, test, vi } from "vitest";

vi.mock("@hanabi-live/client-core/chatCommands.ts", () => ({
  chatCommands: new Map(),
}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
vi.mock("@hanabi-live/client-core/tooltips.ts", () => ({}));
vi.mock("@hanabi-live/client-lobby/lobbyPage.ts", () => ({ hide: vi.fn() }));

function typeInPregame() {
  store.dispatch(
    chatDraftChanged({
      room: "pregame",
      text: "half a mess",
    }),
  );
}

describe("the table chat draft", () => {
  test("moves to the game chat when the game starts", () => {
    typeInPregame();

    store.dispatch(chatDraftMovedToGame());
    hide(false);

    expect(store.getState().chatDrafts.game).toBe("half a mess");
    expect(store.getState().chatDrafts.pregame).toBe("");
  });

  test("is cleared when we leave the pre-game", () => {
    typeInPregame();

    hide();

    expect(store.getState().chatDrafts.pregame).toBe("");
  });
});
