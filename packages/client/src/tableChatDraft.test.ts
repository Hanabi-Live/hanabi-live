// @vitest-environment jsdom

import { GAME_CHAT_INPUT_ID } from "@hanabi-live/client-game/GameChatBox.tsx";
import { hide } from "@hanabi-live/client-lobby/pregame/pregame.ts";
import { PREGAME_CHAT_INPUT_ID } from "@hanabi-live/client-lobby/pregame/PregameChat.tsx";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { moveChatDraftToGame } from "./chatDraft.ts";

vi.mock("@hanabi-live/client-core/chatCommands.ts", () => ({
  chatCommands: new Map(),
}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
vi.mock("@hanabi-live/client-core/tooltips.ts", () => ({}));
vi.mock("@hanabi-live/client-lobby/lobbyPage.ts", () => ({ hide: vi.fn() }));

function chatInput(id: string): HTMLInputElement {
  return document.querySelector<HTMLInputElement>(`#${id}`)!;
}

describe("the table chat draft", () => {
  beforeEach(() => {
    for (const id of [PREGAME_CHAT_INPUT_ID, GAME_CHAT_INPUT_ID]) {
      const input = document.createElement("input");
      input.id = id;
      document.body.append(input);
    }
  });

  afterEach(() => {
    document.body.replaceChildren();
  });

  test("moves to the game chat when the game starts", () => {
    chatInput(PREGAME_CHAT_INPUT_ID).value = "half a mess";

    moveChatDraftToGame();
    hide(false);

    expect(chatInput(GAME_CHAT_INPUT_ID).value).toBe("half a mess");
    expect(chatInput(PREGAME_CHAT_INPUT_ID).value).toBe("");
  });

  test("is cleared when we leave the pre-game", () => {
    chatInput(PREGAME_CHAT_INPUT_ID).value = "half a mess";

    hide();

    expect(chatInput(PREGAME_CHAT_INPUT_ID).value).toBe("");
  });
});
