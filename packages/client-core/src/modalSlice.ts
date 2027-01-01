// The modal that is open, if any. "modals.ts" opens and closes it, and keeps the functions that its
// buttons run, since functions cannot go in the store. "ModalHost.tsx" draws it.

import type { ServerEventData, TableId } from "@hanabi-live/data";
import type { Rank, SuitRankTuple } from "@hanabi-live/game";
import type { PayloadAction } from "@reduxjs/toolkit";
import { createSlice } from "@reduxjs/toolkit";
import type { ChatRoom } from "./chatDraftsSlice.ts";
import type { Screen } from "./types/Screen.ts";

/**
 * Why the error modal shows: the server closed the connection ("disconnected"), the server stopped
 * and the client waits for it to come back ("maintenance"), or something on this page failed
 * ("failed").
 */
export type ErrorCause = "disconnected" | "maintenance" | "failed";

/** A question that asks the user to confirm an action that can go wrong. */
export interface Confirmation {
  readonly title: string;
  readonly description: string;

  /** The name of the action, such as "Play anyway". */
  readonly confirmText: string;
}

/** A warning, an error, a question, or a request for the password of a table. */
export type MessageModal =
  | {
      readonly type: "warning";

      /** It can hold markup from the server and the client. */
      readonly html: string;
    }
  | {
      readonly type: "error";

      /** It can hold markup, such as a formatted stack trace. */
      readonly html: string;
      readonly cause: ErrorCause;
    }
  | {
      readonly type: "idle";

      /** When the game ends, in milliseconds since the epoch. */
      readonly deadline: number;

      /** Whether we can keep the game going, which only players can do. */
      readonly canKeepPlaying: boolean;
    }
  | ({
      readonly type: "confirm";
    } & Confirmation)
  | {
      readonly type: "password";
      readonly tableId: TableId;

      /** Our other unstarted table, which we leave when we send the join. */
      readonly leaveTableId?: TableId;
    };

/** A modal that asks for a choice, a number, or a card. */
export type PromptModal =
  | {
      /** A button for each option. The answer is the option's text. */
      readonly type: "choice";
      readonly title: string;
      readonly description?: string;
      readonly options: readonly string[];
    }
  | {
      /** A number input. The answer is the text of the input. */
      readonly type: "number";
      readonly title: string;
      readonly description: string | undefined;

      /** The value that the input changes, shown above it. */
      readonly current:
        { readonly label: string; readonly value: string } | undefined;
      readonly label: string;
      readonly value: string;
      readonly min: string | undefined;
      readonly max: string | undefined;
    }
  | {
      /** The cards of the variant, to pick one from. The answer is the text of the card. */
      readonly type: "morph";
      readonly description: string;
      readonly variantRecipe: string;
      readonly startSuitIndex: number;
      readonly startRank: Rank;

      /** The cards that the card can be, which show brighter than the others. */
      readonly possibilities: readonly SuitRankTuple[];
    };

/** What a modal shows. */
export type ModalContent =
  | { readonly kind: "message"; readonly message: MessageModal }
  | { readonly kind: "prompt"; readonly prompt: PromptModal }

  /** The emote and emoji picker, which adds to the draft of this chat. */
  | { readonly kind: "emoji"; readonly room: ChatRoom }

  /** The menu of curated variants of Create Game, which marks the variant of the form. */
  | { readonly kind: "curatedVariants"; readonly recipe: string }

  /** The variants that "/findvariant" offers. */
  | {
      readonly kind: "findVariant";
      readonly choices: ServerEventData["variantChoices"];
    };

interface OpenModal {
  /** Each modal has its own ID, so that it starts again, even after a modal of the same kind. */
  readonly id: number;
  readonly content: ModalContent;

  /** Whether Escape, a click beside the modal, or a new modal can close it. */
  readonly allowClose: boolean;

  /**
   * The screen that the modal belongs to. It closes when that screen goes away. It is undefined for
   * a modal about the whole site, such as a warning or an error.
   */
  readonly screen: Screen | undefined;
}

interface ModalState {
  readonly open: OpenModal | undefined;

  /** The ID of the last modal shown. */
  readonly lastId: number;
}

const initialState: ModalState = {
  open: undefined,
  lastId: 0,
};

const modalSlice = createSlice({
  name: "modal",
  initialState,
  reducers: {
    // A new state, because a draft cannot hold the read-only arrays of a prompt.
    modalShown: (state, action: PayloadAction<Omit<OpenModal, "id">>) => ({
      open: {
        ...action.payload,
        id: state.lastId + 1,
      },
      lastId: state.lastId + 1,
    }),
    modalClosed(state) {
      state.open = undefined;
    },
  },
});

export const { modalShown, modalClosed } = modalSlice.actions;
export const modalReducer = modalSlice.reducer;

/** The message modal that is open, if any. */
export function selectMessageModal(state: {
  readonly modal: ModalState;
}): MessageModal | undefined {
  const content = state.modal.open?.content;
  return content?.kind === "message" ? content.message : undefined;
}
