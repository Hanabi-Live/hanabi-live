import type { CardOrder } from "@hanabi-live/game";
import { expect, test, vi } from "vitest";
import type { ClientAction } from "../../../types/ClientAction.ts";

const text = vi.fn<(text: string) => void>();

vi.mock("../../UiGlobals.ts", () => ({
  globals: {
    elements: {
      premoveCancelButton: {
        text,
      },
    },
    layers: {
      UI: {
        batchDraw: vi.fn<() => void>(),
      },
    },
  },
}));
vi.mock("../../ourHand.ts", () => ({}));
const { onChanged } = await import("./premoveView.ts");

test("the cancel button names a premove that replaces another one", () => {
  const play: ClientAction = {
    type: "play",
    order: 1 as CardOrder,
  };
  const discard: ClientAction = {
    type: "discard",
    order: 2 as CardOrder,
  };

  onChanged(play, undefined, false);
  expect(text).toHaveBeenLastCalledWith("Cancel Pre-Play");
  // With the speedrun controls, a click queues a move while another one waits.
  onChanged(discard, play, false);
  expect(text).toHaveBeenLastCalledWith("Cancel Pre-Discard");
});
