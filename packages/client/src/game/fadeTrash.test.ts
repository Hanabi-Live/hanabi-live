import { describe, expect, test } from "vitest";
import { shouldFadeTrash } from "./fadeTrash.ts";

describe("shouldFadeTrash", () => {
  const plain = {
    trash: true,
    markedTrash: false,
    markedFix: false,
    clued: false,
    positivelyClued: false,
    note: {
      blank: false,
      chopMoved: false,
    },
    throwItInAHole: false,
  };

  test("fades trash that no clue touched", () => {
    expect(shouldFadeTrash(plain)).toBe(true);
  });

  test("keeps clued trash at full strength", () => {
    expect(
      shouldFadeTrash({
        ...plain,
        clued: true,
        positivelyClued: true,
      }),
    ).toBe(false);
  });

  test("fades a card marked as trash unless a clue touched it", () => {
    const marked = {
      ...plain,
      trash: false,
      markedTrash: true,
      clued: true,
    };
    expect(shouldFadeTrash(marked)).toBe(true);
    expect(
      shouldFadeTrash({
        ...marked,
        positivelyClued: true,
      }),
    ).toBe(false);
  });

  test("never fades a card that shows the wrench", () => {
    expect(
      shouldFadeTrash({
        ...plain,
        markedFix: true,
      }),
    ).toBe(false);
    expect(
      shouldFadeTrash({
        ...plain,
        trash: false,
        markedTrash: true,
        markedFix: true,
      }),
    ).toBe(false);
  });
});
