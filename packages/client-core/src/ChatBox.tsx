// The parts that the lobby chat, the pre-game chat, and the game chat share.

import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { getLengthCounterPadding, LengthCounter } from "./LengthCounter.tsx";
import type { ChatRoom } from "./chatDraftsSlice.ts";
import { CHAT_INPUT_ID } from "./chatDraftsSlice.ts";
import { CHAT_LENGTH_LIMIT, onChatInput, onChatKeyDown } from "./chatInput.ts";
import type { SuggestedSettings } from "./chatKind.ts";
import type { ChatSegment, ChatTextOptions } from "./chatText.ts";
import { chatSegments } from "./chatText.ts";
import { NO_BREAK_SPACE } from "./constants.ts";
import { getFadeTimeMs } from "./elementVisibility.ts";
import { showEmojiModal } from "./modals.ts";
import { useAppSelector } from "./store.ts";
import { tooltipRef } from "./tooltipRef.ts";
import { copyStringToClipboard } from "./utils.ts";

/** How far from the bottom the chat can be scrolled and still count as at the bottom. */
const AT_BOTTOM_EPSILON_PIXELS = 2;

/** The options that a player proposes go on their own lines, under the first line. */
const CONTINUATION_LINE_CLASSES = "tw:block tw:pl-13";

/** A part of a chat line that the client writes itself, in place of a message's text. */
export type LocalPart =
  | string
  | { readonly code: string }

  /** A button that copies text to the clipboard. */
  | { readonly copy: string; readonly label: string };

export interface ChatLine {
  /** Identifies the line on this page only. */
  readonly key: number;

  /** The database ID of a lobby message, which a moderator can delete. */
  readonly chatId?: number;

  /**
   * Identifies a message that the server sent, so that a list of past messages does not add it
   * again. The server sends the lists again after each reconnect.
   */
  readonly historyId?: string;

  /**
   * Whether the line is a notice that the server sends with the lobby's past messages, such as its
   * message of the day. The next list of past messages replaces it.
   */
  readonly intro?: boolean;

  /** Whether the line arrived live, so it fades in. Lines from the history do not. */
  readonly fadeIn: boolean;

  /** When the message was sent, as "HH:MM". */
  readonly time: string;

  /** The other person of a private message. */
  readonly privateMessage?: {
    readonly direction: "from" | "to";
    readonly name: string;
  };

  /** The person who wrote a public message. */
  readonly author?: string;

  /** Whether the server wrote the message. */
  readonly fromServer: boolean;

  /** The text, where a newline starts a new line. */
  readonly text: string;

  /** What the client wrote itself, in place of the text. */
  readonly localParts?: readonly LocalPart[];

  /** The color of a line that the client wrote itself. */
  readonly tone?: "info" | "error";

  /** Whether "@/command@" in the text is a command that a click puts in the chat input. */
  readonly commands?: boolean;

  /** What a button in the line applies to the table, in a suggestion to its owner. */
  readonly suggestion?: SuggestedSettings;
}

/** The lines of a chat. New lines scroll it down only if it is already at the bottom. */
export function ChatTextBox({
  id,
  lines,
  onAcceptSuggestion,
  onClick,
}: {
  readonly id: string;
  readonly lines: readonly ChatLine[];

  /** Applies the settings that the server suggests, when the owner of a table clicks its button. */
  readonly onAcceptSuggestion: (suggestion: SuggestedSettings) => void;
  readonly onClick?: React.MouseEventHandler<HTMLDivElement>;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);

  // Then the lines do not move while someone reads older ones.
  const atBottomRef = useRef(true);
  const scrollTopRef = useRef(0);
  useLayoutEffect(() => {
    if (atBottomRef.current) {
      scrollToBottom(ref.current!);
    }
  }, [lines]);

  // A narrower box wraps the lines onto more lines, so it stays at the bottom if it was there.
  useEffect(() => {
    const element = ref.current!;
    const observer = new ResizeObserver(() => {
      if (atBottomRef.current) {
        scrollToBottom(element);
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <div
      // The game screen of the New UI lets no text be selected, but players copy text from the
      // chat.
      className="tw:mb-4 tw:min-h-0 tw:flex-1 tw:overflow-y-auto tw:border tw:border-solid tw:border-border tw:bg-(--chat-bg) tw:px-2 tw:wrap-break-word tw:select-text"
      id={id}
      onClick={onClick}
      onScroll={(event) => {
        const { clientHeight, scrollHeight, scrollTop } = event.currentTarget;
        const atBottom =
          Math.abs(clientHeight + scrollTop - scrollHeight)
          < AT_BOTTOM_EPSILON_PIXELS;
        // Only a scroll up leaves the bottom. The event of a scroll down can come after the box got
        // shorter, such as when the replay controls open. Then the box is no longer at the bottom,
        // but it was when it scrolled, so it must stay there.
        const scrolledDown = scrollTop > scrollTopRef.current;
        scrollTopRef.current = scrollTop;
        atBottomRef.current = atBottom || (scrolledDown && atBottomRef.current);
      }}
      ref={ref}
    >
      {lines.map((line) => (
        <ChatLineView
          key={line.key}
          line={line}
          onAcceptSuggestion={onAcceptSuggestion}
        />
      ))}
    </div>
  );
}

/**
 * A line of a chat. The lines do not change, so a new line draws only itself. The lobby chat keeps
 * every line, and drawing them all again for each message made the game stutter.
 */
const ChatLineView = memo(
  ({
    line,
    onAcceptSuggestion,
  }: {
    readonly line: ChatLine;
    readonly onAcceptSuggestion: (suggestion: SuggestedSettings) => void;
  }) => {
    const ref = useRef<HTMLSpanElement>(null);
    useEffect(() => {
      const duration = getFadeTimeMs();
      if (line.fadeIn && duration > 0) {
        ref.current!.animate([{ opacity: 0 }, { opacity: 1 }], duration);
      }
    }, [line.fadeIn]);

    const { privateMessage, author } = line;
    return (
      <span
        className="tw:block"
        data-chat-id={line.chatId}
        data-key={line.key}
        ref={ref}
      >
        [{line.time}]{`${NO_BREAK_SPACE} `}
        {privateMessage !== undefined && (
          <>
            <span className="tw:text-error">
              [PM {privateMessage.direction}{" "}
              <strong>{privateMessage.name}</strong>]
            </span>
            {`${NO_BREAK_SPACE} `}
          </>
        )}
        {author !== undefined && (
          <>
            &lt;<strong>{author}</strong>&gt;{`${NO_BREAK_SPACE} `}
          </>
        )}
        <ChatLineBody line={line} onAcceptSuggestion={onAcceptSuggestion} />
      </span>
    );
  },
);

function ChatLineBody({
  line,
  onAcceptSuggestion,
}: {
  readonly line: ChatLine;
  readonly onAcceptSuggestion: (suggestion: SuggestedSettings) => void;
}): React.JSX.Element {
  if (line.suggestion !== undefined) {
    return (
      <span className={CONTINUATION_LINE_CLASSES}>
        <SuggestionButton
          onAccept={onAcceptSuggestion}
          suggestion={line.suggestion}
        />
      </span>
    );
  }

  const options = {
    commands: line.commands,
    notice: line.fromServer,
  };
  const body =
    line.localParts === undefined ? (
      <>
        {line.text.split("\n").map((text, i) =>
          i === 0 ? (
            <Segments key={i} segments={chatSegments(text, options)} />
          ) : (
            <span className={CONTINUATION_LINE_CLASSES} key={i}>
              <Segments segments={chatSegments(text, options)} />
            </span>
          ),
        )}
      </>
    ) : (
      <LocalParts options={options} parts={line.localParts} />
    );

  switch (line.tone) {
    case undefined: {
      // Messages from the server are quieter than the players' messages, so that the conversation
      // stands out.
      return line.fromServer ? (
        <span className="tw:text-text-faint tw:italic">{body}</span>
      ) : (
        body
      );
    }

    case "info": {
      return <span className="tw:text-green-text">{body}</span>;
    }

    case "error": {
      return <span className="tw:text-error">{body}</span>;
    }
  }
}

function LocalParts({
  parts,
  options,
}: {
  readonly parts: readonly LocalPart[];
  readonly options: ChatTextOptions;
}): React.JSX.Element {
  return <>{parts.map((part, i) => localPartElement(part, i, options))}</>;
}

function localPartElement(
  part: LocalPart,
  key: number,
  options: ChatTextOptions,
): React.JSX.Element {
  if (typeof part === "string") {
    return <Segments key={key} segments={chatSegments(part, options)} />;
  }
  if ("code" in part) {
    return <code key={key}>{part.code}</code>;
  }
  return (
    <button
      className="button small alt"
      key={key}
      onClick={() => {
        copyStringToClipboard(part.copy).catch((error: unknown) => {
          console.error("Failed to copy to the clipboard:", error);
        });
      }}
      type="button"
    >
      <strong>{part.label}</strong>
    </button>
  );
}

function Segments({
  segments,
}: {
  readonly segments: readonly ChatSegment[];
}): React.JSX.Element {
  return <>{segments.map(segmentElement)}</>;
}

function segmentElement(segment: ChatSegment, key: number): React.ReactNode {
  switch (segment.type) {
    case "text": {
      return segment.text;
    }

    case "link": {
      return (
        <a
          href={segment.href}
          key={key}
          rel="noopener noreferrer"
          target="_blank"
        >
          {segment.text}
        </a>
      );
    }

    case "command": {
      // The pre-game chat puts the command in its input when it is clicked.
      return (
        <a className="suggestion" href="#" key={key}>
          {segment.command}
        </a>
      );
    }

    case "emote": {
      return (
        <img
          alt={segment.name}
          className="chat-emote"
          key={key}
          ref={tooltipRef(segment.name)}
          src={segment.src}
        />
      );
    }

    case "notice": {
      return (
        <span className="tw:text-error" key={key}>
          {segment.text}
        </span>
      );
    }
  }
}

/** A button that applies the settings that the server suggests to the owner of a table. */
function SuggestionButton({
  onAccept,
  suggestion,
}: {
  readonly onAccept: (suggestion: SuggestedSettings) => void;
  readonly suggestion: SuggestedSettings;
}) {
  const [applied, setApplied] = useState(false);

  return (
    <button
      className="button small alt"
      disabled={applied}
      onClick={() => {
        onAccept(suggestion);
        setApplied(true);
      }}
      type="button"
    >
      {applied ? "applied" : "click to apply the suggestion"}
    </button>
  );
}

/**
 * Says who is typing. The names and the verb are in separate spans, so that a narrow chat can
 * shorten the names and still show the verb.
 */
export function TypingMessage({
  typing,
}: {
  readonly typing: readonly string[];
}): React.JSX.Element | null {
  switch (typing.length) {
    case 0: {
      return null;
    }

    case 1: {
      return (
        <>
          <span>
            <strong>{typing[0]}</strong>
          </span>
          <span> is typing...</span>
        </>
      );
    }

    case 2: {
      return (
        <>
          <span>
            <strong>{typing[0]}</strong> and <strong>{typing[1]}</strong>
          </span>
          <span> are typing...</span>
        </>
      );
    }

    case 3: {
      return (
        <>
          <span>
            <strong>{typing[0]}</strong>, <strong>{typing[1]}</strong>, and{" "}
            <strong>{typing[2]}</strong>
          </span>
          <span> are typing...</span>
        </>
      );
    }

    default: {
      return <span>Several people are typing...</span>;
    }
  }
}

/**
 * The input of a chat, with a button that opens the emoji picker. It shows the chat's draft. It is
 * a text area that wraps a long message onto more lines, instead of a one-line input that scrolls
 * sideways: Chrome can scroll such an input a pixel short, which hides the caret at the end.
 */
export function ChatInput({
  room,
  ref: givenRef,
  emojiPicker = true,
}: {
  readonly room: ChatRoom;

  /** For a screen that also needs the input, such as to focus it. */
  readonly ref?: React.RefObject<HTMLTextAreaElement | null>;

  /** Whether the input has the button. The picker opens only in the page's own window. */
  readonly emojiPicker?: boolean;
}): React.JSX.Element {
  const ownRef = useRef<HTMLTextAreaElement>(null);
  const ref = givenRef ?? ownRef;
  const text = useAppSelector((state) => state.chatDrafts[room]);
  const counterPadding = getLengthCounterPadding(
    CHAT_LENGTH_LIMIT,
    text,
    emojiPicker,
  );

  return (
    <div className="tw:relative">
      {/* It grows with its text, up to four lines, and then scrolls. With one line, it is as tall
          as the site's other inputs (3em). */}
      <textarea
        autoComplete="off"
        className={`tw:block tw:max-h-[calc(3lh_+_3em)] tw:resize-none tw:py-[calc((3em_-_1lh)/2_-_1px)] tw:[field-sizing:content] ${emojiPicker ? "tw:pr-10" : ""}`}
        id={CHAT_INPUT_ID[room]}
        onChange={(event) => {
          onChatInput(event.currentTarget, room);
        }}
        onKeyDown={(event) => {
          onChatKeyDown(event.currentTarget, room, event.nativeEvent);
        }}
        placeholder="Chat"
        ref={ref}
        rows={1}
        style={
          counterPadding === undefined
            ? undefined
            : { paddingRight: counterPadding }
        }
        value={text}
      />
      {emojiPicker && (
        <button
          className="tw:absolute tw:top-1/2 tw:right-4 tw:-translate-y-1/2 tw:cursor-pointer tw:border-none tw:bg-transparent tw:p-0 tw:text-text-label tw:hover:text-text"
          onClick={() => {
            showEmojiModal(room);
          }}
          ref={tooltipRef("Emote picker")}
          type="button"
        >
          <i className="fas fa-face-smile tw:text-[1.6em]" />
        </button>
      )}
      <LengthCounter
        besideButton={emojiPicker}
        input={ref}
        limit={CHAT_LENGTH_LIMIT}
        text={text}
      />
    </div>
  );
}

export function scrollToBottom(element: HTMLElement): void {
  element.scrollTop = element.scrollHeight;
}
