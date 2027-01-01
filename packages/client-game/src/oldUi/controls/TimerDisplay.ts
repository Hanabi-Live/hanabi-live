import Konva from "konva";
import { WARNING_COLOR } from "../../constants.ts";
import {
  FONT_FAMILY,
  LABEL_COLOR,
  PANEL_OPACITY,
  TEXT_SHADOW,
  TIMER_WARNING_OPACITY,
} from "../constants.ts";
import { FitText } from "./FitText.ts";
import { GroupWithTooltip } from "./GroupWithTooltip.ts";

/** The background of a timer that is not flashing a warning. */
const PANEL_COLOR = "black";

/** How far down the label below the time is, as a multiple of the timer's vertical spacing. */
const LABEL_Y_SPACES = 6;

interface TimerDisplayConfig extends Konva.ContainerConfig {
  fontSize: number;

  /** The size of the label below the time. It is the size of the time when it is not given. */
  labelFontSize?: number;
  cornerRadius: number;

  /** The vertical spacing of the time and the label. */
  spaceH: number;
  label?: string;
}

export class TimerDisplay extends GroupWithTooltip {
  private readonly oval: Konva.Rect;
  private warningFlashOn = false;

  timerText: FitText;
  labelText: FitText;

  constructor(config: TimerDisplayConfig) {
    super(config);

    this.oval = new Konva.Rect({
      x: 0,
      y: 0,
      width: config.width,
      height: config.height,
      fill: PANEL_COLOR,
      cornerRadius: config.cornerRadius,
      opacity: PANEL_OPACITY,
      listening: true,
    });
    this.add(this.oval);

    this.timerText = new FitText({
      x: 0,
      y: config.spaceH,
      width: config.width,
      height: config.height,
      fontSize: config.fontSize,
      fontFamily: FONT_FAMILY,
      align: "center",
      text: "??:??",
      fill: LABEL_COLOR,
      ...TEXT_SHADOW,
      listening: false,
    });
    this.add(this.timerText);

    this.labelText = new FitText({
      x: 0,
      y: LABEL_Y_SPACES * config.spaceH,
      width: config.width,
      height: config.height,
      fontSize: config.labelFontSize ?? config.fontSize,
      fontFamily: FONT_FAMILY,
      align: "center",
      text: config.label,
      fill: LABEL_COLOR,
      ...TEXT_SHADOW,
      listening: false,
    });
    this.add(this.labelText);
  }

  private setWarningFlash(on: boolean): void {
    this.warningFlashOn = on;
    this.oval
      .fill(on ? WARNING_COLOR : PANEL_COLOR)
      .opacity(on ? TIMER_WARNING_OPACITY : PANEL_OPACITY);
  }

  setTimerText(text: string): void {
    this.timerText.fitText(text);
  }

  setLabelText(text: string): void {
    this.labelText.fitText(text);
  }

  /** Switches the background between the normal panel and the red that warns of low time. */
  toggleWarningFlash(): void {
    this.setWarningFlash(!this.warningFlashOn);
  }

  /** Restores the normal background. */
  clearWarningFlash(): void {
    this.setWarningFlash(false);
  }
}
