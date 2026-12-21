// Speedrun click functions for the HanabiCard object. "../cardClicks.ts" decides what a click does.

import { SoundType } from "@hanabi-live/client-core/SoundType.ts";
import * as sounds from "@hanabi-live/client-core/sounds.ts";
import type { Clue } from "@hanabi-live/game";
import { clueToMsgClue } from "@hanabi-live/game";
import { getSpeedrunMove } from "../cardClicks.ts";
import { RIGHT_MOUSE_BUTTON } from "../constants.ts";
import { hasLeftItsHand } from "../isOurTurn.ts";
import { sendMove } from "../sendMove.ts";
import { ColorButton } from "./ColorButton.ts";
import type { HanabiCard } from "./HanabiCard.ts";
import { RankButton } from "./RankButton.ts";
import { globals } from "./UiGlobals.ts";
import { clickRightCheckAddNote } from "./clickNotes.ts";

export function mouseDownSpeedrun(card: HanabiCard, event: MouseEvent): void {
  if (
    // Do nothing if we click on a moving card that is not in a hand. (This is likely a misclick.)
    card.layout.parent === null
    || (card.tweening && typeof card.state.location !== "number")
    // Unlike the "click()" function, we do not want to disable all clicks if the card is tweening
    // because we want to be able to click on cards as they are sliding down. However, make an
    // exception for the first card in the hand (as it is sliding in from the deck).
    || (card.tweening
      && card.layout.index === card.layout.parent.children.length - 1)
  ) {
    return;
  }

  // The in-game replay shows the cards of an old turn. A click on a card that has left its hand
  // since makes no move. A right-click still adds a note.
  const move = hasLeftItsHand(globals.state, card.state)
    ? undefined
    : getSpeedrunMove(event, card.order, {
        state: globals.state,
        variant: globals.variant,
        identities: globals.state.visibleState?.deck ?? [],
        chosenClue: getPressedClue(),
      });

  switch (move?.type) {
    case "play":
    case "discard": {
      sendMove({
        type: move.type,
        order: card.order,
      });
      break;
    }

    case "clue": {
      const msgClue = clueToMsgClue(move.clue, globals.variant);
      if (msgClue !== undefined) {
        sendMove({
          type: "clue",
          receiverIndex: move.receiverIndex,
          clue: msgClue,
        });
      }
      break;
    }

    case "refuse": {
      if (move.reason === "clueTokens") {
        rejectClueTokenAction();
      } else {
        sounds.play(SoundType.Error);
      }
      break;
    }

    case undefined: {
      if (event.button === RIGHT_MOUSE_BUTTON) {
        clickRightCheckAddNote(event, card, true);
      }
      break;
    }

    // A click that gives no clue does nothing. A speedrun click makes no other command.
    default: {
      break;
    }
  }
}

/** The clue of the clue button that the player pressed, if any. */
function getPressedClue(): Clue | undefined {
  const clueButton = globals.elements.clueTypeButtonGroup?.getPressed();
  return clueButton instanceof ColorButton || clueButton instanceof RankButton
    ? clueButton.clue
    : undefined;
}

/** Buzz and flash the clue count when the clue tokens do not allow an action. */
function rejectClueTokenAction() {
  sounds.play(SoundType.Error);
  globals.elements.cluesNumberLabelPulse!.play();
}
