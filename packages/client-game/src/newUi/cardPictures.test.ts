// @vitest-environment jsdom

import { getVariantByRecipe } from "@hanabi-live/game";
import { afterEach, expect, test, vi } from "vitest";
import type { Card3dArt } from "./card3d.ts";
import { getArtCanvas } from "./card3d.ts";

/** Makes every canvas use a fake 2D context, whose `getImageData` is `getImageData`. */
function mockContext(getImageData: () => unknown) {
  const gradient = { addColorStop: vi.fn<() => void>() };
  const context = new Proxy(
    {},
    {
      get: (_target, property) =>
        property === "getImageData" ? getImageData : () => gradient,
      set: () => true,
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as RenderingContext,
  );
}

const art: Card3dArt = {
  key: "test",
  back: false,
  background: ["white"],
  edge: undefined,
  border: [],
  suit: undefined,
  variant: getVariantByRecipe("r-y-g-b-p"),
  pips: [],
  label: undefined,
};

afterEach(() => {
  vi.restoreAllMocks();
});

test("a picture that the browser cleared is drawn again", () => {
  mockContext(() => ({ data: [] }));

  const picture = getArtCanvas(art, 100, 1);
  expect(getArtCanvas(art, 100, 1)).toBe(picture);

  picture.dispatchEvent(new Event("contextlost"));
  expect(getArtCanvas(art, 100, 1)).not.toBe(picture);
});

test("a picture that the browser has no memory for is drawn again", () => {
  // Safari throws this when it has no memory left for the pixels of a canvas.
  mockContext(() => {
    throw new DOMException(
      "The object is in an invalid state.",
      "InvalidStateError",
    );
  });

  // A key that the test before did not keep a picture for.
  const newArt = {
    ...art,
    key: "no memory",
  };
  const picture = getArtCanvas(newArt, 100, 1);
  expect(getArtCanvas(newArt, 100, 1)).not.toBe(picture);
});
