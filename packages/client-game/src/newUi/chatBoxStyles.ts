// How the New UI shows a chat box, in its chat panel and in the chat window.

/**
 * The chat box's stylesheet uses the site's colors. The chat panel and the chat window give the box
 * the game screen's colors where they differ. A color such as "--chat-bg" that refers to another
 * one gets its value on the page's root, so they set it too.
 */
export const CHAT_BOX_COLORS = {
  // The messages sit in a dark well, so that the light text stands out from the green.
  "--chat-bg": "var(--game-screen-well)",
  "--focus": "var(--game-screen-line)",
  "--text-faint": "var(--game-screen-muted)",
  "--surface": "var(--game-screen-panel)",
  "--surface-sunken": "var(--game-screen-bg)",
  "--border": "var(--game-screen-raised)",
  // Links are underlined. They are not in a color, because each color on the screen names a mode.
  "--link": "var(--game-screen-text)",
} as React.CSSProperties;

/**
 * These classes make a chat box fill the chat panel, which holds the classic chat box, or the chat
 * window. Tailwind utilities beat the site's stylesheets, so they override its rules.
 */
export const CHAT_BOX_CLASSES = [
  "tw:static",
  "tw:m-0",
  "tw:size-full",
  "tw:px-4",
  "tw:pt-3",
  "tw:pb-0",
  // The "is typing" note gets its own row below the chat box, centered in it, so that it does not
  // touch the box and does not resize the chat when it appears. It stays on one line, so that it
  // does not spill out of its row. When the names do not fit, they end with an ellipsis, and the
  // verb stays.
  "tw:[&_[data-chat-typing]]:bottom-0",
  "tw:[&_[data-chat-typing]]:h-[26px]",
  "tw:[&_[data-chat-typing]]:shrink-0",
  "tw:[&_[data-chat-typing]]:leading-[26px]",
  "tw:[&_[data-chat-typing]]:flex",
  "tw:[&_[data-chat-typing]]:whitespace-pre",
  "tw:[&_[data-chat-typing]>span:first-child]:truncate",
  "tw:[&_[data-chat-typing]>span:last-child]:shrink-0",
  // The site's text size changes with the window width, and at its largest it fits only a few words
  // on each line of the narrow panel. The text box sets its own size, so it gets the same size too.
  "tw:text-lg",
  "tw:[&_textarea]:text-lg",
  // The site's light font weight is hard to read on the green panel. Names stay bolder than the
  // text, as they are on the rest of the site.
  "tw:font-normal",
  "tw:[&_textarea]:font-normal",
  "tw:[&_strong]:font-semibold",
  "tw:rounded-none",
  "tw:bg-transparent",
  "tw:shadow-none",
] as const;
