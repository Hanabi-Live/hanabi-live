import { SoundType } from "@hanabi-live/client-core/SoundType.ts";
import type { CardState } from "@hanabi-live/game";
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

const ORDER = 5;
const TEAMMATE_CARD_STATE = {
  location: 1,
  order: ORDER,
  suitIndex: 0,
  rank: 3,
} as unknown as CardState;

/** A left-click gives a color clue, and a right-click gives a rank clue. */
const CLUE_BUTTONS = [
  ["color", 0],
  ["rank", 2],
] as const;

function makeCard(state: CardState): HanabiCard {
  return {
    order: ORDER,
    state,
    layout: {
      parent: {
        children: [],
      },
      index: 0,
    },
    tweening: false,
  } as unknown as HanabiCard;
}

const teammateCard = makeCard(TEAMMATE_CARD_STATE);

/**
 * Sets the game as it stands. The screen shows the turn `segment`, or the present if it is
 * undefined. `location` is where the card is now.
 */
function setGame(
  clueTokens: number,
  {
    segment,
    card = TEAMMATE_CARD_STATE,
    location = card.location,
  }: {
    segment?: number;
    card?: CardState;
    location?: CardState["location"];
  } = {},
) {
  Object.assign(globals, {
    state: {
      metadata: {
        ourPlayerIndex: 0,
      },
      ongoingGame: {
        clueTokens,
        clues: [],
        deck: {
          [ORDER]: {
            ...card,
            location,
          },
        },
      },
      visibleState: {
        deck: {
          [ORDER]: card,
        },
      },
      replay: {
        segment,
        hypothetical: undefined,
      },
    },
  });
}

function click(button: 0 | 2, card = teammateCard) {
  mouseDownSpeedrun(card, {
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
      variant: getVariantByRecipe("r-y-g-b-p"),
      elements: {
        clueTypeButtonGroup: undefined,
        cluesNumberLabelPulse: {
          play: pulse,
        },
      },
    });
    setGame(0);
  });

  test.each(CLUE_BUTTONS)(
    "a %s clue at 0 clue tokens buzzes",
    (_name, button) => {
      click(button);

      expect(play).toHaveBeenCalledWith(SoundType.Error);
      expect(pulse).toHaveBeenCalled();
      expect(end).not.toHaveBeenCalled();
    },
  );

  test.each(CLUE_BUTTONS)(
    "a %s clue with a clue token is sent",
    (_name, button) => {
      setGame(1);

      click(button);

      expect(play).not.toHaveBeenCalled();
      expect(end).toHaveBeenCalledTimes(1);
    },
  );

  test.each(CLUE_BUTTONS)(
    "a %s clue is sent from an old turn for a card still in the hand",
    (_name, button) => {
      setGame(1, { segment: 3 });

      click(button);

      expect(end).toHaveBeenCalledTimes(1);
    },
  );

  test.each(CLUE_BUTTONS)(
    "a %s clue is not sent for a card that left the hand",
    (_name, button) => {
      setGame(1, {
        segment: 3,
        location: "discard",
      });

      click(button);

      expect(end).not.toHaveBeenCalled();
    },
  );

  test("a right-click discards at the maximum clues in a variant with an inverted suit", () => {
    const ourCardState = {
      ...TEAMMATE_CARD_STATE,
      location: 0,
    } as CardState;
    Object.assign(globals, { variant: getVariantByRecipe("r-y-g-b-p-or") });
    setGame(8, { card: ourCardState });

    click(2, makeCard(ourCardState));

    expect(play).not.toHaveBeenCalled();
    expect(end).toHaveBeenCalledWith({
      type: "discard",
      order: ORDER,
    });
  });
});
