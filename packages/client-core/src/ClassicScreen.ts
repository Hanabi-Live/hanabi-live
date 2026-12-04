/**
 * The classic game screen, which "client-game/src/oldUi/HanabiUi.ts" draws with Konva. The page's
 * globals hold it as this interface, so that code that both game screens use does not load the
 * classic screen.
 */
export interface ClassicScreen {
  /**
   * Turns off what a held key shows, such as the empathy of every card, when the page loses focus.
   */
  focusLost: () => void;
  /** Shows on the chat button the number of unread messages, or the icon of Zen mode. */
  updateChatLabel: () => void;
  destroy: () => void;
}
