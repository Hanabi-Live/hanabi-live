// We will receive WebSocket messages / commands from the server that tell us to do things. The
// client also sends these messages to itself in order to emulate actions coming from the server,
// such as for in-game replays.

import type { Connection } from "@hanabi-live/client-core/Connection.ts";
import { globals as lobbyGlobals } from "@hanabi-live/client-core/Globals.ts";
import { SoundType } from "@hanabi-live/client-core/SoundType.ts";
import { PATH } from "@hanabi-live/client-core/constants.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import * as modals from "@hanabi-live/client-core/modals.ts";
import { takeReplayHypothetical } from "@hanabi-live/client-core/replayHypothetical.ts";
import { ServerHandlers } from "@hanabi-live/client-core/serverHandlers.ts";
import { variantPlayed } from "@hanabi-live/client-core/sessionSlice.ts";
import * as sounds from "@hanabi-live/client-core/sounds.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import {
  selectTables,
  sharedReplayPath,
} from "@hanabi-live/client-core/tablesSlice.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { setBrowserAddressBarPath } from "@hanabi-live/client-core/utils.ts";
import type { ReplyData, ServerEventData } from "@hanabi-live/data";
import type { GameMetadata, Options } from "@hanabi-live/game";
import {
  addVariant,
  getCardCounts,
  getCardsPerHand,
  getEndGameLength,
  getMinEfficiency,
  getVariantByRecipe,
  isHardVariant,
  toGameAction,
} from "@hanabi-live/game";
import { parseIntSafe } from "complete-common";
import { getClassicScreen } from "./classicScreen.ts";
import * as clock from "./clock.ts";
import { CLASSIC_MAX_SUITS } from "./constants.ts";
import { setEfficiencyModifier } from "./efficiencyModifier.ts";
import { registerGameObservers } from "./gameObservers.ts";
import * as gameSession from "./gameSession.ts";
import type { Votes } from "./gameSlice.ts";
import {
  connectionsChanged,
  gameStarted,
  gameUpdated,
  votesChanged,
} from "./gameSlice.ts";
import { fromWireArrowTarget } from "./highlightArrow.ts";
import * as hypothetical from "./hypothetical.ts";
import { toHypotheticalAction } from "./hypotheticalState.ts";
import * as keyboard from "./keyboard.ts";
import { showArrow } from "./newUi/arrow.ts";
import { newUiNoteUnread } from "./newUi/newUiSlice.ts";
import { initialState } from "./reducers/initialStates/initialState.ts";
import { getNotesAction } from "./reducers/stateReducer.ts";
import { playerNamesAt } from "./reducers/stateReducerHelpers.ts";
import * as replay from "./replay.ts";
import { startReplayHypothetical } from "./replayHypothetical.ts";
import type { State } from "./types/State.ts";
import { toCardIdentity, toPlayerTuple, toSoundType } from "./wire.ts";

// Define a command handler map.
export const gameCommands = new ServerHandlers();

type GameInit = ReplyData["gameInitLoad"];
type GameState = ServerEventData["gameState"];
type HypotheticalControl = Extract<
  ServerEventData["replayAction"]["action"],
  { type: "hypothetical" }
>["control"];

/**
 * The table whose game in progress the last "gameState" message described, if any. Until the game
 * becomes a replay, the turn in the address bar is a turn of that game in progress.
 */
let inProgressTableId: number | undefined;

// ----------------
// Command handlers
// ----------------

// Updates the clocks to show how much time people are taking or how much time people have left.
gameCommands.set("clock", (data) => {
  clock.update(data);
});

/** Records which players are connected, and shows it on the classic screen. */
function setConnections(connections: readonly boolean[]) {
  store.dispatch(connectionsChanged(connections));
  getClassicScreen()?.serverUpdates.drawConnections();
}

gameCommands.set("connections", (data) => {
  setConnections(data.connections);
});

function setCardIdentities(deck: ServerEventData["gameFinished"]["deck"]) {
  store.dispatch(
    gameUpdated({
      type: "cardIdentities",
      cardIdentities: deck.map(toCardIdentity),
    }),
  );
}

gameCommands.set("gameFinished", (data) => {
  modals.closeIdleWarning();
  inProgressTableId = undefined;

  // A queued move can no longer happen. Clearing it puts a dragged card back in the hand.
  store.dispatch(
    gameUpdated({
      type: "premove",
      premove: undefined,
    }),
  );

  // The game is rebuilt as a replay below, which needs the cards that were hidden from us.
  setCardIdentities(data.deck);

  // A replay has no players to wait for.
  setConnections(
    gameSession.currentState().metadata.playerNames.map(() => true),
  );

  // Zero out the user-created efficiency modifier, if any. In a shared replay, this must be synced
  // with the shared replay leader.
  store.dispatch(
    gameUpdated({
      type: "setEfficiencyModifier",
      efficiencyModifier: 0,
    }),
  );

  // Set the browser address bar. A game that was not saved has no replay address.
  if (data.view.gameId !== undefined) {
    setBrowserAddressBarPath(`${PATH.SHARED_REPLAY}/${data.view.gameId}`);
  }

  // Begin the process of converting an ongoing game to a shared replay.
  store.dispatch(
    gameUpdated({
      type: "gameFinished",
      actions: data.events.map(toGameAction),
      view: data.view,
      sharedReplay: data.sharedReplay,
      seed: data.seed,
      finishedAt: data.finishedAt,
      leader: data.sharedReplay.owner.username,
    }),
  );
  clock.finish();

  // Now that the game is over, we may see everyone's notes.
  setNotes(data.notes);
});

// The shared replay leader's actions, which the server relays to everyone watching.
gameCommands.set("replayAction", ({ action: leaderAction }) => {
  const { shared } = gameSession.currentState().replay;
  switch (leaderAction.type) {
    case "turn": {
      // The leader already moved to the turn that the server is broadcasting.
      if (shared === undefined || shared.amLeader) {
        return;
      }

      store.dispatch(
        gameUpdated({
          type: "replaySharedSegment",
          segment: leaderAction.turn,
        }),
      );
      break;
    }

    case "arrow": {
      if (
        shared === undefined
        // The leader already drew the arrow.
        || shared.amLeader
        // If we are not currently using the shared segments, the arrow that the leader is
        // highlighting will not be applicable.
        || !shared.useSharedSegments
      ) {
        return;
      }

      const target = fromWireArrowTarget(leaderAction.target);
      getClassicScreen()?.serverUpdates.drawLeaderArrow(target);
      showArrow(target);
      break;
    }

    case "sound": {
      sounds.play(toSoundType(leaderAction.sound));
      break;
    }

    case "hypothetical": {
      onHypotheticalControl(leaderAction.control);
      break;
    }

    case "efficiency": {
      // The leader already set the efficiency modifier.
      if (shared === undefined || shared.amLeader) {
        return;
      }

      setEfficiencyModifier(leaderAction.modifier);
      break;
    }
  }
});

/** Applies the shared-replay leader's change to the hypothetical. */
function onHypotheticalControl(control: HypotheticalControl) {
  switch (control.type) {
    case "start": {
      hypothetical.resetHypotheticalShows();
      hypothetical.startSharedHypothetical();
      break;
    }

    case "end": {
      hypothetical.finishHypothetical();
      break;
    }

    case "events": {
      store.dispatch(
        gameUpdated({
          type: "hypotheticalActions",
          shared: true,
          actions: control.events.map(toHypotheticalAction),
        }),
      );
      break;
    }

    case "back": {
      if (gameSession.currentState().replay.shared?.amLeader === true) {
        hypothetical.confirmHypotheticalBack();
      }
      store.dispatch(
        gameUpdated({
          type: "hypotheticalBack",
          shared: true,
        }),
      );
      break;
    }

    case "showDrawnCards": {
      store.dispatch(
        gameUpdated({
          type: "hypotheticalShowDrawnCards",
          shared: true,
          showDrawnCards: control.show,
        }),
      );
      break;
    }

    case "show": {
      if (
        gameSession.currentState().replay.shared?.amLeader === true
        && !hypothetical.confirmHypotheticalShow()
      ) {
        return;
      }

      store.dispatch(
        gameUpdated({
          type: "hypotheticalShow",
          position: control.position,
        }),
      );
      break;
    }
  }
}

/** Whether a reply about a table still applies: the connection is current and shows its game. */
function showsTable(conn: Connection, tableId: number): boolean {
  return (
    lobbyGlobals.conn === conn
    && store.getState().session.screen === Screen.Game
    && gameSession.isOpen()
    && getJoinedTableId() === tableId
  );
}

/**
 * Asks the server for what we need to draw the game, such as the players and the variant, and for
 * the game's state ("gameStateLoad") once the screen can show it. `showNewUiInstead` replaces the
 * classic screen with the New UI, for a game that the classic screen has no room for.
 */
export function loadGameInit(
  conn: Connection,
  tableId: number,
  showNewUiInstead: () => void,
): void {
  // The New UI can show the state as soon as it knows the game, so it asks for both at once. The
  // table answers its requests in order, so the state arrives after the game's description. The
  // classic screen first loads its images and draws itself, which needs the description.
  const classic =
    lobbyGlobals.ui === undefined ? undefined : getClassicScreen();
  conn.send("gameInitLoad", { tableId }, (reply) => {
    if (!reply.ok || !showsTable(conn, tableId)) {
      return;
    }
    const metadata: GameInit = reply.data;
    // The game reads its variant from the rules that the server sends, not from the catalog.
    const variant = addVariant(metadata.variant);
    setUrl(tableId, metadata);
    initStateStore(metadata);

    if (classic !== undefined && variant.suits.length > CLASSIC_MAX_SUITS) {
      showNewUiInstead();
      keyboard.init();
      requestGameState(conn, tableId);
      return;
    }

    if (classic === undefined) {
      keyboard.init();
    } else {
      classic.uiInit(() => {
        requestGameState(conn, tableId);
      });
    }
  });
  if (classic === undefined) {
    requestGameState(conn, tableId);
  }
}

/** Asks for the actions that have taken place in the game so far. */
function requestGameState(conn: Connection, tableId: number) {
  conn.send("gameStateLoad", { tableId });
}

// Received when spectating a game in progress, when someone else changes a note that we may see.
gameCommands.set("note", (data) => {
  store.dispatch(
    gameUpdated({
      type: "receiveNote",
      order: data.order,
      note: data.note,
    }),
  );

  getClassicScreen()?.serverUpdates.drawNoteIndicator(data.order);

  // The New UI marks the note as unread until we look at it.
  if (data.note.text !== "") {
    store.dispatch(newUiNoteUnread(data.order));
  }
});

/**
 * Sets the notes that we may see: everyone's for a spectator or a replay viewer, and only our own
 * for a player of a game in progress.
 */
function setNotes(playerNotes: GameState["notes"]) {
  const state = gameSession.currentState();
  store.dispatch(gameUpdated(getNotesAction(state, playerNotes)));
  getClassicScreen()?.serverUpdates.drawAllNotes();
}

// The events of one move, such as a play, the draw after it, and the next turn. They are applied in
// the same task, so React draws the move once.
gameCommands.set("gameEvent", (data) => {
  // A turn restarts the server's idle timer.
  modals.closeIdleWarning();

  for (const event of data.events) {
    store.dispatch(gameUpdated(toGameAction(event)));
  }
});

/**
 * Received after "gameInitLoad", when the UI is drawn, and again after we reconnect. It holds
 * everything about the game that we may see.
 */
gameCommands.set("gameState", (data) => {
  const { phase } = data;
  const shared = phase.type === "replay" ? phase.sharedReplay : undefined;

  // Users can load a specific turn in a replay by using a URL hash (such as "/replay/123#5").
  // Record the hash before the game state changes, since the screen then overwrites it with the
  // turn that it shows.
  const specificTurnString =
    globalThis.location.hash === ""
      ? undefined
      : globalThis.location.hash.replace("#", "");

  // The server answers no request that we sent before this state, such as one from before a
  // reconnection.
  hypothetical.resetHypotheticalShows();

  // The game's state changes in one update, so that the screens draw the game once.
  store.dispatch(
    gameUpdated({
      type: "gameStateLoaded",
      sharedReplay:
        shared === undefined
          ? undefined
          : {
              turn: shared.turn,
              efficiencyModifier: shared.efficiencyModifier,
              restartDecliners: shared.restartDecliners,
              leader: shared.owner.username,
            },
      actions: data.events.map(toGameAction),
      cardIdentities:
        phase.type === "replay" ? phase.deck.map(toCardIdentity) : undefined,
      notes: data.notes,
      pause: phase.type === "playing" ? phase.pause : undefined,
      spectators: data.spectators,
      // We may be joining a shared replay that plays through a hypothetical line. Its actions so
      // far catch us up with everyone else.
      hypothetical:
        shared?.hypothetical === undefined
          ? undefined
          : {
              shared: true,
              showDrawnCards: shared.hypothetical.showDrawnCards,
              actions: shared.hypothetical.events.map(toHypotheticalAction),
              position: shared.hypothetical.position,
            },
    }),
  );
  getClassicScreen()?.serverUpdates.drawAllNotes();

  if (phase.type === "playing") {
    if (phase.votes !== undefined) {
      setVotes(phase.votes);
    }
    setConnections(phase.connections);
    clock.update(phase.clock);
    // We may have missed the idle warning while we were away, or the move or "keep playing" that
    // ended it.
    if (phase.idleRemainingMs === undefined) {
      modals.closeIdleWarning();
    } else {
      showIdleWarning(phase.idleRemainingMs);
    }
  }

  // In an ongoing game, the hash is only the turn that the screen last showed. Going to it after a
  // reconnection would put a player into the in-game replay on an old turn.
  if (phase.type === "playing") {
    inProgressTableId = getJoinedTableId();
    return;
  }

  // If the game ended while we were away, the hash is still the last turn that we saw of it.
  const hashIsFromGameInProgress = inProgressTableId === getJoinedTableId();
  inProgressTableId = undefined;

  // A replay link can end with the moves of a hypothetical. Its turn is then a place on the
  // hypothetical's timeline.
  const hypotheticalMoves = takeReplayHypothetical();
  if (
    hypotheticalMoves !== undefined
    && startReplayHypothetical(
      hypotheticalMoves,
      specificTurnString === undefined
        ? undefined
        : parseIntSafe(specificTurnString),
    )
  ) {
    return;
  }

  // We might need to go to a specific turn if we loaded a URL such as:
  // http://localhost/replay/123#5
  // The hash is also the turn that the screen last showed, so this runs after a reconnection or a
  // reload too. Going to a turn takes a follower of a shared replay away from the leader's turns.
  // Thus, the hash applies in a solo replay, and in a shared replay only when we lead it.
  const sharedReplay = gameSession.currentState().replay.shared;
  if (
    specificTurnString !== undefined
    && !hashIsFromGameInProgress
    && (sharedReplay === undefined || sharedReplay.amLeader)
  ) {
    replay.goTo(specificTurnString);
  }
});

gameCommands.set("idleWarning", (data) => {
  showIdleWarning(data.idleRemainingMs);
});

/** Warns that the game ends soon from inactivity. A player can keep it going. */
function showIdleWarning(remainingMs: number) {
  modals.showIdleWarning(
    remainingMs,
    gameSession.currentState().playing
      ? () => {
          lobbyGlobals.connection.send("idleReset", {
            tableId: getJoinedTableId(),
          });
        }
      : undefined,
  );
}

// Received when a player keeps an idle game going.
gameCommands.set("idleReset", () => {
  modals.closeIdleWarning();
});

gameCommands.set("pause", (data) => {
  // The server also sends this when we queue or unqueue a pause, which plays no sound.
  const paused = data.pausingPlayerIndex !== undefined;
  if (
    paused
    !== (gameSession.currentState().pause.pausingPlayerIndex !== undefined)
  ) {
    sounds.play(paused ? SoundType.GamePaused : SoundType.GameUnpaused);
  }

  store.dispatch(
    gameUpdated({
      type: "pause",
      pausingPlayerIndex: data.pausingPlayerIndex,
      queued: data.queued,
    }),
  );
});

gameCommands.set("votes", (data) => {
  setVotes(data);
});

function setVotes(votes: Votes) {
  store.dispatch(votesChanged(votes));
  getClassicScreen()?.serverUpdates.drawTerminationVotes();
}

// The table's owner leads its shared replay.
gameCommands.set("tableOwner", (data) => {
  const { shared } = gameSession.currentState().replay;
  if (shared === undefined) {
    return;
  }
  // The first leader of a shared replay takes the lead from no one.
  const hadOtherLeader = shared.leader !== "" && !shared.amLeader;

  hypothetical.resetHypotheticalShows();
  store.dispatch(
    gameUpdated({
      type: "replayLeader",
      username: data.owner.username,
    }),
  );
  if (hadOtherLeader) {
    hypothetical.shareOwnHypothetical();
  }
});

// This is used in shared replays to specify which players will not play again.
gameCommands.set("tableRestartDecliners", (data) => {
  const state = gameSession.currentState();
  if (state.replay.shared === undefined) {
    return;
  }

  store.dispatch(
    gameUpdated({
      type: "restartDeclined",
      restartDeclined: playerNamesAt(
        state.metadata.playerNames,
        data.restartDecliners,
      ),
    }),
  );
});

// This is used to update the names of the people currently spectating the game.
gameCommands.set("spectators", (data) => {
  setSpectators(data.spectators);
});

function setSpectators(spectators: GameState["spectators"]) {
  store.dispatch(
    gameUpdated({
      type: "spectators",
      spectators,
    }),
  );
}

// -----------
// Subroutines
// -----------

function setUrl(tableId: number, data: GameInit) {
  const { mode } = data;
  let path: string;
  if (mode.type === "soloReplay" || mode.type === "sharedReplay") {
    // A replay of a game that is not in the database, such as an imported game, has no address.
    if (mode.gameId === undefined) {
      return;
    }
    path =
      mode.type === "sharedReplay"
        ? sharedReplayPath(selectTables(store.getState()), tableId, mode.gameId)
        : `${PATH.REPLAY}/${mode.gameId}`;
  } else {
    path = `${PATH.GAME}/${tableId}${
      mode.type === "shadowing" ? `/shadow/${mode.ourPlayerIndex}` : ""
    }`;
  }
  const hash = /^#\d+$/u.test(globalThis.location.hash)
    ? globalThis.location.hash
    : "";
  setBrowserAddressBarPath(
    path,
    hash,
    globalThis.location.pathname === PATH.LOBBY ? "push" : "replace",
  );
}

function initStateStore(data: GameInit) {
  const variant = getVariantByRecipe(data.options.variantRecipe);

  const playerNames = toPlayerTuple(data.playerNames, "player names");
  const options: Options = {
    ...data.options,
    numPlayers: playerNames.length,
  };

  // Create the state store (using the Redux library).
  const endGameLength = getEndGameLength(options);
  const cardsPerHand = getCardsPerHand(options);
  const minEfficiency = getMinEfficiency(
    options.numPlayers,
    endGameLength,
    variant,
    cardsPerHand,
  );
  const hardVariant = isHardVariant(variant, minEfficiency);
  const metadata: GameMetadata = {
    ourUsername: store.getState().session.username,
    options,
    playerNames,
    ourPlayerIndex:
      "ourPlayerIndex" in data.mode ? data.mode.ourPlayerIndex : undefined,

    cardCounts: getCardCounts(variant, data.deckCards),
    minEfficiency,
    hardVariant,

    customDeal: data.customDeal,
    seed: data.seed,
  };
  // A reconnection can describe the game again, so release the observers of the old state first.
  const classic = getClassicScreen();
  classic?.releaseSubscriptions();
  store.dispatch(gameStarted(initialState(metadata)));
  if (data.mode.type === "playing") {
    store.dispatch(variantPlayed(data.options.variantRecipe));
  }

  // The observers that work for both screens start first, then the classic screen's views.
  registerGameObservers();
  if (lobbyGlobals.ui !== undefined) {
    classic?.observeState();
  }

  store.dispatch(
    gameUpdated({
      type: "init",
      mode: data.mode,
      startedAt: data.startedAt,
      finishedAt: data.finishedAt,
    }),
  );

  // If we happen to be joining an ongoing hypothetical, we cannot dispatch a "hypoEnter" here. We
  // must wait until the game is initialized first, because the "hypoEnter" handler requires there
  // to be a valid state.
}

// Allow TypeScript to modify the browser's "window" object:
// https://stackoverflow.com/questions/56457935/typescript-error-property-x-does-not-exist-on-type-window
declare global {
  interface Window {
    readonly state: State | undefined;
  }
}

// Make the current state available from the JavaScript console (for debugging purposes).
// eslint-disable-next-line unicorn/no-top-level-side-effects
Object.defineProperty(globalThis, "state", {
  get: () => store.getState().game.current,
});
