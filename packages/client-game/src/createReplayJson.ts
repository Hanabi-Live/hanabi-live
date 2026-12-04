import {
  SelfChatMessageType,
  sendSelfPmFromServer,
} from "@hanabi-live/client-core/chat.ts";
import type { GameJson } from "@hanabi-live/client-core/hypoCompress.ts";
import { shrink } from "@hanabi-live/client-core/hypoCompress.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { TableId } from "@hanabi-live/data";
import { SITE_URL } from "@hanabi-live/data";
import type {
  CardOrder,
  GameState,
  LogEntry,
  Options,
} from "@hanabi-live/game";
import { DEFAULT_PLAYER_NAMES } from "@hanabi-live/game";
import { currentState } from "./gameSession.ts";
import { getHypotheticalStartSegment } from "./hypotheticalTimeline.ts";
import type { ClientAction, ClientActionClue } from "./types/ClientAction.ts";
import type { ReplayState } from "./types/ReplayState.ts";

/**
 * The options that change how a game plays, which a copied game keeps. For example, "One Extra
 * Card" changes the hands that the deck deals. The clock options do not matter in a replay.
 */
export function getReplayOptions(
  options: Options,
): NonNullable<GameJson["options"]> {
  return {
    variantRecipe: options.variantRecipe,
    deckPlays: options.deckPlays,
    emptyClues: options.emptyClues,
    oneExtraCard: options.oneExtraCard,
    oneLessCard: options.oneLessCard,
    allOrNothing: options.allOrNothing,
  };
}

/**
 * The card in a slot of a hand, as the game log counts slots: slot 1 is the newest card, which is
 * the last one of the hand. A hand can be short when the deck is empty.
 */
export function getCardOrderInSlot(
  hand: readonly CardOrder[],
  slot: number,
): CardOrder | undefined {
  return hand[hand.length - slot];
}

/** Names the cards of a deck in an order that does not depend on the order of the deck. */
function getSortedCards(
  cards: ReadonlyArray<{
    readonly suitIndex: number | undefined;
    readonly rank: number | undefined;
  }>,
): string {
  return cards
    .map((card) => `${card.suitIndex}-${card.rank}`)
    .toSorted()
    .join(",");
}

export function createJsonFromReplay(tableId: TableId | undefined): void {
  const state = store.getState().game.current;
  const segment = state?.replay.segment;
  if (state === undefined || segment === undefined || !state.finished) {
    sendSelfPmFromServer(
      [
        "You can only use the ",
        { code: "/copy" },
        " command during the review of a game.",
      ],
      tableId,
      SelfChatMessageType.Error,
    );
    return;
  }
  // Copy the entire deck.
  const deck: Array<NonNullable<GameJson["deck"]>[number]> = [];
  for (const [i, cardIdentity] of currentState().cardIdentities.entries()) {
    const morph = currentState().replay.hypothetical?.morphedIdentities[i];
    if (
      morph !== undefined
      && morph.suitIndex !== undefined
      && morph.rank !== undefined
    ) {
      deck.push({
        suitIndex: morph.suitIndex,
        rank: morph.rank,
      });
    } else if (
      cardIdentity.suitIndex === undefined
      || cardIdentity.rank === undefined
    ) {
      sendSelfPmFromServer(
        "The deck is still loading. Please try again after it loads.",
        tableId,
        SelfChatMessageType.Error,
      );
      return;
    } else {
      deck.push({
        suitIndex: cardIdentity.suitIndex,
        rank: cardIdentity.rank,
      });
    }
  }

  // A morphed deck no longer necessarily matches its original seed. Preserve seed metadata only
  // when every exported identity is unchanged.
  const unchanged = deck.every((card, i) => {
    const original = currentState().cardIdentities[i];
    return (
      original !== undefined
      && card.suitIndex === original.suitIndex
      && card.rank === original.rank
    );
  });

  // The server refuses a deck that does not have exactly the cards of the variant. Morphs that only
  // swap cards keep them.
  if (
    !unchanged
    && getSortedCards(deck) !== getSortedCards(currentState().cardIdentities)
  ) {
    sendSelfPmFromServer(
      "This hypothetical cannot be copied, because its morphed cards change the cards that the deck has.",
      tableId,
      SelfChatMessageType.Error,
    );
    return;
  }

  // Copy the actions of the game up to the segment that the screen shows, then add the moves of the
  // hypothetical from the log. A hypothetical can show a segment before the one where it started,
  // and then its first state is the game at that segment.
  const { replay } = currentState();
  const shownSegment =
    replay.hypothetical === undefined
      ? segment
      : Math.min(segment, getHypotheticalStartSegment(replay.hypothetical));
  const actions = [...getGameActionsFromState(replay, shownSegment)];
  if (replay.hypothetical !== undefined) {
    const hypotheticalActions = getGameActionsFromLog(
      replay.hypothetical.states,
    );
    if (hypotheticalActions === undefined) {
      sendSelfPmFromServer(
        "This hypothetical has a move that cannot be copied, such as a pass of the turn without a clue.",
        tableId,
        SelfChatMessageType.Error,
      );
      return;
    }
    actions.push(...hypotheticalActions);
  }

  // Anonymize the players
  const game: GameJson = {
    playerNames: DEFAULT_PLAYER_NAMES.slice(
      0,
      currentState().metadata.playerNames.length,
    ),
    deck,
    actions,
    options: getReplayOptions(currentState().metadata.options),
    notes: [],
    ...(unchanged
      && currentState().metadata.seed !== undefined && {
        seed: currentState().metadata.seed,
      }),
  };

  const json = JSON.stringify(game);
  // A link cannot hold every game. If it cannot hold this one, we copy the JSON data instead.
  const UrlData = shrink(json);
  if (UrlData === undefined || UrlData === "") {
    navigator.clipboard
      .writeText(json)
      .then(() => {
        sendSelfPmFromServer(
          'A link cannot hold this game, so its JSON data is copied to your clipboard instead. Paste it into "Watch a Specific Replay".',
          tableId,
          SelfChatMessageType.Info,
        );
      })
      .catch((error: unknown) => {
        sendSelfPmFromServer(
          `Failed to copy the JSON data to your clipboard: ${error}`,
          tableId,
          SelfChatMessageType.Error,
        );
      });
    return;
  }

  const URL = `${SITE_URL}/shared-replay-json/${UrlData}`;
  navigator.clipboard
    .writeText(URL)
    .then(() => {
      sendSelfPmFromServer(
        "The URL for this hypothetical is copied to your clipboard.",
        tableId,
        SelfChatMessageType.Info,
      );
      sendSelfPmFromServer(
        [
          "Click ",
          {
            copy: json,
            label: "here",
          },
          " to copy the raw JSON data to your clipboard.",
        ],
        tableId,
        SelfChatMessageType.Info,
      );
    })
    .catch((error: unknown) => {
      sendSelfPmFromServer(
        `Failed to copy the URL to your clipboard: ${error}`,
        tableId,
        SelfChatMessageType.Error,
      );
      sendSelfPmFromServer(URL, tableId);
    });
}

function getGameActionsFromState(
  source: ReplayState,
  maxSegment: number,
): readonly ClientAction[] {
  let currentSegment = 0;
  const actions: ClientAction[] = [];
  for (
    let i = 0;
    i < source.actions.length && currentSegment < maxSegment;
    i++
  ) {
    const action = source.actions[i]!;
    switch (action.type) {
      case "play": {
        actions.push({
          type: "play",
          order: action.order,
        });
        currentSegment++;
        continue;
      }

      case "discard": {
        actions.push({
          type: "discard",
          order: action.order,
        });
        currentSegment++;
        continue;
      }

      case "misplay": {
        actions.push({
          type: "play",
          order: action.order,
        });
        currentSegment++;
        continue;
      }

      case "clue": {
        switch (action.clue.type) {
          case undefined: {
            throw new Error(
              "Cannot export a replay with concealed clue identities.",
            );
          }

          case "color":
          case "rank": {
            actions.push({
              type: "clue",
              receiverIndex: action.receiverIndex,
              clue: action.clue,
            });
            break;
          }
        }

        currentSegment++;
        continue;
      }

      default: {
        continue;
      }
    }
  }

  return actions;
}

/**
 * Reads the moves of a hypothetical from the log. Each move adds one state and one line to the log,
 * so the lines after those of the first state are the moves, and each move starts from the state
 * with its number. Returns undefined if a move cannot be read, such as a pass of the turn without a
 * clue, which a game cannot make.
 */
export function getGameActionsFromLog(
  states: readonly GameState[],
): readonly ClientAction[] | undefined {
  const firstState = states[0];
  const lastState = states.at(-1);
  if (firstState === undefined || lastState === undefined) {
    return [];
  }

  const actions: ClientAction[] = [];
  const moves = lastState.log.slice(firstState.log.length);
  for (const [i, logEntry] of moves.entries()) {
    const stateBefore = states[i];
    const stateAfter = states[i + 1];
    const action =
      stateBefore === undefined || stateAfter === undefined
        ? undefined
        : getActionFromLogEntry(stateBefore, stateAfter, logEntry);

    if (action === undefined) {
      return undefined;
    }
    actions.push(action);
  }

  return actions;
}

function getActionFromLogEntry(
  stateBefore: GameState,
  stateAfter: GameState,
  logEntry: LogEntry,
): ClientAction | undefined {
  // The line has the card itself. Its slot cannot find the card: a card from the bottom of the deck
  // is drawn and played in one move, so it is not in the hand before the move.
  return logEntry.type === "play" || logEntry.type === "discard"
    ? {
        type: logEntry.type,
        order: logEntry.action.order,
      }
    : getClueAction(stateBefore, stateAfter);
}

/**
 * Finds the clue that a move of a hypothetical gives, from the clue that it adds to the state. The
 * log text cannot give it: an "Odds and Evens" clue that touches several cards says "Odds", and a
 * clue in "Duck" or "Cow and Pig" does not say its value.
 */
export function getClueAction(
  stateBefore: GameState,
  stateAfter: GameState,
): ClientActionClue | undefined {
  if (stateAfter.clues.length <= stateBefore.clues.length) {
    return undefined;
  }

  const clue = stateAfter.clues.at(-1);
  if (clue === undefined) {
    return undefined;
  }

  switch (clue.type) {
    case undefined: {
      throw new Error("Cannot export a replay with concealed clue identities.");
    }

    case "color": {
      return {
        type: "clue",
        receiverIndex: clue.target,
        clue: {
          type: "color",
          color: clue.color,
        },
      };
    }

    case "rank": {
      return {
        type: "clue",
        receiverIndex: clue.target,
        clue: {
          type: "rank",
          rank: clue.rank,
        },
      };
    }
  }
}
