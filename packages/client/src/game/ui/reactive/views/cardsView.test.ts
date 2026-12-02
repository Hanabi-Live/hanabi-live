import type { CardIdentity, CardOrder } from "@hanabi-live/game";
import {
  CardStatus,
  gameReducer,
  getDefaultMetadata,
  getInitialGameState,
} from "@hanabi-live/game";
import { draw } from "@hanabi-live/game/testing";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { CardNote } from "../../../types/CardNote.ts";

const setBareImage = vi.fn();

vi.mock("../../HanabiCard.ts", () => ({ HanabiCard: vi.fn() }));
vi.mock("../../hypotheticalHands.ts", () => ({
  changeStartingHandVisibility: vi.fn(),
}));
vi.mock("../../getCardOrStackBase.ts", () => ({
  getCardOrStackBase: () => ({ setBareImage }),
}));
vi.mock("../../UiGlobals.ts", () => ({
  globals: {
    layers: {
      card: {
        batchDraw: vi.fn(),
      },
    },
  },
}));
const { onMorphedIdentitiesChanged, getShownCardStatus } =
  await import("./cardsView.ts");
const { initialState } =
  await import("../../../reducers/initialStates/initialState.ts");

describe("onMorphedIdentitiesChanged", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("draws the cards that a joined hypothetical already morphed", () => {
    const morphedIdentities: CardIdentity[] = [];
    morphedIdentities[9] = {
      suitIndex: 4,
      rank: undefined,
    };

    onMorphedIdentitiesChanged(
      {
        hypotheticalActive: true,
        morphedIdentities,
      },
      {
        hypotheticalActive: false,
        morphedIdentities: undefined,
      },
    );

    expect(setBareImage).toHaveBeenCalledOnce();
  });
});

describe("getShownCardStatus", () => {
  test("is the status of the identity that our note gives a card", () => {
    // We do not know our first card, and our note says that it is the red 5, which is critical.
    const metadata = getDefaultMetadata(2);
    let game = getInitialGameState(metadata);
    for (let order = 0; order < 10; order++) {
      game = gameReducer(
        game,
        draw(order < 5 ? 0 : 1, order),
        "hypothetical",
        metadata,
      );
    }
    const initial = initialState(metadata);
    const order = 0 as CardOrder;
    const ourNotes = [...initial.notes.ourNotes];
    ourNotes[order] = {
      ...ourNotes[order]!,
      possibilities: [[0, 5]],
    } satisfies CardNote;

    const status = getShownCardStatus(
      {
        ...initial,
        visibleState: game,
        notes: {
          ...initial.notes,
          ourNotes,
        },
      },
      order,
    );

    expect(game.cardStatus[0][5]).toBe(CardStatus.Critical);
    expect(status).toBe(CardStatus.Critical);
  });
});
