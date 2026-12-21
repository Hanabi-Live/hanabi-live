import { assertDefined } from "complete-common";
import Konva from "konva";
import {
  BUTTON_DISABLED_TEXT_COLOR,
  BUTTON_TEXT_MIDDLE,
  BUTTON_TEXT_SIZE,
  FONT_FAMILY,
} from "../constants.ts";
import { drawLayer } from "../konvaHelpers.ts";
import { FitText } from "./FitText.ts";
import { PressableButton } from "./PressableButton.ts";

/** How much of the button's width and height its image fills, centered with an equal margin. */
const BUTTON_IMAGE_SCALE = 0.6;

interface ButtonConfig extends Konva.ContainerConfig {
  /** The size of the text. It is the usual size of button text when it is not given. */
  fontSize?: number;
  /** The text of the button. A button without it shows its images. */
  text?: string;
}

export class Button extends PressableButton {
  enabled = true;
  assignedTextSize = false;

  textElement: FitText | undefined = undefined;
  imageElement: Konva.Image | undefined = undefined;
  imageDisabledElement: Konva.Image | undefined = undefined;

  constructor(config: ButtonConfig, images?: readonly HTMLImageElement[]) {
    super(config);

    const w = this.width();
    const h = this.height();
    const textSize = config.fontSize ?? BUTTON_TEXT_SIZE * h;
    if (config.fontSize !== undefined) {
      this.assignedTextSize = true;
    }

    this.textElement = undefined;
    this.imageElement = undefined;
    if (config.text !== undefined) {
      this.textElement = new FitText({
        x: 0,
        y: (BUTTON_TEXT_MIDDLE - textSize / 2 / h) * h,
        width: w,
        height: BUTTON_TEXT_SIZE * h,
        fontSize: textSize,
        fontFamily: FONT_FAMILY,
        fill: "white",
        align: "center",
        text: config.text,
        listening: false,
      });
      this.add(this.textElement);
    } else if (images !== undefined && images.length > 0) {
      // The image fills the middle of the button, with an equal margin on every side.
      const imageScale = BUTTON_IMAGE_SCALE;
      const imageMargin = (1 - imageScale) / 2;
      const imageBox = {
        x: imageMargin * w,
        y: imageMargin * h,
        width: imageScale * w,
        height: imageScale * h,
      };
      this.imageElement = new Konva.Image({
        ...imageBox,
        image: images[0]!,
        listening: false,
      });
      this.add(this.imageElement);

      if (images.length >= 2) {
        this.imageDisabledElement = new Konva.Image({
          ...imageBox,
          image: images[1]!,
          visible: false,
          listening: false,
        });
        this.add(this.imageDisabledElement);
      }
    }
  }

  setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) {
      return;
    }
    this.enabled = enabled;

    if (this.textElement !== undefined) {
      this.textElement.fill(enabled ? "white" : BUTTON_DISABLED_TEXT_COLOR);
    }

    if (
      this.imageElement !== undefined
      && this.imageDisabledElement !== undefined
    ) {
      this.imageElement.visible(enabled);
      this.imageDisabledElement.visible(!enabled);
    }

    this.background.listening(enabled);

    drawLayer(this);
  }

  text(newText: string): void {
    assertDefined(
      this.textElement,
      'The "text()" method was called on a non-text Button.',
    );

    if (this.assignedTextSize) {
      this.textElement.text(newText);
    } else {
      // Resize to fit the new text if we haven't been specifically given a size.
      this.textElement.fitText(newText);
    }
  }

  fill(newFill: string): void {
    assertDefined(
      this.textElement,
      'The "fill()" method was called on a non-text Button.',
    );

    this.textElement.fill(newFill);
  }

  setImage(image: HTMLImageElement): void {
    this.imageElement?.image(image);
    this.draw();
  }
}
