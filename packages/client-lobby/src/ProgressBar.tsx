import { classes } from "./classes.ts";

/** A thin rounded bar that fills to show how far a value is toward its maximum. */
export function ProgressBar({
  className,
  fillClassName,
  label,
  max,
  value,
}: {
  /** The classes of the track, such as its height. */
  readonly className: string;

  /** The classes of the fill, such as its color. */
  readonly fillClassName: string;

  /** What the bar measures, for screen readers. Leave it out when the bar's text says it. */
  readonly label?: string;
  readonly max: number;
  readonly value: number;
}): React.JSX.Element {
  return (
    <div
      {...(label !== undefined && {
        "aria-label": label,
        "aria-valuemax": max,
        "aria-valuemin": 0,
        "aria-valuenow": value,
        role: "progressbar",
      })}
      className={classes(
        "tw:overflow-hidden tw:rounded-full tw:bg-border",
        className,
      )}
    >
      <div
        className={classes("tw:h-full tw:rounded-full", fillClassName)}
        style={{ width: `${(value * 100) / max}%` }}
      />
    </div>
  );
}
