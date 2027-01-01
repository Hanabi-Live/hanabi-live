// The rows of options on a lobby page, such as "Create Game" and "Settings".

import { tooltipRefHtml } from "@hanabi-live/client-core/tooltipRef.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import { classes } from "./classes.ts";
import { ExternalLink } from "./ExternalLink.tsx";
import type { Help } from "./help.ts";

/** The frame of a row, without the way that it lays out its description and its control. */
const ROW_FRAME_CLASS =
  "tw:m-0 tw:flex tw:min-h-[3.4em] tw:justify-between tw:border-t tw:border-solid tw:border-border tw:px-4 tw:py-2 tw:first:border-t-0";

/** A row with a description on the left and its control on the right. */
export const ROW_CLASS = `${ROW_FRAME_CLASS} tw:items-center tw:gap-6`;

/**
 * A row with a field, such as a text field, a dropdown, or a segmented choice. A narrow screen puts
 * the field below its description.
 */
export const FIELD_ROW_CLASS = `${ROW_CLASS} tw:narrow-640:flex-col tw:narrow-640:items-stretch tw:narrow-640:gap-2`;

/** A row with its field always below its description. */
export const COLUMN_ROW_CLASS = `${ROW_FRAME_CLASS} tw:flex-col tw:items-stretch tw:gap-2`;

/**
 * The width of the field of a row, such as a text field or a dropdown. Fields share one width, so
 * their edges line up.
 */
export const ROW_FIELD_WIDTH_CLASS =
  "tw:w-[20em] tw:flex-[0_0_20em] tw:narrow-640:w-full tw:narrow-640:basis-auto";

/**
 * The height of a dropdown or a text field in a row. Controls are slimmer than elsewhere, so that
 * every row is about as tall as a checkbox row.
 */
export const ROW_CONTROL_HEIGHT_CLASS = "tw:h-[2.5em]";

/** The text field of a row. */
export const ROW_TEXT_FIELD_CLASS = `${ROW_CONTROL_HEIGHT_CLASS} ${ROW_FIELD_WIDTH_CLASS}`;

/** Wrapped lines of a description line up with its text rather than its icon. */
const DESCRIPTION_CLASS =
  "tw:m-0 tw:pl-8 tw:text-[1em] tw:leading-[1.4em] tw:-indent-8";

const ICON_CLASS = "tw:mr-[0.75em] tw:indent-0 tw:text-green-text";

/** A list of rows under a heading. */
export function RowGroup({
  children,
  heading,
}: {
  /** The rows, each an `li` with one of the classes of a row, such as `ROW_CLASS`. */
  readonly children: React.ReactNode;
  readonly heading: string;
}): React.JSX.Element {
  return (
    <div className="tw:[&+&]:mt-6">
      <h3 className="tw:mx-0 tw:mt-0 tw:mb-[0.6em] tw:text-[1em] tw:text-text-label">
        {heading}
      </h3>
      <ul className="tw:m-0 tw:list-none tw:rounded-[var(--radius)] tw:border tw:border-solid tw:border-border tw:bg-surface-panel tw:p-0">
        {children}
      </ul>
    </div>
  );
}

/** The description of a row's field, with a link to the manual when it has `help`. */
export function RowLabel({
  children,
  help,
  htmlFor,
  icon,
  toggles = false,
}: {
  readonly children: React.ReactNode;
  readonly help?: Help;
  readonly htmlFor: string;

  /** The Font Awesome icon before the description, such as "fa-clock". */
  readonly icon: string;

  /** Whether a click anywhere on the row toggles its checkbox (see `CheckboxRow`). */
  readonly toggles?: boolean;
}): React.JSX.Element {
  const cursor = toggles
    ? "tw:cursor-pointer tw:after:absolute tw:after:inset-0 tw:after:content-['']"
    : "tw:cursor-default";
  const label = (
    <label
      className={`${DESCRIPTION_CLASS} ${cursor}${help === undefined ? " tw:flex-1" : ""}`}
      htmlFor={htmlFor}
    >
      <i className={`fas ${icon} fa-fw ${ICON_CLASS}`} />
      {children}
    </label>
  );
  if (help === undefined) {
    return label;
  }

  // A description followed by a link that explains it.
  return (
    <div className="tw:flex tw:flex-1 tw:items-center tw:gap-[0.6em]">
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
    <ExternalLink
      aria-label={help.label}
      href={help.href}
      ref={tooltipRefHtml(
        `<div class="tw:flex tw:flex-col tw:gap-[0.5em]">${html}</div>`,
        { tapOpens: false },
      )}
    >
      <i className="fas fa-circle-question tw:hover:text-(--link)" />
    </ExternalLink>
  );
}

/** The description of a row whose control has no label of its own, such as a segmented choice. */
export function RowText({
  children,
  icon,
  id,
}: {
  readonly children: React.ReactNode;

  /** The Font Awesome icon before the description, such as "fa-clock". */
  readonly icon: string;
  readonly id?: string;
}): React.JSX.Element {
  return (
    <span
      className={`${DESCRIPTION_CLASS} tw:flex-1 tw:cursor-default`}
      id={id}
    >
      <i className={`fas ${icon} fa-fw ${ICON_CLASS}`} />
      {children}
    </span>
  );
}

/**
 * A row with a description and a checkbox. The row lights up, and a click anywhere on it toggles
 * the box. Links in the description, and help links beside it, stay clickable on their own.
 */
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

  /** More classes for the row, such as ones that hide it or change it at a breakpoint. */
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
      className={classes(ROW_CLASS, CHECKBOX_ROW_CLASS, className)}
      style={style}
    >
      <RowLabel help={help} htmlFor={id} icon={icon} toggles>
        {children}
      </RowLabel>
      {fields}
      {/* The checkbox draws its box with a label that has no text, so give it the size of the
          box. Keep the theme's hidden checkbox from taking up room beside the box. */}
      <span className="tw:relative tw:shrink-0">
        <input
          checked={checked}
          className="tw:absolute tw:m-0"
          id={id}
          onChange={(event) => {
            onChange(event.target.checked);
          }}
          type="checkbox"
        />
        <label
          className="tw:m-0 tw:block tw:h-[1.8em] tw:w-[1.8em] tw:p-0"
          htmlFor={id}
        />
      </span>
    </li>
  );
}

/**
 * A checkbox row, whose corners follow the panel's at its ends. Its box is never disabled, so the
 * row always lights up.
 */
const CHECKBOX_ROW_CLASS =
  "tw:relative tw:first:rounded-t-[inherit] tw:last:rounded-b-[inherit] tw:[&:hover]:bg-[var(--row-hover-bg)] tw:[&_a]:relative tw:[&_a]:z-1";
