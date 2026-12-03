// @vitest-environment jsdom

import type { Connection } from "@hanabi-live/client-core/Connection.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import type { MessageModal as Modal } from "@hanabi-live/client-core/modalSlice.ts";
import {
  modalClosed,
  modalShown,
} from "@hanabi-live/client-core/modalSlice.ts";
import { closeModals, keepPlaying } from "@hanabi-live/client-core/modals.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { tableRequestSentChanged } from "@hanabi-live/client-lobby/pregame/pregameSlice.ts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { SECOND_IN_MILLISECONDS } from "complete-common";
import { Provider } from "react-redux";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MessageModal } from "./MessageModal.tsx";

vi.mock("@hanabi-live/client-core/modals.ts", () => ({
  closeModals: vi.fn(),
  confirm: vi.fn(),
  keepPlaying: vi.fn(),
}));
vi.mock("@hanabi-live/client-lobby/signOut.ts", () => ({ signOut: vi.fn() }));

const send = vi.fn();

function show(modal: Modal) {
  render(
    <Provider store={store}>
      <MessageModal />
    </Provider>,
  );
  act(() => {
    store.dispatch(
      modalShown({
        content: {
          kind: "message",
          message: modal,
        },
        allowClose: true,
        screen: undefined,
      }),
    );
  });
}

beforeEach(() => {
  globals.conn = { send } as unknown as Connection;
  send.mockClear();
  vi.mocked(closeModals).mockClear();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  store.dispatch(modalClosed());
  store.dispatch(tableRequestSentChanged(false));
  vi.useRealTimers();
});

test("the idle warning counts down, and only players can keep the game going", () => {
  vi.useFakeTimers();
  show({
    type: "idle",
    deadline: Date.now() + 299_000,
    canKeepPlaying: false,
  });
  expect(screen.getByRole("timer").textContent).toBe("4:59");
  expect(screen.queryByText("Keep playing")).toBeNull();

  act(() => {
    vi.advanceTimersByTime(60_000);
  });
  expect(screen.getByRole("timer").textContent).toBe("3:59");

  cleanup();
  show({
    type: "idle",
    deadline: Date.now() + 299_000,
    canKeepPlaying: true,
  });
  // The ring fills up again before the game goes on.
  act(() => {
    screen.getByText("Keep playing").click();
  });
  expect(screen.getByRole("timer").textContent).toBe("5:00");
  expect(keepPlaying).not.toHaveBeenCalled();
  act(() => {
    vi.advanceTimersByTime(SECOND_IN_MILLISECONDS);
  });
  expect(keepPlaying).toHaveBeenCalledTimes(1);
});

test("the password modal starts with the last password, and Enter joins the table", () => {
  localStorage.setItem("joinTablePassword", "old");
  show({
    type: "password",
    tableId: 5,
  });
  const input = document.querySelector<HTMLInputElement>(
    "#password-modal-password",
  )!;
  expect(input.value).toBe("old");

  fireEvent.change(input, {
    target: {
      value: "new",
    },
  });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(send).toHaveBeenCalledWith(
    "tableJoin",
    {
      tableId: 5,
      password: "new",
    },
    expect.any(Function),
  );
  expect(localStorage.getItem("joinTablePassword")).toBe("new");
  expect(closeModals).toHaveBeenCalledTimes(1);
});

test("the password modal leaves our other table only when it sends the join", () => {
  show({
    type: "password",
    tableId: 5,
    leaveTableId: 3,
  });
  expect(send).not.toHaveBeenCalled();

  screen.getByText("Join").click();
  expect(send.mock.calls).toEqual([
    ["tableLeave", { tableId: 3 }],
    ["tableJoin", { tableId: 5 }, expect.any(Function)],
  ]);
});

test("the password modal sends one join until the server answers", () => {
  const modal = {
    type: "password",
    tableId: 5,
  } as const;
  show(modal);
  screen.getByText("Join").click();
  // The player opens the modal from the row again before the server answers.
  cleanup();
  show(modal);
  screen.getByText("Join").click();
  expect(send).toHaveBeenCalledTimes(1);

  const onReply = send.mock.calls[0]?.[2] as () => void;
  onReply();
  screen.getByText("Join").click();
  expect(send).toHaveBeenCalledTimes(2);
});
