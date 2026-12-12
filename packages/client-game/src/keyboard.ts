// Functions for handling all of the keyboard shortcuts.

import { globals as lobbyGlobals } from "@hanabi-live/client-core/Globals.ts";
import { SoundType } from "@hanabi-live/client-core/SoundType.ts";
import { CHAT_INPUT_ID } from "@hanabi-live/client-core/chatDraftsSlice.ts";
import { isElementShown } from "@hanabi-live/client-core/elementVisibility.ts";
import { getHotkeyLetter } from "@hanabi-live/client-core/hotkeyLetter.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import { isModalVisible, showPrompt } from "@hanabi-live/client-core/modals.ts";
import * as sounds from "@hanabi-live/client-core/sounds.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import * as tooltips from "@hanabi-live/client-core/tooltips.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { getHtmlElement } from "@hanabi-live/client-core/utils.ts";
import type { CardOrder } from "@hanabi-live/game";
import {
  getClueCost,
  getTotalCardsInDeck,
  isDiscardAllowed,
} from "@hanabi-live/game";
import { parseIntSafe } from "complete-common";
import { backToLobby } from "./backToLobby.ts";
import * as gameChat from "./chat.ts";
import { getClassicScreen } from "./classicScreen.ts";
import { confirmDiscard, confirmPlay } from "./confirmMove.ts";
import {
  canToggleDrawnCards,
  controlsHypothetical,
  movesInHypothetical,
} from "./controlsHypothetical.ts";
import { currentState, currentVariant } from "./gameSession.ts";
import { ALT_HOTKEY } from "./hotkeys.ts";
import * as hypothetical from "./hypothetical.ts";
import { swapUi } from "./main.ts";
import { isOurSeat } from "./ourSeat.ts";
import * as replay from "./replay.ts";
import { canSendMove, sendMove } from "./sendMove.ts";
import type { State } from "./types/State.ts";

type Callback = () => void;

export function init(): void {
  document.addEventListener("keydown", keydown);
  document.addEventListener("keyup", keyup);
}

export function destroy(): void {
  document.removeEventListener("keydown", keydown);
  document.removeEventListener("keyup", keyup);
}

function keydown(event: KeyboardEvent) {
  // Disable hotkeys if we are not currently in a game, if the game's state has not arrived yet, if
  // we are editing a note, or if there's a visible modal. (Not being in a game should not be
  // possible, as the handler gets unregistered upon going back to the lobby, but double-check just
  // in case.) Until the state arrives, the ongoing game is the initial state, where the first
  // player is to move, so that player would get the hotkeys for their turn.
  if (
    store.getState().session.screen !== Screen.Game
    || currentState().visibleState === undefined
    || tooltips.getEditingNote() !== undefined
    || isModalVisible()
  ) {
    return;
  }
  const state = currentState();
  const classic = getClassicScreen();

  if (event.key === "Escape") {
    // Escape = If the menu to end the game is open, close it.
    if (classic?.hotkeys.closeTerminateMenu() === true) {
      return;
    }

    // Escape = If the chat is open, close it.
    if (isElementShown(getHtmlElement("#game-chat-modal"))) {
      gameChat.hide();
      return;
    }

    // Escape = If typing in the chat panel of the New UI, stop typing. The panel is not the chat
    // window above, so without this, Escape would end the hypothetical or leave the replay.
    if (isGameChatInputFocused()) {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      return;
    }

    if (controlsHypothetical(state)) {
      // Escape = If in a hypothetical that we control, exit back to the replay. (A follower who
      // watches the leader's hypothetical leaves the replay instead.)
      hypothetical.endHypothetical();
      return;
    }

    if (state.finished) {
      // Escape = If in a replay, exit back to the lobby.
      backToLobby();
      return;
    }

    // Escape = If in an in-game replay, exit back to the game.
    replay.exit();
    return;
  }

  if (event.key === " ") {
    // Space bar. Do not activate global empathy if we are typing in the in-game chat.
    if (isGameChatInputFocused()) {
      return;
    }

    classic?.hotkeys.setGlobalEmpathy(true);
    return;
  }

  // Ctrl + Enter = Give a clue / click on the "Give Clue" button. (The redesigned game screen
  // handles the clue hotkeys itself.)
  if (
    event.ctrlKey
    && !event.shiftKey
    && !event.altKey
    && !event.metaKey
    && event.key === "Enter"
    && !store.getState().newUi.shown
    && !isGameChatInputFocused()
  ) {
    classic?.hotkeys.giveClue(); // This function has validation inside of it
    return;
  }

  // Alt hotkeys. They are off while we type in the in-game chat, because Option types accented
  // letters and symbols on macOS. Alt + C still closes the chat, unless it types a letter there.
  if (
    event.altKey
    && !event.ctrlKey
    && !event.shiftKey
    && !event.metaKey
    && (!isGameChatInputFocused()
      || event.key.toLowerCase() === ALT_HOTKEY.chat)
  ) {
    switch (getHotkeyLetter(event)) {
      // Sounds. These are used for fun in shared replays.
      case ALT_HOTKEY.clap: {
        sharedReplaySendSound("clap");
        return;
      }

      case ALT_HOTKEY.buzz: {
        sharedReplaySendSound("buzz");
        return;
      }

      case ALT_HOTKEY.holy: {
        sharedReplaySendSound("holy");
        return;
      }

      case ALT_HOTKEY.nooo: {
        sharedReplaySendSound("nooo");
        return;
      }

      // A sound test.
      case ALT_HOTKEY.soundTest: {
        sounds.play(SoundType.Us);
        return;
      }

      case ALT_HOTKEY.chat: {
        gameChat.toggle();
        return;
      }

      case ALT_HOTKEY.lobby: {
        backToLobby();
        return;
      }

      case ALT_HOTKEY.showDrawnCards: {
        if (canToggleDrawnCards(state)) {
          hypothetical.toggleRevealed();
        }
        return;
      }

      case ALT_HOTKEY.turn: {
        replay.promptTurn();
        return;
      }

      case ALT_HOTKEY.swapUi: {
        swapUi();
        return;
      }

      default: {
        break;
      }
    }
  }

  // The rest of the hotkeys should be disabled if we are typing in the in-game chat or if a
  // modifier key is pressed. Shift and Ctrl are allowed only with the left and right arrows. Shift
  // then moves by a full rotation. Ctrl changes nothing.
  const isLeftOrRight = event.key === "ArrowLeft" || event.key === "ArrowRight";
  if (
    (!isLeftOrRight && event.ctrlKey)
    || event.altKey
    || event.metaKey
    || (!isLeftOrRight && event.shiftKey)
    || isGameChatInputFocused()
  ) {
    return;
  }

  // Delete = Delete the note from the card that we are currently hovering over, if any. The New UI
  // handles Delete itself.
  if (
    event.key === "Delete"
    && !store.getState().newUi.shown
    && classic?.hotkeys.deleteHoveredNote() === true
  ) {
    return;
  }

  // Page Up = Enter a hypothetical, as the "Enter Hypothetical" button does. In an ongoing game, it
  // first goes into the in-game replay, on the current turn. (The browser would otherwise scroll
  // the page.)
  if (event.key === "PageUp") {
    event.preventDefault();
    if (state.replay.hypothetical === undefined) {
      if (!state.finished) {
        replay.enter();
      }
      hypothetical.startHypothetical(); // This function has validation inside of it
    }
    return;
  }

  // Page Down = Leave the hypothetical.
  if (event.key === "PageDown") {
    event.preventDefault();
    hypothetical.endHypothetical(); // This function has validation inside of it
    return;
  }

  // Replay hotkeys. In the leader's hypothetical in the New UI, they move along its timeline, for
  // the leader too.
  const { shared } = state.replay;
  if (
    state.replay.hypothetical === undefined
    || replay.isSpectatingHypothetical()
    || replay.stepsAlongHypothetical()
  ) {
    // The brackets count by where the keys are, to the right of P, because many keyboards need
    // AltGr to type "[" and "]".
    if (event.code === "BracketLeft") {
      replay.backRound(event.repeat);
      return;
    }
    if (event.code === "BracketRight") {
      replay.forwardRound(event.repeat);
      return;
    }

    // The keys below would otherwise also scroll the element that was clicked last, such as the
    // chat.
    switch (event.key) {
      case "ArrowLeft": {
        event.preventDefault();
        if (event.shiftKey) {
          replay.backRound(event.repeat);
        } else {
          replay.back(event.repeat);
        }
        return;
      }

      case "ArrowRight": {
        event.preventDefault();
        if (event.shiftKey) {
          replay.forwardRound(event.repeat);
        } else {
          replay.forward(event.repeat);
        }
        return;
      }

      case "ArrowUp":
      case "ArrowDown": {
        // The leader always shares their turns and their hypothetical. Our own hypothetical starts
        // from a turn of the replay, so we cannot leave the replay or share its turns under it.
        if (
          shared?.amLeader === true
          || state.replay.ownHypothetical !== undefined
        ) {
          return;
        }
        if (shared !== undefined) {
          event.preventDefault();
          replay.toggleSharedSegments();
        } else if (!state.finished) {
          event.preventDefault();
          if (state.replay.segment === undefined) {
            replay.enter();
          } else {
            replay.exit();
          }
        }
        return;
      }

      case "Home": {
        event.preventDefault();
        replay.backFull();
        return;
      }

      case "End": {
        event.preventDefault();
        replay.forwardFull();
        return;
      }

      default: {
        break;
      }
    }
  } else if (event.shiftKey) {
    return;
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    hypothetical.sendHypotheticalBack();
    return;
  }

  // Normal gameplay hotkeys
  const hotkeyFunction = getNormalGameplayHotkeyFunction(event, state);
  if (hotkeyFunction === undefined) {
    return;
  }

  event.preventDefault();
  hotkeyFunction();
}

/** The "normal" hotkeys include hotkeys for playing cards, discarding cards, and giving clues. */
function getNormalGameplayHotkeyFunction(
  event: KeyboardEvent,
  state: State,
): Callback | undefined {
  // Do nothing if we are not in a normal game situation.
  const { currentPlayerIndex } = state.ongoingGame.turn;
  const ourTurnInOngoingGame =
    state.playing
    && state.replay.segment === undefined
    && isOurSeat(currentPlayerIndex, state.metadata)
    && canSendMove();
  // The hotkeys also act on a hypothetical that we control: our own, or the shared one as leader.
  const shouldHaveKeyboardHotkeysForActions =
    ourTurnInOngoingGame || movesInHypothetical(state);
  if (!shouldHaveKeyboardHotkeysForActions) {
    return undefined;
  }

  const ongoingGameState =
    state.replay.hypothetical === undefined
      ? state.ongoingGame
      : state.replay.hypothetical.ongoing;

  const variant = currentVariant();
  const isClueAvailable = ongoingGameState.clueTokens >= getClueCost(variant);
  // The redesigned game screen handles the clue hotkeys itself, on its own clue panel.
  if (isClueAvailable && !store.getState().newUi.shown) {
    const hotkeyFunction =
      getClassicScreen()?.hotkeys.getClueHotkeyFunction(event);
    if (hotkeyFunction !== undefined) {
      return hotkeyFunction;
    }
  }

  // "a" and "d", and "+" and "-" on the number pad.
  if (
    isDiscardAllowed(ongoingGameState.clueTokens, variant)
    && (getHotkeyLetter(event) === "d" || event.code === "NumpadSubtract")
  ) {
    return discard;
  }
  if (getHotkeyLetter(event) === "a" || event.code === "NumpadAdd") {
    return play;
  }

  return undefined;
}

/** Whether the player is typing in the game's chat, as jQuery's ":focus" selector checks. */
function isGameChatInputFocused(): boolean {
  const { activeElement } = document;
  return (
    document.hasFocus()
    && activeElement !== null
    && activeElement.id === CHAT_INPUT_ID.game
  );
}

function keyup(event: KeyboardEvent) {
  if (event.key === " ") {
    // Space bar
    getClassicScreen()?.hotkeys.setGlobalEmpathy(false);
  }
}

function sharedReplaySendSound(sound: "buzz" | "clap" | "holy" | "nooo") {
  const { shared } = currentState().replay;
  if (
    // Only send sound effects in shared replays.
    shared === undefined
    // Only send sound effects for shared replay leaders.
    || !shared.amLeader
  ) {
    return;
  }

  // Send it
  lobbyGlobals.connection.send("replayAction", {
    tableId: getJoinedTableId(),
    action: {
      type: "sound",
      sound,
    },
  });
}

function play() {
  promptCardOrder("play");
}

function discard() {
  promptCardOrder("discard");
}

type PlayOrDiscard = "play" | "discard";

function promptCardOrder(actionType: PlayOrDiscard) {
  const state = currentState();
  const playerIndex =
    state.replay.hypothetical === undefined
      ? state.metadata.ourPlayerIndex
      : state.replay.hypothetical.ongoing.turn.currentPlayerIndex;

  if (playerIndex === undefined) {
    return;
  }

  const hand =
    state.replay.hypothetical === undefined
      ? state.ongoingGame.hands[playerIndex]
      : state.replay.hypothetical.ongoing.hands[playerIndex];

  if (hand === undefined) {
    return;
  }

  const maxSlotIndex = hand.length;
  const verb = actionType === "play" ? "Play" : "Discard";

  showPrompt(
    {
      type: "number",
      title: `${verb} Card`,
      description: `Enter the slot number (1 to ${maxSlotIndex}) of the card to ${verb.toLowerCase()}.`,
      current: undefined,
      label: "Card:",
      value: "1",
      min: "1",
      max: maxSlotIndex.toString(),
    },
    (response) => {
      if (response === "") {
        return;
      }
      if (/^deck$/iu.test(response)) {
        // Card orders start at 0, so the final card order is the length of the deck - 1.
        const totalCardsInDeck = getTotalCardsInDeck(currentVariant());
        const cardOrder = (totalCardsInDeck - 1) as CardOrder;
        performAction(actionType, cardOrder);
        return;
      }

      const slot = parseIntSafe(response);
      if (slot === undefined || slot < 1 || slot > maxSlotIndex) {
        return;
      }

      const cardOrder = hand[maxSlotIndex - slot];
      if (cardOrder !== undefined) {
        performAction(actionType, cardOrder);
      }
    },
  );
}

function performAction(actionType: PlayOrDiscard, order: CardOrder) {
  const cardState = currentState().visibleState?.deck[order];
  if (cardState === undefined) {
    sendAction(actionType, order);
    return;
  }

  const confirm = actionType === "play" ? confirmPlay : confirmDiscard;
  confirm(cardState, () => {
    sendAction(actionType, order);
  });
}

function sendAction(actionType: PlayOrDiscard, order: CardOrder) {
  // This shows that the move waits for the server, as a move made with the mouse does.
  sendMove({
    type: actionType,
    order,
  });
  getClassicScreen()?.arrows.hideAll();
}
