// A player's name beside their hand, and the hidden copy of the names that measures the column that
// holds them.

import { FitText } from "@hanabi-live/client-core/FitText.tsx";
import { measure } from "@hanabi-live/client-core/screenScale.ts";
import { tooltipRefHtml } from "@hanabi-live/client-core/tooltipRef.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import { useEffect, useRef } from "react";
import { ClueButtonSlot, PlayerClock, TurnWarningTag } from "./PlayerClock.tsx";
import type { Seat } from "./viewTypes.ts";

/**
 * A player's name. The current player's name stands out. Any other name is a label: a small well,
 * like the other readouts on the table.
 */
export function NameChip({ seat }: { readonly seat: Seat }): React.JSX.Element {
  // A player who left has a red ring and a broken link on their name, as the classic screen draws
  // their name in red. The badge sits on the ring, so that it does not change the chip's width.
  const disconnectedClass = seat.disconnected
    ? "tw:ring-2 tw:ring-game-error"
    : "";
  const disconnectedBadge = seat.disconnected ? (
    <span
      aria-label={`${seat.name} is disconnected`}
      className="tw:absolute tw:-top-2.5 tw:-right-2.5 tw:flex tw:size-6 tw:items-center tw:justify-center tw:rounded-full tw:bg-game-error tw:text-xs tw:text-card-ink tw:shadow-[0_1px_3px_rgb(0_0_0/50%)]"
      data-disconnected
      ref={tooltipRefHtml(
        `<strong>${escapeHtml(seat.name)}</strong> is disconnected. The game waits for them to come back.`,
      )}
      role="img"
    >
      <i aria-hidden="true" className="fas fa-link-slash" />
    </span>
  ) : undefined;

  if (seat.active) {
    return (
      <span
        className={`tw:relative tw:isolate tw:inline-flex tw:max-w-full tw:items-center tw:gap-2 tw:rounded-full tw:bg-game-text tw:px-3.5 tw:py-1.5 tw:font-bold tw:text-card-ink ${disconnectedClass}`}
      >
        <NameChipHoverLayer className="tw:bg-black/15" />
        <FitText text={seat.name} />
        {disconnectedBadge}
      </span>
    );
  }

  return (
    <span
      className={`tw:relative tw:isolate tw:inline-flex tw:max-w-full tw:items-center tw:rounded-full tw:bg-game-well tw:px-3.5 tw:py-1.5 tw:font-medium tw:text-game-text tw:inset-shadow-[0_2px_4px_rgb(0_0_0/45%)] ${disconnectedClass}`}
    >
      <NameChipHoverLayer className="tw:bg-white/15" />
      <FitText text={seat.name} />
      {disconnectedBadge}
    </span>
  );
}

/**
 * A color over a name chip while the pointer is over its button or the button has the keyboard
 * focus, which shows that a click on the name does something. Only its opacity animates, never a
 * background color.
 */
function NameChipHoverLayer({
  className,
}: {
  readonly className: string;
}): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={`tw:pointer-events-none tw:absolute tw:inset-0 tw:-z-10 tw:rounded-[inherit] tw:opacity-0 tw:transition-opacity tw:duration-150 tw:group-hover/name:opacity-100 tw:group-focus-visible/name:opacity-100 ${className}`}
    />
  );
}

/** The hidden clock that measures the name column has no pause button, so it never pauses. */
function ignorePause() {
  // The function is empty on purpose.
}

/**
 * Measures the width that the name column needs. It draws every player's name, hidden, in both of
 * its styles: bold for the current player, and plain for the others. The column fits the widest, so
 * it does not change size as the turn moves from player to player. It also draws, hidden, the name
 * column of the phone layout with the clue button below the name, to measure its height.
 */
export function NameColumnSizer({
  seats,
  phoneWidth,
  onSizeChange,
}: {
  readonly seats: readonly Seat[];

  /**
   * The width of the name column in the phone layout. The H-Group warning wraps in a narrow column,
   * which makes it taller.
   */
  readonly phoneWidth: number;

  /**
   * Gets the width of the widest name, the height of a name, and the height of the name column in
   * the phone layout with the clue button below the name.
   */
  readonly onSizeChange: (
    width: number,
    height: number,
    stackHeight: number,
  ) => void;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const stackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current!;
    const stack = stackRef.current!;
    // Round up, so that the widest name is not cut short by a fraction of a pixel. Every name is as
    // tall as the first one.
    const observer = new ResizeObserver(() => {
      const first = element.firstElementChild;
      onSizeChange(
        Math.ceil(measure(element).width),
        first === null ? 0 : Math.ceil(measure(first).height),
        Math.ceil(measure(stack).height),
      );
    });
    observer.observe(element);
    observer.observe(stack);
    return () => {
      observer.disconnect();
    };
  }, [onSizeChange]);

  const firstSeat = seats[0];

  return (
    <>
      {/* The same as the name column of a hand, with the name beside the cards (see `Hand` in
          "Hands.tsx"). */}
      <div
        aria-hidden="true"
        className="tw:invisible tw:absolute tw:top-0 tw:left-0 tw:flex tw:flex-col tw:items-start tw:gap-1"
        ref={stackRef}
        style={{ width: phoneWidth }}
      >
        {firstSeat !== undefined && (
          <>
            <NameChip seat={firstSeat} />
            <ClueButtonSlot>
              {firstSeat.turnWarnings && (
                <TurnWarningTag
                  name={firstSeat.name}
                  underName
                  warning={undefined}
                />
              )}
            </ClueButtonSlot>
            <PlayerClock
              onPause={ignorePause}
              pauseAction={undefined}
              pauseSent={false}
              reducedMotion
              seat={firstSeat}
              underName
            />
          </>
        )}
      </div>
      <div
        aria-hidden="true"
        className="tw:invisible tw:absolute tw:top-0 tw:left-0 tw:flex tw:w-max tw:flex-col tw:items-start"
        ref={ref}
      >
        {seats.flatMap((seat) => [
          <NameChip
            key={`${seat.playerIndex}-active`}
            seat={{
              ...seat,
              active: true,
            }}
          />,
          <NameChip
            key={`${seat.playerIndex}-waiting`}
            seat={{
              ...seat,
              active: false,
            }}
          />,
        ])}
      </div>
    </>
  );
}
