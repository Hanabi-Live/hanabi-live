// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { Card3dArt } from "./card3d.ts";
import { AMBIENT_SHADOW, RAISED_SHADOW } from "./card3d.ts";

vi.mock(import("./card3d.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  getArtCanvas: () => document.createElement("canvas"),
  onBackLoaded: () => noop,
}));
const { Card3d } = await import("./Card3d.tsx");

const noop = vi.fn<() => void>();

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("a frame that is older than the start of the rise does not move the card away", () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", noop);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);

  const width = 100;
  const raised = 12;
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
  const { container, rerender } = render(renderCard(0));
  rerender(renderCard(raised));

  // The browser gives a frame the time when the frame started, which can be before the card started
  // to rise.
  const [frame] = frames;
  act(() => {
    frame?.(performance.now() - 650);
  });

  // The ambient shadow fades as the card rises, so its darkness shows how far the card rose.
  const ambient = container.firstElementChild?.firstElementChild;
  const opacity = Number(
    ambient instanceof HTMLElement ? ambient.style.opacity : NaN,
  );
  expect(opacity).toBeLessThanOrEqual(AMBIENT_SHADOW.opacity);
  expect(opacity).toBeGreaterThanOrEqual(
    AMBIENT_SHADOW.opacity / (1 + (raised / width) * RAISED_SHADOW.fade),
  );
});

test("a card paints its face again when the browser restores its canvas", () => {
  const drawImage = vi.fn<() => void>();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage,
    fillRect: noop,
  } as unknown as RenderingContext);
  const { container } = render(
    <Card3d
      art={
        {
          key: "test",
          back: true,
        } as Card3dArt
      }
      controlRef={null}
      onPose={noop}
      opacity={1}
      perspective={1000}
      pile={0}
      raise={0}
      rest={{
        rotateX: 0,
        rotateY: 0,
        lift: 0,
      }}
      width={100}
    />,
  );
  expect(drawImage).toHaveBeenCalled();
  drawImage.mockClear();

  container
    .querySelector("canvas")
    ?.dispatchEvent(new Event("contextrestored"));
  expect(drawImage).toHaveBeenCalled();
});
