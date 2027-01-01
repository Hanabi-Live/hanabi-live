// Where the box to type a note in goes beside its card, and where its "Set to" button goes.

import type { TooltipSide } from "@hanabi-live/client-core/Tooltip.ts";
import type { RefObject } from "react";
import { useEffect, useLayoutEffect, useState } from "react";
import { getSideWithRoom } from "./Menu.tsx";
import { isHandCardBubbleBelow } from "./PossibleCardsBubble.tsx";
import { useWindowSize } from "./hooks.ts";
import type { NoteRow } from "./noteRows.ts";

/** The width of the box to type a note in, in CSS pixels. */
export const NOTE_EDITOR_WIDTH = 260;

/** The least space between the box to type a note in and the edge of the window, in CSS pixels. */
const NOTE_EDITOR_WINDOW_MARGIN = 8;

/**
 * The gap between the box to type a note in and its card (`tw:mt-3` or `tw:mb-3`), in CSS pixels.
 */
const NOTE_EDITOR_GAP = 12;

/**
 * Where the "Set to" button goes: in a tab out of the left or the right side of the box to type a
 * note in, or inside the box.
 */
export type TurnButtonSide = "left" | "right" | "inside";

interface NoteBoxPosition {
  readonly side: "above" | "below";

  /** How far the box moves sideways to stay in the window, in CSS pixels. */
  readonly shift: number;
  readonly windowSize: ReturnType<typeof useWindowSize>;

  /** How many times what scrolls around the box changed size. */
  readonly layoutChanges: number;
}

/**
 * The side of a card that its note goes on. A card in a hand shows it on the same side as its
 * bubble of possible cards, so that the viewer looks in one place for what they know about the
 * card. Other cards have no bubble, so their notes go on the top, as other tooltips do.
 */
export function getNoteSide(anchor: HTMLElement): TooltipSide {
  return anchor.closest("[data-hand]") !== null && isHandCardBubbleBelow(anchor)
    ? "bottom"
    : "top";
}

/** The closest element around an element that scrolls up and down, such as the hands on a phone. */
function getScrollArea(element: HTMLElement): HTMLElement | undefined {
  for (
    let ancestor = element.parentElement;
    ancestor !== null;
    ancestor = ancestor.parentElement
  ) {
    const { overflowY } = getComputedStyle(ancestor);
    if (overflowY === "auto" || overflowY === "scroll") {
      return ancestor;
    }
  }
  return undefined;
}

/** Keeps the box to type a note in beside its card and in the window. */
export function useNoteBoxPosition(
  layerRef: RefObject<HTMLDivElement | null>,
  boxRef: RefObject<HTMLDivElement | null>,
): NoteBoxPosition {
  // The box is centered on its card, but moves sideways to stay in the window, such as for a play
  // stack at the edge of the screen. It moves again when the window changes size.
  const windowSize = useWindowSize();
  const [shift, setShift] = useState(0);
  const [side, setSide] = useState<"above" | "below">("above");

  // The box also moves when what scrolls around it changes size, which can happen a frame after the
  // window changes size, such as when the hands on a phone fit themselves to the new width.
  const [layoutChanges, setLayoutChanges] = useState(0);
  useEffect(() => {
    const scrollArea = getScrollArea(boxRef.current!);
    if (scrollArea === undefined) {
      return undefined;
    }

    const observer = new ResizeObserver(() => {
      setLayoutChanges((count) => count + 1);
    });
    observer.observe(scrollArea);
    for (const child of scrollArea.children) {
      observer.observe(child);
    }
    return () => {
      observer.disconnect();
    };
  }, [windowSize, boxRef]);

  useLayoutEffect(() => {
    const box = boxRef.current!;
    const card = layerRef.current!.parentElement!;
    // The card can be out of view, such as in the hands that scroll on a phone after the window
    // becomes smaller. It scrolls into view first, so that the box goes on the side with room.
    card.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
    const rect = box.getBoundingClientRect();
    // The screen's scale comes from the box itself. The scale that "screenScale.ts" keeps is set
    // after this runs when the window changes size.
    const scale = rect.width / NOTE_EDITOR_WIDTH;

    // The box goes on the side of the note's tooltip if it fits there.
    const nextSide = getSideWithRoom(
      card,
      getNoteSide(card) === "top" ? "above" : "below",
      rect.height + (NOTE_EDITOR_GAP + NOTE_EDITOR_WINDOW_MARGIN) * scale,
    );
    // The box is still on the old side, so it does not move or scroll until it renders on the new
    // side. Otherwise, when neither side has room, the scroll to the box on the old side gives the
    // old side more room, and the box goes back and forth between the sides forever.
    if (nextSide !== side) {
      setSide(nextSide);
      return;
    }

    // Where the box is without its shift, in the window's pixels.
    const left = rect.left - shift * scale;
    const right = rect.right - shift * scale;
    const tooFarLeft = NOTE_EDITOR_WINDOW_MARGIN - left;
    const tooFarRight = right - (windowSize.width - NOTE_EDITOR_WINDOW_MARGIN);
    let next = 0;
    if (tooFarLeft > 0) {
      next = tooFarLeft / scale;
    } else if (tooFarRight > 0) {
      next = -tooFarRight / scale;
    }
    if (Math.abs(next - shift) >= 1) {
      setShift(next);
    }

    // The box can still reach past the area, such as when the area is short.
    box.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  }, [windowSize, shift, side, layoutChanges, boxRef, layerRef]);

  return {
    side,
    shift,
    windowSize,
    layoutChanges,
  };
}

interface TurnButtonPlace {
  readonly top: number;
  readonly side: TurnButtonSide;
}

/**
 * Measures where the "Set to" button goes, beside the turn field that has the focus. It is
 * `undefined` while the button does not show, or is not measured yet.
 */
export function useTurnButtonPlace({
  showTurnButton,
  turnFieldIndex,
  rows,
  turnInputRefs,
  turnTabRef,
  boxRef,
  position: { shift, windowSize, layoutChanges },
}: {
  readonly showTurnButton: boolean;
  readonly turnFieldIndex: number | undefined;
  readonly rows: readonly NoteRow[];
  readonly turnInputRefs: RefObject<Array<HTMLInputElement | null>>;
  readonly turnTabRef: RefObject<HTMLDivElement | null>;
  readonly boxRef: RefObject<HTMLDivElement | null>;
  readonly position: NoteBoxPosition;
}): TurnButtonPlace | undefined {
  const [turnButtonPlace, setTurnButtonPlace] = useState<TurnButtonPlace>();

  // The button goes in a tab out of the left side of the box, beside the turn field. The tab goes
  // on the right side when the window has no room on the left, such as for a card at the left of a
  // tablet. On a phone, where neither side has room, the button goes over the end of the row's
  // text.
  useLayoutEffect(() => {
    if (!showTurnButton || turnFieldIndex === undefined) {
      setTurnButtonPlace(undefined);
      return;
    }
    const field = turnInputRefs.current[turnFieldIndex]?.parentElement;
    const tab = turnTabRef.current;
    if (field === null || field === undefined || tab === null) {
      return;
    }
    const top = field.offsetTop + field.offsetHeight / 2;
    const box = boxRef.current!.getBoundingClientRect();
    const tabWidth = (tab.offsetWidth * box.width) / NOTE_EDITOR_WIDTH;
    let buttonSide: TurnButtonSide = "inside";
    if (box.left - tabWidth >= NOTE_EDITOR_WINDOW_MARGIN) {
      buttonSide = "left";
    } else if (
      box.right + tabWidth
      <= windowSize.width - NOTE_EDITOR_WINDOW_MARGIN
    ) {
      buttonSide = "right";
    }
    if (turnButtonPlace?.top !== top || turnButtonPlace.side !== buttonSide) {
      setTurnButtonPlace({
        top,
        side: buttonSide,
      });
    }
  }, [
    showTurnButton,
    turnFieldIndex,
    rows,
    windowSize,
    shift,
    layoutChanges,
    turnButtonPlace,
    boxRef,
    turnInputRefs,
    turnTabRef,
  ]);

  return turnButtonPlace;
}
