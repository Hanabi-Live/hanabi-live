// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("./oldUi/UiGlobals.ts", () => ({
  globals: {},
}));
// The tests set the game's state and variant on the classic screen's globals.
vi.mock("./gameSession.ts", async () => {
  const { globals } = await import("./oldUi/UiGlobals.ts");
  return {
    currentState: () => globals.state,
    currentVariant: () => globals.variant,
  };
});
vi.mock("./classicScreen.ts", async () => {
  const hotkeys = await import("./oldUi/hotkeys.ts");
  return {
    getClassicScreen: () => ({
      arrows: {
        hideAll: vi.fn(),
      },
      hotkeys,
      getEditingNote: () => undefined,
    }),
  };
});
vi.mock("./backToLobby.ts", () => ({ backToLobby: vi.fn() }));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({
  isModalVisible: () => false,
  showPrompt: vi.fn(),
}));
vi.mock("./oldUi/HanabiCard.ts", () => ({ HanabiCard: vi.fn() }));
vi.mock("./oldUi/arrows.ts", () => ({}));
vi.mock("./oldUi/clues.ts", () => ({}));
vi.mock("./oldUi/cursor.ts", () => ({}));
vi.mock("./oldUi/notes.ts", () => ({ canEditNote: () => true }));
vi.mock("./replay.ts", () => ({
  back: vi.fn(),
  exit: vi.fn(),
  forward: vi.fn(),
  toggleSharedSegments: vi.fn(),
  stepsAlongHypothetical: vi.fn(() => false),
}));
vi.mock("./sendMove.ts", () => ({}));
vi.mock("./chat.ts", () => ({ toggle: vi.fn() }));
vi.mock("./hypothetical.ts", () => ({ sendHypotheticalBack: vi.fn() }));
vi.mock("./main.ts", () => ({ swapUi: vi.fn() }));
vi.mock("./controlsHypothetical.ts", () => ({
  controlsHypothetical: () => false,
  isSpectatingHypothetical: () => false,
  movesInHypothetical: vi.fn(() => false),
}));
const { CHAT_INPUT_ID } =
  await import("@hanabi-live/client-core/chatDraftsSlice.ts");
const { Screen } = await import("@hanabi-live/client-core/types/Screen.ts");
const { screenChanged } =
  await import("@hanabi-live/client-core/sessionSlice.ts");
const { store } = await import("@hanabi-live/client-core/store.ts");
const { backToLobby } = await import("./backToLobby.ts");
const gameChat = await import("./chat.ts");
const { globals } = await import("./oldUi/UiGlobals.ts");
const replay = await import("./replay.ts");
const hypothetical = await import("./hypothetical.ts");
const { movesInHypothetical } = await import("./controlsHypothetical.ts");
const { showPrompt } = await import("@hanabi-live/client-core/modals.ts");
const { HanabiCard } = await import("./oldUi/HanabiCard.ts");
const { newUiShownChanged } = await import("./newUi/newUiSlice.ts");
const keyboard = await import("./keyboard.ts");

/** What Option + L types on macOS. */
const NOT_SIGN = "\u{AC}";

/** What Option + C types on macOS. */
const C_WITH_CEDILLA = "\u{E7}";

/** Presses Alt + L, which goes back to the lobby. On macOS, Option + L types a "not" sign. */
function pressAltL(target: EventTarget) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", {
      altKey: true,
      bubbles: true,
      code: "KeyL",
      key: NOT_SIGN,
    }),
  );
}

/** Presses Alt + C, which opens and closes the chat. `key` is what the press types. */
function pressAltC(target: EventTarget, key: string) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", {
      altKey: true,
      bubbles: true,
      code: "KeyC",
      key,
    }),
  );
}

/** Adds the chat's text box to the page and puts the focus in it. */
function focusChatInput(): HTMLInputElement {
  const input = document.createElement("input");
  input.id = CHAT_INPUT_ID.game;
  document.body.append(input);
  input.focus();
  return input;
}

/** Shows a game, with the focus in the page, and turns on its hotkeys. */
function showGame() {
  Object.assign(globals, {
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
    const input = focusChatInput();

    pressAltL(input);
    expect(backToLobby).not.toHaveBeenCalled();
  });

  test("close the chat with Alt + C while we type in it", () => {
    showGame();
    const input = focusChatInput();

    pressAltC(input, "c");
    expect(gameChat.toggle).toHaveBeenCalledOnce();
  });

  test("leave Option + C to type a letter in the chat on macOS", () => {
    showGame();
    const input = focusChatInput();

    pressAltC(input, C_WITH_CEDILLA);
    expect(gameChat.toggle).not.toHaveBeenCalled();
  });
});

/** Shows a game in a hypothetical that we control, and presses a key. */
function pressInHypothetical(key: string, stepsAlongHypothetical: boolean) {
  showGame();
  Object.assign(globals.state, {
    replay: {
      hypothetical: {},
    },
  });
  vi.mocked(replay.stepsAlongHypothetical).mockReturnValue(
    stepsAlongHypothetical,
  );
  document.body.dispatchEvent(
    new KeyboardEvent("keydown", {
      bubbles: true,
      key,
    }),
  );
}

describe("arrow keys in a hypothetical that we control", () => {
  test("step along the timeline of the leader's hypothetical", () => {
    pressInHypothetical("ArrowLeft", true);
    expect(replay.back).toHaveBeenCalledOnce();
    expect(hypothetical.sendHypotheticalBack).not.toHaveBeenCalled();

    pressInHypothetical("ArrowRight", true);
    expect(replay.forward).toHaveBeenCalledOnce();
  });

  test("undo in a hypothetical without a timeline", () => {
    pressInHypothetical("ArrowLeft", false);
    expect(hypothetical.sendHypotheticalBack).toHaveBeenCalledOnce();
    expect(replay.back).not.toHaveBeenCalled();
  });
});

describe("the left and right arrow keys in a replay", () => {
  test("move the same way with Ctrl held", () => {
    showGame();
    Object.assign(globals.state, {
      replay: {},
    });
    for (const key of ["ArrowLeft", "ArrowRight"]) {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          ctrlKey: true,
          key,
        }),
      );
    }
    expect(replay.back).toHaveBeenCalledOnce();
    expect(replay.forward).toHaveBeenCalledOnce();
  });
});

describe("the up and down arrow keys in our own hypothetical", () => {
  test("do not leave the in-game replay under the hypothetical", () => {
    showGame();
    Object.assign(globals.state, {
      finished: false,
      replay: {
        hypothetical: {},
        ownHypothetical: {},
        segment: 3,
        shared: undefined,
      },
    });
    vi.mocked(replay.stepsAlongHypothetical).mockReturnValue(true);
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        key: "ArrowUp",
      }),
    );
    expect(replay.exit).not.toHaveBeenCalled();
  });

  test("do not share the turns of a replay", () => {
    showGame();
    Object.assign(globals.state, {
      finished: true,
      replay: {
        hypothetical: {},
        ownHypothetical: {},
        segment: 3,
        shared: {
          amLeader: true,
          hypothetical: undefined,
        },
      },
    });
    vi.mocked(replay.stepsAlongHypothetical).mockReturnValue(true);
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        key: "ArrowDown",
      }),
    );
    expect(replay.toggleSharedSegments).not.toHaveBeenCalled();
  });
});

describe("the discard hotkey", () => {
  test("works at the maximum clues in a variant with a reversed suit", () => {
    showGame();
    Object.assign(globals, {
      variant: {
        clueStarved: false,
        hasInverted: true,
      },
    });
    Object.assign(globals.state, {
      ongoingGame: {
        turn: {
          currentPlayerIndex: 0,
        },
      },
      playing: false,
      replay: {
        hypothetical: {
          ongoing: {
            clueTokens: 8,
            hands: [[0, 1, 2, 3]],
            turn: {
              currentPlayerIndex: 0,
            },
          },
        },
      },
    });
    vi.mocked(movesInHypothetical).mockReturnValueOnce(true);

    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        code: "KeyD",
        key: "d",
      }),
    );
    expect(showPrompt).toHaveBeenCalledOnce();
  });
});

describe("the Delete hotkey", () => {
  test("leaves the classic card that we hovered last after a switch to the New UI", () => {
    showGame();
    const setNote = vi.fn();
    Object.assign(globals, {
      activeHover: Object.assign(
        Object.create(HanabiCard.prototype) as object,
        { setNote },
      ),
    });
    Object.assign(globals.state, {
      ongoingGame: {
        turn: {
          currentPlayerIndex: 0,
        },
      },
      playing: false,
      replay: {},
    });
    store.dispatch(newUiShownChanged(true));

    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        key: "Delete",
      }),
    );
    store.dispatch(newUiShownChanged(false));
    expect(setNote).not.toHaveBeenCalled();
  });
});

describe("the rank clue hotkeys", () => {
  test("choose the rank of the key in a variant without a rank 1 clue", async () => {
    const { getVariantByRecipe, newRankClue } =
      await import("@hanabi-live/game");
    const variant = getVariantByRecipe("r-y-g-b-p-t_1pi");
    showGame();
    // "Pink-Ones" has the rank clues 2, 3, 4, and 5.
    const rankClueButtons = variant.clueRanks.map((rank) => ({
      clue: newRankClue(rank),
      dispatchEvent: vi.fn(),
    }));
    Object.assign(globals, {
      variant,
      elements: {
        rankClueButtons,
        colorClueButtons: [],
      },
    });
    Object.assign(globals.state, {
      ongoingGame: {
        turn: {
          currentPlayerIndex: 0,
        },
      },
      playing: false,
      replay: {
        hypothetical: {
          ongoing: {
            clueTokens: 8,
          },
        },
      },
    });
    vi.mocked(movesInHypothetical).mockReturnValue(true);

    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        code: "Digit2",
        key: "2",
      }),
    );
    vi.mocked(movesInHypothetical).mockReturnValue(false);

    const clicked = rankClueButtons
      .filter((button) => button.dispatchEvent.mock.calls.length > 0)
      .map((button) => button.clue.value);
    expect(clicked).toEqual([2]);
  });
});
