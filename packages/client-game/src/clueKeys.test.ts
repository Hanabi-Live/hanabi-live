import { expect, test } from "vitest";
import { getRankKeyRank } from "./clueKeys.ts";

test("a number key chooses a rank by where it is", () => {
  expect(
    getRankKeyRank({
      code: "Digit1",
      key: "1",
    }),
  ).toBe(1);
  // On a French keyboard, the key types "&" without Shift.
  expect(
    getRankKeyRank({
      code: "Digit1",
      key: "&",
    }),
  ).toBe(1);
  expect(
    getRankKeyRank({
      code: "Numpad5",
      key: "5",
    }),
  ).toBe(5);
  // Without Num Lock, the key is End.
  expect(
    getRankKeyRank({
      code: "Numpad1",
      key: "End",
    }),
  ).toBeUndefined();
  expect(
    getRankKeyRank({
      code: "KeyQ",
      key: "q",
    }),
  ).toBeUndefined();
});
