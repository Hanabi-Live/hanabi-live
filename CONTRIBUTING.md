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
- You do not have to manually change "variants.json" or "variants.txt", as those
  files are automatically created by the "create-variants-json" script.
- Instead, find the file "getVariantDescriptions.ts" and look for the
  "variantDescriptions" variable. This contains the functions that create each
  variant. You need to create a new function and add it to this list. (You can
  use an existing function as a template.)
- Note that the clue color palette will add clue colors from left to right for
  the variant in the order that the suits are listed for that variant.
- Once your modifications are complete, run `bun run create-variants-json` to
  create a new version of "variants.json" and "variants.txt". (The server reads
  its named variants from "variants.json". It creates other variants from their
  recipes.)
- Run a test game to make sure everything in the new variant works as intended.
- Run "./lint.sh" to make sure that your changes pass the linter.
- Submit a pull request.
