// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("./signOut.ts", () => ({ signOut: vi.fn() }));
vi.mock("./createGame.ts", () => ({ showCreateGame: vi.fn() }));
vi.mock("./history.ts", () => ({}));
vi.mock("./lobbyPage.ts", () => ({ isShown: () => false }));
vi.mock("./nav/navActions.ts", () => ({}));
vi.mock("./tables/tableActions.ts", () => ({}));
vi.mock("./watchReplay/WatchReplay.tsx", () => ({}));
vi.mock("../modals.ts", () => ({ isModalVisible: () => false }));
const { Screen } = await import("./types/Screen.ts");
const { screenChanged } = await import("../sessionSlice.ts");
const { store } = await import("../store.ts");
const { signOut } = await import("./signOut.ts");
const { lobbyKeyboardInit } = await import("./lobbyKeyboardInit.ts");

store.dispatch(screenChanged(Screen.Lobby));
lobbyKeyboardInit();

/** Presses Alt + O, which signs out. On macOS, Option + O types a slashed o. */
function pressAltO(target: EventTarget, key: string) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", {
      altKey: true,
      bubbles: true,
      code: "KeyO",
      key,
    }),
  );
}

afterEach(() => {
  document.body.replaceChildren();
  vi.clearAllMocks();
});

describe("Alt hotkeys in the lobby", () => {
  test("run outside of a text field", () => {
    pressAltO(document.body, "\u{F8}");
    expect(signOut).toHaveBeenCalledOnce();
  });

  test("do not run when Option types a symbol in a text field", () => {
    const input = document.createElement("input");
    document.body.append(input);
    pressAltO(input, "\u{F8}");
    expect(signOut).not.toHaveBeenCalled();
  });

  test("run when Alt types nothing in a text field", () => {
    const input = document.createElement("input");
    document.body.append(input);
    pressAltO(input, "o");
    expect(signOut).toHaveBeenCalledOnce();
  });
});
