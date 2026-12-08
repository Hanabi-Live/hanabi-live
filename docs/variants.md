# Variants

[Hanab Live](https://hanab.live) is programmed by enthusiasts who have played
the game thousands of times. In order to keep the game fresh, the server allows
you to create games using many different variants which change the rules of the
game.

## A Quick Overview of Special Suits

Normal number of cards per suit (10 in total):

|                    | No color clues | Own color clue | All color clues |
| ------------------ | -------------- | -------------- | --------------- |
| **No rank clues**  | Null           | Brown          | Muddy Rainbow   |
| **Own rank clue**  | White          | No Variant     | Rainbow         |
| **All rank clues** | Light Pink     | Pink           | Omni            |

One of each card per suit (5 in total):

|                    | No color clues | Own color clue | All color clues |
| ------------------ | -------------- | -------------- | --------------- |
| **No rank clues**  | Dark Null      | Dark Brown     | Cocoa Rainbow   |
| **Own rank clue**  | Gray           | Black          | Dark Rainbow    |
| **All rank clues** | Gray Pink      | Dark Pink      | Dark Omni       |

The pips that are assigned to each suit are documented on the
[pips reference page](https://hanab.live/public/standalone/pips-reference.html).

## Curated Variants

### No Variant

- This is the "normal" game, with 5 suits. Unlike some other versions of the
  game, the website uses the following five suit colors (for maximum
  contrast/visibility):
  - Red
  - Yellow
  - Green
  - Blue
  - Purple

### Special Suits

#### Black

- A black suit is added as a sixth suit.
- It works similarly to the other suits in that you can clue black cards with
  black clues.
- There is only one of each black card in the deck, which means that every black
  card is "critical".

#### Rainbow

- One of the suits is replaced with a rainbow suit.
- All color clues will "touch" the rainbow suit.

#### Pink

- One of the suits is replaced with a pink suit.
- All rank clues "touch" the pink suit.

#### White

- One of the suits is replaced with a white suit.
- No color clues "touch" the white suit. (It is a colorless suit.)

#### Brown

- One of the suits is replaced with a brown suit.
- No rank clues "touch" the brown suit.

#### Omni

- One of the suits is replaced with an omni suit.
- All color clues and all rank clues "touch" the omni suit.

#### Null

- One of the suits is replaced with a null suit.
- No clues "touch" the null suit.

#### Muddy Rainbow

- One of the suits is replaced with a muddy rainbow suit.
- All color clues will "touch" the muddy rainbow suit.
- No rank clues will "touch" the muddy rainbow suit.

#### Light Pink

- One of the suits is replaced with a light pink suit.
- All rank clues will "touch" the light pink suit.
- No color clues will "touch" the light pink suit.

#### Prism

- One of the suits is replaced with a prism suit.
- The prism 1 is touched by the leftmost color, the prism 2 is touched by the
  second-from-left color, and so forth.
- If there are fewer than 5 colors available in the variant, then the colors
  used for prism cards will wrap around.

#### Orange

- One of the suits is replaced with an orange suit.
- When one tries to discard a card from the orange suit, it is played instead.
- When one tries to play a card from the orange suit, it is discarded instead.

### Dark Suits

#### Dark [Suit] / Gray / Cocoa Rainbow / Gray Pink

- A "dark" version of a suit is added as a sixth suit.
  - Gray is the dark version of white.
  - Cocoa rainbow is the dark version of muddy rainbow.
  - Gray pink is the dark version of light pink.
- There is only one of each dark card in the deck, which means that every dark
  card is "critical".

### Special Ranks

- Specific ranks are given the property of a suit. For example, in the
  "Rainbow-Ones" variant, all 1s are "touched" by all colors.

### Deceptive Ranks

- Specific ranks are given the property of only being touched by non-standard
  rank clues.
- The deceptive rank cannot be clued. The first suit is touched by the lowest
  rank clue that is left, the second suit by the next one, and so on. After the
  last rank clue, it starts again from the lowest.
- For example, in the "Deceptive-Ones" variant:
  - Red 1 is touched by a rank 2 clue.
  - Yellow 1 is touched by a rank 3 clue.
  - Green 1 is touched by a rank 4 clue.
  - Blue 1 is touched by a rank 5 clue.
  - Purple 1 is touched by a rank 2 clue.

### Rules

#### Reversed

- One of the suits is replaced with a reversed suit.
- The reversed suit must be played in the opposite order (5, 4, 3, 2, 1).
- Two 1s are removed from the reversed suit.
- Two 5s are added to the reversed suit.

#### Inverted

- One of the suits is inverted, such as "Rainbow Inverted".
- Its cards work like the cards of the orange suit: when one tries to discard
  one, it is played instead, and when one tries to play one, it is discarded
  instead.

#### Copies

- "Critical" means that each suit has only one card of the rank, so every card
  of that rank is critical. For example, in Critical Fours, one 4 is removed
  from each suit.
- "Scarce" means that each suit only has two cards of the rank instead of three.
  Only 1s can be scarce.

#### Clue Modifications

- "Cow and Pig" means that when players give a clue, they point at the cards
  clued, but say "moo" if it is a color clue, and "oink" if it is a rank clue.
- "Duck" means that when players give a clue, they point at the cards clued, but
  say "quack" instead of a color or number. (This variant was invented by
  [Jack Gurev's](https://www.facebook.com/jack.gurev) group.)
- "Color Blind" means that color clues touch no suits. A player can give a color
  clue only when the hand has a card of that color, unless the variant has
  "Empty Clues".
- "Number Blind" means that rank clues touch no suits. A player can give a rank
  clue only when the hand has a card of that rank, unless the variant has "Empty
  Clues".
- "Totally Blind" means that color clues and rank clues touch no suits. A player
  can give a clue only when the hand has a card that matches it, unless the
  variant has "Empty Clues".
- "Odds and Evens" means that rank clues are limited to "Odd" (which touches all
  1s, 3s, and 5s) and "Even" (which touches all 2s and 4s).

#### Up or Down

- Two 1s are removed from each suit.
- One "START" card is added to each suit.
- When a stack is empty, you can play either a 1, a 5, or a START card on it.
- When a stack has a START card on it, you can play either a 2 or a 4 on it.
- If a stack was started with a 1 (or a START + 2), then it works as a normal
  stack.
- If a stack was started with a 5 (or a START + 4), then it must be completed in
  reverse.
- A clue token is given when a stack is completed, regardless of whether it is a
  normal stack or a reversed stack.
- This variant was invented by
  [Sean McCarthy on the BoardGameGeek forums](https://boardgamegeek.com/article/30863162).

#### Throw It in a Hole

- When players play a card, they do not flip it over like normal but instead
  place it face down in the center of the table.
- The score of the game is not revealed until the game is over.
- Players do not get a clue back for successfully playing a 5.
- The game will automatically end if 3 strikes are accumulated.
- This variant was invented by
  [Jack Gurev's](https://www.facebook.com/jack.gurev) group.

#### Sudoku

- Instead of the stacks starting with a rank of 1, the stacks can be started
  with any rank. They will wrap around from 5 to 1 until 5 cards are played.
- Each stack has to be started with a different rank. However, it is not
  predetermined which stack has to start with a particular rank.
- Instead of the normal card distribution, there are two copies of each card.
- Similar to a No Variant game, playing the fifth card of a suit gives back a
  clue.

### Themed Sets

#### Ambiguous

- Two suits share a color. There is no way to disambiguate between them with
  color clues.
- The suits are as follows:
  - Tomato (red)
  - Mahogany (red)
  - Emerald (green)
  - Olive (green)
  - Berry (blue)
  - Navy (blue)

#### Very Ambiguous

- Three suits share a color. There is no way to disambiguate between them with
  color clues.
- The suits are as follows:
  - Tomato (red)
  - Mahogany (red)
  - Carrot (red)
  - Berry (blue)
  - Navy (blue)
  - Sky (blue)

#### Extremely Ambiguous

- Six suits share a color. There is no way to disambiguate between them with
  color clues.
- The suits are as follows:
  - Berry (blue)
  - Navy (blue)
  - Sky (blue)
  - Ice (blue)
  - Aqua (blue)
  - Ocean (blue)

#### Dual-Color

- Each suit is touched by 2 separate colors.
- In the 5-suit version, there are 5 different colors:
  - Peach (red / yellow)
  - Cardinal (red / purple)
  - Lime (yellow / green)
  - Cyan (green / blue)
  - Indigo (blue / purple)
- In the 6-suit version, there are 4 different colors:
  - Peach (red / yellow)
  - Gold (red / green)
  - Magenta (red / blue)
  - Lime (yellow / green)
  - Jade (yellow / blue)
  - Cyan (green / blue)

#### Ambiguous & Dual-Color Mix

- This is a mix of several variants. The suits are as follows:
  1. Peach (red / yellow)
  1. Tangerine (red / yellow)
  1. Magenta (red / blue)
  1. Violet (red / blue)
  1. Lime (yellow / green)
  1. Jungle (yellow / green)

#### Holiday Mix (6 Suits)

- This is a mix of several variants. The suits are as follows:
  1. Red
  1. Yellow
  1. Emerald (green)
  1. Olive (green)
  1. White (colorless)
  1. Light Pink (all ranks, colorless)

## Non-Curated Variants

The variant builder allows for customizations that are considered to be too
wacky or too difficult.

### Non-Standard Suit Amounts

- Custom variants can be played with anywhere between 1 and 8 suits.
- However, there are only 6 normal suits, so the 7th and 8th suits must always
  be special suits of some kind.

### Matryoshka

- The 6 "basic" suits are replaced with 6 nested ones:
  - Ruby (red)
  - Yam (red / yellow)
  - Geas (red / yellow / green)
  - Beatnik (red / yellow / green / blue)
  - Plum (red / yellow / green / blue / purple)
  - Taupe (red / yellow / green / blue / purple / teal)
- The name of the variant comes from
  [nested doll sets](https://en.wikipedia.org/wiki/Matryoshka_doll).

### Suit-Ones or Suit-Fives with Another Special Suit (such as Rainbow-Ones & Pink)

- Suit-Ones or Suit-Fives of a special suit inherit the special suit's
  properties.
  - For example, consider the "Rainbow-Ones & Pink" variant:
    - The rainbow suit has the property of being touched by all colors.
    - The pink suit has the property of being touched by all ranks.
    - These add together and the pink 1 is touched by all colors and touched by
      all ranks.
- If a conflict is present, the suit property will override the special
  property.
  - For example, consider the "Null-Ones & Rainbow" variant:
    - The null suit has the property of being touched by no colors and touched
      by no ranks.
    - The rainbow suit has the property of being touched by all colors.
    - These add together, but the color touch property is in conflict. The
      rainbow property takes precedence, so the rainbow 1 is touched by all
      colors and touched by no ranks.

### Abundant

- "Abundant" means that each suit has an extra copy of the rank. For example, in
  "Abundant Ones", there are four copies of each 1.

### Empty Clues

- Players can give "empty" clues, which touch no cards. (Without this rule, they
  cannot.)
- More information on the history of empty clues can be found in the
  [H-Group conventions repository](https://github.com/hanabi/hanabi.github.io/blob/main/misc/empty-clues.md#history).

### Clue Starved

- Each discard or finished stack only generates 0.5 clues. (The team still
  starts with 8 clues.)

### Alternating Clues

- The first clue of the game has no restrictions. After that, each successive
  clue must be the opposite type from the one before it.
- For example, if the first clue of the game is a color clue, then the second
  clue must be a number clue, the third clue must be a color clue, and so forth.
- This variant was invented by Jake Stiles.

### Color Mute

- Color clues cannot be given.

### Number Mute

- Rank clues cannot be given.

### Synesthesia

- Only color clues may be given.
- In addition to their normal color, cards with rank 1 count as the first color,
  cards with rank 2 count as the second color, and so on.
- If there are fewer colors than ranks, the ranks wrap around. For example, with
  4 colors, cards with rank 5 count as the first color.
- Suits that rank clues do not touch (Brown, Muddy Rainbow, Null, and their dark
  versions) do not count as the color of their rank. They only get the color
  clues of their own suit.

### Funnels

- Rank clues also touch all lower-ranked cards.

### Chimneys

- Rank clues also touch all higher-ranked cards.

### All or Nothing

- The game does not end when the last card is drawn. Players keep playing as
  normal until all of the stacks are complete.
- The game ends at once with a score of 0 when the team gets 3 strikes, when a
  critical card is discarded or misplayed, or when a player has no cards in
  their hand and cannot give a clue.
- This is the fourth
  [official variant](https://github.com/hanabi/hanabi.github.io/blob/main/misc/rules.md#multicolor-variants).

### Bottom-Deck Blind Plays

- This is a "house" rule. When 1 card is left in the deck, the player who would
  draw it can blind-play it instead.
- This can prevent a loss from being "bottom-decked" by a 3 or a 4 that was
  impossible to save earlier in the game.

### Sudoku with Fewer Suits

- Similar to 5-suit Sudoku, stacks can be started at arbitrary but different
  ranks.
- Each stack has one card for each suit. For example, with 4 suits, cards of
  rank 5 are removed from the game, and stacks wrap around from 4 to 1.
- Playing the last card of a stack gives back a clue.

### One Extra Card

- Each player gets one more card at the start of the game.
- This can make the game easier with few players, but harder with many players.

### One Less Card

- Each player gets one less card at the start of the game.
- This can make the game easier with many players, but harder with few players.
