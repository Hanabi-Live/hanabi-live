// In shared replays, players can enter a hypothetical, where they can make any moves to see what
// would happen. Both game screens start, play, and end hypotheticals with these functions.

import { globals } from "@hanabi-live/client-core/Globals.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { ClientRequestData } from "@hanabi-live/data";
import type {
  CardIdentity,
  CardOrder,
  MsgClue,
  PlayerIndex,
} from "@hanabi-live/game";
import { getVariantByRecipe, isCardTouchedByClue } from "@hanabi-live/game";
import { assertDefined } from "complete-common";
import { getCardIdentityToShow } from "./cardPresentation.ts";
import {
  getMovesAfterShownPlace,
  movesInHypothetical,
  showsNewestHypotheticalMove,
} from "./controlsHypothetical.ts";
import { gameUpdated } from "./gameSlice.ts";
import type {
  HypotheticalActionIntent,
  HypotheticalCard,
  HypotheticalCardView,
} from "./hypotheticalPlanning.ts";
import {
  getHypotheticalCard,
  getHypotheticalTouchedCards,
} from "./hypotheticalPlanning.ts";
import type { HypotheticalState } from "./hypotheticalState.ts";
import { getLastHypotheticalPosition } from "./hypotheticalTimeline.ts";
import type { MorphTarget } from "./morph.ts";
import { planClientHypotheticalAction } from "./planClientHypotheticalAction.ts";
import type { ClientAction } from "./types/ClientAction.ts";
import type { State } from "./types/State.ts";
import type { ActionIncludingHypothetical } from "./types/actions.ts";
import { toWireHypotheticalAction } from "./wire.ts";

function getState(): State {
  const { current } = store.getState().game;
  assertDefined(current, "The game's state does not exist yet.");
  return current;
}

type HypotheticalControl = Extract<
  ClientRequestData["replayAction"]["action"],
  { type: "hypothetical" }
>["control"];

/** Sends the leader's change to the shared hypothetical. */
function sendControl(control: HypotheticalControl, onReply?: () => void) {
  const data = {
    tableId: getJoinedTableId(),
    action: {
      type: "hypothetical",
      control,
    },
  } as const;
  if (onReply === undefined) {
    globals.connection.send("replayAction", data);
  } else {
    globals.connection.send("replayAction", data, onReply);
  }
}

/**
 * No one can start a hypothetical on a turn after the game ended, since no player has a turn there.
 */
export function isAfterGameEnd(state: State): boolean {
  return state.visibleState?.turn.currentPlayerIndex === undefined;
}

function startsSharedHypothetical(state: State): boolean {
  const { shared } = state.replay;
  return shared !== undefined && shared.amLeader && shared.useSharedSegments;
}

export function startHypothetical(): void {
  const state = getState();
  if (state.replay.hypothetical !== undefined || isAfterGameEnd(state)) {
    return;
  }

  // The leader decides what a follower sees, so a follower stops following to try out their own
  // moves. They stay on the turn that the leader shows.
  const { shared } = state.replay;
  if (shared !== undefined && !shared.amLeader && shared.useSharedSegments) {
    store.dispatch(
      gameUpdated({
        type: "replayUseSharedSegments",
        useSharedSegments: false,
      }),
    );
  }

  if (startsSharedHypothetical(state)) {
    sendControl({ type: "start" });
    startSharedHypothetical();
  } else {
    store.dispatch(
      gameUpdated({
        type: "hypotheticalStart",
        shared: false,
        showDrawnCards: false,
        actions: [],
      }),
    );
  }
}

/** The leader starts the shared hypothetical without waiting for the server. */
export function startSharedHypothetical(): void {
  const { shared } = getState().replay;
  if (shared === undefined || shared.hypothetical !== undefined) {
    return;
  }

  store.dispatch(
    gameUpdated({
      type: "hypotheticalStart",
      shared: true,
      showDrawnCards: false,
      actions: [],
    }),
  );
}

/**
 * We became the leader of the shared replay while we were in our own hypothetical, and the replay
 * has no hypothetical. A leader's hypothetical is the shared one, so ours becomes it: the others go
 * to the turn that it started on, and get its moves.
 */
export function shareOwnHypothetical(): void {
  const { shared, ownHypothetical, ownHypotheticalLog } = getState().replay;
  if (
    shared === undefined
    || ownHypothetical === undefined
    || ownHypotheticalLog === undefined
    || !shared.amLeader
    || shared.hypothetical !== undefined
  ) {
    return;
  }

  // We lead from the turn that our hypothetical started on. The observer of the shared turn sends
  // it to the server before the hypothetical starts there.
  store.dispatch(
    gameUpdated({
      type: "hypotheticalEnd",
      shared: false,
    }),
  );
  store.dispatch(
    gameUpdated({
      type: "replaySegment",
      segment: ownHypotheticalLog.segment,
    }),
  );
  store.dispatch(
    gameUpdated({
      type: "replayUseSharedSegments",
      useSharedSegments: true,
    }),
  );

  sendControl({ type: "start" });
  startSharedHypothetical();
  if (ownHypothetical.showDrawnCards) {
    sendControl({
      type: "showDrawnCards",
      show: true,
    });
  }
  if (ownHypotheticalLog.actions.length > 0) {
    sendControl({
      type: "events",
      events: ownHypotheticalLog.actions.map(toWireHypotheticalAction),
    });
  }
}

export function endHypothetical(): void {
  const { shared, ownHypothetical, hypothetical } = getState().replay;
  if (hypothetical === undefined) {
    return;
  }

  if (ownHypothetical !== undefined) {
    store.dispatch(
      gameUpdated({
        type: "hypotheticalEnd",
        shared: false,
      }),
    );
    return;
  }

  // Wait for the server to end the hypothetical, so that pending actions are processed first.
  if (shared?.amLeader === true) {
    sendControl({ type: "end" });
  }
}

/** Apply the server's end of the shared hypothetical. */
export function finishHypothetical(): void {
  if (getState().replay.shared?.hypothetical === undefined) {
    return;
  }

  store.dispatch(
    gameUpdated({
      type: "hypotheticalEnd",
      shared: true,
    }),
  );
}

/** Makes a move in the hypothetical. Returns false if the move cannot be made there. */
export function sendHypotheticalAction(hypoAction: ClientAction): boolean {
  return (
    movesInHypothetical(getState()) && planAndSendHypotheticalAction(hypoAction)
  );
}

/** A card as the player sees it, which decides what a hypothetical move does with it. */
function getCardView(
  state: State,
  order: CardOrder,
): HypotheticalCardView | undefined {
  const cardState = state.visibleState?.deck[order];
  const morphedIdentity = state.replay.hypothetical?.morphedIdentities[order];
  const cardIdentity = morphedIdentity ?? state.cardIdentities[order];
  const note = state.notes.ourNotes[order];
  if (
    cardState === undefined
    || cardIdentity === undefined
    || note === undefined
  ) {
    return undefined;
  }

  const { suitIndex, rank } = getCardIdentityToShow({
    cardIdentity,
    state: cardState,
    note,
    empathy: false,
    morphedIdentity,
    isStackBase: false,
    finished: state.finished,
  });
  return {
    state: cardState,
    isStackBase: false,
    visibleSuitIndex: suitIndex,
    visibleRank: rank,
  };
}

/**
 * The morphs that we sent for the shared hypothetical and that the server has not sent back. The
 * shared hypothetical changes only when the server sends a change back. But a card of unknown
 * identity is moved right after the player chooses what it is, so the move must see that morph. The
 * morphs count only while the hypothetical is the same as when we sent them.
 */
let sentMorphs:
  | {
      readonly hypothetical: HypotheticalState;
      readonly identities: Map<CardOrder, CardIdentity>;
    }
  | undefined;

/** The state with the morphs that are on their way to the server (see `sentMorphs`). */
function withSentMorphs(state: State): State {
  const { hypothetical } = state.replay;
  if (hypothetical === undefined || sentMorphs?.hypothetical !== hypothetical) {
    return state;
  }

  const morphedIdentities = [...hypothetical.morphedIdentities];
  for (const [order, identity] of sentMorphs.identities) {
    morphedIdentities[order] = identity;
  }
  return {
    ...state,
    replay: {
      ...state.replay,
      hypothetical: {
        ...hypothetical,
        morphedIdentities,
      },
    },
  };
}

/**
 * The cards of a player's hand that a clue would touch in the hypothetical, as a clue of the
 * hypothetical touches them (see `getHypotheticalTouchedCards`). Returns undefined when there is no
 * hypothetical. A clue that cannot be planned touches no card.
 */
export function getHypotheticalClueTouches(
  shownState: State,
  receiverIndex: PlayerIndex,
  clue: MsgClue,
  isTouched: typeof isCardTouchedByClue = isCardTouchedByClue,
): readonly CardOrder[] | undefined {
  const state = withSentMorphs(shownState);
  const { hypothetical } = state.replay;
  if (hypothetical === undefined) {
    return undefined;
  }

  const hand = state.visibleState?.hands[receiverIndex];
  if (hand === undefined) {
    return [];
  }

  const cards: HypotheticalCard[] = [];
  for (const order of hand) {
    const view = getCardView(state, order);
    const identity = state.cardIdentities[order];
    const note = state.notes.ourNotes[order];
    if (view === undefined || identity === undefined || note === undefined) {
      return [];
    }
    cards.push(
      getHypotheticalCard({
        ...view,
        identity,
        morphedIdentity: hypothetical.morphedIdentities[order],
        note,
        playing: state.playing,
      }),
    );
  }
  return getHypotheticalTouchedCards(
    cards,
    clue,
    getVariantByRecipe(state.metadata.options.variantRecipe),
    isTouched,
  );
}

/**
 * The shared hypothetical as it was when we sent our last move for it, until the server answers.
 * The shared hypothetical changes only when the server sends a move back, so a second move before
 * that would start from the same state: a fast double click would give the same clue twice.
 */
let sentMoveFrom: HypotheticalState | undefined;

function planAndSendHypotheticalAction(
  intent: HypotheticalActionIntent,
): boolean {
  const state = withSentMorphs(getState());
  const { shared, ownHypothetical, hypothetical } = state.replay;
  assertDefined(hypothetical, "There is no hypothetical.");
  if (
    ownHypothetical === undefined
    && sentMoveFrom !== undefined
    && sentMoveFrom === shared?.hypothetical
  ) {
    return false;
  }
  const gameState = hypothetical.ongoing;
  let orders: readonly CardOrder[] = [];
  if (gameState.turn.currentPlayerIndex !== undefined) {
    switch (intent.type) {
      case "play":
      case "discard": {
        orders = [intent.order];
        break;
      }

      case "clue": {
        orders = gameState.hands[intent.receiverIndex] ?? [];
        break;
      }
    }
  }

  const cardViews: HypotheticalCardView[] = [];
  for (const order of orders) {
    const view = getCardView(state, order);
    if (view !== undefined) {
      cardViews.push(view);
    }
  }

  const actions = planClientHypotheticalAction(intent, {
    gameState,
    metadata: state.metadata,
    variant: getVariantByRecipe(state.metadata.options.variantRecipe),
    cardIdentities: state.cardIdentities,
    morphedIdentities: hypothetical.morphedIdentities,
    showDrawnCards: hypothetical.showDrawnCards,
    startingPlayerIndex: hypothetical.startingPlayerIndex,
    notes: state.notes.ourNotes,
    playing: state.playing,
    cardViews,
  });
  if (actions === undefined || actions.length === 0) {
    return false;
  }

  if (ownHypothetical === undefined) {
    // The answer also comes when the move is refused or cannot be sent, which does not change the
    // hypothetical.
    const from = shared?.hypothetical;
    sentMoveFrom = from;
    sendHypotheticalActionsToServer(actions, () => {
      if (sentMoveFrom === from) {
        sentMoveFrom = undefined;
      }
    });
  } else {
    sendHypotheticalActionsToServer(actions);
  }
  return true;
}

/**
 * The Backs that the leader sent, which the server has not sent back yet. Until it does, the shared
 * hypothetical still has the moves that they undo.
 */
let unconfirmedBacks = 0;

function sendBack() {
  unconfirmedBacks++;
  sendControl({ type: "back" });
}

/** Counts a Back that the server sent back. */
export function confirmHypotheticalBack(): void {
  unconfirmedBacks = Math.max(unconfirmedBacks - 1, 0);
}

/**
 * Undoes the moves of the hypothetical after the place that we show, so that a change there goes on
 * from that place.
 */
function undoMovesAfterShownPlace() {
  const state = getState();
  const moves = getMovesAfterShownPlace(state) ?? 0;
  if (state.replay.ownHypothetical !== undefined) {
    for (let i = 0; i < moves; i++) {
      store.dispatch(
        gameUpdated({
          type: "hypotheticalBack",
          shared: false,
        }),
      );
    }
    return;
  }

  for (let i = unconfirmedBacks; i < moves; i++) {
    sendBack();
  }
}

/**
 * Applies the actions of one move, or one changed card, in one message or store update. At an
 * earlier place of the hypothetical, the moves after it are undone first.
 */
function sendHypotheticalActionsToServer(
  hypoActions: readonly ActionIncludingHypothetical[],
  onReply?: () => void,
) {
  undoMovesAfterShownPlace();
  if (getState().replay.ownHypothetical === undefined) {
    sendControl(
      {
        type: "events",
        events: hypoActions.map(toWireHypotheticalAction),
      },
      onReply,
    );
  } else {
    store.dispatch(
      gameUpdated({
        type: "hypotheticalActions",
        shared: false,
        actions: hypoActions,
      }),
    );
  }
}

export function sendHypotheticalBack(): void {
  const state = getState();
  const { shared, ownHypothetical, hypothetical } = state.replay;
  if (
    hypothetical === undefined
    || hypothetical.states.length <= 1
    || !showsNewestHypotheticalMove(state)
  ) {
    return;
  }

  if (ownHypothetical !== undefined) {
    store.dispatch(
      gameUpdated({
        type: "hypotheticalBack",
        shared: false,
      }),
    );
  } else if (shared?.amLeader === true) {
    sendBack();
  }
}

/**
 * The places that the leader showed, which the server has not sent back yet. The leader shows a
 * place at once, but the server can apply one of their moves before it: the move shows the newest
 * move to everyone, and then the place applies to it.
 */
let unconfirmedShows = 0;

/**
 * The leader shows a place on the timeline of the shared hypothetical to everyone who follows them
 * (see "hypotheticalTimeline.ts"). The place of its newest move is sent as no place, because the
 * leader can make moves only there.
 */
export function showHypotheticalPosition(position: number): void {
  const hypothetical = getState().replay.shared?.hypothetical;
  if (hypothetical === undefined) {
    return;
  }

  const shown =
    position >= getLastHypotheticalPosition(hypothetical)
      ? undefined
      : position;
  store.dispatch(
    gameUpdated({
      type: "hypotheticalShow",
      position: shown,
    }),
  );
  unconfirmedShows++;
  sendControl({
    type: "show",
    position: shown,
  });
}

/**
 * Whether the leader shows a place that the server sent back. The leader already shows the places
 * that they sent, so they show only the last one, which is where the server and the followers are.
 */
export function confirmHypotheticalShow(): boolean {
  unconfirmedShows = Math.max(unconfirmedShows - 1, 0);
  return unconfirmedShows === 0;
}

/** A new hypothetical or a new leader has no places or Backs waiting for the server. */
export function resetHypotheticalShows(): void {
  unconfirmedShows = 0;
  unconfirmedBacks = 0;
}

export function toggleRevealed(): void {
  const state = getState();
  const { shared, ownHypothetical, hypothetical } = state.replay;
  if (hypothetical === undefined || !movesInHypothetical(state)) {
    return;
  }

  undoMovesAfterShownPlace();
  if (ownHypothetical !== undefined) {
    store.dispatch(
      gameUpdated({
        type: "hypotheticalShowDrawnCards",
        shared: false,
        showDrawnCards: !hypothetical.showDrawnCards,
      }),
    );
  } else if (shared?.amLeader === true) {
    sendControl({
      type: "showDrawnCards",
      show: !hypothetical.showDrawnCards,
    });
  }
}

/** Changes a card into another card in the hypothetical, or back into its own identity. */
export function morphCard(
  order: CardOrder,
  identity: CardIdentity | "original",
): void {
  const state = getState();
  if (!movesInHypothetical(state)) {
    return;
  }

  const { ownHypothetical, hypothetical } = state.replay;
  if (
    identity !== "original"
    && hypothetical !== undefined
    && ownHypothetical === undefined
  ) {
    if (sentMorphs?.hypothetical !== hypothetical) {
      sentMorphs = {
        hypothetical,
        identities: new Map(),
      };
    }
    sentMorphs.identities.set(order, identity);
  }

  sendHypotheticalActionsToServer([
    identity === "original"
      ? {
          type: "unmorph",
          order,
        }
      : {
          type: "morph",
          order,
          identity: {
            suitIndex: identity.suitIndex,
            rank: identity.rank,
          },
        },
  ]);
}

/** A card in a hand, as the morph dialog starts with it. */
export function getMorphTarget(
  state: State,
  order: CardOrder,
): MorphTarget | undefined {
  const cardState = state.visibleState?.deck[order];
  const note = state.notes.ourNotes[order];
  if (cardState === undefined || note === undefined) {
    return undefined;
  }

  const { identity } = getHypotheticalCard({
    state: cardState,
    identity: state.cardIdentities[order] ?? {
      suitIndex: undefined,
      rank: undefined,
    },
    morphedIdentity: state.replay.hypothetical?.morphedIdentities[order],
    note,
    playing: state.playing,
    isStackBase: false,
    visibleSuitIndex: undefined,
    visibleRank: undefined,
  });
  return {
    order,
    identity,
    possibilities: cardState.possibleCardsForEmpathy,
  };
}
