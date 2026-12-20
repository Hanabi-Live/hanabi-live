// The rows of options on a lobby page, such as "Create Game" and "Settings". The rules of
// `.lobby-group` and `.lobby-row` in the stylesheets draw them.

import { tooltipRefHtml } from "@hanabi-live/client-core/tooltipRef.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import type { Help } from "./help.ts";

/** A list of rows under a heading. */
export function RowGroup({
  children,
  heading,
}: {
  /** The rows, each an `li` with the class `lobby-row`. */
  readonly children: React.ReactNode;
  readonly heading: string;
}): React.JSX.Element {
  return (
    <div className="lobby-group">
      <h3>{heading}</h3>
      <ul className="lobby-rows">{children}</ul>
    </div>
  );
}

/** The description of a row's field, with a link to the manual when it has `help`. */
export function RowLabel({
  children,
  help,
  htmlFor,
  icon,
}: {
  readonly children: React.ReactNode;
  readonly help?: Help;
  readonly htmlFor: string;
  /** The Font Awesome icon before the description, such as "fa-clock". */
  readonly icon: string;
}): React.JSX.Element {
  const label = (
    <label htmlFor={htmlFor}>
      <i className={`fas ${icon} fa-fw`} />
      {children}
    </label>
  );
  if (help === undefined) {
    return label;
  }

  return (
    <div className="lobby-row-label">
      {label}
      <HelpLink help={help} />
    </div>
  );
}

/**
 * A link to the manual beside a description. Its tooltip shows what the manual says. A tap on a
 * touch screen opens the manual.
 */
function HelpLink({ help }: { readonly help: Help }) {
  const html = help.paragraphs
    .map((paragraph) => `<p class="tw:m-0">${escapeHtml(paragraph)}</p>`)
    .join("");
  return (
    <a
      aria-label={help.label}
      href={help.href}
      ref={tooltipRefHtml(
        `<div class="tw:flex tw:flex-col tw:gap-[0.5em]">${html}</div>`,
        { tapOpens: false },
      )}
      rel="noopener noreferrer"
      target="_blank"
    >
      <i className="fas fa-circle-question tw:hover:text-(--link)" />
    </a>
  );
}

/** A row with a description and a checkbox. */
export function CheckboxRow({
  checked,
  children,
  className,
  fields,
  help,
  icon,
  id,
  onChange,
  style,
}: {
  readonly checked: boolean;
  /** The description. */
  readonly children: React.ReactNode;
  /** More classes for the row. */
  readonly className?: string;
  /** What shows between the description and the box. */
  readonly fields?: React.ReactNode;
  readonly help?: Help;
  readonly icon: string;
  readonly id: string;
  readonly onChange: (checked: boolean) => void;
  readonly style?: React.CSSProperties;
}): React.JSX.Element {
  return (
    <li
      className={
        className === undefined ? "lobby-row" : `lobby-row ${className}`
      }
      style={style}
    >
      <RowLabel help={help} htmlFor={id} icon={icon}>
        {children}
      </RowLabel>
      {fields}
      <span className="lobby-row-checkbox">
        <input
          checked={checked}
          id={id}
          onChange={(event) => {
            onChange(event.target.checked);
          }}
          type="checkbox"
        />
        <label htmlFor={id} />
      </span>
    </li>
  );
}
