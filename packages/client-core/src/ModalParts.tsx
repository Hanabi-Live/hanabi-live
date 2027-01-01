// The parts that the message modals and the prompts share, so that they look alike: a column in the
// middle, an icon in a ring above the title, and the buttons.

import type { ComponentProps } from "react";
import { Children, createContext, isValidElement } from "react";

/**
 * Whether the modal is closing: it fades out and cannot be used. It must not run its functions
 * then, since another modal can be open.
 */
export const ModalClosingContext = createContext(false);

/** A modal's content: one column, in the middle. */
export const MODAL_COLUMN_CLASS_NAME =
  "tw:flex tw:flex-col tw:items-center tw:text-center";

/** The title of a modal, below its icon. */
export const MODAL_TITLE_CLASS_NAME =
  "tw:mt-[0.75em] tw:mb-[0.25em] tw:text-balance";

/** The text below a title, which is quieter than the title. */
export const MODAL_DESCRIPTION_CLASS_NAME =
  "tw:w-full tw:text-balance tw:text-game-muted";

/**
 * The row of buttons at the bottom of a modal. On a narrow screen, the buttons go in a column, as
 * wide as the modal.
 */
const MODAL_ACTIONS_CLASS_NAME =
  "tw:flex tw:cursor-default tw:list-none tw:justify-center tw:-ml-4 tw:pl-0 tw:narrow-530:ml-0 tw:narrow-530:w-full tw:narrow-530:flex-col";

/** An item of the row of buttons, with one button. */
const MODAL_ACTION_CLASS_NAME =
  "tw:pl-4 tw:align-middle tw:narrow-530:block tw:narrow-530:w-full tw:narrow-530:grow tw:narrow-530:pt-4 tw:narrow-530:pl-0 tw:narrow-530:text-center tw:narrow-530:first:pt-0 tw:narrow-530:*:m-0 tw:narrow-530:*:w-full";

/** The row of buttons at the bottom of a modal. Each child goes in its own item of the row. */
export function ModalActions({
  children,
  className = "",
}: {
  readonly children: React.ReactNode;
  readonly className?: string;
}): React.JSX.Element {
  return (
    <ul className={`${MODAL_ACTIONS_CLASS_NAME} ${className}`}>
      {Children.toArray(children).map((child) => (
        // `toArray` gives each element a key.
        <li
          className={MODAL_ACTION_CLASS_NAME}
          key={isValidElement(child) ? child.key : undefined}
        >
          {child}
        </li>
      ))}
    </ul>
  );
}

/** A text box of a modal. Its text is selected when it gets the focus, and Enter submits it. */
export function ModalInput({
  onSubmit,
  ...props
}: Omit<ComponentProps<"input">, "onFocus" | "onKeyDown" | "onSubmit"> & {
  readonly onSubmit: () => void;
}): React.JSX.Element {
  return (
    <input
      {...props}
      onFocus={(event) => {
        event.target.select();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter") {
          return;
        }

        event.preventDefault();
        onSubmit();
      }}
    />
  );
}

/** An icon in a faint ring at the top of a modal. `icon` holds its classes, such as its color. */
export function ModalIcon({
  icon,
  iconRef,
}: {
  readonly icon: string;
  readonly iconRef?: React.Ref<HTMLElement>;
}): React.JSX.Element {
  return (
    <div className="tw:flex tw:size-[5em] tw:shrink-0 tw:items-center tw:justify-center tw:rounded-full tw:ring-[0.25em] tw:ring-game-line/30">
      <i
        aria-hidden="true"
        className={`fas ${icon} tw:text-[2em]`}
        ref={iconRef}
      />
    </div>
  );
}

export function ModalButton({
  autoFocus = false,
  children,
  id,
  onClick,
  variant,
}: {
  readonly autoFocus?: boolean;
  readonly children: React.ReactNode;
  readonly id?: string;
  readonly onClick: () => void;

  /** The main action of the modal ("primary"), or a quiet one beside it ("alt"). */
  readonly variant?: "primary" | "alt";
}): React.JSX.Element {
  return (
    <button
      // A modal focuses the button that it expects.
      autoFocus={autoFocus}
      className={
        variant === undefined ? "button small" : `button small ${variant}`
      }
      id={id}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}
