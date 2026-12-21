// The number of characters left in a text input that the server limits, such as a chat message. It
// appears inside the input when the text nears the limit, as in Discord.

import { SECOND_IN_MILLISECONDS } from "complete-common";
import { useEffect, useRef, useState } from "react";
import type { Root } from "react-dom/client";
import { Tooltip } from "./Tooltip.ts";
import { FADE_IN_CLASS, getFadeStyle, useReducedMotion } from "./fade.ts";
import { renderRoot } from "./renderRoot.tsx";

/** A limit on the text of an input, and how to count the text as the server counts it. */
export interface LengthLimit {
  readonly max: number;

  /** The characters left: negative for a text that is too long. */
  readonly left: (text: string) => number;

  /** The tooltip of the counter when the text is too long, such as "Message is too long.". */
  readonly tooLongText: string;
}

/** The counter appears for the last tenth of the limit. */
const SHOWN_FRACTION = 0.1;

/**
 * The input's right padding while the counter shows, so that the text does not run under it. Beside
 * a button, the counter is further from the edge.
 */
const INPUT_PADDING = "3rem";
const INPUT_PADDING_BESIDE_BUTTON = "6rem";

/** How long the tooltip stays open after the player tries to submit a text that is too long. */
const TOO_LONG_TOOLTIP_MILLISECONDS = 2 * SECOND_IN_MILLISECONDS;

/** The event that an input receives when the player tries to submit a text that is too long. */
const TOO_LONG_EVENT = "too-long";

/** The events after which the input's text can have changed, including by our own code. */
const TEXT_CHANGE_EVENTS = ["input", "keyup", "focus"] as const;

/**
 * The number of characters in a text as the server counts them: code points, so that most emoji
 * count as one character. (An emoji made of several code points counts as several, on the server
 * too.)
 */
export function countCharacters(text: string): number {
  // eslint-disable-next-line @typescript-eslint/no-misused-spread
  return [...text].length;
}

/**
 * Whether an input's text is too long to submit. If it is, the input's counter opens its tooltip,
 * so that the player knows why nothing happened.
 */
export function rejectTooLong(
  input: HTMLInputElement | HTMLTextAreaElement,
  text: string,
  limit: LengthLimit,
): boolean {
  if (limit.left(text) >= 0) {
    return false;
  }
  input.dispatchEvent(new Event(TOO_LONG_EVENT));
  return true;
}

/** Whether the counter shows for a number of characters left. */
function isShown(limit: LengthLimit, left: number): boolean {
  return left <= limit.max * SHOWN_FRACTION;
}

/**
 * The right padding that an input needs while its counter shows, so that the text does not run
 * under the counter. An input that passes its text to the counter applies it itself.
 */
export function getLengthCounterPadding(
  limit: LengthLimit,
  text: string,
  besideButton = false,
): string | undefined {
  return isShown(limit, limit.left(text))
    ? getInputPadding(besideButton)
    : undefined;
}

function getInputPadding(besideButton: boolean): string {
  return besideButton ? INPUT_PADDING_BESIDE_BUTTON : INPUT_PADDING;
}

/** Shows the counter of an input that is not rendered by React. */
export function mountLengthCounter(
  container: HTMLElement,
  input: HTMLInputElement | HTMLTextAreaElement,
  limit: LengthLimit,
  besideButton = false,
): Root {
  return renderRoot(
    container,
    <LengthCounter
      besideButton={besideButton}
      input={{ current: input }}
      limit={limit}
    />,
  );
}

/**
 * The number of characters left in an input. Render it in the input's positioned container. With
 * `besideButton`, it leaves room for a button at the input's right edge, such as the emoji button
 * of a chat input.
 *
 * An input whose text is in React's state passes it as `text`, and makes room for the counter
 * itself (see `getLengthCounterPadding`). Otherwise, the counter reads the input's text after each
 * change, and sets the input's padding.
 */
export function LengthCounter({
  besideButton = false,
  input,
  limit,
  text,
}: {
  readonly besideButton?: boolean;
  readonly input: React.RefObject<
    HTMLInputElement | HTMLTextAreaElement | null
  >;
  readonly limit: LengthLimit;
  readonly text?: string;
}): React.JSX.Element | null {
  const [inputLeft, setInputLeft] = useState(limit.max);
  const left = text === undefined ? inputLeft : limit.left(text);
  const ref = useRef<HTMLSpanElement>(null);
  const reducedMotion = useReducedMotion();
  const shown = isShown(limit, left);
  const tooLong = left < 0;
  const readsInput = text === undefined;

  useEffect(() => {
    if (!readsInput) {
      return undefined;
    }
    const element = input.current!;
    const controller = new AbortController();
    function update() {
      setInputLeft(limit.left(element.value));
    }
    for (const type of TEXT_CHANGE_EVENTS) {
      element.addEventListener(type, update, { signal: controller.signal });
    }
    update();
    return () => {
      controller.abort();
    };
  }, [input, limit, readsInput]);

  useEffect(() => {
    if (!readsInput || !shown) {
      return undefined;
    }
    const element = input.current!;
    element.style.paddingRight = getInputPadding(besideButton);
    return () => {
      element.style.paddingRight = "";
    };
  }, [input, readsInput, shown, besideButton]);

  // Over the limit, the counter explains itself on hover, and when the player tries to submit.
  useEffect(() => {
    if (!tooLong) {
      return undefined;
    }
    const tooltip = new Tooltip(ref.current!, {
      content: limit.tooLongText,
    });
    tooltip.openOnHover(false);
    const controller = new AbortController();
    let closeTimeout: ReturnType<typeof setTimeout> | undefined;
    input.current!.addEventListener(
      TOO_LONG_EVENT,
      () => {
        tooltip.open();
        clearTimeout(closeTimeout);
        closeTimeout = setTimeout(() => {
          tooltip.close();
        }, TOO_LONG_TOOLTIP_MILLISECONDS);
      },
      { signal: controller.signal },
    );
    return () => {
      controller.abort();
      clearTimeout(closeTimeout);
      tooltip.destroy();
    };
  }, [input, tooLong, limit]);

  if (!shown) {
    return null;
  }

  return (
    <span
      className={`tw:absolute tw:top-1/2 tw:-translate-y-1/2 tw:text-[0.875em] tw:tabular-nums ${besideButton ? "tw:right-13" : "tw:right-2"} ${tooLong ? "tw:text-error" : "tw:text-text"} ${FADE_IN_CLASS}`}
      ref={ref}
      style={getFadeStyle(reducedMotion)}
    >
      {left}
    </span>
  );
}
