import { Fragment } from "react";
import { classes } from "./classes.ts";

/**
 * A choice's label. The background color changes at once. Chrome can crash on an animation of a
 * background color (see "AGENTS.md").
 */
const LABEL_CLASS = [
  "tw:m-0 tw:bg-surface tw:px-[1.2em] tw:text-center tw:leading-[2.4em] tw:font-normal",
  "tw:[transition:color_0.15s_ease] tw:before:hidden tw:narrow-640:flex-1",
  "tw:[label+input+&]:border-l tw:[label+input+&]:border-solid tw:[label+input+&]:border-border",
  "tw:[input:checked+&]:bg-green tw:[input:checked+&]:text-text-on-accent",
  "tw:[input:focus-visible+&]:[box-shadow:inset_0_0_0_2px_var(--focus)]",
].join(" ");

/** A choice between a few options, shown as joined buttons. */
export function Segmented<T extends string | number>({
  className,
  labelId,
  name,
  onChange,
  options,
  value,
}: {
  readonly className?: string;

  /** The ID of the element that names the choice, for screen readers. */
  readonly labelId?: string;
  readonly name: string;
  readonly onChange: (value: T) => void;
  readonly options: ReadonlyArray<readonly [T, string]>;
  readonly value: T;
}): React.JSX.Element {
  return (
    <span
      aria-labelledby={labelId}
      className={classes(
        "tw:inline-flex tw:shrink-0 tw:overflow-hidden tw:rounded-[var(--radius)] tw:border tw:border-solid tw:border-border",
        className,
      )}
      role="radiogroup"
    >
      {options.map(([option, label]) => {
        const id = `${name}-${option}`;
        return (
          <Fragment key={option}>
            <input
              checked={value === option}
              className="tw:absolute tw:m-0"
              id={id}
              name={name}
              onChange={() => {
                onChange(option);
              }}
              type="radio"
              value={option}
            />
            <label className={LABEL_CLASS} htmlFor={id}>
              {label}
            </label>
          </Fragment>
        );
      })}
    </span>
  );
}
