// @vitest-environment jsdom

import type { Connection } from "@hanabi-live/client-core/Connection.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import { settingsChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import * as theme from "@hanabi-live/client-core/theme.ts";
import { defaultSettings } from "@hanabi-live/data";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SAVED_STATUS_MILLISECONDS, SettingsPage } from "./SettingsPage.tsx";

vi.mock("@hanabi-live/client-core/theme.ts", () => ({ setDarkMode: vi.fn() }));
vi.mock("@hanabi-live/client-core/notifications.ts", () => ({ test: vi.fn() }));

/** Whether the server saves the next change. */
let replyOk = true;
const send = vi.fn(
  (_command: string, _data: unknown, onReply?: (reply: unknown) => void) => {
    onReply?.(
      replyOk
        ? {
            ok: true,
            data: undefined,
          }
        : {
            ok: false,
            refused: false,
          },
    );
  },
);

function getInput(id: string) {
  return document.querySelector<HTMLInputElement>(`#${id}`);
}

beforeEach(() => {
  vi.useFakeTimers();
  globals.conn = { send } as unknown as Connection;
  store.dispatch(settingsChanged(defaultSettings));
  send.mockClear();
  replyOk = true;
  render(
    <Provider store={store}>
      <SettingsPage />
    </Provider>,
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("SettingsPage", () => {
  test("a change goes to the server and shows that it is saved", () => {
    act(() => {
      getInput("colorblindMode")!.click();
    });
    expect(store.getState().session.settings.colorblindMode).toBe(true);
    expect(send).toHaveBeenCalledWith(
      "settings",
      {
        settings: {
          colorblindMode: true,
        },
      },
      expect.any(Function),
    );
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Saved");
    expect(status.className).toContain("tw:opacity-100");

    act(() => {
      vi.advanceTimersByTime(SAVED_STATUS_MILLISECONDS);
    });
    expect(status.className).toContain("tw:opacity-0");
  });

  test("the H-Group level shows with the H-Group features, and can be cleared", () => {
    const row = getInput("hGroupLevel")!.closest("li")!;
    expect(row.className).toContain("tw:hidden");

    act(() => {
      getInput("hGroupConventions")!.click();
    });
    expect(row.className).not.toContain("tw:hidden");
    act(() => {
      fireEvent.change(getInput("hGroupLevel")!, {
        target: {
          value: "3",
        },
      });
    });
    expect(store.getState().session.settings.hGroupLevel).toBe(3);

    act(() => {
      fireEvent.change(getInput("hGroupLevel")!, {
        target: {
          value: "",
        },
      });
    });
    expect(store.getState().session.settings).not.toHaveProperty("hGroupLevel");
    expect(send).toHaveBeenLastCalledWith(
      "settings",
      {
        settings: {},
        cleared: ["hGroupLevel"],
      },
      expect.any(Function),
    );
  });

  test("the volume saves only when the slider is released", () => {
    const slider = getInput("settings-volume-slider")!;
    act(() => {
      fireEvent.input(slider, {
        target: {
          value: "80",
        },
      });
    });
    expect(screen.getByText("80%")).toBeTruthy();
    expect(send).not.toHaveBeenCalled();

    act(() => {
      fireEvent.change(slider, {
        target: {
          value: "80",
        },
      });
    });
    expect(store.getState().session.settings.volume).toBe(80);
    expect(send).toHaveBeenCalledWith(
      "settings",
      {
        settings: {
          volume: 80,
        },
      },
      expect.any(Function),
    );
  });

  test("a change that does not reach the server changes back", () => {
    replyOk = false;
    act(() => {
      getInput("colorblindMode")!.click();
    });
    expect(store.getState().session.settings.colorblindMode).toBe(false);
    expect(screen.getByRole("status").textContent).toBe("Not saved");
  });

  test("the theme changes back when a dark mode change is not sent", () => {
    replyOk = false;
    act(() => {
      getInput("darkMode")!.click();
    });
    expect(store.getState().session.settings.darkMode).toBe(false);
    expect(vi.mocked(theme.setDarkMode)).toHaveBeenLastCalledWith(false);
  });
});
