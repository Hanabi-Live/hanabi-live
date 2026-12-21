import { assertDefined, eRange } from "complete-common";
import Konva from "konva";
import { FitText } from "./controls/FitText.ts";

export class MultiFitText extends Konva.Group {
  maxLines: number;
  smallHistory: string[] = [];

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

  setMultiText(text: string): void {
    // Setting the text of the children is slow, so the owner calls "refreshText" when it has added
    // every line.
    this.smallHistory = [...this.smallHistory, text].slice(-this.maxLines);
  }

  refreshText(): void {
    for (const i of eRange(this.children.length)) {
      const fitText = this.children[i] as FitText | undefined;
      if (fitText === undefined) {
        continue;
      }

      const msg = this.smallHistory[i] ?? "";
      fitText.fitText(msg);
    }
  }

  reset(): void {
    this.smallHistory = [];
    this.refreshText();
  }
}
