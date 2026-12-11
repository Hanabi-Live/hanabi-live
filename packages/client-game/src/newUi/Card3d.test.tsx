// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { Card3dArt, Card3dPose } from "./card3d.ts";

const drawCard3d =
  vi.fn<
    (
      target: HTMLCanvasElement,
      art: Card3dArt,
      width: number,
      pose: Card3dPose,
      perspective: number,
      pile: number,
      raise: number,
      onDrawn: () => void,
    ) => boolean
  >();
vi.mock("./card3d.ts", () => ({
  CARD_3D_MARGIN_PER_WIDTH: 0.3,
  drawCard3d,
  onBackLoaded: () => noop,
}));
const { Card3d } = await import("./Card3d.tsx");

const noop = vi.fn<() => void>();

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  drawCard3d.mockReset();
});

test("a frame that is older than the start of the rise does not move the card away", () => {
  drawCard3d.mockReturnValue(true);
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", noop);

  const width = 100;
  const rest = {
    rotateX: 0,
    rotateY: 0,
    lift: 0,
  };
  function renderCard(raise: number) {
    return (
      <Card3d
        art={{ key: "test" } as Card3dArt}
        controlRef={null}
        onFail={noop}
        onPose={noop}
        opacity={1}
        perspective={1000}
        pile={0}
        raise={raise}
        rest={rest}
        width={width}
      />
    );
  }
  const { rerender } = render(renderCard(0));
  rerender(renderCard(12));

  // The browser gives a frame the time when the frame started, which can be before the card started
  // to rise.
  const [frame] = frames;
  act(() => {
    frame?.(performance.now() - 650);
  });

  const raise = drawCard3d.mock.lastCall?.[6];
  expect(raise).toBeGreaterThanOrEqual(0);
  expect(raise).toBeLessThanOrEqual(12);
});
