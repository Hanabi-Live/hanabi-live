// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { PausePanel } from "./PausePanel.tsx";

afterEach(cleanup);

/** Jsdom has no animations, so this records the animations that start. */
function stubAnimate() {
  const animate = vi.fn(() => ({
    cancel: vi.fn(),
    addEventListener: vi.fn(),
  }));
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    value: animate,
  });
  return animate;
}

function panel(pausedBy: string | undefined) {
  return (
    <PausePanel
      onUnpause={undefined}
      pausedBy={pausedBy}
      reducedMotion={false}
      unpauseSent={false}
    />
  );
}

describe("PausePanel", () => {
  test("the panel fades in when the game pauses", () => {
    const animate = stubAnimate();
    const { rerender } = render(panel(undefined));
    rerender(panel("Alice"));
    expect(animate).toHaveBeenCalledTimes(1);
  });

  test("the panel does not fade in when the screen opens on a paused game", () => {
    const animate = stubAnimate();
    render(panel("Alice"));
    expect(animate).not.toHaveBeenCalled();
  });
});
