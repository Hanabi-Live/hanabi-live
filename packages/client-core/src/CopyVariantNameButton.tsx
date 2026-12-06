// An icon that copies a variant's name to the clipboard, such as for /setvariant.

import { SECOND_IN_MILLISECONDS } from "complete-common";
import { useEffect, useRef, useState } from "react";
import { closeTooltip, openTooltipOnSide, tooltipRef } from "./tooltipRef.ts";
import { copyStringToClipboard } from "./utils.ts";

/** How long the tooltip says that the button copied the name. */
const COPIED_MILLISECONDS = SECOND_IN_MILLISECONDS;

export function CopyVariantNameButton({
  className,
  name,
}: {
  /** The look of the button, which matches the icons around it. */
  readonly className: string;
  readonly name: string;
}): React.JSX.Element {
  const ref = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return undefined;
    }
    const button = ref.current;
    if (button !== null) {
      openTooltipOnSide(button, "top");
    }
    const timeout = setTimeout(() => {
      setCopied(false);
      if (button !== null) {
        closeTooltip(button);
      }
    }, COPIED_MILLISECONDS);
    return () => {
      clearTimeout(timeout);
    };
  }, [copied]);

  return (
    <button
      aria-label="Copy the name of the variant"
      className={className}
      onClick={() => {
        copyStringToClipboard(name);
        setCopied(true);
      }}
      ref={(element) => {
        ref.current = element;
        return tooltipRef(copied ? "Copied." : "Copy the name of the variant.")(
          element,
        );
      }}
      type="button"
    >
      <i aria-hidden className="fas fa-copy" />
    </button>
  );
}
