import type { CardIdentity, CardOrder, CardState } from "@hanabi-live/game";
import {
  getDefaultVariant,
  getTotalCardsInDeck,
  getVariantByRecipe,
  newColorClue,
  newRankClue,
} from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import type { CardClick, CardClickContext } from "./cardClicks.ts";
import {
  getCardClickCommand,
  getSpeedrunCommand,
  usesSpeedrunClicks,
} from "./cardClicks.ts";
import {
  LEFT_MOUSE_BUTTON,
  MIDDLE_MOUSE_BUTTON,
  RIGHT_MOUSE_BUTTON,
} from "./constants.ts";
import type { State } from "./types/State.ts";

const VARIANT = getDefaultVariant();

function click(button: number, keys: Partial<CardClick> = {}): CardClick {
  return {
    button,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ...keys,
  };
}

const OUR_CARD = 0 as CardOrder;
const TEAMMATE_CARD = 1 as CardOrder;
const PLAYED_CARD = 2 as CardOrder;
const STACK_BASE = getTotalCardsInDeck(VARIANT) as CardOrder;

function card(
  location: CardState["location"],
  segments: Partial<CardState> = {},
): CardState {
  return {
    location,
    segmentDrawn: undefined,
    segmentFirstClued: undefined,
    segmentPlayed: undefined,
    segmentDiscarded: undefined,
    ...segments,
  } as CardState;
}

const DECK = [
  card(0, {
    segmentDrawn: 4,
    segmentFirstClued: 6,
  }),
  card(1),
  card("playStack", { segmentPlayed: 8 }),
] as const;

function context({
  finished = false,
  hypothetical = false,
  leadersHypothetical = false,
  clueTokens = 8,
}: {
  finished?: boolean;
  hypothetical?: boolean;
  leadersHypothetical?: boolean;
  clueTokens?: number;
} = {}): CardClickContext {
  const gameState = {
    deck: DECK,
    clueTokens,
    clues: [],
  };
  const shownHypothetical =
    hypothetical || leadersHypothetical
      ? {
          ongoing: gameState,
          states: [],
        }
      : undefined;
  const ownHypothetical = hypothetical ? shownHypothetical : undefined;
  return {
    state: {
      finished,
      playing: !finished,
      metadata: {
        ourPlayerIndex: 0,
        options: {},
      },
      ongoingGame: gameState,
      visibleState: gameState,
      replay: {
        segment: undefined,
        // Our own hypothetical is the one that the screen shows, if we have one.
        hypothetical: shownHypothetical,
        ownHypothetical,
        shared: leadersHypothetical
          ? { hypothetical: shownHypothetical }
          : undefined,
      },
    } as unknown as State,
    variant: VARIANT,
    identities: [
      {
        suitIndex: undefined,
        rank: undefined,
      },
      {
        suitIndex: 0,
        rank: 3,
      },
      {
        suitIndex: 0,
        rank: 1,
      },
    ] as CardIdentity[],
  };
}

describe("getCardClickCommand", () => {
  test("Ctrl + click edits the note in a game", () => {
    expect(
      getCardClickCommand(
        click(LEFT_MOUSE_BUTTON, { ctrlKey: true }),
        OUR_CARD,
        context(),
        false,
      ),
    ).toStrictEqual({ type: "editNote" });
    expect(
      getCardClickCommand(
        click(LEFT_MOUSE_BUTTON, { ctrlKey: true }),
        OUR_CARD,
        context({ finished: true }),
        false,
      ),
    ).toBeUndefined();
  });

  test("a click on a played card shows the turn it was played", () => {
    expect(
      getCardClickCommand(
        click(LEFT_MOUSE_BUTTON),
        PLAYED_CARD,
        context(),
        false,
      ),
    ).toStrictEqual({
      type: "showCard",
      segment: 8,
    });
  });

  test("Alt + click shows the card being drawn", () => {
    expect(
      getCardClickCommand(
        click(LEFT_MOUSE_BUTTON, { altKey: true }),
        OUR_CARD,
        context(),
        false,
      ),
    ).toStrictEqual({
      type: "showDraw",
      segment: 4,
    });
    expect(
      getCardClickCommand(
        click(LEFT_MOUSE_BUTTON, { altKey: true }),
        TEAMMATE_CARD,
        context(),
        false,
      ),
    ).toStrictEqual({
      type: "showCard",
      segment: 0,
    });
  });

  test("a middle click shows the turn after the card was first clued", () => {
    expect(
      getCardClickCommand(
        click(MIDDLE_MOUSE_BUTTON),
        OUR_CARD,
        context(),
        false,
      ),
    ).toStrictEqual({
      type: "showSegment",
      segment: 7,
    });
  });

  test.each([
    ["our own hypothetical", { hypothetical: true }],
    ["the leader's hypothetical", { leadersHypothetical: true }],
  ])(
    "a click shows the card's turn in %s, which has a timeline",
    (_name, options) => {
      expect(
        getCardClickCommand(
          click(LEFT_MOUSE_BUTTON),
          PLAYED_CARD,
          context(options),
          false,
        ),
      ).toEqual({
        type: "showCard",
        segment: 8,
      });
    },
  );

  test("Alt + right-click changes a card in our hypothetical", () => {
    expect(
      getCardClickCommand(
        click(RIGHT_MOUSE_BUTTON, { altKey: true }),
        TEAMMATE_CARD,
        context({
          finished: true,
          hypothetical: true,
        }),
        false,
      ),
    ).toStrictEqual({ type: "morph" });
    expect(
      getCardClickCommand(
        click(RIGHT_MOUSE_BUTTON, { altKey: true }),
        TEAMMATE_CARD,
        context({ finished: true }),
        false,
      ),
    ).toBeUndefined();
  });

  test("the speedrun controls leave the normal clicks in a hypothetical", () => {
    const { state } = context({ hypothetical: true });
    expect(
      getCardClickCommand(
        click(RIGHT_MOUSE_BUTTON, { altKey: true }),
        TEAMMATE_CARD,
        context({ hypothetical: true }),
        usesSpeedrunClicks(state, true),
      ),
    ).toStrictEqual({ type: "morph" });
  });

  test("Alt + right-click changes a stack base in our hypothetical", () => {
    expect(
      getCardClickCommand(
        click(RIGHT_MOUSE_BUTTON, { altKey: true }),
        STACK_BASE,
        context({ hypothetical: true }),
        false,
      ),
    ).toStrictEqual({ type: "morph" });
  });

  test("Ctrl + click edits no note on a stack base that takes no notes", () => {
    expect(
      getCardClickCommand(
        click(LEFT_MOUSE_BUTTON, { ctrlKey: true }),
        STACK_BASE,
        context(),
        false,
      ),
    ).toBeUndefined();
  });

  test("speedrun clicks replace the clicks that show turns", () => {
    expect(
      getCardClickCommand(
        click(LEFT_MOUSE_BUTTON),
        PLAYED_CARD,
        context(),
        true,
      ),
    ).toBeUndefined();
  });
});

describe("getSpeedrunCommand", () => {
  test("plays our card with a left-click and discards it with a right-click", () => {
    expect(
      getSpeedrunCommand(click(LEFT_MOUSE_BUTTON), OUR_CARD, context()),
    ).toStrictEqual({ type: "play" });
    expect(
      getSpeedrunCommand(
        click(RIGHT_MOUSE_BUTTON),
        OUR_CARD,
        context({ clueTokens: 4 }),
      ),
    ).toStrictEqual({ type: "discard" });
  });

  test("does not discard at the maximum number of clues", () => {
    expect(
      getSpeedrunCommand(click(RIGHT_MOUSE_BUTTON), OUR_CARD, context()),
    ).toStrictEqual({
      type: "refuse",
      reason: "clueTokens",
    });
  });

  test("discards at the maximum number of clues with an inverted suit", () => {
    const variant = getVariantByRecipe("r-y-g-b-p-or");
    expect(variant.hasInverted).toBe(true);
    const inverted = {
      ...context(),
      variant,
    };
    expect(
      getSpeedrunCommand(click(RIGHT_MOUSE_BUTTON), OUR_CARD, inverted),
    ).toStrictEqual({ type: "discard" });
  });

  test("refuses a clue of the type of the last clue, whose value is hidden", () => {
    const variant = getVariantByRecipe("r-y-br_alt_cowpig");
    const base = context();
    const afterMoo = {
      ...base,
      variant,
      state: {
        ...base.state,
        ongoingGame: {
          ...base.state.ongoingGame,
          // The players of a "Cow and Pig" game get the type of a clue, but not its value.
          clues: [
            {
              type: undefined,
              visibleType: "color",
            },
          ],
        },
      } as unknown as State,
    };

    expect(
      getSpeedrunCommand(click(LEFT_MOUSE_BUTTON), TEAMMATE_CARD, afterMoo),
    ).toStrictEqual({
      type: "refuse",
      reason: "clueType",
    });
    expect(
      getSpeedrunCommand(click(RIGHT_MOUSE_BUTTON), TEAMMATE_CARD, afterMoo)
        ?.type,
    ).toBe("clue");
  });

  test("gives a teammate a color clue or a rank clue", () => {
    expect(
      getSpeedrunCommand(click(LEFT_MOUSE_BUTTON), TEAMMATE_CARD, context()),
    ).toStrictEqual({
      type: "clue",
      receiverIndex: 1,
      clue: newColorClue(VARIANT.clueColors[0]!),
    });
    expect(
      getSpeedrunCommand(click(RIGHT_MOUSE_BUTTON), TEAMMATE_CARD, context()),
    ).toStrictEqual({
      type: "clue",
      receiverIndex: 1,
      clue: newRankClue(3),
    });
  });

  test("does not clue without a clue token", () => {
    expect(
      getSpeedrunCommand(
        click(LEFT_MOUSE_BUTTON),
        TEAMMATE_CARD,
        context({ clueTokens: 0 }),
      ),
    ).toStrictEqual({
      type: "refuse",
      reason: "clueTokens",
    });
  });

  test("leaves clicks with a key held down to the notes", () => {
    expect(
      getSpeedrunCommand(
        click(RIGHT_MOUSE_BUTTON, { ctrlKey: true }),
        TEAMMATE_CARD,
        context(),
      ),
    ).toBeUndefined();
  });
});
