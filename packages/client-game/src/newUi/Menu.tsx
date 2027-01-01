/**
 * A menu that opens above or below its button. The button and the menu sit in a container with the
 * class `tw:relative`, which is as wide as the button.
 */

import {
  isReducedMotion,
  useReducedMotion,
} from "@hanabi-live/client-core/fade.ts";
import {
  FADE_LAYER_PARENT_CLASS,
  FadeLayer,
  getFadeTransition,
} from "@hanabi-live/client-core/FadeLayer.tsx";
import { getScreenScale } from "@hanabi-live/client-core/screenScale.ts";
import { useLayoutEffect, useRef, useState } from "react";
import { useCloseOnOutsideClick } from "./hooks.ts";
import { PANEL_RADIUS } from "./layoutSizes.ts";
import { CLOSE_FADE, fadeOutCopy, OPEN_FADE } from "./motion.ts";
import {
  BOTTOM_BAR_BUTTON_CLASS,
  MENU_ITEM_CLASS,
  MENU_ITEM_COLOR_CLASS,
} from "./surfaces.ts";

/**
 * The button that opens a menu. It stays pressed down while its menu is open, so that it shows
 * which button the menu belongs to.
 */
export const MENU_BUTTON_CLASS =
  "tw:aria-expanded:translate-y-(--button-press-depth) tw:aria-expanded:shadow-[0_1px_0_rgb(0_0_0/35%)]";

/**
 * The menu. Its bottom has more room, so that the lip of the last button in it does not touch the
 * edge. The gap between it and the button leaves room for its pointer.
 */
const MENU_CLASS =
  "tw:absolute tw:z-30 tw:flex tw:flex-col tw:gap-2 tw:rounded-game-panel tw:p-2 tw:pb-3 tw:shadow-lg tw:ring-1 tw:ring-game-line";

/**
 * The color of a menu and of the inside of its pointer. A paper menu is white, like the notes in
 * the card tooltips and the box to type a note in.
 */
const MENU_COLOR_CLASS = {
  panel: "tw:bg-game-panel",
  paper: "tw:bg-white",
} as const;

/** The gap between a menu and its button (`tw:mb-3` or `tw:mt-3`), in CSS pixels. */
const MENU_GAP = 12;

export const MENU_SIDE_CLASS = {
  above: "tw:bottom-full tw:mb-3",
  below: "tw:top-full tw:mt-3",
} as const;

const MENU_ALIGN_CLASS = {
  left: "tw:left-0",
  right: "tw:right-0",
  center: "tw:left-1/2 tw:-translate-x-1/2",
} as const;

/**
 * The pointer between the menu and the button, which points at the middle of the button. The 2px of
 * it nearest the menu are inside the menu.
 */
const POINTER_CLASS =
  "tw:pointer-events-none tw:absolute tw:left-1/2 tw:z-30 tw:h-3 tw:w-5 tw:-translate-x-1/2";

const POINTER_SIDE_CLASS = {
  above: "tw:bottom-full tw:mb-0.5",
  below: "tw:top-full tw:mt-0.5",
} as const;

/**
 * The outline of the pointer: a triangle under the menu. It sets no color. Give it the color of the
 * menu's outline.
 */
const POINTER_OUTLINE_CLASS = {
  above:
    "tw:absolute tw:inset-x-0 tw:bottom-0 tw:h-2.5 tw:[clip-path:polygon(0_0,100%_0,50%_100%)]",
  below:
    "tw:absolute tw:inset-x-0 tw:top-0 tw:h-2.5 tw:[clip-path:polygon(50%_0,100%_100%,0_100%)]",
} as const;

/**
 * The inside of the pointer. It sets no color. Give it the color of the menu. It is smaller than
 * the outline by the width of the outline, so that the outline goes along the pointer's sides. It
 * covers the menu's outline where they meet, so that one outline goes around both shapes. It
 * reaches into the menu, because the screen's scale can round the menu's outline to a pixel past
 * the pointer's edge.
 */
const POINTER_INSIDE_CLASS = {
  above:
    "tw:absolute tw:inset-0 tw:[clip-path:polygon(1.4px_0,calc(100%_-_1.4px)_0,calc(100%_-_1.4px)_2px,50%_calc(100%_-_1.4px),1.4px_2px)]",
  below:
    "tw:absolute tw:inset-0 tw:[clip-path:polygon(1.4px_100%,calc(100%_-_1.4px)_100%,calc(100%_-_1.4px)_calc(100%_-_2px),50%_1.4px,1.4px_calc(100%_-_2px))]",
} as const;

/**
 * How far a menu moves toward its button as it fades out, and away from it as it fades in, in CSS
 * pixels.
 */
const MENU_SLIDE = 4;

/**
 * The box that holds a menu and its pointer, as large as the container of the button. They fade
 * together in it, so that their outline stays one line where they meet (see `useMenuFade`).
 */
export const MENU_LAYER_CLASS =
  "tw:pointer-events-none tw:absolute tw:inset-0 tw:z-30 tw:*:pointer-events-auto";

/** The least space between a centered menu and the edges of the window, in CSS pixels. */
const MENU_WINDOW_MARGIN = 8;

/**
 * The least space between the middle of the pointer and the sides of the menu, in CSS pixels: the
 * radius of the menu's corners (`tw:rounded-game-panel`) and half the width of the pointer
 * (`tw:w-5`). The pointer then joins the straight part of the menu's edge, not a corner.
 */
const POINTER_SIDE_MARGIN = PANEL_RADIUS + 20 / 2;

/**
 * The top and bottom of the area in which an element shows, in the window's pixels: the window, or
 * a smaller area that scrolls, such as the hands on a phone.
 */
function getVisibleArea(element: HTMLElement): { top: number; bottom: number } {
  let top = 0;
  let bottom = globalThis.innerHeight;
  for (
    let ancestor = element.parentElement;
    ancestor !== null;
    ancestor = ancestor.parentElement
  ) {
    if (getComputedStyle(ancestor).overflowY === "visible") {
      continue;
    }

    const rect = ancestor.getBoundingClientRect();
    top = Math.max(top, rect.top);
    bottom = Math.min(bottom, rect.bottom);
  }
  return {
    top,
    bottom,
  };
}

/**
 * The side of an element that a box of a height goes on, in the window's pixels: the side that it
 * prefers if the box fits there, or else the other side if it fits there, or else the side with
 * more room, as a tooltip does (see `Tooltip.position`).
 */
export function getSideWithRoom(
  element: HTMLElement,
  preferred: "above" | "below",
  height: number,
): "above" | "below" {
  const rect = element.getBoundingClientRect();
  const area = getVisibleArea(element);
  const room = {
    above: rect.top - area.top,
    below: area.bottom - rect.bottom,
  };
  const other = preferred === "above" ? "below" : "above";
  return room[preferred] >= height
    || (room[other] < height && room[preferred] >= room[other])
    ? preferred
    : other;
}

export function Menu({
  align,
  side: preferredSide = "above",
  color = "panel",
  scrollIntoView = false,
  className,
  children,
}: {
  /**
   * The side of the button that the menu lines up with. A centered menu moves sideways to stay
   * inside the window, such as under a card at the edge of a phone's screen. Its pointer stays on
   * the button, but moves toward the middle of the menu to stay off of the menu's corners.
   */
  readonly align: "left" | "right" | "center";

  /**
   * The side of the button that the menu goes on. It goes on the other side when it does not fit in
   * the window there, such as below a card at the bottom of the screen.
   */
  readonly side?: "above" | "below";
  readonly color?: keyof typeof MENU_COLOR_CLASS;

  /**
   * Whether the menu scrolls into view when it opens. Use it for a menu in an area that scrolls,
   * such as that of a card in the hands on a phone, where the menu can open past the area's edge.
   */
  readonly scrollIntoView?: boolean;

  /** The width of the menu. */
  readonly className: string;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  // How far the menu and its pointer move sideways from the middle of the button, in CSS pixels.
  const [shift, setShift] = useState({
    menu: 0,
    pointer: 0,
  });

  // eslint-disable-next-line react-hooks/exhaustive-deps -- It measures the layout after every render, and sets the state only when it changes.
  useLayoutEffect(() => {
    const element = ref.current;
    if (align !== "center" || element === null) {
      return;
    }

    // The window's pixels, without the shift that the menu has now.
    const scale = getScreenScale();
    const rect = element.getBoundingClientRect();
    const left = rect.left - shift.menu * scale;
    const right = rect.right - shift.menu * scale;
    const margin = MENU_WINDOW_MARGIN * scale;
    let menu = 0;
    if (left < margin) {
      menu = margin - left;
    } else if (right > globalThis.innerWidth - margin) {
      menu = globalThis.innerWidth - margin - right;
    }

    const middle = (left + right) / 2;
    const pointerMargin = POINTER_SIDE_MARGIN * scale;
    const pointerMiddle = Math.min(
      Math.max(middle, left + menu + pointerMargin),
      right + menu - pointerMargin,
    );
    const next = {
      menu: menu / scale,
      pointer: (pointerMiddle - middle) / scale,
    };
    if (
      Math.abs(next.menu - shift.menu) >= 1
      || Math.abs(next.pointer - shift.pointer) >= 1
    ) {
      setShift(next);
    }
  });

  // The side is chosen when the menu opens, before the window shows it.
  const [side, setSide] = useState(preferredSide);
  useLayoutEffect(() => {
    const element = ref.current!;
    const button = layerRef.current!.parentElement!;
    const nextSide = getSideWithRoom(
      button,
      preferredSide,
      (element.offsetHeight + MENU_GAP + MENU_WINDOW_MARGIN) * getScreenScale(),
    );
    if (nextSide !== side) {
      setSide(nextSide);
    }
  }, [preferredSide, side]);

  useLayoutEffect(() => {
    if (scrollIntoView) {
      ref.current?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
    }
  }, [scrollIntoView]);

  useMenuFade(layerRef, side);

  return (
    <div className={MENU_LAYER_CLASS} ref={layerRef}>
      <div
        className={`${MENU_CLASS} ${MENU_COLOR_CLASS[color]} ${MENU_SIDE_CLASS[side]} ${MENU_ALIGN_CLASS[align]} ${className}`}
        ref={ref}
        role="menu"
        style={shift.menu === 0 ? undefined : { marginLeft: shift.menu }}
      >
        {children}
      </div>
      <MenuPointer
        insideClassName={MENU_COLOR_CLASS[color]}
        outlineClassName="tw:bg-game-line"
        shift={shift.pointer}
        side={side}
      />
    </div>
  );
}

/**
 * A menu fades in as it opens, as fast as a tooltip, and moves a little away from its button. When
 * it closes, a copy of it stays on the page and fades out the other way, so that the menu that the
 * page draws can go at once. The copy shows what the menu showed last, cannot be clicked, and is
 * hidden from screen readers. The "Reduced motion" setting leaves out both fades. A menu that moves
 * to the other side of its button while it is open, such as the note editor when it finds no room
 * below its card, does not fade again.
 */
export function useMenuFade(
  layerRef: React.RefObject<HTMLDivElement | null>,
  side: "above" | "below",
): void {
  const sideRef = useRef(side);
  useLayoutEffect(() => {
    sideRef.current = side;
  }, [side]);

  useLayoutEffect(() => {
    const layer = layerRef.current;
    if (layer === null || isReducedMotion()) {
      return undefined;
    }
    // A menu above its button moves up as it opens, and a menu below it moves down.
    function getNear() {
      const away = sideRef.current === "above" ? -MENU_SLIDE : MENU_SLIDE;
      return `translateY(${-away}px)`;
    }
    layer.animate(
      [
        {
          opacity: 0,
          transform: getNear(),
        },
        {
          opacity: 1,
          transform: "none",
        },
      ],
      OPEN_FADE,
    );

    // The menu is still on the page when the cleanup runs: React removes it after that.
    return () => {
      fadeOutCopy(
        layer,
        [
          { opacity: Number(getComputedStyle(layer).opacity) },
          {
            opacity: 0,
            transform: getNear(),
          },
        ],
        CLOSE_FADE,
      );
    };
  }, [layerRef]);
}

/**
 * The pointer between a box and the element that it belongs to, such as a menu and its button. It
 * points at the middle of the element. The box must have an outline as wide as `tw:ring-1`, and a
 * gap of `tw:mt-3` (or `tw:mb-3`) between it and the element. The pointer and the box then have one
 * outline. The element must have the class `tw:relative`.
 */
export function MenuPointer({
  side,
  outlineClassName,
  insideClassName,
  shift = 0,
}: {
  /** The side of the element that the box is on. */
  readonly side: "above" | "below";

  /** The color of the box's outline, such as `tw:bg-game-line`. It must not be translucent. */
  readonly outlineClassName: string;

  /** The color of the box, such as `tw:bg-game-panel`. */
  readonly insideClassName: string;

  /** How far the pointer moves sideways from the middle of the element, in CSS pixels. */
  readonly shift?: number;
}): React.JSX.Element {
  return (
    <div
      aria-hidden="true"
      className={`${POINTER_CLASS} ${POINTER_SIDE_CLASS[side]}`}
      style={shift === 0 ? undefined : { marginLeft: shift }}
    >
      <div className={`${POINTER_OUTLINE_CLASS[side]} ${outlineClassName}`} />
      <div className={`${POINTER_INSIDE_CLASS[side]} ${insideClassName}`} />
    </div>
  );
}

/**
 * A menu's button in the bar along the bottom that is lit while a setting of its menu is on, such
 * as a vote to end the game. Its color is two layers that fade into each other (see `FadeLayer`).
 */
export function LitMenuButton({
  open,
  lit,
  litClass,
  className = "",
  label,
  ref,
  onClick,
  children,
}: {
  readonly open: boolean;
  readonly lit: boolean;

  /** The color of the button while it is lit. */
  readonly litClass: string;
  readonly className?: string;
  readonly label?: string;
  readonly ref?: React.Ref<HTMLButtonElement>;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  return (
    <button
      aria-expanded={open}
      aria-haspopup="menu"
      aria-label={label}
      className={`${BOTTOM_BAR_BUTTON_CLASS} ${MENU_BUTTON_CLASS} ${className} tw:bg-transparent ${FADE_LAYER_PARENT_CLASS}`}
      onClick={onClick}
      ref={ref}
      type="button"
    >
      <FadeLayer
        className="tw:bg-button-translucent tw:group-hover/layer:bg-button-translucent-hover"
        reducedMotion={reducedMotion}
        shown={!lit}
      />
      <FadeLayer
        className={litClass}
        reducedMotion={reducedMotion}
        shown={lit}
      />
      {children}
      <MenuCaret open={open} />
    </button>
  );
}

/** The caret on a menu's button. It points up to open the menu and down to close it. */
export function MenuCaret({
  open,
}: {
  readonly open: boolean;
}): React.JSX.Element {
  // It turns over as fast as the menu opens and closes.
  const reducedMotion = useReducedMotion();
  return (
    <i
      aria-hidden="true"
      className="fas fa-caret-up tw:text-[12px]"
      style={{
        rotate: open ? "180deg" : "none",
        transition: reducedMotion
          ? undefined
          : getFadeTransition(open, "rotate"),
      }}
    />
  );
}

/** The title at the top of a menu, and a short muted line under it, if any. */
export function MenuHeading({
  label,
  detail,
}: {
  readonly label: string;
  readonly detail?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="tw:flex tw:flex-col tw:gap-0.5 tw:px-1 tw:pt-1">
      <span className="tw:text-[15px] tw:font-bold tw:text-game-text">
        {label}
      </span>
      {detail !== undefined && (
        <span className="tw:text-[12px] tw:text-game-muted">{detail}</span>
      )}
    </div>
  );
}

/** A choice in a menu with a bold title and a line that says more under it. */
export function MenuDetailItem({
  label,
  detail,
  colorClass = MENU_ITEM_COLOR_CLASS,
  detailColorClass = "tw:text-game-muted",
  disabled = false,
  onClick,
}: {
  readonly label: string;
  readonly detail?: React.ReactNode;

  /** The colors of the choice. By default, the usual colors of a choice in a menu. */
  readonly colorClass?: string;
  readonly detailColorClass?: string;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      className={`tw:flex tw:flex-col tw:items-start tw:gap-0.5 tw:disabled:opacity-40 ${MENU_ITEM_CLASS} ${colorClass}`}
      disabled={disabled}
      onClick={onClick}
      role="menuitem"
      type="button"
    >
      <span className="tw:text-[14px] tw:font-bold">{label}</span>
      {detail !== undefined && (
        <span
          className={`tw:text-[12px] tw:leading-[16px] tw:font-normal ${detailColorClass}`}
        >
          {detail}
        </span>
      )}
    </button>
  );
}

/**
 * Whether a menu is open, and the container of its button and the menu. A click outside the
 * container or the Escape key closes the menu.
 */
export function useMenu(): {
  readonly open: boolean;
  readonly toggle: () => void;
  readonly close: () => void;
  readonly containerRef: React.RefObject<HTMLDivElement | null>;
} {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  useCloseOnOutsideClick(open, containerRef, setOpen);
  return {
    open,
    toggle: () => {
      setOpen(!open);
    },
    close: () => {
      setOpen(false);
    },
    containerRef,
  };
}
