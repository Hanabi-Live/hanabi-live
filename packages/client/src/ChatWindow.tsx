// The window that holds the chat while it is popped out (see "chatWindow.ts"). It belongs to the
// page and not to the game screen, so that it stays open from one game to the next.

import { CHAT_WINDOW_ID } from "@hanabi-live/client-core/Tooltip.ts";
import type { ChatRoom } from "@hanabi-live/client-core/chatDraftsSlice.ts";
import type { RootState } from "@hanabi-live/client-core/store.ts";
import { useAppSelector } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { GameChatBox } from "@hanabi-live/client-game/GameChatBox.tsx";
import {
  CHAT_BOX_CLASSES,
  CHAT_BOX_COLORS,
} from "@hanabi-live/client-game/newUi/chatBoxStyles.ts";
import {
  chatWindowClosed,
  focusChatWindow,
  getChatWindow,
} from "@hanabi-live/client-game/newUi/chatWindow.ts";
import { LobbyChat } from "@hanabi-live/client-lobby/chat/LobbyChat.tsx";
import { acceptOptionsFromGuest } from "@hanabi-live/client-lobby/createGame.ts";
import { PregameChat } from "@hanabi-live/client-lobby/pregame/PregameChat.tsx";
import { PROJECT_NAME } from "@hanabi-live/data";
import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

const WINDOW_TITLES = {
  lobby: "Lobby Chat",
  pregame: "Pre-game Chat",
  game: "Game Chat",
} as const satisfies Record<ChatRoom, string>;

/** The chat of the screen that shows. A solo replay has no chat, so it gives the lobby's. */
function selectRoom({ session, game }: RootState): ChatRoom {
  switch (session.screen) {
    case Screen.PreGame: {
      return "pregame";
    }

    case Screen.Game: {
      const { current } = game;
      return current?.finished === true && current.replay.shared === undefined
        ? "lobby"
        : "game";
    }

    default: {
      return "lobby";
    }
  }
}

/**
 * Gives the chat window the page's stylesheets and theme, and an element for the chat box. Returns
 * the element and a function that stops following the page's theme.
 */
function setUpChatWindow(chatWindow: Window): {
  readonly container: HTMLElement;
  readonly stop: () => void;
} {
  const chatDocument = chatWindow.document;
  chatDocument.head.replaceChildren(
    ...[
      ...document.head.querySelectorAll(
        'link[rel~="stylesheet"], link[rel~="icon"], style',
      ),
    ].map((element) => element.cloneNode(true)),
  );

  // The colors of the chat box do not change with the theme, but its scroll bars and tooltips do.
  function copyTheme() {
    const { theme } = document.documentElement.dataset;
    if (theme === undefined) {
      delete chatDocument.documentElement.dataset["theme"];
    } else {
      chatDocument.documentElement.dataset["theme"] = theme;
    }
  }
  copyTheme();
  const themeObserver = new MutationObserver(copyTheme);
  themeObserver.observe(document.documentElement, {
    attributeFilter: ["data-theme"],
  });

  const container = chatDocument.createElement("div");
  container.id = CHAT_WINDOW_ID;
  container.className =
    "tw:fixed tw:inset-0 tw:bg-game-panel tw:text-game-text tw:select-none";
  chatDocument.body.replaceChildren(container);
  return {
    container,
    stop: () => {
      themeObserver.disconnect();
    },
  };
}

export function ChatWindow(): React.ReactNode {
  const poppedOut = useAppSelector((state) => state.newUi.chatPoppedOut);
  const [container, setContainer] = useState<HTMLElement>();

  useLayoutEffect(() => {
    const chatWindow = getChatWindow();
    if (!poppedOut || chatWindow === undefined) {
      return undefined;
    }

    const { container: newContainer, stop } = setUpChatWindow(chatWindow);
    setContainer(newContainer);
    // The player closed the window, or reloaded it.
    chatWindow.addEventListener("pagehide", chatWindowClosed);
    // The window would stay open with nothing in it after we leave or reload the page.
    function closeChatWindow() {
      chatWindow!.close();
    }
    window.addEventListener("pagehide", closeChatWindow);

    return () => {
      stop();
      setContainer(undefined);
      chatWindow.removeEventListener("pagehide", chatWindowClosed);
      window.removeEventListener("pagehide", closeChatWindow);
    };
  }, [poppedOut]);

  return poppedOut && container !== undefined
    ? createPortal(<ChatWindowContents container={container} />, container)
    : undefined;
}

function ChatWindowContents({
  container,
}: {
  readonly container: HTMLElement;
}): React.JSX.Element {
  const room = useAppSelector(selectRoom);

  useLayoutEffect(() => {
    focusChatWindow(true);
  }, []);

  // The player can keep typing in the window when it changes to another chat. The focus does not
  // move to the window from the page.
  useLayoutEffect(() => {
    const chatDocument = container.ownerDocument;
    chatDocument.title = `${WINDOW_TITLES[room]} - ${PROJECT_NAME}`;
    if (chatDocument.hasFocus()) {
      chatDocument.querySelector("textarea")?.focus();
    }
  }, [container, room]);

  return (
    <section
      // Only the chats of a table have a row below the input, which says who is typing.
      className={`tw:flex tw:flex-col ${CHAT_BOX_CLASSES.join(" ")} ${room === "lobby" ? "tw:pb-4!" : ""}`}
      style={CHAT_BOX_COLORS}
    >
      <RoomChat room={room} />
    </section>
  );
}

/** The emoji picker opens only in the page's own window, so the chat has no button for it. */
function RoomChat({ room }: { readonly room: ChatRoom }): React.JSX.Element {
  switch (room) {
    case "lobby": {
      return <LobbyChat emojiPicker={false} />;
    }

    case "pregame": {
      return <PregameChat emojiPicker={false} />;
    }

    case "game": {
      return (
        <GameChatBox
          emojiPicker={false}
          onAcceptSuggestion={acceptOptionsFromGuest}
        />
      );
    }
  }
}
