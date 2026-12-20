// @vitest-environment jsdom

import type { Connection } from "@hanabi-live/client-core/Connection.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import {
  joinedTableChanged,
  recentVariantsChanged,
  screenChanged,
  settingsChanged,
  userIdChanged,
  usernameChanged,
  variantPlayed,
} from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import type { TableId, UserId } from "@hanabi-live/data";
import { defaultSettings } from "@hanabi-live/data";
import {
  DEFAULT_VARIANT_NAME,
  DEFAULT_VARIANT_RECIPE,
  MAX_RECENT_VARIANTS,
  getVariantByRecipe,
} from "@hanabi-live/game";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Game } from "../pregame/pregameSlice.ts";
import { gameChanged } from "../pregame/pregameSlice.ts";
import { NoResizeObserver } from "../test/NoResizeObserver.ts";
import { setTestVariantNames } from "../test/variantNames.ts";
import { getVariantRules } from "../test/variantRules.ts";
import { CreateGame } from "./CreateGame.tsx";
import { CuratedVariants } from "./CuratedVariants.tsx";

const showCuratedVariantsModal = vi.hoisted(() =>
  vi.fn<(recipe: string, onPick: (recipe: string) => void) => void>(),
);
vi.mock("@hanabi-live/client-core/modals.ts", () => ({
  closeCuratedVariantsModal: vi.fn(),
  closeModals: vi.fn(),
  showCuratedVariantsModal,
}));

vi.mock("@hanabi-live/client-core/utils.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  copyStringToClipboard: vi.fn(async () => {
    await Promise.resolve();
  }),
}));
const { copyStringToClipboard } =
  await import("@hanabi-live/client-core/utils.ts");

const hide = vi.fn();
vi.mock("../lobbyPage.ts", () => ({
  hide: () => {
    hide();
  },
}));

/** The error tooltips that are open, by the ID of their text box. */
const openErrors = new Map<string, string>();
vi.mock("@hanabi-live/client-core/Tooltip.ts", async (importOriginal) => ({
  // The New UI's cards read its sizes.
  ...(await importOriginal<object>()),
  Tooltip: class {
    private readonly id: string;
    private content: Node | string = "";
    isOpen = false;
    readonly openOnHover = vi.fn();
    constructor(anchor: HTMLElement, options: { content: Node | string }) {
      this.id = anchor.id;
      this.content = options.content;
    }

    setContent(content: string) {
      this.content = content;
    }

    open() {
      this.isOpen = true;
      if (typeof this.content === "string") {
        openErrors.set(this.id, this.content);
      } else {
        // A menu, such as that of a card of the variant builder, shows its element.
        document.body.append(this.content);
      }
    }

    openUntilClickElsewhere() {
      this.open();
    }

    openOnSide() {
      this.open();
    }

    close() {
      this.isOpen = false;
      if (typeof this.content === "string") {
        openErrors.delete(this.id);
      } else {
        (this.content as ChildNode).remove();
      }
    }

    destroy() {
      this.close();
    }
  },
}));

// The server replies only when a test calls the callback that was sent.
const send = vi.fn();

const OUR_USER_ID = 1 as UserId;
const TABLE_ID = 7 as TableId;

function getInput(id: string) {
  return document.querySelector<HTMLInputElement>(`#${id}`)!;
}

function click(id: string) {
  act(() => {
    getInput(id).click();
  });
}

function showPage() {
  render(
    <Provider store={store}>
      <CreateGame />
    </Provider>,
  );
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  globals.conn = { send } as unknown as Connection;
  store.dispatch(usernameChanged("Alice"));
  store.dispatch(userIdChanged(OUR_USER_ID));
  store.dispatch(settingsChanged(defaultSettings));
  store.dispatch(recentVariantsChanged([]));
  store.dispatch(gameChanged(undefined));
  store.dispatch(screenChanged(Screen.Lobby));
  send.mockClear();
  hide.mockClear();
  openErrors.clear();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  showCuratedVariantsModal.mockClear();
});

describe("CreateGame", () => {
  test("creates a table with the default name and remembers its password", () => {
    showPage();
    fireEvent.change(getInput("createTablePassword"), {
      target: {
        value: "secret",
      },
    });
    click("create-game-submit");

    expect(send).toHaveBeenCalledWith(
      "tableCreate",
      {
        settings: {
          name: "Alice's table",
          maxPlayers: defaultSettings.createTable.maxPlayers,
          options: defaultSettings.createTable.options,
        },
        password: "secret",
      },
      expect.any(Function),
    );
    expect(store.getState().session.creatingTable).toBe(true);
    expect(localStorage.getItem("createTablePassword")).toBe("secret");
  });

  test("the default name leaves out what a table name cannot have", () => {
    // A username can have symbols that the server refuses in a table name.
    store.dispatch(usernameChanged("50\u{B0}_x"));
    showPage();
    expect(getInput("createTableName").value).toBe("50_x's table");

    click("create-game-submit");
    expect(send).toHaveBeenCalledWith(
      "tableCreate",
      {
        settings: expect.objectContaining({ name: "50_x's table" }) as unknown,
      },
      expect.any(Function),
    );
  });

  test("creates a table with the chosen number of players", () => {
    showPage();
    click("createTableMaxPlayers-4");
    click("create-game-submit");

    expect(send).toHaveBeenCalledWith(
      "tableCreate",
      {
        settings: {
          name: "Alice's table",
          maxPlayers: 4,
          options: defaultSettings.createTable.options,
        },
      },
      expect.any(Function),
    );
  });

  test("the page waits for the server, and a refusal keeps it open", () => {
    showPage();
    click("create-game-submit");

    // The page stays open and cannot send the table again.
    expect(hide).not.toHaveBeenCalled();
    expect(getInput("create-game-submit").ariaBusy).toBe("true");
    expect(document.querySelector("#create-game-submit img")).not.toBeNull();
    expect(getInput("create-game-submit").textContent).toContain("Creating...");
    click("create-game-submit");
    expect(send).toHaveBeenCalledTimes(1);

    const onReply = send.mock.calls[0]![2] as (reply: {
      ok: false;
      refused: boolean;
    }) => void;
    act(() => {
      onReply({
        ok: false,
        refused: true,
      });
    });
    expect(hide).not.toHaveBeenCalled();
    expect(getInput("create-game-submit").ariaBusy).toBe("false");
    expect(document.querySelector("#create-game-submit img")).toBeNull();
    expect(getInput("create-game-submit").textContent).toBe("Create");
    expect(store.getState().session.creatingTable).toBe(false);
  });

  test("an invalid seed keeps the page open and explains why", () => {
    showPage();
    fireEvent.change(getInput("create-game-seed"), {
      target: {
        value: "a b",
      },
    });
    click("create-game-submit");

    expect(openErrors.get("create-game-seed")).toBe(
      "You cannot have these characters in a seed: (space)",
    );
    expect(send).not.toHaveBeenCalled();
    expect(hide).not.toHaveBeenCalled();
  });

  test("the curated menu chooses a variant, which the dropdown then shows", () => {
    showPage();
    const dropdown = getInput("create-game-variant-dropdown1");
    fireEvent.change(dropdown, {
      target: {
        value: "Other curated variants",
      },
    });
    // "ModalHost.tsx" draws the menu.
    const [recipe, onPick] = showCuratedVariantsModal.mock.calls[0]!;
    render(<CuratedVariants currentRecipe={recipe} onPick={onPick} />);
    fireEvent.click(screen.getByRole("button", { name: "Pink" }));

    const select = document.querySelector<HTMLSelectElement>(
      "#create-game-variant-dropdown1",
    )!;
    expect(select.selectedOptions[0]?.textContent).toBe("Pink");
    expect(
      store.getState().session.settings.createTable.options.variantRecipe,
    ).toBe(getVariantByRecipe("r-y-g-b-pi").recipe);
  });

  test("the dropdown lists the basic variants apart from the recent ones", () => {
    store.dispatch(recentVariantsChanged(["r-y-g-b-pi"]));
    // A game that we play moves its variant to the top. A basic variant stays in its own group.
    store.dispatch(variantPlayed("r-y-g-b-wh"));
    store.dispatch(variantPlayed("r-y-g-b-ra"));
    store.dispatch(
      settingsChanged({
        ...defaultSettings,
        createTable: {
          ...defaultSettings.createTable,
          options: {
            variantRecipe: "r-y-g-b-br",
          },
        },
      }),
    );
    showPage();

    const groups = [
      ...document.querySelectorAll<HTMLOptGroupElement>(
        "#create-game-variant-dropdown1 optgroup",
      ),
    ].map((group) => [
      group.label,
      [...group.querySelectorAll("option")].map((option) => option.value),
    ]);
    // The variant that we chose and did not play yet is the newest.
    expect(groups).toStrictEqual([
      ["Basic", ["r-y-g-b-p", "r-y-g-b-p-bk", "r-y-g-b-ra"]],
      ["Recently played", ["r-y-g-b-br", "r-y-g-b-wh", "r-y-g-b-pi"]],
    ]);
  });

  test("the chosen variant does not make the recent variants more than the maximum", () => {
    const recentVariants = [
      "r-y-g-b-pi",
      "r-y-g-b-wh",
      "r-y-g-b-br",
      "r-y-g-b-bk",
      "r-y-g-b-p-pi",
    ];
    expect(recentVariants).toHaveLength(MAX_RECENT_VARIANTS);
    store.dispatch(recentVariantsChanged(recentVariants));
    store.dispatch(
      settingsChanged({
        ...defaultSettings,
        createTable: {
          ...defaultSettings.createTable,
          options: {
            variantRecipe: "r-y-g-b-p-wh",
          },
        },
      }),
    );
    showPage();

    const recent = [
      ...document.querySelectorAll<HTMLOptionElement>(
        '#create-game-variant-dropdown1 optgroup[label="Recently played"] option',
      ),
    ].map((option) => option.value);
    expect(recent).toStrictEqual([
      "r-y-g-b-p-wh",
      ...recentVariants.slice(0, MAX_RECENT_VARIANTS - 1),
    ]);
  });

  test("creates a table with a variant from the builder", () => {
    showPage();
    fireEvent.click(screen.getByRole("button", { name: "Build a variant" }));
    fireEvent.click(screen.getByRole("button", { name: "Black" }));
    fireEvent.click(screen.getByRole("button", { name: "Duck" }));
    click("create-game-submit");

    expect(send).toHaveBeenCalledWith(
      "tableCreate",
      {
        settings: {
          name: "Alice's table",
          maxPlayers: defaultSettings.createTable.maxPlayers,
          options: {
            ...defaultSettings.createTable.options,
            variantRecipe: "r-y-g-b-bk_duck",
          },
        },
      },
      expect.any(Function),
    );
  });

  test("the builder's reset button goes back to No Variant", () => {
    showPage();
    fireEvent.click(screen.getByRole("button", { name: "Build a variant" }));
    const reset = screen.getByRole("button", {
      name: `Reset to ${DEFAULT_VARIANT_NAME}`,
    });
    expect(reset.getAttribute("aria-disabled")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Black" }));
    expect(reset.getAttribute("aria-disabled")).toBe(null);
    fireEvent.click(reset);
    expect(reset.getAttribute("aria-disabled")).toBe("true");
    click("create-game-submit");

    expect(send).toHaveBeenCalledWith(
      "tableCreate",
      {
        settings: {
          name: "Alice's table",
          maxPlayers: defaultSettings.createTable.maxPlayers,
          options: {
            ...defaultSettings.createTable.options,
            variantRecipe: DEFAULT_VARIANT_RECIPE,
          },
        },
      },
      expect.any(Function),
    );
  });

  test("the builder copies the name of its variant", () => {
    showPage();
    fireEvent.click(screen.getByRole("button", { name: "Build a variant" }));
    fireEvent.click(screen.getByRole("button", { name: "Black" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Copy the name of the variant" }),
    );

    expect(copyStringToClipboard).toHaveBeenCalledWith(
      getVariantByRecipe("r-y-g-b-bk").name,
    );
  });

  test("Escape in the builder's name closes only the field", () => {
    setTestVariantNames();
    showPage();
    fireEvent.click(screen.getByRole("button", { name: "Build a variant" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Edit the name of the variant" }),
    );
    const field = screen.getByRole("textbox", { name: "Variant name" });

    // The lobby closes its page when Escape reaches the document.
    const onDocumentKeyDown = vi.fn<(event: KeyboardEvent) => void>();
    document.addEventListener("keydown", onDocumentKeyDown);
    try {
      fireEvent.keyDown(field, { key: "Escape" });
    } finally {
      document.removeEventListener("keydown", onDocumentKeyDown);
    }

    expect(screen.queryByRole("textbox", { name: "Variant name" })).toBeNull();
    expect(onDocumentKeyDown).not.toHaveBeenCalled();
  });

  test("the builder's name field stays open until the check looks up the name", async () => {
    setTestVariantNames();
    showPage();
    fireEvent.click(screen.getByRole("button", { name: "Build a variant" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Edit the name of the variant" }),
    );
    const field = screen.getByRole("textbox", { name: "Variant name" });
    fireEvent.change(field, {
      target: {
        value: "Black & Pink-Ones",
      },
    });

    // The field stays open when it loses the focus, as when a phone closes its keyboard, so that
    // the player can then press the check.
    fireEvent.blur(field);
    expect(screen.getByRole("textbox", { name: "Variant name" })).toBe(field);
    expect(field.getAttribute("enterkeyhint")).toBe("done");

    const check = screen.getByRole("button", { name: "Use this name" });

    await act(async () => {
      fireEvent.click(check);
      await Promise.resolve();
    });
    expect(screen.queryByRole("textbox", { name: "Variant name" })).toBeNull();
    click("create-game-submit");
    expect(send).toHaveBeenCalledWith(
      "tableCreate",
      {
        settings: {
          name: "Alice's table",
          maxPlayers: defaultSettings.createTable.maxPlayers,
          options: {
            ...defaultSettings.createTable.options,
            variantRecipe: "r-y-g-b-bk_1pi",
          },
        },
      },
      expect.any(Function),
    );
  });

  test("the builder's name takes a pasted variant name", async () => {
    setTestVariantNames();
    showPage();
    fireEvent.click(screen.getByRole("button", { name: "Build a variant" }));

    // The pencil turns the name into a field.
    fireEvent.click(
      screen.getByRole("button", { name: "Edit the name of the variant" }),
    );
    const field = screen.getByRole("textbox", { name: "Variant name" });
    expect(document.activeElement).toBe(field);

    fireEvent.change(field, {
      target: {
        value: "Nothing",
      },
    });
    // The lookup finishes after a promise and renders again. Without act(), React finishes the
    // render after the test, and it can fail when the page is gone.
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
      await Promise.resolve();
    });
    expect(openErrors.size).toBe(1);
    // The tooltip's HTML escapes the quotes.
    expect([...openErrors.values()]).toEqual([
      "There is no variant named &quot;Nothing&quot;.",
    ]);
    expect(send).not.toHaveBeenCalledWith(
      "tableCreate",
      expect.anything(),
      expect.anything(),
    );

    // A custom name that no table has used yet.
    await act(async () => {
      fireEvent.paste(field, {
        clipboardData: {
          getData: () => "Black & Pink-Ones",
        },
      });
      await Promise.resolve();
    });
    // The field turns back into the variant's name.
    expect(screen.queryByRole("textbox", { name: "Variant name" })).toBeNull();
    expect(openErrors.size).toBe(0);
    click("create-game-submit");

    expect(send).toHaveBeenCalledWith(
      "tableCreate",
      {
        settings: {
          name: "Alice's table",
          maxPlayers: defaultSettings.createTable.maxPlayers,
          options: {
            ...defaultSettings.createTable.options,
            variantRecipe: "r-y-g-b-bk_1pi",
          },
        },
      },
      expect.any(Function),
    );
  });

  test("does not create a table while the builder's deck has an empty place", () => {
    showPage();
    fireEvent.click(screen.getByRole("button", { name: "Build a variant" }));
    // There are only six normal suits, so eight suits need two special suits.
    fireEvent.click(screen.getByRole("button", { name: "8 suits" }));
    fireEvent.click(screen.getByRole("button", { name: "Rainbow" }));
    click("create-game-submit");
    expect(send).not.toHaveBeenCalledWith(
      "tableCreate",
      expect.anything(),
      expect.any(Function),
    );

    fireEvent.click(screen.getByRole("button", { name: "Add a colored suit" }));
    fireEvent.click(screen.getByRole("button", { name: "Tomato" }));
    click("create-game-submit");
    expect(send).toHaveBeenCalledWith(
      "tableCreate",
      expect.anything(),
      expect.any(Function),
    );
    expect(
      store.getState().session.settings.createTable.options.variantRecipe,
    ).toBe("r-y-g-b-p-t-tomato-ra");
  });

  test("a variant from the curated menu replaces a deck with an empty place", () => {
    showPage();
    fireEvent.click(screen.getByRole("button", { name: "Build a variant" }));
    fireEvent.click(screen.getByRole("button", { name: "8 suits" }));
    fireEvent.change(getInput("create-game-variant-dropdown1"), {
      target: {
        value: "Other curated variants",
      },
    });
    // The form still has its last variant, and the player picks it again.
    const [recipe, onPick] = showCuratedVariantsModal.mock.calls[0]!;
    act(() => {
      onPick(recipe);
    });

    click("create-game-submit");
    expect(send).toHaveBeenCalledWith(
      "tableCreate",
      expect.anything(),
      expect.any(Function),
    );
  });

  test("adds a colored suit from its picker", () => {
    showPage();
    fireEvent.click(screen.getByRole("button", { name: "Build a variant" }));
    expect(screen.queryByRole("button", { name: "Tomato" })).toBe(null);

    const picker = screen.getByRole("button", { name: "Add a colored suit" });
    fireEvent.click(picker);
    fireEvent.click(screen.getByRole("button", { name: "Tomato" }));
    expect(
      store.getState().session.settings.createTable.options.variantRecipe,
    ).toBe("r-y-g-b-tomato");

    // Escape closes the picker, and the chosen suit stays in the row. The deck card and the chip in
    // the row come before the chip in the picker.
    fireEvent.keyDown(
      screen.getAllByRole("button", { name: "Tomato" }).at(-1)!,
      { key: "Escape" },
    );
    expect(picker.getAttribute("aria-expanded")).toBe("false");
    const chips = screen
      .getAllByRole("button", { name: "Tomato" })
      .filter((button) => button.hasAttribute("aria-pressed"));
    expect(chips.map((chip) => chip.getAttribute("aria-pressed"))).toEqual([
      "true",
    ]);
  });

  test("a deck card's menu reverses its suit, and Escape closes it", () => {
    showPage();
    fireEvent.click(screen.getByRole("button", { name: "Build a variant" }));
    fireEvent.click(screen.getByRole("button", { name: "Red" }));

    screen.getByRole("dialog", { name: "Red" });
    fireEvent.click(screen.getByRole("checkbox", { name: /Reversed/u }));
    const card = screen.getByRole("button", { name: "Red Reversed" });

    // The menu takes the focus, so Escape reaches it.
    fireEvent.keyDown(screen.getByRole("checkbox", { name: /Reversed/u }), {
      key: "Escape",
    });
    expect(screen.queryByRole("dialog")).toBe(null);
    expect(document.activeElement).toBe(card);
  });

  test("a guest suggests the options of the table to its owner", () => {
    store.dispatch(screenChanged(Screen.PreGame));
    store.dispatch(joinedTableChanged(TABLE_ID));
    store.dispatch(
      gameChanged({
        owner: {
          userId: 2 as UserId,
          name: "Bob",
        },
        settings: {
          name: "Bob's game",
          maxPlayers: 4,
          options: {
            ...defaultSettings.createTable.options,
          },
          seedSuffix: "abc",
        },
        variant: getVariantRules(DEFAULT_VARIANT_NAME),
      } as unknown as Game),
    );
    showPage();

    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "Suggest Game Options",
    );
    expect(document.querySelector("#createTablePassword")).toBeNull();
    expect(getInput("create-game-seed").value).toBe("abc");

    // The options that the table already has cannot be proposed.
    expect(getInput("create-game-submit").classList).toContain("disabled");
    click("create-game-submit");
    expect(send).not.toHaveBeenCalledWith("tableUpdate", expect.anything());
    expect(hide).not.toHaveBeenCalled();

    fireEvent.change(getInput("createTableName"), {
      target: {
        value: "Bob's other game",
      },
    });
    click("create-game-submit");
    expect(send).toHaveBeenCalledWith(
      "tableUpdate",
      {
        tableId: TABLE_ID,
        settings: {
          name: "Bob's other game",
          maxPlayers: 4,
          options: defaultSettings.createTable.options,
          seedSuffix: "abc",
        },
      },
      expect.any(Function),
    );
  });

  test("the open form follows the table when its owner or options change", () => {
    const game = {
      owner: {
        userId: 2 as UserId,
        name: "Bob",
      },
      settings: {
        name: "Bob's game",
        maxPlayers: 4,
        options: defaultSettings.createTable.options,
      },
      variant: getVariantRules(DEFAULT_VARIANT_NAME),
    } as unknown as Game;
    store.dispatch(screenChanged(Screen.PreGame));
    store.dispatch(joinedTableChanged(TABLE_ID));
    store.dispatch(gameChanged(game));
    showPage();
    expect(getInput("create-game-submit").classList).toContain("disabled");

    // The owner renames the table. The form has no changes, so it follows the table, and it still
    // has nothing to suggest.
    const renamed = {
      ...game,
      settings: {
        ...game.settings,
        name: "Another name",
      },
    };
    act(() => {
      store.dispatch(gameChanged(renamed));
    });
    expect(getInput("createTableName").value).toBe("Another name");
    expect(getInput("create-game-submit").classList).toContain("disabled");

    // A change in the form stays when the owner changes the table again.
    click("createTableMaxPlayers-5");
    act(() => {
      store.dispatch(
        gameChanged({
          ...renamed,
          settings: {
            ...renamed.settings,
            name: "A third name",
          },
        }),
      );
    });
    expect(getInput("createTableName").value).toBe("Another name");
    expect(getInput("createTableMaxPlayers-5").checked).toBe(true);
    expect(getInput("create-game-submit").classList).not.toContain("disabled");

    // The owner leaves, and the table becomes ours.
    act(() => {
      store.dispatch(
        gameChanged({
          ...game,
          owner: {
            ...game.owner,
            userId: OUR_USER_ID,
          },
        }),
      );
    });
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "Change Game Options",
    );
  });
});
