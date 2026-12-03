// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

const closeModals = vi.hoisted(() => vi.fn());
vi.mock("./modals.ts", () => ({
  closeModals,
  EMOJI_MODAL_ID: "emoji-modal",
}));
vi.mock("./tooltipRef.ts", () => ({
  tooltipRef: () => undefined,
}));
const { Provider } = await import("react-redux");
const { EmojiPicker } = await import("./EmojiPicker.tsx");
const { screenChanged } = await import("./sessionSlice.ts");
const { store } = await import("./store.ts");
const { Screen } = await import("./types/Screen.ts");

afterEach(() => {
  cleanup();
  closeModals.mockClear();
});

test("the picker of the pre-game chat closes when the game starts", () => {
  // The pre-game chat is hidden then, so the picker would add to an input that we cannot see.
  store.dispatch(screenChanged(Screen.PreGame));
  render(
    <Provider store={store}>
      <EmojiPicker inputId="pregame-chat-input" />
    </Provider>,
  );
  expect(closeModals).not.toHaveBeenCalled();

  act(() => {
    store.dispatch(screenChanged(Screen.Game));
  });

  expect(closeModals).toHaveBeenCalledTimes(1);
});
