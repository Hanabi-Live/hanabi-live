import type Konva from "konva";
import { Button } from "./Button.ts";

/** The x positions that the "Enter Hypothetical" button moves between. */
interface Positions {
  left: number;
  center: number;
  right: number;
}

export class EnterHypoButton extends Button {
  private readonly positions: Positions;

  constructor(config: Konva.ContainerConfig, positions: Positions) {
    super(config);
    this.positions = positions;
  }

  setLeft(): void {
    this.x(this.positions.left);
  }

  setCenter(): void {
    this.x(this.positions.center);
  }

  setRight(): void {
    this.x(this.positions.right);
  }
}
