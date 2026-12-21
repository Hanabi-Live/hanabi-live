import { assertDefined, eRange } from "complete-common";
import Konva from "konva";
import { FitText } from "./controls/FitText.ts";

export class MultiFitText extends Konva.Group {
  maxLines: number;

  constructor(config: Konva.ContainerConfig, maxLines: number) {
    super(config);

    assertDefined(
      config.height,
      'The "height" property is not defined on a new MultiFitText.',
    );

    this.maxLines = maxLines;

    for (const i of eRange(this.maxLines)) {
      const height = config.height / this.maxLines;
      const newConfig = {
        ...config,
        listening: false,
        height,
        x: 0,
        y: i * height,
      };

      const childText = new FitText(newConfig);
      this.add(childText);
    }
  }

  /** Shows the last lines of `lines`, as many as fit. */
  setLines(lines: readonly string[]): void {
    const shownLines = lines.slice(-this.maxLines);
    for (const [i, child] of this.children.entries()) {
      (child as FitText).fitText(shownLines[i] ?? "");
    }
  }
}
