// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("./signOut.ts", () => ({ signOut: vi.fn() }));
vi.mock("./createGame.ts", () => ({ showCreateGame: vi.fn() }));
vi.mock("./history.ts", () => ({ hide: vi.fn() }));
const lobbyPageShown = vi.hoisted(() => ({ value: false }));
vi.mock("./lobbyPage.ts", () => ({
  isShown: () => lobbyPageShown.value,
  hide: vi.fn(),
}));
vi.mock("./nav/navActions.ts", () => ({}));
vi.mock("./tables/tableActions.ts", () => ({}));
vi.mock("./watchReplay/WatchReplay.tsx", () => ({}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({
  isModalVisible: () => false,
}));
const { Screen } = await import("@hanabi-live/client-core/types/Screen.ts");
const { screenChanged } =
  await import("@hanabi-live/client-core/sessionSlice.ts");
const { store } = await import("@hanabi-live/client-core/store.ts");
const { signOut } = await import("./signOut.ts");
const history = await import("./history.ts");
const lobbyPage = await import("./lobbyPage.ts");
const { lobbyKeyboardInit } = await import("./lobbyKeyboardInit.ts");

/** What Option + O types on macOS. */
const O_WITH_STROKE = "\u{F8}";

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
  lobbyPageShown.value = false;
  document.body.replaceChildren();
  vi.clearAllMocks();
});

describe("Alt hotkeys in the lobby", () => {
  test("run outside of a text field", () => {
    pressAltO(document.body, O_WITH_STROKE);
    expect(signOut).toHaveBeenCalledOnce();
  });

  test("do not run when Option types a symbol in a text field", () => {
    const input = document.createElement("input");
    document.body.append(input);
    pressAltO(input, O_WITH_STROKE);
    expect(signOut).not.toHaveBeenCalled();
  });

  test("run when Alt types nothing in a text field", () => {
    const input = document.createElement("input");
    document.body.append(input);
    pressAltO(input, "o");
    expect(signOut).toHaveBeenCalledOnce();
  });
});

describe("Escape on the history screen", () => {
  test("only closes a list that uses it", () => {
    store.dispatch(screenChanged(Screen.History));
    const input = document.createElement("input");
    input.addEventListener("keydown", (event) => {
      event.preventDefault();
    });
    document.body.append(input);
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "Escape",
      }),
    );
    expect(history.hide).not.toHaveBeenCalled();

    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        key: "Escape",
      }),
    );
    expect(history.hide).toHaveBeenCalledOnce();
    store.dispatch(screenChanged(Screen.Lobby));
  });
});

/** Shows a lobby page that has a dropdown and a submit button. */
function showForm() {
  lobbyPageShown.value = true;
  const section = document.createElement("section");
  const select = document.createElement("select");
  const option = document.createElement("option");
  select.append(option);
  const button = document.createElement("button");
  button.type = "submit";
  section.append(select, button);
  document.body.append(section);
  const click = vi.fn<() => void>();
  button.addEventListener("click", () => {
    click();
  });
  return {
    select,
    option,
    click,
  };
}

function press(target: Element, key: string) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      key,
    }),
  );
}

describe("Keys on a lobby page", () => {
  test("Escape in the open list of a dropdown only closes the list", () => {
    const { select, option } = showForm();
    // The test environment does not know ":open".
    vi.spyOn(select, "matches").mockImplementation(
      (selector: string) => selector === ":open",
    );

    press(option, "Escape");
    expect(lobbyPage.hide).not.toHaveBeenCalled();

    press(document.body, "Escape");
    expect(lobbyPage.hide).toHaveBeenCalledOnce();
  });

  test("Enter in a menu in a tooltip does not submit the form of the page", () => {
    const { click } = showForm();
    // A menu, such as that of a card of the variant builder, is in a tooltip outside of the page.
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    document.body.append(checkbox);
    checkbox.focus();

    press(checkbox, "Enter");

    expect(click).not.toHaveBeenCalled();
  });
});

describe("A keydown event that is not a keyboard event", () => {
  test("does nothing", () => {
    // Chrome sends such an event when it fills in a field from its saved data.
    const errors: unknown[] = [];
    function onError(event: ErrorEvent) {
      errors.push(event.error);
      event.preventDefault();
    }
    globalThis.addEventListener("error", onError);
    document.body.dispatchEvent(new Event("keydown", { bubbles: true }));
    globalThis.removeEventListener("error", onError);
    expect(errors).toEqual([]);
  });
});
