import * as sounds from "@hanabi-live/client-core/sounds.ts";
import { SoundType } from "@hanabi-live/client-core/SoundType.ts";
import type { PlayerIndex } from "@hanabi-live/game";
import { isDiscardAllowed } from "@hanabi-live/game";
import Konva from "konva";
import { confirmDiscard, confirmPlay } from "../confirmMove.ts";
import { hasLeftItsHand } from "../isOurTurn.ts";
import * as morph from "../morph.ts";
import { sendMove } from "../sendMove.ts";
import type { CardLayout } from "./CardLayout.ts";
import * as cursor from "./cursor.ts";
import type { HanabiCard } from "./HanabiCard.ts";
import type { MisplayAnimation } from "./misplayAnimation.ts";
import type { PlayStack } from "./PlayStack.ts";
import { draggablePlayerIndex } from "./reactive/views/draggableView.ts";
import type { StackCompleteAnimation } from "./stackCompleteAnimation.ts";
import { globals } from "./UiGlobals.ts";

/** Parent of a `HanabiCard`. It has a `CardLayout` or `PlayStack` parent. */
export class LayoutChild extends Konva.Group {
  private readonly _card: HanabiCard;

  tween: Konva.Tween | undefined = undefined;
  doMisplayAnimation = false;
  misplayAnimation: MisplayAnimation | undefined = undefined;
  stackCompleteAnimation: StackCompleteAnimation | undefined = undefined;
  blank = false;

  constructor(child: HanabiCard, config?: Konva.ContainerConfig) {
    super(config);
    this.listening(true);
    this._card = child;
    this.addCard(child);
  }

  private addCard(child: HanabiCard) {
    this.add(child);
    this.width(child.width());
    this.height(child.height());

    const change = (event: unknown) => {
      const changeEvent = event as { oldVal: number; newVal: number };
      if (changeEvent.oldVal === changeEvent.newVal) {
        return;
      }
      this.width(changeEvent.newVal);
      if (this.parent !== null) {
        (this.parent as unknown as CardLayout | PlayStack).doLayout();
      }
    };

    child.on("widthChange", change);
    child.on("heightChange", change);
  }

  get card(): HanabiCard {
    return this._card;
  }

  stopAnimations(): void {
    if (this.misplayAnimation !== undefined) {
      this.misplayAnimation.stop();
      this.misplayAnimation = undefined;
    }
    if (this.stackCompleteAnimation === undefined) {
      return;
    }

    this.stackCompleteAnimation.stop();
    this.stackCompleteAnimation = undefined;
  }

  // Note that this method cannot be named "setDraggable()", since that would overlap with the Konva
  // function.
  checkSetDraggable(): void {
    if (globals.state.visibleState === undefined) {
      return;
    }

    if (this.shouldBeDraggable(draggablePlayerIndex(globals.state))) {
      this.draggable(true);
      // This method runs repeatedly, so replace the handler instead of adding another copy of it.
      this.off("dragend");
      // eslint-disable-next-line @typescript-eslint/unbound-method
      this.on("dragend", this.dragEnd);
    } else {
      this.draggable(false);
      this.off("dragend");
    }

    // Konva warns when asked for the pointer position before the pointer has entered the stage.
    const { stage } = globals;
    const pointer =
      stage.getPointersPositions().length > 0
        ? stage.getPointerPosition()
        : null;
    if (pointer === null) {
      return;
    }
    const shape = globals.stage.getIntersection(pointer);
    if (shape !== null && this.card.isAncestorOf(shape)) {
      this.card.setCursor();
    }
  }

  shouldBeDraggable(draggableIndex: PlayerIndex | undefined): boolean {
    return (
      draggableIndex !== undefined
      && this.card.state.location === draggableIndex
      // The in-game replay shows the hand of an old turn. A card that has left the hand since
      // cannot be played or discarded.
      && !hasLeftItsHand(globals.state, this.card.state)
      // A morphed card with an unknown identity cannot be played or discarded.
      && !this.blank
      // Cards should not be draggable while they are playing an animation. (This function will be
      // called again upon the completion of the animation.)
      && !this.card.tweening
    );
  }

  dragEnd(): void {
    // Konva also ends a drag when it destroys the card, such as when the player leaves the game. It
    // removes the card from its layout first, so there is no hand to return to and no move to make.
    if (this.parent === null) {
      return;
    }

    // Mouse events will not normally fire when the card is released from being dragged.
    this.card.dispatchEvent(new MouseEvent("mouseup"));
    this.card.dispatchEvent(new MouseEvent("mouseleave"));

    this.draggable(false);

    // We have to unregister the handler or else it will send multiple actions for one drag.
    this.off("dragend");

    const ongoingGameState =
      globals.state.replay.hypothetical === undefined
        ? globals.state.ongoingGame
        : globals.state.replay.hypothetical.ongoing;

    let draggedTo = cursor.getElementDragLocation(this);
    if (
      draggedTo === "discardArea"
      && !isDiscardAllowed(ongoingGameState.clueTokens, globals.variant)
    ) {
      sounds.play(SoundType.Error);
      globals.elements.cluesNumberLabelPulse?.play();
      draggedTo = undefined;
    }
    if (
      globals.state.replay.hypothetical !== undefined
      && (draggedTo === "playArea" || draggedTo === "discardArea")
    ) {
      const knownCard = this.checkHypoUnknown(draggedTo);
      if (!knownCard) {
        // Morph modal is shown. Do not complete the drag action. It will be taken care of after the
        // user input.
        return;
      }
    }
    this.continueDragAction(draggedTo);
  }

  checkHypoUnknown(draggedTo: "playArea" | "discardArea"): boolean {
    const { suitIndex, rank } = this.card.getHypotheticalCard().identity;
    if (suitIndex !== undefined && rank !== undefined) {
      return true; // Known card
    }

    morph.askForMorph(this.card.morphTarget(), globals.variant, (changed) => {
      this.continueDragAction(changed ? draggedTo : undefined);
    });
    return false; // Unknown card
  }

  continueDragAction(draggedTo: "playArea" | "discardArea" | undefined): void {
    const returnToHand = () => {
      // The card can be destroyed while the morph or move confirmation modal is open, or before the
      // server answers the move.
      if (this.parent !== null) {
        (this.parent as unknown as CardLayout | PlayStack).doLayout();
      }
    };

    // The in-game replay shows a past turn, but the move is made on the turn that is played now.
    const actionState =
      globals.state.replay.hypothetical === undefined
        ? globals.state.ongoingGame
        : globals.state.replay.hypothetical.ongoing;
    const cardState = actionState.deck[this.card.order] ?? this.card.state;

    switch (draggedTo) {
      case undefined: {
        // The card was dragged to an invalid location; tween it back to the hand.
        returnToHand();
        break;
      }

      case "playArea": {
        // Before we play a card, ensure that it is actually playable to prevent silly mistakes from
        // players. (But this is disabled in hypotheticals and certain variants.)
        confirmPlay(
          cardState,
          () => {
            sendMove(
              {
                type: "play",
                order: this.card.order,
              },
              returnToHand,
            );
          },
          returnToHand,
        );
        break;
      }

      case "discardArea": {
        // Before we discard a card, ensure that it is not known to be critical.
        confirmDiscard(
          cardState,
          () => {
            sendMove(
              {
                type: "discard",
                order: this.card.order,
              },
              returnToHand,
            );
          },
          returnToHand,
        );
        break;
      }
    }
  }
}
