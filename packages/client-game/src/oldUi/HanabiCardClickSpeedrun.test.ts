import { SoundType } from "@hanabi-live/client-core/SoundType.ts";
import { getVariantByRecipe } from "@hanabi-live/game";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { HanabiCard } from "./HanabiCard.ts";

const play = vi.fn();
const end = vi.fn();
const pulse = vi.fn();

vi.mock("./UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("@hanabi-live/client-core/sounds.ts", () => ({ play }));
vi.mock("../sendMove.ts", () => ({ sendMove: end }));
vi.mock("./clickNotes.ts", () => ({ clickRightCheckAddNote: vi.fn() }));
const { mouseDownSpeedrun } = await import("./HanabiCardClickSpeedrun.ts");
const { globals } = await import("./UiGlobals.ts");

const teammateCard = {
  state: {
    location: 1,
    order: 5,
    suitIndex: 0,
    rank: 3,
  },
  layout: {
    parent: {
      children: [],
    },
    index: 0,
  },
  tweening: false,
} as unknown as HanabiCard;

function click(button: 0 | 2) {
  mouseDownSpeedrun(teammateCard, {
    button,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
  } as MouseEvent);
}

describe("speedrun clue clicks", () => {
  beforeEach(() => {
    play.mockClear();
    end.mockClear();
    pulse.mockClear();
    Object.assign(globals, {
      metadata: {
        ourPlayerIndex: 0,
      },
      variant: getVariantByRecipe("r-y-g-b-p"),
      state: {
        ongoingGame: {
          clueTokens: 0,
        },
        replay: {
          segment: undefined,
          hypothetical: undefined,
        },
      },
      elements: {
        clueTypeButtonGroup: undefined,
        cluesNumberLabelPulse: {
          play: pulse,
        },
      },
    });
  });

  test.each([
    ["color", 0],
    ["rank", 2],
  ] as const)("a %s clue at 0 clue tokens buzzes", (_name, button) => {
    click(button);

    expect(play).toHaveBeenCalledWith(SoundType.Error);
    expect(pulse).toHaveBeenCalled();
    expect(end).not.toHaveBeenCalled();
  });

  test.each([
    ["color", 0],
    ["rank", 2],
  ] as const)("a %s clue with a clue token is sent", (_name, button) => {
    Object.assign(globals, {
      state: {
        ongoingGame: {
          clueTokens: 1,
          clues: [],
        },
        replay: {
          segment: undefined,
          hypothetical: undefined,
        },
      },
    });

    click(button);

    expect(play).not.toHaveBeenCalled();
    expect(end).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["color", 0],
    ["rank", 2],
  ] as const)(
    "a %s clue is sent from an old turn for a card still in the hand",
    (_name, button) => {
      Object.assign(globals, {
        state: {
          ongoingGame: {
            clueTokens: 1,
            clues: [],
            deck: {
              [teammateCard.state.order]: {
                location: teammateCard.state.location,
              },
            },
          },
          replay: {
            segment: 3,
            hypothetical: undefined,
          },
        },
      });

      click(button);

      expect(end).toHaveBeenCalledTimes(1);
    },
  );

  test.each([
    ["color", 0],
    ["rank", 2],
  ] as const)(
    "a %s clue is not sent for a card that left the hand",
    (_name, button) => {
      Object.assign(globals, {
        state: {
          ongoingGame: {
            clueTokens: 1,
            clues: [],
            deck: {
              [teammateCard.state.order]: {
                location: "discard",
              },
            },
          },
          replay: {
            segment: 3,
            hypothetical: undefined,
          },
        },
      });

      click(button);

      expect(end).not.toHaveBeenCalled();
    },
  );

  test("a right-click discards at the maximum clues in a variant with an inverted suit", () => {
    const ourCard = {
      order: 5,
      state: {
        ...teammateCard.state,
        location: 0,
      },
      layout: teammateCard.layout,
      tweening: false,
    } as unknown as HanabiCard;
    Object.assign(globals, {
      variant: getVariantByRecipe("r-y-g-b-p-or"),
      state: {
        ongoingGame: {
          clueTokens: 8,
        },
        replay: {
          segment: undefined,
          hypothetical: undefined,
        },
      },
    });

    mouseDownSpeedrun(ourCard, {
      button: 2,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
    } as MouseEvent);

    expect(play).not.toHaveBeenCalled();
    expect(end).toHaveBeenCalledWith({
      type: "discard",
      order: 5,
    });
  });
});
