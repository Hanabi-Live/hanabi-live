// @vitest-environment jsdom

import { DEFAULT_VARIANT_RECIPE, getVariantByRecipe } from "@hanabi-live/game";
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { StoreProvider } from "../test/StoreProvider.tsx";
import { stubAnimate } from "../test/stubAnimate.ts";
import { PossibleCardsBubble } from "./PossibleCardsBubble.tsx";

afterEach(cleanup);

test("the bubble opens on a card that is in a new place each time that it is measured", () => {
  stubAnimate();
  // The "jsdom" library has no timeline of animations.
  Object.defineProperty(document, "timeline", {
    configurable: true,
    value: {
      currentTime: null,
    },
  });
  // Safari moves an animated element on between two measurements in the same frame.
  const anchor = document.createElement("div");
  let top = 0;
  anchor.getBoundingClientRect = () => {
    top++;
    return new DOMRect(100, top, 50, 70);
  };

  render(
    <PossibleCardsBubble
      anchor={anchor}
      bubble={{ suits: [] }}
      open
      variant={getVariantByRecipe(DEFAULT_VARIANT_RECIPE)}
    />,
    { wrapper: StoreProvider },
  );
  expect(document.querySelector("[data-possible-cards]")).not.toBeNull();
});
