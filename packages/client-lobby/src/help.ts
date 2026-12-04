// The help of each question mark beside an option. Its tooltip holds what the manual says about the
// option, and a click opens the manual. Keep each tooltip in step with its section of the manual,
// but describe the New UI, where the manual describes the classic game screen.

const DOCS_URL = "https://github.com/Hanabi-Live/hanabi-live/blob/main/docs";

export interface Help {
  /** The page of the manual. */
  readonly href: string;

  /** The name of the link for screen readers. */
  readonly label: string;

  /** The text of the tooltip, one paragraph each. */
  readonly paragraphs: readonly string[];
}

export const HELP = {
  variants: {
    href: `${DOCS_URL}/variants.md`,
    label: "About variants",
    paragraphs: [
      "A variant changes the rules of the game. The manual lists every variant.",
      'The dropdown lists the basic variants. "Other curated variants" opens a menu of variants that players know to be fun.',
      "The sliders button beside the variant opens the variant builder, where you can make your own variant.",
    ],
  },

  password: {
    href: `${DOCS_URL}/features.md#password-protected-games`,
    label: "About passwords",
    paragraphs: [
      "A password makes the table private: only players who know it can join the game.",
      "Anyone can still spectate the game without the password. Spectators can even join the pre-game. Thus, treat any chat in the game as public.",
    ],
  },

  timed: {
    href: `${DOCS_URL}/features.md#timed-games`,
    label: "About timed games",
    paragraphs: [
      "Like in chess, each player has a bank of time that goes down only during their turn.",
      "Each player starts with the minutes that you set, and adds the seconds that you set to their clock after each move. The default is 2 minutes and 20 seconds.",
      "If a player runs out of time, the game ends at once with a score of 0.",
      "To pause the game, click the pause button beside your clock. On the turn of another player, the button queues a pause instead: the game pauses when your turn starts.",
    ],
  },

  deckPlays: {
    href: `${DOCS_URL}/features.md#bottom-deck-blind-plays`,
    label: "About Bottom-Deck Blind Plays",
    paragraphs: [
      'This is a "house" rule. When 1 card is left in the deck, the player who would draw it can blind-play it instead.',
      "Then the deck glows in the color of their turn. To play the card, drag the deck to the play stacks, or tap it.",
      'This can prevent a loss from being "bottom-decked" by a 3 or a 4 that was impossible to save earlier in the game.',
    ],
  },

  emptyClues: {
    href: `${DOCS_URL}/features.md#empty-clues`,
    label: "About Empty Clues",
    paragraphs: [
      'Players can give "empty" clues, which touch no cards. Without this option, they cannot.',
      "The H-Group conventions tell the history of empty clues.",
    ],
  },

  oneExtraCard: {
    href: `${DOCS_URL}/features.md#one-extra-card`,
    label: "About One Extra Card",
    paragraphs: [
      "Each player gets one more card at the start of the game.",
      "This can make the game easier with few players, but harder with many players.",
    ],
  },

  oneLessCard: {
    href: `${DOCS_URL}/features.md#one-less-card`,
    label: "About One Less Card",
    paragraphs: [
      "Each player gets one card less at the start of the game.",
      "This can make the game easier with many players, but harder with few players.",
    ],
  },

  allOrNothing: {
    href: `${DOCS_URL}/features.md#all-or-nothing`,
    label: "About All or Nothing",
    paragraphs: [
      "The game does not end when the last card is drawn. Players keep playing as normal until all of the stacks are complete.",
      "The game ends at once with a score of 0 when the team gets 3 strikes, when a critical card is discarded or misplayed, or when a player has no cards in their hand and cannot give a clue.",
      "A critical card is a card that is not played yet and has only one copy left.",
      "This is the fourth official variant.",
    ],
  },

  customSeed: {
    href: `${DOCS_URL}/features.md#similar-deals-and-competitive-play`,
    label: "About Custom Seeds",
    paragraphs: [
      "A deal is the order in which the cards are dealt to the players. A seed picks the deal.",
      "Without a custom seed, the server finds a deal that none of the players have played. If there is none, it makes a new random deal.",
      "A custom seed gives a specific deal. Games with the same seed, number of players, and variant get the same deal. Use this for competitive play, such as when two groups play the same deal. The seed can contain letters, numbers, and hyphens.",
      'To play the deal of a replay, hover over the information icon at the top of its screen to see its seed, such as "p3v0s123". "p3" means 3 players, "v0" means variant number 0 (No Variant), and "s123" means seed 123. Make a game with 3 players and No Variant, and enter the seed "123".',
      'To play a new deal, enter a seed that no one has used, such as "showmatch-jan-2050-game-1". When you restart the game, the next game gets the next seed, such as "showmatch-jan-2050-game-2".',
      'After a game, the button that counts the other games (such as "2 others") on the game history screen shows the other players who played the same deal. You can watch their replays.',
    ],
  },

  jsonGames: {
    href: `${DOCS_URL}/features.md#json-games`,
    label: "About JSON games",
    paragraphs: [
      "A game can be stored as a JSON object, in the format that the community uses. The manual links to an example.",
      "Paste the JSON data of a game here to watch it.",
      "This helps researchers and bot makers: they can watch the games of their bots to see what strategies the bots use.",
    ],
  },

  spoilerFree: {
    href: `${DOCS_URL}/features.md#replays`,
    label: "About spoiler-free reviews",
    paragraphs: [
      "A spoiler-free review shows only what has already happened at each turn.",
    ],
  },
} as const satisfies Record<string, Help>;
