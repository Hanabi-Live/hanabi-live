import Konva from "konva";
import type * as KonvaContext from "konva/lib/Context";
import { SceneContext } from "konva/lib/Context";
import { searchFontSize } from "../fitFontSize.ts";

export class FitText extends Konva.Text {
  origFontSize: number;
  needsResize: boolean;

  constructor(config: Konva.TextConfig) {
    super(config);

    // Never listen on the text object, listen on the parent instead.
    this.listening(false);

    // Class variables
    this.origFontSize = this.fontSize();
    this.needsResize = true;

    this.sceneFunc(function sceneFunc(
      this: FitText,
      context: KonvaContext.Context,
    ) {
      if (this.needsResize) {
        this.resize();
      }
      if (context instanceof SceneContext) {
        Konva.Text.prototype._sceneFunc.call(this, context);
      }
    });
  }

  resize(): void {
    this.fontSize(
      searchFontSize(this.origFontSize, (fontSize) => this.textFits(fontSize)),
    );
    this.needsResize = false;
  }

  textFits(size: number): boolean {
    this.fontSize(size);
    return this.measureSize(this.text()).width <= this.width();
  }

  fitText(text: string): void {
    this.text(text);
    this.needsResize = true;
  }
}
