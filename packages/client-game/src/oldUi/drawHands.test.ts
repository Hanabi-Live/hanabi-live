import { settingsChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { defaultSettings } from "@hanabi-live/data";
import type { NumPlayers } from "@hanabi-live/game";
import { getDefaultMetadata, getDefaultVariant } from "@hanabi-live/game";
import { expect, test, vi } from "vitest";

/** Where "drawHands" puts a hand or a name. */
interface Box {
  readonly y: number;
  readonly height: number;

  /** Only a name has it. */
  readonly name?: string;
}

const boxes: Box[] = [];

/** A stand-in for both a hand and a name, which keeps where it is. */
class BoxElement {
  readonly box: Box;

  constructor(box: Box) {
    this.box = box;
    boxes.push(box);
  }
}

vi.mock("./UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("./CardLayout.ts", () => ({
  CardLayout: BoxElement,
}));
vi.mock("./NameFrame.ts", () => ({
  NameFrame: BoxElement,
}));
const { globals } = await import("./UiGlobals.ts");
const { drawHands } = await import("./drawHands.ts");

const WINDOW_HEIGHT = 1000;

test("in Keldon mode, our name is under our hand of one extra card", () => {
  store.dispatch(
    settingsChanged({
      ...defaultSettings,
      keldonMode: true,
    }),
  );
  const variant = {
    ...getDefaultVariant(),
    oneExtraCard: true,
  };
  for (const numPlayers of [2, 3, 4, 5] as const satisfies NumPlayers[]) {
    boxes.length = 0;
    const metadata = getDefaultMetadata(numPlayers);
    const layer = { add: vi.fn<() => void>() };
    Object.assign(globals, {
      options: metadata.options,
      metadata,
      variant,
      layers: {
        card: layer,
        UI: layer,
      },
      elements: {
        playerHands: [],
        playerHandBlackLines: [],
        playerHandTurnRects: [],
        nameFrames: [],
      },
    });

    drawHands(WINDOW_HEIGHT, WINDOW_HEIGHT);

    // We are the first player.
    const hand = boxes.find((box) => box.name === undefined)!;
    const nameFrame = boxes.find((box) => box.name !== undefined)!;
    const gap = nameFrame.y - (hand.y + hand.height);
    expect(gap, `${numPlayers} players`).toBeGreaterThan(WINDOW_HEIGHT / 100);
  }
});
