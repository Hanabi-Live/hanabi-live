// The form of a lobby page that sends one request, such as "Create a New Game": its title, its
// fields, and its submit button.

import { tooltipRef } from "@hanabi-live/client-core/tooltipRef.ts";
import {
  WaitingLabel,
  getWaitingButtonClass,
} from "@hanabi-live/client-core/WaitingCard.tsx";
import { classes } from "./classes.ts";
import { PageTitle } from "./PageTitle.tsx";

export function LobbyForm({
  blockedReason,
  children,
  heading,
  onSubmit,
  submitId,
  submitLabel,
  waiting,
  waitingText,
}: {
  /** Why the form cannot be sent, if it cannot. The submit button shows it in its tooltip. */
  readonly blockedReason?: string;
  readonly children: React.ReactNode;
  readonly heading: string;
  readonly onSubmit: () => void;
  readonly submitId: string;
  readonly submitLabel: string;

  /** Whether we wait for the server's answer to the request. */
  readonly waiting: boolean;
  readonly waitingText: string;
}): React.JSX.Element {
  const blocked = blockedReason !== undefined;

  // Enter in a field of the form submits it. A menu in a tooltip is outside of the form, so Enter
  // there does not.
  return (
    <form
      className="tw:contents"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <PageTitle>{heading}</PageTitle>
      {children}
      {/* A disabled button gets no pointer events, so this one only looks disabled, to keep its
          tooltip. */}
      <button
        aria-busy={waiting}
        aria-disabled={blocked || waiting}
        className={classes(
          "button fit primary tw:mt-6 tw:text-[1em]",
          getWaitingButtonClass(waiting),
          blocked && "disabled",
        )}
        id={submitId}
        ref={tooltipRef(blockedReason)}
        type="submit"
      >
        <WaitingLabel waiting={waiting} waitingText={waitingText}>
          {submitLabel}
        </WaitingLabel>
      </button>
    </form>
  );
}
