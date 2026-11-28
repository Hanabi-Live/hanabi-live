// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("./UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("./backToLobby.ts", () => ({
  backToLobby: vi.fn(),
}));
vi.mock("../../modals.ts", () => ({
  isModalVisible: () => false,
  showPrompt: vi.fn(),
}));
vi.mock("./HanabiCard.ts", () => ({ HanabiCard: vi.fn() }));
vi.mock("./arrows.ts", () => ({}));
vi.mock("./clues.ts", () => ({}));
vi.mock("./cursor.ts", () => ({}));
vi.mock("./notes.ts", () => ({}));
vi.mock("./replay.ts", () => ({}));
vi.mock("./turn.ts", () => ({}));
vi.mock("../chat.ts", () => ({}));
vi.mock("../hypothetical.ts", () => ({}));
vi.mock("../main.ts", () => ({ swapUi: vi.fn() }));
const { GAME_CHAT_INPUT_ID } = await import("../GameChatBox.tsx");
const { Screen } = await import("../../lobby/types/Screen.ts");
const { screenChanged } = await import("../../sessionSlice.ts");
const { store } = await import("../../store.ts");
const { backToLobby } = await import("./backToLobby.ts");
const { globals } = await import("./UiGlobals.ts");
const keyboard = await import("./keyboard.ts");

/** Presses Alt + L, which goes back to the lobby. On macOS, Option + L types a "not" sign. */
function pressAltL(target: EventTarget) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", {
      altKey: true,
      bubbles: true,
      code: "KeyL",
      key: "\u{AC}",
    }),
  );
}

/** Shows a game, with the focus in the page, and turns on its hotkeys. */
function showGame() {
  Object.assign(globals, {
    editingNote: undefined,
    elements: {},
    state: {
      visibleState: {},
    },
  });
  store.dispatch(screenChanged(Screen.Game));
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  keyboard.init();
}

afterEach(() => {
  keyboard.destroy();
  document.body.replaceChildren();
  vi.clearAllMocks();
});

describe("Alt hotkeys", () => {
  test("run outside of the chat", () => {
    showGame();
    pressAltL(document.body);
    expect(backToLobby).toHaveBeenCalledOnce();
  });

  test("do not run while we type in the chat", () => {
    showGame();
    const input = document.createElement("input");
    input.id = GAME_CHAT_INPUT_ID;
    document.body.append(input);
    input.focus();

    pressAltL(input);
    expect(backToLobby).not.toHaveBeenCalled();
  });
});
