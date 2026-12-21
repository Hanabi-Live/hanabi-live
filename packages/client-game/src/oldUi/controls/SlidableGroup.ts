import Konva from "konva";

/** A group that slides between two x positions. It starts at the center position. */
export class SlidableGroup extends Konva.Group {
  private readonly leftX: number;
  private readonly centerX: number;

  constructor(config: Konva.ContainerConfig, leftX: number, centerX: number) {
    super({
      ...config,
      x: centerX,
    });
    this.leftX = leftX;
    this.centerX = centerX;
  }

  setLeft(): void {
    this.x(this.leftX);
  }

  setCenter(): void {
    this.x(this.centerX);
  }
}
