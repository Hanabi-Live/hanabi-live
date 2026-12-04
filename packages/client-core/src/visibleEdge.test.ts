import { JSDOM } from "jsdom";
import { expect, test } from "vitest";
import { getVisibleEdge } from "./visibleEdge.ts";

// Safari has no `currentCSSZoom`, and neither does "jsdom". The ring is 4 CSS pixels wide, and the
// element is drawn 1.5 times as large as its layout box.
test("finds the zoom of an element in a browser without currentCSSZoom", () => {
  const { document } = new JSDOM("<!doctype html><body></body>").window;
  const element = document.createElement("div");
  element.style.boxShadow = "rgb(255, 159, 28) 0px 0px 0px 4px";
  document.body.append(element);
  Object.defineProperty(element, "offsetWidth", {
    value: 100,
  });
  element.getBoundingClientRect = () => ({ width: 150 }) as DOMRect;
  expect("currentCSSZoom" in element).toBe(false);

  expect(getVisibleEdge(element)).toBe(6);
});
