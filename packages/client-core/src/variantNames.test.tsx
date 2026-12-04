// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { setVariantNames, useVariantNames } from "./variantNames.ts";

afterEach(() => {
  cleanup();
});

function Names({ wanted }: { readonly wanted: boolean }) {
  return <p>{useVariantNames(wanted) ? "loaded" : "not loaded"}</p>;
}

test("a box sees names that something else loaded after it appeared", () => {
  const { rerender } = render(<Names wanted={false} />);
  expect(screen.getByRole("paragraph").textContent).toBe("not loaded");

  // Such as the "/setvariant" command.
  act(() => {
    setVariantNames([
      {
        name: "No Variant",
        recipe: "r-y-g-b-p",
      },
    ]);
  });
  rerender(<Names wanted />);

  expect(screen.getByRole("paragraph").textContent).toBe("loaded");
});
