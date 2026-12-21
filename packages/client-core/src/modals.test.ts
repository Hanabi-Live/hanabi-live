// @vitest-environment jsdom

import { tableIdSchema } from "@hanabi-live/data";
import { expect, test, vi } from "vitest";
import { selectMessageModal } from "./modalSlice.ts";
import * as modals from "./modals.ts";
import { screenChanged } from "./sessionSlice.ts";
import { store } from "./store.ts";
import { Screen } from "./types/Screen.ts";

vi.mock("./Globals.ts", () => ({
  globals: {
    errorOccurred: false,
  },
}));

modals.init();

// This must run before the error test, whose error modal cannot be closed.
test("the idle warning only lets players keep the game going", () => {
  modals.showIdleWarning(299_000, undefined);
  expect(selectMessageModal(store.getState())).toMatchObject({
    type: "idle",
    canKeepPlaying: false,
  });

  const keepPlaying = vi.fn<() => void>();
  modals.showIdleWarning(299_000, keepPlaying);
  expect(selectMessageModal(store.getState())).toMatchObject({
    canKeepPlaying: true,
  });
  modals.keepPlaying();
  expect(keepPlaying).toHaveBeenCalledTimes(1);
  expect(store.getState().modal.open).toBeUndefined();
});

const CONFIRMATION = {
  title: "Title",
  description: "Description",
  confirmText: "OK",
} as const;

test("a confirmation runs exactly one of its callbacks", () => {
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
  expect(modals.isModalVisible()).toBe(true);

  // Escape closes the modal without also reaching the screen behind it.
  const screenKeydown = vi.fn<() => void>();
  document.addEventListener("keydown", screenKeydown);
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  document.removeEventListener("keydown", screenKeydown);
  expect(screenKeydown).not.toHaveBeenCalled();
  expect(onConfirm2).not.toHaveBeenCalled();
  expect(onCancel2).toHaveBeenCalledTimes(1);
  expect(onConfirm).toHaveBeenCalledTimes(1);
});

test("the modals of a screen close when the screen goes away", () => {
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
  expect(store.getState().modal.open).toBeUndefined();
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
  modals.showEmojiModal("pregame");
  store.dispatch(screenChanged(Screen.Game));
  expect(modals.isModalVisible()).toBe(false);

  // A warning is about the whole site, so it stays.
  modals.showWarning("Warning");
  store.dispatch(screenChanged(Screen.Game));
  expect(modals.isModalVisible()).toBe(true);
  modals.closeModals();
});

test("only the modal that recorded the focused element gives the focus back", () => {
  const lobbyInput = document.createElement("input");
  const tableInput = document.createElement("input");
  document.body.append(lobbyInput, tableInput);

  lobbyInput.focus();
  modals.showWarning("Warning");
  modals.closeModals();
  expect(modals.takeFocusAfterClose()).toBe(lobbyInput);

  // A later close does not move the focus back to the element of the warning.
  tableInput.focus();
  modals.closeModals();
  expect(modals.takeFocusAfterClose()).toBeUndefined();

  lobbyInput.remove();
  tableInput.remove();
});

test("a message shown after an error does not replace the error modal", () => {
  modals.showError("The connection was rejected.");
  // The "warning" command opens its modal after a delay, so it can arrive after an error.
  modals.showWarning("A late warning.");
  expect(selectMessageModal(store.getState())?.type).toBe("error");
  modals.askForPassword(tableIdSchema.parse(1));
  expect(selectMessageModal(store.getState())?.type).toBe("error");
  modals.closeModals();
  expect(selectMessageModal(store.getState())?.type).toBe("error");
});
