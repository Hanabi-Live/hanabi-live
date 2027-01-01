// An icon that copies a variant's name to the clipboard, such as for /setvariant.

import { SECOND_IN_MILLISECONDS } from "complete-common";
import { useEffect, useRef, useState } from "react";
import { closeTooltip, openTooltipOnSide, tooltipRef } from "./tooltipRef.ts";
import { copyStringToClipboard } from "./utils.ts";

/** How long the tooltip says whether the button copied the name. */
const RESULT_MILLISECONDS = SECOND_IN_MILLISECONDS;

export function CopyVariantNameButton({
  className,
  name,
}: {
  /** The look of the button, which matches the icons around it. */
  readonly className: string;
  readonly name: string;
}): React.JSX.Element {
  const ref = useRef<HTMLButtonElement>(null);

  /** What the tooltip says after a press. */
  const [result, setResult] = useState<string>();

  useEffect(() => {
    if (result === undefined) {
      return undefined;
    }
    const button = ref.current;
    if (button !== null) {
      openTooltipOnSide(button, "top");
    }
    const timeout = setTimeout(() => {
      setResult(undefined);
      if (button !== null) {
        closeTooltip(button);
      }
    }, RESULT_MILLISECONDS);
    return () => {
      clearTimeout(timeout);
    };
  }, [result]);

  return (
    <button
      aria-label="Copy the name of the variant"
      className={className}
      onClick={() => {
        copyStringToClipboard(name)
          .then(() => {
            setResult("Copied.");
          })
          .catch((error: unknown) => {
            setResult(`Failed to copy the name: ${error}`);
          });
      }}
      ref={(element) => {
        ref.current = element;
        return tooltipRef(result ?? "Copy the name of the variant.")(element);
      }}
      type="button"
    >
      <i aria-hidden className="fas fa-copy" />
    </button>
  );
}
