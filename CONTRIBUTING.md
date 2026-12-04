# Contributing to the Hanab Live Project

With issues:

- Use the search tool before opening a new issue.

With pull requests:

- First, read the [installation instructions](docs/install.md).
- Your pull requests need to pass the linter. Run the "lint.sh" script before
  you submit your pull request.
- We hang out in [the Discord server](https://discord.gg/FADvkJp) in the
  `#website-github` channel. Come say hi.

## Creating a New Variant

- First, create a GitHub issue to discuss how the variant should work and if it
  should be implemented at all.
- Next, create the variant on your local computer by following the below steps.
- If your variant adds new suits into the game, modify "suits.json" and add them
  at the end.
- A variant is its recipe, such as `r-y-g-b-p-bk_1pi`. The server reads recipes
  in "server/protocol/src/recipe.rs", builds variants from them in
  "server/engine/src/recipe.rs", and names variants in
  "server/engine/src/naming.rs". The client names variants in
  "packages/game/src/recipeName.ts". A new rule needs a change in each of these
  files, and a place in the variant builder of Create Game.
- Note that the clue color palette will add clue colors from left to right for
  the variant in the order that the suits are listed for that variant.
- Run a test game to make sure everything in the new variant works as intended.
- Run "./lint.sh" to make sure that your changes pass the linter.
- Submit a pull request.
