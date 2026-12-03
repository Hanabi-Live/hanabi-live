// Modals (boxes that hover on top of the UI).

import { emojiPickerClosed } from "./emojiPickerSlice.ts";
import type {
  Confirmation,
  ErrorCause,
  MessageModal,
} from "./messageModalSlice.ts";
import { messageModalClosed, messageModalShown } from "./messageModalSlice.ts";
import type { PromptModal } from "./promptModalSlice.ts";
import { promptModalClosed, promptModalShown } from "./promptModalSlice.ts";
import { errorOccurredChanged } from "./sessionSlice.ts";
import { store } from "./store.ts";
import type { Screen } from "./types/Screen.ts";
import { getHtmlElement } from "./utils.ts";

let allowCloseModal = true;
/** An administrator's reason for a restart or stop, shown until its warning modal is closed. */
let downtimeMessage: string | undefined;
let currentModal: HTMLElement | undefined;
/**
 * The screen that the current modal belongs to, such as the game screen for a prompt of the game.
 * The modal closes when that screen goes away. It is undefined for a modal about the whole site,
 * such as a warning or an error.
 */
let currentModalScreen: Screen | undefined;
/**
 * The element that had focus before the current modal opened, which gets focus back when the modal
 * closes. Only some modals record it.
 */
let lastActiveElement: HTMLElement | undefined;
let confirmModalOnConfirm: (() => void) | undefined;
let confirmModalOnCancel: (() => void) | undefined;
let idleModalKeepPlaying: (() => void) | undefined;
let promptOnSubmit: ((answer: string) => void) | undefined;
let promptOnCancel: (() => void) | undefined;

/** The modal that "MessageModal.tsx" renders the content of. */
const MESSAGE_MODAL_ID = "message-modal";
/** The modal that "PromptModal.tsx" renders the content of. */
const PROMPT_MODAL_ID = "prompt-modal";
export const EMOJI_MODAL_ID = "emoji-modal";
/** The menu of curated variants of Create Game, which renders into this modal. */
export const CURATED_VARIANTS_MODAL_ID = "curated-variants-modal";

/**
 * How long the modal and the dimming of the page behind it take to fade in and out, in
 * milliseconds. With the "Reduced motion" setting, they show and go at once.
 */
const MODAL_FADE_MILLISECONDS = 150;

const modalDialog = getModalDialog();
const modalsContainer = getHtmlElement("#modals-container");

function getModalDialog(): HTMLDialogElement {
  const element = document.querySelector("#modal-dialog");
  if (!(element instanceof HTMLDialogElement)) {
    throw new TypeError("Failed to find the modal dialog.");
  }
  return element;
}

export function init(): void {
  // Screens are hidden, not removed, so a modal of a screen would stay open over the next one.
  store.subscribe(() => {
    if (
      currentModalScreen === undefined
      || store.getState().session.screen === currentModalScreen
    ) {
      return;
    }

    // This includes a modal that the player cannot close, such as the prompt for a card's identity.
    allowCloseModal = true;
    closeModals();
  });
  // The dialog covers the screen, so a click on the dialog itself is a click beside the modal.
  modalDialog.addEventListener("pointerdown", (event) => {
    if (event.target === modalDialog) {
      closeModals();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (currentModal === undefined || event.key !== "Escape") {
      return;
    }

    // The key press must not also act on the screen behind the modal (such as leaving a replay). It
    // must not close the dialog either, because some modals cannot be closed.
    event.preventDefault();
    event.stopImmediatePropagation();
    closeModals();
  });
  // Other requests to close the dialog, such as the back gesture on Android.
  modalDialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeModals();
  });
  // The browser can close the dialog without a "cancel" event that we can stop.
  modalDialog.addEventListener("close", () => {
    if (currentModal !== undefined && !modalDialog.open) {
      if (allowCloseModal) {
        closeModals();
      } else {
        modalDialog.showModal();
      }
    }
  });
}

/** `leaveTableId` is the table that we leave when the modal sends the join. */
export function askForPassword(tableId: number, leaveTableId?: number): void {
  showMessageModal({
    type: "password",
    tableId,
    ...(leaveTableId !== undefined && { leaveTableId }),
  });
}

export function showWarning(msg: string): void {
  // An error stops the connection and can only be left by reloading, so a later (or delayed)
  // warning must not replace it.
  if (store.getState().session.errorOccurred) {
    return;
  }

  const focused = getFocusToRestore();
  showMessageModal({
    type: "warning",
    html: msg,
  });
  lastActiveElement = focused;
}

/**
 * Warns that an ongoing game will end soon because nobody has taken a turn, counting down until it
 * ends. Players get a button that keeps the game going.
 */
export function showIdleWarning(
  remainingMs: number,
  onKeepPlaying: (() => void) | undefined,
): void {
  if (store.getState().session.errorOccurred) {
    return;
  }

  const focused = getFocusToRestore();
  showMessageModal({
    type: "idle",
    deadline: Date.now() + remainingMs,
    canKeepPlaying: onKeepPlaying !== undefined,
  });
  lastActiveElement = focused;
  // Showing the modal closes any previous one, so the callback must be stored afterward.
  idleModalKeepPlaying = onKeepPlaying;
}

/** Keeps the game of the idle warning going. */
export function keepPlaying(): void {
  idleModalKeepPlaying?.();
  closeIdleWarning();
}

/** Closes the idle warning (and only it), for example after a turn keeps the game going. */
export function closeIdleWarning(): void {
  if (
    currentModal?.id === MESSAGE_MODAL_ID
    && store.getState().messageModal.modal?.type === "idle"
  ) {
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
  // An error stops the connection and can only be left by reloading.
  if (store.getState().session.errorOccurred) {
    onCancel?.();
    return;
  }

  const focused = getFocusToRestore();
  showMessageModal({
    type: "confirm",
    ...confirmation,
  });
  lastActiveElement = focused;

  // Showing the modal closes any previous one (and cancels its confirmation), so the new callbacks
  // must be stored afterward.
  confirmModalOnConfirm = onConfirm;
  confirmModalOnCancel = onCancel;
}

/** Confirms the action of the confirm modal. */
export function confirm(): void {
  const onConfirm = confirmModalOnConfirm;
  confirmModalOnConfirm = undefined;
  confirmModalOnCancel = undefined;
  closeModals();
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

  showMessageModal(
    {
      type: "error",
      cause,
      html:
        downtimeMessage === undefined
          ? msg
          : `${downtimeMessage}<br /><br />${msg}`,
    },
    false,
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
  showModal(`#${PROMPT_MODAL_ID}`, allowClose, true);
  store.dispatch(promptModalShown(prompt));
  // Showing the modal closes any previous one (and cancels its prompt), so the new callbacks must
  // be stored afterward.
  promptOnSubmit = onSubmit;
  promptOnCancel = onCancel;
}

/** Closes the prompt, and runs its function with the answer. */
export function submitPrompt(answer: string): void {
  const onSubmit = promptOnSubmit;
  promptOnSubmit = undefined;
  promptOnCancel = undefined;
  allowCloseModal = true;
  closeModals();
  onSubmit?.(answer);
}

/** Closes the prompt without an answer, even one that cannot otherwise be closed. */
export function cancelPrompt(): void {
  allowCloseModal = true;
  closeModals();
}

/** Shows the emote and emoji picker, with the focus in its search input. */
export function showEmojiModal(searchInput: HTMLInputElement): void {
  showModal(`#${EMOJI_MODAL_ID}`, true, true, () => {
    searchInput.focus();
  });
}

/**
 * Shows the menu of curated variants. `ready` moves the focus into it. When it closes, the focus
 * goes back to where it was, such as the variant dropdown.
 */
export function showCuratedVariantsModal(ready: () => void): void {
  const focused = getFocusToRestore();
  showModal(`#${CURATED_VARIANTS_MODAL_ID}`, true, true, ready);
  lastActiveElement = focused;
}

/** Closes the menu of curated variants (and only it), for example when Create Game closes. */
export function closeCuratedVariantsModal(): void {
  if (currentModal?.id === CURATED_VARIANTS_MODAL_ID) {
    closeModals();
  }
}

export function closeModals(): void {
  if (!allowCloseModal) {
    return;
  }

  currentModalScreen = undefined;
  downtimeMessage = undefined;
  idleModalKeepPlaying = undefined;
  if (currentModal?.id === MESSAGE_MODAL_ID) {
    store.dispatch(messageModalClosed());
  }
  if (currentModal?.id === PROMPT_MODAL_ID) {
    store.dispatch(promptModalClosed());
  }
  if (currentModal?.id === EMOJI_MODAL_ID) {
    store.dispatch(emojiPickerClosed());
  }
  if (currentModal !== undefined) {
    // The modal's content goes now, so a copy of it fades out with the dimming of the page.
    fadeOutModalCopy(currentModal);
    currentModal.classList.add("hidden");
    modalsContainer.append(currentModal);
    currentModal = undefined;
  }
  modalDialog.close();

  // Only the modal that recorded the element gives the focus back to it. Otherwise, a later modal
  // would move the focus to an element of another screen.
  const focused = lastActiveElement;
  lastActiveElement = undefined;
  if (focused?.isConnected === true) {
    focused.focus();
  }

  const onCancel = confirmModalOnCancel;
  confirmModalOnConfirm = undefined;
  confirmModalOnCancel = undefined;
  onCancel?.();

  const onPromptCancel = promptOnCancel;
  promptOnSubmit = undefined;
  promptOnCancel = undefined;
  onPromptCancel?.();
}

/**
 * The element that gets the focus back when the modal that is about to open closes. Call this
 * before the modal opens, and store the result after, because opening a modal closes the one before
 * it. When the new modal replaces another one, the focus is inside that one, so the new modal takes
 * over the element that it recorded.
 */
function getFocusToRestore(): HTMLElement | undefined {
  if (currentModal !== undefined) {
    return lastActiveElement;
  }
  return document.activeElement instanceof HTMLElement
    ? document.activeElement
    : undefined;
}

export function isModalVisible(): boolean {
  return currentModal !== undefined;
}

/** Shows a message modal. Its buttons focus themselves once it renders. */
function showMessageModal(modal: MessageModal, allowClose = true) {
  // A confirmation is about an action on the screen. The other messages, such as a warning, are
  // about the whole site. (The game screen closes its idle warning when it goes away.) A password
  // can be asked for at the start, before the login screen goes away.
  showModal(`#${MESSAGE_MODAL_ID}`, allowClose, modal.type === "confirm");
  store.dispatch(messageModalShown(modal));
}

/** `ofScreen` is whether the modal belongs to the screen that shows now, and closes with it. */
function showModal(
  selector: string,
  allowClose: boolean,
  ofScreen: boolean,
  ready?: () => void,
) {
  // A new modal replaces the one before it, even one that the player cannot close, such as the
  // prompt for a card's identity. Otherwise, that one would stay in the dialog beside the new one.
  allowCloseModal = true;
  closeModals();

  const element = getHtmlElement(selector);

  currentModal = element;
  currentModalScreen = ofScreen ? store.getState().session.screen : undefined;
  allowCloseModal = allowClose;

  element.classList.add("modal");
  element.classList.remove("hidden");
  modalDialog.append(element);
  setModalFade();
  modalDialog.showModal();
  ready?.();
}

function getModalFadeMilliseconds(): number {
  return store.getState().session.settings.reducedMotion
    ? 0
    : MODAL_FADE_MILLISECONDS;
}

/**
 * Sets how long the modal fades, which the stylesheet reads. The setting can change at any time.
 */
function setModalFade() {
  modalDialog.style.setProperty(
    "--modal-fade",
    `${getModalFadeMilliseconds()}ms`,
  );
}

/**
 * Leaves a copy of a modal that is about to close, which fades out in the dialog while the dialog's
 * backdrop fades out. The copy cannot be clicked or focused, and it has no IDs, so that the page
 * does not find it instead of the modal.
 */
function fadeOutModalCopy(modal: HTMLElement) {
  setModalFade();
  const duration = getModalFadeMilliseconds();
  if (duration === 0 || !modalDialog.open) {
    return;
  }

  const copy = modal.cloneNode(true) as HTMLElement;
  for (const element of [copy, ...copy.querySelectorAll("[id]")]) {
    element.removeAttribute("id");
  }
  copy.setAttribute("aria-hidden", "true");
  copy.setAttribute("inert", "");
  copy.style.pointerEvents = "none";
  copy.scrollTop = modal.scrollTop;
  modalDialog.append(copy);

  const opacity = Number(getComputedStyle(modal).opacity);
  const animation = copy.animate([{ opacity }, { opacity: 0 }], {
    duration,
    easing: "ease-in",
    fill: "forwards",
  });
  function remove() {
    copy.remove();
  }
  animation.addEventListener("finish", remove);
  animation.addEventListener("cancel", remove);
}
