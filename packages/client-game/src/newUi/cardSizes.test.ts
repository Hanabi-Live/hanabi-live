// @vitest-environment jsdom

import { CARD_HEIGHT_PER_WIDTH } from "@hanabi-live/client-core/cardArt/constants.ts";
import { expect, test } from "vitest";
import {
  getHandCardWidth,
  getHandsTopPadding,
  getWideStacksHeight,
} from "./cardSizes.ts";
import { CLUED_RAISE_PER_WIDTH } from "./layoutSizes.ts";

/** The height of the screen's hands at 1920 by 900 pixels, with 5 players. */
const HANDS_HEIGHT = 786;

test("the play stacks end level with the last hand when the height limits the hand cards", () => {
  const numPlayers = 5;
  const stacksHeight = getWideStacksHeight(
    HANDS_HEIGHT,
    HANDS_HEIGHT,
    numPlayers,
    4,
  );

  // The hands start below the space for the clue tokens of the top hand, where the stacks start.
  // The hand cards are a whole number of pixels wide, so the hands end above the bottom of their
  // room, by less than one pixel of card width in each hand (and in the space above them). The
  // stacks end with them.
  const handCardWidth = getHandCardWidth(
    Infinity,
    HANDS_HEIGHT,
    numPlayers,
    4,
    0,
    0,
    false,
  );
  const handsEnd =
    getHandsTopPadding(handCardWidth, true, false) + stacksHeight;
  expect(handsEnd).toBeLessThanOrEqual(HANDS_HEIGHT);
  expect(HANDS_HEIGHT - handsEnd).toBeLessThan(
    numPlayers * (CARD_HEIGHT_PER_WIDTH + CLUED_RAISE_PER_WIDTH) + 1,
  );
});

test("the play stacks fill their room when the hand cards are at their largest", () => {
  const stacksRoom = 760;
  expect(getWideStacksHeight(stacksRoom, HANDS_HEIGHT, 2, 5)).toBe(stacksRoom);
});
