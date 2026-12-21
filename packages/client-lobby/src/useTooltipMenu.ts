import { Tooltip } from "@hanabi-live/client-core/Tooltip.ts";
import { useEffect, useRef, useState } from "react";

/**
 * An interactive tooltip on the element of `anchorRef`, which shows a menu. Render the menu into
 * `menu` with `createPortal`. `tooltipRef` holds the tooltip after the first render.
 */
export function useTooltipMenu(
  anchorRef: React.RefObject<HTMLElement | null>,
): {
  readonly menu: HTMLDivElement;
  readonly tooltipRef: React.RefObject<Tooltip | null>;
} {
  const [menu] = useState(() => document.createElement("div"));
  const tooltipRef = useRef<Tooltip>(null);
  useEffect(() => {
    const tooltip = new Tooltip(anchorRef.current!, {
      content: menu,
      interactive: true,
    });
    tooltipRef.current = tooltip;
    return () => {
      tooltip.destroy();
    };
  }, [anchorRef, menu]);
  return {
    menu,
    tooltipRef,
  };
}
