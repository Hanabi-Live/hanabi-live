import { Fragment } from "react";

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
      className={`lobby-segmented${className === undefined ? "" : ` ${className}`}`}
      role="radiogroup"
    >
      {options.map(([option, label]) => {
        const id = `${name}-${option}`;
        return (
          <Fragment key={option}>
            <input
              checked={value === option}
              id={id}
              name={name}
              onChange={() => {
                onChange(option);
              }}
              type="radio"
              value={option}
            />
            <label htmlFor={id}>{label}</label>
          </Fragment>
        );
      })}
    </span>
  );
}
