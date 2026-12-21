import type Konva from "konva";
import { PipState } from "../cardPresentation.ts";
import { RankPip } from "./controls/RankPip.ts";

export interface Pips {
  suitPips: Konva.Group;
  suitPipsMap: Map<number, Konva.Shape>;
  suitPipsPositiveMap: Map<number, Konva.Shape>;
  suitPipsXMap: Map<number, Konva.Shape>;
  rankPips: Konva.Group;
  rankPipsMap: Map<number, RankPip>;
  rankPipsXMap: Map<number, Konva.Shape>;
}

export function updatePip(
  pipState: PipState,
  hasPositiveClues: boolean,
  pip: Konva.Shape | RankPip,
  x: Konva.Shape,
  pipPositive?: Konva.Shape,
): void {
  if (pipState === PipState.Hidden) {
    pip.hide();
    x.hide();
    pipPositive?.hide();
  } else {
    pip.show();
    if (hasPositiveClues && pipPositive !== undefined) {
      pip.hide();
      pipPositive.show();
    } else {
      pipPositive?.hide();
    }
    if (pipState === PipState.Eliminated) {
      x.show();
    } else {
      x.hide();
    }
  }

  if (pip instanceof RankPip) {
    if (hasPositiveClues && pipState !== PipState.Hidden) {
      pip.showPositiveClue();
    } else {
      pip.hidePositiveClue();
    }
  }
}
