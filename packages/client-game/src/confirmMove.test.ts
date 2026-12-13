import type { SuitRankTuple } from "@hanabi-live/game";
import {
  CardStatus,
  StackDirection,
  getVariantByRecipe,
} from "@hanabi-live/game";
import { beforeEach, describe, expect, test, vi } from "vitest";

const askForConfirmation = vi.fn();

const globals: { state?: unknown; variant?: unknown } = {};
vi.mock("./gameSession.ts", () => ({
  currentState: () => globals.state,
  currentVariant: () => globals.variant,
}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({ askForConfirmation }));
const settings = { hGroupConventions: true };
vi.mock("@hanabi-live/client-core/store.ts", () => ({
  store: {
    getState: () => ({
      session: {
        settings,
      },
    }),
  },
}));
const { confirmPlay, confirmDiscard } = await import("./confirmMove.ts");

const NUM_SUITS = 5;
const BLUE = 3;
const RED = 0;

const allCards: SuitRankTuple[] = [];
for (let suitIndex = 0; suitIndex < NUM_SUITS; suitIndex++) {
  for (let rank = 1; rank <= 5; rank++) {
    allCards.push([suitIndex, rank] as unknown as SuitRankTuple);
  }
}

function tuple(suitIndex: number, rank: number) {
  return [suitIndex, rank] as unknown as SuitRankTuple;
}

/** The status of each card, where only the given cards are critical. */
function cardStatusWithCritical(
  critical: readonly SuitRankTuple[],
): ReadonlyArray<Record<number, CardStatus>> {
  return Array.from({ length: NUM_SUITS }, (_, suitIndex) =>
    Object.fromEntries(
      [1, 2, 3, 4, 5].map((rank) => [
        rank,
        critical.some(
          ([criticalSuitIndex, criticalRank]) =>
            criticalSuitIndex === suitIndex && criticalRank === rank,
        )
          ? CardStatus.Critical
          : CardStatus.NeedsToBePlayed,
      ]),
    ),
  );
}

function playWithNote(
  possibilities: readonly SuitRankTuple[],
  possibleCards: readonly SuitRankTuple[] = allCards,
  critical: readonly SuitRankTuple[] = [],
) {
  Object.assign(globals, {
    state: {
      metadata: {
        ourPlayerIndex: 0,
        options: {},
      },
      replay: {
        hypothetical: undefined,
      },
      notes: {
        ourNotes: [{ possibilities }],
      },
      ongoingGame: {
        turn: {
          currentPlayerIndex: 0,
        },
        strikes: [],
        cardStatus: cardStatusWithCritical(critical),
        deck: [],
        playStacks: Array.from({ length: NUM_SUITS }, () => []),
        playStackDirections: Array.from(
          { length: NUM_SUITS },
          () => StackDirection.Up,
        ),
        playStackStarts: Array.from({ length: NUM_SUITS }, () => undefined),
      },
    },
  });
  const play = vi.fn<() => void>();
  confirmPlay(
    {
      order: 0,
      possibleCards,
    } as unknown as Parameters<typeof confirmPlay>[0],
    play,
  );
  return play;
}

describe("confirmPlay with an identity note", () => {
  beforeEach(() => {
    askForConfirmation.mockClear();
    globals.variant = getVariantByRecipe("r-y-g-b-p");
  });

  test("warns when every noted identity is unplayable", () => {
    const play = playWithNote([tuple(BLUE, 2)]);

    expect(askForConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Your note says that this card is not playable.",
      }),
      play,
      undefined,
    );
    expect(play).not.toHaveBeenCalled();
  });

  test.each([
    ["a playable noted identity", [tuple(BLUE, 2), tuple(RED, 1)], allCards],
    ["no noted identity", [], allCards],
    [
      "a note contradicting known information",
      [tuple(BLUE, 2)],
      [tuple(RED, 1), tuple(RED, 2)],
    ],
  ] as const)(
    "plays without a warning for %s",
    (_name, note, possibleCards) => {
      const play = playWithNote(note, possibleCards);

      expect(askForConfirmation).not.toHaveBeenCalled();
      expect(play).toHaveBeenCalled();
    },
  );
});

describe("confirmPlay with an orange card", () => {
  const ORANGE = 4;

  beforeEach(() => {
    askForConfirmation.mockClear();
    globals.variant = getVariantByRecipe("r-y-g-b-or.dark");
  });

  test("warns when the play discards a known critical card", () => {
    const play = playWithNote([], [tuple(ORANGE, 5)], [tuple(ORANGE, 5)]);

    expect(askForConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "This card is critical.",
      }),
      play,
      undefined,
    );
    expect(play).not.toHaveBeenCalled();
  });

  test("plays without a warning when the card may not be orange", () => {
    const play = playWithNote(
      [],
      [tuple(ORANGE, 5), tuple(RED, 1)],
      [tuple(ORANGE, 5)],
    );

    expect(askForConfirmation).not.toHaveBeenCalled();
    expect(play).toHaveBeenCalled();
  });
});

function discard(
  possibleCards: readonly SuitRankTuple[],
  otherCardPossibleCards: readonly SuitRankTuple[] = allCards,
  critical: readonly SuitRankTuple[] = [tuple(RED, 5)],
) {
  // Only red 5 is critical, unless the test names other cards.
  const cardStatus = cardStatusWithCritical(critical);
  Object.assign(globals, {
    state: {
      metadata: {
        options: {},
      },
      replay: {
        hypothetical: undefined,
      },
      ongoingGame: {
        cardStatus,
        hands: [[0, 1]],
        deck: [
          {
            order: 0,
            location: 0,
            possibleCards,
          },
          {
            order: 1,
            location: 0,
            possibleCards: otherCardPossibleCards,
          },
        ],
        playStacks: Array.from({ length: NUM_SUITS }, () => []),
        playStackDirections: Array.from(
          { length: NUM_SUITS },
          () => StackDirection.Up,
        ),
        playStackStarts: Array.from({ length: NUM_SUITS }, () => undefined),
      },
    },
  });
  const send = vi.fn<() => void>();
  confirmDiscard(
    {
      order: 0,
      location: 0,
      possibleCards,
    } as unknown as Parameters<typeof confirmDiscard>[0],
    send,
  );
  return send;
}

describe("confirmDiscard", () => {
  beforeEach(() => {
    askForConfirmation.mockClear();
    globals.variant = getVariantByRecipe("r-y-g-b-p");
    settings.hGroupConventions = true;
  });

  test("warns when the card is known to be critical", () => {
    const send = discard([tuple(RED, 5)]);

    expect(askForConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "This card is critical.",
      }),
      send,
      undefined,
    );
    expect(send).not.toHaveBeenCalled();
  });

  test("discards without a warning when the card may not be critical", () => {
    const send = discard([tuple(RED, 5), tuple(BLUE, 5)]);

    expect(askForConfirmation).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalled();
  });

  test("warns when the hand has a known playable card", () => {
    const send = discard([tuple(BLUE, 3)], [tuple(RED, 1), tuple(BLUE, 1)]);

    expect(askForConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "The card in slot 1 is playable.",
        description:
          "The clues on it and the cards that you can see show that it can be played now. It can be: Red 1, Blue 1",
      }),
      send,
      undefined,
    );
    expect(send).not.toHaveBeenCalled();
  });

  test("discards without a warning a card beside a known playable card without H-Group conventions", () => {
    settings.hGroupConventions = false;
    const send = discard([tuple(BLUE, 3)], [tuple(RED, 1), tuple(BLUE, 1)]);

    expect(askForConfirmation).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalled();
  });

  test("discards without a warning when the card could be orange", () => {
    globals.variant = getVariantByRecipe("r-y-g-b-or");
    const ORANGE = 4;
    const send = discard(
      [tuple(BLUE, 3), tuple(ORANGE, 3)],
      [tuple(RED, 1), tuple(BLUE, 1)],
    );

    expect(askForConfirmation).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalled();
  });

  test("discards without a warning a critical orange card that the discard plays", () => {
    globals.variant = getVariantByRecipe("r-y-g-b-or");
    const ORANGE = 4;
    const send = discard([tuple(ORANGE, 1)], allCards, [tuple(ORANGE, 1)]);

    expect(askForConfirmation).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalled();
  });

  test("warns for a critical orange card that the discard misplays", () => {
    globals.variant = getVariantByRecipe("r-y-g-b-or");
    const ORANGE = 4;
    const send = discard([tuple(ORANGE, 5)], allCards, [tuple(ORANGE, 5)]);

    expect(askForConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "This card is critical.",
      }),
      send,
      undefined,
    );
  });

  test("discards without a warning a critical orange card that the discard may play", () => {
    globals.variant = getVariantByRecipe("r-y-g-b-or.dark");
    const ORANGE = 4;
    const orangeCards = [1, 2, 3, 4, 5].map((rank) => tuple(ORANGE, rank));
    const send = discard(orangeCards, allCards, orangeCards);

    expect(askForConfirmation).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalled();
  });

  test("discards a known playable card without a warning", () => {
    const send = discard([tuple(RED, 1)], [tuple(RED, 1), tuple(RED, 2)]);

    expect(askForConfirmation).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalled();
  });

  test("discards without a warning when no card is known to be playable", () => {
    const send = discard([tuple(BLUE, 3)], [tuple(RED, 1), tuple(RED, 2)]);

    expect(askForConfirmation).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalled();
  });
});
