// @vitest-environment jsdom

// Safari before version 16.4 has no `window.screen.orientation`. The classic screen must open and
// close there without an error.

import { expect, test, vi } from "vitest";
import { HanabiUi } from "./HanabiUi.ts";

vi.mock("./chatWindow.ts", () => ({ makeChatWindowDraggable: vi.fn() }));
vi.mock("./clueLog/mountClueLog.tsx", () => ({ unmountClueLog: vi.fn() }));
vi.mock("./cluePreview.ts", () => ({ clear: vi.fn() }));
vi.mock("./cursor.ts", () => ({
  reset: vi.fn(),
  set: vi.fn(),
}));
vi.mock("./fireworks.ts", () => ({ abortEffectTimelines: vi.fn() }));
vi.mock("./timer.ts", () => ({ init: () => vi.fn() }));
vi.mock("./uiInit.ts", () => ({ stopWaitingForImages: vi.fn() }));
vi.mock("./UiGlobals.ts", () => ({
  globals: {
    elements: {},
    stage: {
      width: vi.fn(),
      height: vi.fn(),
      destroy: vi.fn(),
    },
  },
  releaseSubscriptions: vi.fn(),
}));

test("the classic screen opens and closes on a touch screen without screen orientation", () => {
  expect("orientation" in window.screen).toBe(false);
  expect("ontouchstart" in document.documentElement).toBe(true);

  const ui = new HanabiUi();
  ui.destroy();
});

test("the classic screen opens and closes on a desktop without screen orientation", () => {
  expect("orientation" in window.screen).toBe(false);

  // The jsdom library defines `ontouchstart` on a prototype of the element, so we hide it there.
  let owner: object | null = document.documentElement;
  while (owner !== null && !Object.hasOwn(owner, "ontouchstart")) {
    owner = Object.getPrototypeOf(owner) as object | null;
  }
  if (owner === null) {
    throw new Error("jsdom does not define ontouchstart.");
  }
  const descriptor = Object.getOwnPropertyDescriptor(owner, "ontouchstart");
  Reflect.deleteProperty(owner, "ontouchstart");
  try {
    expect("ontouchstart" in document.documentElement).toBe(false);

    const ui = new HanabiUi();
    ui.destroy();
  } finally {
    if (descriptor !== undefined) {
      Object.defineProperty(owner, "ontouchstart", descriptor);
    }
  }
});
