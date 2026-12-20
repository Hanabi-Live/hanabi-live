import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import {
  CLOSE_DURATION_IN_MILLISECONDS,
  OPEN_DURATION_IN_MILLISECONDS,
} from "@hanabi-live/client-core/Tooltip.ts";
import type { Variant } from "@hanabi-live/game";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { ClientAction } from "../types/ClientAction.ts";
import { CardFace } from "./Card.tsx";
import { fadeOutCopy } from "./motion.ts";
import { RAISED_BUTTON_CLASS } from "./surfaces.ts";
import type { CardView } from "./tableView.ts";
import { getCardFaceProps } from "./tableView.ts";

/** How long the queued card takes to settle into its place when the player queues it. */
const SETTLE_MILLISECONDS = 220;

/**
 * The move that the player queued while it was another player's turn, over the place where it goes:
 * the queued card over the play stacks or the discard pile, or a clue over the hands. It stays
 * there until the player's turn, as on the classic screen, with a button that cancels it. The ring
 * in the color of clues and the slight tilt tell it apart from the cards on the table. Once the
 * move is sent, the button fades out, and the card moves from here when the move arrives.
 */
function QueuedMove({
  text,
  cancelLabel,
  sent,
  onCancel,
  children,
}: {
  /** What the move does, such as "Plays on your turn". */
  readonly text: string;
  readonly cancelLabel: string;
  readonly sent: boolean;
  readonly onCancel: () => void;
  /** The queued card, if the move has one. */
  readonly children?: React.ReactNode;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const cardRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  // The box fades in when the player queues the move. When the move is sent, the screen draws the
  // box again at once (see "useQueuedMove.ts"). The box then stays, and only its button fades out.
  // The button keeps its place, so that the box keeps its size.
  const sentAtFirstRef = useRef(sent);
  useLayoutEffect(() => {
    const box = boxRef.current;
    const cancel = cancelRef.current;
    if (box === null || cancel === null || reducedMotion) {
      return undefined;
    }
    const animation = sentAtFirstRef.current
      ? cancel.animate(
          [
            {
              opacity: 1,
              visibility: "visible",
            },
            {
              opacity: 0,
              visibility: "visible",
            },
          ],
          {
            duration: CLOSE_DURATION_IN_MILLISECONDS,
            easing: "ease-in",
          },
        )
      : box.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: OPEN_DURATION_IN_MILLISECONDS,
          easing: "ease-out",
        });
    return () => {
      animation.cancel();
    };
  }, [reducedMotion]);

  // When the player cancels the move, a copy of it fades out (see `fadeOutCopy`). A move that is
  // sent goes at once, since its card moves from here to where it lands.
  const canceledRef = useRef(false);
  useLayoutEffect(() => {
    const box = boxRef.current;
    return () => {
      if (box !== null && canceledRef.current) {
        fadeOutCopy(box, [{ opacity: 1 }, { opacity: 0 }], {
          duration: CLOSE_DURATION_IN_MILLISECONDS,
          easing: "ease-in",
        });
      }
    };
  }, []);

  // The card settles in from a little above, as if the player had just set it down.
  useEffect(() => {
    const card = cardRef.current;
    if (card === null || reducedMotion || sentAtFirstRef.current) {
      return undefined;
    }
    const animation = card.animate(
      [
        {
          transform: "translateY(-10px) rotate(-6deg) scale(1.08)",
          opacity: 0,
        },
        {
          transform: "rotate(-3deg)",
          opacity: 1,
        },
      ],
      {
        duration: SETTLE_MILLISECONDS,
        easing: "cubic-bezier(0.34, 1.56, 0.64, 1)",
      },
    );
    return () => {
      animation.cancel();
    };
  }, [reducedMotion]);

  return (
    <div
      aria-label={text}
      className="tw:absolute tw:top-2 tw:left-1/2 tw:z-30 tw:flex tw:-translate-x-1/2 tw:flex-col tw:items-center tw:gap-2 tw:rounded-game-panel tw:bg-game-panel tw:p-2.5 tw:shadow-[0_8px_24px_rgb(0_0_0/45%)] tw:ring-2 tw:ring-clue"
      data-queued-move
      ref={boxRef}
      role="status"
    >
      {children !== undefined && (
        <div className="tw:rotate-[-3deg]" ref={cardRef}>
          {children}
        </div>
      )}
      <span className="tw:text-[13px] tw:font-semibold tw:whitespace-nowrap tw:text-game-text">
        {text}
      </span>
      <button
        aria-hidden={sent ? true : undefined}
        aria-label={cancelLabel}
        className={`tw:min-h-8 tw:w-full tw:cursor-pointer tw:rounded-game-control tw:border-0 tw:bg-button-translucent tw:px-3 tw:text-[14px] tw:font-semibold tw:text-game-text tw:hover:bg-button-translucent-hover ${RAISED_BUTTON_CLASS} ${sent ? "tw:invisible" : ""}`}
        disabled={sent}
        onClick={() => {
          canceledRef.current = !reducedMotion;
          onCancel();
        }}
        ref={cancelRef}
        type="button"
      >
        Cancel
      </button>
    </div>
  );
}

/** Says what the queued move does, and shows its card. */
export function QueuedMoveBox({
  move,
  card,
  cardWidth,
  sent,
  onCancel,
  playerNames,
  colorblindMode,
  variant,
}: {
  readonly move: ClientAction;
  /** The card of a move that plays or discards a card from the viewer's hand. */
  readonly card: CardView | undefined;
  readonly cardWidth: number;
  readonly sent: boolean;
  readonly onCancel: () => void;
  readonly playerNames: readonly string[];
  readonly colorblindMode: boolean;
  readonly variant: Variant;
}): React.JSX.Element | undefined {
  if (move.type === "clue") {
    const name = playerNames[move.receiverIndex] ?? "";
    return (
      <QueuedMove
        cancelLabel={`Cancel the clue for ${name}`}
        onCancel={onCancel}
        sent={sent}
        text={`Clue for ${name} on your turn`}
      />
    );
  }
  if (card === undefined) {
    return undefined;
  }
  const verb = move.type === "play" ? "play" : "discard";
  return (
    <QueuedMove
      cancelLabel={`Cancel the queued ${verb}`}
      onCancel={onCancel}
      sent={sent}
      text={
        move.type === "play" ? "Plays on your turn" : "Discards on your turn"
      }
    >
      {/* The card moves from here when its move arrives (see "useCardMotion.ts"). */}
      <div data-card-order={card.order} data-card-place="queued">
        <CardFace
          {...getCardFaceProps(card)}
          colorblindMode={colorblindMode}
          variant={variant}
          width={cardWidth}
        />
      </div>
    </QueuedMove>
  );
}
