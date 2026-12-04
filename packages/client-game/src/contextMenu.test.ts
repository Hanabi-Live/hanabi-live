// @vitest-environment jsdom

import { afterEach, expect, test } from "vitest";
import { preventContextMenu } from "./contextMenu.ts";

afterEach(() => {
  document.body.replaceChildren();
  document.body.removeEventListener("contextmenu", preventContextMenu);
});

/** Right-clicks the element and returns whether the browser would show its menu. */
function rightClick(element: HTMLElement): boolean {
  document.body.append(element);
  document.body.addEventListener("contextmenu", preventContextMenu);
  return element.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
    }),
  );
}

test("the menu opens in a text field, to fix a misspelled word", () => {
  expect(rightClick(document.createElement("input"))).toBe(true);
  expect(rightClick(document.createElement("textarea"))).toBe(true);
});

test("the menu stays closed outside of text fields", () => {
  expect(rightClick(document.createElement("div"))).toBe(false);
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  expect(rightClick(checkbox)).toBe(false);
});
