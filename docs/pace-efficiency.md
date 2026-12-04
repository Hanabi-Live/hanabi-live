# Pace & Efficiency

_Pace_ and _Efficiency_ are shown for the current game. (The pre-game screen
shows the values that the game would start with, such as "4p: +3, 1.25".) Good
players will often use these numbers to make the best move for the current
situation.

## Pace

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

## Efficiency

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

### 1) Future Required Efficiency

- The first number shows the efficiency needed to get the maximum score based on
  how well things are going so far. This is calculated with the following
  formula:
  - `cards not gotten yet / maximum clues that it is possible to give before the game ends`
  - `cards not gotten yet` is simply `maximum possible score - cards gotten`.
- Players can mouse over the "i" icon beside "Efficiency" in order to see how it
  is being calculated.

### 2) Minimum Required Efficiency

- The second number shows the minimum possible efficiency needed to get a
  maximum score from the very beginning of the game.
- This is simply the _Future Required Efficiency_ before anyone on the team has
  taken any actions.
- Note that _Minimum Required Efficiency_ is calculated at the beginning of the
  game and will not change in the middle of the game if the maximum achievable
  score lowers.

### Manually Modifying Efficiency

- Players can manually modify the "cards gotten" term by clicking on the _Future
  Required Efficiency_.
- This is useful to account for cards that are _Finessed_, cards that are known
  to be trash, and so forth.

### A Guide to Using Efficiency in General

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

### A Guide to Using Efficiency as a Threshold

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
