// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { StoreProvider } from "../test/StoreProvider.tsx";
import { stubAnimate } from "../test/stubAnimate.ts";
import { PausePanel } from "./PausePanel.tsx";

afterEach(cleanup);

function panel(pausedBy: string | undefined) {
  return (
    <PausePanel onUnpause={undefined} pausedBy={pausedBy} unpauseSent={false} />
  );
}

describe("PausePanel", () => {
  test("the panel fades in when the game pauses", () => {
    const animations = stubAnimate();
    const { rerender } = render(panel(undefined), {
      wrapper: StoreProvider,
    });
    rerender(panel("Alice"));
    expect(animations).toHaveLength(1);
  });

  test("the panel does not fade in when the screen opens on a paused game", () => {
    const animations = stubAnimate();
    render(panel("Alice"), { wrapper: StoreProvider });
    expect(animations).toHaveLength(0);
  });
});
