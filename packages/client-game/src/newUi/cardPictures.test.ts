// @vitest-environment jsdom

import { getVariantByRecipe } from "@hanabi-live/game";
import { expect, test, vi } from "vitest";
import type { Card3dArt } from "./card3d.ts";
import { getArtCanvas } from "./card3d.ts";

test("a picture that the browser cleared is drawn again", () => {
  const gradient = { addColorStop: vi.fn<() => void>() };
  const context = new Proxy(
    {},
    {
      get: (_target, property) => () =>
        property === "getImageData" ? { data: [] } : gradient,
      set: () => true,
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as RenderingContext,
  );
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

  const picture = getArtCanvas(art, 100, 1);
  expect(getArtCanvas(art, 100, 1)).toBe(picture);

  picture.dispatchEvent(new Event("contextlost"));
  expect(getArtCanvas(art, 100, 1)).not.toBe(picture);
});
