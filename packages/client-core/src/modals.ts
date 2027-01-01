// Modals (boxes that hover on top of the UI). "ModalHost.tsx" draws the one that is open.

import type { ServerEventData, TableId } from "@hanabi-live/data";
import type { ChatRoom } from "./chatDraftsSlice.ts";
import type {
  Confirmation,
  ErrorCause,
  MessageModal,
  ModalContent,
  PromptModal,
} from "./modalSlice.ts";
import { modalClosed, modalShown, selectMessageModal } from "./modalSlice.ts";
import { errorOccurredChanged } from "./sessionSlice.ts";
import { store } from "./store.ts";
import type { Screen } from "./types/Screen.ts";

/** The functions of an open modal, which cannot go in the store with the rest of it. */
interface ModalCallbacks {
  /**
   * Runs however the modal is dismissed without an answer, including when another one replaces it.
   */
  readonly onCancel?: () => void;
  readonly onConfirm?: () => void;
  readonly onKeepPlaying?: () => void;
  readonly onSubmit?: (answer: string) => void;

  /**
   * The element that had focus before the modal opened, which gets focus back when the modal
   * closes. Only some modals record it.
   */
  readonly focusToRestore?: HTMLElement;
}

/** The functions of each open modal, by the modal's ID. */
const modalCallbacks = new Map<number, ModalCallbacks>();

/** An administrator's reason for a restart or stop, shown until its warning modal is closed. */
let downtimeMessage: string | undefined;

/**
 * The element that gets the focus back once the dialog closes, from the modal that closed last.
 * "ModalHost.tsx" takes it when it closes the dialog, since an element outside of an open modal
 * dialog cannot take the focus.
 */
let focusAfterClose: HTMLElement | undefined;

export function init(): void {
  // Screens are hidden, not removed, so a modal of a screen would stay open over the next one.
  store.subscribe(() => {
    const { open } = store.getState().modal;
    if (
      open?.screen === undefined
      || store.getState().session.screen === open.screen
    ) {
      return;
    }

    // This includes a modal that the player cannot close, such as the prompt for a card's identity.
    closeModal(true);
  });
  document.addEventListener("keydown", (event) => {
    if (!isModalVisible() || event.key !== "Escape") {
      return;
    }

    // The key press must not also act on the screen behind the modal (such as leaving a replay). It
    // must not close the dialog either, because some modals cannot be closed.
    event.preventDefault();
    event.stopImmediatePropagation();
    closeModals();
  });
}

/** `leaveTableId` is the table that we leave when the modal sends the join. */
export function askForPassword(tableId: TableId, leaveTableId?: TableId): void {
  showMessageModal(
    {
      type: "password",
      tableId,
      ...(leaveTableId !== undefined && { leaveTableId }),
    },
    {},
  );
}

export function showWarning(msg: string): void {
  showMessageModal(
    {
      type: "warning",
      html: msg,
    },
    { focusToRestore: getFocusToRestore() },
  );
}

/**
 * Warns that an ongoing game will end soon because nobody has taken a turn, counting down until it
 * ends. Players get a button that keeps the game going.
 */
export function showIdleWarning(
  remainingMs: number,
  onKeepPlaying: (() => void) | undefined,
): void {
  showMessageModal(
    {
      type: "idle",
      deadline: Date.now() + remainingMs,
      canKeepPlaying: onKeepPlaying !== undefined,
    },
    {
      focusToRestore: getFocusToRestore(),
      ...(onKeepPlaying !== undefined && { onKeepPlaying }),
    },
  );
}

/** Keeps the game of the idle warning going. */
export function keepPlaying(): void {
  getOpenModalCallbacks()?.onKeepPlaying?.();
  closeIdleWarning();
}

/** Closes the idle warning (and only it), for example after a turn keeps the game going. */
export function closeIdleWarning(): void {
  if (selectMessageModal(store.getState())?.type === "idle") {
    closeModals();
  }
}

/**
 * Asks the user to confirm an action. `onCancel` runs however the modal is dismissed, including
 * when another modal replaces it.
 */
export function askForConfirmation(
  confirmation: Confirmation,
  onConfirm: () => void,
  onCancel?: () => void,
): void {
  showMessageModal(
    {
      type: "confirm",
      ...confirmation,
    },
    {
      focusToRestore: getFocusToRestore(),
      onConfirm,
      ...(onCancel !== undefined && { onCancel }),
    },
  );
}

/** Confirms the action of the confirm modal. */
export function confirm(): void {
  const onConfirm = getOpenModalCallbacks()?.onConfirm;
  closeModal(false);
  onConfirm?.();
}

/** The reason stays visible if a reconnect error (such as an outdated client) replaces it. */
export function showDowntime(msg: string): void {
  showWarning(msg);
  downtimeMessage = msg;
}

export function showError(msg: string, cause: ErrorCause = "failed"): void {
  // Do nothing if we are already showing the error modal.
  if (store.getState().session.errorOccurred) {
    return;
  }
  // This also clears the buttons of the navigation bar.
  store.dispatch(errorOccurredChanged(true));

  showModal(
    {
      kind: "message",
      message: {
        type: "error",
        cause,
        html:
          downtimeMessage === undefined
            ? msg
            : `${downtimeMessage}<br /><br />${msg}`,
      },
    },
    {},
    {
      allowClose: false,
      ofScreen: false,
    },
  );
}

/**
 * Shows a prompt, which runs `onSubmit` with the answer. `onCancel` runs however the prompt is
 * dismissed without an answer. A prompt that cannot be closed waits for its answer or
 * `cancelPrompt`.
 */
export function showPrompt(
  prompt: PromptModal,
  onSubmit: (answer: string) => void,
  onCancel?: () => void,
  allowClose = true,
): void {
  showModal(
    {
      kind: "prompt",
      prompt,
    },
    {
      onSubmit,
      ...(onCancel !== undefined && { onCancel }),
    },
    { allowClose },
  );
}

/**
 * Closes the prompt (or the menu of curated variants), and runs its function with the answer (or
 * the variant).
 */
export function submitPrompt(answer: string): void {
  const onSubmit = getOpenModalCallbacks()?.onSubmit;
  closeModal(false);
  onSubmit?.(answer);
}

/** Closes the prompt without an answer, even one that cannot otherwise be closed. */
export function cancelPrompt(): void {
  closeModal(true);
}

/** Shows the emote and emoji picker, which adds to the draft of a chat. */
export function showEmojiModal(room: ChatRoom): void {
  showModal(
    {
      kind: "emoji",
      room,
    },
    {},
  );
}

/**
 * Shows the menu of curated variants, which marks the variant with `recipe`. `onPick` gets the
 * variant that the user picks. When the menu closes, the focus goes back to where it was, such as
 * the variant dropdown.
 */
export function showCuratedVariantsModal(
  recipe: string,
  onPick: (recipe: string) => void,
): void {
  showModal(
    {
      kind: "curatedVariants",
      recipe,
    },
    {
      focusToRestore: getFocusToRestore(),
      onSubmit: onPick,
    },
  );
}

/**
 * Shows the variants that "/findvariant" offers. When the modal closes, the focus goes back to
 * where it was, such as the chat.
 */
export function showFindVariantModal(
  choices: ServerEventData["variantChoices"],
): void {
  showModal(
    {
      kind: "findVariant",
      choices,
    },
    { focusToRestore: getFocusToRestore() },
  );
}

/** Closes the menu of curated variants (and only it), for example when Create Game closes. */
export function closeCuratedVariantsModal(): void {
  if (store.getState().modal.open?.content.kind === "curatedVariants") {
    closeModals();
  }
}

/**
 * Closes the modal of a screen, even one that the player cannot close. A screen calls this when it
 * shows something else without going away, such as the game screen when another game opens.
 */
export function closeModalOfScreen(screen: Screen): void {
  if (store.getState().modal.open?.screen === screen) {
    closeModal(true);
  }
}

/** Closes the modal, unless the player cannot close it. */
export function closeModals(): void {
  if (store.getState().modal.open?.allowClose === false) {
    return;
  }

  closeModal(true);
}

/**
 * Closes the modal, even one that the player cannot close. `cancel` is whether its `onCancel` runs,
 * which it does unless the modal got its answer.
 */
function closeModal(cancel: boolean) {
  downtimeMessage = undefined;
  const { open } = store.getState().modal;
  let callbacks: ModalCallbacks | undefined;
  if (open !== undefined) {
    callbacks = modalCallbacks.get(open.id);
    modalCallbacks.delete(open.id);

    store.dispatch(modalClosed());
  }
  // Only the modal that recorded the element gives the focus back to it. Otherwise, a later modal
  // would move the focus to an element of another screen.
  focusAfterClose = callbacks?.focusToRestore;

  if (cancel) {
    callbacks?.onCancel?.();
  }
}

/**
 * Gives the focus to `element` once the dialog closes, instead of to the element that the modal
 * recorded. Call this right after the modal closes.
 */
export function focusAfterModalCloses(element: HTMLElement): void {
  focusAfterClose = element;
}

/**
 * The element that gets the focus back now that the dialog closed, if the modal that closed last
 * recorded one. It gets it only once.
 */
export function takeFocusAfterClose(): HTMLElement | undefined {
  const focused = focusAfterClose;
  focusAfterClose = undefined;
  return focused;
}

function getOpenModalCallbacks(): ModalCallbacks | undefined {
  const { open } = store.getState().modal;
  return open === undefined ? undefined : modalCallbacks.get(open.id);
}

/**
 * The element that gets the focus back when the modal that is about to open closes. When the new
 * modal replaces another one, the focus is inside that one, so the new modal takes over the element
 * that it recorded.
 */
function getFocusToRestore(): HTMLElement | undefined {
  if (isModalVisible()) {
    return getOpenModalCallbacks()?.focusToRestore;
  }
  return document.activeElement instanceof HTMLElement
    ? document.activeElement
    : undefined;
}

export function isModalVisible(): boolean {
  return store.getState().modal.open !== undefined;
}

/**
 * Shows a message modal. Its buttons focus themselves once it renders. After an error, it runs
 * `onCancel` instead.
 */
function showMessageModal(message: MessageModal, callbacks: ModalCallbacks) {
  // An error stops the connection and can only be left by reloading, so a later (or delayed)
  // message must not replace it.
  if (store.getState().session.errorOccurred) {
    callbacks.onCancel?.();
    return;
  }

  // A confirmation is about an action on the screen. The other messages, such as a warning, are
  // about the whole site. (The game screen closes its idle warning when it goes away.) A password
  // can be asked for at the start, before the login screen goes away.
  showModal(
    {
      kind: "message",
      message,
    },
    callbacks,
    { ofScreen: message.type === "confirm" },
  );
}

interface ShowModalOptions {
  /** Whether the player can close the modal. */
  readonly allowClose?: boolean;

  /** Whether the modal belongs to the screen that shows now, and closes with it. */
  readonly ofScreen?: boolean;
}

function showModal(
  content: ModalContent,
  callbacks: ModalCallbacks,
  { allowClose = true, ofScreen = true }: ShowModalOptions = {},
) {
  // A new modal replaces the one before it, even one that the player cannot close, such as the
  // prompt for a card's identity.
  closeModal(true);

  store.dispatch(
    modalShown({
      content,
      allowClose,
      screen: ofScreen ? store.getState().session.screen : undefined,
    }),
  );
  const { open } = store.getState().modal;
  if (open !== undefined) {
    modalCallbacks.set(open.id, callbacks);
  }
}
