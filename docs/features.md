# The Hanab Live Manual & List of Features

This is the manual for [Hanab Live](https://hanab.live/).

Read through this page (or use
[`Ctrl + f`](https://www.google.com/search?q=ctrl+%2B+f) on your keyboard)
before asking any questions in the chat.

This manual describes the redesigned game screen (the [New UI](#new-ui)). A
feature that only the classic game screen has says so.

## Table of Contents

1. [Basic How-To](#basic-how-to)
1. [Major Features](#major-features)
1. [Custom Game Options](#custom-game-options)
1. [Other Options](#other-options)
1. [Notes](#notes)
1. [Sounds](#sounds)
1. [Pace & Efficiency](#pace--efficiency)
1. [Keyboard Shortcuts](#keyboard-shortcuts)
1. [Similar Deals and Competitive Play](#similar-deals-and-competitive-play)
1. [Chat](#chat)
1. [Friends](#friends)
1. [Linked Accounts](#linked-accounts)
1. [Tags](#tags)
1. [Website Endpoints](#website-endpoints)
1. [JSON Games](#json-games)
1. [Bots](#bots)
1. [Password Reset](#password-reset)
1. [Project History](#project-history)

## Basic How-To

- If you do not know how to play the game already, read [the rules](rules.md).
  For visual learners, you can also try watching
  [this video explanation](https://www.youtube.com/watch?v=VrFCekQb4nY).
- Getting a game going should be self-explanatory, but just in case:
  - Once logged in, click on the "New Game" button on the top navigation bar and
    then click "Create".
  - For everyone else, the game will now appear in the list of games. To join
    it, they need to click on the row corresponding to the game.
  - Then, the creator of the table needs to click on the "Start Game" button on
    the top navigation bar.
- Once inside a game, the UI elements are as follows:
  - On the left are the play stacks (one for each suit). Below them are the
    deck, which shows how many cards are left in it, and then the clue tokens
    and the strikes.
  - In the middle are the player hands. Your hand is at the top, and the other
    hands follow in turn order. Drawn cards are added to the left side of the
    hand.
  - You can tell whose turn it is by the player's name, which is lit, and by the
    yellow border around their hand.
  - On the right is the discard pile. Below it, the "Clue Log" tab tracks every
    clue given over the course of the game, and the "Action Log" tab lists every
    action.
  - The bar at the bottom shows the turn, the score, some statistics about how
    well the game is going, and the variant. Its buttons are on the right.
  - The chat is along the right edge of the screen.
  - In a narrow window, the bar is a panel at the bottom of the right column.
  - On a phone, the parts are one above the other: the play stacks and the deck,
    then the hands, then the discard pile and the logs, then the bar.
- To perform an action:
  - Play a card by dragging it to the left of the hands (toward the play
    stacks).
  - Discard a card by dragging it to the right of the hands (toward the discard
    pile).
  - On a phone, drag a card up to play it, or down to discard it.
  - Give a clue by:
    - Clicking on the "Clue" button beside the hand of the clue recipient.
    - Clicking on the button corresponding to the rank or the color.
    - Clicking on the "Give clue" button.
- Once the game is over, use the "Lobby" button (a door) in the bottom-right
  corner.

## Major Features

### Clue Indication

- Tokens indicate the cards that are touched by a clue. A token shows the color
  or the rank of the clue.
  - A large token that points at the card indicates that it is touching a "brand
    new" card (that is, a card that has not been touched by any positive clues
    yet).
  - A small dot indicates that it is re-touching a card that has been previously
    touched by one or more positive clues.
- A line along the left side of the hands joins the name of the player who gave
  the clue to the name of the player who got it.
- When a clue touches no cards, the hand says so.
- An orange border around a card signifies that it has been "touched" by one or
  more positive clues. The card will also be raised slightly.
- The game will keep track of the clues that accumulate on cards, "filling them
  in" when appropriate.
- You can hold down the left mouse button or tap and hold on someone else's hand
  to see how it appears to them. (This is referred to as "empathy".)
- Hold Space to see every hand this way.
- Before you give a clue, click the flashlight button at the top of the clue
  menu to see the target's hand as they would see it after the clue.

### Pips

- Suit pips (that represent the possible suits) and white numbers (that
  represent the possible ranks) will appear on cards in a player's hand.
- The pips and numbers will automatically disappear as positive clues and
  negative clues "touch" the card.
- The pips and numbers will automatically be crossed out if all the particular
  cards for that suit/rank are visible.
- A trash can badge appears in the corner of a card when its holder can work out
  that it is trash.
- Hold the left mouse button on the deck (or hold Space) to see which suits and
  ranks can still be in it.

### Critical Indicator

A red "!" badge will appear in the corner of cards that are "critical".
(Critical cards are cards that have not been played yet and have only one copy
remaining.)

### Clue Log

- A clue log is shown below the discard pile, in its "Clue Log" tab.
- When the cursor is hovering over a card, the positive clues that have touched
  the card will turn green, and the negative clues that have touched the card
  will turn red and be crossed out.
- You can click on an entry in the clue log to go to the turn when the clue was
  given.

### Termination

- Games will be automatically terminated by the server if no move is performed
  in 30 minutes. (This helps to clean the lobby of games that will never be
  finished.) A warning appears 5 minutes before, and a player can keep the game
  going.
- Players can click on the "End game" button (a skull, in the bar at the bottom
  of the screen) to open a menu. From the menu, they can vote to end the game,
  or end it now. The menu shows how many votes end the game. Only you see your
  vote.

### Spectators

- All games have the ability to be spectated by others.
- Spectators will see all of the hands.
- The list of current spectators can be seen by hovering over the icon of two
  eyes on the chat's edge, and at the top of the open chat.
- Spectators can view the game from a player's perspective with the "View as"
  button in the bar at the bottom of the screen. The list of spectators shows
  whom each spectator views the game as.
- Anyone can left-click on a player's name to see a list of only that player's
  actions.

### In-Game Replay

- In the middle of a game, players can click on the "Replay" button in the bar
  at the bottom of the screen to open the in-game replay feature. The same
  button, now "Back to the game", returns to the game.
- Using this feature, players can go back in time to see the exact game state at
  a specific turn.
- There are some helpful shortcuts for going to a specific turn:
  - You can Alt + click on a card to go to the turn it was drawn.
  - You can middle-click on a card to go to the turn it was first positively
    clued.
  - You can click on a card in the play stacks to go to the turn before the card
    was played.
  - You can click on a card in the discard pile to go to the turn before the
    card was discarded.
  - You can click on an entry in the clue log to go to the turn when the clue
    was given.
  - You can click on the three strike squares to go to the turn before the
    strike happened, if any.
  - You can click on the turn number (or press Alt + t) to go to an arbitrary
    turn.
- The replay controls in the bar at the bottom of the screen go to the first,
  previous, next, and last turn. You can also click or drag the timeline, or
  scroll the mouse wheel over it.

### Game History and Profiles

- After a game is completed, it will be recorded in the database.
- Players will be able to see their past games in the "History" screen.
- The "History" screen shows the same list as a player's history page.
- A player's profile shows all of their past games and some extra statistics. To
  open it, click on their name in the lobby and choose "Profile".
- A player's history groups the games by day. The "Variant" box finds games by
  part of a variant's name, and suggests variant names as you type. If the box
  has a variant's full name, and other variants' names contain it, then an
  "Exact match" checkbox shows. It is on by default and leaves out the other
  variants. The "With" box finds games by parts of other players' names.
  Separate names with commas to find the games that have all of them.
- Profiles show the player's longest streak: the most max scores in a row in one
  curated variant with the same number of players, and that variant and number
  of players.
- Profiles show the time spent playing, the time spent reviewing replays, and
  the total of both. Review time does not count the time before an idle replay
  closes.
- Profiles show the player's achievements, with their progress toward each one,
  the date that they unlocked it, and the percentage of the players with an
  achievement who have it.
- When a game unlocks an achievement, the table chat says so, and the player who
  unlocked it sees a message at the top of the screen.
- A profile's "Best scores" tab shows the player's best score in each curated
  variant with 2, 3, 4, and 5 players. A max score is highlighted, and each
  column counts the player's max scores. Each score links to the first game with
  it.

### Replays

- Any past game can be viewed as a replay or a shared replay.
- Similar to an in-game replay, in a post-game replay, you can review the game
  turn by turn.
- On the "Watch a Specific Replay" page, select "Spoiler-free review" to see
  only what has already happened at each turn.
- After a game, "Restart game" starts the next game with the same players, and
  "Remake table" returns everyone to a pre-game table first. Players can uncheck
  "Ready" to tell the leader that they will not play another game.

### Shared Replays

- A shared replay is similar to a normal replay, but others can join to have a
  coordinated review session.
- At the end of each game, you will automatically be put into a shared replay
  with everyone who played the game.
- The leader controls what turn is being shown. By default, the leader will be
  the person who created the game or created the shared replay.
- Players can "break free" of what the leader is showing by clicking the follow
  button (a chain, beside the leader's name in the replay controls), or by
  manually navigating to a different turn. To resynchronize with the team, they
  need to click on the follow button again, or on the leader's mark on the
  timeline. (The up arrow and down arrow are also shortcuts for clicking on this
  button.)
- The leader can stop sharing their turns with the "Share your turns" button in
  the same place, to look at turns on their own.
- The leader can right-click on a card to highlight it with an arrow (to point
  out things to the other players).
  - In a solo replay, right-clicking on a card draws an arrow too.
  - Besides cards, the arrow can point at a player's name, the deck, the discard
    pile, the turn, the score, the maximum score, the clue count, each strike,
    the pace, the efficiency, and the needed efficiency.
  - During a game, players can create "local" arrows by Ctrl + right-clicking.
    These arrows won't be shown to anyone else.
- The current leader's name is shown with a crown in the replay controls. While
  the leader is disconnected, their name turns red.
- Anyone can click on the leader's name to set a new leader, including
  themselves.
- When the leader disconnects, they stay the leader for 30 seconds, so that they
  can come back. After that, the leader role passes to someone who is there.

### Hypotheticals

- In a replay, click the "Enter hypothetical" button (a flask, at the right end
  of the replay controls) to begin a hypothetical.
- In a hypothetical, you can perform actions for all of the players, playing the
  game forward for as long as desired.
- In a shared replay, the hypothetical of the leader is shown to everyone. The
  hypothetical of another player is shown only to them.
- Hypotheticals are useful to show what would happen if a player decided to do a
  different move than they really did in the game.
- When the leader's hypothetical is active, other players can stop following it,
  and go back through its moves and the turns before it.
- You can Alt + right-click on a card to morph it into an arbitrary card. (Or,
  turn on the "Edit cards" button (a pen) and then left-click on the card.) This
  can be useful for showing how players have to account for different kinds of
  situations or to create specific game states.
- The "Pass" button (a pointing hand) spends a clue to pass the turn to the next
  player. The "Undo the last move" button undoes the last action.
- Turn on the "Show drawn cards" button to show the cards that players draw
  during the hypothetical.
- To leave the hypothetical, click the "Exit hypothetical" button.

### In-Game Statistics

- Some statistics are shown in the bar at the bottom of the screen to show how
  well the game is going.
- More information about the stats can be found in
  [the Pace & Efficiency section](#pace--efficiency) below.

### Lobby

- Click on a name in the online users list to open a menu with "Profile",
  "Private Message", "Add to Friends", and "Block". Bots are listed on a
  separate tab.
- Ctrl + click on a table row to copy a link to that table.
- Click on the spectators section of a table row to spectate a game before it
  starts.

## Custom Game Options

- Hanab variants change the rules of the game. Separately, games can be further
  customized with custom game options.
- These can be seen:
  - In a pre-game: Under the name of the table.
  - In a game: By hovering over the "i" icon beside the variant, in the bar at
    the bottom of the screen.

### Variants

- The server implements several variants, which are listed on
  [a separate page](https://github.com/Hanabi-Live/hanabi-live/tree/main/docs/variants.md).
- When you create a game, the variant dropdown lists the basic variants. "Other
  curated variants" opens a menu of variants that players know to be fun.
- When you create a game, the sliders button beside the variant opens the
  variant builder, which allows you to create a custom variant.

### Timed Games

- Each game has the option to be created as a "Timed Game".
- Similar to chess, each player has a bank of time that decreases only during
  their turn.
- By default, each player starts with 2 minutes and adds 20 seconds to their
  clock after performing each move.
- If time runs out for any player, the game immediately ends and a score of 0
  will be given.
- Players can pause with the pause button beside their clock. On the turn of
  another player, the button queues a pause instead: the game pauses when their
  own turn starts.

### Bottom-Deck Blind Plays

- Each game has the option to allow a special "house" rule.
- If enabled, when there is 1 card left in the deck, the player who would draw
  it is allowed to blind-play it instead.
- This is done by dragging the deck to the play stacks, or by tapping it.
- The deck glows in the color of the turn when this is possible.
- This feature can prevent losses that occur from being "bottom decked" by a 3
  or a 4 that was impossible to save in the early or mid-game.

### Empty Clues

- By default, it is not possible to give an "empty" clue, which is a clue that
  touches 0 cards.
- Each game has the option to allow empty clues.
- More information on the history of empty clues can be found in the
  [H-Group conventions repository](https://github.com/hanabi/hanabi.github.io/blob/main/misc/empty-clues.md#history).

### One Extra Card

- Each game has the option to play with one extra card dealt to each player at
  the start of the game.
- This can make the game easier with a low number of players, but make the game
  harder with a high number of players.

### One Less Card

- Each game has the option to play with one less card dealt to each player at
  the start of the game.
- This can make the game easier with a high number of players, but make the game
  harder with a low number of players.

### All or Nothing

- Each game has the option to play it as "All or Nothing", which changes the
  rules.
- In this mode, the game does not end when the final card is drawn, allowing
  players to continue playing as normal until all of the stacks are completed.
- The game immediately ends with a score of 0 if the team gets 3 strikes, as per
  normal.
- The game immediately ends with a score of 0 if a "critical" card is discarded
  or misplayed. (Critical cards are cards that have not been played yet and have
  only one copy remaining.)
- The game immediately ends with a score of 0 if a player has no cards in their
  hand and cannot give a clue.
- This is the fourth
  [official variant](https://github.com/hanabi/hanabi.github.io/blob/main/misc/rules.md#multicolor-variants).

### Password-Protected Games

- Each game has the option to be created with a password.
- This allows private tables to be created.
- Note that password-protected games can still be spectated by anyone without a
  password. Spectators can even join the pre-game without a password. This means
  that any chat in a password-protected game should be considered public.

## Other Options

These options are on the "Settings" page.

### Notifications & Sound

- You can get a desktop notification when it reaches your turn.
- You can choose to play a sound when any move is made, only when it is your
  turn, or never.
- You can play a sound when a timer is below 10 seconds, and set the volume.

### Dark Mode

- The "Dark mode" setting shows the lobby and the other pages outside of a game
  in dark colors. It is saved to your account.

### New UI

- The "New UI" setting shows games and replays in a redesigned game screen. It
  is in testing and off by default.
- In a game, `Alt + u` switches between the New UI and the classic screen.

### Keldon Mode

- By default, the interface will group all of the hands together in rows.
- In Keldon mode, the hands are distributed around the table, similar to how it
  would look if you were playing a card game in real life.
- Only the classic game screen has Keldon mode.
- (This is named after [Keldon Jones](http://www.keldon.net/), since he is the
  person who originally created this mode and the UI more generally.)

### Colorblind Mode

- Each player has the option to toggle a colorblind mode that will add a letter
  to each card that signifies which suit it is.

### Real-Life Mode

- In real-life mode, cards will no longer be filled in with positive and
  negative clues. A card shows its back until both its suit and its rank are
  known.
- Furthermore, extra UI elements are turned off (pips, the trash and critical
  badges, the warnings at max clues, etc.).

### Reverse Hand Direction

- Each player has the option to toggle a "reverse hand direction" option, in
  which the user interface will display the hand from right-to-left instead of
  from left-to-right.
- This is useful for players who are used to drawing cards from the right side
  instead of from the left.

### Other Appearance Options

- "Make numbers on cards match the art style" draws the rank numbers in the
  style of the card art. Only the classic game screen has it.
- "Show turn timers in untimed games" shows how long each player has taken.
- "Reduced motion" leaves out the fireworks, explosions, pulses, and most fades
  in games, and the fading of tooltips. Cards and clues still move. It is off by
  default.

### Pre-Playing

- Each player has the option to enable the ability to pre-play cards, which is
  similar to "pre-moves" in chess.
- Players can pre-play or pre-discard by clicking and dragging a card to the
  respective location and releasing the mouse button. Once done, the card will
  hover over the location until their turn has arrived, and then the action will
  be automatically performed. Its "Cancel" button takes it back.

### Speedrun Controls

- "Enable speedrun controls" changes the controls for faster play:
  - Left-clicking on a card in your hand will play it.
  - Right-clicking on a card in your hand will discard it.
  - Left-clicking on a card in your teammate's hand will give it a color clue.
  - Right-clicking on a card in your teammate's hand will give it a rank clue.
  - Ctrl + right-clicking on a card in your hand opens a note on the card.
  - Cards cannot be dragged.
  - Empathy can still be used by holding down the space bar.

### H-Group Conventions

If you are playing with the [H-Group](https://hanabi.github.io/), some
additional UI elements are enabled:

- an "H" indicator next to the username in the "Online Users" section
- your highest H-Group level (which you can set on the "Settings" page) beside
  your name at pre-game tables, with a link to that level's page
- the lowest H-Group level of the players in the game's information tooltip,
  when every player has set one
- a gray ring on the clue token of a chop-moved card
- a pink minimum efficiency number in hard variants (1.33 efficiency or higher)
- double discard situation notification (as a yellow border around the discard
  pile and a "Double Discard" tag under the name of the current player)
- a cyan question mark badge on cards potentially in a double discard situation
  based on the empathy of the card
- locked hand notification (a "Locked" tag under the name of the current player)
- _Low Score Phase_ notification (via the score being cyan)
- a
  [special sound effect when discarding a clued card](../public/sounds/turn-discard-clued.mp3)
- a
  [special sound effect when discarding to enter a double discard situation](../public/sounds/turn-double-discard-cause.mp3)
- a
  [special sound effect when discarding in a double discard situation](../public/sounds/turn-double-discard.mp3)
- a
  [special sound effect when playing a 1 out of order](../public/sounds/turn-order-chop-move.mp3)

## Notes

### Basic Description

- When in the middle of an ongoing game, players can right-click or double-tap
  on any card to add a note to it. (Ctrl + left-click also works, for devices
  without right-click. On a touch screen, a tap on a card also opens its notes,
  with an "Add note" button.) Afterward, by hovering over a card, a tooltip will
  appear with the written note.
- Press Delete while hovering over a card to delete its note.
- This is useful for storing contextual information about a card for later, such
  as "they should know that this card is exactly red 2 from the clue on turn 3".
- Notes can also be written during an in-game replay as a way to track a card as
  it moves throughout your hand.
- Since notes are tracked by the server, players can switch computers mid-game
  and keep any notes written.
- Notes are saved in the database and will persist into the replay.
- Everyone's notes are combined and shown to spectators, which is fun to see.
- Spectators can write their own notes too. They are kept after the spectator
  leaves, and are shown after the game, below the players' notes.

### Card Identity Notes

- If the note matches the name of a card (such as "red 1" or "r1"), the card
  face will change to match.
  - The new card face will automatically be deactivated if a clue is received
    that falsifies the note.
- If this behavior is undesired, append a question mark to the end of your note.
  (For example, "r1?".)
- To see the abbreviation of a suit, hover over its play stack.

### Card Partial Identity Notes

- If you do not know the exact identity of a card, but you do have it narrowed
  down to a few possibilities, then you can also express that as a note on the
  card.
- List all the possibilities separated by commas.
- For example, a note of "r2, r3" on a red card will tell the game that "even
  though this card only has a red clue and nothing else, represent it as having
  a negative 1 clue, a negative 4 clue, and a negative 5 clue".
- You can also remove card possibilities with an exclamation point.
- For example, a note of "!r2" will remove the possibility of that card being
  the red 2.

### Special Note Borders

- A note of "f" can be written to indicate that the card is _Finessed_. This
  will draw a special border around the card.
  - "hf", "sf", "cf", "pf", and "gd" work the same way.
  - "xf" and "ctp" (for an unclued finesse or a call to play) also remove the
    clue border.
- A note of "cm" can be written to indicate that the card is _Chop Moved_. This
  will draw a special border around the card.
  - "chop move", "bd", and many other chop move abbreviations (such as "5cm",
    "tcm", "ocm", and "ttcm") work the same way.
- A note of "ptd", "ctd", or "discard" can be written to indicate that the card
  has _Permission to Discard_. This will draw a special border around the card.

### Other Special Notes

- A note of "kt", "trash", "stale", or "bad" can be written to indicate that the
  card is _Known Trash_. This will draw a special image on the card.
- A note of "fix", "fixme", or "needs fix" can be written to indicate that the
  card needs to be given a "Fix Clue" at some point in the future. This will
  draw a special image on the card, and the card will never be faded.
- A note of "?" can be written to indicate that the card has uncertain
  information written on it. This will draw a special image on the card.
- A note of "!" can be written to indicate that the card has certain information
  written on it. This will draw a special image on the card.
- A note of "spook" or "spk" can be written to draw a ghost on the card.
- A note of "blank" or "unknown" can be written on a card to make it look like
  the deck back.
- A note of "unclued" or "x" can be written to manually remove the border that
  normally appears around a card when it is touched by one or more clues.
- A note of "clued" or "cl" can be written to manually raise a card and add the
  border that normally appears on a card when it is touched by one or more
  clues.

### Adding Context to Special Notes

- If you want to keep the behavior of a special note but write additional text
  on the note, place the special note in square brackets. (For example, "[r2]
  known from turn 3".)
- This feature can also be used to stack multiple effects on top of each other.
  (For example, "[r1] [f]" will mark a card as both a red 1 and having the
  _Finesse_ border.)
- A "?" or "!" at the end of a special note adds its effect without brackets.
  (For example, "kt?" is the same as "[kt][?]", and "r3!" is the same as
  "[r3][!]".)
- Special notes can also be separated with commas instead of brackets. (For
  example, "b3, b4, cm" is the same as "[b3, b4] [cm]".)

### Note Shortcuts

There are also some keyboard shortcuts for making notes:

- Shift + right-click --> [f]
- Alt + right-click --> [cm]
- Ctrl + alt + right-click --> Insert turn count
- Ctrl + shift + right-click --> Repeat the previously entered note
  - If you need to put the same note on multiple cards, enter the note on the
    first card, and then use this hotkey on the rest of the cards.
- Shift + alt + right-click --> [ptd]
- Ctrl + shift + alt + right-click --> [kt]

(In a hypothetical, Alt + right-click morphs the card instead.)

## Sounds

There are different sounds for:

- [when a player takes an action](../public/sounds/turn-other.mp3)
- [when it reaches your turn](../public/sounds/turn-us.mp3)
- [when a card fails to play](../public/sounds/turn-fail1.mp3)
- [when two cards fail to play in a row](../public/sounds/turn-fail2.mp3)
- [when a card blind-plays](../public/sounds/turn-blind1.mp3)
- [when multiple cards blind-play in a row (up to 6)](../public/sounds/turn-blind2.mp3)
- [discarding a "critical" card](../public/sounds/turn-sad.mp3)
- [finishing the game with a score of 0](../public/sounds/finished-fail.mp3)
- [finishing the game with a non-perfect score](../public/sounds/finished-success.mp3)
- [finishing the game with a perfect score](../public/sounds/finished-perfect.mp3)

## Pace & Efficiency

_Pace_ and _Efficiency_ are shown for the current game. (The pre-game screen
shows the values that the game would start with, such as "4p: +3, 1.25".) Good
players will often use these numbers to make the best move for the current
situation.

### Pace

- You can think of the game as a race to play all of the cards before the deck
  runs out. It is useful to track how close to the end of the race you are.
- Pace is a measure of the number of discards that can happen while still having
  a chance to get the maximum score.
- Pace is calculated with the following formula:
  - `current score + cards in deck + number of players - maximum score`.
- If you discard all copies of a card (so that the maximum achievable score
  lowers), pace will adjust accordingly.
- At pace 0, the only way to get the maximum score is if every player plays a
  card in the last round of the game.

### Efficiency

- Since the game only gives you a limited number of clues, you should be as
  efficient as possible with them. It is useful to track how well the team is
  doing with regard to this.
- In general, efficiency is calculated with the following formula:
  - `cards gotten / number of clues given or lost`
  - `cards gotten` is simply
    `cards that are already played + cards that are touched by a clue`.
- A clue is considered to be lost when:
  - a card misplays (because it could have been discarded instead)
  - a stack is completed when the team already has 8 clues in the bank
- Note that this efficiency calculation assumes that players are playing with
  _Good Touch Principle_: that all clued cards will eventually be played. If
  your team does not play with _Good Touch Principle_, then this efficiency
  calculation won't be very useful.
- Note that the calculation will automatically account for clued cards that are
  globally known to be trash. Such cards will not be included in the
  `cards gotten` term.

#### 1) Future Required Efficiency

- The first number shows the efficiency needed to get the maximum score based on
  how well things are going so far. This is calculated with the following
  formula:
  - `cards not gotten yet / maximum clues that it is possible to give before the game ends`
  - `cards not gotten yet` is simply `maximum possible score - cards gotten`.
- Players can mouse over the "i" icon beside "Efficiency" in order to see how it
  is being calculated.

#### 2) Minimum Required Efficiency

- The second number shows the minimum possible efficiency needed to get a
  maximum score from the very beginning of the game.
- This is simply the _Future Required Efficiency_ before anyone on the team has
  taken any actions.
- Note that _Minimum Required Efficiency_ is calculated at the beginning of the
  game and will not change in the middle of the game if the maximum achievable
  score lowers.

#### Manually Modifying Efficiency

- Players can manually modify the "cards gotten" term by clicking on the _Future
  Required Efficiency_.
- This is useful to account for cards that are _Finessed_, cards that are known
  to be trash, and so forth.

#### A Guide to Using Efficiency in General

- If the _Future Required Efficiency_ is below the _Minimum Required
  Efficiency_, then:
  - The team is on track to get a perfect score.
  - Future clues do not necessarily have to be as efficient as the ones
    previously given.
  - The team can probably afford to give mediocre clues and play conservatively.
- If the _Future Required Efficiency_ is above the _Minimum Required
  Efficiency_, then:
  - The team is not on track to get a perfect score.
  - If a perfect score is desired, the team must start giving more efficient
    clues than the ones that have already been given.
  - If a perfect score is desired, the team should start to discard more
    aggressively, take more risks, etc.

#### A Guide to Using Efficiency as a Threshold

- Commonly, a player will have to choose between doing a 1-for-1 clue and
  discarding. (A "1-for-1" clue is defined as a clue that "gets" 1 card.)
- If _Future Required Efficiency_ is below 1.00:
  - That means everyone on the team can simply give "1-for-1" clues for the rest
    of the game and the team will still get the max score.
  - Thus, a player in this situation should probably give a 1-for-1 clue and let
    someone else discard (if the other person has a known-safe discard).
- If _Future Required Efficiency_ is above 1.00:
  - That means that if everyone on the team gave 1-for-1 clues for the rest of
    the game, the clues would run out before all of the cards could be played,
    and a max score would not be achieved.
  - Thus, a player in this situation should probably discard in the hope that a
    teammate can perform a 2-for-1 clue.

## Keyboard Shortcuts

- In the lobby:
  - Join the first game: `Alt + j`
  - Create a table: `Alt + n`
  - Show history: `Alt + h`
  - Watch a specific replay: `Alt + a`
  - Watch the pasted JSON on that page: `Ctrl + Enter`
  - Show the settings: `Alt + s`
  - Sign out: `Alt + o`
  - Return to the lobby from a page (such as "Settings"): `Alt + r` or `Escape`
- In a pre-game:
  - Start a game: `Alt + s`
  - Join the game: `Alt + j`
  - Spectate the game: `Alt + p`
  - Change the options: `Alt + c`
  - Return to the lobby: `Alt + r` or `Escape`
  - Leave the game: `Alt + l`
- In a game:
  - Play a card: `a` or number pad `+` (will prompt for the slot number)
  - Discard a card: `d` or number pad `-` (will prompt for the slot number)
  - Clue:
    - `Tab` or semicolon `;` to select a player
    - `1`, `2`, `3`, `4`, `5` for a rank clue
    - Or `q`, `w`, `e`, `r`, `t`, `y` for a color clue
    - Then `Ctrl + Enter` to submit
  - Open or close the in-game replay: `Up` or `Down`
  - Enter a hypothetical from the current turn: `Page Up`
  - Toggle the chat: `Alt + c`
  - Go to a specific turn: `Alt + t`
  - Switch between the New UI and the classic screen: `Alt + u`
  - Delete the note of the card under the mouse: `Delete`
  - Return to the lobby: `Alt + l`
  - Close a menu, leave a hypothetical, or leave a replay: `Escape`
- In a replay:
  - Rewind back one turn: `Left`
  - Fast-forward one turn: `Right`
  - Rewind one full rotation: `[` or `Shift + Left`
  - Fast-forward one full rotation: `]` or `Shift + Right`
  - Go to the beginning: `Home`
  - Go to the end: `End`
  - Enter a hypothetical: `Page Up`
- In a shared replay:
  - Toggle shared turns: `Up` or `Down`
  - Play a sound for everyone: `Alt + a` (clap), `Alt + b` (buzz), `Alt + h`
    (holy), or `Alt + n` (nooo)
- In a hypothetical:
  - Go back or forward one move: `Left` or `Right`
  - Leave the hypothetical: `Page Down` or `Escape`

## Similar Deals and Competitive Play

- A "deal" is defined as the order that the cards are dealt to all of the
  players.
- Normally, when a game is started, the server will find a deal in the database
  (based on a seed) that none of the players have played before.
- If there are no old deals that match these criteria, the server will generate
  a new random deal.
- After the game is completed, the button that counts the other games (such as
  "2 others") on the game history screen will show other players who played the
  same deal, if any. You can even view the replay of other people's games to see
  how they played the deal.
- When inside of a replay, you can mouse over the "i" icon beside the variant to
  get a popup that contains the seed that the deal was based on. For example,
  the seed might be: `p3v2070s5`
- The seed that is assigned to a game is based on the number of players in the
  game and the variant. For example, in the seed `p3v2070s5`:
  - The "p3" part means that it is a 3-player game.
  - The "v2070" part means that it is variant number 2070, which in this case is
    "Pink & White & Null & Light Pink & Cocoa Rainbow (6 Suits)". (Variant
    number 0 would be equal to No Variant.)
  - The "s5" part means that it is seed 5. In other words, it is the 5th
    generated deal for this player number and variant combination.
- You can force the server to give you a specific deal by entering a seed in the
  "Custom Seed" field under "Extra Options" when creating a game. This is useful
  for competitive play (for example, if two groups of players want to compete
  against each other). The seed can contain letters, numbers, and hyphens.
  - For example, say that a group wanted to play a deal that another group had
    already played. So, they went into the replay for the existing game, and
    moused over the "i" icon beside the variant, and saw that the seed was
    `p3v0s123`. Thus, they knew that this game was the 123rd seed for this
    player and variant combination. So, they created a game with the appropriate
    player count & variant, using a seed of `123`.
  - For example, say that two groups wanted to play a brand new deal that had
    never been played before. So, they each created a game with the same player
    count & variant, using a seed of `showmatch-jan-2050-game-1`. (In this case,
    they were playing a 3-player game of No Variant, so the resulting full seed
    for the game was `p3v0sshowmatch-jan-2050-game-1`.)
  - Restarting a game with a seed moves on to the next one, such as from
    `showmatch-jan-2050-game-1` to `showmatch-jan-2050-game-2`.

## Chat

- The website offers a public lobby chat and a private per-game chat. When
  chatting with other players, please follow
  [the community guidelines](community-guidelines.md).
- You can also send private messages to other players with the `/pm` command (or
  `/w`) and revisit recent private messages with the `/pmhistory` command.
- You can type any emoji into chat using the
  [standard emoji shortcode](https://raw.githubusercontent.com/Hanabi-Live/hanabi-live/main/packages/data/src/json/emojis.json).
  For example, `:thinking:` will turn into 🤔.
- You can type any
  [Twitch emote](https://raw.githubusercontent.com/Hanabi-Live/hanabi-live/main/packages/data/src/json/emotes.json)
  into chat. For example, `Kappa` will turn into
  <img alt="Kappa" src="https://github.com/Hanabi-Live/hanabi-live/raw/main/public/img/emotes/twitch/Kappa.png">.
  (Many BetterTTV and FrankerFaceZ emotes are also supported.)
- There are various chat commands. The full list can be found on
  [the chat commands page](chat-commands.md).
- All lobby chat will be replicated to (and from) the
  [Discord server](https://discord.gg/FADvkJp). Chat commands do not work from
  Discord.
- During an ongoing game, right-clicking the chat button will mute notifications
  from chat and hide the spectator count ("zen mode", indicated by ☯️).
  Right-clicking again reverts this.

## Friends

- When there are a lot of users online and a lot of games going on, it can be
  cumbersome to find the people you care about. The website supports adding
  specific people to your friends list with the `/friend` command. (For example,
  `/friend Alice` adds Alice.)
- Your friends will be listed alphabetically at the top of the user list.
- Games that contain one or more of your friends will be sorted at the top of
  the games list.

## Linked Accounts

- If you play on multiple accounts, then you might see the same deals (that is,
  seeds), since deals are only unique per user. If this is not desired, the
  website supports linking accounts by using the `/link` command. For example,
  if Alice had an alternate account of Alice1, then she would type
  `/link Alice1` while logged into Alice.
- When determining a deal for a new game, the server will ensure that a deal is
  unique for all of the players at the table and all of the linked accounts of
  those players.
- Linking is not necessarily for accounts that you own. For example, if you
  spectate someone else's game and want to ensure that you never see that seed,
  then you can also link yourself to one of the players in that group, which
  would prevent you from ever getting that seed in your own games.
- Linking is asymmetric. In other words, if Alice links to Bob, she will not
  receive any of Bob's seeds, but Bob might still receive seeds that Alice has
  played. This way, each user is in control of their own seed selection.

## Tags

- Attaching notes to cards is useful for keeping track of things in the middle
  of a game. But what if you want to put a note on an entire game? That's where
  tags come in.
- By using the `/tag [tag]` command, you can attach arbitrary notes to a
  specific game so that you can more easily find it later.
- For example, if you performed a massive _Quadruple Finesse_, then you could do
  a `/tag Quadruple Finesse`.
- You can add up to 10 tags to each game. Anyone can add a tag to a game,
  regardless of whether they played in it or not. Everyone's tags are shared.
- You can add tags during an ongoing game. The server will not reveal what the
  tag is to the other players (in order to avoid leaking information about the
  game).
- Tags added during a replay will echo to everyone in the replay.
- You can use the `/untag [tag]` command to delete a tag that you added.
- You can use the `/tagsearch [tag]` command to search through all games for a
  specific tag.

## Website Endpoints

- As mentioned previously, the website offers pages to show statistics on
  specific players, seeds, and so forth.

| URL                                                | Description                                                                                             |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `/profile/[username]`                              | Shows the player's profile and achievements.                                                            |
| `/history/[username]`                              | Lists the player's past games.                                                                          |
| `/history/[username1]/[username2]`                 | Lists the past games that 2 players were in together. (You can specify up to 5 players.)                |
| `/shared-missing-scores/2/[username1]/[username2]` | Lists the curated variants in which 2 players both need a max score. (You can specify up to 5 players.) |
| `/tags/[username]`                                 | Lists the player's tagged games.                                                                        |
| `/best-scores/[username]`                          | Shows the player's best scores in the curated variants.                                                 |
| `/seed/[seed]`                                     | Lists the games played on a specific seed.                                                              |
| `/tag/[tag]`                                       | Lists all the games that match the specified tag.                                                       |
| `/create-table`                                    | Creates a table. Query parameters (such as `?variantRecipe=r-y-g-b-p-ra&timed=true`) set its options.   |

## JSON Games

- A game can be stored as a [JSON](https://www.json.org/json-en.html) object.
  The community uses
  [the following format](https://raw.githubusercontent.com/Hanabi-Live/hanabi-live/main/misc/example-game-with-comments.jsonc)
  to specify a game.
- The website supports watching arbitrary games from JSON files. Simply select
  "Watch Replay" from the menu, select "JSON Data" as the source, and then paste
  in the JSON data.
- This is useful for researchers and bot-makers because you can take one of the
  games that your bot plays and then plug it into the website in order to more
  easily see what kinds of strategies it uses.

### JSON Endpoints

| URL                                                              | Description                                                                                                   |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `/export/[game ID]`                                              | Provides the data for an arbitrary game from the database.                                                    |
| `/api/v1/variants`                                               | Displays a list of every variant, with the name and recipe of each.                                           |
| `/api/v1/history/[username]`                                     | Provides a paginated list of the player's past games.                                                         |
| `/api/v1/history/[username]/[username2]`                         | Provides a paginated list of past games that the players were in together. (You can specify up to 5 players.) |
| `/api/v1/tags/[username]`                                        | Provides a paginated list of the games tagged by the player, with only that player's tags on each game.       |
| `/api/v1/tag/[tag]`                                              | Provides a paginated list of the games containing the specified tag.                                          |
| `/api/v1/seed/[seed]`                                            | Lists paginated games played on a specific seed.                                                              |
| `/api/v1/seed/[seed]/stats`                                      | Shows the statistics of the games played on a specific seed.                                                  |
| `/api/v1/profile/[username]`                                     | Shows the player's statistics and achievements.                                                               |
| `/api/v1/best-scores/[username]`                                 | Shows the player's best scores in each curated variant.                                                       |
| `/api/v1/shared-missing-scores/[players]/[username]/[username2]` | Shows the curated variants that have no max score by these players with `[players]` players.                  |

Notes: The paginated lists take the following query parameters, added with a `?`
at the end of the URL (for example,
`/api/v1/history/Alice?limit=50&offset=100`). A request with any other
parameter, or with a parameter repeated, is rejected.

| Parameter | Type    | Explanation                     | Values          |
| --------- | ------- | ------------------------------- | --------------- |
| limit     | integer | controls the number of results  | 1 to 10000      |
| offset    | integer | skips this many results         | 0 to ...        |
| sort      | string  | sorts by one column (see below) | a column name   |
| order     | string  | sets the direction of the sort  | `asc` or `desc` |
| filter[x] | integer | filters by column x (see below) | filter value    |
| start     | integer | sets the lowest game ID         | ...             |
| end       | integer | sets the highest game ID        | ...             |

The columns are `gameId`, `numPlayers`, and `score` (for example,
`?sort=score&order=desc`). Every list sorts by any column. Seed lists filter by
`gameId` or `score`, and the other lists by any column. A sort by `score` puts
the games with an option that changes the score (Bottom-Deck Blind Plays, Empty
Clues, One Extra Card, One Less Card, or All or Nothing) after the other games.

`filter[variant]` finds the games whose variant's name contains its text,
`filter[recipe]` finds the games of the variant with its recipe (for example,
`?filter[recipe]=r-y-g-b-p`), and `filter[player]` finds the games with a player
whose name contains each of its names, which commas separate (for example,
`?filter[player]=bob,carol`). The variant and player filters ignore case. Each
text filter takes up to 100 characters. A history leaves out the players in its
URL. Seed lists do not take `filter[variant]` or `filter[recipe]`.

## Bots

- It is possible to program a bot to play on the website with other players.
  Unlike other websites such as [lichess.org](https://lichess.org/), there is no
  bot-specific API. Bots must connect to the WebSocket server and send messages
  in exactly the same way that a real player would. A reference bot
  implementation can be found at
  [`hanabi-live-bot`](https://github.com/Hanabi-Live/hanabi-live-bot).
- To mark an account as a bot, send `client=bot` instead of a client version: in
  the form when you log in to `/login`, or as `?client=bot` in the WebSocket
  URL. Other players see a robot icon next to it. Only `client=bot` can sign in
  to a bot account, so the website and apps cannot. A program that people use,
  such as a mobile client, sends `client=app` instead. To create the account on
  its first login, also send `createAccount=true`.
- Keep the `hanabi.device.<user ID>` cookie that `/login` sets, and send it with
  each later login. After many failed logins to an account, a login without it
  must wait, even with the correct password, so that other people cannot lock
  the bot out.
- Unlike human players, bots can play at more than one table at a time. But like
  human players, a bot can lead only one table that it created, and at most 3
  shared replays.
- A game with a bot in it does not count toward the statistics, best scores, or
  achievements of any of its players, because a person can make a bot cheat for
  them. It is still in the game history.

## Password Reset

If you need to reset your password, visit
[this page](https://hanab.live/password-reset) to learn more.

## Project History

The Hanab Live website was released in July 2017 by Zamiel as an attempt to
emulate [Keldon Jones'](http://keldon.net/) excellent implementation of the game
(which is now deleted). Since then, many new features have been added and the
code is vastly different.

Development on the site continues to the present day. There have been many
helpful contributions from various community members. If you can code,
[you are welcome to help us](../CONTRIBUTING.md).
