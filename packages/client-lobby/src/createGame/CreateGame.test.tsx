// @vitest-environment jsdom

import type { Connection } from "@hanabi-live/client-core/Connection.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import {
  screenChanged,
  settingsChanged,
  userIdChanged,
  usernameChanged,
} from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import type { TableId, UserId } from "@hanabi-live/data";
import { defaultSettings } from "@hanabi-live/data";
import {
  DEFAULT_VARIANT_NAME,
  DEFAULT_VARIANT_RECIPE,
  getVariant,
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
import { setCatalogVariantNames } from "../test/variantNames.ts";
import { getVariantRules } from "../test/variantRules.ts";
import { CreateGame } from "./CreateGame.tsx";

// The server sends the names of the variants.
setCatalogVariantNames();

const hide = vi.fn();
vi.mock("../lobbyPage.ts", () => ({
  hide: () => {
    hide();
  },
}));

/** The error tooltips that are open, by the ID of their text box. */
const openErrors = new Map<string, string>();
vi.mock("@hanabi-live/client-core/Tooltip.ts", () => ({
  Tooltip: class {
    private readonly id: string;
    private content = "";
    readonly openOnHover = vi.fn();
    constructor(anchor: HTMLElement, options: { content: string }) {
      this.id = anchor.id;
      this.content = options.content;
    }

    setContent(content: string) {
      this.content = content;
    }

    open() {
      openErrors.set(this.id, this.content);
    }

    close() {
      openErrors.delete(this.id);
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

/** The remembered options, as a table request sends them: without the variant. */
const { variantId: _variantId, ...REQUESTED_OPTIONS } =
  defaultSettings.createTable.options;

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
  globals.conn = { send } as unknown as Connection;
  store.dispatch(usernameChanged("Alice"));
  store.dispatch(userIdChanged(OUR_USER_ID));
  store.dispatch(settingsChanged(defaultSettings));
  store.dispatch(gameChanged(undefined));
  store.dispatch(screenChanged(Screen.Lobby));
  send.mockClear();
  hide.mockClear();
  openErrors.clear();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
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
          variant: DEFAULT_VARIANT_RECIPE,
          options: REQUESTED_OPTIONS,
        },
        password: "secret",
      },
      expect.any(Function),
    );
    expect(store.getState().session.creatingTable).toBe(true);
    expect(localStorage.getItem("createTablePassword")).toBe("secret");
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
          variant: DEFAULT_VARIANT_RECIPE,
          options: REQUESTED_OPTIONS,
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
    click("create-game-show-extra-options");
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

  test("one extra card disables one less card, and the choice is remembered", () => {
    showPage();
    click("create-game-show-extra-options");
    click("createTableOneExtraCard");

    expect(getInput("createTableOneLessCard").disabled).toBe(true);
    expect(
      store.getState().session.settings.createTable.options.oneExtraCard,
    ).toBe(true);
    expect(send).toHaveBeenCalledWith("settings", {
      settings: {
        createTable: store.getState().session.settings.createTable,
      },
    });
  });

  test("searching for a basic variant goes back to the dropdown", () => {
    showPage();
    fireEvent.change(getInput("create-game-variant-dropdown1"), {
      target: {
        value: "Search custom variants...",
      },
    });
    fireEvent.change(getInput("create-game-variant-dropdown2"), {
      target: {
        value: "6 Suits",
      },
    });

    expect(getInput("create-game-variant-dropdown1").value).toBe("6 Suits");
    expect(
      store.getState().session.settings.createTable.options.variantId,
    ).toBe(getVariant("6 Suits").id);
  });

  test("a variant name in the wrong case becomes the variant's name", () => {
    showPage();
    fireEvent.change(getInput("create-game-variant-dropdown1"), {
      target: {
        value: "Search custom variants...",
      },
    });
    const search = getInput("create-game-variant-dropdown2");
    fireEvent.change(search, {
      target: {
        value: "rainbow (5 suits)",
      },
    });
    fireEvent.blur(search);

    expect(search.value).toBe("Rainbow (5 Suits)");
    expect(
      store.getState().session.settings.createTable.options.variantId,
    ).toBe(getVariant("Rainbow (5 Suits)").id);
  });

  test("an unknown variant keeps the page open and explains why", () => {
    showPage();
    fireEvent.change(getInput("create-game-variant-dropdown1"), {
      target: {
        value: "Search custom variants...",
      },
    });
    fireEvent.change(getInput("create-game-variant-dropdown2"), {
      target: {
        value: "Rainbow (5",
      },
    });
    expect(openErrors.has("create-game-variant")).toBe(false);

    click("create-game-submit");

    expect(openErrors.get("create-game-variant")).toBe(
      "There is no variant with this name.",
    );
    expect(send).not.toHaveBeenCalled();
    expect(hide).not.toHaveBeenCalled();
  });

  test("an empty variant explains how to play without one", () => {
    showPage();
    fireEvent.change(getInput("create-game-variant-dropdown1"), {
      target: {
        value: "Search custom variants...",
      },
    });
    const search = getInput("create-game-variant-dropdown2");
    fireEvent.change(search, {
      target: {
        value: "R",
      },
    });
    fireEvent.change(search, {
      target: {
        value: "",
      },
    });

    click("create-game-submit");

    expect(openErrors.get("create-game-variant")).toBe(
      "The variant name cannot be empty. Use &quot;No Variant&quot; if you do not want to play a variant.",
    );
    expect(send).not.toHaveBeenCalled();
  });

  test("the variant search opens its list on a click, not when the page opens", () => {
    store.dispatch(
      settingsChanged({
        ...defaultSettings,
        createTable: {
          ...defaultSettings.createTable,
          options: {
            ...defaultSettings.createTable.options,
            variantId: getVariant("Rainbow (5 Suits)").id,
          },
        },
      }),
    );
    showPage();
    const search = getInput("create-game-variant-dropdown2");
    expect(document.activeElement).toBe(search);
    expect(search.ariaExpanded).toBe("false");

    click("create-game-variant-dropdown2");
    expect(search.ariaExpanded).toBe("true");
  });

  test("a guest suggests the options of the table to its owner", () => {
    store.dispatch(screenChanged(Screen.PreGame));
    globals.tableId = TABLE_ID;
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
          variant: DEFAULT_VARIANT_RECIPE,
          options: REQUESTED_OPTIONS,
          seedSuffix: "abc",
        },
      },
      expect.any(Function),
    );
  });
});
