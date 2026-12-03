import { JSDOM } from "jsdom";
import { afterAll, beforeAll, expect, test, vi } from "vitest";

const dom = new JSDOM(`<!doctype html><body>
  <dialog id="modal-dialog"></dialog>
  <div id="modals-container">
    <div id="message-modal"></div>
    <div id="prompt-modal"></div>
    <div id="emoji-modal"><input id="emoji-search" /></div>
  </div>
</body>`);
// The "jsdom" library does not open or close dialogs.
const { HTMLDialogElement } = dom.window;
HTMLDialogElement.prototype.showModal = function showModal(
  this: HTMLDialogElement,
) {
  this.open = true;
};
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
  if (!this.open) {
    return;
  }

  this.open = false;
  this.dispatchEvent(new dom.window.Event("close"));
};

// Nor does it play animations. A copy of a closing modal goes when its fade-out finishes.
dom.window.HTMLElement.prototype.animate = function animate(this: HTMLElement) {
  const animation = new dom.window.EventTarget();
  queueMicrotask(() => {
    animation.dispatchEvent(new dom.window.Event("finish"));
  });
  return animation as unknown as Animation;
};

const domGlobals = {
  document: dom.window.document,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  HTMLDialogElement,
  HTMLElement: dom.window.HTMLElement,
};
const savedGlobals = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  for (const [name, value] of Object.entries(domGlobals)) {
    savedGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value,
      writable: true,
    });
  }
});

afterAll(() => {
  for (const [name, descriptor] of savedGlobals) {
    if (descriptor === undefined) {
      Reflect.deleteProperty(globalThis, name);
    } else {
      Object.defineProperty(globalThis, name, descriptor);
    }
  }
});

vi.mock("./Globals.ts", () => ({
  globals: {
    errorOccurred: false,
  },
}));

function getMessageModal() {
  return dom.window.document.querySelector("#message-modal");
}

// This must run before the error test, whose error modal cannot be closed.
test("the idle warning only lets players keep the game going", async () => {
  const modals = await import("./modals.ts");
  const { store } = await import("./store.ts");

  modals.showIdleWarning(299_000, undefined);
  expect(getMessageModal()?.parentElement?.id).toBe("modal-dialog");
  expect(store.getState().messageModal.modal).toMatchObject({
    type: "idle",
    canKeepPlaying: false,
  });

  const keepPlaying = vi.fn<() => void>();
  modals.showIdleWarning(299_000, keepPlaying);
  expect(store.getState().messageModal.modal).toMatchObject({
    canKeepPlaying: true,
  });
  modals.keepPlaying();
  expect(keepPlaying).toHaveBeenCalledTimes(1);
  expect(getMessageModal()?.parentElement?.id).toBe("modals-container");
  expect(store.getState().messageModal.modal).toBeUndefined();
});

const CONFIRMATION = {
  title: "Title",
  description: "Description",
  confirmText: "OK",
} as const;

test("a confirmation runs exactly one of its callbacks", async () => {
  const modals = await import("./modals.ts");
  modals.init();
  const { document } = dom.window;
  const modalDialog =
    document.querySelector<HTMLDialogElement>("#modal-dialog")!;

  const onConfirm = vi.fn<() => void>();
  const onCancel = vi.fn<() => void>();
  modals.askForConfirmation(CONFIRMATION, onConfirm, onCancel);
  modals.confirm();
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(onCancel).not.toHaveBeenCalled();

  // Dismissing the modal in any way cancels, and a modal opened right after another one closes
  // stays visible.
  const onConfirm2 = vi.fn<() => void>();
  const onCancel2 = vi.fn<() => void>();
  modals.askForConfirmation(CONFIRMATION, onConfirm2, onCancel2);
  expect(modalDialog.open).toBe(true);

  // Escape closes the modal without also reaching the screen behind it.
  const screenKeydown = vi.fn<() => void>();
  document.addEventListener("keydown", screenKeydown);
  document.dispatchEvent(
    new dom.window.KeyboardEvent("keydown", { key: "Escape" }),
  );
  document.removeEventListener("keydown", screenKeydown);
  expect(screenKeydown).not.toHaveBeenCalled();
  expect(onConfirm2).not.toHaveBeenCalled();
  expect(onCancel2).toHaveBeenCalledTimes(1);
  expect(onConfirm).toHaveBeenCalledTimes(1);
});

test("the modals of a screen close when the screen goes away", async () => {
  const modals = await import("./modals.ts");
  const { store } = await import("./store.ts");
  const { screenChanged } = await import("./sessionSlice.ts");
  const { Screen } = await import("./types/Screen.ts");
  store.dispatch(screenChanged(Screen.Game));

  // The prompt for a card's identity in a hypothetical cannot be closed, and its answer would
  // change a card of a game that is no longer open.
  const onSubmit = vi.fn<(answer: string) => void>();
  const onCancel = vi.fn<() => void>();
  modals.showPrompt(
    {
      type: "morph",
      description: "Description",
      variantRecipe: "No Variant",
      startSuitIndex: 0,
      startRank: 1,
      possibilities: [],
    },
    onSubmit,
    onCancel,
    false,
  );
  store.dispatch(screenChanged(Screen.Lobby));
  expect(modals.isModalVisible()).toBe(false);
  expect(store.getState().promptModal.prompt).toBeUndefined();
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onSubmit).not.toHaveBeenCalled();

  store.dispatch(screenChanged(Screen.Game));
  const onConfirm = vi.fn<() => void>();
  const onConfirmCancel = vi.fn<() => void>();
  modals.askForConfirmation(CONFIRMATION, onConfirm, onConfirmCancel);
  store.dispatch(screenChanged(Screen.Lobby));
  expect(modals.isModalVisible()).toBe(false);
  expect(onConfirmCancel).toHaveBeenCalledTimes(1);
  expect(onConfirm).not.toHaveBeenCalled();

  // The start of the game hides the pre-game chat. Its picker would add to an input that we cannot
  // see.
  store.dispatch(screenChanged(Screen.PreGame));
  modals.showEmojiModal(
    dom.window.document.querySelector<HTMLInputElement>("#emoji-search")!,
  );
  store.dispatch(screenChanged(Screen.Game));
  expect(modals.isModalVisible()).toBe(false);

  // A warning is about the whole site, so it stays.
  modals.showWarning("Warning");
  store.dispatch(screenChanged(Screen.Game));
  expect(modals.isModalVisible()).toBe(true);
  modals.closeModals();
});

test("only the modal that recorded the focused element gives the focus back", async () => {
  const modals = await import("./modals.ts");
  const { document } = dom.window;
  const lobbyInput = document.createElement("input");
  const tableInput = document.createElement("input");
  document.body.append(lobbyInput, tableInput);

  lobbyInput.focus();
  modals.showWarning("Warning");
  modals.closeModals();
  expect(document.activeElement).toBe(lobbyInput);

  // A later close does not move the focus back to the element of the warning.
  tableInput.focus();
  modals.closeModals();
  expect(document.activeElement).toBe(tableInput);

  lobbyInput.remove();
  tableInput.remove();
});

test("a warning shown after an error does not replace the error modal", async () => {
  const modals = await import("./modals.ts");
  const { store } = await import("./store.ts");
  modals.showError("The connection was rejected.");
  // The "warning" command opens its modal after a delay, so it can arrive after an error.
  modals.showWarning("A late warning.");
  expect(store.getState().messageModal.modal?.type).toBe("error");
  modals.closeModals();
  expect(getMessageModal()?.parentElement?.id).toBe("modal-dialog");
  expect(store.getState().messageModal.modal?.type).toBe("error");
});
