import Konva from "konva";
import type { ColorButton } from "./ColorButton.ts";
import type { RankButton } from "./RankButton.ts";
import type { PlayerButton } from "./controls/PlayerButton.ts";

type ClueButton = PlayerButton | ColorButton | RankButton;

/** A group of buttons, of which at most one is pressed. */
export class ButtonGroup<T extends ClueButton> extends Konva.Group {
  list: T[] = [];

  addButton(button: T): void {
    this.add(button);
    this.list.push(button);

    (button as Konva.Node).on("click tap", () => {
      // Clicking the pressed button releases it, leaving no button pressed.
      button.setPressed(!button.pressed);

      for (const clueButton of this.list) {
        if (clueButton !== button && clueButton.pressed) {
          clueButton.setPressed(false);
        }
      }

      this.fire("change", undefined);
    });
  }

  getPressed(): T | undefined {
    for (const button of this.list) {
      if (button.pressed) {
        return button;
      }
    }

    return undefined;
  }

  getPressedIndex(): number | undefined {
    for (const [i, button] of this.list.entries()) {
      if (button.pressed) {
        return i;
      }
    }

    return undefined;
  }

  clearPressed(): void {
    for (const clueButton of this.list) {
      clueButton.setPressed(false);
    }
  }

  /** This is only used for groups of "PlayerButton". */
  selectNextTarget(): void {
    const pressedIndex = this.getPressedIndex();
    const startIndex = pressedIndex === undefined ? 0 : pressedIndex + 1;

    // Find the next enabled button in the group.
    const total = this.list.length;
    let nextButton: T | undefined;

    for (let i = 0; i < total; i++) {
      const candidateIndex = (startIndex + i) % total;
      const candidateButton = this.list[candidateIndex];

      if (
        candidateButton !== undefined
        && "enabled" in candidateButton
        && candidateButton.enabled
      ) {
        nextButton = candidateButton;
        break;
      }
    }

    // Clicking the pressed button would release it.
    if (nextButton !== undefined && !nextButton.pressed) {
      nextButton.dispatchEvent(new MouseEvent("click"));
    }
  }
}
