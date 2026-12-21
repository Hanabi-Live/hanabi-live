# AGENTS.md

## Maintainer

The user is the sole maintainer of this project. Their GitHub username is
`Zamiell`. Their account on hanab.live is `James`.

## Starting work

When you receive a prompt:

- If you are not in a worktree, switch to the "main" branch and run `git pull`.
- If you are in a worktree, switch to detached HEAD and then run `git fetch` and
  `git merge --ff-only origin/main`.

Then, delete any local branches that do not exist on the remote.

Before you report that your work is done, stop each background command that you
started, and check that none of them still runs. A command that reads standard
input, such as `cat > file` with no input, never ends in a background shell.

Do the work in this checkout. Make another worktree only for work that runs at
the same time, such as subagents. Do not set `CARGO_TARGET_DIR`: the tests and
`bun run ui-screenshots` run the server from `server/target`.

## Configuration and customization

Do not add environment variables, configuration options, or customization unless
they are absolutely necessary or there is a strong, concrete reason. Prefer a
simple, documented behavior over speculative flexibility. When a new option is
justified, explain the use case and why a fixed behavior is insufficient.

## Constants

Name a limit, timeout, or protocol value once and refer to it everywhere,
including in error messages that state it. Derive related values (such as
`MAX_DECK_SIZE + 1`) instead of writing the result. Put values shared with
clients or the game catalog in `server/protocol`. A literal used once whose
meaning is obvious from context can stay inline.

## Styling

Style React components with Tailwind utility classes (with the `tw:` prefix),
not with new rules in `public/css`. Use the colors that
`packages/client-core/src/tailwind.css` maps from `public/css/tokens.css` (such
as `tw:bg-surface`), so that both themes work. The redesigned game screen ("New
UI") uses the `--game-screen-*` tokens, which the dark theme does not change.
When a screen moves to React, delete the stylesheet rules that only that screen
used.

Do not use the HTML `title` attribute for tooltips. The browser draws it as a
plain box that does not match the site's tooltips. Use the site's tooltip
instead. In React components, pass `tooltipRef("text")` (or `tooltipRefHtml` for
HTML) from `packages/client-core/src/tooltipRef.ts` as the element's `ref`.

When a shape joins two parts, such as a box and its arrow, draw its outline
around the joined shape, not around each part. Otherwise the outline breaks
where the parts meet. Check the joint in a zoomed screenshot.

Before you design a new button or animation for the New UI, load the
`frontend-design`, `game-feel`, and `game-ui-ux` skills, and follow them.

Every animation plays unless the player turns on the "Reduced motion" setting
(`session.settings.reducedMotion` in the store). It leaves out only animations
that decorate the game, never movement that shows what happened on a turn, such
as a card moving. Do not read the operating system's reduced-motion preference
(`prefers-reduced-motion` in CSS or `matchMedia`, or Tailwind's
`tw:motion-reduce:`). Players turn it on to make their system faster, but they
still want to see the animations in the game.

Never animate `background-color`, with a transition or with `animate()`. Chrome
157 runs such an animation on the compositor and can crash the tab (see commit
94a93b8bd). This includes Tailwind's `tw:transition` and `tw:transition-colors`.
To fade an element to a new color, put the color on a layer and fade the layer's
opacity. In the New UI, use `FadeLayer` from
`packages/client-core/src/FadeLayer.tsx`. A text color may animate, unless
something inside the element uses it as its background, such as `tw:bg-current`.

## Writing style

Write prose for people (replies, commit messages, pull request descriptions,
code comments, and documentation) about 80% of the way to ASD-STE100 Simplified
Technical English, as Andrej Karpathy recommends: short sentences, one idea per
sentence, active voice, and common words that have one meaning. Keep technical
names, such as identifiers, commands, and error messages, exact.

End a full sentence that tells the user something with a period, including in
tooltips and server messages, such as "No one else is here.". Do not end a label
with a period, such as a button name or text that leads into a list ("Set new
leader to"). When a message ends with an inserted value, such as a command, a
list, or a name, put a colon before the value and no period after it: "Missing:
{missing}".

## Documentation

Default to no documentation changes. Update prose only when explicitly requested
or when existing instructions would otherwise become incorrect or unusable. A
code change is not, by itself, a reason to add documentation.

Before adding documentation, identify the concrete reader action it enables. If
there is none, put the explanation in the commit or pull request instead. Do not
use documentation other than `docs/changelog.md` as a changelog, or as a place
to narrate implementation details, internal data flow, CI behavior, or build
metadata.

When a change adds, removes, or changes something that players or server
operators notice, add a one-line entry for it under today's date in
`docs/changelog.md` (dates newest first, such as `## November 8th, 2026`), in
the same commit. Add the entry at the bottom of that date's list. Do not add
entries for bug fixes, refactors, tests, CI, or other internal changes. Do not
add entries for changes to the New UI while it is in testing.

Update `docs/features.md` in the same commit only when a change adds or removes
a feature, or changes what a feature does. A change to how a feature shows its
information, such as a new style, a highlight, or a hint, is not a reason to
update it.

Keep installation instructions limited to the steps and configuration needed to
install and run the server. When a command changes, update that command rather
than adding paragraphs explaining the implementation behind it.

## When to add tests

Do not add tests for scripts or operational tooling, including installation,
deployment, migrations, backups, build helpers, and lint/cache utilities,
regardless of language. Use existing linters and direct checks instead.

Add application tests only for meaningful behavior changes or bug fixes. Keep
them focused and avoid redundant coverage.

## Fixing bugs

Before you fix a bug, show that it happens. Write a test that fails, or see the
bug in the running site with `bun run ui-screenshots`. In an audit, fix only the
bugs that you showed in one of these ways. Report the other findings, and do not
fix them: a fix that nobody ran can add a worse bug than the one it removes.

When a fix changes when a shared value is set or cleared, such as
`session.tableId` in the store, find every place that reads the value and check
each one. Name them in the commit message.

After a client fix, run the changed screen with `bun run ui-screenshots`. It
fails when a page throws an error.

## Browser testing

Chromium is the browser-test target. Do not add tests or audit requirements for
Firefox, WebKit, or other browsers. Fix a Safari bug only when a player reports
it and `bun run ui-screenshots --webkit` shows it. Every browser on an iPhone
uses WebKit.

To see or check the site's screens, use `bun run ui-screenshots`. Do not write a
separate browser script. The command starts this checkout's server with a
disposable database and seeded games, tables, and chat. It saves a screenshot of
each state at several widths to `dist/ui-screenshots`. It requires
`--reason "<text>"`, which says what the user should look at in the screenshots,
such as "The clue menu now stays open after a press on a hand.". The top of
`index.html` shows it. Use `--state` and `--width` to take fewer screenshots,
and `--dark` to show the dark theme. For a CSS change, add
`--compare <git ref>`: it reports every computed style that differs from the
stylesheets of that ref. If a screen or state that you need is missing, add it
to `packages/testing/src/uiScreenshotsStates.ts`. Keep one state for each screen
or main element. Do not commit a state that only checks one change, such as a
variant of a screen that another state shows. Make each state set up what it
shows, so that `--state` can run it alone. Mark it `isolated` unless it shows
the lobby, so that it runs in parallel with its own accounts. Wait for what the
page does, not for a fixed time.

The smallest supported width is 360px, the most common width of Android phones.
Every screen must fit at that width without scrolling sideways. Narrower screens
may wrap, but they must not break.

When other authenticated browser checks need test accounts, use the existing
shared accounts: `test` / `test`, `test2` / `test2`, and so on (username /
password). Choose an account that is not already in use. Do not change these
accounts' passwords or delete them during cleanup. Keep test interactions
confined to test accounts and their own tables.

To check something on the production site (https://hanab.live), such as a replay
that a player reports, sign in as `test` / `test`. Do not sign in as another
account.

When driving a browser, mute its audio (for Chromium, `--mute-audio`) unless you
are debugging sound.

When you port a legacy screen or element to React, it must still look almost the
same. Before the change, take detailed screenshots of every state that the port
touches, at every width. Take them again after the change, and compare each
pair. Fix every difference that is more than a pixel or two. Also run
`--compare <git ref>` against the commit before the port. Report the result in
text.

Before you commit a change that adds or modifies a UI element, take a screenshot
of each new or changed element with `bun run ui-screenshots` and show it to the
user, so that they can decide on it. Before you show a screenshot, open it and
look at it. Check that it shows what the `--reason` text says, such as an open
tooltip. If it does not, fix the state and take it again. Show only these
screenshots. Do not show screenshots that only check that a change, such as a
refactor, keeps a screen the same. Check those yourself, and report the result
in text.

Show game screens in a 5-player game, so that the user sees a crowded table. If
the state that you need has fewer players, add a 5-player state to
`packages/testing/src/uiScreenshotsStates.ts`.

When running in WSL, the host app cannot display screenshots that you send it.
Open them in the Windows browser instead. Each run of `bun run ui-screenshots`
deletes the screenshots of the run before it, so take all the screenshots that
you show in one run. Then open `index.html` in its output folder, which shows
every screenshot of the run. Do not open each screenshot alone: the browser
shows only the last one.
`f="$(realpath dist/ui-screenshots/index.html)" && test -f "$f" && explorer.exe "$(wslpath -w "$f")"`.
When `explorer.exe` cannot open a path, it opens the Documents folder and gives
no error. Thus, check that the file exists, and do not use a file name that has
a comma.

## Delivering changes

After making changes, complete the required checks, commit, and push
automatically to the "main" branch. Always rebase local commits onto upstream
changes instead of creating merge commits.

Each commit does one thing. Put each bug fix in its own commit, even when one
task, such as an audit, finds many bugs. Do not group fixes by area or by
package. A commit that needs "and" or a list in its subject does more than one
thing; split it. Put a fix's test in the same commit as the fix.

Use Conventional Commits for commit messages:
`type(optional-scope): description`, for example
`fix(client): clear stale spectators` or `docs: update setup instructions`.

When you tell the user about a commit, link it to GitHub. Do not give only its
hash in backticks. For example:
`[59abdc880 fix(server): send card identities before finishing a game](https://github.com/Hanabi-Live/hanabi-live/commit/59abdc880)`.

## Before pushing

Use `GITHUB_TOKEN` for GitHub CLI authentication:
`GH_TOKEN="$GITHUB_TOKEN" gh <command>`. If it is empty, source `~/.env` first:
`( set -a; source ~/.env; set +a; GH_TOKEN="$GITHUB_TOKEN" gh <command> )`. Do
not print or commit the token.

Use Bun for JavaScript dependency management; its version is pinned in the root
`package.json`. Use `bun install --frozen-lockfile`, `bun run <script>`, and
`bunx --bun --no-install <tool>`. Bun is also the JavaScript runtime. Commit
`bun.lock`, not an npm lockfile. `bun run test` runs five suites, each cached by
Turborepo and rerun only when its inputs change: `test-client` (Vitest),
`test-rust` (`cargo test`), `test-bun` (Bun's native test runner, including
integration tests against the compiled server), `test-critical-css` (fails when
`public/css/critical.min.css` is out of date; regenerate it with
`bun run build-critical-css`), and `test-ui-layout` (runs `ui-screenshots` on
New UI games, which fails when their hands, play stacks, and discard pile do not
line up at the top, and on moves between the lobby and a table, which fails when
a page throws an error). Run one with `bun run <suite>`; arguments to `test-bun`
go to the Bun test runner (such as `-t <pattern>`). The Rust and Bun suites each
start a disposable PostgreSQL server, which needs `initdb` and `postgres` on
`PATH` (or set `HANABI_TEST_DATABASE_URL` to one). Keep automatic `.env` loading
disabled in `bunfig.toml`; applications and build scripts manage their own
configuration.

External dependency versions belong in the root `package.json`
`workspaces.catalog`. Reference them with `catalog:` in package manifests; use
`workspace:*` for local packages. `bun run update` updates the catalog while
honoring `package-metadata.json` version locks. Use `bun pm pack` or
`bun publish` for the game library so catalog references are replaced with
normal versions in the published manifest.

Never add inline CSpell word lists, ignores, or disable directives to files. Add
legitimate project vocabulary to the `words` list in `cspell.config.jsonc`
instead.

Run the full repository linting suite from the repository root before every
push:

```sh
bash lint.sh
```

This is the same entrypoint CI uses for TypeScript checks, Rust formatting,
Clippy, Rust dependency checks, Prettier, spelling, ShellCheck, GitHub Actions
workflows (actionlint), and repository consistency. CI runs the JavaScript and
Rust checks in separate jobs; run the no-argument command above before pushing.
It requires Bun, JavaScript dependencies, the pinned Rust toolchain, cargo-deny,
cargo-machete, ShellCheck, and actionlint, but no running PostgreSQL service.

Run it against the final changes, even if package-specific checks already
passed. Fix any failures and rerun the full suite before pushing. If a required
check cannot run or still fails, report the blocker instead of pushing. Run the
relevant tests and builds as well; passing lint does not replace those checks.

`bash lint.sh` takes minutes. Do not use it to find errors while you work.
Instead, check only the files that you changed, from the repository root:

- `bunx --bun --no-install prettier --write <files>`
- `bunx --bun --no-install eslint --max-warnings 0 <files>`
- `bunx --bun --no-install tsc --noEmit`, from the directory of each changed
  package
- `bash scripts/dev/format-rust.sh`, and
  `cargo clippy --locked --workspace --all-targets -- -D warnings` from
  `server/`, for a Rust change

Run `bash lint.sh` when the work is done. When it fails, fix every failure in
its log and check the fixes with the commands above. Then run it again.

Bring in upstream changes before the final lint, so that you lint only once:

1. Commit your changes.
2. Run `git fetch` and `git rebase origin/main`.
3. Run `bash lint.sh` and the relevant tests.
4. Push. If the push is rejected because `main` moved, go back to step 2.

The root lint entrypoint caches package lint scripts in Turborepo's
`.turbo/cache` of the main checkout, which every worktree shares; CI restores
results from trusted `main` runs. Source changes invalidate dependent packages
through transit tasks. Keep shared lint configuration in `turbo.json` inputs.
The generated client version stays outside the cache inputs: lint uses its
tracked type declaration, not its changing runtime value. Rust and
repository-wide checks still run normally. To bypass package caching, run
`bunx --bun --no-install turbo run lint --cache=local:w`.

## Server and wire contracts

Report failures with the operation, a safe typed cause, and a diagnostic ID
using `server/src/errors.rs`. Preserve actionable details in clients; do not
replace them with generic errors. Never expose raw SQL, credentials, private
payloads, or arbitrary exception strings through public errors or telemetry.

The production server is Rust in `server/`; its binary is `hanabi-live`.
`server/engine` owns native game rules.

`server/protocol` owns every JSON payload exchanged between the server and its
clients, and the format of the game catalog in `packages/game/src/json`. It has
no database, actor, or game-engine dependencies. Clients use only the generated
schemas and their inferred types; do not hand-write TypeScript interfaces for
these payloads. Update the Rust DTOs (and the shared compatibility fixtures when
a change relies on a rule they do not cover), then run
`bash scripts/dev/generate-protocol.sh`. Commit the generated TypeScript files;
do not edit them by hand. `bash lint.sh` checks for generation drift. Keep
legacy compatibility differences explicit.

Bots also use the protocol. The two most popular bots are
[will-hanabi-bot/scala-bot](https://github.com/will-hanabi-bot/scala-bot) and
[michielbaird/hanab-bot-rs](https://github.com/michielbaird/hanab-bot-rs). When
a change to the protocol breaks a bot, tell the user, so that they can send a
pull request to it.

## Variant order

A recipe writes its modifiers in one order, which is also the order of the rows
of the variant builder: the suits, then the special ranks, the critical ranks,
the scarce rank, and the abundant ranks, then the rules about every clue, color
clues, rank clues, play, and the hand. A suit writes its flags in the order of
its menu in the builder: dark, reversed, and inverted. Every list of variant
rules follows this order, so that players see the same order everywhere. When
you add, remove, or move a rule, update each of these places:

- `SuitFlag`, `RecipeFlag`, and `RankRule::order` in
  `server/protocol/src/recipe.rs`, which set the order. Then run
  `bash scripts/dev/generate-protocol.sh`.
- The suffixes of a suit's name: `suit_flags_suffix` in
  `server/engine/src/naming.rs`, `getSuitFlagsSuffix` in
  `packages/game/src/recipeDeck.ts`, `getNamedSuit` in
  `packages/game/src/recipeName.ts`, and `getVariantSuit` in
  `packages/game/src/variantsInit.ts`.
- The rule fields of `CatalogVariant` in `server/protocol/src/catalog.rs`.
- `flag_property` in `server/engine/src/catalog.rs`.
- The flags that `Rules` leaves out in `server/engine/src/equivalence.rs`.
- The flags that `Behavior` leaves out, and the arms that read the modifiers, in
  `server/engine/src/recipe.rs`.
- `rank_modifier_name` in `server/engine/src/naming.rs`, and
  `RECIPE_FLAG_NAME_ENTRIES` in `server/protocol/src/lib.rs`.
- `LATER_RANK_CODES` in `packages/game/src/recipe.ts`.
- The rule properties in `packages/game/src/variantsInit.ts`.
- The rows of `packages/client-lobby/src/createGame/VariantBuilder.tsx`, the
  menu of a deck card in `packages/client-lobby/src/createGame/DeckEditor.tsx`,
  `FLAGS` in `packages/client-lobby/src/createGame/variantDescriptions.ts`, and
  the groups of rules, `Choice`, `getRecipe`, and `getRulesVariant` in
  `packages/client-lobby/src/createGame/variantBuilder.ts`.
- The "Rules" group of `packages/data/src/json/curatedVariants.json`. The
  achievements of these variants follow it: `AchievementId` in
  `server/protocol/src/http.rs`, `ACHIEVEMENTS` in `server/src/achievements.rs`,
  and the art in `packages/client-lobby/src/publicPages/Achievements.tsx`.
- The sections about rules in `docs/variants.md`.

A new order of recipes also needs a migration that rewrites the recipes of the
`variants` table and of the saved Create Game options. A recipe in another order
no longer parses.

## Production server

You can SSH to the production server with `ssh root@hanab.live`. The server runs
as the `hanabi` user from `/home/hanabi/hanabi-live`, using the `hanabi-live`
systemd service. Read its log with `journalctl --unit=hanabi-live`.

To deploy a new copy of the client code or the server code to production, run
`./deploy.sh` from your laptop, which uses SSH to connect and run the necessary
commands. If needed, you can inspect that file for more information.

(A new client version requires a graceful restart even if only TypeScript
changed.)

After a deployment, tell the user only that it succeeded, unless something did
not. Report a warning, an error, a failed check, or anything else that is not a
plain success. Do not list the checks that passed or the other commits that the
deployment included.

Live tables are in PostgreSQL, so `database-backup.sh` covers them. A binary
rollback cannot convert live state to another format.

Change production data only with a migration, never with `psql`. `migrate apply`
cancels a migration that blocks live queries, and `psql` does not. To read
production data, use queries that take no explicit locks.

**Never use `systemctl restart` or `systemctl stop` on a running game server.**
Use `/gracefulRestart` to restart, `/gracefulStop` to stop immediately while
preserving active games for recovery. Verify a successful process exit before
maintaining storage; a successful HTTP response only acknowledges the request.
`systemctl start` is only appropriate when the server is already stopped. An
HTTP success response does not prove a graceful restart has finished: verify the
new start in the log, running revision, restored tables, client assets, and
logs. The PID does not change, because the server replaces its own process.

## Discord links

When the user gives you a Discord link, read the messages through the Discord
API with the bot token in `DISCORD_TOKEN`. Send it as
`Authorization: Bot $DISCORD_TOKEN`. For example, for a link to
`https://discord.com/channels/<guild>/<channel>/<message>`, fetch
`https://discord.com/api/v10/channels/<channel>/messages/<message>`. If
`DISCORD_TOKEN` is empty, read it from `/home/hanabi/hanabi-live/.env` on the
production server. Do not print or commit the token.

## Posting on GitHub

Post comments on issues, and close issues, from the bot account
`hanabi-live-issues-bot`, not from the user's account. Show the user a draft
first, and post it only after they approve it. Write it so that the bot does not
speak as the user: "There are no plans to add this.", not "I don't plan to add
this.".

`GITHUB_TOKEN` is the user's account (`Zamiell`). Use it to read GitHub and to
push, not to post comments.

The bot is a GitHub App that can only read and write issues. Its credentials are
only on the production server, in `/home/hanabi/hanabi-live/.env`:
`GITHUB_APP_ID`, and `GITHUB_APP_PRIVATE_KEY_FILE`, which is a path relative to
that directory. To post, pipe a Python script to
`ssh root@hanab.live python3 -`, so that the key stays on the server. In the
script:

1. Sign a JWT (RS256) with the key, using the `openssl` command. Its `iss` is
   the app ID, and it lasts at most 10 minutes.
2. With the JWT, get the installation ID from
   `GET /repos/Hanabi-Live/hanabi-live/installation`. Then get a token from
   `POST /app/installations/<id>/access_tokens`.
3. With the token, call the API, such as
   `POST /repos/Hanabi-Live/hanabi-live/issues/<number>/comments`.
4. Revoke the token with `DELETE /installation/token`.

Do not print or commit the key or the tokens.

## Database migrations

Use `./hanabi-live migrate status` to inspect migration state and
`./hanabi-live migrate apply` to apply pending migrations before restarting.
From a source checkout, run
`cargo run --manifest-path server/Cargo.toml -- migrate status` from the
repository root. The server embeds `install/migrations` and applies them with
SQLx, recording them in `_sqlx_migrations`, using the existing `.env` database
settings. Applying to an empty database installs `install/database_schema.sql`.
Migrations never run automatically during server startup.

The supported migration baseline is recorded in
`install/migrations/baseline.txt`. Do not edit applied SQL; retire it only with
an explicit baseline change. Keep new files numbered consecutively after the
baseline, use forward migrations without a down-migration section, and update
`install/database_schema.sql` in the same change. Fresh installations record the
current schema version. Older databases must reach the baseline using an earlier
release before upgrading.

Once a migration has been applied to production and verified working, retire it:
delete its file, raise `install/migrations/baseline.txt` to its number, and
remove code and tests that only support the older schema. The schema version
stays the same.

Migrations normally run in transactions. Operations such as concurrent index
creation require `-- no-transaction` as the file's first line and safe recovery
after partial failure.

A migration that must run while no server runs, such as one that counts
statistics that a saving game would change, has `-- requires-stop` among the
comment lines at its top. `./deploy.sh` then stops the server for it, and
`migrate apply` refuses it while a server runs. Such a migration also has
`-- downtime-minutes: N`, the measured downtime rounded up to whole minutes.
`./deploy.sh` refuses to stop the server without it, and tells players how long
the site is down.

Before you deploy a `-- requires-stop` migration, tell the user how long the
site will be down, and wait for their approval. Measure the time on a local copy
of production data, such as a restored nightly backup. A migration that changes
only metadata needs no measurement.

While migrations run on production, do not query the tables that they change.
Even a size query, such as `pg_total_relation_size`, waits for their locks, and
`migrate apply` then cancels the migration. To watch progress, read only
`pg_stat_activity`, the `pg_stat_progress_*` views, `pg_class`, and the
deployment log.

Some tables (such as `table_chat`) are very large:

- Adding a nullable column or a constant default is safe while the server is
  online.
- `ALTER TABLE` blocks all reads and writes of the table until its transaction
  commits. Never run it before slow statements in the same migration; put it in
  its own migration or last.
- A migration file is sent as one query string, so it cannot commit partway: a
  `DO` block or procedure cannot `COMMIT`, and `VACUUM` cannot run. Every row it
  changes stays locked until it ends. To work in batches, split the work across
  migrations, which each commit. When a pending migration has `-- requires-stop`
  and none has `-- no-transaction`, all pending migrations run in one
  transaction, so that a failure undoes them all and the previous release can
  start again.
- Do slow work only on rows the server does not write. Update rows that it
  writes (such as `users` and the statistics tables) last, from values computed
  beforehand in temporary tables. Check what triggers do: deleting a game
  updates its players' `users` rows.
- Before writing a migration that changes many rows, count them with read-only
  queries against production, and plan lock duration and disk headroom.
  `migrate apply` cancels a migration when a live query waits too long for its
  locks (`MAX_BLOCKED_WAIT` in `server/src/migrations.rs`).
- To change a large column's type or format: add a new nullable column, deploy
  code that writes both, backfill it, deploy code that reads the new column,
  then drop the old one. Never rename or drop a column the running server still
  uses.
- Add `CHECK` constraints with `NOT VALID`, then `VALIDATE CONSTRAINT` without
  blocking normal reads and writes.
- A migration that changes stored game data, such as the values of actions, also
  changes the same data in live games: the `live_tables` payloads and the
  `live_table_parts` rows. Do not make it refuse to run when a live table uses
  the data. Players can start such a table at any time, so the deployment then
  fails.
