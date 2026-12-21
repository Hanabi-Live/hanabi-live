// Bob's game with the browser's account in "uiScreenshots.ts", and the moves of its players.

/* eslint-disable no-await-in-loop -- The players move in turn. */

import type {
  playerActionRequestSchema,
  ServerEventData,
} from "@hanabi-live/data";
import type {
  CardOrder,
  ClueRank,
  ColorIndex,
  GameState,
  NumPlayers,
  PlayerIndex,
  Rank,
  SuitIndex,
} from "@hanabi-live/game";
import {
  CardStatus,
  gameReducer,
  getClueCost,
  getDefaultMetadata,
  getInitialGameState,
  getNextPlayableRanks,
  getNumDiscardedCopiesOfCard,
  getVariantByRecipe,
  isAtMaxClueTokens,
  isValidClueRank,
  MAX_RANK,
  MAX_STRIKES,
  StackDirection,
  START_CARD_RANK,
  toGameAction,
} from "@hanabi-live/game";
import { assertDefined } from "complete-common";
import type * as z from "zod";
import type { Player } from "./mainProcessSupport.ts";
import { flush } from "./mainProcessSupport.ts";

/** Bob's game with the browser's account. */
export interface BobsGame {
  /**
   * The player whose turn it is plays a card that the team can play now, or one that it cannot. The
   * account can move only until the page loads.
   */
  readonly play: (
    player: "account" | "bob",
    playable: boolean,
  ) => Promise<void>;
  /** The account plays a card, Bob plays one, and the account misplays one. */
  readonly playAndMisplay: () => Promise<void>;
  /** The players misplay a card on each turn until the game ends. */
  readonly strikeOut: () => Promise<void>;
  /**
   * The account and Bob write a note on a card that the player whose turn it is can play, and then
   * that player plays it. The account can do this only until the page loads.
   */
  readonly playWithNotes: (notes: readonly [string, string]) => Promise<void>;
  /**
   * Each player in turn discards their oldest card that the team can lose, for the given number of
   * turns. When the team has every clue token, the player gives a clue instead: a rank clue, or,
   * with `mixClueTypes`, a color clue and a rank clue in turn. A color clue names the card's suit
   * index, so the variant's clue colors must match its suits.
   */
  readonly discardTurns: (
    turns: number,
    options?: { readonly mixClueTypes?: boolean },
  ) => Promise<void>;
  /**
   * The players before the account discard as in `discardTurns`, until it is the account's turn.
   */
  readonly discardUntilAccountsTurn: () => Promise<void>;
  /**
   * Each player in turn gives the next player a rank clue, until it is the account's turn and the
   * team has no clue tokens. A player with no clue to give discards as in `discardTurns`.
   */
  readonly spendClues: () => Promise<void>;
  /**
   * The players clue and discard in turn until it is the account's turn, the team has every clue
   * token, and the discard pile has cards.
   */
  readonly returnToMaxClues: () => Promise<void>;
  /**
   * The players take turns until the deck is empty:
   * each plays a card if they can, or else discards a card that the team can lose, or else gives a
   * clue.
   */
  readonly emptyDeck: () => Promise<void>;
  /**
   * Bob gives the account a rank clue that touches its newest card, the account discards its oldest
   * card, and Bob gives a clue that misses the newest card.
   */
  readonly clueTwice: () => Promise<void>;
  /**
   * Two players in turn clue the hand of a player who is not the account. The first gives a rank
   * clue. The second gives a color clue that touches a card of the first clue and a card that no
   * clue touched.
   */
  readonly clueAgain: () => Promise<void>;
  /** The card that the first clue of `clueTwice` touched. */
  readonly cluedCard: () => CardOrder | undefined;
  /** A note that names a card's identity, such as "r3". */
  readonly identityNote: (order: CardOrder) => Promise<string>;
  /**
   * The account writes a note on each card in its hand. It can do this only until the page loads.
   */
  readonly noteHand: (text: string) => Promise<void>;
  /**
   * In a timed game, the account pauses it on its turn. It can do this only until the page loads.
   */
  readonly pause: () => Promise<void>;
  /**
   * Bob ends the game, which turns it into a shared replay that he leads. Does nothing if the game
   * is over.
   */
  readonly end: () => Promise<void>;
  /** Makes the browser's account the leader of the shared replay. */
  readonly passLeader: () => void;
  /** Bob, who leads the shared replay, loses his connection. */
  readonly disconnectBob: () => void;
  /** Bob, who leads the shared replay, starts a hypothetical that everyone watches. */
  readonly startHypothetical: () => void;
  /**
   * Bob, who leads the shared replay, gives a clue in his hypothetical that touches no cards. The
   * server does not check the moves of a hypothetical, so the clue does not need to be legal.
   */
  readonly giveHypotheticalClue: (
    giver: PlayerIndex,
    receiver: PlayerIndex,
    turn: number,
  ) => void;
  /** Bob, who leads the shared replay, takes everyone who follows him to a segment. */
  readonly showSegment: (segment: number) => void;
  /**
   * Bob, who leads the shared replay, points an arrow at a card, a player's name, or the discard
   * pile for everyone who follows him.
   */
  readonly showArrow: (
    target:
      | { type: "card"; order: CardOrder }
      | { type: "player"; playerIndex: PlayerIndex }
      | { type: "board"; element: "discardPile" },
  ) => void;
  /**
   * Tells the leader of the shared replay whether Bob will play again. It returns once the server
   * has told the others.
   */
  readonly setReady: (ready: boolean) => Promise<void>;
}

/** The events of a game, as a peer sees them. A spectator sees every card. */
export async function loadEvents(
  peer: Player,
  tableId: number,
): Promise<ServerEventData["gameState"]["events"]> {
  peer.send("gameStateLoad", { tableId });
  const { events } = await peer.receive("gameState");
  return events;
}

/** A card in a hand, with what it is. */
interface HandCard {
  readonly order: CardOrder;
  readonly suitIndex: SuitIndex;
  readonly rank: Rank;
  readonly playable: boolean;
}

/** The seat of the player whose turn it is. */
function currentPlayer(state: GameState): number {
  return state.turn.currentPlayerIndex ?? 0;
}

/**
 * Makes the moves of Bob's game, which has started. Run `begin` before the page loads: when Bob
 * goes first, he clues the newest card of the browser's account.
 */
export function createBobsGame({
  tableId,
  variantRecipe,
  seats,
  you,
  bob,
  viewer,
  account,
}: {
  readonly tableId: number;
  readonly variantRecipe: string;
  /** The seat of each player. */
  readonly seats: ReadonlyMap<Player, number>;
  /** The browser's account. */
  readonly you: Player;
  readonly bob: Player;
  /** A spectator, who sees every card. */
  readonly viewer: Player;
  /** The connection of the browser's account, until the page loads. */
  readonly account: () => Player | undefined;
}): { readonly game: BobsGame; readonly begin: () => Promise<void> } {
  let over = false;

  /** It must be a test variant (see "packages/game/test/testRecipes.txt"). */
  const variant = getVariantByRecipe(variantRecipe);
  const metadata = getDefaultMetadata(seats.size as NumPlayers, variantRecipe);
  let cached = getInitialGameState(metadata);
  let numEvents = 0;

  /** The game after its moves, as the spectator sees it, who sees every card. */
  async function readGame(): Promise<GameState> {
    const events = await loadEvents(viewer, tableId);
    for (const event of events.slice(numEvents)) {
      cached = gameReducer(cached, toGameAction(event), "spectator", metadata);
    }
    numEvents = events.length;
    return cached;
  }

  /** Whether the team has no clue token to give a clue with. */
  function noClues(state: GameState): boolean {
    return state.clueTokens < getClueCost(variant);
  }

  /** The cards in the hand of the player in a seat, oldest first, with what they are. */
  function handOf(state: GameState, index: number): readonly HandCard[] {
    return (state.hands[index] ?? []).flatMap((order) => {
      const card = state.deck[order];
      if (card?.suitIndex === undefined || card.rank === undefined) {
        return [];
      }
      const { suitIndex, rank } = card;
      const nextRanks = getNextPlayableRanks(
        suitIndex,
        state.playStacks[suitIndex] ?? [],
        state.playStackDirections[suitIndex] ?? StackDirection.Up,
        state.playStackStarts,
        variant,
        state.deck,
      );
      return {
        order,
        suitIndex,
        rank,
        playable: nextRanks.includes(rank),
      };
    });
  }

  /**
   * The cards of a hand that a player can play or discard. A play of a card of an inverted suit,
   * such as orange, discards it instead, and a discard plays it. Also, the 1s of such a suit are
   * critical. So the players keep those cards.
   */
  function movable(cards: readonly HandCard[]): readonly HandCard[] {
    return cards.filter(
      (card) => variant.suits[card.suitIndex]?.inverted !== true,
    );
  }

  function seat(player: "account" | "bob") {
    const index = seats.get(player === "bob" ? bob : you);
    assertDefined(
      index,
      `${player === "bob" ? "Bob" : "The account"} has no seat.`,
    );
    return index;
  }

  /** Whose turn it is. */
  async function turnOf(): Promise<"account" | "bob"> {
    return currentPlayer(await readGame()) === seat("bob") ? "bob" : "account";
  }

  /** Makes a move for a player, and waits until the server has made it. */
  async function move(
    player: "account" | "bob",
    action: z.input<typeof playerActionRequestSchema>["action"],
  ) {
    await moveAt(seat(player), action);
  }

  /** Makes a move for the player in a seat, and waits until the server has made it. */
  async function moveAt(
    index: number,
    action: z.input<typeof playerActionRequestSchema>["action"],
  ) {
    const state = await readGame();
    const { turnNum } = state.turn;
    if (index === seat("account")) {
      assertDefined(
        account(),
        "The account can only move before the page loads.",
      );
    }
    const peer = [...seats].find(([, other]) => other === index)?.[0];
    assertDefined(peer, `No player sits in seat ${index}.`);
    peer.send("playerAction", {
      tableId,
      action,
    });
    await viewer.receive("gameEvent", (data) =>
      data.events.some(
        (event) => event.type === "turn" && event.turn === turnNum + 1,
      ),
    );
  }

  /** The cards in a player's hand, oldest first, with what they are. */
  async function hand(player: "account" | "bob") {
    return await handAt(seat(player));
  }

  /** The cards in the hand of the player in a seat, oldest first, with what they are. */
  async function handAt(index: number): Promise<readonly HandCard[]> {
    return handOf(await readGame(), index);
  }

  async function play(player: "account" | "bob", playable: boolean) {
    if ((await turnOf()) !== player) {
      throw new Error(
        `It is not the turn of ${player === "bob" ? "Bob" : "the account"}.`,
      );
    }
    const cards = movable(await hand(player));
    const card = cards.find((other) => other.playable === playable);
    assertDefined(
      card,
      `${player === "bob" ? "Bob" : "The account"} has no card to ${playable ? "play" : "misplay"}. Choose another seed for Bob's game.`,
    );
    await move(player, {
      type: "play",
      order: card.order,
    });
  }

  let clueTarget: { order: CardOrder; rank: number } | undefined;

  /** Bob gives the account a rank clue. */
  async function clueAccount() {
    const handCards = await hand("account");
    const cards = handCards.filter((card) => isValidClueRank(card.rank));
    let card: (typeof cards)[number] | undefined;
    if (clueTarget === undefined) {
      card = cards.at(-1);
      clueTarget = card;
    } else {
      const { rank } = clueTarget;
      card = cards.find((other) => other.rank !== rank);
    }
    assertDefined(card, "The account has no card for Bob to clue.");
    await move("bob", {
      type: "clue",
      receiverIndex: seat("account") as PlayerIndex,
      clue: {
        type: "rank",
        rank: card.rank as ClueRank,
      },
    });
  }

  async function clueAgain() {
    const player = currentPlayer(await readGame());
    // The receiver is neither of the two players who give the clues. It is not the account either,
    // whose cards do not show.
    for (let offset = 2; offset < seats.size; offset++) {
      const receiver = (player + offset) % seats.size;
      if (receiver === seat("account")) {
        continue;
      }
      const cards = await handAt(receiver);
      for (const first of cards) {
        // The color clue names the suit index, so the suit must have a clue color of its own.
        const suit = variant.suits[first.suitIndex];
        const color = variant.clueColors[first.suitIndex];
        const second = cards.find(
          (other) =>
            other.suitIndex === first.suitIndex && other.rank !== first.rank,
        );
        if (
          second === undefined
          || suit === undefined
          || color === undefined
          || suit.name !== color.name
          || !isValidClueRank(first.rank)
        ) {
          continue;
        }

        await moveAt(player, {
          type: "clue",
          receiverIndex: receiver as PlayerIndex,
          clue: {
            type: "rank",
            rank: first.rank,
          },
        });
        await moveAt((player + 1) % seats.size, {
          type: "clue",
          receiverIndex: receiver as PlayerIndex,
          clue: {
            type: "color",
            color: first.suitIndex as ColorIndex,
          },
        });
        return;
      }
    }
    throw new Error(
      "No hand has two cards of a suit to clue. Choose another seed for Bob's game.",
    );
  }

  /** The player gives the next player a clue that touches a card of their hand. */
  async function clueNextPlayer(player: number, type: "color" | "rank") {
    const receiver = (player + 1) % seats.size;
    const receiverCards = await handAt(receiver);
    const touched = receiverCards.find((other) => isValidClueRank(other.rank));
    assertDefined(touched, `Seat ${receiver} has no card to clue.`);
    await moveAt(player, {
      type: "clue",
      receiverIndex: receiver as PlayerIndex,
      clue:
        type === "color"
          ? {
              type: "color",
              color: touched.suitIndex as ColorIndex,
            }
          : {
              type: "rank",
              rank: touched.rank as ClueRank,
            },
    });
  }

  async function discardUntilAccountsTurn() {
    while (currentPlayer(await readGame()) !== seat("account")) {
      await discardTurns(1);
    }
  }

  async function returnToMaxClues() {
    for (;;) {
      const state = await readGame();
      if (
        isAtMaxClueTokens(state.clueTokens, variant)
        && state.discardStacks.some((stack) => stack.length > 0)
        && currentPlayer(state) === seat("account")
      ) {
        return;
      }
      await discardTurns(1);
    }
  }

  async function spendClues() {
    for (;;) {
      const state = await readGame();
      const player = currentPlayer(state);
      if (noClues(state)) {
        if (player === seat("account")) {
          return;
        }
        await discardTurns(1);
        continue;
      }

      await clueNextPlayer(player, "rank");
    }
  }

  async function discardTurns(
    turns: number,
    { mixClueTypes = false }: { readonly mixClueTypes?: boolean } = {},
  ) {
    for (let i = 0; i < turns; i++) {
      const state = await readGame();
      const player = currentPlayer(state);

      // The team keeps a perfect score possible, so that the game goes on as a good team would play
      // it. So the player keeps 5s and cards that have a copy in the discard pile.
      const cards = movable(handOf(state, player));
      const card = cards.find(
        (other) =>
          other.rank !== MAX_RANK
          && getNumDiscardedCopiesOfCard(
            state.deck,
            other.suitIndex,
            other.rank,
          ) === 0,
      );
      if (card !== undefined && !isAtMaxClueTokens(state.clueTokens, variant)) {
        await moveAt(player, {
          type: "discard",
          order: card.order,
        });
        continue;
      }

      await clueNextPlayer(
        player,
        mixClueTypes && state.clues.length % 2 === 0 ? "color" : "rank",
      );
    }
  }

  async function emptyDeck() {
    for (;;) {
      const state = await readGame();
      if (state.cardsRemainingInTheDeck === 0) {
        return;
      }
      const player = currentPlayer(state);

      const cards = movable(handOf(state, player));
      const playable = cards.find((card) => card.playable);
      if (playable !== undefined) {
        await moveAt(player, {
          type: "play",
          order: playable.order,
        });
        continue;
      }

      // The team keeps a perfect score possible, so that the game goes on as a good team would play
      // it. So the player keeps the last copy of each card that is still to be played.
      const expendable = cards.find(
        (card) =>
          state.cardStatus[card.suitIndex][card.rank] !== CardStatus.Critical,
      );
      if (
        expendable !== undefined
        && !isAtMaxClueTokens(state.clueTokens, variant)
      ) {
        await moveAt(player, {
          type: "discard",
          order: expendable.order,
        });
        continue;
      }

      if (noClues(state)) {
        throw new Error(
          "The team cannot play, discard, or clue. Choose another seed for Bob's game.",
        );
      }
      await clueNextPlayer(player, "rank");
    }
  }

  async function end() {
    if (over) {
      return;
    }
    bob.send("tableTerminate", { tableId });
    await bob.receive("gameFinished");
    over = true;
  }

  // When Bob goes first, he clues the newest card of the browser's account, so that its hand shows
  // a clued card, and it is the account's turn.
  async function begin() {
    if ((await turnOf()) !== "bob") {
      return;
    }
    const cards = await hand("account");
    const newest = cards.at(-1);
    if (newest !== undefined && newest.rank !== START_CARD_RANK) {
      await move("bob", {
        type: "clue",
        receiverIndex: seat("account") as PlayerIndex,
        clue: {
          type: "rank",
          rank: newest.rank,
        },
      });
    }
  }

  const game: BobsGame = {
    play,
    playAndMisplay: async () => {
      await play("account", true);
      await play("bob", true);
      await play("account", false);
    },
    strikeOut: async () => {
      for (let i = 0; i < MAX_STRIKES; i++) {
        const state = await readGame();
        const player = currentPlayer(state);
        const cards = movable(handOf(state, player));
        const card = cards.find((other) => !other.playable);
        assertDefined(
          card,
          `Seat ${player} has no card to misplay. Choose another seed for Bob's game.`,
        );
        await moveAt(player, {
          type: "play",
          order: card.order,
        });
      }
      over = true;
    },
    playWithNotes: async ([accountNote, bobNote]) => {
      const MAX_TURNS = 10;
      let player = 0;
      let card: Awaited<ReturnType<typeof handAt>>[number] | undefined;
      for (let i = 0; card === undefined && i < MAX_TURNS; i++) {
        if (i > 0) {
          await discardTurns(1);
        }
        const state = await readGame();
        player = currentPlayer(state);
        const cards = handOf(state, player);
        card = cards.find((other) => other.playable);
      }
      assertDefined(card, "No player has a playable card on their turn.");
      const { order } = card;
      you.send("note", {
        tableId,
        order,
        text: accountNote,
      });
      bob.send("note", {
        tableId,
        order,
        text: bobNote,
      });
      await moveAt(player, {
        type: "play",
        order,
      });
    },
    discardTurns,
    spendClues,
    returnToMaxClues,
    discardUntilAccountsTurn,
    emptyDeck,
    clueAgain,
    clueTwice: async () => {
      if ((await turnOf()) === "account") {
        await play("account", true);
      }
      await clueAccount();
      // The oldest card, which the first clue did not touch.
      const [oldest] = await hand("account");
      assertDefined(oldest, "The account has no cards.");
      await move("account", {
        type: "discard",
        order: oldest.order,
      });
      await clueAccount();
    },
    cluedCard: () => clueTarget?.order,
    noteHand: async (text) => {
      for (const card of await hand("account")) {
        you.send("note", {
          tableId,
          order: card.order,
          text,
        });
      }
      await flush(you);
    },
    identityNote: async (order) => {
      const cards = await hand("account");
      const card = cards.find((other) => other.order === order);
      assertDefined(card, `The card ${order} is not in the account's hand.`);
      // No two suits of this variant share an abbreviation, so each keeps its own.
      const abbreviation = variant.suits[card.suitIndex]?.abbreviation;
      assertDefined(
        abbreviation,
        `The suit ${card.suitIndex} has no abbreviation.`,
      );
      return `${abbreviation.toLowerCase()}${card.rank}`;
    },
    pause: async () => {
      const peer = account();
      assertDefined(peer, "The account can only pause before the page loads.");
      peer.send("pause", {
        tableId,
        paused: true,
      });
      await peer.receive("pause");
    },
    end,
    passLeader: () => {
      bob.send("tableSetOwner", {
        tableId,
        userId: you.userId,
      });
    },
    disconnectBob: () => {
      bob.socket.close();
    },
    startHypothetical: () => {
      bob.send("replayAction", {
        tableId,
        action: {
          type: "hypothetical",
          control: {
            type: "start",
          },
        },
      });
    },
    giveHypotheticalClue: (giver, receiver, turn) => {
      bob.send("replayAction", {
        tableId,
        action: {
          type: "hypothetical",
          control: {
            type: "events",
            events: [
              {
                type: "clue",
                clue: {
                  type: "rank",
                  rank: 1,
                },
                playerIndex: giver,
                receiverIndex: receiver,
                orders: [],
              },
              {
                type: "turn",
                turn,
                currentPlayerIndex: receiver,
              },
            ],
          },
        },
      });
    },
    showSegment: (segment) => {
      bob.send("replayAction", {
        tableId,
        action: {
          type: "turn",
          turn: segment,
        },
      });
    },
    showArrow: (target) => {
      bob.send("replayAction", {
        tableId,
        action: {
          type: "arrow",
          target,
        },
      });
    },
    setReady: async (ready) => {
      await bob.request("tableRestartDecline", {
        tableId,
        declined: !ready,
      });
    },
  };
  return {
    game,
    begin,
  };
}
