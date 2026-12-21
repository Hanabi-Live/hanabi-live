import { store } from "@hanabi-live/client-core/store.ts";
import { assertDefined } from "complete-common";
import Konva from "konva";
import type { HitCanvas, SceneCanvas } from "konva/lib/Canvas";
import { CARD_ANIMATION_LENGTH_SECONDS } from "../constants.ts";
import { degreesToRadians } from "../motion.ts";
import type { HanabiCard } from "./HanabiCard.ts";
import { animate } from "./konvaHelpers.ts";
import type { LayoutChild } from "./LayoutChild.ts";
import { startMisplayAnimation } from "./misplayAnimation.ts";
import { globals } from "./UiGlobals.ts";

/** The largest gap between adjacent cards in a hand, as a fraction of the total card width. */
const MAX_CARD_SPACING = 0.04;

/** The largest gap between adjacent cards in Keldon mode, as a fraction of the total card width. */
const MAX_CARD_SPACING_KELDON = 0.025;

/** Represents a player's hand (or a discard pile). It is composed of `LayoutChild` objects. */
export class CardLayout extends Konva.Group {
  private readonly align: string;
  private readonly reverse: boolean;
  origRotation: number;
  empathy: boolean;

  constructor(config: Konva.ContainerConfig) {
    super(config);

    // Class variables.
    // eslint-disable-next-line @typescript-eslint/strict-boolean-expressions, @typescript-eslint/prefer-nullish-coalescing
    this.align = (config["align"] || "left") as string;
    // eslint-disable-next-line @typescript-eslint/strict-boolean-expressions, @typescript-eslint/prefer-nullish-coalescing
    this.reverse = (config["reverse"] || false) as boolean;
    this.origRotation = config.rotation ?? 0;
    this.empathy = false;

    assertDefined(config.width, "A width was not defined for a CardLayout.");
    assertDefined(config.height, "A height was not defined for a CardLayout.");
  }

  /** The children of the layout, which are all cards. */
  getLayoutChildren(): readonly LayoutChild[] {
    return this.children as unknown as readonly LayoutChild[];
  }

  getCards(): readonly HanabiCard[] {
    return this.getLayoutChildren().map((layoutChild) => layoutChild.card);
  }

  // The card has a relative position relating to its location (such as a player's hand or the play
  // stacks). Use the absolute position so that we can tween it from one location to another without
  // having to worry about the relative position.
  addChild(child: LayoutChild): void {
    const pos = child.getAbsolutePosition();
    this.add(child);
    child.setAbsolutePosition(pos);
    if (this.empathy) {
      child.card.setEmpathy(true);
    }
    this.doLayout();
  }

  override _setChildrenIndices(): void {
    Konva.Group.prototype._setChildrenIndices.call(this);
    this.doLayout();
  }

  // A held card must be drawn above the other cards in the hand. It cannot be moved to the top of
  // the children, because the order of the children is the order of the cards in the hand. Thus,
  // draw it last instead. (Hit detection uses this method too, so the held card also gets clicks.)
  override _drawChildNodes(
    drawMethod: "drawScene" | "drawHit",
    canvas: SceneCanvas,
    top?: Konva.Node,
  ): void {
    const children = this.getLayoutChildren();
    const held = children.filter((layoutChild) => layoutChild.card.dragging);
    const resting = children.filter(
      (layoutChild) => !held.includes(layoutChild),
    );
    for (const layoutChild of [...resting, ...held]) {
      if (drawMethod === "drawScene") {
        layoutChild.drawScene(canvas, top);
      } else {
        // Konva declares a scene canvas here, but it passes a hit canvas for hit detection.
        layoutChild.drawHit(canvas as unknown as HitCanvas, top);
      }
    }
  }

  doLayout(): void {
    const handWidth = this.width();
    const handHeight = this.height();
    const layoutChildren = this.getLayoutChildren();
    const numCards = layoutChildren.length;

    let uw = 0;
    for (const layoutChild of layoutChildren) {
      if (layoutChild.height() <= 0) {
        continue;
      }

      const scale = handHeight / layoutChild.height();
      uw += scale * layoutChild.width();
    }

    let spacingBetweenCards = 0;
    if (numCards > 1) {
      spacingBetweenCards = (handWidth - uw) / (numCards - 1);
    }
    const maxSpacingBetweenCards =
      (store.getState().session.settings.keldonMode
        ? MAX_CARD_SPACING_KELDON
        : MAX_CARD_SPACING) * uw;
    if (spacingBetweenCards > maxSpacingBetweenCards) {
      spacingBetweenCards = maxSpacingBetweenCards;
    }
    uw += spacingBetweenCards * (numCards - 1);

    let x = 0;
    if (this.align === "center" && uw < handWidth) {
      x = (handWidth - uw) / 2;
    }
    if (this.reverse) {
      x = handWidth - x;
    }

    for (const layoutChild of layoutChildren) {
      // Ensure this card is not hidden at the bottom of a play stack.
      layoutChild.show();

      if (layoutChild.height() <= 0) {
        continue;
      }

      const scale = handHeight / layoutChild.height();
      const newX = x - (this.reverse ? scale * layoutChild.width() : 0);
      if (globals.animateFast) {
        layoutChild.doMisplayAnimation = false;
      }

      layoutChild.stopTweens();

      // Animate the card going:
      // - from the deck to a player's hand (or vice versa)
      // - or leaving the hand to the discard pile (or vice versa)

      // Also, animate the rest of the cards sliding over.
      layoutChild.card.startedTweening(newX, scale);
      layoutChild.card.setRaiseAndShadowOffset();

      if (layoutChild.doMisplayAnimation) {
        // If this card was just misplayed, do a special animation.
        layoutChild.doMisplayAnimation = false;
        layoutChild.misplayAnimation = startMisplayAnimation(
          layoutChild,
          {
            x: newX,
            y: 0,
            scale,
          },
          () => {
            layoutChild.misplayAnimation = undefined;
            layoutChild.card.finishedTweening();
            layoutChild.checkSetDraggable();
          },
        );
      } else {
        animate(
          layoutChild,
          {
            duration: CARD_ANIMATION_LENGTH_SECONDS,
            x: newX,
            y: 0,
            scale,
            rotation: 0,
            opacity: 1,
            // eslint-disable-next-line @typescript-eslint/unbound-method
            easing: Konva.Easings.EaseOut,
            onFinish: () => {
              layoutChild.card.finishedTweening();
              layoutChild.checkSetDraggable();
            },
          },
          true,
        );
      }

      x +=
        (scale * layoutChild.width() + spacingBetweenCards)
        * (this.reverse ? -1 : 1);
    }
  }

  checkSetDraggableAll(): void {
    for (const layoutChild of this.getLayoutChildren()) {
      layoutChild.checkSetDraggable();
    }
  }

  getAbsoluteCenterPos(): { x: number; y: number } {
    const pos = this.getAbsolutePosition(); // The top-left-hand corner

    const w = this.width();
    const h = this.height();

    // The rotation comes from Konva in clockwise degrees but we need to convert it to
    // counter-clockwise radians.
    const rot = degreesToRadians(-this.origRotation);

    pos.x += (w / 2) * Math.cos(rot);
    pos.y -= (w / 2) * Math.sin(rot);
    pos.x += (h / 2) * Math.sin(rot); // sin(x) = cos(x - (PI / 2))
    pos.y -= (h / 2) * -Math.cos(rot); // -cos(x) = sin(x - (PI / 2))

    return pos;
  }

  setEmpathy(enabled: boolean): void {
    if (enabled === this.empathy) {
      // No change
      return;
    }

    this.empathy = enabled;
    for (const card of this.getCards()) {
      card.setEmpathy(enabled);
    }
  }
}
