// Shows a clue that was just given: a rail runs from the giver's name to the receiver's name, and a
// token lands on every touched card.

import { measure } from "@hanabi-live/client-core/screenScale.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { EASE_OUT_BACK } from "./motion.ts";

/**
 * The times of the steps that show a clue, in milliseconds. They all start when the clue is given:
 * a rail runs from the giver's name to the receiver's name, and a token lands on every touched card
 * at once. The steps are short, and each one ends at rest, so that stepping through a replay stays
 * quick.
 */
const CLUE_TIMING = {
  /** How long the arrowhead, and the note of a clue that touches nothing, take to pop in. */
  pop: 260,
  /** The rail starts after a short wait, and draws itself toward the receiver. */
  railDelay: 70,
  rail: 240,
  /** The arrowhead starts to pop in this long before the rail reaches the receiver. */
  headLead: 60,
  /** Every token falls onto its card at once. */
  land: 300,
  /** When a falling token touches its card, as a fraction of `land`. */
  landImpact: 0.5,
} as const;

/** The ID of every clue animation, so that a new clue can stop the last one. */
const CLUE_ANIMATION_ID = "clue";

/**
 * Shows a clue that was just given. The parts are in the page already (see "ClueRail.tsx",
 * "Card.tsx", and "ClueToken.tsx"). This only moves them, and each part ends where it rests.
 */
export function animateClue(root: HTMLElement): void {
  for (const animation of document.getAnimations()) {
    if (animation.id === CLUE_ANIMATION_ID) {
      animation.finish();
    }
  }

  const id = CLUE_ANIMATION_ID;
  const t = CLUE_TIMING;
  const railEnd = t.railDelay + t.rail;

  // The rail and the fall of the tokens show what the clue did, so they always play. The pops past
  // full size and the bounce of a token only decorate them, so "Reduced motion" leaves them out:
  // each part fades in instead, and a token falls straight to its place.
  const decorated = !store.getState().session.settings.reducedMotion;
  const small = decorated ? 0.2 : 1;
  const popEasing = decorated ? EASE_OUT_BACK : "ease-out";

  // The rail draws itself from the giver to the receiver, and its arrowhead pops in at the end.
  for (const line of root.querySelectorAll("[data-clue-rail-line]")) {
    line.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
      id,
      delay: t.railDelay,
      duration: t.rail,
      easing: "ease-in-out",
      fill: "backwards",
    });
  }
  root.querySelector("[data-clue-rail-head]")?.animate(
    [
      {
        scale: small,
        opacity: 0,
      },
      {
        scale: 1,
        opacity: 1,
      },
    ],
    {
      id,
      delay: railEnd - t.headLead,
      duration: t.pop,
      easing: popEasing,
      fill: "backwards",
    },
  );

  // The token on the rail pops in as the rail draws through it.
  root.querySelector("[data-clue-rail-token]")?.animate(
    [
      {
        scale: small,
        opacity: 0,
      },
      {
        scale: 1,
        opacity: 1,
      },
    ],
    {
      id,
      delay: t.railDelay + t.rail / 2,
      duration: t.pop,
      easing: popEasing,
      fill: "backwards",
    },
  );

  const markers = [...root.querySelectorAll<HTMLElement>("[data-clue-marker]")];

  // A token falls onto every touched card at once. (A card that the clue newly touches slides up to
  // its raised place on its own; see "Card.tsx".)
  for (const marker of markers) {
    const { height } = measure(marker);

    marker.animate(
      decorated
        ? [
            {
              transform: `translateY(${-height}px) scale(1.7)`,
              opacity: 0,
            },
            {
              transform: "translateY(3px) scale(0.88)",
              opacity: 1,
              offset: t.landImpact,
            },
            {
              transform: "none",
              opacity: 1,
            },
          ]
        : [
            {
              transform: `translateY(${-height}px)`,
              opacity: 0,
            },
            {
              transform: "none",
              opacity: 1,
            },
          ],
      {
        id,
        duration: t.land,
        easing: "ease-in-out",
      },
    );
  }

  // A clue that touches nothing shows a note on the receiver's hand, which pops in instead.
  root.querySelector<HTMLElement>("[data-clue-empty]")?.animate(
    [
      {
        scale: decorated ? 0.5 : 1,
        opacity: 0,
      },
      {
        scale: 1,
        opacity: 1,
      },
    ],
    {
      id,
      delay: 0,
      duration: t.pop,
      easing: popEasing,
      fill: "backwards",
    },
  );
}
