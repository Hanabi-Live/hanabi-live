import type Konva from "konva";
import { expect, test, vi } from "vitest";

const goToSegment = vi.fn<(segment: number, breakFree: boolean) => void>();
vi.mock("../replay.ts", () => ({
  goToSegment,
  isSpoilerFree: () => false,
}));
vi.mock("./UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("./arrows.ts", () => ({}));
vi.mock("./getCardOrStackBase.ts", () => ({}));
vi.mock("./konvaHelpers.ts", () => ({}));
const { globals } = await import("./UiGlobals.ts");
const { barClick } = await import("./replay.ts");

const BAR_X = 100;
const BAR_WIDTH = 480;
const SHUTTLE_WIDTH = 30;
const FINAL_SEGMENT = 60;

test("a click on the place of the shuttle for a segment goes to that segment", () => {
  const pointer = {
    x: 0,
    y: 0,
  };
  const bar = {
    width: () => BAR_WIDTH,
    getAbsolutePosition: () => ({
      x: BAR_X,
      y: 0,
    }),
  };
  Object.assign(globals, {
    stage: {
      getPointerPosition: () => pointer,
    },
    state: {
      ongoingGame: {
        turn: {
          segment: FINAL_SEGMENT,
        },
      },
    },
    elements: {
      replayBar: bar,
      replayShuttle: {
        width: () => SHUTTLE_WIDTH,
      },
    },
  });

  // The center of the shuttle goes from half of its width inside the bar at the first segment to
  // half of its width before the end of the bar at the last one.
  const step = (BAR_WIDTH - SHUTTLE_WIDTH) / FINAL_SEGMENT;
  for (const segment of [0, 1, FINAL_SEGMENT / 2, FINAL_SEGMENT]) {
    pointer.x = BAR_X + SHUTTLE_WIDTH / 2 + step * segment;
    barClick.call(bar as unknown as Konva.Rect);
    expect(goToSegment).toHaveBeenLastCalledWith(segment, true);
  }

  // A click on an end of the bar goes to the first or the last segment.
  pointer.x = BAR_X;
  barClick.call(bar as unknown as Konva.Rect);
  expect(goToSegment).toHaveBeenLastCalledWith(0, true);
  pointer.x = BAR_X + BAR_WIDTH;
  barClick.call(bar as unknown as Konva.Rect);
  expect(goToSegment).toHaveBeenLastCalledWith(FINAL_SEGMENT, true);
});
