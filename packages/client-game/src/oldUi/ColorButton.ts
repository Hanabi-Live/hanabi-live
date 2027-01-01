import { drawPip } from "@hanabi-live/client-core/cardArt/drawPip.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { Clue, Suit, Variant } from "@hanabi-live/game";
import { isDualColor } from "@hanabi-live/game";
import Konva from "konva";
import type * as KonvaContext from "konva/lib/Context";
import { globals } from "./UiGlobals.ts";
import {
  BUTTON_CORNER_RADIUS,
  BUTTON_TEXT_MIDDLE,
  BUTTON_TEXT_SIZE,
  FONT_FAMILY,
  STROKE_WIDTH_UNIT,
} from "./constants.ts";
import { PressableButton } from "./controls/PressableButton.ts";

/** The opacity of the color swatch that fills the button. */
const COLOR_SWATCH_OPACITY = 0.9;

/** How much of the button's width and height its color fills, centered with an equal margin. */
const COLOR_SWATCH_SCALE = 0.8;

/** The scale of the suit pip drawn on the button in colorblind mode. */
const SUIT_PIP_SCALE = 0.25;

interface ColorButtonConfig extends Konva.ContainerConfig {
  clue: Clue;

  /** The color that fills the button. */
  color: string | undefined;

  /** The abbreviation of the color, shown in colorblind mode in Dual-Color variants. */
  text: string;
}

export class ColorButton extends PressableButton {
  clue: Clue;

  constructor(config: ColorButtonConfig, suit: Suit, variant: Variant) {
    super(config);

    this.clue = config.clue;

    const w = this.width();
    const h = this.height();

    // The color fills the middle of the button, with an equal margin on every side.
    const colorScale = COLOR_SWATCH_SCALE;
    const colorMargin = (1 - colorScale) / 2;
    const backgroundColor = new Konva.Rect({
      x: colorMargin * w,
      y: colorMargin * h,
      width: colorScale * w,
      height: colorScale * h,
      cornerRadius: BUTTON_CORNER_RADIUS * colorScale * h,
      fill: config.color,
      opacity: COLOR_SWATCH_OPACITY,
      listening: false,
    });
    this.add(backgroundColor);

    if (store.getState().session.settings.colorblindMode) {
      if (isDualColor(globals.variant)) {
        // For Dual-Color variants, draw the color abbreviation (as text).
        const text = new Konva.Text({
          x: 0,
          y: (BUTTON_TEXT_MIDDLE - BUTTON_TEXT_SIZE / 2) * h,
          width: w,
          height: BUTTON_TEXT_SIZE * h,
          fontSize: BUTTON_TEXT_SIZE * h,
          fontFamily: FONT_FAMILY,
          fill: "white",
          stroke: "black",
          strokeWidth: STROKE_WIDTH_UNIT * globals.stage.height(),
          align: "center",
          text: config.text,
          listening: false,
        });
        this.add(text);
      } else {
        // Draw the suit pip that corresponds to this color, centered on the button. The offset is
        // in the shape's unscaled units.
        const suitPipScale = SUIT_PIP_SCALE;
        const suitPip = new Konva.Shape({
          scale: {
            x: suitPipScale,
            y: suitPipScale,
          },
          offset: {
            x: -w / 2 / suitPipScale,
            y: -h / 2 / suitPipScale,
          },
          sceneFunc: (ctx: KonvaContext.Context) => {
            drawPip(ctx as unknown as CanvasRenderingContext2D, suit, variant);
          },
          listening: false,
        });
        this.add(suitPip);
      }
    }
  }
}
