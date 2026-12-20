// The dialog that holds the open modal. "modals.ts" keeps which modal is open in the store. This
// draws it, opens and closes the dialog, fades the modal out, and gives the focus back.

import { EmojiPicker } from "@hanabi-live/client-core/EmojiPicker.tsx";
import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import { ModalClosingContext } from "@hanabi-live/client-core/ModalParts.tsx";
import {
  closeModals,
  submitPrompt,
  takeFocusAfterClose,
} from "@hanabi-live/client-core/modals.ts";
import type { ModalContent } from "@hanabi-live/client-core/modalSlice.ts";
import { store, useAppSelector } from "@hanabi-live/client-core/store.ts";
import { CuratedVariants } from "@hanabi-live/client-lobby/createGame/CuratedVariants.tsx";
import { FindVariant } from "@hanabi-live/client-lobby/createGame/FindVariant.tsx";
import { useLayoutEffect, useRef, useState } from "react";
import { MessageModal } from "./MessageModal.tsx";
import { PromptModal } from "./PromptModal.tsx";

/**
 * How long the modal and the dimming of the page behind it take to fade in and out, in
 * milliseconds. With the "Reduced motion" setting, they show and go at once.
 */
const MODAL_FADE_MILLISECONDS = 150;

/**
 * The dialog covers the screen, so that a click beside the modal reaches it, and its backdrop fades
 * the page in and out. The dialog stays in the top layer while the backdrop fades out. While it
 * fades out, the dialog must not block clicks on the page. The backdrop keeps its color and fades
 * its opacity. Chrome can crash on an animation of a background color (see "AGENTS.md").
 */
const DIALOG_CLASS = [
  "tw:m-0 tw:h-full tw:max-h-none tw:w-full tw:max-w-none tw:overflow-visible tw:border-0 tw:bg-transparent tw:p-0 tw:text-inherit",
  "tw:items-center tw:justify-center tw:[&[open]]:flex",
  "tw:[transition:display_var(--modal-fade)_allow-discrete,overlay_var(--modal-fade)_allow-discrete]",
  "tw:backdrop:bg-(--modal-backdrop) tw:backdrop:opacity-0",
  "tw:backdrop:[transition:opacity_var(--modal-fade),display_var(--modal-fade)_allow-discrete,overlay_var(--modal-fade)_allow-discrete]",
  "tw:[&[open]::backdrop]:opacity-100 tw:starting:[&[open]::backdrop]:opacity-0",
  "tw:[&:not([open])]:pointer-events-none tw:[&:not([open])::backdrop]:pointer-events-none",
].join(" ");

/**
 * The classes of every modal. It fades in with the backdrop. When it closes, it fades out (see
 * `ModalFrame`).
 */
const MODAL_CLASS = [
  "tw:absolute tw:max-h-[calc(100%_-_4em)] tw:rounded-[var(--radius)]",
  "tw:[transition:opacity_var(--modal-fade)] tw:starting:[[open]>&]:opacity-0",
  "tw:narrow-530:right-0 tw:narrow-530:left-0 tw:narrow-530:max-w-none",
].join(" ");

/** A modal that hangs from the top of the screen. */
const PANEL_MODAL_CLASS = [
  MODAL_CLASS,
  "tw:top-[3.5em] tw:self-start tw:overflow-y-auto tw:[scrollbar-gutter:stable]",
  "tw:border-2 tw:border-solid tw:border-border tw:bg-surface tw:px-[1.875em] tw:py-[1.25em]",
].join(" ");

/** A message or a prompt is a narrow card in the middle of the screen. */
const MESSAGE_MODAL_CLASS = [
  MODAL_CLASS,
  "tw:top-auto tw:mx-auto tw:w-[min(32em,100%_-_2em)] tw:max-w-none tw:min-w-0 tw:self-center tw:overflow-auto",
  "tw:border tw:border-solid tw:border-(--modal-message-edge) tw:bg-(--modal-message-bg) tw:[box-shadow:var(--modal-message-shadow)]",
  "tw:px-[1.875em] tw:pt-[1.875em] tw:pb-0",
].join(" ");

/** The menu of curated variants is as wide as its columns need, up to the width of the window. */
const VARIANTS_MODAL_CLASS = `${PANEL_MODAL_CLASS} tw:max-w-[calc(100%_-_2em)]`;

/**
 * The element of each kind of modal. Style a modal with classes, not IDs: a modal that fades out
 * after it closes has no IDs.
 */
const MODAL_ELEMENTS = {
  message: {
    id: "message-modal",
    className: MESSAGE_MODAL_CLASS,
  },
  prompt: {
    id: "prompt-modal",
    className: MESSAGE_MODAL_CLASS,
  },
  emoji: {
    id: "emoji-modal",
    className: `${PANEL_MODAL_CLASS} tw:max-w-[80vw]`,
  },
  curatedVariants: {
    id: "curated-variants-modal",
    className: VARIANTS_MODAL_CLASS,
  },
  findVariant: {
    id: "find-variant-modal",
    className: VARIANTS_MODAL_CLASS,
  },
} as const satisfies Record<
  ModalContent["kind"],
  { readonly id: string; readonly className: string }
>;

/** A modal in the dialog: the open one, or one that fades out. */
interface ShownModal {
  readonly id: number;
  readonly content: ModalContent;
}

export function ModalHost(): React.JSX.Element {
  const open = useAppSelector((state) => state.modal.open);
  const fadeMilliseconds = useReducedMotion() ? 0 : MODAL_FADE_MILLISECONDS;
  const dialogRef = useRef<HTMLDialogElement>(null);

  // The open modal is drawn once the dialog is open, so that the element that it focuses can take
  // the focus.
  const [drawnId, setDrawnId] = useState<number>();
  const [closing, setClosing] = useState<readonly ShownModal[]>([]);
  const [lastOpen, setLastOpen] = useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    // The modal that closes fades out with the dimming of the page.
    if (
      lastOpen !== undefined
      && lastOpen.id === drawnId
      && fadeMilliseconds > 0
    ) {
      setClosing([...closing, lastOpen]);
    }
  }

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    if (open === undefined) {
      if (dialog.open) {
        dialog.close();
        // Only now can an element outside of the dialog take the focus.
        const focused = takeFocusAfterClose();
        if (focused?.isConnected === true) {
          focused.focus();
        }
      }
      return;
    }

    // A modal that replaces another one keeps the dialog open.
    takeFocusAfterClose();
    if (!dialog.open) {
      dialog.showModal();
    }
    setDrawnId(open.id);
  }, [open]);

  const shown: readonly ShownModal[] =
    open !== undefined && open.id === drawnId ? [...closing, open] : closing;

  return (
    <dialog
      className={DIALOG_CLASS}
      // Other requests to close the dialog, such as the back gesture on Android.
      onCancel={(event) => {
        event.preventDefault();
        closeModals();
      }}
      // The browser can close the dialog without a "cancel" event that we can stop.
      onClose={() => {
        const current = store.getState().modal.open;
        const dialog = dialogRef.current!;
        if (current === undefined || dialog.open) {
          return;
        }

        if (current.allowClose) {
          closeModals();
        } else {
          dialog.showModal();
        }
      }}
      // The dialog covers the screen, so a click on the dialog itself is a click beside the modal.
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          closeModals();
        }
      }}
      ref={dialogRef}
      // The classes read how long the fades take.
      style={{ "--modal-fade": `${fadeMilliseconds}ms` } as React.CSSProperties}
    >
      {shown.map((modal) => (
        <ModalFrame
          closing={modal !== open}
          fadeMilliseconds={fadeMilliseconds}
          key={modal.id}
          modal={modal}
          onClosed={() => {
            setClosing((modals) => modals.filter((other) => other !== modal));
          }}
        />
      ))}
    </dialog>
  );
}

/**
 * A modal. When it closes, it stays as it is while it fades out. Then it cannot be clicked or
 * focused, and it loses its IDs, so that the page does not find it instead of a new modal.
 */
function ModalFrame({
  closing,
  fadeMilliseconds,
  modal,
  onClosed,
}: {
  readonly closing: boolean;
  readonly fadeMilliseconds: number;
  readonly modal: ShownModal;
  readonly onClosed: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onClosedRef = useRef(onClosed);
  useLayoutEffect(() => {
    onClosedRef.current = onClosed;
  });

  useLayoutEffect(() => {
    if (!closing) {
      return undefined;
    }

    const element = ref.current!;
    for (const child of element.querySelectorAll("[id]")) {
      child.removeAttribute("id");
    }
    const opacity = Number(getComputedStyle(element).opacity);
    const animation = element.animate([{ opacity }, { opacity: 0 }], {
      duration: fadeMilliseconds,
      easing: "ease-in",
      fill: "forwards",
    });
    animation.addEventListener("finish", () => {
      onClosedRef.current();
    });
    return () => {
      animation.cancel();
    };
    // The fade starts once, when the modal closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing]);

  const { id, className } = MODAL_ELEMENTS[modal.content.kind];
  return (
    <div
      aria-hidden={closing ? true : undefined}
      className={className}
      id={closing ? undefined : id}
      inert={closing}
      ref={ref}
      style={closing ? { pointerEvents: "none" } : undefined}
    >
      <ModalClosingContext value={closing}>
        <ModalBody content={modal.content} />
      </ModalClosingContext>
    </div>
  );
}

function ModalBody({ content }: { readonly content: ModalContent }) {
  switch (content.kind) {
    case "message": {
      return <MessageModal modal={content.message} />;
    }

    case "prompt": {
      return <PromptModal prompt={content.prompt} />;
    }

    case "emoji": {
      return <EmojiPicker room={content.room} />;
    }

    case "curatedVariants": {
      return (
        <CuratedVariants currentRecipe={content.recipe} onPick={submitPrompt} />
      );
    }

    case "findVariant": {
      return <FindVariant choices={content.choices} />;
    }
  }
}
