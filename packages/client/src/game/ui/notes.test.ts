import { describe, expect, test, vi } from "vitest";
import type { HanabiCard } from "./HanabiCard.ts";

vi.mock("./UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("../../tooltips.ts", () => ({ close: vi.fn() }));
vi.mock("../../Globals.ts", () => ({
  globals: {},
}));
vi.mock("../../LengthCounter.tsx", () => ({}));
vi.mock("../../chat.ts", () => ({}));
vi.mock("../../chatText.ts", () => ({}));
vi.mock("../../store.ts", () => ({}));
vi.mock("../../utils.ts", () => ({}));
vi.mock("../gameSession.ts", () => ({}));
vi.mock("../noteCheckImpossibility.ts", () => ({}));
vi.mock("./getCardOrStackBase.ts", () => ({}));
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
