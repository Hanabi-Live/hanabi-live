import { describe, expect, test, vi } from "vitest";
import type { CardNote } from "../types/CardNote.ts";
import type { HanabiCard } from "./HanabiCard.ts";

vi.mock("./UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("@hanabi-live/client-core/tooltips.ts", () => ({ close: vi.fn() }));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {},
}));
vi.mock("@hanabi-live/client-core/LengthCounter.tsx", () => ({}));
vi.mock("@hanabi-live/client-core/chat.ts", () => ({}));
vi.mock("@hanabi-live/client-core/chatText.ts", () => ({}));
vi.mock("@hanabi-live/client-core/store.ts", () => ({ addSlice: vi.fn() }));
vi.mock("@hanabi-live/client-core/utils.ts", () => ({}));
vi.mock("../gameSession.ts", () => ({}));
vi.mock("../noteCheckImpossibility.ts", () => ({}));
const getCardOrStackBase = vi.hoisted(() => vi.fn());
vi.mock("./getCardOrStackBase.ts", () => ({ getCardOrStackBase }));
const notes = await import("./notes.ts");
const { globals } = await import("./UiGlobals.ts");

describe("update", () => {
  test("keeps the indicator of a spectator who has no note when a player has one", () => {
    const visible = vi.fn(() => true);
    const card = {
      tooltipName: "card-7",
      noteIndicator: {
        visible,
      },
      shouldShowNoteIndicator: () => true,
    } as unknown as HanabiCard;
    Object.assign(globals, {
      activeHover: undefined,
      state: {
        playing: false,
      },
      layers: {
        card: {
          batchDraw: vi.fn(),
        },
      },
    });

    notes.update(card, "");

    expect(visible).not.toHaveBeenCalledWith(false);
  });
});

function note(text: string) {
  return { text } as unknown as CardNote;
}

describe("onOurNotesChanged", () => {
  test("draws only the notes that changed", () => {
    const drawNote = vi.fn();
    getCardOrStackBase.mockReturnValue({
      drawNote,
      setRaiseAndShadowOffset: vi.fn(),
    });
    const kept = note("r1");
    notes.onOurNotesChanged([kept, note("b2")], [kept, note("")]);
    expect(getCardOrStackBase).toHaveBeenCalledOnce();
    expect(getCardOrStackBase).toHaveBeenCalledWith(1);
    expect(drawNote).toHaveBeenCalledOnce();
  });

  test("draws nothing while the notes first arrive", () => {
    getCardOrStackBase.mockClear();
    notes.onOurNotesChanged([note("r1")], undefined);
    expect(getCardOrStackBase).not.toHaveBeenCalled();
  });
});
