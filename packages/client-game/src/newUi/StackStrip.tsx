import { Pip } from "@hanabi-live/client-core/cardArt/Pip.tsx";
import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import { getOpacityTransition } from "@hanabi-live/client-core/FadeLayer.tsx";
import type { Variant } from "@hanabi-live/game";
import { useEffect, useRef, useState } from "react";
import { getSuitAbbreviationForVariant } from "../abbreviations.ts";
import { getFaceColors, getRankLabel } from "./cardFace.ts";
import type { StackView } from "./SharedCards.tsx";

/** The height of the strip, in CSS pixels. */
const STRIP_HEIGHT = 24;

/** The size of the suit's pip on an empty stack, in CSS pixels. */
const EMPTY_PIP_SIZE = 14;

/** How long the rank of a stack pulses when a card is played on it, in milliseconds. */
const PULSE_DURATION_IN_MILLISECONDS = 400;

/**
 * Whether the play stacks are out of view, in the phone layout, where the page scrolls. The stacks
 * count as out of view as soon as part of them is, because the ranks are at the top of the cards.
 */
export function useStacksOutOfView(
  scroller: HTMLElement | null,
  stacks: HTMLElement | null,
  enabled: boolean,
): boolean {
  const [outOfView, setOutOfView] = useState(false);
  useEffect(() => {
    if (!enabled || scroller === null || stacks === null) {
      setOutOfView(false);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries: readonly IntersectionObserverEntry[]) => {
        const entry = entries.at(-1);
        if (entry !== undefined) {
          setOutOfView(entry.intersectionRatio < 1);
        }
      },
      {
        root: scroller,
        threshold: 1,
      },
    );
    observer.observe(stacks);
    return () => {
      observer.disconnect();
    };
  }, [enabled, scroller, stacks]);
  return outOfView;
}

/**
 * A thin strip at the top of the phone layout that shows the top rank of each play stack, in the
 * suit's color. It shows only while the play stacks are scrolled out of view, so that the player
 * can check what is played while they look at the hands or the discard pile. A tap scrolls back to
 * the play stacks.
 */
export function StackStrip({
  stacks,
  variant,
  colorblindMode,
  shown,
  onShowStacks,
}: {
  readonly stacks: readonly StackView[];
  readonly variant: Variant;
  readonly colorblindMode: boolean;
  readonly shown: boolean;
  readonly onShowStacks: () => void;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  return (
    <button
      aria-hidden={!shown}
      aria-label="Show the play stacks"
      className={`tw:absolute tw:inset-x-0 tw:top-0 tw:z-30 tw:flex tw:cursor-pointer tw:justify-center tw:gap-1 tw:border-0 tw:border-b tw:border-solid tw:border-game-line tw:bg-game-panel tw:px-3 tw:py-0.5 tw:shadow-md ${shown ? "" : "tw:pointer-events-none"}`}
      onClick={onShowStacks}
      style={{
        height: STRIP_HEIGHT,
        opacity: shown ? 1 : 0,
        transition: reducedMotion ? undefined : getOpacityTransition(shown),
      }}
      tabIndex={shown ? 0 : -1}
      type="button"
    >
      {stacks.map((stack) => (
        <StripStack
          colorblindMode={colorblindMode}
          key={stack.suitIndex}
          shown={shown}
          stack={stack}
          variant={variant}
        />
      ))}
    </button>
  );
}

function StripStack({
  stack,
  variant,
  colorblindMode,
  shown,
}: {
  readonly stack: StackView;
  readonly variant: Variant;
  readonly colorblindMode: boolean;
  readonly shown: boolean;
}): React.JSX.Element | null {
  const reducedMotion = useReducedMotion();
  const suit = variant.suits[stack.suitIndex];
  const rankRef = useRef<HTMLSpanElement>(null);
  const lastRank = useRef(stack.topRank);

  // When a card is played on the stack while the strip shows, its rank pulses, so that the player
  // sees that the stack changed. It is decoration, so "Reduced motion" leaves it out.
  useEffect(() => {
    if (lastRank.current === stack.topRank) {
      return;
    }
    lastRank.current = stack.topRank;
    if (!shown || reducedMotion) {
      return;
    }
    rankRef.current?.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.4)" },
        { transform: "scale(1)" },
      ],
      {
        duration: PULSE_DURATION_IN_MILLISECONDS,
        easing: "ease-out",
      },
    );
  }, [stack.topRank, shown, reducedMotion]);

  if (suit === undefined) {
    return null;
  }
  const rank = stack.topRank;
  const face = getFaceColors(variant, suit, rank, colorblindMode);
  const letter = colorblindMode
    ? getSuitAbbreviationForVariant(suit, variant)
    : undefined;

  return (
    <span
      className={`tw:flex tw:min-w-0 tw:max-w-16 tw:flex-1 tw:items-center tw:justify-center tw:gap-0.5 tw:rounded-[3px] tw:text-[15px] tw:leading-none tw:font-bold ${face.className} ${rank === undefined ? "tw:opacity-60" : ""}`}
      style={{
        background: face.background,
        color: face.ink,
      }}
    >
      {rank === undefined ? (
        <Pip size={EMPTY_PIP_SIZE} suit={suit} variant={variant} />
      ) : (
        <span className="tw:inline-block" ref={rankRef}>
          {letter}
          {getRankLabel(rank)}
        </span>
      )}
    </span>
  );
}
