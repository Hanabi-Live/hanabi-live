import { CARD_W } from "@hanabi-live/client-core/cardArt/constants.ts";
import { TOOLTIP_DELAY_IN_MILLISECONDS } from "@hanabi-live/client-core/Tooltip.ts";
import type { GameTooltipName } from "@hanabi-live/client-core/tooltips.ts";
import * as tooltips from "@hanabi-live/client-core/tooltips.ts";
import type { CardOrder } from "@hanabi-live/game";
import {
  getDeckPossibilities,
  getTotalCardsInDeck,
  UNKNOWN_SUIT_NAME,
} from "@hanabi-live/game";
import Konva from "konva";
import { PipState } from "../cardPresentation.ts";
import {
  CARD_ANIMATION_LENGTH_SECONDS,
  EMPTY_DECK_COLOR,
  LEFT_MOUSE_BUTTON_HELD,
} from "../constants.ts";
import { CARD_IMAGE_UNKNOWN_CARD_RANK_NAME } from "../drawCards.ts";
import { getGameInfoTooltip } from "../gameInfoTooltip.ts";
import { getVisibleMetadata } from "../hypotheticalState.ts";
import { isOurTurn } from "../isOurTurn.ts";
import { sendMove } from "../sendMove.ts";
import * as arrows from "./arrows.ts";
import { FONT_FAMILY, STROKE_WIDTH_UNIT } from "./constants.ts";
import * as cursor from "./cursor.ts";
import { updatePip } from "./HanabiCard.ts";
import * as HanabiCardInit from "./HanabiCardInit.ts";
import * as konvaTooltips from "./konvaTooltips.ts";
import type { Pips } from "./Pips.ts";
import { globals } from "./UiGlobals.ts";

/** The size of the count of cards left in the deck, as a fraction of the deck's height. */
const NUM_LEFT_SIZE = 0.4;

/** The color of the number of cards remaining in the deck, while it is not empty. */
const NUM_LEFT_COLOR = "white";

/** The dark gray outline of the number of cards remaining in the deck. */
const NUM_LEFT_STROKE_COLOR = "#222222";

/** The width of the outline around the number of cards left, as a fraction of the stage height. */
const NUM_LEFT_STROKE_WIDTH = 3 * STROKE_WIDTH_UNIT;

/** The top of the count of cards left, as a fraction of the deck's height. */
const NUM_LEFT_Y = 0.3;

/**
 * The top of the count of cards left once the deck is empty, as a fraction of the deck's height. It
 * moves up to make room for the labels that show the turns remaining.
 */
const EMPTY_DECK_NUM_LEFT_Y = 0.15;

/**
 * How far the count of cards left moves down on an empty deck to center it between the game ID and
 * the labels that show the turns remaining, as a fraction of the deck's height.
 */
const GAME_ID_NUM_LEFT_NUDGE = 0.07;

/** The image of a card with no pips, which the deck shows with its own pips during empathy. */
const UNKNOWN_CARD_IMAGE = `card-${UNKNOWN_SUIT_NAME}-${CARD_IMAGE_UNKNOWN_CARD_RANK_NAME}`;

export class Deck extends Konva.Group {
  cardBack: Konva.Image;
  empathy = false;
  numLeft: number;
  pips: Pips;
  numLeftText: Konva.Text;
  tooltipName: GameTooltipName = "deck";
  tooltipContent = "";

  constructor(config: Konva.ContainerConfig) {
    super(config);
    this.listening(true);

    this.cardBack = new Konva.Image({
      x: 0,
      y: 0,
      width: this.width(),
      height: this.height(),
      image: globals.cardImages.get("deck-back")!,
      listening: true,
    });
    this.add(this.cardBack);
    // eslint-disable-next-line @typescript-eslint/unbound-method
    this.cardBack.on("dragend", this.dragEnd);

    // The text that shows the number of cards remaining in the deck.
    this.numLeft = getTotalCardsInDeck(globals.variant);
    this.numLeftText = new Konva.Text({
      fill: NUM_LEFT_COLOR,
      stroke: NUM_LEFT_STROKE_COLOR,
      strokeWidth: NUM_LEFT_STROKE_WIDTH * globals.stage.height(),
      align: "center",
      x: 0,
      y: NUM_LEFT_Y * this.height(),
      width: this.width(),
      height: NUM_LEFT_SIZE * this.height(),
      fontSize: NUM_LEFT_SIZE * this.height(),
      fontFamily: FONT_FAMILY,
      fontStyle: "bold",
      text: this.numLeft.toString(),
      listening: false,
    });
    this.add(this.numLeftText);

    // The pips that show which cards can still be in the deck. The pips are drawn at the size of a
    // card image, so they scale with the deck.
    this.pips = HanabiCardInit.pips(globals.variant);
    const pipsScale = this.width() / CARD_W;
    const pipsGroup = new Konva.Group({
      scale: {
        x: pipsScale,
        y: pipsScale,
      },
      listening: false,
    });
    pipsGroup.add(this.pips.suitPips, this.pips.rankPips);
    this.add(pipsGroup);

    // Right-click on the deck to highlight it with an arrow.
    this.on("click tap", (event: Konva.KonvaEventObject<MouseEvent>) => {
      arrows.click(event, "deck");
    });

    this.initDeckTooltip();
    this.initCursors();
    this.initEmpathy();
  }

  // Most of this function is copy-pasted from "LayoutChild.dragEnd()". It contains a subset of the
  // real card features in order to minimize complexity.
  dragEnd(): void {
    const draggedTo = cursor.getElementDragLocation(this);

    // Tweens the card back to the deck. This also runs when the move does not happen.
    const returnToDeck = () => {
      // The deck can be destroyed before the server answers the move.
      if (this.parent === null) {
        return;
      }

      this.to({
        // Tween
        duration: CARD_ANIMATION_LENGTH_SECONDS,
        x: 0,
        y: 0,
        // eslint-disable-next-line @typescript-eslint/unbound-method
        easing: Konva.Easings.EaseOut,
        onFinish: () => {
          globals.layers.UI.batchDraw();
        },
      });
    };

    if (draggedTo === "playArea") {
      // Card orders start at 0, so the final card order is the length of the deck - 1.
      const totalCardsInDeck = getTotalCardsInDeck(globals.variant);
      const cardOrder = (totalCardsInDeck - 1) as CardOrder;
      sendMove(
        {
          type: "play",
          order: cardOrder,
        },
        returnToDeck,
      );
    } else if (draggedTo === "discardArea" && globals.variant.hasInverted) {
      // An inverted suit needs a discard whenever a play is available.
      const totalCardsInDeck = getTotalCardsInDeck(globals.variant);
      const cardOrder = (totalCardsInDeck - 1) as CardOrder;
      sendMove(
        {
          type: "discard",
          order: cardOrder,
        },
        returnToDeck,
      );
    } else {
      // The card was dragged to an invalid location.
      returnToDeck();
    }
  }

  // The deck tooltip shows the custom options for this game, if any.
  initDeckTooltip(): void {
    // If the user hovers over the deck, show a tooltip that shows extra game options, if any. (We
    // do not use the "initKonvaTooltips()" function because we need the extra condition in the
    // "mouseover" event.)
    this.on("mouseover touchstart", function mouseOver(this: Deck) {
      // Do not do anything if we might be dragging the deck.
      if (globals.elements.deckPlayAvailableLabel!.isVisible() === true) {
        return;
      }

      this.updateDeckTooltip();
      konvaTooltips.setActiveHover(this);
      setTimeout(() => {
        konvaTooltips.show(this);
      }, TOOLTIP_DELAY_IN_MILLISECONDS);
    });
    this.on("mouseout touchend", () => {
      konvaTooltips.resetActiveHover(this);
      tooltips.close("deck");
    });

    this.updateDeckTooltip();
  }

  updateDeckTooltip(): void {
    // We store the content as a class variable so that it can be reused for the faded background
    // rectangle behind the card (so that the tooltip will work when there are 0 cards left in the
    // deck).
    this.tooltipContent = getGameInfoTooltip();
    tooltips.setContent("deck", this.tooltipContent);
  }

  // When dragging the deck, change the cursor to emulate the behavior when dragging a card. It does
  // not emulate the full cursor behavior in order to minimize complexity.
  initCursors(): void {
    this.on("mouseenter", () => {
      if (this.canDragDeck()) {
        cursor.set("hand");
      }
    });
    this.on("mouseleave", () => {
      if (this.canDragDeck()) {
        cursor.set("default");
      }
    });
    this.on("mousedown", (event: Konva.KonvaEventObject<MouseEvent>) => {
      if (this.canDragDeck() && event.evt.buttons === LEFT_MOUSE_BUTTON_HELD) {
        // Left-click is being held down.
        cursor.set("dragging");
      }
    });
    this.on("mouseup", () => {
      if (this.canDragDeck()) {
        cursor.set("hand");
      }
    });
  }

  // Click and hold the left mouse button on the deck to show which cards can still be in it.
  initEmpathy(): void {
    this.on("mousedown", (event: Konva.KonvaEventObject<MouseEvent>) => {
      if (
        event.evt.buttons !== LEFT_MOUSE_BUTTON_HELD
        || event.evt.shiftKey
        || event.evt.altKey
        || event.evt.metaKey
        || this.canDragDeck()
      ) {
        return;
      }

      // The game info tooltip would cover the pips.
      konvaTooltips.resetActiveHover(this);
      tooltips.close("deck");
      this.setEmpathy(true);
    });
    const stopEmpathy = () => {
      if (!globals.globalEmpathyEnabled) {
        this.setEmpathy(false);
      }
    };
    this.on("mouseup mouseleave", stopEmpathy);
  }

  setEmpathy(enabled: boolean): void {
    if (enabled === this.empathy) {
      return;
    }

    this.empathy = enabled;
    this.updateEmpathy();
  }

  /** Redraws the deck for the current empathy setting and game state. */
  updateEmpathy(): void {
    const showEmpathy = this.empathy && this.numLeft > 0;
    this.cardBack.image(
      globals.cardImages.get(showEmpathy ? UNKNOWN_CARD_IMAGE : "deck-back"),
    );
    this.numLeftText.visible(!showEmpathy);
    this.pips.suitPips.visible(showEmpathy);
    this.pips.rankPips.visible(showEmpathy);
    // The game info icon would cover the rank pips.
    globals.elements.gameInfoImage?.visible(!showEmpathy && this.numLeft > 0);
    globals.layers.arrow.batchDraw();

    if (showEmpathy && globals.state.visibleState !== undefined) {
      const possibilities = getDeckPossibilities(
        globals.state.visibleState.deck,
        getVisibleMetadata(globals.state),
      );
      for (const [suitIndex, pip] of this.pips.suitPipsMap) {
        const possible = possibilities.some(([s]) => s === suitIndex);
        updatePip(
          possible ? PipState.Visible : PipState.Eliminated,
          false,
          pip,
          this.pips.suitPipsXMap.get(suitIndex)!,
          this.pips.suitPipsPositiveMap.get(suitIndex),
        );
      }
      for (const [rank, pip] of this.pips.rankPipsMap) {
        const possible = possibilities.some(([, r]) => r === rank);
        updatePip(
          possible ? PipState.Visible : PipState.Eliminated,
          false,
          pip,
          this.pips.rankPipsXMap.get(rank)!,
        );
      }
    }

    globals.layers.card.batchDraw();
  }

  canDragDeck(): boolean {
    return (
      globals.variant.deckPlays
      && this.numLeft === 1
      && isOurTurn()
      // An old turn of the game can show one card in the deck when the deck is empty now.
      && (globals.state.replay.hypothetical !== undefined
        || globals.state.ongoingGame.cardsRemainingInTheDeck === 1)
    );
  }

  setCount(count: number): void {
    this.numLeft = count;
    this.numLeftText.text(count.toString());
    this.numLeftText.fill(count === 0 ? EMPTY_DECK_COLOR : NUM_LEFT_COLOR);

    // When there are no cards left in the deck, remove the card-back and show a label that
    // indicates how many turns are left before the game ends.
    this.cardBack.visible(count > 0);
    globals.elements.deckTurnsRemainingLabel1!.visible(
      count === 0 && !globals.variant.allOrNothing,
    );
    globals.elements.deckTurnsRemainingLabel2!.visible(
      count === 0 && !globals.variant.allOrNothing,
    );
    this.positionCount();

    this.updateEmpathy();
  }

  /**
   * Puts the count in its place. On an empty deck, the count is higher. If the game ID also shows
   * there, the count moves down a little, to center it between the game ID and the other labels.
   */
  positionCount(): void {
    let numLeftY = NUM_LEFT_Y;
    if (this.numLeft === 0) {
      numLeftY = EMPTY_DECK_NUM_LEFT_Y;
      if (globals.elements.gameIdLabel?.visible() === true) {
        numLeftY += GAME_ID_NUM_LEFT_NUDGE;
      }
    }
    this.numLeftText.y(numLeftY * this.height());
  }

  resetCardBack(): void {
    this.cardBack.position({
      x: 0,
      y: 0,
    });
    globals.layers.card.batchDraw();
  }
}
