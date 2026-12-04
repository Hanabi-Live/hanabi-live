// @vitest-environment jsdom

import { getDefaultVariant, getRecipeDeck } from "@hanabi-live/game";
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Pip } from "./Pip.tsx";

/** Like Safari's `ResizeObserver.observe`: it throws when asked for a size in display pixels. */
function safariObserve(_target: Element, options?: ResizeObserverOptions) {
  if (options?.box === "device-pixel-content-box") {
    throw new TypeError("Type error");
  }
}

/** Like Safari's: it cannot report a size in display pixels. */
class SafariResizeObserver {
  readonly observe = vi.fn(safariObserve);

  readonly disconnect = vi.fn();
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("a pip shows in a browser without display-pixel sizes", () => {
  vi.stubGlobal("ResizeObserver", SafariResizeObserver);
  vi.stubGlobal("ResizeObserverEntry", {
    prototype: {},
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const variant = getDefaultVariant();
  const [suit] = variant.suits;
  if (suit === undefined) {
    throw new Error("The variant has no suits.");
  }

  const { container } = render(<Pip size={20} suit={suit} variant={variant} />);

  expect(container.querySelector("img")).not.toBeNull();
});

/** A 2D context that accepts every call, since jsdom cannot draw. */
function fakeContext(): unknown {
  const fake: unknown = new Proxy(() => fake, {
    get: (_target, property) => (property === "then" ? undefined : fake),
    set: () => true,
  });
  return fake;
}

test("a suit's pip follows its deck when two decks share an ID", () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => fakeContext() as CanvasRenderingContext2D,
  );
  let drawCount = 0;
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(() => {
    drawCount++;
    return `data:image/png;base64,${drawCount}`;
  });

  // Decks that the variant builder draws have no ID yet. Tomato gets the first automatic pip in the
  // first deck and the second one in the other.
  const first = getRecipeDeck("tomato-emerald");
  const second = getRecipeDeck("emerald-tomato");
  expect(first.id).toBe(second.id);
  const firstTomato = first.suits.find((suit) => suit.id === "tomato");
  const secondTomato = second.suits.find((suit) => suit.id === "tomato");
  if (firstTomato === undefined || secondTomato === undefined) {
    throw new Error("A deck has no Tomato suit.");
  }

  const { container: firstContainer } = render(
    <Pip size={20} suit={firstTomato} variant={first} />,
  );
  const { container: secondContainer } = render(
    <Pip size={20} suit={secondTomato} variant={second} />,
  );

  const firstImage = firstContainer.querySelector("img")?.getAttribute("src");
  const secondImage = secondContainer.querySelector("img")?.getAttribute("src");
  expect(firstImage).toBeDefined();
  expect(secondImage).not.toBe(firstImage);
});
