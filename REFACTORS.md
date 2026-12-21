# Refactors

Each section is one audit of the codebase. An item lists the files, what to
change, why, and the impact. Check an item off when it lands.

## December 21st, 2026

This audit read the source files of eleven areas (about 1,100 files). It leaves
out the items of the December 20th audit, done or not. Nothing has changed yet.
Before you remove code that an item calls dead or duplicated, check it again
with a search. Before you fix an item that starts with "Bug:", show the bug
first, as AGENTS.md says.

### Server: table actors (`server/src/actors`)

#### Table actor core (`table.rs`, `hub.rs`, `mod.rs`, `membership.rs`, `replay.rs`)

- [x] **One setter for a table's owner and replay leader** — Files:
      `server/src/actors/table.rs` (`present_leader`, lines 403–404),
      `server/src/actors/membership.rs` (`leave`, lines 338–346),
      `server/src/actors/replay.rs` (`leader`, lines 225–234),
      `server/src/model.rs` (`ReplayState::set_leader`). Change: Add
      `TableSnapshot::set_owner(&mut self, owner: UserRef)`. It sets `owner`
      and, in a replay, calls `replay.set_leader(owner.user_id)`. Use it in the
      three places. Why: Three copies of "set `next.owner`, then match
      `Phase::Replay` and call `set_leader`" exist. If a copy forgets the second
      step, the hypothetical position is not reset (the bug that `set_leader`
      exists to prevent). Note: `ReplayState.leader` is write-only. Only
      `set_leader` reads it, to compare with the new leader. It duplicates
      `table.owner.user_id`. Removing it needs a checkpoint migration, the same
      as the rejected `Snapshot` field removals, so keep it unless that decision
      changes. Impact: medium.
- [ ] **Delete `ExtraOptions.custom_seed`, or make `custom_deal` follow the
      requested seed** — Files: `server/src/actors/play.rs` (`info`, lines
      523–546), `server/src/actors/setup.rs` (`replay_table`, line 247),
      `server/src/model.rs` (`ExtraOptions`). Change: Commit a07229952 removed
      the "Replay Game" deal, which was the only writer of `custom_seed` for a
      live table. Now only `replay_table` writes it (as `snapshot.seed`), and
      only `info` reads it, to compute `custom_deal`. In a live game
      `custom_deal` is therefore always false, and in a replay `!live` already
      shows the seed. Decide one of two things. Either `custom_deal` reads
      `set_seed_suffix.is_some()` (the deal that the table now chooses, which
      the comment "Its players chose a custom deal" describes). Or delete
      `custom_seed` and pass `custom_deal: false`. `/seed` in `chat.rs`
      `game_detail` hides the seed of every live game, so the second option
      matches it. Then put the "is the seed visible" rule in one helper for both
      `info` and `game_detail`. Why: Dead state that is saved in every replay
      checkpoint, and a rule ("a live game hides its seed") written twice with
      different exceptions. Removing the field needs a checkpoint migration
      (`deny_unknown_fields`). Impact: medium. Partly done: a live game now
      shows a seed that its players chose, and the server reads `customSeed` but
      no longer writes it. Next release: delete the field, with a migration that
      removes the key from the heads that still hold it.
- [x] **Fix the misplaced doc comment on `ensure_running`** — Files:
      `server/src/actors/hub.rs` (lines 234–236, 252). Change: Move "Whether `s`
      is the user's newest connection and still open. A session closes when the
      server loses ownership of the live tables, so this also checks ownership."
      from `ensure_running` to `current` (line 252). Why: Today `ensure_running`
      has a three-line doc whose first two lines describe another function, and
      `current` has no doc. Impact: low.
- [x] **Make the hub's internal fields private** — Files:
      `server/src/actors/hub.rs` (`Hub`, lines 46–63). Change: Only `sessions`
      and `tables` are used outside `hub.rs` (in `tests.rs`). Make `receiver`,
      `sender`, `closing`, `store`, `tasks`, `capacity`, `reservations`,
      `next_reservation`, `info`, and `integrations` private. Why: Ten
      `pub(super)` fields have no reader outside the file. Narrower visibility
      shows what tests touch, and the `dead_code` lint can then check them.
      Impact: low.
- [x] **Wrap the blocks in an `Arc` once in `register`** — Files:
      `server/src/actors/hub.rs` (`register`, lines 909–918, 944). Change: Start
      with `let blocks = Arc::new(blocks);`. Clone the `Arc` for each
      `Command::Reconnected` and for `Presence::new`. Why: Today each seated
      table gets its own `Arc::new(blocks.clone())`, which copies the whole set
      for each table. Then a fourth copy goes into the presence. Impact: low.
- [x] **Build each `PregamePlayer` in one closure** — Files:
      `server/src/actors/table.rs` (`pregame_messages`, lines 502–516). Change:
      Replace `filter_map(|p| p.user_ref().ok()).zip(self.table.players())` with
      one
      `filter_map(|p| Some(PregamePlayer { user: p.user_ref().ok()?, .. }))`.
      Why: The `zip` pairs the filtered list with the unfiltered list. A seat
      without a user would shift every later player's `present` and `stats` to
      the wrong player. Today pregame seats always have users, so this is
      fragility, not a bug. Impact: low.
- [x] **Read the game once in `clock`** — Files: `server/src/actors/table.rs`
      (`clock`, lines 1232–1237). Change: `clock` reads `self.table.game()` with
      "A clock was read without a game" and then calls `self.timers()` with the
      same context. `timers` cannot fail once the game exists. Compute
      `Timers::of(s, live, self.elapsed_ms())` from the `s` it already has. Why:
      A duplicated lookup and a duplicated error text. Impact: low.
- [x] **Make `can_play_again` a plain lookup** — Files:
      `server/src/actors/table.rs` (`can_play_again`, line 363). Change: Use
      `self.table.is_seated(s.user)`, not `self.seat(s).is_ok()`. Why: `seat`
      builds a rejection error only so that the caller can throw it away.
      Impact: low.
- [x] **Name the repeated restart refusals once** — Files:
      `server/src/actors/table.rs` (`wrong_phase`, lines 57–58),
      `server/src/actors/replay.rs` (`restart_players`, lines 347, 351;
      `decline_restart`, line 532). Change: Add consts for "Only the shared
      replay leader can restart." (3 copies) and "Not a shared replay." (2
      copies). Why: AGENTS.md "Constants": the same refusal text is spelled in
      several places. Impact: low.
- [x] **Use the phase accessors in `join` and `tag`** — Files:
      `server/src/actors/membership.rs` (`join`, lines 117–119),
      `server/src/actors/replay.rs` (`tag`, line 101). Change: In `join`,
      replace
      `if let Phase::Pregame { players, .. } = &mut next.phase { players.push(player); }`
      with `pregame_mut(&mut next)?.0.push(player)`. In `tag`, replace
      `next.game_mut().or_reject("No game.")` with `game_mut(&mut next)?`. Why:
      `join` silently drops the player outside a pregame, where the rest of the
      actor reports an internal error. `tag` is only reachable from the live and
      replay phases, so a user-facing rejection there is the wrong kind of
      error. Impact: low.
- [x] **One prologue for a seated player's live command** — Files:
      `server/src/actors/play.rs` (`action`, `terminate`, `idle_reset`,
      `pause`). Change: All four start with `ensure_attending`, then `seat`,
      then `live()`. Add
      `fn live_seat(&self, s: &Session) -> CommandResult<(usize, &Snapshot)>`.
      Why: The same three-step guard appears four times. Impact: low.

#### Chat (`chat.rs`)

- [x] **Let `kick` reuse `say`'s save-and-send tail** — Files:
      `server/src/actors/chat.rs` (`say`, lines 662–686; `kick`, lines 793–810).
      Change: Split `say` into a part that takes the candidate
      (`say_in(next, session, text, replies)`). `kick` changes the roster in the
      same candidate and then calls it, and adds its own `remove_attendee` and
      `pregame_messages` to the effects. Why: `kick` copies `say`: authored chat
      plus a server reply, then `push_chat`, `persist`, `add_chat` for each, and
      `stop_typing`. Impact: low.

#### Replay import (`import.rs`)

- [x] **Match the module's visibility, and compute the seed once** — Files:
      `server/src/actors/import.rs` (`Imported`, `parse`, `snapshot`; lines
      85–89, 168). Change: Make `Imported`, its fields, `parse`, and `snapshot`
      `pub(super)`, as in the other actor modules (the module itself is
      private). Compute `let seed = (!seed.is_empty()).then_some(seed);` once,
      and use it for `seeded` and for `GameSetup.seed`. Why: `pub` in a private
      module hides unused items from the lint. The "empty seed means none" rule
      is written twice. Impact: low.

#### Tests (`tests.rs`, `protocol_tests.rs`)

- [x] **Use `saved_actor` in place of copied `TableActor::new` setups** — Files:
      `server/src/actors/tests.rs` (lines 1006–1021, 1043–1059 are exact copies;
      525–551, 614–639, 853–870 are variants),
      `server/src/actors/protocol_tests.rs` (lines 1974–1985, 2023–2034,
      2427–2438 are exact copies). Change: Call `tests::saved_actor`. For the
      variants, add parameters (the saved table, and returning the capacity
      semaphore for the test that checks it) instead of copying the body. Why:
      Eight copies of the channel, semaphore, `saved_at`, and 6-argument
      `TableActor::new`. A new actor field must be added in each. Impact:
      medium.
- [x] **A fixture for a pregame with more players** — Files:
      `server/src/actors/tests.rs` (`pregame`, line 324; lines 1687–1694),
      `server/src/actors/protocol_tests.rs` (lines 1966–1973, 2015–2022,
      2417–2426). Change: Add `tests::pregame_with(id, &[(UserId, &str)])`, or a
      `Player::test(id, name)`, that builds the `Player` literal with
      `zero_stats()`. Why: Four copies of the
      `if let Phase::Pregame { players, .. }` + 4-field `Player` literal.
      Impact: low.
- [x] **A fixture for a live game, like `review`** — Files:
      `server/src/actors/tests.rs` (lines 616–628, 668–679, 750–761). Change:
      Add `fn live(id) -> Result<TableSnapshot>` next to `review`: import the
      2-player game, seat Alice and Bob, and put it in `Phase::Live`. Why: Three
      copies of the same 12 lines. Impact: low.
- [x] **Call `start_hub` where tests copy it** — Files:
      `server/src/actors/protocol_tests.rs` (lines 458–468 and 1575–1585).
      Change: Replace each copy with `h.start_hub().await?`. Why: Both are
      line-for-line copies of `Harness::start_hub` (lines 304–317). Impact: low.
- [x] **More harness shortcuts** — Files: `server/src/actors/protocol_tests.rs`.
      Change: Add `h.spectate(i, id)` (33 copies of
      `h.send(i, "tableSpectate", json!({"tableId":id}))`), `h.reattend(i, id)`
      (19 copies), `h.chat(i, id, text)` (about 25 copies), and
      `h.settle(indexes)` for `barrier` followed by discarding `frames` (51 bare
      `h.frames(n);` statements, mostly after a barrier). Why: Same reason as
      the earlier `h.join`: shorter tests that state their intent. Impact: low.
- [x] **One helper for the harness index of the active player** — Files:
      `server/src/actors/protocol_tests.rs` (lines 512–516, 595–599, 1711–1715,
      4693–4697 use `h.users.iter().position(..)`; lines 2544 and 5011 use
      `user().get() - 1`). Change: Add
      `fn active_index(&self, table: &TableSnapshot) -> Result<usize>`. Why: Six
      copies, in two different forms. Impact: low.
- [x] **Helpers for table IDs in JSON and for the imported-replay request** —
      Files: `server/src/actors/protocol_tests.rs` (`create`, `replay`; lines
      900–903, 1568, 2085, 2203, 2644–2647; replay JSON at 248, 883, 898, 918,
      1532, 1560). Change: Add `fn table_id(value: &Value) -> Result<TableId>`
      for the 7 `as_u64` + `TableId::new` conversions. Add
      `fn imported_replay(visibility: Value) -> Value` for the 6 copies of the
      `{"source":{"type":"imported","game":{"playerNames":["Alice","Bob"],"seed":"p2v0s1"}}, ...}`
      request, and use `h.create` (it already takes `maxPlayers`) in
      `trying_to_join_a_full_table_tells_its_players_once`. Why: Repeated
      literals and conversions. Impact: low.
- [x] **Use `request` for hand-written hub round trips in tests** — Files:
      `server/src/actors/tests.rs` (12 `oneshot::channel()` uses for `Stop`,
      `Reply`, `Register`, `ReserveSeats`),
      `server/src/actors/protocol_tests.rs` (lines 4470–4480 `Operations`,
      5057–5059 `Quiesce`, 5068–5070 `Stop`). Change: Call
      `super::request(&sender, |reply| HubCommand::…)`, as `Harness` already
      does (line 2352 uses it for `Quiesce`). Why: The same channel, send, and
      await pattern, which the earlier audit removed only from the harness
      methods. Impact: low.
- [x] **One `TableView` fixture for hub tests** — Files:
      `server/src/actors/tests.rs` (lines 1237–1244, 1362–1369, 1612–1619).
      Change: Add `fn player_view(user, listing) -> TableView`. Why: Three
      6-field literals that differ only in the user and `listing`. Impact: low.
- [x] **Share the `user_stats` lock and the max-score insert** — Files:
      `server/src/actors/protocol_tests.rs` (lines 3943–3950 and 4002–4009;
      `mark_complete_except` at 3294 and the inline copy at 3819–3827). Change:
      Add `fn lock_user_stats(h) -> Transaction`. Give `mark_complete_except` a
      `num_players` parameter, and use it for the 3-player insert in the
      achievement test. Why: Two copies of the lock block with its `#[expect]`.
      Two copies of the `UNNEST` insert, which differ only in the player count.
      Impact: low.

### Server: core, accounts, HTTP, lobby, integrations, and `install/`

#### Release and deployment

- [x] **Delete the release check in Rust that release.py already does** — Files:
      `server/src/release.rs`, `server/src/server.rs`, `install/release.py`.
      Change: Delete `release::verify`, `enter`, `inventory`, `safe_path`,
      `private_path`, `Manifest`, `RUNTIME_LINKS`, `MANIFEST`, `RELEASE_FORMAT`
      and `RELEASE_PLATFORM`, and the two `release::enter()` calls in
      `server.rs`. Remove the `RUNTIME_LINKS` cross-reference comment in
      `release.py`. Why: `release.py stage` runs `verify`, which makes the same
      checks and also runs `--version`. The production root refuses a
      `release.json` (`deploy.py running_server`), so the Rust check runs again
      only in `prepare --check-startup`. Python `sensitive_path`/`safe_name`
      copy Rust `private_path`/`safe_path`, and the two copies can drift.
      Impact: medium.
- [ ] **Fix the swapped doc comments in release.rs** — Files:
      `server/src/release.rs`. Change: "The installation's files that a
      deployment links..." is above `MANIFEST`, and the doc of `MANIFEST` is
      above `RUNTIME_LINKS`. Swap them. Skip this if the item above removes
      both. Why: Wrong comments. Impact: low. Not done: the item above deleted
      `release.rs`.
- [x] **Fix the stale comment in restart::executable** — Files:
      `server/src/restart.rs`. Change: "Keep the original launch symlink so an
      atomically replaced release can be selected" names a symlink that no
      longer exists. `deploy.py` replaces the binary with `os.replace`. Say that
      the path from `argv[0]` finds the new binary, and that `current_exe`
      points at the deleted one. Why: A stale comment from the removed release
      store. Impact: low.
- [x] **Match a gate job name in one helper** — Files: `install/deploy.py`.
      Change: `job["name"] == name or job["name"].startswith(f"{name} (")` is
      written in `gate_jobs` and in `await_approved_run`. Add
      `is_gate_job(job, name)`. Why: Two copies of a rule that must match.
      Impact: low.

#### Core storage and SQL

- [x] **Name the stored value of a normal end once** — Files:
      `server/src/achievements.rs`, `server/src/database.rs`,
      `server/src/archive.rs`. Change:
      `end_condition_to_db(EndCondition::Normal)` is computed 6 times
      (`all_wins`, `all_streaks`, `played_games`, `counted_games`,
      `delete_games`, `recount_users`). Add one `const NORMAL_END: i16`. Why:
      Repeated work and a value named in many places. Impact: low.
- [x] **Let the caller of count_game decide which games count** — Files:
      `server/src/archive.rs`, `server/src/database.rs`. Change: `count_game`
      takes `normal: bool` and returns early when it is false. It takes a
      `&Variant` only for its ID. Its doc "Adds a game to its players' game
      counts" is wrong, because only normal games count. Call it only for a
      normal end, pass the variant ID, and fix the doc. Why: A boolean parameter
      and a wrong comment. Impact: low.
- [x] **Remove the copies in achievements.rs** — Files:
      `server/src/achievements.rs`. Change: `NoVariant10Wins` is a full
      `Definition` that equals `wins(..., DEFAULT_VARIANT_RECIPE)`; use the
      helper. `max_scores()` and the Players branch of `QueryRows::add` both
      build the curated (id, max score) list; build it once. The "won" check in
      `needed_variants` and the `of` closure in `progress` both repeat the
      `first_win` row lookup. Why: Duplication. Impact: low.
- [x] **Share the save step of store::commit** — Files: `server/src/store.rs`.
      Change: The encode, `written_bytes`, `save_in` and `Saved` block is
      written twice, for the table and for the spawn. Add one helper. Why:
      Duplication. Impact: low.
- [x] **Remove the test-only branch of cancel_lobby_reads** — Files:
      `server/src/store.rs`. Change: `cancel_lobby_reads` tests
      `lobby_name.is_empty()`, which only the test fixture's empty pool names
      reach. Give the fixture real names and delete the branch. Why: Test code
      in a production path. Impact: low.
- [x] **Add a test constructor for Player** — Files: `server/src/store.rs`.
      Change: The tests build
      `Player { id, name, bot: false, stats: zero_stats() }` about 6 times. Add
      `#[cfg(test)] Player::test(id, name)`. Why: Copied test code. Impact: low.
- [x] **Use the production table_exists in migration tests** — Files:
      `server/src/migrations.rs`. Change: The tests define their own
      `table_exists`. Call the one that production code has. Why: A copy that
      can drift. Impact: low.
- [x] **Compute the recipe name once in add_variant** — Files:
      `server/src/variants.rs`. Change: `add_variant` computes `recipe_name`,
      then `record_variant` computes it again and overrides the name. Pass the
      name in. Why: Repeated work. Impact: low.

#### Configuration, server startup and errors

- [x] **Report background failures through errors.rs** — Files:
      `server/src/server.rs`, `server/src/variants.rs`,
      `server/src/operations.rs`. Change: `server.rs:283` ("Writing the
      achievements failed"), `server.rs:302` (integrations), `variants.rs:49`,
      and `operations.rs:432` ("Database metrics unavailable") log with
      `tracing::error!`/`warn!` and `{error}`. Use
      `Report::from_error(..).log()`, and `app.alert` where an alert is due.
      Why: AGENTS.md says to report failures with an operation and a diagnostic
      ID through errors.rs. These skip the ID and the safe cause. Impact:
      medium.
- [x] **Make Integrations::start infallible** — Files:
      `server/src/integrations/mod.rs`, `server/src/web.rs`,
      `server/src/server.rs`. Change: `Integrations::start` returns
      `Result<Arc<Self>>`, but no path returns an error. Return `Arc<Self>`. The
      warn branch in `server.rs:302` then only handles a second start. Why: A
      dead error path. Impact: low.
- [x] **Finish mapping lifecycle refusals in one place** — Files:
      `server/src/operations.rs`, `server/src/web.rs`. Change: `guard` in
      operations.rs writes its own `LiveStateUnavailable`/`ServerDraining`
      `Report` texts, and `check_origin` in web.rs writes "The server is
      draining for maintenance.". Use `Fault::from(Refusal)` there too. Why: The
      done item "Map lifecycle refusals to faults in one place" missed these
      copies. Impact: low.
- [x] **Remove Control.version** — Files: `server/src/operations.rs`,
      `server/src/operations_tests.rs`. Change: Production always sets
      `Control.version` to `restart::version()`. Only the tests set another
      value ("test-commit"). Call `restart::version()` and change the tests to
      expect it. Why: A field that exists only for tests. Impact: low.
- [x] **Fix the stale Runtime doc** — Files: `server/src/lifecycle.rs`. Change:
      "Tests without a database leave it out" is wrong, because `Control` now
      always has a `Store`. Fix the doc, or move the fields into `Control`. Why:
      A stale comment. Impact: low.
- [x] **Check MAX_GAME_ACTIONS in one place** — Files: `server/src/game.rs`.
      Change: The `MAX_GAME_ACTIONS` check is written 3 times (`rebuild`,
      `restore_steps`, `replay_valid`). Add one helper. Why: Duplication.
      Impact: low.

#### Accounts

- [x] **Bug: the username length check counts bytes but says characters** —
      Files: `server/src/accounts/normalization.rs`. Change: `validate_username`
      compares `name.len()` (bytes) with
      `MIN_USERNAME_LENGTH`/`MAX_USERNAME_LENGTH`. Its messages say "Usernames
      must be 15 characters or fewer." and "2 characters or more.". An 8-letter
      Cyrillic name (16 bytes) is refused with "15 characters or fewer". Count
      `chars()`, or say "bytes" in the message. `model.rs:487` and
      `actors/import.rs:62` use the same byte count. Why: The message is wrong
      for players with non-Latin names. Impact: low.
- [x] **Remove the repeated responses in accounts/mod.rs** — Files:
      `server/src/accounts/mod.rs`. Change:
      `(StatusCode::UNAUTHORIZED, Json(Notice { code, .. }))` is built 3 times
      (PasswordResetRequired, NoAccount, outdated client). The `logged_out`
      closure copies `unauthorized()`. `bad_request` copies
      `HttpError::bad(..).json()`.
      `Json(UserRef { UserId::try_from(id)?,     username })` is built 3 times.
      `identity` and `password_hash` repeat the same message for a body
      rejection and a decode failure. Add one helper for each, and one JSON-body
      reader. Why: Duplication. Impact: low.
- [x] **Build the test Session with Identity::test** — Files:
      `server/src/transport.rs`, `server/src/lobby/tests.rs`. Change:
      `Session::new` builds `Identity::test(user.get(), "")`, then sets `name`
      and `normalized_name` again. Call `Identity::test(user.get(), &name)`. In
      `lobby/tests.rs`, `caller(id, name)` only calls `Identity::test`; call it
      directly. Why: Needless code. Impact: low.

#### Lobby

- [x] **Remove the dead caller check in lobby::dispatch** — Files:
      `server/src/lobby/mod.rs`. Change: `if caller.user.get() <= 0` cannot be
      true, because `UserId` is always positive. Delete it. Why: Dead code.
      Impact: low.
- [x] **Use non-null overrides in private_history** — Files:
      `server/src/lobby/chat.rs`. Change: `private_history` uses COALESCE on
      columns and then `.context("Missing ...")` on each one. Use `AS "name!"`
      overrides in the query. Why: Needless error paths. Impact: low.

#### Public HTTP

- [x] **Mark the current profile button by page, not by title** — Files:
      `server/templates/profile-buttons.html`,
      `server/src/public_http/pages.rs`. Change: The template's `selected_title`
      column repeats the titles that `pages::page` sets ("Profile", "History",
      "Tagged Games", "Best Scores"). Compare `page == route` and remove the
      column. Also remove `v["page"] = json!("profile")`, which `page` already
      holds. Why: Two copies of the titles that must match. Impact: low.
- [x] **Use projectName in public-page.html** — Files:
      `server/templates/public-page.html`, `server/src/public_http/pages.rs`.
      Change: The template writes "Hanab Live" twice, though `render` passes
      `projectName`. Use `{{ projectName }}`. Why: A name written in several
      places. Impact: low.
- [x] **Remove the "Main" title sentinel** — Files:
      `server/src/public_http/pages.rs`, `server/templates/layout.html`. Change:
      `main_page` passes `title: "Main"` only so that `layout.html` can test
      `title != "Main"`. Pass no title and test `title is defined`. Why: A
      string used as a flag. Impact: low.
- [x] **Say once which game list has one variant** — Files:
      `server/src/public_http/data.rs`. Change: `filterable_columns`,
      `list_parameters` and `list` (`one_variant`) each match
      `PublicGameList::Seed` against the other three lists. Add one
      `const fn one_variant(list)` and use it in all three. Why: Three copies of
      one rule. Impact: low.
- [x] **Pass a column, not a string, to push_compare** — Files:
      `server/src/public_http/data.rs`. Change: `push_compare` chooses the bind
      type with `column == "id"`, and `Selection.filters` holds
      `(&'static str, i64)`. Store `GameListColumn` (and an ID column for
      `start`/`end`), and choose the type from it. Why: A typo in a column name
      would bind the wrong type with no error. Impact: low.
- [x] **Let GameId check the export ID** — Files:
      `server/src/public_http/replay.rs`. Change: `export` filters
      `i32::try_from(id)` and `>= 1`, then calls `GameId::try_from`, and it
      writes "That game does not exist in the database." twice. Map the
      `GameId::try_from(id)` error to the not-found error once. Why:
      Duplication. Impact: low.

#### WebSocket and dispatch

- [x] **Send the diagnostic ID when bootstrap fails** — Files:
      `server/src/web/socket.rs`. Change: When `bootstrap` fails, `connection`
      sends `Notice::new("Account initialization failed.")`, and `websocket`
      logs the error later with a new diagnostic ID. Build the `Report` first,
      send `report.notice()`, and log that report. Why: AGENTS.md says to keep
      the diagnostic ID in clients. The player cannot give the ID that the log
      has. Impact: low.
- [x] **Remove the extra database check in the web test fixture** — Files:
      `server/src/web/test_support.rs`. Change: `Fixture::start` checks
      `HANABI_TEST_DATABASE_URL` before `TestDb::create`, which makes the same
      check and prints why it skips. Delete the first check. Why: A duplicate
      check that hides the skip message. Impact: low.
- [x] **Fix the stale test name and literal in integration_tests** — Files:
      `server/src/web/integration_tests.rs`, `server/src/web.rs`. Change: Rename
      `websocket_defers_lobby_reads_without_an_opt_in_postgres`, because commit
      18589f4a9 removed the opt-in. Replace `acquire_many_owned(64)` with
      `LOBBY_SLOTS` (make it `pub(super)`). Why: A stale name, and a literal
      that copies a constant. Impact: low.

#### Integrations

- [x] **Remove the orphan doc comment in discord.rs** — Files:
      `server/src/integrations/discord.rs`. Change: "/// The administrator's
      reason for the downtime, if they gave one." sits above
      `#[cfg(test)] mod tests` (line 736) and documents nothing. Delete it. Why:
      A stale comment. Impact: low.

### Protocol and engine (`server/protocol`, `server/engine`)

#### server/protocol

- [x] **Delete the unused `ServerUnavailable` notice code** — Files:
      `server/protocol/src/lobby.rs`, `packages/data/src/generated/protocol.ts`.
      Change: Remove `NoticeCode::ServerUnavailable` from `NoticeCode`. Then
      regenerate the protocol. Why: No Rust code sends it, and no client code
      reads `"serverUnavailable"`. A grep finds it only in its definition and in
      the generated enum. Every other code has at least one sender in
      `server/src/errors.rs` or elsewhere. Impact: low.
- [x] **Remove the generator branches that no schema reaches** — Files:
      `server/protocol/src/bin/generate.rs`. Change: In `expression`, delete the
      "any value" branch (`z.unknown()`) and the map branch (`z.record`), with
      their tests `any_value_schemas_become_unknown` and `maps_become_records`.
      Also delete `whole_floats_as_integers`, `MAX_SAFE_INTEGER_F64`, and
      `default_literal`, and write each default with `default.to_string()`. Why:
      Neither generated file has `z.unknown()` or `z.record`. No protocol type
      holds a `Value` or a map. The comments name examples that are gone: "an
      imported game that the server validates itself" (`ReplayGame` is typed
      now) and "variant names keyed by ID". Every `.prefault(...)` in the
      generated output is a string, an integer, a boolean, or an object without
      floats. An unknown keyword or type still fails generation, so removing the
      branches keeps the "fail closed" rule. Impact: low.
- [x] **Trim `exported_types` and `game_library_types` to what clients import**
      — Files: `server/protocol/src/registry.rs`. Change: Remove
      `VariantListEntry` from `exported_types`, because `reply_contracts`
      exports it already as the `tableVariant` reply. Remove `CatalogDarkSuit`
      from `game_library_types`, because the game module exports every schema
      that it writes, and `CatalogSuit` references it. Also consider removing
      `RequestId`, `AllGamesPage`, `NoticeCode`, `BestStreak`, `PlayerProfile`,
      and `SeedDifficulty`. No TS file outside `generated/` imports their
      schemas. The schemas that other schemas reference stay in the output
      without `export`. Why: The lists name types that are exported anyway, or
      that no client uses. Each extra name adds API surface. Impact: low.
- [x] **Type `RankModifier.rank` as a clue rank** — Files:
      `server/protocol/src/recipe.rs`, `server/engine/src/recipe.rs`,
      `server/engine/src/naming.rs`. Change: Make `RankModifier.rank` a
      `ClueRank` (1 to 5), and build it in `parse_rank_modifier` with
      `ClueRank::new`. This replaces the hand-written
      `(MIN_RANK..=MAX_RANK).contains` check. Then remove
      `CardRank::try_from(rank)?` in `catalog_entry`. Also simplify
      `RankModifier::order` to `(self.rule.order(), self.rank)` for every rule:
      the `Scarce => (order, 0)` arm is the same, because the parser accepts
      only `1scarce`. Why: Today an `i32` lets a `RankModifier` hold any rank.
      The engine converts and checks it again, and the `Scarce` special case is
      dead logic. Impact: low.
- [x] **Make the dark-suit suffix a constant** — Files:
      `server/protocol/src/recipe.rs`, `server/engine/src/catalog.rs`,
      `server/engine/src/recipe.rs`. Change: Replace the function
      `dark_suit_suffix()`, which builds a new `String` on each call, with a
      `&str` constant. Check it against `RECIPE_SUIT_FLAG_SEPARATOR` and
      `SuitFlag::Dark.name()` in a test. Why: `split_dark_suit_id` allocates on
      each call, and `with_version` in the canonical-recipe search calls it many
      thousands of times. A constant is also simpler to read. Impact: low.
- [x] **Name the number of player counts** — Files:
      `server/protocol/src/lib.rs`, `server/protocol/src/lobby.rs`,
      `server/protocol/src/http.rs`, `server/engine/examples/games.rs`,
      `server/engine/tests/random_recipes.rs`. Change: Add a constant such as
      `NUM_PLAYER_COUNTS = MAX_PLAYERS - MIN_PLAYERS + 1`. Use it in the two
      `schemars(length(max = ...))` attributes and in the two random
      player-count picks. Why: The same derived value is written four times.
      AGENTS.md "Constants" asks for one name. Impact: low.
- [x] **Fix the stale example in the `CatalogVariant.id` doc** — Files:
      `server/protocol/src/catalog.rs`. Change: Remove "'6 Suits' is variant 1,
      and so on" from the doc comment of `CatalogVariant.id`. Say that the
      `variants` table gives the number, and that "No Variant" is 0. Why: IDs
      now come from the database: a new variant gets the lowest free ID, and a
      fresh database has only No Variant. The generated JSDoc copies the wrong
      example to clients. Impact: low.

#### server/engine — types and events

- [x] **Use the protocol's `Clue` in the engine** — Files:
      `server/engine/src/types.rs`, `server/engine/src/game.rs`,
      `server/engine/src/rules.rs`, `server/engine/src/wire.rs`,
      `server/engine/src/visibility.rs`. Change: Delete the engine's
      `Clue { clue_type, value: i32 }`. Use `hanabi_protocol::Clue`
      (`Color { ColorIndex }` / `Rank { ClueRank }`) in `Move::Clue` and in
      `EventClue::Full`. `Move::of` then stops converting the clue. In
      `wire_event`, the two `expect` calls (`ColorIndex::new`, `ClueRank::new`)
      that convert the clue back go away. In `validate_action`, check
      `color.index() < clue_colors.len()` without `index(clue.value)`. Why: Each
      clue is converted from the wire type to `(ClueType, i32)` and back, with
      panicking checks. The `i32` field allows clue values that the protocol
      already refuses. Impact: medium.
- [x] **Remove the unused serde derives on engine state types** — Files:
      `server/engine/src/types.rs`, `server/engine/tests/clue_visibility.rs`.
      Change: Remove `Serialize` and `Deserialize`, and their `serde`
      attributes, from `EngineEvent`, `EventClue`, `Clue`, and `EngineCard`. In
      `clue_visibility.rs`, compare the projected events with `assert_eq!`
      (`EngineEvent` is `PartialEq`), not through `serde_json::to_value`. Why:
      The server stores a game as its setup and steps (`GameLog` in
      `server/src/game.rs`), not as engine events. A grep finds no serialization
      of these types outside the one test. The derives suggest a storage
      contract that does not exist. Impact: low. Partly done: `EngineEvent` and
      `EventClue` keep `Serialize`, because server tests compare them with the
      wire.
- [x] **Delete the dead sentinel assertion in the clue-visibility test** —
      Files: `server/engine/tests/clue_visibility.rs`. Change: Delete the
      assertion that `value["clue"] != json!({"type":-1,"value":-1})`, and the
      `json` import if nothing else uses it. Why: `EventClue` cannot serialize
      as `{"type":-1,"value":-1}`. The check comes from the old sentinel form of
      a hidden clue, so it can never fail. Impact: low.
- [x] **Remove `EnginePlayer.index`** — Files: `server/engine/src/types.rs`,
      `server/engine/src/game.rs`, `server/engine/tests/boundaries.rs`. Change:
      Delete the field. In `all_or_nothing_eventually_exhausts_resources...`,
      use `state.active_player_index` in place of `p.index`. Why: The field
      always equals the player's position in `state.players`. Only that one test
      reads it. Impact: low.
- [ ] **Drop the dead player filter in `terminate_game`** — Files:
      `server/engine/src/game.rs`. Change: Remove the `.filter(...)` that clears
      `player_index` for `TerminatedByVote` and `IdleTimeout` in the recorded
      `GameOverTurn`. Reject such a termination that names a player instead, so
      that `state.end.player` and the recorded action cannot differ. Why: Every
      caller passes `None` for these two conditions (`server/src/actors/play.rs`
      `terminate`, `server/src/actors/table.rs` idle handling, and `replay` in
      `server/src/game.rs`). The filter is dead code. If it ever ran, the live
      game-over event and a replay of the record would disagree. Impact: low.
      Not done: the filter is not dead. 1,485 saved games end by idle timeout
      with an `ending_seat`, and their replays pass it.

#### server/engine — rules

- [x] **Look up the variant once per call** — Files:
      `server/engine/src/visibility.rs`, `server/engine/src/rules.rs`. Change:
      In `events_for_recipient`, call `variant_for(state)` once before the
      `map`, not up to three times per event. In `touched_by` and
      `matches_hand`, take the variant before the per-card closure. Why:
      `variant_for` takes the registry `RwLock` and does a `HashMap` lookup.
      There are 18 calls, several of them inside per-event or per-card loops.
      Impact: low.
- [x] **Reuse `reversible_walk` for normal stacks** — Files:
      `server/engine/src/rules.rs`. Change: In `calculate_max_score`, replace
      the `for rank in MIN_RANK..=MAX_RANK` loop of the normal branch with
      `reversible_walk(&available, false, false)`, and rename the function to,
      for example, `stack_walk`. Why: With `up_or_down = false` and
      `down = false`, the function counts the same run up from `MIN_RANK`. The
      walk is written twice. Impact: low.
- [x] **Use `MIN_RANK` in `rank_word`** — Files: `server/engine/src/naming.rs`.
      Change: Write `rank - MIN_RANK` in place of `rank - 1`. Why: The rest of
      the engine indexes ranks from `MIN_RANK`, as AGENTS.md "Constants" asks.
      Impact: low.

#### server/engine — catalog, recipe, equivalence

- [ ] **Share the per-card rule table of `Behavior` and `GameKey`** — Files:
      `server/engine/src/recipe.rs`, `server/engine/src/equivalence.rs`. Change:
      Both `Behavior::of` and `game_key` loop over suit × rank and compute
      `num_copies_of_card`, `is_inverted`, and what each clue touches. Each
      chooses between `is_card_touched` and `does_card_match_clue` by Empty
      Clues in its own way. Build one per-suit table, with the copies, the
      inverted ranks, and the clue touches by clue. Let `Behavior` keep it in
      suit order, and let `GameKey` sort it. Why: The two copies must stay in
      step. The "Variant order" section of AGENTS.md already lists each of their
      "flags left out" lists as a separate place to update. Impact: medium. Not
      done: the two build different clue tables. A shared table would add code
      or change which variants count as equal, and so change canonical recipes.
- [x] **Use `CatalogSpecialRank` in `Variant` in place of `SpecialRank`** —
      Files: `server/engine/src/catalog.rs`, `server/engine/src/recipe.rs`.
      Change: Delete the engine's `SpecialRank`, whose fields are the same as
      those of `CatalogSpecialRank` except that `rank` is an `i32`. Keep the
      entry's `special_ranks` in `Variant`. In `special_rank`, compare with
      `i32::from(special.rank)`. Why: `variant()` copies seven fields one by one
      into a second struct of the same shape. The `catalog` example's comparison
      in `packages/testing/src/catalog.test.ts` reads only the server's keys, so
      the output stays comparable. Impact: low.

#### server/engine — tests and examples

- [x] **Delete the legacy numeric-action JSON in `boundaries.rs`** — Files:
      `server/engine/tests/boundaries.rs`. Change: In
      `rejected_actions_are_atomic_and_client_terminations_are_not_actions`,
      delete the two loops that decode
      `{"type": <number>, "endCondition": 4, "order": 0}` and
      `{"type":0.5,"target":0,"value":0}`. If float rejection still needs a
      test, replace them with cases in the current form, such as
      `{"type":"play","order":0.5}`. Why: These test the old numeric wire format
      of actions. Now every one fails only because `"type"` is not a string, so
      they test nothing about the current protocol. Impact: low.
- [x] **Use protocol constants in `random_recipes`** — Files:
      `server/engine/tests/random_recipes.rs`. Change: Build the tokens with
      `SuitFlag::Reversed.name()`, `RECIPE_CRITICAL_RANK`,
      `RECIPE_ABUNDANT_RANK`, `RECIPE_SCARCE_RANK`, and
      `RECIPE_SUIT_FLAG_SEPARATOR` / `RECIPE_MODIFIER_SEPARATOR`, not the
      literals `".rev"`, `"crit"`, `"abundant"`, `"scarce"`, and `"_"`. Use
      `hanabi_protocol::ranks()` in place of `(MIN_RANK..=MAX_RANK).collect()`.
      Why: The test writes the recipe grammar again, so it can drift from the
      parser. `examples/games.rs` already uses `RECIPE_MODIFIER_SEPARATOR`.
      Impact: low.
- [x] **Remove the duplicate recipe from the `games` example output** — Files:
      `server/engine/examples/games.rs`, `packages/testing/src/engine.test.ts`.
      Change: Drop `Game.variant_recipe`, and read `game.options.variantRecipe`
      in the test. Make `options` a typed `hanabi_protocol::GameOptions`, not a
      `serde_json::Value` built with `json!`. Why: The recipe is written twice
      in each game, and the untyped options skip the protocol type that the test
      parses them with (`gameOptionsSchema`). Impact: low.

### Game library (`packages/game`, `packages/data`)

#### packages/game — reducers

- [x] **Share one negative-list helper for clues** — Files:
      `packages/game/src/reducers/gameReducer.ts`,
      `packages/game/src/reducers/cardsReducer.ts`. Change: Add
      `getNegativeList(hand, action: ActionClue)` that returns `[]` when
      `ignoreNegative` is true and otherwise
      `hand.filter((order) => !action.orders.includes(order))`. Use it at
      `gameReducer.ts:93-96` and `cardsReducer.ts:81-84`. Why: The same rule is
      written twice, and the reducers must agree on it. Impact: low.
- [x] **Drop the needless copy of the hands in `cardsReducer`** — Files:
      `packages/game/src/reducers/cardsReducer.ts`,
      `packages/game/src/reducers/gameReducer.ts`. Change: Delete the
      `arrayCopyTwoDimensional(game.hands as unknown as number[][]) as unknown as typeof game.hands`
      at lines 32-34. `cardDeductionReducer` only reads `hands`, so pass
      `game.hands` directly. If the copy exists so that reads skip the Immer
      draft, use `current(gameState.hands)` in `gameReducer` instead, as the
      `knownTrashReducer` call there does. Why: It is a double `unknown` cast
      with no stated reason. Impact: low.
- [x] **Fix the stale action examples in `gameReducer`** — Files:
      `packages/game/src/reducers/gameReducer.ts`. Change: Update the doc
      examples. Line 71 shows `clue: { type: 0, value: 1 }` and `turn: 0`, but
      the clue is now `{ type: "color", color }` and has no `turn`. Lines
      261-262 (draw) and 358-359 (play) show top-level `suitIndex` and `rank`,
      but the actions now carry `identity`. Why: The examples describe a wire
      format that no longer exists. Impact: low.
- [x] **One helper for the log turn** — Files:
      `packages/game/src/reducers/gameReducer.ts`. Change: Replace the 8 copies
      of `turn: gameState.turn.turnNum + 1` with one local value or helper. Use
      the local `cardCounts` in the `knownTrashReducer` call (line 515) in place
      of `metadata.cardCounts`. Why: The expression is repeated. Impact: low.
- [x] **Reuse `getCardSlot` in `removeFromHand`** — Files:
      `packages/game/src/reducers/gameReducer.ts`,
      `packages/game/src/rules/hand.ts`. Change: Compute the slot with
      `getCardSlot(action.order, hand)` (hand.ts:40) before the splice, in place
      of `hand.length - handIndex` (gameReducer.ts:538). Why: The slot formula
      is written twice. Impact: low.
- [x] **One check for "a seat in Throw It in a Hole"** — Files:
      `packages/game/src/reducers/gameReducer.ts`,
      `packages/game/src/reducers/statsReducer.ts`,
      `packages/game/src/rules/stats.ts`. Change: Add
      `hidesPlayResults(variant, perspective)` (=
      `perspective === "seat" && variant.throwItInAHole`). Use it at
      gameReducer.ts:575, statsReducer.ts:66-68 and 211, and stats.ts:180-183.
      Why: The same rule is written 4 times, and `Perspective.ts` documents it
      as one rule. Impact: low.
- [x] **One predicate for card actions** — Files:
      `packages/game/src/reducers/statsReducer.ts`,
      `packages/game/src/reducers/gameReducer.ts`. Change: Rename
      `isOneOfThreeMainActions` and make it a type guard. Add
      `isCardAction(action)` (play, discard, or misplay). Use it in place of the
      hand-written three-way checks at statsReducer.ts:124-127 and
      gameReducer.ts:460-463. Why: The same list of action types is written out
      several times. Impact: low.
- [x] **Use `getSuitCompleteClueTokenValue` for the wasted stack clue** — Files:
      `packages/game/src/reducers/statsReducer.ts`,
      `packages/game/src/rules/clueTokens.ts`. Change: In the `"play"` case,
      drop `&& !variant.throwItInAHole` (line 106) and add
      `getSuitCompleteClueTokenValue(variant)`. That function already gives 0 in
      Throw It in a Hole. Why: The hole rule for completed suits is repeated in
      the reducer. Impact: low.
- [x] **Do not compute a zero score in the initial state** — Files:
      `packages/game/src/reducers/initialStates/initialGameState.ts`. Change:
      `scorePerStack` and `score` (lines 93 and 96) are always zeros, because
      the play stacks are empty. Use `0` and `newArray(n, 0)`, or share the
      future-efficiency block with `setScoreStats` in `statsReducer.ts` (lines
      237-259). That block builds the same 9-field
      `getCluesStillUsableNotRounded` argument from the variant. Why: The block
      is written twice, and one copy computes constants. Impact: low.
- [x] **Type the DDA card as `CardOrder`** — Files:
      `packages/game/src/reducers/ddaReducer.ts`. Change: Change
      `dda: number | undefined` (line 8) to `CardOrder | undefined`, which is
      what `StatsState.doubleDiscardCard` holds. Why: The type is looser than
      the value. Impact: low.
- [x] **Merge the discard and misplay cases of the card location** — Files:
      `packages/game/src/reducers/cardsReducer.ts`. Change: In the inner
      `switch`, put `"discard"` and `"misplay"` in one case with
      `isMisplayed = action.type === "misplay"`. Why: The two bodies differ by
      one line. Impact: low.

#### packages/game — card deduction

- [x] **One helper for a card's known identities** — Files:
      `packages/game/src/reducers/cardDeductionReducer.ts`,
      `packages/game/src/rules/gameOver.ts`. Change: Make `getFullIdentity` take
      any `CardIdentity` (a `CardState` already is one). Use it, or a
      `getKnownIdentities(card)` that falls back to `possibleCards`, at
      gameOver.ts:172 and cardDeductionReducer.ts:122-125 and 422-426. Why: The
      "full identity, else the possibilities" rule is written 3 times. Impact:
      low.
- [x] **Name the identity key's stride and fix the count-map type** — Files:
      `packages/game/src/reducers/cardDeductionReducer.ts`. Change: In
      `identityKey` (line 682), replace the literal `8` and the comment "Ranks
      are at most 7" with `START_CARD_RANK + 1`. Type `cardCountMap` as
      `number[][]`, not `readonly number[][]` (lines 275, 360, 494, 604,
      689-690). `isPossibleCard` decrements it through three non-null assertions
      and a `no-param-reassign` disable. Why: AGENTS.md asks to derive values.
      The readonly type hides a mutation. Impact: low.
- [x] **Use `isCardInPlayerHand`** — Files:
      `packages/game/src/reducers/cardDeductionReducer.ts`,
      `packages/game/src/rules/stats.ts`. Change: Replace
      `typeof … location === "number"` (cardDeductionReducer.ts:92 and 437,
      stats.ts:458) with `isCardInPlayerHand` from `rules/cardState.ts`. Why:
      The helper exists, and `stats.ts` already imports it. Impact: low.

#### packages/game — rules

- [x] **Use `MIN_RANK` in `isCardNeededForMaxScore`** — Files:
      `packages/game/src/rules/card.ts`. Change: Replace `iRange(1, rank)`
      (line 106) with `iRange(MIN_RANK, rank)`. Why: The December 20th item
      removed these literals from `playStacks.ts` and `deck.ts`, but missed this
      one. Impact: low.
- [x] **Reuse `getStartingDeckSize` in `isInitialDealFinished`** — Files:
      `packages/game/src/rules/deck.ts`, `packages/game/src/rules/stats.ts`.
      Change: Return
      `currentDeckSize === getStartingDeckSize(numPlayers, getCardsPerHand(options), variant)`
      in `isInitialDealFinished` (deck.ts:166-172). Why: Both files compute
      `total - numPlayers * cardsPerHand`. Impact: low.
- [ ] **Reuse `getNextPlayerIndex` in `getDoubleDiscardCard`** — Files:
      `packages/game/src/rules/stats.ts`, `packages/game/src/rules/turn.ts`.
      Change: Replace `(discardingPlayerIndex + 1) % gameState.hands.length`
      (stats.ts:421) with `getNextPlayerIndex`. Why: The seat rotation is
      written twice. Impact: low. Not done: its result can be `undefined`, so
      the change adds more lines than it removes.
- [x] **Share the unused Sudoku starts** — Files:
      `packages/game/src/rules/variants/sudoku.ts`,
      `packages/game/src/rules/playStacks.ts`. Change: Export
      `sudokuGetUnusedStackStartRanks` (sudoku.ts:277-282), and use it at
      playStacks.ts:73. Why: The two filters are the same. Impact: low.
- [x] **One "max scores of a suit" helper in Sudoku** — Files:
      `packages/game/src/rules/variants/sudoku.ts`. Change: Move the local
      `maxScoresOfSuit` (lines 30-35) to module level, with `deck`, `variant`,
      and `cardCounts` as parameters. Use it in `bestScore` (lines 111-122) and
      in `sudokuGetMaxScorePerStack` (305-314). Why: `getAllDiscardedSetForSuit`
      followed by `sudokuWalkUpAll(...).maxScores…` is written 3 times. Impact:
      low. Partly done: `sudokuGetMaxScorePerStack` keeps its own walk, because
      it also reads `allMax`.
- [x] **Merge the Up and Down cases of `reversibleGetMaxScorePerStack`** —
      Files: `packages/game/src/rules/variants/reversible.ts`. Change: Put `Up`
      and `Down` in one case that calls `walk(..., stackDirection)`. Assign with
      `=` in place of `+=` onto a zero. Extract `bestWalk(set, variant)` =
      `Math.max(walk(set, Up), walk(set, Down))`, which lines 194-196 and
      299-306 compute 3 times. Why: These are copied branches. Impact: low.
- [x] **Reuse `withFalseDefaults` for the special ranks and `scarceOnes`** —
      Files: `packages/game/src/variantsInit.ts`. Change: Replace the six
      `special.x ?? false` lines (178-183) with
      `withFalseDefaults(special, SPECIAL_RANK_KEYS)`. Default `scarceOnes`
      (line 201) the same way. Merge the three identical "invalid rank" loops
      for `specialRanks`, `criticalRanks`, and `abundantRanks` (lines 170,
      191, 206) into one `checkRanks(property, ranks)`. Why: The December 20th
      item covered the variant flags but left these copies. Impact: low. Partly
      done: `scarceOnes ?? false` stays, because it is clearer.
- [x] **Let `createVariant` take the catalog entry** — Files:
      `packages/game/src/variantsInit.ts`, `packages/game/src/gameData.ts`,
      `packages/game/src/recipeDeck.ts`,
      `packages/game/src/interfaces/VariantDescription.ts`. Change: Take
      `VariantJson`, which has `id` and `recipe`, in place of
      `(description, id, recipe)`. Delete `VariantDescription`. Callers that
      make up an ID (recipeDeck, the variant builder, and tests) spread it in.
      Why: `gameData.ts:47-53` and `:66` pass `entry`, `entry.id`, and
      `entry.recipe` separately. Impact: low.
- [x] **Simplify the suit fill and abbreviation fallbacks** — Files:
      `packages/game/src/suitsInit.ts`. Change: In `getSuitFill`, use
      `COLORS.get(name) ?? clueColors[0]` once in place of two identical return
      blocks (lines 251-269). Move the abbreviation fallback
      (`COLORS.get(name)?.abbreviation ?? name.charAt(0)`, lines 53-57 and
      150-152) into one helper. Why: These are copied blocks. Impact: low.
- [x] **Export one dark-suit-key helper** — Files:
      `packages/game/src/recipeDeck.ts`,
      `packages/client-lobby/src/createGame/variantBuilder.ts`,
      `packages/client-game/src/variantDrawing.ts`. Change: Export
      `isDarkSuitKey(key)` and `getLightSuitKey(key)` next to
      `DARK_SUIT_KEY_SUFFIX`. Use them in `getKeyRecipeSuit`
      (recipeDeck.ts:48-50), `variantBuilder.ts:331,365,696-703` (which has a
      private `isDark`), and `variantDrawing.ts:55`. Type
      `getSuitFlagsSuffix(flags)` as `readonly SuitFlag[]`. Why:
      `endsWith`/`slice(-DARK_SUIT_KEY_SUFFIX.length)` is written 6 times in 3
      packages. Impact: low.

#### packages/game — types, events, metadata

- [x] **Make the positive clue lists readonly** — Files:
      `packages/game/src/interfaces/CardState.ts`. Change: Type
      `positiveColorClues` and `positiveRankClues` (lines 44 and 51) as
      `readonly Color[]` and `readonly ClueRank[]`. Why: Every other array of
      `CardState` is readonly, and the reducer only replaces these arrays.
      Impact: low.
- [x] **One hidden-clue constructor in `eventClueToClue`** — Files:
      `packages/game/src/gameEvents.ts`. Change: Build the three
      `{ type: undefined, value: undefined, visibleType }` literals (lines
      22-26, 32-35, 45-48) with one `hiddenClue(visibleType)` helper. Why: The
      literal is written 3 times. Impact: low.
- [x] **Use `DEFAULT_PLAYER_NAMES[0]` for the default username** — Files:
      `packages/game/src/metadata.ts`. Change: Replace `ourUsername: "Alice"`
      (line 56) with the first entry of `DEFAULT_PLAYER_NAMES`, which the same
      function already slices. Why: AGENTS.md "Constants". Impact: low.
- [x] **One builder for the test card actions** — Files:
      `packages/game/src/testActions.ts`. Change: `draw`, `discard`, `misplay`,
      and `play` differ only in `type`. Do the same for `colorClue`/`rankClue`.
      Make one private builder and four one-line exports. Why: This removes
      about 40 lines of copies. Impact: low.

#### packages/game — tests

- [x] **Turn the copied test cases into tables** — Files:
      `packages/game/src/rules/variants/sudoku.test.ts`,
      `packages/game/src/rules/variants/reversible.test.ts`,
      `packages/game/src/rules/stats.test.ts`,
      `packages/game/src/rules/deck.test.ts`,
      `packages/game/src/rules/variants/variantIdentity.test.ts`,
      `packages/game/src/rules/playStacks.test.ts`. Change: Write the 16
      `sudokuWalkUpAll` cases, the 10 `upOrDownDeadCardsDirectionUndecided`
      cases, the 6 `getStartingPace` cases, and the `getCluesStillUsable` cases
      as `test.each` tables. Merge the three `"counts cards for %s"` blocks of
      deck.test.ts (lines 21-44) and the two `"returns true for %s"` blocks of
      variantIdentity.test.ts. In stats.test.ts, use `variant.maxScore` and
      `MAX_NORMAL_HAND_SIZE` in place of `suits.length * 5` and the literals
      5/4. In playStacks.test.ts, use `iRange` in place of `eRange` plus an
      early `return`, and one helper for the repeated
      `{...getInitialCardState(...), rank, suitIndex: 0}`. Why: There are
      several hundred lines of copied test bodies. Impact: medium.
- [x] **Reuse the library in test helpers** — Files:
      `packages/game/src/reducers/cardsReducer.test.ts`,
      `packages/client-lobby/src/test/variantNames.ts`,
      `packages/game/test/testVariants.ts`. Change: Replace `isRedFivePossible`
      and `isPossibleViaEmpathy` (cardsReducer.test.ts: 935-947) with
      `canCardPossiblyBe`. Replace `TEST_RECIPES` in
      `client-lobby/src/test/variantNames.ts:19` with the existing
      `TEST_VARIANT_RECIPES`. Why: They re-implement exported helpers. Impact:
      low.

#### packages/data

- [x] **Put the error-ID header name in `server/protocol`** — Files:
      `packages/data/src/functions/errors.ts`, `server/src/errors.rs`,
      `server/protocol/src/lib.rs`. Change: Add an `ERROR_ID_HEADER` protocol
      constant. Use it in `httpError` (errors.ts:57) and in `errors.rs:584`.
      Why: `"x-error-id"` is a wire value that the server and the client both
      spell, and AGENTS.md puts shared values in `server/protocol`. Impact: low.
- [x] **One storage wrapper in `tabAccount.ts`** — Files:
      `packages/data/src/functions/tabAccount.ts`. Change: Replace the five
      identical `try { sessionStorage… } catch { … }` blocks with one helper
      that returns a fallback. Type the account as `UserId`, not `number`
      (`getTabAccount`, `setTabAccount`). Why: The same guard is written 5
      times, and `UserId` exists in the same package. Impact: low.
- [x] **Hoist the error advice table** — Files:
      `packages/data/src/functions/errors.ts`. Change: Move the `advice` record
      of `errorDetails` (lines 21-31) to a module constant. Why: The function
      builds the table again on each call. Impact: low.

### New UI components (`packages/client-game/src/newUi/*.tsx`)

#### Game screen (GameScreen.tsx, GameStatusStrip.tsx)

- [x] **The deck's tap uses togglePopup** — Files:
      `packages/client-game/src/newUi/GameScreen.tsx`. Change: In the
      `TableDeck` `play` object, replace
      `onTap: () => { setPopupCard((current)     => current === deckOrder ? undefined : deckOrder); }`
      (lines 903–907) with `onTap: () => { togglePopup(deckOrder); }`. Why:
      `togglePopup` (lines 230–232) has the same body. It is the hands' tap
      handler. Impact: low.
- [x] **One canSendMove check in cardInput.run** — Files:
      `packages/client-game/src/newUi/GameScreen.tsx`. Change: In
      `cardInput.current.run`, the `"play"`/`"discard"` case and the `"clue"`
      case each check `!canSendMove`, play `SoundType.Error`, and then send
      (lines 677–697). Build the move in one place (`{ type, order }` or
      `getClueAction(...)`) and do the check and `sendMove` once. Why: The guard
      is copied, and a new move type must copy it again. Impact: low.
- [x] **Move the zen comment to the spectators prop** — Files:
      `packages/client-game/src/newUi/GameScreen.tsx`. Change: Move the comment
      "Zen mode hides who is watching, as on the classic screen." from above
      `ourUsername` (line 1374) to above `spectators` (line 1379). Why: The
      sorted props moved the comment away from the code that it explains.
      `ourUsername` has nothing to do with zen mode. Impact: low.
- [x] **GameStatusStrip uses isOurTurnInOngoingGame** — Files:
      `packages/client-game/src/newUi/GameStatusStrip.tsx`,
      `packages/client-game/src/isOurTurn.ts`. Change: Replace the `ourTurn`
      expression of `replayToggle`
      (`state.playing && ongoingGame.turn.currentPlayerIndex === metadata.ourPlayerIndex`,
      lines 177–180) with `isOurTurnInOngoingGame(state)`. Why: The helper is
      the shared rule for "our turn in the real game". The copy also skips the
      `isOurSeat` check that both undefined values are not a match. Impact: low.
- [x] **One rule for whether pace shows a number** — Files:
      `packages/client-core/src/statFormat.ts`,
      `packages/client-game/src/newUi/GameStatusStrip.tsx`,
      `packages/client-game/src/oldUi/reactive/views/statsView.ts`. Change:
      Export one `isPaceShown(pace, finalRoundEffectivelyStarted, allOrNothing)`
      from statFormat.ts. Use it in `formatPace`, in GameStatusStrip's
      `paceColor` (lines 147–153), and in statsView.ts in place of
      `paceText === "-"`. Why: The same three conditions are written in
      `formatPace` and again in GameStatusStrip. The classic screen tests the
      formatted text instead. Impact: low.

#### Hands (Hands.tsx)

- [x] **One component for a card that opens a note popup** — Files:
      `packages/client-game/src/newUi/Hands.tsx`. Change: `MovableCard` and
      `TappableCard` both call
      `useNotePopup(order, props.popupCard,     props.onClosePopup)`, render the
      same wrapper (`div.tw:relative` with `data-card-order`, `data-card-place`,
      and `containerRef`), and render the same `NotePopup` block (lines 434–482
      and 507–553). Move the hook call, the wrapper, and the popup into one
      small component that takes the content and the "has popup" flag. Why: The
      popup wiring is written twice, and a change to it must be made in both.
      Impact: medium.
- [x] **One branch for a card that the viewer cannot move** — Files:
      `packages/client-game/src/newUi/Hands.tsx`. Change: The `!movable` branch
      of `OwnCard` (lines 351–393) and the other-player branch of `HandCard`
      (lines 698–724) both build a `CardFace` with
      `openPossibleCards={touched && props.showPossibleCards}` and
      `showPossibleCards={props.showPossibleCards && !props.fingerHold}`, a
      `ViewFade` with `getFaceNote(...)`, and a `TappableCard`. Render both from
      one function. Pass what differs: the label prefix, `highlighted`, and the
      sending mark. Why: The two copies differ only in three values. Impact:
      low.
- [x] **One class for a hand card that rises under the mouse** — Files:
      `packages/client-game/src/newUi/Hands.tsx`. Change: Put
      `tw:border-0 tw:bg-transparent tw:p-0 tw:transition-[translate,filter] ${HOVER_CLASS}`
      plus the `draggingCard` choice of `CARD_HOVER_LIFT_CLASS` in one helper.
      Use it in `MovableCard` (line 456) and `EditableCard` (line 626). Both
      also set `borderRadius: getCardCornerRadius(props.cardWidth)`. Why: The
      class string and the style are copied. Impact: low.
- [x] **Compute the preview fade once, and use the opacity fade where nothing
      hides** — Files: `packages/client-game/src/newUi/Hands.tsx`,
      `packages/client-game/src/newUi/ClueRail.tsx`. Change: Delete
      `getPreviewFadeStyle(props, reducedMotion)`, which takes the whole
      `HandsProps` to read `previewing`. In the ring span (line 1123) and in
      `ClueRail`'s `fadeStyle`, use
      `getOpacityFadeStyle(!previewing,     reducedMotion)`. Keep
      `getVisibilityFadeStyle` only for the "The clue touched no cards." badge,
      which adds `tw:invisible`. Why: `getVisibilityFadeStyle` is for elements
      with `tw:invisible` (see its doc comment in motion.ts). The ring and the
      rail never get that class, so their `visibility` delay does nothing.
      Impact: low.

#### Replay controls (ReplayControls.tsx)

- [x] **The undo button is an IconButton** — Files:
      `packages/client-game/src/newUi/ReplayControls.tsx`. Change: Render the
      "Undo the last move" button (lines 876–889) as `IconButton` with
      `className={AFTER_TIMELINE_CLASS}`. Delete `HYPOTHETICAL_BUTTON_CLASS`.
      Build `ToggleButton`'s class from `ICON_BUTTON_CLASS` and the size of
      `ICON_BUTTON_SIZE_CLASS.normal`, and drop the `tw:text-[17px]` on
      `IconToggle`'s icon, which the `tw:*:text-[17px]` size class already sets.
      Why: `HYPOTHETICAL_BUTTON_CLASS` is `ICON_BUTTON_CLASS` plus
      `ICON_BUTTON_SIZE_CLASS.normal`, written again by hand. The button is the
      only hand-written icon button left besides "Exit hypothetical". Impact:
      low.
- [x] **One helper for the leader's turn number** — Files:
      `packages/client-game/src/newUi/ReplayControls.tsx`. Change: Add one
      `getSharedTurn(state)` that returns
      `replay.states[shared.segment]?.turn.turnNum + 1` or `undefined`. Use it
      in `FollowToggle` (lines 639–650) and `TurnsControls` (lines 1029–1035).
      Why: Both compute the same value, each with the same comment ("The states
      are indexed by segment, and their turn numbers start at 0."), and one adds
      1 at the use site and the other at the definition. Impact: low.

#### Clue menu and clue button (ClueMenu.tsx)

- [x] **ClueButton tidy-ups** — Files:
      `packages/client-game/src/newUi/ClueMenu.tsx`. Change: Move
      `tw:absolute tw:z-20`, which every value of `CLUE_BUTTON_PLACEMENT_CLASS`
      repeats, to the element's base class. Replace the two parallel `if` chains
      that set `size` and `iconClass` (lines 845–856) with one lookup by
      placement kind. Compute `Give ${name} a clue` once (it is the `aria-label`
      and the tooltip, lines 873 and 876). Why: Five copies of one prefix, and
      two chains that test the same conditions. Impact: low.
- [x] **The round buttons share their idle colors** — Files:
      `packages/client-game/src/newUi/ClueMenu.tsx`. Change: Put
      `tw:text-game-muted tw:hover:bg-white/10 tw:hover:text-game-text` in one
      constant beside `ROUND_BUTTON_CLASS`. Use it in the flashlight button
      (line 422) and the actions button (line 447). Why: The December 20th item
      "ClueMenu shares its button class" is checked off, but the idle color
      classes are still written twice. Impact: low.

#### Status bar and panel (StatusStrip.tsx, GameProgress.tsx)

- [x] **StatusStrip tidy-ups** — Files:
      `packages/client-game/src/newUi/StatusStrip.tsx`. Change: Delete the doc
      comment "Whether the colored numbers are also bold, for players who cannot
      tell the colors apart." above `variantName` (line 89). It describes the
      removed `colorblindMode` prop. Compute `replayControls ?? closingControls`
      once (lines 668 and 795). Put the class string and the `data-panel`,
      `data-phone-layout`, and `ref` attributes that both panel `footer`s share
      (lines 733–738 and 747–752) in one constant. Why: A stale comment, one
      value computed in two branches, and a copied class string. Impact: low.
- [x] **Write each help text once** — Files:
      `packages/client-game/src/newUi/StatusStrip.tsx`,
      `packages/client-game/src/newUi/GameProgress.tsx`. Change: Let `HelpIcon`
      take the plain text of the help and build the tooltip's
      `<p class="${HELP_PARAGRAPH_CLASS}">` from it. Then delete the duplicate
      text in `PACE_HELP` / `PACE_HELP_LABEL` and in `getLowScorePhaseHelp` /
      `getLowScorePhaseHelpLabel`. Why: Each help text is written twice, once as
      HTML and once for screen readers. The pace sentence is already identical
      in both constants. Impact: low.

#### Cards (Card.tsx, Card3d.tsx, CardCorner.tsx)

- [x] **CardFace computes the face colors once** — Files:
      `packages/client-game/src/newUi/Card.tsx`. Change: Pass
      `faceColors.background` (computed at line 493) into `getCard3dArt`, in
      place of the second `getFaceColors(variant, suit, rank, colorblindMode)`
      call at line 350. Compute `getCardCornerRadius(width)` once in `CardFace`
      (lines 714, 726, 791, and 828). Why: The same work runs twice for every
      card on each render. Impact: low.
- [x] **The trash blur rises with CARD_RISE_CLASS** — Files:
      `packages/client-game/src/newUi/Card.tsx`,
      `packages/client-game/src/newUi/Card3d.tsx`. Change: Give the blur layer
      of a trash card (Card.tsx:789–793) `CARD_RISE_CLASS` and
      `translate: 0 ${-raise}px`, like the face and the badge layer, in place of
      `tw:transition-transform ${CARD_RISE_TIMING_CLASS}` and
      `transform: translateY(...)`. Then stop exporting
      `CARD_RISE_TIMING_CLASS`. Why: It is the only rising layer with another
      property and another transition. The doc comment of `CARD_RISE_CLASS` says
      that every rising layer uses it, so that they never come apart. Impact:
      low.
- [x] **One class for the ring borders of a card** — Files:
      `packages/client-game/src/newUi/Card.tsx`. Change: Put
      `tw:ring-4 tw:inset-ring-2 tw:inset-ring-card-ink` in one constant. Build
      the clued border (line 623) and the three `NOTE_BORDER_CLASSES` from it
      plus the color class. Why: The same three classes are written four times.
      Impact: low.
- [x] **Name Card3d's lean thresholds** — Files:
      `packages/client-game/src/newUi/Card3d.tsx`. Change: Name the numbers in
      `step`: the longest frame step `0.05` seconds, and the "done" limits
      `0.05` degrees, `0.1` pixels of lift, and `0.001` of rise. Why: AGENTS.md
      asks to name such values. They sit beside the named `LEAN_SPEED`. Impact:
      low.
- [x] **CardCorner tidy-ups** — Files:
      `packages/client-game/src/newUi/CardCorner.tsx`. Change: Move the
      `./cardFace.ts` import (lines 1–7) below the file's header comment. Let
      `useSuitFill` call `useColorblindMode()` itself, and remove the
      `colorblindMode` argument and the hook calls in `DirectionArrow` and
      `InvertedSign`. Name `CORNER_INSET_PER_WIDTH * CARD_W` once (lines 40,
      466, and 537). Drop `suitLetter ?? ""` and `rankLabel ?? ""` in
      `getCornerParts` by narrowing on the label, not on its glyph. Why: An
      import sits above the header, a hook value is passed through an argument,
      and one inset is computed three times. Impact: low.
- [x] **Share the flat 3D pose** — Files:
      `packages/client-game/src/newUi/Card.tsx`,
      `packages/client-game/src/newUi/card3d.ts`,
      `packages/client-game/src/newUi/Card3d.test.tsx`. Change: Move `FLAT_POSE`
      from Card.tsx to card3d.ts, next to `Card3dPose`. Use it in the two `rest`
      literals of Card3d.test.tsx (lines 34 and 93). Why:
      `{ rotateX: 0, rotateY: 0, lift: 0 }` is written three times. Impact: low.

#### Possible cards (PossibleCards.tsx, PossibleCardsBubble.tsx)

- [x] **One box for a small card in the bubble** — Files:
      `packages/client-game/src/newUi/PossibleCardsBubble.tsx`. Change: Add one
      helper that returns the `width`, `height`, and `borderRadius` of a small
      card from `unit`. Use it in `PossibleCard` and `ImpossibleCard`. Compute
      the bubble's radius `getCardCornerRadius(unit) * 2` once (lines 545 and
      701). Delete the alias `pointerBase = pointerHeight`. Why:
      `getCardCornerRadius(x) * 2` is written four times, and the two small
      cards copy their size. Impact: low.
- [x] **Name the rank chip's corner radius** — Files:
      `packages/client-game/src/newUi/PossibleCards.tsx`. Change: Replace
      `borderRadius: chipWidth * 0.25` in `RankChip` with a named
      `RANK_CHIP_RADIUS_PER_WIDTH`, beside the other `RANK_CHIP_*` constants.
      Why: It is the only unnamed ratio in the file. Impact: low.

#### Deck, discard pile, and play stacks

- [x] **Give DeckEmpathy a ready CardPipsView** — Files:
      `packages/client-game/src/newUi/viewTypes.ts`,
      `packages/client-game/src/newUi/screenView.ts`,
      `packages/client-game/src/newUi/Deck.tsx`. Change: Have `getDeckEmpathy`
      return `pips: CardPipsView` in place of `possibleSuitIndexes` and
      `possibleRanks`. Delete the conversion in Deck.tsx (lines 333–345), which
      adds `ruledOutBy: undefined, positive: false` to each entry. Why: The view
      code already builds entries of this shape (screenView.ts lines 362–364),
      and the component converts its two lists into the same shape again.
      `possibleSuitIndexes` and `possibleRanks` have no other readers. Impact:
      low.
- [x] **Deck uses pluralize for "turn"** — Files:
      `packages/client-game/src/newUi/Deck.tsx`. Change: Replace
      `const turns = turnsLeft === 1 ? "turn" : "turns"` (line 220) with
      `pluralize`, as `getDeckTooltip` does at line 154. Why: The December 20th
      pluralize item is checked off, but it missed this copy. Impact: low.
- [x] **One helper for a paragraph tooltip** — Files:
      `packages/client-game/src/newUi/Deck.tsx`,
      `packages/client-game/src/newUi/DiscardPile.tsx`. Change: Add one helper
      that joins HTML lines with `<br>` and wraps them in
      `<div class="tw:max-w-80">…</div>`. Use it in `getDeckTooltip`,
      `getDiscardPileTooltipHtml`, and the tooltip of `DeckResult`. Why: The
      wrapper is written three times (Deck.tsx lines 174 and 713,
      DiscardPile.tsx line 478). Impact: low.
- [x] **NoDiscardSign uses getOpacityFadeStyle** — Files:
      `packages/client-game/src/newUi/DiscardPile.tsx`. Change: Put
      `NO_DISCARD_SIGN_OPACITY` on an outer element. Use
      `getOpacityFadeStyle(!covered, reducedMotion)` on the inner one, in place
      of the hand-written `opacity` and `transition` at lines 626–627. Why: It
      is the last copy of the fade style that the December 20th helper replaced.
      Impact: low.
- [x] **One constant for the moved card's outline** — Files:
      `packages/client-game/src/newUi/SharedCards.tsx`,
      `packages/client-game/src/newUi/DiscardPile.tsx`. Change: Export one
      `MOVED_OUTLINE_WIDTH` (4 px, now in DiscardPile.tsx). Derive
      `MOVED_CARD_OUTLINE_MIDDLE` from it. Set the play stack's outline width
      and offset from it with inline styles, in place of
      `tw:outline-4 tw:outline-offset-4`. Why: SharedCards.tsx writes
      `4 + 4 / 2` by hand, with a comment that says that the numbers copy the
      class. DiscardPile.tsx names the same 4 px again. Impact: low.
- [x] **PlayStack tidy-ups** — Files:
      `packages/client-game/src/newUi/SharedCards.tsx`,
      `packages/client-game/src/newUi/DropZones.tsx`. Change: In `PlayStack`,
      compute `movedCard?.order === stack.topOrder` once (lines 525 and
      536–537). Use `getSuitAbbreviationForVariant(suit, variant)` in place of
      `getSuitAbbreviations(variant)[stack.suitIndex]`, which builds the whole
      list for every stack. Name the `0.45` and `0.62` ratios of `SlotTab`. Make
      `ZoneLabel`'s `unavailableText` optional, with `text` as its default, so
      that `PlayArea` stops passing the same string twice (line 651). Why:
      Repeated checks, extra work, unnamed numbers, and a copied prop. Impact:
      low. Partly done: `getSuitAbbreviations` is cached by variant, so it
      stays.
- [x] **Move MovedCard to viewTypes.ts** — Files:
      `packages/client-game/src/newUi/SharedCards.tsx`,
      `packages/client-game/src/newUi/viewTypes.ts`,
      `packages/client-game/src/newUi/DiscardPile.tsx`,
      `packages/client-game/src/newUi/DiscardPile.test.tsx`. Change: Move the
      `MovedCard` interface next to `MovedCardLabel` in viewTypes.ts. Why:
      DiscardPile.tsx and its test import the type from the play-stacks
      component file. It is view data, like the other types in viewTypes.ts.
      Impact: low.
- [x] **DropZones drops a dead branch and an alias** — Files:
      `packages/client-game/src/newUi/DropZones.tsx`. Change: In `DropZones`
      (lines 223–226), `getDropZoneFadeClass(reducedMotion)` is called only
      inside the `!reducedMotion` branch, so it always returns the full class.
      Call the helper once without the outer ternary. Delete
      `const fadeStyle = DROP_ZONE_FADE_STYLE`, and use the constant. Why: The
      double test of `reducedMotion` hides what the code does, and the alias
      adds a name for no reason. Impact: low.

#### Table, tokens, and clocks

- [x] **TableTokens takes the clue limit, not three booleans** — Files:
      `packages/client-game/src/newUi/TableTokens.tsx`,
      `packages/client-game/src/newUi/GameScreen.tsx`. Change: Replace the props
      `atMaxClues`, `outOfClues`, and `oneClueLeft` with one
      `limit: ClueLimit | undefined`. Compute it once in GameScreen
      (`tokensProps`, lines 870–880). Make `getClueTokensTooltipHtml` switch on
      `limit`, and delete `getClueLimit`. Why: The three booleans allow states
      that cannot happen, such as max and none together. The two readers check
      them in different orders: `getClueLimit` checks max first (lines 38–46),
      and the tooltip checks none first (lines 94–99). Impact: low.
- [x] **PlayerClock's pause props become one optional prop** — Files:
      `packages/client-game/src/newUi/PlayerClock.tsx`,
      `packages/client-game/src/newUi/NameColumn.tsx`,
      `packages/client-game/src/newUi/Hands.tsx`. Change: Replace `pauseAction`,
      `pauseSent`, and `onPause` with one optional
      `pause?: { action; sent; onPause }`. Hands passes it only for `seat.you`.
      NameColumnSizer then drops `pauseAction={undefined}` and
      `pauseSent={false}` (NameColumn.tsx:147–152). Why: `pauseSent` and
      `onPause` mean nothing without `pauseAction`, but both callers must pass
      them. Impact: low.
- [x] **QueuedMove names its tilt once** — Files:
      `packages/client-game/src/newUi/QueuedMove.tsx`. Change: Add one constant
      for the queued card's tilt. Use it in the settle keyframe
      `"rotate(-3deg)"` (line 96) and, as an inline `rotate` style, in place of
      the class `tw:rotate-[-3deg]` (line 119). Why: The animation must end at
      the class's angle, and the value is written in two forms that can drift.
      Impact: low.
- [x] **ClueTokenIcon and HighlightArrow name their repeated values** — Files:
      `packages/client-game/src/newUi/ClueTokenIcon.tsx`,
      `packages/client-game/src/newUi/HighlightArrow.tsx`. Change: In
      ClueTokenIcon, name the view box's center (`12`, used 4 times in `polar`
      and the circle), and derive the `viewBox` from it. In HighlightArrow, put
      `` `${ARROW_TIP.x}px ${ARROW_TIP.y}px` `` in one constant. It is used for
      the wrapper (line 205) and the svg (line 212). Why: AGENTS.md says to name
      a value once. Impact: low.

#### Shared helpers, menus, and chat

- [x] **Use one name-color helper on the game screen** — Files:
      `packages/client-lobby/src/users/nameClassName.ts`,
      `packages/client-game/src/newUi/ChatPanel.tsx`,
      `packages/client-game/src/spectatorsTooltip.ts`,
      `packages/client-game/src/newUi/LeaderMenu.tsx`. Change: Move
      `nameClassName.ts` (`NAME_CLASS_NAMES`, `getNameClassName`,
      `useNameClassName`) to client-core. Delete `getSpectatorClassName` in
      ChatPanel.tsx (lines 172–182), and call `useNameClassName` or
      `getNameClassName`. In `getSpectatorsTooltip`, build the class from
      `getNameClassName`. Use `NAME_CLASS_NAMES.self` for `leaderLook` in
      LeaderMenu. Why: The lobby merged its copies on December 20th, but
      client-game cannot import client-lobby. So it still has two copies of the
      self/friend/other choice (ChatPanel.tsx:177–181,
      spectatorsTooltip.ts:25–30), and writes `tw:text-name-me` by hand in a
      third place. Impact: medium.
- [x] **One thin-scrollbar class for the logs** — Files:
      `packages/client-game/src/newUi/ClueLog.tsx`,
      `packages/client-game/src/newUi/PlayerLog.tsx`,
      `packages/client-game/src/newUi/surfaces.ts`. Change: Add one constant in
      surfaces.ts for
      `tw:[scrollbar-color:var(--game-screen-line)_transparent] tw:[scrollbar-width:thin]`.
      Use it in `LIST_CLASS` (ClueLog.tsx:97) and in the `ol` of PlayerLog
      (PlayerLog.tsx:183). Why: These are the only two copies of the game-screen
      scrollbar style, and a change to one does not reach the other. Impact:
      low.
- [x] **PlayerLog's misplay mark uses a token color** — Files:
      `packages/client-game/src/newUi/PlayerLog.tsx`. Change: Replace the raw
      `tw:bg-[rgb(220_38_38)]` at line 255 with a token color, as the
      checked-off December 20th item "PlayerLog uses token colors" asked. Why:
      That item missed this copy. AGENTS.md asks for token colors. Impact: low.
- [x] **EndGame and ViewAsMenu share their lit menu button** — Files:
      `packages/client-game/src/newUi/EndGame.tsx`,
      `packages/client-game/src/newUi/ViewAsMenu.tsx`. Change: Extract one
      button component. It takes the lit layer's class, whether the layer is
      lit, and its children (icon and label). It renders
      `BOTTOM_BAR_BUTTON_CLASS MENU_BUTTON_CLASS tw:bg-transparent FADE_LAYER_PARENT_CLASS`,
      the plain `FadeLayer`
      (`tw:bg-button-translucent tw:group-hover/layer:bg-button-translucent-hover`),
      the lit `FadeLayer`, and `MenuCaret`. Why: Both files write the same
      button with the same two-layer fade (EndGame.tsx:41–65,
      ViewAsMenu.tsx:52–82). Impact: low.
- [x] **SendingMark fades out with useFade** — Files:
      `packages/client-game/src/newUi/SendingMark.tsx`. Change: Replace the
      fade-out layout effect (lines 69–80) with
      `useFade(markRef, { reducedMotion, fadesIn: false })`. Keep the delayed
      fade-in effect. Why: The effect copies the cleanup of `useFade` in
      motion.ts (lines 275–283): it reads the computed opacity and calls
      `fadeOutCopy` with `CLOSE_FADE`. Impact: low.
- [x] **One tooltip and context menu for the chat buttons** — Files:
      `packages/client-game/src/newUi/ChatPanel.tsx`. Change: Make
      `getZenTooltip` return the full HTML, including `escapeHtml` and
      `altHotkeyHtml(ALT_HOTKEY.chat)`. Share one `onContextMenu` handler
      (`preventDefault`, then `toggleZen`) between `ChatButton` and the header's
      "Collapse chat" button. Why: The tooltip and the zen right-click are
      written twice (lines 373–379 and 526–532). Impact: low.
- [x] **NoteEditor tidy-ups** — Files:
      `packages/client-game/src/newUi/NoteEditor.tsx`. Change: Delete
      `isPlainArrow`, which only returns `!hasModifier(event)`, and call
      `hasModifier` at its two callers. Make the "Add turn" and "Set to" buttons
      one small `NoteButton` that owns `NOTE_BUTTON_CLASS`, the `onMouseDown`
      `preventDefault`, and the `fontSize: noteFontSize * TURN_LABEL_SCALE`
      style. Why: The wrapper adds nothing, and both buttons copy the same three
      attributes (lines 530–549 and 565–578). Impact: low.

#### Tests

- [x] **Move the TableDeck tests and drop a stale mock** — Files:
      `packages/client-game/src/newUi/DiscardPile.test.tsx`. Change: Move the
      `TableDeck` describe block to a new `Deck.test.tsx`. Import `DiscardView`
      from `viewTypes.ts`, in place of
      `ReturnType<typeof getDiscardRows>[number][number]`. Delete
      `vi.mock("../oldUi/UiGlobals.ts")`. Why: The Deck tests are in the discard
      pile's file, and the type is already exported. The mock is probably left
      over from before the New UI decoupling: the relative and client-core
      imports of DiscardPile.tsx and Deck.tsx do not reach `UiGlobals.ts`. Check
      this by running the test without the mock. Impact: low.
- [x] **useCardInput.test sends the menu event with sendPointer** — Files:
      `packages/client-game/src/test/sendPointer.ts`,
      `packages/client-game/src/newUi/useCardInput.test.tsx`. Change: Have
      `sendPointer` return `!event.defaultPrevented`. Replace `openMenu` (lines
      63–71), which builds the same `MouseEvent` with a `pointerType` by hand,
      with `sendPointer(element, "contextmenu", pointerType)`. Why: It is a
      third copy of the helper that the December 20th audit merged. Impact: low.
- [x] **ClueMenu.test renders the menu from one helper** — Files:
      `packages/client-game/src/newUi/ClueMenu.test.tsx`. Change: Add one
      `renderMenu(overrides)` that renders
      `<main><div><ClueMenu …/></div>…</main>` with the default props. Use it in
      both tests. Why: The two tests copy the same 13 props (lines 75–90 and
      108–123). Only `below` and `onClose` differ. Impact: low.

### New UI modules and hooks (`packages/client-game/src/newUi/*.ts`)

#### Shared helpers and duplication

- [x] **Build the card and stack-slot selectors in one place** — Files:
      `packages/client-game/src/newUi/arrowAnchor.ts`,
      `packages/client-game/src/newUi/cardMotion.ts`,
      `packages/client-game/src/newUi/useCardMotion.ts`,
      `packages/client-game/src/newUi/GameScreen.tsx`,
      `packages/client-game/src/newUi/PossibleCardsBubble.tsx`. Change: Export
      `getCardSelector(order)` (it is private in arrowAnchor.ts:45) and add
      `getStackSlotSelector(suitIndex)`. Use them at cardMotion.ts:332 and
      :1154, useCardMotion.ts:146 (`getCardElement`), GameScreen.tsx:1462,
      PossibleCardsBubble.tsx:380, and arrowAnchor.ts:127. Why: The
      `[data-card-order="…"]` selector is written 5 times and
      `[data-stack-slot="…"]` twice. The copies have drifted: some call
      `CSS.escape` on a number and some do not. Impact: low.
- [x] **Share `getRankLabel` with the classic screen and the prompt** — Files:
      `packages/client-game/src/newUi/cardFace.ts`,
      `packages/client-game/src/drawCards.ts`,
      `packages/client/src/PromptModal.tsx`,
      `packages/client-core/src/constants.ts`. Change: Move `getRankLabel` from
      cardFace.ts to client-core, next to `START_CARD_RANK_LABEL`. Use it in
      `getCardText` (PromptModal.tsx:294) and in drawCards.ts:271–274. Why:
      `rank === START_CARD_RANK ? START_CARD_RANK_LABEL : rank.toString()` is
      written 3 times. Impact: low.
- [x] **Rename the log's `CardNote` type** — Files:
      `packages/client-game/src/newUi/playerLog.ts`,
      `packages/client-game/src/newUi/PlayerLog.tsx`. Change: Rename
      `CardNote = "clued" | "critical" | "blind"` (playerLog.ts:97) to
      `CardMoveNote`. Why: `CardNote` already names the note type in
      `types/CardNote.ts` and the component in `CardNote.tsx`. Hands.tsx and
      NotePopup.tsx have to import the note type as `CardNoteState` to avoid the
      clash. Impact: low.
- [x] **Rename `getFill` in card3d.ts** — Files:
      `packages/client-game/src/newUi/card3d.ts`. Change: Rename the private
      `getFill(colors, makeGradient)` (line 350) to `getCanvasFill`. Why:
      `cardFace.ts` exports a different `getFill(color, colorblindMode)`.
      clueMarkers.ts, ClueMenu.tsx, and CardCorner.tsx use that one, so the same
      name has two meanings in the folder. Impact: low.
- [x] **Use `clamp` for the remaining hand-written clamps** — Files:
      `packages/client-game/src/newUi/card3d.ts`,
      `packages/client-game/src/newUi/card3dPose.ts`,
      `packages/client-game/src/newUi/motion.ts`. Change: Use `clamp` from
      complete-common in `getArtCanvas` (card3d.ts:376–384), in `linearToSrgb`
      (card3dPose.ts:48), and in `getFadeBackPercent` (motion.ts:471). In
      `getArtCanvas`, also name the resolution limits 0.5 and 3 and the
      quarter-step rounding. Why: The previous audit did this for useCardDrag.
      These three copies are what is left. AGENTS.md also asks to name limits.
      Impact: low.

#### Motion modules

- [x] **Name the timing of a plain card move once** — Files:
      `packages/client-game/src/newUi/cardMotion.ts`. Change: Add
      `CARD_MOVE_TIMING = { id: CARD_MOVE_ANIMATION_ID, duration: CARD_MOVE_MILLISECONDS, easing: "ease-out" }`.
      Use it in `animateCardMoves` (line 513), `animateDraw` (line 1085), and
      `animateReturnToDeck` (line 1122, with `fill`). Why: The same 3-field
      object is written 3 times. Impact: low.
- [x] **Drop the optional chains on a defined `was`** — Files:
      `packages/client-game/src/newUi/cardMotion.ts`. Change: In
      `animateCardMoves`, `was` is defined after the `from === undefined` check
      (line 461). Write `was.place.startsWith(...)` in place of
      `was?.place.startsWith(...) === true` (lines 487 and 497). Make the `was`
      parameter of `animateSpecialMove` a `CardPosition`, not
      `CardPosition | undefined`. Why: The chains suggest a case that cannot
      happen. Impact: low.
- [x] **Key `cardMoveOrders` by `CardOrder`** — Files:
      `packages/client-game/src/newUi/cardMotion.ts`. Change: Store
      `getCardOrder(element)` in `trackCardMove`, and make `cardMoveOrders` a
      `WeakMap<Animation, CardOrder>`. In `measureMovingCards`, compare with
      `getCardOrder(target)`, and build the selector with `getCardSelector`.
      Why: The previous audit keyed the positions by `CardOrder`. This map still
      keeps the raw `data-card-order` string. Impact: low.
- [x] **Reuse `animated` for the clue animation** — Files:
      `packages/client-game/src/newUi/useCardMotion.ts`. Change: Replace
      `segmentChange > 0 && segmentChange <= MAX_ANIMATED_SEGMENT_CHANGE` (lines
      343–344) with `animated && segmentChange > 0`. Compute
      `state.replay.segment !== undefined` once for both `shown.current` writes.
      Why: The same test is computed twice. Impact: low.
- [x] **Give the replay-drawer hooks an options object** — Files:
      `packages/client-game/src/newUi/useBarMotion.ts`,
      `packages/client-game/src/newUi/StatusStrip.tsx`. Change: Make
      `useReplayDrawer` (8 positional arguments, 4 of them boolean) and
      `useBarControlsFade` (7 positional) take named options. In
      `useReplayDrawer`, the two `if (closed) { onClosed(); }` early returns
      (lines 77 and 89) can share one exit. Why: The calls in StatusStrip.tsx
      (lines 494–512) are rows of unnamed boolean expressions, such as
      `!tabbed`. The previous audit made the same change for `getHandCardWidth`.
      Impact: low.

#### Card art and layout sizes

- [x] **Compute what rules out a card once per card** — Files:
      `packages/client-game/src/newUi/tableView.ts`. Change: Compute
      `getRuledOutCards(cardState, note)` in `getPipsView`, and pass it to
      `getPossibleCardsView`. Why: Each card in an empathy view builds the same
      three sets twice (lines 234 and 290). Impact: low.
- [x] **Name the table's top padding by layout once** — Files:
      `packages/client-game/src/newUi/cardSizes.ts`. Change: Add
      `getTableTopPadding(stacked)` for
      `stacked ? TABLE_TOP_PADDING.STACKED : TABLE_TOP_PADDING.WIDE`. Use it in
      `getHandsTopPadding` (line 111) and `getHandCardWidth` (line 472). Why:
      The same choice is written twice in one module. Impact: low.
- [x] **Compute the wide layout's room with one helper** — Files:
      `packages/client-game/src/newUi/useTableLayout.ts`,
      `packages/client-game/src/newUi/cardSizes.ts`. Change: `useSidePanel`
      (`getRoom`, lines 134–144) and `getTableLayout` (lines 288–296) build the
      same `getWideLayoutRoom` arguments, including
      `getClueDrawerWidth(variant)`. Share one function. Write
      `Math.min(nameWidth, NAME_COLUMN_MAX_WIDTH.WIDE)` once. It is now at
      cardSizes.ts:296, useTableLayout.ts:204, and useTableLayout.ts:300. Why:
      Copies that must stay the same. Impact: low.

#### View functions, hooks, and state

- [x] **Derive `deckPlayable` from `couldClue`** — Files:
      `packages/client-game/src/newUi/viewerActions.ts`. Change: Write
      `deckPlayable = couldClue && canPlayLastDeckCard(state, variant)`. Type
      the `sentMove` option as `SentMove | undefined` from `../gameSlice.ts` in
      place of the inline `{ move; turnNum }`. Why: `deckPlayable` repeats
      `ourTurn && !editingCards && canSendMove` (lines 104 and 109–111), and the
      inline type copies part of `SentMove`. Impact: low.
- [x] **Reset the New UI state in one reducer for both game events** — Files:
      `packages/client-game/src/newUi/newUiSlice.ts`. Change: Replace the two
      identical `addCase(gameStarted, …)` and `addCase(gameCleared, …)` bodies
      (lines 70–77) with `addMatcher(isAnyOf(gameStarted, gameCleared), …)`, or
      one named reducer function that both cases use. Why: The same two lines
      are written twice. Impact: low.

#### Tests

- [x] **Build test hypotheticals with `initializeHypotheticalState`** — Files:
      `packages/client-game/src/newUi/clueTouches.test.ts`,
      `packages/client-game/src/newUi/screenView.test.ts`,
      `packages/client-game/src/newUi/GameScreen.test.tsx`. Change: Replace the
      hand-written 9-field `HypotheticalState` literals
      (clueTouches.test.ts:184–194, screenView.test.ts:47–57,
      GameScreen.test.tsx:80–90) with `initializeHypotheticalState` from
      `../hypotheticalState.ts`. screenView.test.ts already uses it in its
      second test. Override `states` where a test needs more than one. Why: A
      new field of the state must be added to each copy. Impact: low.
- [x] **Trim the setup of the table-view tests** — Files:
      `packages/client-game/src/newUi/tableView.test.ts`,
      `packages/client-game/src/newUi/playerLog.test.ts`. Change: In
      tableView.test.ts, write the tests at lines 477–508 with the
      `getEmpathyView` helper (pass `{ empathy: false }`). Drop the `hands`,
      `clueTokens`, and `numClued` setup of `withHand` (lines 578–593).
      `getDoubleDiscardText` reads none of them. In playerLog.test.ts, build the
      play entries of `getLogSegments` (lines 422–428 and 460–466) with
      `playEntry`. Why: Repeated literals and setup that the tested code does
      not read. Impact: low.

### Classic game screen (`packages/client-game/src/oldUi`)

#### Rules that the classic screen copies from the root or the New UI

- [x] **Share `isScoreHidden` with the classic screen** — Files:
      `packages/client-game/src/newUi/screenView.ts`,
      `packages/client-game/src/oldUi/PlayStack.ts`,
      `packages/client-game/src/oldUi/reactive/views/gameInfoView.ts`,
      `packages/client-game/src/oldUi/drawUi.ts`,
      `packages/client-game/src/oldUi/misplayAnimation.ts`. Change: Move
      `isScoreHidden(state, variant)` from `newUi/screenView.ts` to a root
      module. Use it in place of `areStrikesHidden()` in gameInfoView (read by
      `drawUi.drawScoreArea` and `misplayAnimation`) and of the `hidden` test in
      `PlayStack.doLayout` (lines 29-33). Why: Three copies of one rule have
      drifted. `areStrikesHidden` leaves out `!finished`, but PlayStack and the
      New UI have it. Impact: medium.
- [x] **Use one speedrun-click check** — Files:
      `packages/client-game/src/cardClicks.ts`,
      `packages/client-game/src/oldUi/HanabiCardMouse.ts`,
      `packages/client-game/src/oldUi/HanabiCardClick.ts`,
      `packages/client-game/src/oldUi/cursor.ts`. Change:
      `HanabiCardMouse.shouldUseSpeedrunClickHandlers` (line 270) adds
      `hypothetical === undefined` to the rule. `HanabiCardClick` (line 24) uses
      the root `usesSpeedrunClicks`, which does not. `cursor.set` (lines 41-46)
      writes the rule a third time. Decide the hypothetical case once in
      `usesSpeedrunClicks`, and call it from all three. Why: With speedrun on,
      in a hypothetical, mousedown uses the normal handlers, but the click
      handler returns early. The comment at line 266 says the normal clicks
      apply there. Impact: medium.
- [x] **Find the score events once for both screens** — Files:
      `packages/client-game/src/oldUi/reactive/views/cardLayoutView.ts`,
      `packages/client-game/src/oldUi/reactive/views/deckView.ts`,
      `packages/client-game/src/newUi/useCardMotion.ts`. Change: Both screens
      find the completed stack (`length === stackSize` after `stackSize - 1`),
      the clue gained, the lost card (a `Set` of the old discards), and the
      empty deck from two states. Add one pure root function, such as
      `getScoreEvents(before, after, variant)`, and map its result to Konva or
      DOM effects. Why: The copies have drifted. The New UI plays the finale
      when the score reaches the maximum. The classic screen plays it only when
      a stack completes at the same time. Impact: medium.
- [x] **One clue-count level for both screens** — Files:
      `packages/client-game/src/oldUi/reactive/views/gameInfoView.ts`,
      `packages/client-game/src/newUi/GameScreen.tsx`. Change:
      `onClueTokensChanged` decides "no clues", "one clue", and "max clues" with
      `getClueCost` and `isAtMaxClueTokens`. GameScreen decides the same levels
      with `getClueCost` and `!isDiscardAllowed` (lines 858-874). Add one root
      function that returns the level, and use it on both screens. Why: In a
      variant with an inverted suit at 8 clues, the classic screen shows the
      max-clues color and border, and the New UI does not. Impact: low.
- [x] **Share the texts of the end-game menu** — Files:
      `packages/client-game/src/oldUi/TerminateMenu.ts`,
      `packages/client-game/src/newUi/EndGame.tsx`,
      `packages/client-game/src/terminationVotes.ts`. Change: "End the game?",
      "Only you see your vote.", "Take back my vote" / "Vote to end", "Ends when
      ... vote", "End now", and "Ends it for everyone right away" are written in
      both files. Put them, or a `getVoteLabels(votes,     numPlayers)`
      function, in `terminationVotes.ts`, which both menus already use. Why: The
      two menus must say the same thing. Impact: low.
- [x] **Use the root note and premove helpers** — Files:
      `packages/client-game/src/oldUi/clickNotes.ts`,
      `packages/client-game/src/oldUi/HanabiCard.ts`,
      `packages/client-game/src/oldUi/drawUi.ts`,
      `packages/client-game/src/newUi/useQueuedMove.ts`,
      `packages/client-game/src/ourTurn.ts`. Change: Replace
      `ourNotes[order]?.text ?? ""` in clickNotes.ts (line 22) and HanabiCard.ts
      (line 979) with `getOurNote(order)` from `notes.ts`. In
      `HanabiCard.checkSpecialNote` (line 1187), read the `this.note` getter.
      Replace the `gameUpdated({ type: "premove", premove: undefined })`
      dispatch of the premove cancel button (drawUi.ts lines 2538-2545) and of
      `useQueuedMove.ts` (line 92) with `dropQueuedMove()` from `ourTurn.ts`.
      Why: The helpers exist, and the copies can drift. Impact: low.
- [x] **Add an `isBlankIdentity` helper** — Files:
      `packages/game/src/constants.ts`,
      `packages/client-game/src/oldUi/HanabiCard.ts`,
      `packages/client-game/src/newUi/tableView.ts`,
      `packages/client-game/src/cardPresentation.ts`. Change: The test
      `suitIndex === undefined && rank === undefined` on a morph is written in
      `HanabiCard.isMorphedBlank` (lines 706-710),
      `HanabiCard.isUnknownHypotheticalDraw` (lines 346-351), `tableView.ts`
      (lines 133-136), and `cardPresentation.ts` (lines 85-89). Add
      `isBlankIdentity(identity)` next to `BLANK_IDENTITY`. Why: One name for
      one rule. Impact: low.
- [x] **Use `intersectPossibilities` in `checkNoteDisproved`** — Files:
      `packages/client-game/src/oldUi/HanabiCard.ts`,
      `packages/client-game/src/cardPresentation.ts`. Change:
      `HanabiCard.checkNoteDisproved` (lines 1219-1228) repeats the
      `canCardPossiblyBe` filter of `intersectPossibilities`. Call it and check
      for an empty result. Why: Duplicated logic. Impact: low.
- [x] **Move `REMOVE_PIPE_KEYS` to the classic notes module** — Files:
      `packages/client-game/src/notes.ts`,
      `packages/client-game/src/oldUi/notes.ts`. Change: Only `oldUi/notes.ts`
      reads `REMOVE_PIPE_KEYS`. Move it there. Why: The root module holds what
      both screens use. Impact: low.

#### Effects that the New UI draws with the same math

- [x] **Share the rocket, comet, ember, and strikeout poses** — Files:
      `packages/client-game/src/oldUi/stackCompleteAnimation.ts`,
      `packages/client-game/src/oldUi/signalAnimations.ts`,
      `packages/client-game/src/oldUi/misplayAnimation.ts`,
      `packages/client-game/src/newUi/scoreMotion.ts`,
      `packages/client-game/src/newUi/playMotion.ts`,
      `packages/client-game/src/effectConfig.ts`,
      `packages/client-game/src/misplayConfig.ts`. Change: The constants are
      shared, but the math is still written twice: the rocket head with its
      wobble and streak lag, the comet control point, the ember drift, fall, and
      radius, the strikeout pulse `abs(sin(t * PI * STRIKEOUT_FLASHES))`, and
      the misplay flight heading and tail point. Add pure pose functions next to
      `getBurstSpark`, and call them from both screens. Why: The December 20th
      audit shared only the burst sparks. Impact: medium.
- [x] **Use `skipsDecorativeAnimation` for the empty deck** — Files:
      `packages/client-game/src/oldUi/reactive/views/deckView.ts`,
      `packages/client-game/src/oldUi/decorativeAnimation.ts`. Change:
      `onCardsRemainingChanged` (lines 24-30) writes its own
      `!animateFast && !isReducedMotion() && segment === undefined`. Call
      `skipsDecorativeAnimation()`. Why: The copy leaves out the `animations()`
      console command, so the empty-deck effect does not play in a replay when
      the other decorations do. Impact: low.
- [x] **Move the angle helpers to a root module** — Files:
      `packages/client-game/src/oldUi/konvaHelpers.ts`,
      `packages/client-game/src/oldUi/misplayAnimation.ts`,
      `packages/client-game/src/oldUi/reactive/views/currentPlayerAreaView.ts`,
      `packages/client-game/src/newUi/card3dPose.ts`,
      `packages/client-game/src/newUi/playMotion.ts`,
      `packages/client-game/src/newUi/ChainIcon.tsx`. Change: Move
      `degreesToRadians` and `radiansToDegrees` to a root module. Use them for
      the inline `atan2 * HALF_TURN_DEGREES / Math.PI` (misplayAnimation.ts
      line 471) and the New UI's `* Math.PI / 180` and `* 180 / Math.PI`
      (playMotion.ts lines 513 and 525, and others). In
      `getArrowRotationCorrespondingToPlayer`, replace `Math.atan(y / x)` and
      the `x < 0` fix with `Math.atan2`. Why: The literal 180 bypasses
      `HALF_TURN_DEGREES`. Impact: low.

#### Konva controls

- [x] **Give `initKonvaTooltips` the tooltip name and content** — Files:
      `packages/client-game/src/oldUi/konvaTooltips.ts`,
      `packages/client-game/src/oldUi/drawUi.ts`. Change: drawUi.ts assigns
      `.tooltipName` and `.tooltipContent` 34 times and then calls
      `initKonvaTooltips(node, true, false)` about 20 times. Pass the name and
      the content to `initKonvaTooltips`, with an options object in place of the
      two positional booleans `delayed` and `customContent`. Why: About 50 lines
      less, and no tooltip without a name. Impact: medium.
- [x] **Make `ButtonGroup` generic** — Files:
      `packages/client-game/src/oldUi/ButtonGroup.ts`,
      `packages/client-game/src/oldUi/clues.ts`,
      `packages/client-game/src/oldUi/hotkeys.ts`,
      `packages/client-game/src/oldUi/HanabiCardClickSpeedrun.ts`,
      `packages/client-game/src/oldUi/reactive/views/hypotheticalView.ts`,
      `packages/client-game/src/oldUi/drawUi.ts`. Change: Declare
      `ButtonGroup<T>`, so that `getPressed()` returns `T`. Then delete the
      casts in `clues.getSelectedClue` (lines 37-40), the `instanceof` checks in
      `getPressedClue`, and `[...buttonGroup.children] as PlayerButton[]` in
      hypotheticalView.ts (line 107). Make `addList` also `add` the button,
      which drawUi does in three places (lines 2208, 2296, and 2320). Add
      `getClueTargetButtonGroup()` for the pick by `hypothetical`, which
      `clues.getSelectedClue` and `hotkeys.selectNextPlayerTarget` (lines 41-47)
      both write. Why: Casts and repeated code. Impact: medium.
- [x] **Type the configs of the controls** — Files:
      `packages/client-game/src/oldUi/ColorButton.ts`,
      `packages/client-game/src/oldUi/RankButton.ts`,
      `packages/client-game/src/oldUi/controls/Button.ts`,
      `packages/client-game/src/oldUi/controls/TimerDisplay.ts`,
      `packages/client-game/src/oldUi/CardLayout.ts`. Change: These read their
      options with `config["x"] as T`, some with `eslint-disable` lines
      (CardLayout.ts lines 29-32). Declare an interface for each config that
      extends the Konva config, as `NoteIndicatorConfig` does. Why: The compiler
      then checks the options. Impact: low.
- [ ] **Shrink text with `searchFontSize`** — Files:
      `packages/client-game/src/oldUi/NameFrame.ts`,
      `packages/client-game/src/oldUi/controls/Checkbox.ts`,
      `packages/client-game/src/oldUi/reactive/views/currentPlayerAreaView.ts`,
      `packages/client-game/src/oldUi/fitFontSize.ts`. Change: NameFrame (lines
      77-83), Checkbox (lines 175-177), and `setPlayerText` (up to
      `MAX_SHRINK_STEPS` steps) each shrink text in a loop by a factor. Use
      `searchFontSize`, which `FitText` already uses. Why: Three more copies of
      one algorithm. Impact: low. Not done: the search picks a larger font than
      the loop, so names and labels would look different.
- [x] **Delete the resize listeners of `LayoutChild`** — Files:
      `packages/client-game/src/oldUi/LayoutChild.ts`. Change: Delete the
      `widthChange` and `heightChange` handlers in `addCard` (lines 42-54). A
      card gets its size once in its constructor, and nothing resizes it. Why:
      Dead code. Its height handler also sets the width. Impact: low.
- [x] **Bind `Deck.dragEnd` to the deck** — Files:
      `packages/client-game/src/oldUi/Deck.ts`. Change: `dragEnd` is typed as a
      `Deck` method, but `this.cardBack.on("dragend", this.dragEnd)` runs it
      with the card back image as `this`. Use an arrow function, or type `this`
      as `Konva.Image`. Why: The code works only because the two nodes share the
      methods that it calls. Impact: low.
- [x] **List the layers once** — Files:
      `packages/client-game/src/oldUi/Layers.ts`,
      `packages/client-game/src/oldUi/drawUi.ts`,
      `packages/client-game/src/oldUi/HanabiUi.ts`,
      `packages/client-game/src/oldUi/misplayAnimation.ts`. Change: drawUi lists
      the five layers in `layersInOrder`, `HanabiUi.rebuildGameUi` draws them
      one by one (lines 188-192), and misplayAnimation casts
      `Object.values(globals.layers) as Konva.Layer[]`. Add one ordered list to
      `Layers`, and call `globals.stage.draw()` in `rebuildGameUi`. Why: A new
      layer must be added in three places. Impact: low.
- [x] **Use the typed children in `syncChildren`** — Files:
      `packages/client-game/src/oldUi/reactive/views/cardLayoutView.ts`. Change:
      `syncChildren` casts `[...children] as LayoutChild[]` and
      `playerHands[i] as unknown as Konva.Container`, and its `getCard` returns
      `undefined`, so each caller writes `card!`. Use `getLayoutChildren()`,
      drop the cast, and make `getCard` return a card. Read `globals.state` in
      place of `store.getState().game.current`. Why: Unsafe casts. Impact: low.

#### Small cleanups

- [x] **Remove one-line wrappers and repeated code** — Files:
      `packages/client-game/src/oldUi/reactive/views/statsView.ts`,
      `packages/client-game/src/oldUi/stats.ts`,
      `packages/client-game/src/oldUi/HanabiCardInit.ts`,
      `packages/client-game/src/oldUi/controls/Button.ts`,
      `packages/client-game/src/oldUi/drawUi.ts`,
      `packages/client-game/src/oldUi/reactive/StateObserver.ts`,
      `packages/client-game/src/oldUi/reactive/views/cardsView.ts`,
      `packages/client-game/src/oldUi/replay.ts`. Change: Inline
      `getPaceLabelColor`. Move `efficiencyLabelClick` from the one-function
      `stats.ts` into drawUi, its only user. Replace the four border factories
      (`cluedBorder` and others) with `makeBorder(color)`. In Button, delete the
      second `textElement = undefined` and `imageElement = undefined` (lines
      38-39). Derive `HOLE_COUNTER_OUTLINE` from `LABEL_COLOR`. In
      StateObserver, pass `turnView.shouldShowTurnUi` and the other
      `(s) => f(s)` selectors directly. In cardsView, merge the "Status"
      subscription into the "Card fade" subscription, since both call
      `updateCardStatus`. In `adjustShuttles`, delete the comment about a nudge
      that no code does. Why: Less code. Impact: low.

### Game client core (`packages/client-game/src`, reducers, types, tests)

#### Card images

- [x] **Stop drawing the unused "Index" card images** — Files:
      `packages/client-game/src/drawCards.ts`. Change: Delete the
      `Index-${suit.name}-${rank}` images (lines 306–309) and `cloneCanvas`.
      Why: No code reads an image whose name starts with `Index-`
      (`grep -rn "Index-" packages` finds only the writer). Each variant draws
      one extra canvas for each suit and rank for nothing. Impact: medium.
- [x] **Name the card image keys once** — Files:
      `packages/client-game/src/drawCards.ts`,
      `packages/client-game/src/oldUi/HanabiCard.ts`,
      `packages/client-game/src/oldUi/Deck.ts`,
      `packages/client/src/PromptModal.tsx`. Change: Export
      `getCardImageName(suitName, rank)` and `DECK_BACK_IMAGE` from
      `drawCards.ts`. Use them where the code now writes
      `` `card-${suit}-${rank}` `` (drawCards.ts:332, 340, HanabiCard.ts:736,
      Deck.ts:60, PromptModal.tsx:211) and `"deck-back"` (drawCards.ts:346,
      Deck.ts:80, 272, HanabiCard.ts:80). Also use `UNKNOWN_SUIT_NAME` in
      drawCards.ts:340 instead of the literal `card-Unknown-`. Why: The writer
      and four readers spell the same key by hand. A change to one breaks the
      others at run time only. Impact: low.
- [x] **Simplify `cardBorderPath` and the large pip in `drawCards`** — Files:
      `packages/client-game/src/drawCards.ts`. Change: Replace `xRadians` and
      `yRadians` (both `CARD_W * roundness`, and they are pixels, not radians)
      with one `cornerRadius`. Give `drawPipAt` an optional `lineWidth`, and use
      it for the large pip at lines 403–423 instead of the copied translate and
      scale. Remove the alias `const scale = FACE_PIP_SCALE`. Why: The names are
      wrong, and the large pip repeats `drawPipAt`. Impact: low.

#### Shared replay and hypotheticals

- [x] **Name the shared replay predicates once** — Files:
      `packages/client-game/src/highlightArrow.ts`,
      `packages/client-game/src/hypothetical.ts`,
      `packages/client-game/src/replay.ts`,
      `packages/client-game/src/gameCommands.ts`,
      `packages/client-game/src/reducers/replayReducer.ts`,
      `packages/client-game/src/newUi/ReplayControls.tsx`,
      `packages/client-game/src/newUi/LeaderDirection.tsx`,
      `packages/client-game/src/oldUi/hypotheticalView.ts`. Change: Add
      `isLeadingSharedTurns(shared)`
      (`shared !== undefined && shared.amLeader && shared.useSharedSegments`),
      `isFollowingLeader(shared)`
      (`shared !== undefined && shared.useSharedSegments && !shared.amLeader`),
      and `controlsReplay(shared)` (`shared === undefined || shared.amLeader`).
      Use them at highlightArrow.ts:63, 125, hypothetical.ts:111, 123,
      replay.ts:208–212, 230–234, 441, replayReducer.ts:132, 138,
      gameCommands.ts:148, 191, 471, ReplayControls.tsx:633, 1027,
      LeaderDirection.tsx:29, and hypotheticalView.ts:19. Why: The same three
      rules are written by hand about 16 times. A change to who leads must find
      each copy. Impact: medium.
- [x] **Join the two "playing" blocks of the `gameState` handler** — Files:
      `packages/client-game/src/gameCommands.ts`. Change: Move
      `inProgressTableId = getJoinedTableId(); return;` (lines 438–441) into the
      `if (phase.type === "playing")` block at line 421. Why: The same condition
      is tested twice in a row. Impact: low.
- [x] **Factor the position check in `replayReducer`** — Files:
      `packages/client-game/src/reducers/replayReducer.ts`. Change: Add
      `assertPosition(action)` next to `assertSegment`, and use it in
      `replayHypotheticalPosition` and `replayOwnHypotheticalPosition` (lines
      153–157, 174–178). Why: The same check and error text are copied. Impact:
      low.
- [x] **Store a segment's state with one helper in `stateReducer`** — Files:
      `packages/client-game/src/reducers/stateReducer.ts`,
      `packages/client-game/src/reducers/stateReducerHelpers.ts`. Change: Add
      `storeSegment(states, nextState, previousSegment, action)`, which calls
      `shouldStoreSegment` and writes `states[segment]`. Use it in the `default`
      case (lines 338–347) and in `reduceGameActions` (lines 417–422). Or make
      `shouldStoreSegment` narrow the segment, so the callers drop the extra
      `segment !== undefined`. Why: The two blocks are copies, and both repeat a
      check that `shouldStoreSegment` already does. Impact: low.

#### Notes

- [x] **Move `noteIdentity.ts` out of `reducers/`** — Files:
      `packages/client-game/src/reducers/noteIdentity.ts`,
      `packages/client-game/src/reducers/noteIdentity.test.ts`,
      `packages/client-game/src/morph.ts`,
      `packages/client-game/src/noteNormalize.ts`,
      `packages/client-game/src/noteParse.ts`. Change: Move the module and its
      test to `src/`, next to `noteParse.ts` and `identityNotePattern.ts`. Why:
      It parses note keywords and has no reducer. Its three importers are note
      modules in `src/`. Impact: low.
- [x] **Remove the dead pipe handling in `getNoteKeywords`** — Files:
      `packages/client-game/src/noteParse.ts`. Change: Delete the
      `!note.includes("|")` test (line 23) and the `lastPipe` and
      `trailingKeyword` code (lines 43–47). Why: The only caller, `parseNote`,
      passes the text after the last pipe. Thus `lastPipe` is always -1, and the
      branch never runs. Impact: low.
- [x] **Split a note section's turn in one place** — Files:
      `packages/client-game/src/noteSections.ts`,
      `packages/client-game/src/noteNormalize.ts`,
      `packages/client-game/src/noteShortcuts.ts`,
      `packages/client-game/src/noteParse.ts`. Change: Add one
      `splitSectionTurn(text)` that runs `TURN_PATTERN`, reads
      `Number(groups.turn)`, and returns the turn and the rest. Use it in
      `removeSectionTurn`, `parseNoteSections`, `readTypedSection`,
      `splitTypedTurn` (which has its own regex), and noteNormalize.ts:26. Also
      name the `"|"` part delimiter once, or add `getLastNotePart`, for
      noteSections.ts:47, noteShortcuts.ts:136, 173, noteNormalize.ts:23, 38,
      and noteParse.ts:199. Why: The same parsing is written about five times,
      and the delimiter about six times. Impact: low.
- [x] **Fix stale comments in the note modules** — Files:
      `packages/client-game/src/noteCheckImpossibility.ts`,
      `packages/client-game/src/identityNotePattern.ts`. Change: Remove "Returns
      whether it warned." from `checkStackBaseNote`, which returns `void`.
      Remove the claim that `SUIT_GROUP_NAMES` is lowercase "because callers may
      lowercase the whole pattern". No caller does that now. Why: The comments
      describe code that is gone. Impact: low.
- [x] **Remove the uniqueness check that cannot fail in `abbreviations`** —
      Files: `packages/client-game/src/abbreviations.ts`. Change: Delete the
      check at lines 103–109. Why: Each pick already leaves out the letters that
      are in use, so the check never throws. Impact: low.

#### Effects config

- [x] **Give the misplay constants their own names** — Files:
      `packages/client-game/src/misplayConfig.ts`,
      `packages/client-game/src/effectConfig.ts`,
      `packages/client-game/src/oldUi/misplayAnimation.ts`,
      `packages/client-game/src/newUi/playMotion.ts`. Change: Rename the misplay
      `EMBER_COLORS`, `RING_SECONDS`, and `SPARK_FALL` (for example with a
      `FUSE_` or `MISPLAY_` prefix). In effectConfig.ts the same names have
      other values (0.45 against 0.42, 0.5 against 0.28). Name `"#fff1c1"`
      (misplayConfig.ts:47, 49) and `"#ff6b35"` (49, 53) once. Export the two
      fuse spark calls (`sparks(time, fuse, 8, SPARK_COLORS, 0.9, 0.3)` and
      `sparks(time + 0.15, fuse, 5, EMBER_COLORS, 0.6, 0.28)`) as one config,
      which misplayAnimation.ts:439–440 and playMotion.ts:482–483 now copy. Why:
      Two constants with the same name and different values are easy to mix up,
      and both screens copy the spark numbers. Impact: low.

#### Screen lifecycle and chat

- [x] **Move the classic chat modal layout to `oldUi/chatWindow.ts`** — Files:
      `packages/client-game/src/chat.ts`,
      `packages/client-game/src/oldUi/chatWindow.ts`. Change: Move
      `DEFAULT_CHAT_MODAL_*`, `isOffscreen`, `moveElement`, and the
      `CHAT_WINDOW_*` reads into the classic module. Add one
      `resetChatModalLayout` for the `Object.assign(modal.style, SIZE/POSITION)`
      pair written twice (lines 95–96 and 127–128). Why: Only the classic screen
      uses this layout, but it is in the shared root module. Impact: low.
- [x] **Remove the copied cleanup in `backToLobby`** — Files:
      `packages/client-game/src/backToLobby.ts`,
      `packages/client-game/src/main.ts`. Change: Delete
      `getClassicScreen()?.closeAllTooltips()` and `clock.stop()` at
      backToLobby.ts:21–25. `hideGameScreen` is `main.hide`, which already
      closes the tooltips (line 261) and stops the clock through `closeGame` →
      `clock.reset`. Also fix the doc comment of `show` (main.ts:68), which
      describes `preventContextMenu`. Drop one of the two `clock.reset` calls
      (show line 103, closeGame line 202). Why: The same cleanup runs twice, and
      a comment names the wrong function. Impact: low.

#### Text and formatting

- [x] **Share one `Intl.ListFormat` for "A, B, and C"** — Files:
      `packages/client-game/src/logText.ts`,
      `packages/client-game/src/suitDescription.ts`,
      `packages/client-game/src/newUi/SharedCards.tsx`,
      `packages/client-lobby/src/createGame/variantDescriptions.ts`. Change:
      Export one conjunction list format from client-core. Also use it in place
      of `joinNames` in variantDescriptions.ts. Use it in
      `logText.getPlayerNames` (lines 251–270), which builds the list by hand,
      and in place of `LIST_FORMAT` (suitDescription.ts:17) and
      `COLOR_LIST_FORMAT` (SharedCards.tsx:65). Why: Three copies of the same
      formatter, and one hand-written copy of its output. Impact: low.
- [x] **Share the base64url encoder** — Files:
      `packages/client-game/src/engineAnalysis.ts`,
      `packages/client-core/src/hypoCompress.ts`. Change: Use one helper for
      bytes → binary string → `btoa` → URL-safe characters, now in
      engineAnalysis.ts `compress` (lines 57–65) and hypoCompress.ts
      `encodeNotes` (lines 305–315). Why: The two copies must stay the same.
      Impact: low.

#### Small simplifications

- [x] **Reuse existing predicates in `variantDrawing` and `isOurTurn`** — Files:
      `packages/client-game/src/variantDrawing.ts`,
      `packages/client-game/src/isOurTurn.ts`. Change: Have
      `shouldShowSuitNames` call `shouldOffsetCornerElements` instead of testing
      `clueColors.length >= 2` again. Have `canMoveOwnCards` use
      `isOurTurnInOngoingGame` instead of a second `isOurSeat` check. Why: Each
      recomputes a rule that a function next to it already names. Impact: low.
- [x] **Type `SuitPipPresentation.suitIndex` as `SuitIndex`** — Files:
      `packages/client-game/src/cardPresentation.ts`. Change: Use `SuitIndex`
      for `suitIndex` (line 45) and in `cardKey`. Have `CardPipPresentation`
      extend `PossibilityRowPresentation` instead of repeating its two fields.
      Why: The plain `number` drops the brand that every caller has. Impact:
      low.

#### Tests

- [x] **Build the test `State` from `initialState` in `loadGameJson`** — Files:
      `packages/client-game/src/test/loadGameJson.ts`. Change: Spread the
      `state` from `initialState(metadata)` and override only the changed
      fields, as `test/replayStore.ts` `finishedReplayState` does, instead of
      the full literal at lines 233–261. Why: Each new `State` field must
      otherwise be added here by hand. Impact: low.
- [x] **Share the setup of the `createReplayJson` tests** — Files:
      `packages/client-game/src/createReplayJsonTimeline.test.ts`,
      `packages/client-game/src/createReplayJsonMorph.test.ts`,
      `packages/client-game/src/engineAnalysis.test.ts`. Change: Merge the two
      `createReplayJson*` files, or move their shared `stateAt` and clipboard
      stub into `src/test/`. They have the same `vi.mock` calls (chat.ts,
      hypoCompress `shrink`, gameSession, store). engineAnalysis.test.ts has a
      similar `stateAt`. Why: The same setup is copied in three files. Impact:
      low.

### Lobby (`packages/client-lobby`)

#### Shared components and helpers

- [x] **Share the `classes()` join helper of Lobby.tsx** — Files:
      `packages/client-lobby/src/Lobby.tsx`,
      `packages/client-lobby/src/CheckedInput.tsx`,
      `packages/client-lobby/src/Segmented.tsx`,
      `packages/client-lobby/src/LobbyRows.tsx`,
      `packages/client-lobby/src/LobbyForm.tsx`. Change: Move
      `classes(...names)` from Lobby.tsx (line 60) into a shared lobby module.
      Use it in place of `[...].filter(Boolean).join(" ")` in CheckedInput (line
      25-31) and the `${className === undefined ? "" : ` ${className}`}` joins
      in Segmented (line 35) and CheckboxRow (LobbyRows line 182), and the
      `${blocked ? " disabled" : ""}` join in LobbyForm. Why: Four hand-made
      ways to join optional classes. Impact: low.
- [x] **One class for a menu item button** — Files:
      `packages/client-lobby/src/users/UserMenu.tsx`,
      `packages/client-lobby/src/createGame/CuratedVariants.tsx`. Change: Share
      one menu item class: `ITEM_CLASS_NAME` in UserMenu (lines 21-26) and the
      `VariantList` button class (CuratedVariants line 132) both write
      `tw:flex tw:w-full tw:cursor-pointer tw:items-center tw:rounded-[3px] tw:border-none ... tw:[font-family:inherit] tw:[font-size:inherit] tw:[font-weight:inherit] tw:text-(--text) tw:hover:bg-(--row-hover-bg) tw:hover:text-(--menu-hover-text)`.
      Why: Two copies of one menu row style drift apart. Impact: low.
- [x] **One progress bar for the score and the achievement** — Files:
      `packages/client-lobby/src/gameList/gameSummary.tsx`,
      `packages/client-lobby/src/publicPages/Achievements.tsx`. Change: Extract
      a small `ProgressBar({ value, max, className })` for the track
      `tw:overflow-hidden tw:rounded-full tw:bg-border` and its fill
      `tw:h-full tw:rounded-full ... style={{ width: `${(x * 100) / max}%` }}`.
      Use it in `Score` (lines 104-109) and `AchievementCard` (lines 508-520).
      Why: The same bar is written twice. Impact: low.
- [x] **One class for the small square toggle buttons** — Files:
      `packages/client-lobby/src/publicPages/Pages.tsx`,
      `packages/client-lobby/src/gameList/GameList.tsx`. Change: Share one class
      for the 2em square button: Pages' `arrow` (line 103) and the player-count
      buttons of the filters (GameList line 308) both write
      `tw:h-8 tw:w-8 tw:cursor-pointer tw:rounded-[var(--radius)] tw:border tw:border-solid tw:p-0 tw:text-inherit ... tw:bg-surface-sunken ... hover:border-text-label`.
      Why: Copied class strings. Impact: low.
- [x] **One check for a click that opens a link in a new tab** — Files:
      `packages/client-lobby/src/users/UserMenu.tsx`,
      `packages/client-lobby/src/gameList/GameList.tsx`,
      `packages/client-game/src/modifierKeys.ts`. Change: UserMenu (line 67) and
      `GameButtons` (GameList line 729) both test
      `event.ctrlKey || event.metaKey || event.shiftKey`. Move `hasModifier`
      from client-game to client-core, or add one `opensInNewTab(event)` there,
      and use it in both. Why: The last audit unified the modifier check in
      client-game only. The lobby cannot import it, so it keeps two copies.
      Impact: low.
- [x] **Make the `ref` of ChatInput optional** — Files:
      `packages/client-core/src/ChatBox.tsx`,
      `packages/client-lobby/src/chat/LobbyChat.tsx`. Change: Let `ChatInput`
      create its own ref when none is given. Then delete `inputRef` in LobbyChat
      (line 18), which nothing reads. Why: The lobby makes a ref only to satisfy
      a required prop. Impact: low.

#### Constants

- [x] **Name the low-time sound threshold once** — Files:
      `packages/client-lobby/src/settings/SettingsPage.tsx`,
      `packages/client-game/src/clock.ts`. Change: Move
      `LOW_TIME_WARNING_MILLISECONDS` (clock.ts line 20) to
      `client-core/constants.ts`. Build the label "Play a sound when a timer is
      below 10 seconds" (SettingsPage line 57) from it. Why: AGENTS.md says to
      name a limit once, including in text that states it. The settings text
      repeats the 10 by hand. Impact: low.
- [x] **Build the reversed-suit text from MAX_RANK** — Files:
      `packages/client-lobby/src/createGame/variantDescriptions.ts`,
      `packages/client-lobby/src/createGame/variantBuilder.ts`. Change:
      `REVERSED_DESCRIPTION` (line 266) writes "from 5 down to 1 ... three 5s".
      `getRecipeDescription` (variantBuilder.ts line 301-305) writes the same
      sentence with `MAX_RANK`. Make one `getReversedDescription(name?)` that
      uses `MAX_RANK`, and use it in both. Do the same for the inverted
      sentence: `INVERTED_DESCRIPTION`, `describeSuit` (line 170), and
      `getRecipeDescription` (line 306-309) say the same thing in three ways.
      Why: One rule is worded three times, and one copy hard-codes the rank.
      Impact: low.

#### Lobby, tables, navigation, and URLs

- [x] **One selector for whether a game can be created** — Files:
      `packages/client-lobby/src/nav/Nav.tsx`,
      `packages/client-lobby/src/lobbyKeyboardInit.ts`,
      `packages/client-lobby/src/nav/navActions.ts`. Change: Add
      `selectCanCreateGame` to navActions.ts
      (`!creatingTable && !selectIsPlayingAtTable(state)`). Use it for the "New
      Game" button (Nav line 123) and for Alt+N (lobbyKeyboardInit lines
      111-115). Why: The other buttons share selectors with their hotkeys
      (`selectCanStartGame`, `selectJoinButton`). This one copies the condition.
      Impact: low.
- [x] **Let `tableSpectate` take a table ID, and use it for shadowing** — Files:
      `packages/client-lobby/src/tables/tableActions.ts`,
      `packages/client-lobby/src/pregame/Pregame.tsx`. Change: `tableSpectate`
      reads only `table.tableId`. Give it a `TableId`. Then replace
      `changeShadow` in Pregame (lines 583-595), which sends the same
      `tableSpectate` request through `sendTableRequest` by hand, with
      `tableSpectate(getJoinedTableId(), index)`. Why: Two copies of one
      request. Impact: low.
- [x] **Validate replay IDs in links with the protocol schema** — Files:
      `packages/client-lobby/src/url.ts`,
      `packages/client-lobby/src/createGameForm.ts`,
      `packages/client-lobby/src/watchReplay/WatchReplay.tsx`. Change: Add a
      `parseGameId(text)` next to `parseTableId` (url.ts line 340) that uses
      `gameIdSchema`. Use it for the `/replay/<id>` link (url.ts line 236-237,
      which checks only `gameId > 0`) and in `getGameIdError`. Move
      `getGameIdError` out of `createGameForm.ts` (line 135): only
      WatchReplay.tsx uses it. Why: Table IDs in links use the schema, but game
      IDs use a looser check. The Watch Replay check sits in the Create Game
      module. Impact: low.
- [x] **Use the protocol type for the replay source of Watch Replay** — Files:
      `packages/client-lobby/src/watchReplay/WatchReplay.tsx`. Change: Replace
      the hand-written
      `{ type: "saved"; gameId: number } | { type: "imported"; game: GameJson }`
      (lines 86-87) with `ClientRequestData["replayCreate"]["source"]`, as
      `replayVisibility.ts` does for the visibility. Why: AGENTS.md forbids
      hand-written types for wire payloads. Impact: low.
- [x] **Take the seed of a seed page from the data, not from the API path** —
      Files: `packages/client-lobby/src/gameList/GameList.tsx`,
      `server/protocol/src/http.rs`. Change: `GameList` finds the seed with
      `decodeURIComponent(table.apiPath.split("/").at(-1) ?? "")` (line 261).
      Send the seed with the "games" table of a seed page, or pass it as a prop.
      Why: The client parses a URL that the server built, so a change to the API
      path would break the title. Impact: low.

#### Login and settings

- [x] **Make the sign-in button a submit button** — Files:
      `packages/client-lobby/src/login/LoginBox.tsx`. Change: Make
      `#login-button` a `<button type="submit">` (line 224 is an `<a>` with
      `onClick`), as `LobbyForm` does. Then delete the form's `onKeyDown`
      handler (lines 160-171), which submits on Enter only because the form has
      no submit button. Why: The form copies the browser's own Enter submit.
      Impact: low.
- [x] **Report the sign-in form errors through one function** — Files:
      `packages/client-lobby/src/login/LoginBox.tsx`,
      `packages/client-lobby/src/login.ts`. Change: Export `formError` from
      login.ts (line 210). Use it for the three
      `store.dispatch(loginFailed({ message: ... }))` checks in `SignIn.submit`
      (lines 129-142). Why: Two ways to show the same alert. Impact: low.
- [x] **Send no new password for a test login** — Files:
      `packages/client-lobby/src/login.ts`. Change: `signInAutomatically` calls
      `signIn(username, username, "", true)` (line 173). Pass `undefined`.
      `loginRequestBody` leaves out only `undefined`, so `""` goes to the
      server, which treats it as absent only because of `deserialize_form_text`.
      Why: The client relies on a server quirk for a value that it means as
      "none". Impact: low.
- [x] **Play the volume test sound through sounds.ts** — Files:
      `packages/client-lobby/src/settings/SettingsPage.tsx`,
      `packages/client-core/src/sounds.ts`. Change: The "Test" button (lines
      221-225) builds `new Audio(getSoundUrl(...))` and sets
      `volume / MAX_VOLUME` by hand. `sounds.play` does the same with the stored
      volume. Give `play` an optional volume, and call it. Why: The volume
      scaling is written twice. Impact: low.
- [x] **Share the change of the remembered variant** — Files:
      `packages/client-lobby/src/createGame.ts`. Change: `forgetInvalidVariant`
      (lines 24-40) and `rememberVariant` (lines 78-87) both rebuild
      `createTable` with a new `options.variantRecipe`. Make one
      `withVariantRecipe(createTable, recipe)`. Why: Duplicated nested spread.
      Impact: low.

#### Pre-game and public pages

- [x] **Pass the variant to StartingStats** — Files:
      `packages/client-lobby/src/pregame/Pregame.tsx`. Change: `Pregame` already
      has `variant = getMetadataVariant(game.settings)` (line 111).
      `StartingStats` gets it again with `getVariantByRecipe` (line 237). Pass
      it as a prop. Why: Two lookups of one variant. Impact: low.
- [x] **Fix the misplaced comment of PlayerBotIcon, and share StatRow** — Files:
      `packages/client-lobby/src/pregame/Pregame.tsx`. Change: The comment "A
      link to the highest H-Group level..." (line 548) sits on `PlayerBotIcon`.
      Move it to `HGroupLevelBadge`. Let `BestScoreRow` (lines 467-494) render a
      `StatRow` with a value class, and inline `bestScoreAt`. Why: The doc
      describes the wrong component. The row markup is copied. Impact: low.
- [x] **Render the groups of curated variants once** — Files:
      `packages/client-lobby/src/createGame/CuratedVariants.tsx`,
      `packages/client-lobby/src/createGame/FindVariant.tsx`. Change: Both
      modals draw the same group column
      (`tw:flex tw:flex-wrap tw:gap-x-[1em] tw:gap-y-[1.25em]`,
      `<section className="tw:flex-auto">`, and the `h3` with
      `tw:m-0 tw:mb-[0.25em] tw:px-[0.5em] tw:text-[0.9em] tw:font-normal tw:text-text-label`).
      Export one `VariantGroups` component from CuratedVariants. Also move the
      file comment of CuratedVariants.tsx above its first import (line 1). Why:
      Copied layout, and the file starts with an import before its comment.
      Impact: low.

#### Create Game and variant builder

- [x] **Use getSuitFlagsSuffix for a deck card's name** — Files:
      `packages/client-lobby/src/createGame/DeckEditor.tsx`. Change: Build the
      name at line 497 with `getSuitFlagsSuffix` from `@hanabi-live/game`, and
      drop the hand-written `SUIT_REVERSED_SUFFIX`/`SUIT_INVERTED_SUFFIX` join.
      Why: AGENTS.md lists the places that write a suit's suffixes. This is an
      extra copy that the list misses. Impact: medium.
- [x] **Move the reverse block reason into variantBlockReasons.ts** — Files:
      `packages/client-lobby/src/createGame/DeckEditor.tsx`,
      `packages/client-lobby/src/createGame/variantBlockReasons.ts`. Change:
      Replace `getReverseBlocker` plus DeckEditor's `getReverseBlockReason`
      (lines 754-764) with one `getReverseBlockReason(choice)` in
      variantBlockReasons.ts. Why: Every other block reason lives in that
      module. Only this one is in a component. Impact: low.
- [x] **One query for the suits with a flag** — Files:
      `packages/client-lobby/src/createGame/variantBuilder.ts`. Change: Merge
      `getInvertedIds` and `getReversedIds` (lines 460-475) into
      `getFlaggedSuitIds(choice, flag)`, which filters `choice.suits` once.
      Today each one calls `hasSuitFlag`, which searches the deck again for each
      suit. Why: Two copies that differ in one flag. Impact: low.
- [x] **Delete the getNumSuits accessor, and use isDark** — Files:
      `packages/client-lobby/src/createGame/variantBuilder.ts`,
      `packages/client-lobby/src/createGame/variantBlockReasons.ts`,
      `packages/client-lobby/src/createGame/VariantBuilder.tsx`. Change:
      `getNumSuits(choice)` (line 427) only returns `choice.numSuits`, and
      `getNumSuitsBlockReason` already reads the field directly. Read the field
      everywhere. Use `isDark(id)` in `getSuitGroup`, `hasEarlierTwin`, and
      `getOtherVersion` in place of `id.endsWith(DARK_SUIT_KEY_SUFFIX)`. Why:
      Needless indirection, and a helper that the module itself skips. Impact:
      low.
- [x] **Map the rule rows from a list** — Files:
      `packages/client-lobby/src/createGame/VariantBuilder.tsx`. Change: The
      five `<FlagRow>` elements (lines 248-277) differ only in `flags` and
      `label`. Map them from a `[label, parts.xFlags]` list. Why: Repeated JSX.
      AGENTS.md "Variant order" makes this list the order of the rule rows, so
      one list is easier to keep in order. Impact: low.

#### Tests

- [x] **One fixture for a lobby table and a pre-game** — Files:
      `packages/client-lobby/src/tables/TablesList.test.tsx`,
      `packages/client-lobby/src/pregame/joinSound.test.ts`,
      `packages/client-lobby/src/tables/tableActions.test.ts`,
      `packages/client-lobby/src/nav/navActions.test.ts`,
      `packages/client-lobby/src/users/UsersList.test.tsx`,
      `packages/client-lobby/src/pregame/Pregame.test.tsx`. Change: Add one
      `makeTable(fields)` in `src/test/`, typed without `as Table`. Use it for
      `table()` (TablesList.test line 41), `listing()` (joinSound.test line 70),
      and the `as Table` and `as unknown as Table` literals. Why: Five files
      build the same `Table`. The casts hide a stale field: TablesList.test sets
      `numPlayers: 1`, which `Table` no longer has. Impact: low.
- [x] **Use fakeConnection in LobbyChat.test** — Files:
      `packages/client-lobby/src/test/fakeConnection.ts`,
      `packages/client-lobby/src/chat/LobbyChat.test.tsx`. Change: Give
      `fakeConnection` an optional `canSend`. Replace the three
      `globals.conn = { send, canSend } as unknown as ...` blocks (lines 214,
      258, 280). Why: The shared helper exists, but this test copies it three
      times. Impact: low.

### Client core, app entry, and CSS (`packages/client-core`, `packages/client`, `public`)

#### client-core: store, connection, and app entry

- [x] **Redraw the classic chat button from the store** — Files:
      `packages/client-core/src/ClassicScreen.ts`,
      `packages/client/src/commands.ts`, `packages/client-game/src/chat.ts`,
      `packages/client-game/src/oldUi/zen.ts`,
      `packages/client-game/src/oldUi/HanabiUi.ts`. Change: Each change of
      `gameChat.unread` or `gameChat.zen` is followed by a manual
      `globals.ui?.updateChatLabel()` (commands.ts:133 and :190, chat.ts:164,
      zen.ts:10). Make HanabiUi call `observeStoreValue` on those two values,
      and delete `updateChatLabel` from the `ClassicScreen` interface and its
      four callers. Why: A new writer of the unread count that forgets the call
      leaves a stale label. The store is the one source. Impact: medium.
- [x] **Type the table IDs of the password modal and sharedReplayPath** — Files:
      `packages/client-core/src/modalSlice.ts`,
      `packages/client-core/src/modals.ts`,
      `packages/client/src/MessageModal.tsx`,
      `packages/client-core/src/tablesSlice.ts`,
      `packages/client/src/commands.ts`. Change: Use `TableId` (and `GameId`)
      from `@hanabi-live/data` instead of `number` for `tableId` and
      `leaveTableId` (modalSlice.ts:51-53, modals.ts:74 `askForPassword`,
      MessageModal.tsx:305-306), for
      `sharedReplayPath(tables, tableId,     gameId)` (tablesSlice.ts:158-159),
      and for `acknowledgeChatRead` (commands.ts:91). Why: Every caller already
      has the branded type. A plain `number` lets a game ID or a chat ID go
      where a table ID belongs. Impact: low.
- [x] **Use isCurrentConnection in the serverShutdown handler** — Files:
      `packages/client/src/websocketInit.ts`. Change: Line 271 checks
      `activeConnection !== conn`, while every other handler checks
      `!isCurrentConnection(conn)`, which also returns when the client stopped.
      Use the helper. Also put the `CONNECTING || OPEN` test (lines 159-162 and
      433-438) in one `isConnectionLive()` helper, and inline `canRetryNow()`,
      which only returns `navigator.onLine`. Why: One rule for stale
      connections, and less code in a fragile path. Impact: low.
- [x] **Read the error of an ErrorEvent once** — Files:
      `packages/client/src/errors.ts`. Change:
      `const error: unknown =     errorEvent.error` appears 3 times (lines 134,
      177, 189). Read it once in the listener and pass `error` to
      `getErrorMessage` and `getErrorStackTrace`. Why: Repeated cast. Impact:
      low.
- [x] **Name the banner stacking level in tokens.css** — Files:
      `public/css/tokens.css`, `packages/client/src/ReconnectingBanner.tsx`,
      `packages/client/src/AchievementToasts.tsx`. Change: Both write
      `tw:z-[calc(var(--z-header)+1)]`. Add `--z-banner` to the stacking order
      in tokens.css and use it in both. Why: tokens.css says it lists the
      stacking order, and the value is written twice. Impact: low.

#### client-core: local storage and chat

- [x] **Put the theme and reduced-motion keys in LOCAL_STORAGE_KEY** — Files:
      `packages/client-core/src/theme.ts`,
      `packages/client-core/src/reducedMotionCache.ts`,
      `packages/client-core/src/constants.ts`. Change: Both files define a
      private `CACHE_KEY` ("theme", "reducedMotion"). Move them into
      `LOCAL_STORAGE_KEY`, with the note that "theme" must match
      `server/templates/theme-init.html`. Why: One list of keys prevents a
      collision. Impact: low.
- [x] **Move TYPED_HISTORY_MAX_LENGTH to chatInput.ts** — Files:
      `packages/client-core/src/constants.ts`,
      `packages/client-core/src/chatInput.ts`. Change: Only chatInput.ts uses
      it. Make it a local constant there. Why: A shared constants file for a
      value with one user hides it from its context. Impact: low.
- [x] **Remove the emoji field of ChatSymbol** — Files:
      `packages/client-core/src/EmojiPicker.tsx`. Change: For an emoji, `text`
      and `emoji` hold the same value (lines 79-82), and line 179 falls back to
      `""`. Delete `emoji` and render `symbol.text` when `imagePath` is
      undefined. Why: The type allows a symbol with neither field. Impact: low.
- [x] **Rename notifications.test** — Files:
      `packages/client-core/src/notifications.ts`,
      `packages/client-lobby/src/settings/SettingsPage.tsx`. Change: Rename
      `test()` to `requestPermission()` (it asks for permission, then sends a
      sample). Why: `test` reads like a test helper. Impact: low.

#### client-core: tooltips

- [x] **Use one helper for an element's window** — Files:
      `packages/client-core/src/Tooltip.ts`,
      `packages/client-core/src/visibleEdge.ts`. Change: After the getter of the
      earlier audit, `ownerDocument.defaultView ?? globalThis` is still written
      in `getMoves` (Tooltip.ts:648) and in visibleEdge.ts:14. Export one
      `getElementWindow(element)` from visibleEdge.ts and use it in the getter,
      in `getMoves`, and in visibleEdge. Why: Three copies. Impact: low.

#### client-core: tests

- [x] **Remove the stale modals.ts mocks of the chat tests** — Files:
      `packages/client-core/src/chatEmoji.test.ts`,
      `packages/client-core/src/chatTab.test.ts`,
      `packages/client-core/src/chatCommands.test.ts`. Change: Delete
      `vi.mock("./modals.ts", () => ({}))`. chatCompletion.ts and
      chatCommands.ts do not load modals.ts at runtime: their imports reach only
      onlineUsers, store, the slices, chat, joinedTable, and Globals, and
      ChatBox.tsx is a type-only import. Why: Dead test setup. Impact: low.
- [x] **Remove the randomUUID setup of the Connection test** — Files:
      `packages/client-core/src/Connection.test.ts`. Change: The test "commands
      wait for readiness and work without randomUUID" (lines 35-87) removes
      `crypto.randomUUID` and restores it. Connection.ts no longer uses
      `crypto`. Delete the setup and the `try`/`finally`, and rename the test to
      "commands wait for readiness". Why: Dead setup for a removed dependency.
      Impact: low.

#### public

- [x] **Fix the file name in the pip notes** — Files:
      `public/img/pips/notes.txt`. Change: The steps say to copy the canvas path
      into `drawPip.ts`, and to use "the other pips in drawPip.ts as reference".
      The paths are now in
      `packages/client-core/src/cardArt/drawPipFunctions.ts`. Name that file.
      Why: The instructions point at the wrong file. Impact: low.

### Tooling, test harness, scripts, and config

#### Test harness (`packages/testing`)

- [x] **Bug: The durability test checks frames for a prefix that no frame has**
      — Files: `packages/testing/src/mainProcessDurability.test.ts`. Change:
      Lines 118-120 and 133-140 test
      `frames.some((message) => message.startsWith("gameEvent "))`. Every server
      frame is JSON, such as `{"event":"gameEvent",...}` (see
      `unpackServerFrame` in `packages/data/src/functions/frames.ts`), so the
      test is always false. Parse each frame with `unpackServerFrame` and check
      `frame?.kind === "event" && frame.name === "gameEvent"`. Why: The three
      `expect(...).toBe(false)` checks pass even if the server sends the
      `gameEvent` before its checkpoint write. Thus the test does not check the
      fencing that its title names. Impact: high.
- [x] **Keep `bun:test` out of the screenshot tool** — Files:
      `packages/testing/src/mainProcessSupport.ts`,
      `packages/testing/src/uiScreenshotsCast.ts`,
      `packages/testing/src/uiScreenshotsBobsGame.ts`. Change: `login` uses
      `expect` from `bun:test`, and `databaseDescribe` uses `describe`.
      `uiScreenshotsCast.ts` imports this module, so `bun run ui-screenshots`
      loads `bun:test`. Replace the two `expect` calls in `login` with plain
      checks that throw. Move `databaseDescribe` to a small test-only module,
      such as `databaseDescribe.ts`, that the three `mainProcess*.test.ts` files
      import. Why: The December 20th item split `serverRoot.ts` out for this
      reason, but the socket client still pulls in the test runner. Impact:
      medium.
- [x] **Add `isTurnAction(event)` for the play/discard/misplay check** — Files:
      `packages/testing/src/mainProcessSupport.ts`,
      `packages/testing/src/mainProcess.test.ts`,
      `packages/testing/src/mainProcessDurability.test.ts`,
      `packages/testing/src/uiScreenshotsBobsGame.ts`. Change: Export one
      predicate. Replace the 6 copies of
      `event.type === "play" || event.type === "discard" || event.type === "misplay"`
      (mainProcess.test.ts:336-341, mainProcessDurability.test.ts:126-131,
      153-157, 186-190, 205-209, and `readBoard` in uiScreenshotsBobsGame.ts).
      Why: The same three-way check is copied 6 times. Impact: low.
- [x] **Share `loadEvents` for the `gameStateLoad` request** — Files:
      `packages/testing/src/uiScreenshotsBobsGame.ts`,
      `packages/testing/src/mainProcessSupport.ts`,
      `packages/testing/src/mainProcess.test.ts`,
      `packages/testing/src/mainProcessDurability.test.ts`. Change: Move
      `loadEvents` (send `gameStateLoad`, then wait for `gameState`) into
      `mainProcessSupport.ts`, and call it from `loadGame`. Return the whole
      `gameState` data so that the tests can still read `.events`. Use it in
      place of the 4 inline pairs (mainProcess.test.ts:235-236, 422-423, and
      mainProcessDurability.test.ts:150-151, 202-203). Why: The pair is written
      6 times. Impact: low.
- [x] **Add one helper for "the first card that a seat drew"** — Files:
      `packages/testing/src/mainProcessSupport.ts`,
      `packages/testing/src/mainProcess.test.ts`,
      `packages/testing/src/mainProcessDurability.test.ts`,
      `packages/testing/src/uiScreenshotsCast.ts`. Change: Add
      `firstDraw(events, playerIndex)`, which returns the `draw` event with its
      type narrowed, or throws. It replaces the `find` + `assertDefined` +
      `if (card.type !== "draw") throw` blocks (mainProcess.test.ts:219-225,
      mainProcessDurability.test.ts:66-72, and `playGame` in
      uiScreenshotsCast.ts:242-247). Why: Three copies, each with a second type
      check because `find` does not narrow. Impact: low.
- [x] **Return the operations address from `startProcess`** — Files:
      `packages/testing/src/serverRoot.ts`,
      `packages/testing/src/mainProcess.test.ts`. Change: `startProcess` already
      matches the "Localhost operations listening at" line (line 370) but
      discards the address. Keep it, and expose it on `ProcessState` (such as
      `ready` resolving to `{ address, operationsAddress }`). Delete the second
      regex on `processState.output()` in mainProcess.test.ts:138-145. Why: Two
      copies of one log regex. If the log text changes, they can drift. Impact:
      low.
- [x] **Name the request-data type once in the socket client** — Files:
      `packages/testing/src/mainProcessSupport.ts`. Change: Add
      `type RequestData<Command extends ClientRequest> = z.input<(typeof CLIENT_REQUEST_SCHEMAS)[Command]>`
      and use it in the 7 places that write the full expression (lines 52, 60,
      65, 246, 258, 285, 299) and in `createTable`'s `settings`. Why: The long
      type is repeated 8 times in one file. Impact: low.
- [x] **Name the test password once** — Files:
      `packages/testing/src/mainProcessSupport.ts`,
      `packages/testing/src/mainProcess.test.ts`. Change: Export the
      `"synthetic-smoke-password"` of `login` as a constant. Use it in the
      banned-login request at mainProcess.test.ts:451. Also replace the two
      `getVariantByRecipe("r-y-g-b-p-ra").recipe` (lines 627 and 650), which
      give back the literal that they take, with one named recipe constant. Why:
      AGENTS.md "Constants", and needless indirection. Impact: low.
- [x] **Remove the unused `now` parameter of `decodeSessionCookie`** — Files:
      `packages/testing/src/cookie.ts`. Change: Delete the parameter, and read
      `Date.now()` inside. The only caller, `cookieUserId`, never passes it.
      Why: A flexibility that nothing uses. Impact: low.
- [x] **Simplify the pool options in `evaluationDatabase`** — Files:
      `packages/testing/src/database.ts`. Change: The `options` object at lines
      185-198 sets `max: 3`, and its only use overrides it with `max: 1`. Inline
      the object into the `admin` pool. In `evaluationPool`, drop the second
      `evaluationConnectionSchema.parse(connection)`, because the connection is
      built from values that the schema already parsed. Why: Dead values and a
      repeated parse. Impact: low.
- [x] **Build the server's child environment once** — Files:
      `packages/testing/src/serverRoot.ts`. Change: `startProcess` (lines
      332-337) and `installSchema` (lines 428-432) each write
      `{ PATH, HOME: directory, TMPDIR: directory }`. Add one
      `serverEnvironment(directory)` function, and spread it in both. Why: Two
      copies that must stay the same. Impact: low.

#### Screenshot harness (`uiScreenshots*`)

- [x] **Read Bob's game state with the game library's reducer** — Files:
      `packages/testing/src/uiScreenshotsBobsGame.ts`. Change: `readTurn`,
      `countClues`, `readBoard`, and `handOf` rebuild the turn, the clue tokens,
      the play stacks, the discards, and the hands from the events by hand
      (about 100 lines). Replace them with one fold of the viewer's events
      through `gameReducer` from `getInitialGameState`, as `engine.test.ts`
      does, and read `turn`, `clueTokens`, `hands`, `playStacks`, and
      `discardStacks` from the state. Why: This is wrong-layer logic that copies
      the game rules. `countClues` says that it is right only "in a variant with
      no rule of its own about them", so a state in a clue-starved variant gets
      wrong moves. Impact: medium.
- [x] **Use the root's pool in `uiScreenshots.ts`** — Files:
      `packages/testing/src/uiScreenshots.ts`. Change: `main` opens two extra
      pools with `await using sql = database.connect()` (lines 549-552 and
      598-606). Take `sql` from the `ServerRoot` that `withServerRoot` gives (it
      closes the pool at the end), and pass it to `addBobsGameVariants` and
      `prepareDatabase`. Also close `seeded.peers` with `onCleanup`, in place of
      the outer `try`/`finally`. Why: `ServerRoot.sql` exists for this, and the
      extra pools and the `finally` repeat its cleanup. Impact: low.
- [x] **Remove the dead "restore" branch of `useStylesheet`** — Files:
      `packages/testing/src/uiScreenshotsPage.ts`. Change: Type `href` as
      `string`, and delete the `if (href !== undefined)` check and the "or
      restores them" text. All 4 callers pass a defined href (`BUNDLE_HREF` or
      `COMPARE_BUNDLE_PATH`). Why: Dead branch. Impact: low.
- [x] **Replace `setNewUi(newUi)` with `useClassicScreen()`** — Files:
      `packages/testing/src/uiScreenshotsCast.ts`,
      `packages/testing/src/uiScreenshotsPage.ts`,
      `packages/testing/src/uiScreenshotsStates.ts`. Change: The only call is
      `cast.setNewUi(false)` in the `useClassicScreen` wrapper. Give `Cast` a
      `useClassicScreen()` method with no parameter, and delete the page
      wrapper. Why: An unused parameter and a one-line indirection. Impact: low.
- [x] **Name the options of `startBobsGame` once** — Files:
      `packages/testing/src/uiScreenshotsCast.ts`. Change: Export a
      `BobsGameOptions` interface. Use it in `Cast.startBobsGame` (lines
      132-139) and in the implementation (lines 540-546), which copies the same
      five fields. Also give `playGame` an options object
      (`{ tag, stay, variantRecipe }`) in place of the positional booleans in
      `playGame(alice, bob, "recent", false, false, variantRecipe)`. Why: A
      copied type, and boolean arguments that hide their meaning. Impact: low.
- [x] **Add a helper that gives the account the lead, and use the cast's name**
      — Files: `packages/testing/src/uiScreenshotsStates.ts`. Change:
      `new-ui-shared-replay-leader`, `new-ui-leader-menu`, and
      `new-ui-hypothetical` each call `passLeader()` and then wait for the
      button `Leader: ${USERNAME}`. Add one `takeLead(page, cast)` helper. Make
      it use `cast.name(USERNAME)`, as `new-ui-leader-away` does with
      `cast.name(BOB)`. Why: Three copies. Also, in casts after the first, the
      account is "Alice2" and so on, and the locator matches only because
      Playwright matches a substring. Impact: low.
- [x] **Use `clickCanvasElement` in `morph-modal`** — Files:
      `packages/testing/src/uiScreenshotsStates.ts`. Change: Replace
      `hoverCanvasElement(page, ["enterHypoButton"])` + `mouse.down()` +
      `mouse.up()` + `settle(page)` (lines 527-530) with
      `clickCanvasElement(page, ["enterHypoButton"])`, as `hypothetical` does.
      Why: A copy of the helper. Impact: low.
- [x] **Add the test variants once** — Files:
      `packages/testing/src/uiScreenshots.ts`,
      `packages/game/test/testVariants.ts`. Change: `testVariants.ts` calls
      `addTestVariants()` when it loads. `uiScreenshots.ts` imports it and calls
      `addTestVariants()` again (line 71). Make the import a side-effect import,
      and stop exporting `addTestVariants`, which has no other user. Why: The
      variants are added twice, and the export exists only for that second call.
      Impact: low.
- [x] **Use the `BUNDLER` constant in `buildBundle`** — Files:
      `packages/testing/src/browserSupport.ts`. Change: `buildBundle` writes
      `"packages/scripts/src/buildCss.ts"` inline (line 32), and `BUNDLER` names
      the same path 24 lines later. Move `BUNDLER` up and use it in both. Also
      drop the `existsSync` skip in `buildRefBundle` (lines 86-93), which is
      there only for refs from before 2026-11-19, when the Font Awesome files
      were still tracked. Why: A path that is written twice, and compatibility
      code for old refs. Impact: low.

#### Lint and package config

- [x] **Delete the dead test-file override in the game package's ESLint config**
      — Files: `packages/game/eslint.config.mjs`. Change: Delete the
      `{ files: ["*.test.ts"], ... }` block. ESLint flat config matches
      `*.test.ts` only at the package root (`matchBase` is off in
      `@eslint/config-array`), and every game test is under `src/`. Why: The
      block turns off two rules for files that do not exist. Impact: low.
- [x] **Remove the root ESLint ignores of package files** — Files:
      `eslint.config.mjs`. Change: Delete the `ignores` entries
      `packages/data/src/version.js` and `packages/game/docs/assets/main.js`.
      ESLint 10.16 reads the config nearest to each file, and
      `packages/data/eslint.config.mjs` and `packages/game/eslint.config.mjs`
      already ignore these files. Why: Duplicate config that never applies.
      Impact: low.
- [x] **Remove the `*.pdn` CSpell ignore** — Files: `cspell.config.jsonc`.
      Change: Delete `"*.pdn"`. The repository has no such file (`*.cdr` and
      `*.flp` do exist). Why: Dead entry. Impact: low.
- [x] **Add the game library to the inputs of `test-critical-css`** — Files:
      `turbo.json`. Change: Add `packages/game/src/**`. `serverRoot.ts` imports
      `@hanabi-live/data`, and `packages/data/src/generated/protocol.ts` imports
      `@hanabi-live/game`. Why: A change to the game library that breaks that
      import still gets a cached pass. Impact: low.

#### Scripts (`packages/scripts`, `scripts/`)

- [x] **Use `start` for the build in `dev.ts`** — Files:
      `packages/scripts/src/dev.ts`. Change: `buildServer` calls `Bun.spawn`
      with the same stdin/stdout/stderr options and two `forward` calls as
      `start`. Call `start("build", ["cargo", "build", "--locked"], SERVER_DIR)`
      and await its `exited`. Why: The spawn setup is written twice. Impact:
      low.
- [x] **Move the `LOCALHOST_PORT` default into `env.sh`** — Files:
      `scripts/localhost/common.sh`, `scripts/lib/env.sh`. Change: `env.sh`
      already applies the server's defaults for the `DB_*` settings. Add
      `LOCALHOST_PORT=${LOCALHOST_PORT:-8081}` there, next to them, and delete
      the `if [[ -z ... ]]` block in `common.sh`. Why: The defaults of `.env`
      then live in one place. Impact: low.
- [x] **Name the route in each localhost script** — Files:
      `scripts/localhost/ban.sh`, `scripts/localhost/mute.sh`,
      `scripts/localhost/gracefulRestart.sh`,
      `scripts/localhost/gracefulStop.sh`, `scripts/localhost/version.sh`.
      Change: Replace `COMMAND=$(basename "$0" | cut -f 1 -d '.')` with the
      route name, as `delete-user.sh` and `rename-user.sh` already write it.
      Why: Two patterns for one thing. A renamed file silently calls another
      route. Impact: low.
- [x] **Stop `get-version.sh` changing its caller's state** — Files:
      `scripts/dev/get-version.sh`, `scripts/dev/build-client.sh`,
      `scripts/dev/set-version.sh`. Change: Both callers `source` this file. It
      overwrites their `DIR` and `REPO_ROOT`, and runs `cd "$REPO_ROOT"` in
      their shell. Use `git -C` with a local path instead of `cd`, and a
      `LIB_DIR`-style name, as `scripts/lib/env.sh` does. `build-client.sh` also
      sources it and then runs `set-version.sh`, which sources it again. Why:
      This is the same hidden hazard that the December 20th item removed from
      `common.sh`. Impact: low.

#### Deployment and CI

- [x] **Let the Claude workflow use the test runner's own PostgreSQL** — Files:
      `.github/workflows/claude.yml`. Change: Delete the `postgres` service and
      the `HANABI_TEST_DATABASE_URL` env. `runTests.ts` starts a disposable
      server from the runner image's binaries, as the CI `test` job does. Before
      you remove it, check that the agent runs tests only through
      `bun run test`, as AGENTS.md says. A bare `cargo test` needs the URL. Why:
      Two ways to get a test database, and the CI job already uses the simpler
      one. Impact: low.
- [x] **Rename the `server-build` job** — Files: `.github/workflows/ci.yml`.
      Change: The job only checks the SQLx metadata against a schema
      (`sqlx_schema.py`). It builds no server. Rename it, such as to
      `sqlx-metadata`, and update `needs` of `ci-passed`. Why: The name misleads
      a reader of a failed run. Impact: low.

## December 20th, 2026

This audit read every source file in ten areas (about 1,100 files). Nothing has
changed yet. Before you remove code that an item calls dead or duplicated, check
it again with a search. Before you fix an item that starts with "Bug:", show the
bug first, as AGENTS.md says.

### Across packages

- [x] **One `isReducedMotion()` for code outside React** — Files:
      `packages/client-core/src/fade.ts`, `packages/client-core/src/Tooltip.ts`,
      `packages/client-core/src/elementVisibility.ts`,
      `packages/client-game/src/newUi/cardMotion.ts`,
      `packages/client-game/src/newUi/useCardMotion.ts`,
      `packages/client-game/src/oldUi/ActionLog.ts`,
      `packages/client-game/src/oldUi/PlayStack.ts`,
      `packages/client-game/src/oldUi/drawUi.ts`,
      `packages/client-game/src/oldUi/misplayAnimation.ts`,
      `packages/client-game/src/oldUi/reactive/views/cardLayoutView.ts`,
      `packages/client-game/src/oldUi/reactive/views/deckView.ts`,
      `packages/client-lobby/src/publicPages/index.tsx`. Change: Add
      `isReducedMotion()` beside `useReducedMotion` in `fade.ts`. Use it in
      place of the about 25 direct reads of
      `store.getState().session.settings.reducedMotion` outside React. React
      components use the hook (see the New UI and lobby items). Why: The rule
      "reduced motion only through the setting" then lives in one place, and a
      search finds every reader. Impact: medium.
- [x] **One modifier-key check for both screens** — Files:
      `packages/client-game/src/newUi/cardClicks.ts`,
      `packages/client-game/src/newUi/useCardInput.ts`,
      `packages/client-game/src/newUi/useHotkeys.ts`,
      `packages/client-game/src/newUi/Deck.tsx`,
      `packages/client-game/src/newUi/Hands.tsx`,
      `packages/client-game/src/newUi/NoteEditor.tsx`,
      `packages/client-game/src/noteShortcuts.ts`,
      `packages/client-game/src/oldUi/HanabiCardClick.ts`,
      `packages/client-game/src/oldUi/HanabiCardClickSpeedrun.ts`,
      `packages/client-game/src/oldUi/Deck.ts`,
      `packages/client-game/src/oldUi/HanabiCardMouse.ts`. Change: Export
      `hasModifier(keys: ModifierKeys)` next to `ModifierKeys` in a root module,
      and declare `CardClick` as `ModifierKeys` plus `button`. Replace the about
      ten inline `ctrlKey || shiftKey || altKey || metaKey` chains. Why: The
      copies have drifted: the New UI deck's check leaves out `ctrlKey`, and the
      hands check all four keys. Impact: medium.
- [x] **Keep one CSS pixel parser** — Files:
      `packages/client-core/src/screenScale.ts`,
      `packages/client-core/src/visibleEdge.ts`,
      `packages/client-core/src/Tooltip.ts`,
      `packages/client-game/src/newUi/hooks.ts`,
      `packages/client-game/src/newUi/StatusStrip.tsx`. Change: Keep `getPixels`
      from `screenScale.ts`, which handles NaN. Delete `pixels` from
      `visibleEdge.ts`, and use `getPixels` at its callers. Why: Two helpers
      parse a "px" value, and only one handles a bad value. Impact: low.
- [x] **One blank `CardNote` constant** — Files:
      `packages/client-game/src/types/CardNote.ts`,
      `packages/client-game/src/newUi/tableView.ts`,
      `packages/client-game/src/reducers/initialStates/initialState.ts`,
      `packages/client-game/src/hypotheticalPlanning.test.ts`,
      `packages/client-game/src/cardPresentation.test.ts`,
      `packages/client-game/src/hypotheticalMaxScore.test.ts`. Change: Move
      `BLANK_NOTE` from `tableView.ts` beside the `CardNote` type. Use it for
      the `ourNotes` default in `initialState` and for the note literals in
      tests. Note that `parseNote(variant, "")` gives all possibilities, not
      `[]`, so keep one value for "no note". Why: The 13-field literal is
      written 5 times, and a new note flag must be added to each copy. Impact:
      medium.
- [x] **Put the stack-base order helpers in `cardOrders.ts`** — Files:
      `packages/client-game/src/cardOrders.ts`,
      `packages/client-game/src/newUi/tableView.ts`,
      `packages/client-game/src/newUi/screenActions.ts`,
      `packages/client-game/src/newUi/GameScreen.tsx`,
      `packages/client-game/src/hypotheticalPlanning.ts`,
      `packages/client-game/src/hypotheticalState.ts`,
      `packages/client-game/src/noteCheckImpossibility.ts`,
      `packages/client-game/src/keyboard.ts`. Change: Move `getStackBase` and
      `getNotedStackBase` from `tableView.ts` to `cardOrders.ts`, next to
      `isStackBase`. Add the inverse (order to suit index) and
      `getLastDeckOrder(variant)`. Replace the hand-written
      `getTotalCardsInDeck(variant) + suitIndex`, `order >= totalCardsInDeck`,
      and `getTotalCardsInDeck(variant) - 1` with them. Pass `variant` into
      `getStackBaseMorphTarget` instead of calling `currentVariant()` again.
      Why: The stack-base layout is computed by hand in at least 6 places.
      Impact: medium.
- [x] **Use the shared ResizeObserver stub in every client test** — Files:
      `packages/client-lobby/src/test/NoResizeObserver.ts`,
      `packages/client-lobby/src/chat/LobbyChat.test.tsx`,
      `packages/client-lobby/src/pregame/PregameChat.test.tsx`,
      `packages/client-lobby/src/pregame/Pregame.test.tsx`,
      `packages/client-game/src/newUi/Card.test.tsx`,
      `packages/client-game/src/newUi/ClueLog.test.tsx`,
      `packages/client-game/src/newUi/ClueMenu.test.tsx`,
      `packages/client-game/src/newUi/DiscardPile.test.tsx`,
      `packages/client-game/src/newUi/GameScreen.test.tsx`,
      `packages/client-game/src/newUi/NoteEditor.test.tsx`,
      `packages/client-game/src/newUi/StatusStrip.test.tsx`. Change: Move
      `NoResizeObserver` to a test module that both packages import, with a
      `stubResizeObserver()` that also sets
      `Element.prototype.getAnimations = () => []`. Delete the ten local stub
      classes. Why: The same stub is copied ten times, although a shared one
      exists. Impact: medium.
- [x] **Use `pluralize` for the remaining hand-written plurals** — Files:
      `packages/client-game/src/newUi/PlayerLog.tsx`,
      `packages/client-game/src/newUi/Deck.tsx`,
      `packages/client-game/src/newUi/ChatPanel.tsx`,
      `packages/client-game/src/newUi/playerLog.ts`,
      `packages/client-lobby/src/optionDescriptions.ts`. Change: Replace
      `n === 1 ? "card" : "cards"` and the like (PlayerLog.tsx:363,
      Deck.tsx:141/147/214/452, ChatPanel.tsx:504, `getTally` in playerLog.ts,
      and `getBaseTimeText`) with `pluralize` from client-core `utils.ts`. Why:
      Commit ec6b46b2d added the helper to remove exactly this pattern. Impact:
      low.
- [x] **One helper for even gradient stops** — Files:
      `packages/client-core/src/cardArt/suitGradient.ts`,
      `packages/client-core/src/cardArt/drawPip.ts`,
      `packages/client-core/src/cardArt/drawPipFunctions.ts`,
      `packages/client-game/src/newUi/card3d.ts`,
      `packages/client-game/src/drawCards.ts`. Change: Add
      `addEvenColorStops(gradient, colors)` to `suitGradient.ts`. Use it in
      place of the hand-written `addColorStop(i / (len - 1), color)` loops
      (drawPip.ts:171, drawPipFunctions.ts:581, card3d.ts:297/405/464, and
      drawCards.ts:803). Why: Six copies of one loop. Impact: medium.
- [x] **One helper for the variant of a game's metadata** — Files:
      `packages/game/src/gameData.ts`, and the callers in
      `packages/client-game/src` (`efficiency.ts`, `gameCommands.ts`,
      `gameSession.ts`, `getSoundType.ts`, `hypothetical.ts`,
      `hypotheticalState.ts`, `logText.ts`, `ourTurn.ts`,
      `replayHypothetical.ts`, `soundEffects.ts`, `reducers/notesReducer.ts`,
      `reducers/initialStates/initialState.ts`) and the other client packages.
      Change: Add `getMetadataVariant(metadata)` in `packages/game`, and replace
      `getVariantByRecipe(metadata.options.variantRecipe)`. Why: The expression
      is written 47 times across packages, more than any other in the game code.
      Impact: low.

### Server: table actors (`server/src/actors`)

#### Table actor core (`table.rs`, `mod.rs`, `wire.rs`, `pending.rs`)

- [x] **Delete the `wire.rs` module** — Files: `server/src/actors/wire.rs`,
      `server/src/actors/play.rs`, `server/src/actors/table.rs`,
      `server/src/actors/tests.rs`. Change: Inline `player_clock` as
      `hanabi_protocol::PlayerClock::saturating` at its one call
      (`TableActor::clock`). Replace `game_event_message` with a
      `GameEventMessage { table_id, events }` literal (one production call, in
      `transitions`). Move `game_events` into `play.rs` as a private fn. Why:
      The module holds three one-line wrappers. Each one hides only a
      constructor. Impact: low.
- [x] **Merge the two phase matches in `next_timer`** — Files:
      `server/src/actors/table.rs`. Change: Use one `match &self.table.phase`.
      Bind `runtime` in the `Phase::Live { snapshot: s, runtime }` arm, and drop
      the nested
      `matches!(&self.table.phase, Phase::Live { runtime, .. } if runtime.idle_warned)`
      that sits inside the Live arm. Why: Right now the function matches the
      phase twice. It also re-matches the phase inside an arm that already knows
      the phase. Impact: low.
- [x] **Drop the separate `expired` scan in `cleanup`** — Files:
      `server/src/actors/table.rs`. Change: Do not collect `expired` (inactive
      attendees that have `typing_until`). Call
      `self.departed_typing_messages(&mut e, a)` for each entry in `departed`.
      Also collect and remove the departed attendees in one pass, not the
      current collect-ids-then-remove pass. Why: `departed_typing_messages`
      already does this for exactly these attendees. Today `cleanup` walks
      `attendees` three times and copies each name. Impact: low.
- [x] **One helper for "remove an attendee and send them to the lobby"** —
      Files: `server/src/actors/pregame.rs` (`apply_settings`, `transfer`),
      `server/src/actors/chat.rs` (`kick`), `server/src/actors/membership.rs`
      (`leave`). Change: Add
      `TableActor::remove_attendee(&mut self, e: &mut Effects, user) -> bool`.
      It removes the attendance, calls `credit_review`, calls
      `departed_typing_messages`, and calls `e.leave`. Why: The same 3–4 lines
      appear four times. Only `kick` and `leave` credit review time.
      `apply_settings` and `transfer` skip it, which is harmless today only
      because the table is a pregame. Impact: medium.
- [x] **One constructor for `Attendance`** — Files: `server/src/actors/mod.rs`,
      `server/src/actors/table.rs` (`initialize`),
      `server/src/actors/membership.rs` (`reattend`),
      `server/src/actors/tests.rs` (`attendance`). Change: Add
      `Attendance::new(session, spectator, shadow, reviewing_since)` with
      `loaded`, `synced` and `typing_until` reset. Better: add a
      `TableActor::attend(...) -> Option<Attendance>` that also does
      `wake_cleanup_for`, clears `replay_absent`, and sends
      `departed_typing_messages` for the replaced attendance. `initialize` and
      `reattend` repeat that whole block. Why: There are three full struct
      literals, plus the same 10-line follow-up in two places. Impact: medium.
- [x] **One helper for "credit review time and reset it"** — Files:
      `server/src/actors/table.rs` (`install`, `drain`, `retire`). Change: Add a
      helper that calls `credit_review(self.attendees.values(), until)` and then
      sets every `reviewing_since` to a given value (`None`, or `Some(now)`).
      Why: The same two-step loop appears three times. Impact: low.
- [x] **Use `add_all` in `pregame_messages`, and remove `add_outgoing`** —
      Files: `server/src/actors/table.rs`, `server/src/actors/replay.rs`.
      Change: `pregame_messages` builds a frame and loops over `audience()` by
      hand. Call `self.add_all(e, PREGAME, Pregame {..})` instead.
      `replay_action` builds `Outgoing::new(REPLAY_ACTION, r.clone())` only to
      pass it to `add_outgoing`. Call `add_all(e, REPLAY_ACTION, r.clone())` and
      delete `add_outgoing` (its only caller). Why: `Outgoing::new` is
      `frame(..)`, so both are exact duplicates of `add_all`. Impact: low.
- [x] **One builder for the typing frame** — Files: `server/src/actors/table.rs`
      (`typing_messages`, `chat_history`). Change: Add
      `fn typing_frame(&self, name: &str, typing: bool) -> Frame` and use it in
      both places. Why: The
      `CHAT_TYPING`/`ChatTyping { table_id, username, typing }` literal is
      written twice. Impact: low.
- [x] **Read the variant once in `view`** — Files: `server/src/actors/table.rs`.
      Change: Call `self.table.options.variant().expect(..)` once at the top of
      `view` (it is called twice, with different panic texts), and reuse it for
      the progress and the listing. Why: This removes a duplicated lookup and
      gives one panic message. Impact: low.
- [x] **Unify the "retire" tail** — Files: `server/src/actors/table.rs`
      (`retire`), `server/src/actors/pregame.rs` (`transfer`). Change: Both end
      with
      `self.hub.send(HubCommand::Retire(self.table.id)).await?; self.retired = true;`.
      Put this in one private helper. Why: There are two copies of the step that
      ends the actor's loop. If one copy changes alone, the two drift apart.
      Impact: low.
- [x] **Name the repeated rejection texts once** — Files:
      `server/src/actors/table.rs`, `server/src/actors/hub.rs`. Change: Make
      `"Table closed."` a const (it is in `table.rs` `run` and twice in `hub.rs`
      `route`). Do the same for the actor-stopped text (`"Coordinator stopped"`
      in `table.rs` `publish`, `"Coordinator stopped."` in `hub.rs` `route`, and
      `"Coordinator stopped; table is recoverable."`). Why: AGENTS.md says to
      name protocol and user-facing values once. The same message is spelled
      three ways today. Impact: low.
- [x] **Use `UserId` for the player names of queued achievements** — Files:
      `server/src/actors/mod.rs` (`QueuedAchievements`),
      `server/src/actors/pending.rs` (`Completed::Achievements`),
      `server/src/actors/table.rs` (`persist_with`), `server/src/actors/chat.rs`
      (`announce_achievements`). Change: Key `names` by `UserId`, not `i32`.
      Today `persist_with` turns `p.id?.get()` into an `i32`, and
      `announce_achievements` turns it back with `UserId::new(u.user)`. Convert
      `Unlocked.user` once at the boundary. Why: This removes a round trip
      through a weaker type. Impact: low.
- [x] **Tighten actor-internal visibility** — Files: `server/src/actors/mod.rs`,
      `server/src/actors/hub.rs`, `server/src/actors/chat.rs`. Change:
      `Effects`, `TableView`, `Status`, and `Effects`' fields are `pub`.
      `test_table`/`test_welcome` are `pub(crate)`.
      `MAX_SHARED_REPLAYS_PER_USER` and `TRIMMED_CHAT_MESSAGES` are
      `pub(super)`. Nothing outside `actors` (or outside their own file) uses
      any of these. Make them `pub(super)` or private, and move
      `test_table`/`test_welcome` into the test modules. Why: Narrower
      visibility lets the `dead_code` lint find unused items, and it shows what
      is internal. Impact: low.

#### Access checks and owner/attendance guards `MAX_SHARED_REPLAYS_PER_USER` and `TRIMMED_CHAT_MESSAGES` stay `pub(super)`, because `protocol_tests` uses them.

- [x] **One attendance guard with one message** — Files:
      `server/src/actors/play.rs`, `server/src/actors/chat.rs`,
      `server/src/actors/replay.rs`, `server/src/actors/pregame.rs`,
      `server/src/actors/table.rs`. Change: The check
      `ensure_or_reject!(self.attending(&session), …)` appears about 12 times
      with 6 different texts ("Not attending.", "You are not attending.",
      "Reattend before acting.", "You must attend this table.", "Reattend before
      loading.", "You are not attending this table."). Add
      `fn ensure_attending(&self, s: &Session) -> CommandResult<()>` with one
      named message. Why: Repeated logic, and the same refusal is worded
      inconsistently. Impact: medium.
- [x] **One owner/leader guard** — Files: `server/src/actors/pregame.rs`
      (TableTerminate, `start`, `split`), `server/src/actors/replay.rs`
      (`replay_action`, `restart_players`), `server/src/actors/chat.rs`
      (`ensure_pregame_owner`, `pick_selects`). Change: Add
      `fn is_owner(&self, s: &Session) -> bool` and an
      `ensure_attending_owner(s, message)` helper. Add `is_replay_leader(s)` for
      `attending && owner && visible`, which `replay_action` and
      `restart_players` both spell out. Delete `pick_selects`: it is only
      `session.user == self.table.owner.user_id`. Why: The same compound
      condition appears 5 times, and `== self.table.owner.user_id` appears about
      10 times. Impact: medium.
- [x] **Accessors for a pregame's and a replay's mutable state** — Files:
      `server/src/actors/pregame.rs` (`apply_settings`, `split`),
      `server/src/actors/chat.rs` (`kick`), `server/src/actors/replay.rs`
      (`replay_action`, `decline_restart`). Change: Add
      `pregame_mut(&mut TableSnapshot) -> CommandResult<(&mut Vec<Player>, &mut Vec<UserId>)>`
      and `replay_mut(...)`, like the existing `game_mut`. They replace the
      `let Phase::Pregame {..} = &mut next.phase else { bail_internal!(..) }`
      blocks, which carry three spellings ("ran outside a pregame." and "ran
      without a pregame"), and the two copies of "A replay command ran outside a
      replay.". Why: Repeated boilerplate with drifting messages. Impact: low.
- [x] **Use `game_mut` consistently** — Files: `server/src/actors/play.rs`
      (`idle_reset`), `server/src/actors/replay.rs` (`solo_activity`). Change:
      Both do `next.game_mut().context("Missing game")?`. Use the existing
      `game_mut(&mut next)?` helper. Better: see the next item. Why: The rest of
      the actor already uses `game_mut`. Impact: low.
- [x] **One "restart the idle timer without a checkpoint" helper** — Files:
      `server/src/actors/play.rs` (`idle_reset`), `server/src/actors/replay.rs`
      (`solo_activity`). Change: Both take a candidate, set
      `idle_remaining = idle_timeout_ms()`, and call `apply_without_checkpoint`.
      Put this in `fn reset_idle_timer(&mut self) -> CommandResult<()>`. Why:
      The same three lines, and the same comment, appear twice. Impact: low.
- [x] **Consistent hub refusals for a stale session or a draining server** —
      Files: `server/src/actors/hub.rs`. Change: The same states are refused
      with "Stale session or draining server." (`route`), "The server is
      shutting down." / "Your session is no longer current." (`create`), "The
      server is shutting down." (ReserveSeats), "Draining." (`allocate`), "Stale
      or draining session." (`register`), "Stale session." (`apply_effects`,
      `directory`), and "Session unavailable." (Reply). Add one guard, such as
      `fn ensure_open(&self, s) -> CommandResult<()>`, with two named messages,
      and use it everywhere. Why: Duplicated checks, and AGENTS.md asks that
      each message be named once. Impact: medium.

#### Chat (`chat.rs`, `membership.rs`)

- [x] **Make `tags` call `say`** — Files: `server/src/actors/chat.rs`. Change:
      After `tags` computes its reply lines and re-checks attendance, call
      `self.say(session, text, &messages).await`. This replaces its own copy of
      authored chat + server replies → `push_chat` → `persist` → `add_chat` each
      → `stop_typing` → `publish`. Also take the candidate inside `say`, not
      before the `archive::tags` await as `tags` does now. Why: Lines 788–804
      are a line-for-line copy of `say`. Impact: medium.
- [x] **Charged-notice helper** — Files: `server/src/actors/membership.rs`
      (`join`, `reattend`, `leave`), `server/src/actors/replay.rs` (`leader`),
      `server/src/actors/pregame.rs` (`apply_settings`). Change: Add
      `fn charged_notice(&mut self, next: &mut TableSnapshot, user, text) -> Option<Chat>`
      that runs `charge_notice` and then `table_notice`. Why: The pattern
      `if self.charge_notice(u) { table_notice(&mut next, ..) } else { None }`
      repeats about five times. Impact: low.
- [x] **Chat-to-audience-except helper** — Files:
      `server/src/actors/membership.rs` (`join`, `join_full`, `reattend`).
      Change: Two loops send `frame(CHAT, message.clone())` to every attendee
      except the session's user. Add
      `add_chat_except(e, chat, except: Option<UserId>)`, like
      `leader_messages`. `join_full`'s loop has no exception, so it is exactly
      `add_chat`. Why: Three hand-written loops copy a helper that already
      exists. Impact: low.
- [x] **Move the `/findvariant` SQL out of the actor** — Files:
      `server/src/actors/chat.rs` (`start_discovery`),
      `server/src/achievements.rs` or `server/src/stats.rs`. Change: Move the
      two `sqlx::query!` calls (the team's completed variants, and the most
      played variants) into the database-facing module, next to
      `achievements::needed_variants`. Keep only the choice logic in the actor.
      Why: These are the only raw SQL queries in `actors/`. Every other read
      goes through `crate::database`, `stats`, `archive`, or `achievements`. The
      popular-variants query also aggregates all of `user_stats` on every
      `/findvariant`, and that cost is easier to see and cache next to the other
      statistics queries. Impact: medium.
- [x] **Split `chat_presence(typing: bool)`** — Files:
      `server/src/actors/chat.rs`, `server/src/actors/table.rs`. Change: Replace
      the boolean with `chat_read(session)` and `chat_typing(session)`. The two
      paths share only the attendance lookup. Why: A bool parameter that picks
      between two unrelated behaviors. Impact: low.

#### Pregame, split, and settings (`pregame.rs`, `setup.rs`)

- [x] **A settings struct in place of four loose parameters** — Files:
      `server/src/actors/setup.rs`, `server/src/actors/pregame.rs`,
      `server/src/actors/chat.rs`. Change: `(options, name, max_players, extra)`
      travels as four parameters through `option_changes`, `options_suggestion`,
      `table_settings`, `suggest_settings`, and `apply_settings`, and
      `pick_variant` rebuilds them by hand. `update` and `prepare_table` both
      run the same sequence: `requested_settings` → `table_name` →
      `table_options` → `requested_extra` → `usize::from(max_players)`. Add one
      struct, such as `RequestedSettings { name, options, max_players, extra }`,
      and one async fn that reads it from `TableSettings`. Delete
      `options_suggestion` (one caller; it only wraps `table_settings`). Why:
      This removes duplicated parsing and four 5–6-argument signatures. Impact:
      high.
- [x] **Make `split` reuse `remove_pregame_players`** — Files:
      `server/src/actors/pregame.rs`. Change: `split` repeats the work of
      `remove_pregame_players`: retain the players, pick a new owner if the
      owner left, set `owner`, remove the shadows, and post `new_owner_notice`.
      Make `remove_pregame_players` return the removed names and the new owner,
      or take the notice text as a parameter, so `split` can call it. Why: Two
      copies of the owner-handover rules. Impact: medium.
- [x] **One seat-reservation helper** — Files: `server/src/actors/pregame.rs`
      (`transfer`), `server/src/actors/replay.rs` (`finish_restart`). Change:
      Both collect the non-bot player IDs and call
      `request(&self.hub, |reply| HubCommand::ReserveSeats { users, from: self.table.id, reply }).await??`.
      Add
      `async fn reserve_seats(&self, players: &[Player]) -> CommandResult<SeatReservation>`.
      Why: Duplicated code. Impact: low.
- [x] **Remove the unused "move spectators" generality of a split** — Files:
      `server/src/actors/pregame.rs` (`split`, `transfer`),
      `server/src/actors/mod.rs` (`HubCommand::Spawn`, `Command::Reattend`),
      `server/src/actors/hub.rs` (`spawn_split`), `server/src/actors/table.rs`
      (`command`). Change: `transfer` has one caller, `split`, and it always
      builds `(session, false, None)`. Make `moving`/`attendees` a
      `Vec<Arc<Session>>`. Make `Command::Reattend` a unit variant, or send the
      existing `TableRequest::TableReattend` path, and drop its
      `spectate`/`shadow` fields. Why: The
      `(Arc<Session>, bool, Option<PlayerIndex>)` tuple and the fields of
      `Command::Reattend` carry values that are always the same. Impact: medium.
- [x] **One helper for a table name with a suffix** — Files:
      `server/src/actors/pregame.rs` (`split`), `server/src/actors/replay.rs`
      (`finish_restart`). Change: Both do
      `format!("{}{suffix}", truncate_to_max_chars(base, MAX_TABLE_NAME_LENGTH - suffix.len()))`.
      Put this in a `setup.rs` fn `name_with_suffix(base, suffix)`. Why: Two
      copies of one length rule. Impact: low.
- [x] **Remove `read_start_notice`** — Files: `server/src/actors/pregame.rs`,
      `server/src/actors/replay.rs`. Change: Its two callers can write
      `if let Some(n) = &notice { self.read_shown_notice(n); }`. Or give the
      start path an `Option`-taking variant of `read_shown_notice`, as
      `transitions` and `pause` already use `map_or_else`. Why: It is a
      three-line wrapper. Impact: low.

#### Table creation and replay import (`setup.rs`, `replay_helpers.rs`)

- [x] **Remove `Imported.custom_seed` and the override in `prepare_table`** —
      Files: `server/src/actors/replay_helpers.rs`,
      `server/src/actors/setup.rs`. Change: `Imported.custom_seed` is
      `(!seed.is_empty()).then(|| seed.into())`. That is the same value `parse`
      passes as `GameSetup.seed`. `Game` stores it as `game.seed`, and
      `Snapshot::new` copies it to `snapshot.seed`, which `replay_table` already
      puts into `extra.custom_seed`. Delete the field, the `custom_seed`
      variable, and the
      `if let Some(seed) = custom_seed { table.extra.custom_seed = seed }`
      override. Compute the seed `Option` once in `parse`. Why: Dead
      duplication. Every value written is the same as the value already there.
      Impact: medium.
- [x] **Split `prepare_table` into two functions** — Files:
      `server/src/actors/setup.rs`. Change: Split the 100-line `prepare_table`,
      which returns early from inside
      `let r = match creation { … Creation::Replay(r) => { … return Ok(..) } }`,
      into `prepare_replay` and `prepare_pregame`. Keep the shared
      `allocate_table` and the remove-on-error wrapper in `prepare_table`. Why:
      An early return from a `match` that is used as a `let` hides the control
      flow, and the two branches share nothing else. Impact: medium.
- [x] **One constructor for `ReplayState`** — Files:
      `server/src/actors/setup.rs` (`replay_table`), `server/src/model.rs`
      (`convert_to_replay`), `server/src/actors/tests.rs` (`review`),
      `server/src/store.rs` (test). Change: Add
      `ReplayState::new(leader, segment, spoiler_free)` with the other fields at
      their defaults. Why: The same 9-field literal is written four times.
      Impact: low.
- [x] **Rename `replay_helpers`** — Files:
      `server/src/actors/replay_helpers.rs`. Change: The module only parses an
      imported replay (`parse`, `snapshot`, `Imported`). Name it `import`, or
      move it next to `archive::replay`, which builds the other kind of replay
      snapshot. Why: "helpers" says nothing, and the code is not about actors.
      Impact: low.
- [x] **One count of note slots** — Files: `server/src/actors/play.rs` (`note`,
      `observer_notes`), `server/src/actors/replay_helpers.rs`,
      `server/src/model.rs` (`Snapshot::new`, `validate`),
      `server/src/archive.rs`. Change: Add `Game::note_slots()` (deck + stacks)
      and use it in all six places. Some places write
      `deck.len() + stacks.len()` and others `deck.len() + variant.suits.len()`.
      Why: One rule written six times, in two forms. Impact: low.

#### Game play (`play.rs`)

- [x] **One helper for the recipient of an attendee** — Files:
      `server/src/actors/play.rs` (`transitions`, `info`). Change: Both build
      `Recipient::Player { player_index }` from the seat, or else
      `Recipient::Spectator { shadowing_player_index: a.shadow.map(i32::from) }`.
      Add `fn recipient(&self, a: &Attendance) -> CommandResult<Recipient>`.
      Why: Duplicated rule about who sees which cards. Impact: medium.
- [x] **A `CompletionTiming` helper on `Snapshot`** — Files:
      `server/src/actors/play.rs` (`action`, `terminate`),
      `server/src/actors/table.rs` (`tick`). Change: Add
      `Snapshot::completion_timing()` that returns
      `CompletionTiming { player_times: self.clocks.clone(), duration: self.duration }`.
      Why: The same literal is in three places. Impact: low.
- [x] **Use `persist` in `terminate`** — Files: `server/src/actors/play.rs`.
      Change: Replace `self.persist_with(next, Commit::default()).await?` with
      `self.persist(next).await?`, then drop the `Commit` import. Why: `persist`
      is exactly that call. Impact: low.
- [x] **Use `table.seat_of` in place of
      `players.iter().position(|p| p.is(user))`** — Files:
      `server/src/actors/play.rs` (`transitions`, `info`, `pause_state`,
      `our_player_index`), `server/src/actors/replay.rs` (`leader`,
      `finish_restart`). Change: Use the existing `TableSnapshot::seat_of`, or
      add a `Snapshot::seat_of` for code that only has a `Snapshot`. Why: The
      same lookup is written six times. Impact: low.

#### Hub (`hub.rs`)

- [x] **One `Hub::new` for production and tests** — Files:
      `server/src/actors/hub.rs` (`recover`), `server/src/actors/tests.rs`.
      Change: Add
      `Hub::new(store, tasks, info, integrations, capacity) -> (Self, Sender)`
      and use it in `recover`. The three test fixtures copy the 12-field
      `Hub { … }` literal by hand. Also add a test helper that inserts a table
      `Entry` with a dummy `TableHandle`, which is copied 3 times. Why: Four
      copies of the hub's fields. Each new field must be added in four places.
      Impact: medium.
- [x] **One "remove a table and tell the lobby" helper** — Files:
      `server/src/actors/hub.rs` (`table_failed`, the Retire arm,
      `publish_table`, `route`). Change: Add `fn remove_table(&mut self, id)`
      that removes the entry and broadcasts `TABLE_REMOVED` if it was visible,
      plus a `table_removed(id) -> Frame` builder for the two other sends. Why:
      The `TABLE_REMOVED`/`TableRef` frame is built four times, and the
      remove-and-broadcast sequence is copied twice. Impact: low.
- [x] **One "user removed" broadcast** — Files: `server/src/actors/hub.rs`
      (`disconnect`, `logout`). Change: Both remove the presence and broadcast
      `USER_REMOVED`. Put this in one helper. Why: Duplicate. Impact: low.
- [x] **A predicate for "plays at this table"** — Files:
      `server/src/actors/hub.rs` (`playing_elsewhere`, `register` ×2),
      `server/src/actors/mod.rs`. Change: Add
      `TableView::seats(&self, user) -> bool`
      (`!self.replay && self.players.contains(&user)`). Why: The same condition
      appears three times. Impact: low.
- [x] **Fold `install` into its caller, and use `add_table` in `recover`** —
      Files: `server/src/actors/hub.rs`. Change: `install` has one caller and
      only sets `chat_read` between `new_actor` and `add_table`. `recover`
      copies `add_table`'s `Entry` insert by hand, with `published: true`. Let
      `add_table` take `published`, and remove `install`. Why: Less indirection,
      and the table-listing code is in one place. Impact: low.
- [x] **Shared check for a pending reservation** — Files:
      `server/src/actors/hub.rs` (`reserve`, `reserve_bot_table`). Change: Both
      start with the same "Another playing-table request is already pending."
      check. Move it into `insert_reservation`, or into a shared guard. Why:
      Duplicated rule and message. Impact: low.
- [x] **Make a status without a table unrepresentable** — Files:
      `server/src/actors/mod.rs` (`Status`, `Presence`, `Effects.statuses`),
      `server/src/actors/hub.rs` (`activity`, `publish_table`, `table_failed`),
      `server/src/actors/table.rs`. Change: `Presence` keeps `status: Status`
      and `table: Option<TableId>` apart, and `Effects.statuses` is
      `(Session, Status, Option<TableId>)`. That allows `(Playing, None)` and
      `(Lobby, Some(_))`, which `activity()` silently maps to Lobby. Give the
      table-bound variants their `TableId` (`Pregame(TableId)`, …, `Lobby`), and
      derive `table()` from the status. Why: This removes an invalid state and
      the `(_, None) => Lobby` fallback. Impact: medium.

#### Replays (`replay.rs`)

- [x] **Remove the second `game_id` check in `tag`** — Files:
      `server/src/actors/replay.rs`. Change: In a replay, `tag` already unwraps
      `s.game_id` with "JSON replays do not have a database game to tag.". Later
      it unwraps it again with "JSON replays cannot be tagged in the database.".
      Keep the first value and use it for `PendingTag`. Also normalize the tag
      once in `tag_message`: both `TagChange` arms call `normalize_tag` the same
      way. Why: The second check can never fail. Impact: low.
- [x] **Merge `start_restart` and `prepare_restart`** — Files:
      `server/src/actors/replay.rs`. Change: `start_restart` only wraps
      `prepare_restart` in `Option` behind an `is_replay` check. Make it one fn.
      Why: Needless indirection. Impact: low.
- [x] **Simplify the leader target in `leader`** — Files:
      `server/src/actors/replay.rs`. Change: Build the `UserRef` directly in
      both lookup branches, not a `(UserId, String)` tuple read later as
      `target.0`/`target.1`. Why: Easier to read, and one allocation and
      conversion less. Impact: low.

#### Tests (`tests.rs`, `protocol_tests.rs`)

- [x] **A `Harness` runner for the setup and close boilerplate** — Files:
      `server/src/actors/protocol_tests.rs`. Change: 72 tests repeat
      `let Some(mut h) = Harness::new(..).await? else { return Ok(()) }; let outcome = async { … }.await; h.close().await?; outcome`.
      Add `Harness::run(names, async |h| { … })` (async closures are stable).
      Why: This removes about 350 lines of copied scaffolding. Impact: medium.
- [x] **Harness shortcuts for common requests** — Files:
      `server/src/actors/protocol_tests.rs`. Change: Add `h.join(index, id)`
      (about 50 copies of `h.send(i, "tableJoin", json!({"tableId":id}))`). Use
      `super::request` in `register`, `barrier`, `change_block`, and `stop_hub`
      in place of their hand-written `oneshot` + `send` + `await`. Why: Shorter
      tests that use the helper the production code already has. Impact: low.
- [x] **One frame-filter helper, and fix a misplaced doc comment** — Files:
      `server/src/actors/protocol_tests.rs`. Change: Replace `chat_messages`,
      `variant_choices`, `suggestions`, and the inline
      `.filter(|(name, _)| name == "…")` loops with one
      `events(frames, name) -> Vec<Value>`. The doc comment "The settings of
      each `tableSettingsSuggestion`" sits on `variant_choices`; it belongs on
      `suggestions`. Also merge `mark_complete` into `mark_complete_except`,
      because callers can pass `&["Rainbow"]` or `&[]`. Why: Duplicate helpers
      and a wrong comment. Impact: low.
- [x] **One lock-wait helper** — Files: `server/src/actors/protocol_tests.rs`
      (`wait_locks`, plus two inline `pg_stat_activity` polls in
      `pending_join_claim_survives_…` and `games_archive_chat_and_…`). Change:
      Make `wait_locks` take the query pattern, and use it for all three. Why:
      Three copies of the same timeout-and-poll loop. Impact: low.
- [x] **Consistent test session construction** — Files:
      `server/src/actors/protocol_tests.rs` (`start_hub`). Change: `start_hub`
      makes sessions with `Session::new`. `replace` and `Harness::new` use
      `test_session`, which sets bot flags by name. Use `test_session`
      everywhere. Why: Today a bot account loses its bot flag after a hub
      restart in tests. Impact: low.
- [x] **A `fixture_store` closer** — Files: `server/src/actors/tests.rs`.
      Change: 21 tests end with `store.close().await?; db.close().await;`.
      Return a guard, or a `run` helper like the harness one. Why: Repeated
      teardown that is easy to forget. Impact: low.

### Server: core, accounts, HTTP, lobby, integrations, and `install/`

#### Release and deployment (install/, release.rs, restart.rs)

- [x] **Remove the unused "release store" run mode** — Files:
      `install/release.py`, `install/deploy.py`,
      `install/initial-production-setup.sh`, `server/src/release.rs`,
      `server/src/server.rs`. Change: Production runs from the source layout,
      and `deploy.py running_server` refuses a root that has `release.json`. The
      store is used only as a temporary staging folder. Delete
      `release::enter`'s `.lifecycle.lock` lock and its `../../current` check
      (no script creates `current`). Delete `Mode::Run`/`Mode::Inspect` and
      `RUNTIME_FILES`. In `release.py`, delete `RUNTIME_LINKS` and its symlinks,
      `.hanabi-releases`, `deployment_root`, `locked`, `init_root`, and the
      `shared/` folder setup. Keep only "extract the archive to a temp dir, then
      `verify`". Make `deploy.py stage_upload`, `prepare` (the
      `.env`/letsencrypt relinking) and the setup script call that one function.
      Why: There is a whole activation layout with locks and symlinks, and no
      production path uses it. Impact: high. `RUNTIME_LINKS` keeps `.env` and
      `letsencrypt`, which the deployment links.
- [x] **Stop shipping and publishing data files that are compiled into the
      binary** — Files: `install/build-release.sh`, `install/release.py`,
      `install/deploy.py`. Change: `chatReplyCommands.json`, `colors.json` and
      `suits.json` are compiled in with `include_str!` (`lobby/chat.rs`,
      `engine/src/catalog.rs`). Remove the `packages/game/src/json` and
      `packages/data/src/json` copies from `build-release.sh`. Remove the
      `chatReplyCommands.json` requirement from `release.py verify`. Remove the
      prefixes `"misc/"`, `"server/src/views/"` (that folder no longer exists),
      `"packages/game/src/json/"` and `"packages/data/src/json/"` from
      `deploy.py runtime_files`. Why: These are dead files and stale paths in
      every release and deployment. Impact: medium.
- [x] **Share the deploy and rollback flow in deploy.py** — Files:
      `install/deploy.py`. Change: `deploy` and `rollback` repeat the same
      steps: the lock plus `mkdtemp`, the journal `phase()`/`save()` closures,
      the "request_start or `/gracefulRestart`, then `await_restart`" block, the
      error epilogue, and the `.env`/letsencrypt symlink setup for
      `--check-startup` (also in `prepare`). Move each into a helper. Why: The
      two paths have already drifted. For example, `rollback` has no `save()`
      before staging. Impact: medium.
- [x] **Name the revision and checksum patterns once** — Files:
      `install/release.py`, `install/deploy.py`, `server/src/release.rs`,
      `server/src/restart.rs`, `server/src/git.rs`. Change: In Python,
      `[a-f0-9]{40}`/`{64}` is written about 9 times. Define
      `REVISION_PATTERN`/`SHA256_PATTERN` in `release.py` and import them in
      `deploy.py`. In Rust, the "40 hex chars" check is repeated in
      `validate_assets`, `stamped_commit`, `checkout_commit` and release
      `verify`. Add `git::is_revision`. Why: These are constants named once.
      Impact: medium.
- [x] **Name the release path literals** — Files: `server/src/release.rs`,
      `server/src/restart.rs`, `install/deploy.py`. Change: Add constants for
      `"public/js/bundles/version.txt"` (3 times in release.rs, plus restart.rs,
      plus `release.py verify`, which does not use `deploy.py`'s `VERSION_FILE`)
      and `"release.json"` (3 times). Why: These are constants named once.
      Impact: low.
- [x] **Small cleanups in release.rs** — Files: `server/src/release.rs`. Change:
      Replace the manual read loop in `hash_file` with `io::copy` into `Sha256`.
      Drop the `matches!(mode, Mode::Run)` check after the early return for
      `Inspect`, because it is always true there. Why: Less code. Impact: low.

#### Core storage and SQL (store.rs, archive.rs, database.rs, stats.rs, achievements.rs, migrations.rs)

- [x] **Batch the per-user statements in count_game, delete_games and stats
      refresh** — Files: `server/src/archive.rs`, `server/src/database.rs`,
      `server/src/stats.rs`. Change: `archive::count_game` runs one UPDATE per
      player. Use one `UPDATE ... WHERE id = ANY($1)`, in id order.
      `database::delete_games` runs `SELECT ... FOR UPDATE` one user at a time.
      Use one `SELECT id FROM users WHERE id = ANY($1) ORDER BY id FOR UPDATE`.
      `stats::refresh` runs one INSERT per user. Use one `UNNEST` insert ordered
      by user_id. Also, `count_game` computes its value before its early return.
      Why: These are N+1 round trips inside transactions that hold locks.
      Impact: medium.
- [x] **Remove the dead `closing` token in Store** — Files:
      `server/src/store.rs`. Change: Code only ever cancels `closing`. Nothing
      awaits it or checks it. Delete the field. Also merge the duplicate field
      setup in `Store::fixture` and `Store::connect`. Why: Dead state. Impact:
      low.
- [x] **Let Control hold a Store** — Files: `server/src/operations.rs`,
      `server/src/server.rs`, `server/src/operations_tests.rs`,
      `server/src/store.rs`. Change: `Control.runtime: Option<Runtime>` and the
      separate `pool` exist only so that tests can skip the Store. Production
      always passes `Some` (server.rs:225). Make Control take a `Store`. Drop
      `pool`, the test-only metrics branch, and the `Option` on
      `PoolReport.active`/`idle_transaction`. Why: This removes a test-only
      branch from production code. Impact: medium.
- [x] **One helper for statement-timeout connection options** — Files:
      `server/src/store.rs`, `server/src/migrations.rs`. Change: The
      `PgConnectOptions` with `statement_timeout` are built in 4 places
      (`store::pool`, `lobby_reads`, `check_live_tables`,
      `migrations::connect`). Add one helper. Also, the tests in migrations.rs
      copy the settings of `migrator()`. Make them call it. Why: Duplication.
      Impact: low.
- [x] **Read game tags in one place** — Files: `server/src/archive.rs`,
      `server/src/store.rs`. Change: The game_tags read query is repeated in
      `archive::tags`, `store::apply_tag` and `archive::load`. Call
      `archive::tags` from the others. Why: Duplication. Impact: low.
- [x] **One table for end conditions** — Files: `server/src/archive.rs`. Change:
      `end_condition_to_db` (returns i16) and `end_condition_from_db` (takes
      i32) are two hand-written tables. Use one const array and one integer
      type. Merge the two `impl GameRecord` blocks, and make the free fn
      `options(row)` a method. Why: Two tables that must stay in sync. Impact:
      low.
- [x] **Bind chat source and restriction names instead of literals** — Files:
      `server/src/lobby/chat.rs`, `server/src/integrations/discord.rs`,
      `server/src/operations.rs`, `server/src/accounts/mod.rs`. Change: Queries
      look up `chat_sources`/`ip_restriction_types` by literals such as
      `'server'`, `'discord'` and `'ban'` (for example, `lobby::server_chat`).
      Bind `ChatSource::name()`/`Restriction::name()`, as `lobby_chat` already
      does. Why: Constants named once. Impact: low.
- [ ] **Measure, then drop the second achievements implementation** — Files:
      `server/src/achievements.rs`. Change: Win and streak achievements are
      computed twice: in SQL (`all_wins`/`all_streaks`, about 110 lines) for the
      sync, and in Rust (`records_of`) for profiles. A test checks that the two
      agree. Time a sync that uses `counted_games` plus `records_of` for all
      users. If it is fast enough, delete the SQL version and that test. Why:
      Two implementations of one rule. Impact: medium. Not done: there is no
      realistic local data to measure with.
- [x] **One plural helper** — Files: `server/src/achievements.rs`,
      `server/src/store.rs`, `server/src/migrations.rs`,
      `server/src/accounts/rate_limit.rs`, `server/src/lifecycle.rs`. Change:
      `if n == 1 {"x"} else {"xs"}` appears at achievements.rs:1313,
      store.rs:124/125/341, migrations.rs:176/331, rate_limit.rs:38, and in
      lifecycle.rs's `unit` closure. Add one `plural(n, word)` helper. Why:
      Duplication. Impact: low.
- [x] **Consistent error logging and no unreachable tail** — Files:
      `server/src/store.rs`. Change: `refresh_background` logs with `{e}`, but
      `credit_review_background` logs with `{e:#}`. Use
      `Report::from_error(...).log()` in both. Restructure `next_seed` so that
      it does not end with `unreachable!()`. Why: These go through the error
      reporting of errors.rs. Impact: low.
- [x] **Derive serde on GameLog** — Files: `server/src/game.rs`. Change:
      `StoredGameRef` and `StoredGame` copy the fields of `GameLog`. Derive
      Serialize/Deserialize on `GameLog` and delete both. `Game` has both
      `Deref<Target = EngineState>` and `state()`. Keep one. Why: Duplicate
      types. Impact: low.
- [x] **Narrow checkpoint visibility** — Files: `server/src/checkpoint.rs`.
      Change: `digest` and `PartDigest` are `pub` but only used inside the
      module. Make them private. Why: Unused exports. Impact: low.
- [x] **Variant collision handling duplicated** — Files:
      `server/src/variants.rs`. Change: `add_variants` and `record_variant`
      repeat the name-collision handling. `add_variant` repeats its
      `record_variant(Some(variant))` block twice. Share one helper. Why:
      Duplication. Impact: low. Partly done: startup renames a colliding variant
      and creation refuses it, on purpose, so that part stays apart.
- [x] **Share the test-only advisory-lock query** — Files:
      `server/src/state.rs`, `server/src/migrations.rs`. Change: The `pg_locks`
      query in a state.rs test copies `migrations::live_tables_owned`. Call that
      function instead. Also replace `OwnershipGuard` with
      `tokio_util::sync::DropGuard`, and drop the `Result` of
      `Ownership::close`, which is always Ok. Why: Duplication. Impact: low.

#### Schema (install/database_schema.sql) Partly done: `OwnershipGuard` became a `DropGuard`. The queries stay apart, because one ends backends and the other only checks a lock.

- [x] **Remove the stale lobby_chat seed row** — Files:
      `install/database_schema.sql`. Change: The seed row in `lobby_chat` says
      it is there to "verify that we have successfully connected". No code
      checks for it. Remove it, and add a migration that deletes it. Why: Schema
      data that nothing uses. Impact: low.

#### Configuration, server startup and errors (config.rs, server.rs, errors.rs, lifecycle.rs, operations.rs)

- [x] **Parse integration settings into typed configs once** — Files:
      `server/src/config.rs`, `server/src/integrations/discord.rs`,
      `server/src/integrations/github.rs`. Change: `Config.integrations` is a
      `HashMap<String, String>`, and `discord::Configuration::read` and
      `github::App::read` each parse it again. Parse into
      `Option<DiscordConfig>`/`Option<GitHubConfig>` in `Config::from_values`.
      Why: String-typed config that is parsed in many places. Impact: medium.
- [x] **Map lifecycle refusals to faults in one place** — Files:
      `server/src/lifecycle.rs`, `server/src/web/dispatch.rs`,
      `server/src/web/socket.rs`, `server/src/operations.rs`. Change: `dispatch`
      maps `Refusal::{Unavailable, NotAccepting}` to `Fault`s by hand.
      `socket::admit` writes its own descriptions for the same two states.
      `socket::connection` turns the refusal into a bare
      `anyhow!("Server unavailable: {refusal:?}")`. The GracefulRestart handler
      repeats "The server is not ready for lifecycle operations." and "The
      server is already draining." twice each. Add
      `impl From<Refusal> for Fault` (and typed refusals from `request_stop`).
      Use it in all of these places. Why: Duplicate messages, and one path skips
      errors.rs. Impact: medium.
- [x] **Split Report::from_error** — Files: `server/src/errors.rs`. Change:
      Split the one long if-chain into one classifier for each source (sqlx,
      Discord, password hashing, io), each returning `Option<Report>`. Why: The
      function is long and hard to extend. Impact: low.
- [x] **Look up the target user once in operations** — Files:
      `server/src/operations.rs`. Change: `delete_user`, `restrict` and
      `RenameUser` each repeat "require username, look up by
      normalized_username, else unknown_user". Use one helper (or
      `accounts::user_id`). Move the `Operation` enum below the `use` lines.
      Why: Duplication. Impact: low.
- [x] **Remove duplicate lifecycle state** — Files: `server/src/operations.rs`,
      `server/src/lifecycle.rs`, `server/src/server_info.rs`. Change:
      `Control.started`/`monotonic_started` copy
      `ServerInfo.came_online`/`started`. Inline the thin `graceful_stop`
      wrapper. `storage_healthy` repeats part of `Lifecycle::healthy`. Why:
      Duplicate state. Impact: low.
- [x] **One scheme helper and one start message** — Files:
      `server/src/server.rs`, `server/src/server_info.rs`, `server/src/web.rs`,
      `server/src/integrations/discord.rs`, `server/src/tls.rs`. Change: The
      `"https"`/`"http"` choice from `use_tls` is in server.rs, server_info.rs
      and twice in `web::origin_allowed`. `origin_allowed` also checks for a
      clean URL twice. Add one helper. Name "The server has successfully started
      at" once (it is in server.rs and discord.rs). In tls.rs, derive
      `"hanab.live"` from `WWW_HOST`. Why: Constants named once. Impact: low.

#### Accounts (accounts/)

- [x] **Carry IP addresses as IpAddr, not String** — Files:
      `server/src/transport.rs`, `server/src/accounts/mod.rs`,
      `server/src/accounts/crypto.rs`, `server/src/accounts/rate_limit.rs`,
      `server/src/web/socket.rs`, `server/src/public_http/mod.rs`,
      `server/src/operations.rs`. Change: Callers format
      `address.ip().to_string()` 9 times. `Identity.ip` is a String.
      `rate_limit::ip_key` parses the string back to `IpAddr`, and SQL casts
      `$1::text::inet` 5 times. Keep `IpAddr` throughout. Enable sqlx's
      `ipnet`/`ipnetwork` feature, or format only at the SQL bind. Why: A round
      trip through text, and an invalid IP can be represented. Impact: medium.
- [x] **Pass PublicConfig to accounts instead of AccountConfig** — Files:
      `server/src/web.rs`, `server/src/accounts/mod.rs`. Change: `AccountConfig`
      (secret, domain, use_tls, version, is_dev) copies `PublicConfig` and
      converts `Arc<str>` to String. Use `PublicConfig`. Why: A duplicate type.
      Impact: medium.
- [x] **Return Result from account handlers** — Files:
      `server/src/accounts/mod.rs`. Change: Handlers return `Response` and use
      many `match ... { return HttpError::refused(...).json() }` blocks. "You
      must be logged in." appears 3 times in `identity_token`. Make inner
      functions return `Result<Response, HttpError>` and use `?`. Share the
      Retry-After insertion (3 copies) and the SEE_OTHER + no-store redirect
      (logout, test_login). Why: Boilerplate. Impact: medium. Partly done: the
      shared helpers are in, but the handlers still return `Response`, because
      Retry-After depends on the error type.
- [x] **Share the new-name checks of create_account and rename** — Files:
      `server/src/accounts/mod.rs`. Change: Both run normalize, the empty check,
      the lookalike key, and `similar_username` under the NewAccount lock. Put
      these in one function. Why: Duplicated validation that can drift. Impact:
      medium.
- [x] **Parse the Cookie header once** — Files: `server/src/accounts/mod.rs`,
      `server/src/cookie.rs`. Change: `session()` and `known_device()` each
      parse the Cookie header. Session and device cookies repeat the size check,
      the `rsplit`, the MAC check, and sign-and-format. Add `sign`/`verify`
      helpers in cookie.rs and one cookie lookup. Why: Duplicated security code.
      Impact: medium.
- [x] **One helper for counters behind a Mutex** — Files:
      `server/src/accounts/lockout.rs`, `server/src/accounts/rate_limit.rs`,
      `server/src/lobby/chat.rs`, `server/src/web/client_errors.rs`. Change:
      `Mutex<Counter>` with
      `.lock().unwrap_or_else(PoisonError::into_inner).charge(...)` is repeated,
      and so is the `Default` that wraps `Counter::new(LIMIT, WINDOW)`
      (`LobbyChatLimit`, `ClientErrorLimit`). Add one `SharedCounter::charge`.
      Why: Duplication. Impact: low.

#### Lobby (lobby/)

- [x] **Treat friends like links and blocks** — Files:
      `server/src/lobby/relationships.rs`, `server/src/lobby/tests.rs`. Change:
      `change_friend` locks the user row `FOR UPDATE`, checks `EXISTS`, then
      inserts or deletes. Links and blocks use `ON CONFLICT DO NOTHING` and
      `rows_affected()`, and the primary key makes that safe under concurrency
      too. Use the same pattern for friends, and one add/remove function for the
      three tables. Also, `friends`, `blocked` and `linked_list` repeat the
      "usernames joined from a relation, ordered by LOWER" query. Why: Three
      copies of one operation, and a lock that is not needed. Impact: medium.
- [x] **One insert for lobby chat** — Files: `server/src/lobby/chat.rs`. Change:
      `lobby_chat` and `server_chat` each insert into `lobby_chat` and build the
      `ChatMessage`/`Outgoing` broadcast. `server_chat` uses the literal
      `'server'`. Make `server_chat` the one insert function, with a source
      parameter, and call it from `lobby_chat`. Why: Duplication. Impact: low.
- [x] **Move the TagSearch query out of dispatch** — Files:
      `server/src/lobby/mod.rs`. Change: Move the inline SQL of the TagSearch
      arm in `dispatch` to its own function, like the other commands. Why:
      Consistency with the sibling arms. Impact: low.

#### Public HTTP (public_http/)

- [x] **One helper for required path parameters** — Files:
      `server/src/public_http/mod.rs`, `server/src/public_http/pages.rs`,
      `server/src/public_http/data.rs`. Change: "You must specify a seed."
      appears 3 times and "You must specify a tag." twice, each with
      `params.get(..).filter(|s| !s.is_empty())`. `pages::page` also normalizes
      the tag again, as `data::selection` does. Add
      `required(params, name, message)`. Why: Duplication. Impact: low.
- [x] **Build the game-list page table with one helper** — Files:
      `server/src/public_http/pages.rs`. Change:
      `PublicPageTable::Games { ... }` is written 4 times, mostly with empty
      `frequencies`, `players` and `statistics`. Add
      `games_table(list, api_path)` and set only what differs. Why: Duplication.
      Impact: low.
- [x] **Share route building for player paths** — Files:
      `server/src/public_http/mod.rs`. Change: The
      `/history/{player1}/.../{playerN}` loop is written twice, once for pages
      and once for the API. Add a helper that returns the paths. Why:
      Duplication. Impact: low.
- [x] **Remove the catalog wrapper and a redundant sort** — Files:
      `server/src/public_http/catalog.rs`, `server/src/public_http/pages.rs`,
      `server/src/public_http/replay.rs`. Change: `catalog::variant(i64)`
      converts back to u32, and both callers widen an i32 first. Call
      `hanabi_engine::get_variant_by_id` directly. `catalog::list` sorts
      `every_variant()` again, which is already sorted by id. Why: Needless
      indirection. Impact: low.
- [x] **Fix the misplaced doc comment** — Files:
      `server/src/public_http/mod.rs`. Change: "The export of a saved game. It
      is JSON, and so are its errors." is on `engine_page`. Move it to
      `export_handler`, and give `engine_page` its own line. Why: A stale
      comment. Impact: low.
- [x] **Split the long public routes test** — Files:
      `server/src/public_http/tests.rs`. Change:
      `public_database_routes_filters_privacy_exports_and_html` is about 540
      lines. Split it by concern (filters, sort, privacy, export, HTML), with a
      shared setup function. Why: Failures are hard to find. Impact: low.

#### WebSocket and dispatch (web/)

- [x] **One helper to send an error and close the socket** — Files:
      `server/src/web/socket.rs`. Change: "send an `ERROR` frame within
      `ERROR_SEND_TIMEOUT`, then close" is written 3 times: the version check in
      `websocket`, `refuse_session`, and the bootstrap failure in `connection`.
      The
      `Report::known(OPENING_CONNECTION, ..., SERVICE_UNAVAILABLE).response(true)`
      pattern repeats in `admit`. Add helpers. Why: Duplication. Impact: low.
- [x] **Trim Bootstrap and Admission** — Files: `server/src/web/socket.rs`,
      `server/src/web/integration_tests.rs`. Change:
      `Bootstrap.name`/`normalized_name`/`bot` only copy `Account`.
      `Bootstrap.initial` is always one `LobbyStatus::Loading` frame.
      `Admission.id` repeats `account.id`. Keep the `Account`, return only
      `welcome` and `blocks`, and build the Loading frame at registration. Why:
      Pass-through fields. Impact: low.
- [x] **Compute the route once per request** — Files:
      `server/src/web/dispatch.rs`. Change: `answer` calls
      `routing::route(&message)` twice, and `dispatch` calls it a third time.
      Compute it once and pass it in. Why: Repeated work. Impact: low.
- [x] **Simplify protocol::parse** — Files: `server/src/web/protocol.rs`.
      Change: `parse` makes a placeholder `Err("Unreadable request")`, then
      fills the fields through `&mut` out-parameters. Let `read` build and
      return the `Request`. Why: A clearer data flow. Impact: low.
- [ ] **Remove the duplicate integration-started flag** — Files:
      `server/src/web.rs`. Change: The `integration_started` AtomicBool repeats
      the guard that `OnceLock::set` already gives. Why: Duplicate state.
      Impact: low.

#### Integrations (integrations/) Not done: the flag is the only guard against a second start of the Discord bridge.

- [x] **Use LockSpace for the Discord message locks** — Files:
      `server/src/integrations/discord.rs`. Change: `insert_message`,
      `delete_message` and `link_copy` each repeat begin, a raw
      `pg_advisory_xact_lock($1)` on a bigint, and commit. Use the `LockSpace`
      convention and one transaction helper. Remove the `Bridge.pool` field,
      which copies `server.pool`. Build the `CHAT_DELETED` broadcast and the
      `Fault::new(DiscordConfiguration, ...)` once each. Why: It bypasses the
      lock-namespace convention, and it repeats code. Impact: medium.
- [x] **Replace the graceful_stop bool with the stop reason** — Files:
      `server/src/integrations/mod.rs`, `server/src/integrations/discord.rs`.
      Change: A bool `graceful_stop` passes from
      `announce_restart`/`announce_stop` through `announce_shutdown` to the
      bridge, and the bridge's two format strings repeat each other. Pass one
      enum (or `StopReason`) and format one message. Why: A boolean parameter
      and duplicated text. Impact: low.
- [x] **Share the bounded-queue reporting in Alerts and Issues** — Files:
      `server/src/integrations/alerts.rs`, `server/src/integrations/github.rs`.
      Change: Both `try_send` to a bounded queue and warn with the diagnostic ID
      when it is full. Callers repeat
      `Report::from_error(...).log(); alerts.report(&report)`. Add one helper
      for each pattern. Set `Accept: application/vnd.github+json` as a default
      header on the client, instead of on 4 requests. Why: Duplication. Impact:
      low.

#### Templates

- [x] **Name the Vite origin once** — Files: `server/templates/vite-dev.html`,
      `server/templates/main.html`, `server/templates/public-page-scripts.html`,
      `server/src/public_http/security.rs`, `server/src/public_http/pages.rs`.
      Change: `http://localhost:5173` is written 4 times in the templates and
      again as `VITE_DEV_ORIGIN`. Pass `VITE_DEV_ORIGIN` to `render` as a value.
      Why: Constants named once. Impact: low.

#### Tests

- [x] **TestDb helpers for users and games** — Files:
      `server/src/accounts/test_support.rs`, `server/src/store.rs`,
      `server/src/achievements.rs`, `server/src/public_http/tests.rs`,
      `server/src/lobby/tests.rs`, `server/src/archive_tests.rs`,
      `server/src/web/integration_tests.rs`. Change: Tests insert users with raw
      SQL in many places (store.rs:1051/1367, achievements.rs:1482/1577, and
      public_http/tests.rs at 412, 910, 1067, 1251, 1300 and 1355). Games are
      inserted by hand about 21 times (`INSERT INTO games(` in 6 test files,
      plus `lobby/tests.rs game()` and `archive_tests accepts_game`). Add
      `TestDb::users(&[..])` and `TestDb::game(...)` builders. Why: Copied test
      setup. Impact: medium. Partly done: `TestDb::users` is in. A game builder
      would not shorten the varied game inserts.
- [x] **One HTTP request helper for tests** — Files:
      `server/src/accounts/test_support.rs`, `server/src/accounts/tests.rs`,
      `server/src/public_http/tests.rs`, `server/src/operations_tests.rs`.
      Change: Each file has its own `request()`/`response()` (ConnectInfo, then
      the body to a String). Keep one shared helper. Why: Copied helpers.
      Impact: low.
- [x] **A test Identity constructor** — Files: `server/src/transport.rs`,
      `server/src/lobby/tests.rs`, `server/src/lifecycle_tests.rs`. Change: Test
      `Identity` values with `ip: "127.0.0.1"` are built by hand in
      `Session::new`, `lobby/tests.rs caller()`, `lifecycle_tests.rs` and
      `actors/protocol_tests.rs`. Add a `#[cfg(test)] Identity::test(id, name)`.
      Why: Copied test code. Impact: low.
- [x] **Share the Discord test setup** — Files:
      `server/src/integrations/discord_tests.rs`. Change: Four tests repeat
      `Fixture::start`, then `MockDiscord::serve`, then `Bridge::start`, then
      `event(Resumed)`. The channel IDs
      `"555555555555555555"`/`"666666666666666666"` are literals that repeat
      `configuration()`. The "posted messages of a channel" closure is written
      twice. Add one setup helper, constants, and one closure. Why: Copied test
      code. Impact: low.
- [x] **Move checkpoint tests and drop a legacy test** — Files:
      `server/src/store.rs`, `server/src/checkpoint.rs`. Change: Move the
      encode/decode tests (`checkpoints_round_trip...`,
      `saves_write_only_new_entries...`) to checkpoint.rs. Delete the test that
      a legacy "head holds game start" is rejected. Under the rule against
      backwards compatibility, no such format exists. Why: Tests should sit next
      to their code, and the format is gone. Impact: low.
- [x] **Share the test server shutdown** — Files:
      `server/src/web/test_support.rs`, `server/src/server.rs`. Change:
      `Fixture::close` copies the drain and shutdown sequence of server.rs. Call
      a shared function. Why: The test path can drift from production. Impact:
      low.

### Protocol, engine, and game library (`server/protocol`, `server/engine`, `packages/game`, `packages/data`)

#### server/protocol

- [x] **Export the hand-size limits to TS** — Files:
      `server/protocol/src/lib.rs`, `packages/game/src/rules/hand.ts`. Change:
      Add `@game` to the `MAX_HAND_SIZE` and `MAX_NORMAL_HAND_SIZE` constants so
      that they are generated into `generated/protocol.ts`. Then make `hand.ts`
      use them in place of its own `MAX_CARDS_PER_HAND`, its 5/4 table in
      `getCardsPerHandNatural`, and `MIN_CARDS_DEALT` (which repeats the
      `fewest_dealt` rule of `check_rules`). Why: The same limits are written in
      both Rust and TS, and AGENTS.md asks for shared values to live in
      `server/protocol`. Impact: medium.
- [x] **One source for the default card ranks** — Files:
      `server/protocol/src/lib.rs`, `server/protocol/src/bin/generate.rs`.
      Change: Make the generator's `default_card_ranks` call `ranks()` (or the
      reverse) instead of building the `MIN_RANK..=MAX_RANK` range a second
      time. Why: The range is written twice. Impact: low.
- [x] **Derive `MAX_CLUE_COLORS`** — Files: `server/protocol/src/lib.rs`.
      Change: Compute the value from the colors that the catalog has, or check
      it against them in a test, instead of the literal 10 with the comment
      "every color of colors.json". Why: The value goes out of date when
      `colors.json` changes. Impact: low.
- [x] **Share the recipe word check** — Files: `server/protocol/src/recipe.rs`,
      `server/engine/src/catalog.rs`. Change: Make `is_word` in `recipe.rs`
      `pub`, and use it in `RecipeSuits::new`. Also export the list of reserved
      rank codes once, and stop listing them again in the engine. Why: The same
      validation is written twice. Impact: low.
- [x] **Single `is_false` skip helper** — Files: `server/protocol/src/http.rs`.
      Change: Use the crate's `is_false` on `TextPart` in place of
      `std::ops::Not::not`. Why: It is the only field that skips a `false` value
      another way. Impact: low.
- [x] **Do not emit the game-library schemas twice** — Files:
      `server/protocol/src/bin/generate.rs`. Change: In `game_library()`, use
      the output of `game_library_schemas` directly. Remove the second module,
      whose exported set is the same as all the schemas. Why: It is redundant
      generator code. Impact: low.
- [x] **Fold the `From<…> for i32` impls into the macro** — Files:
      `server/protocol/src/integers.rs`. Change: Make the
      `list_indexes`/`wire_integer!` macro produce the `From<CardRank>` and
      `From<ClueRank>` for `i32` conversions, and delete the hand-written impls.
      Why: They repeat code that the macro already generates for sibling types.
      Impact: low.

#### server/engine — catalog, recipe, naming

- [x] **One helper for the default clue colors of a suit** — Files:
      `server/engine/src/catalog.rs`, `server/engine/src/naming.rs`. Change:
      Move the rule "a suit is touched by its own color unless it is all-colors,
      no-colors, or prism" into one function. Call it from `suit()`,
      `dark_suit()`, and `suit_clue_colors`. Why: The rule is written three
      times in Rust, and twice more in TS (`getSuitClueColors` and the
      `takesOwnColor` part of `getDarkSuitJson` in
      `packages/game/src/suitsInit.ts`). Impact: medium.
- [x] **Store the variant flags as a set of `RecipeFlag`** — Files:
      `server/engine/src/catalog.rs`, `server/engine/src/recipe.rs`,
      `server/engine/src/equivalence.rs`. Change: Replace the boolean fields
      that repeat each `RecipeFlag` with one `RecipeFlags` bitset or
      `BTreeSet<RecipeFlag>`. These are about 18 fields in `Variant` and
      `variant()`, the `has(RecipeFlag::X)` calls in `catalog_entry`, about 10
      flags in `Behavior`, and about 16 in `Rules`. Read the set with `has()`.
      Why: The engine has four copies of the flag list, and the "Variant order"
      section of AGENTS.md makes each of them a place to update for every new
      rule. Note that `examples/catalog.rs` serializes `Variant` to compare it.
      Impact: high.
- [x] **Handle a poisoned registry lock the same way everywhere** — Files:
      `server/engine/src/catalog.rs`. Change: Make `every_variant` return the
      `Result` that `read_registry` gives, not an empty list. Make `add_variant`
      use the shared poisoned-lock error, not a second copy of it. Why: A
      poisoned lock fails silently in one place only. Impact: low.
- [x] **Remove the dead parameter of `clue_ranks_without`** — Files:
      `server/engine/src/recipe.rs`. Change: Every caller passes `&[]`, so
      remove the parameter, or replace the function with the plain clue-rank
      list. Why: The parameter is never used. Impact: low.
- [x] **Tidy the Sudoku and dark checks in `check_rules`** — Files:
      `server/engine/src/recipe.rs`. Change: Remove the second `.min(MAX_RANK)`
      on `top_rank`, which the `> MAX_RANK` check before it already covers.
      Build `dark_suffix` only on the error path, not once per loop. Merge the
      near-identical loops for inverted and reversed suits into one loop over
      the flag. Why: The function does extra work and repeats loops. Impact:
      low.
- [x] **Name the values of `Behavior.hidden`** — Files:
      `server/engine/src/recipe.rs`. Change: Replace the `u8` with the magic
      values 0, 1, and 2 with a small enum. Why: Invalid values are possible,
      and the meaning of each number is not clear where it is read. Impact: low.
- [x] **Move the naming tables to protocol constants** — Files:
      `server/engine/src/naming.rs`, `packages/game/src/recipeName.ts`. Change:
      Put the data tables `SUIT_SETS`, `MIX_NAMES`, `RANK_WORDS`,
      `TOTALLY_BLIND`, and the flag display names (`flag_name` and
      `RECIPE_FLAG_NAMES`) in `server/protocol` as `@game` constants. Keep the
      naming logic where it is in both languages. Why: The same strings are
      written in Rust and TS, and AGENTS.md asks for values shared with clients
      to come from protocol. This also removes one "Variant order" update point.
      Impact: medium.
- [x] **Derive `MATRYOSHKA_SUIT_IDS`** — Files:
      `server/engine/src/equivalence.rs`, `server/engine/src/naming.rs`. Change:
      Take the list from the largest Matryoshka set in `SUIT_SETS`. Why: The
      same list is written twice. Impact: low.
- [x] **Reuse the catalog suit cache in equivalence** — Files:
      `server/engine/src/equivalence.rs`, `server/engine/src/catalog.rs`.
      Change: Delete the `recipe_suits()` cache in `equivalence.rs`, and use the
      `RecipeSuits` of the catalog. In `same_colors`, use the `colors` of
      `SuitVersion`, which are already sorted, instead of sorting again. Compute
      the sorted color list once for both `recipe_clue_colors` and the
      color-change check. Why: This removes a second cache and work that is done
      twice. Impact: medium.

#### server/engine — game, rules, types

- [x] **Reuse `ends_by_termination` in `check_end`** — Files:
      `server/engine/src/game.rs`. Change: Replace
      `matches!(Timeout | TerminatedByPlayer | TerminatedByVote | IdleTimeout)`
      with `ends_by_termination`. Why: The list is written twice, and the copies
      can drift apart. Impact: low.
- [x] **Compute the deck move once** — Files: `server/engine/src/game.rs`.
      Change: Move the identical `deck_move` computation of `validate_action`
      and `apply_action` into one helper. Why: The same logic is written twice.
      Impact: low.
- [x] **Add a `max_clue_tokens` helper** — Files: `server/engine/src/game.rs`.
      Change: Replace the four or so copies of `MAX_CLUES * clue_cost(state)`,
      and the `clue_cost_for` copy in `create_game`, with one function. Why: The
      formula is repeated. Impact: low.
- [x] **Remove the dead time-control range check** — Files:
      `server/engine/src/game.rs`. Change: Delete the range check in
      `validate_options`. `BaseSeconds` and `PerTurnSeconds` are bounded wire
      integers that cannot be out of range. Why: The code cannot run. Impact:
      low.
- [x] **Use the hand-size constants in `normal_hand_size`** — Files:
      `server/engine/src/game.rs`. Change: Use `MAX_NORMAL_HAND_SIZE` and a
      value derived from it, not the literals 5 and 4. Why: The constant exists
      in protocol, and AGENTS.md asks for it to be used. Impact: low.
- [x] **Type the completion timing** — Files: `server/engine/src/game.rs`.
      Change: Use the protocol's millisecond or clock types in
      `CompletionTiming` in place of raw `i64`. Then delete the range checks of
      `validate_timing`. Why: The type can then reject invalid values. Impact:
      low.
- [x] **Drop the `MAX_SAFE_INTEGER` re-export** — Files:
      `server/engine/src/game.rs`. Change: Remove
      `pub(crate) use MAX_SAFE_INTEGER`, and import the constant from protocol
      where it is used. Why: The re-export is not needed. Impact: low.
- [x] **Reuse `next_sudoku_rank` and the "free ranks" filter** — Files:
      `server/engine/src/rules.rs`. Change: In `needed_ranks`, call
      `next_sudoku_rank` in place of `stack % size + 1`. Move the "free ranks"
      filter, which `needed_ranks` and `calculate_max_score` share, into one
      helper. Remove the `!v.has_reversed_suits()` clause, which is dead because
      `check_rules` forbids Sudoku with reversed suits. Use `MIN_RANK` in place
      of the literal 1 in `slot(start - 1)`. Why: There is duplicated and dead
      logic. Impact: low.
- [x] **Make `EngineEvent::Clue` unable to hold both clue fields** — Files:
      `server/engine/src/types.rs`. Change: Replace `clue: Option<Clue>` plus
      `clue_type: Option<ClueType>` with one enum, like `VisibleClue` (full
      clue, type only, or hidden). Why: Today both fields can be `Some`, which
      is an invalid state. Impact: medium.
- [x] **Use `usize` or `PlayerIndex` in `Recipient`** — Files:
      `server/engine/src/visibility.rs`. Change: Store player indexes as
      `PlayerIndex` or `usize`, not `i32`, and remove the unused `Serialize` and
      `Deserialize` derives. Why: The callers in `server/src/actors/play.rs`
      convert to `i32`, and the engine converts the value back. Impact: low.
- [x] **One `CardOrder` constructor that panics** — Files:
      `server/engine/src/types.rs`, `server/engine/src/wire.rs`. Change: Make
      `target_card` and `card()` in `wire.rs` share one helper around
      `CardOrder::new(...).expect(...)`. Why: The code is duplicated. Impact:
      low.
- [x] **Make `create_shuffled_deck` reuse its sibling** — Files:
      `server/engine/src/setup.rs`. Change: Make `create_shuffled_deck` call
      `prepare_deck_and_players`, or make both share one core, instead of
      copying its body. Why: The code is duplicated. Impact: low.
- [x] **Narrow the engine-only exports** — Files: `server/engine/src/lib.rs`,
      `server/engine/src/rules.rs`. Change: Make `has_remaining_play`, `index`,
      `num_copies_of_card`, and `does_card_match_clue` `pub(crate)`. A grep
      finds no use outside the engine. Why: This makes the public API smaller.
      Impact: low.
- [x] **Move the Go random table into the engine** — Files:
      `packages/data/src/json/goRandom.json`,
      `packages/data/src/json/goRandom.LICENSE`, `server/engine/src/random.rs`,
      `turbo.json`. Change: Move both files next to `random.rs`, and update the
      `include_str!` path and the turbo input. Why: Only the engine reads them,
      and nothing in the TS data package uses them. Impact: low.

#### server/engine — tests and examples

- [x] **Share the test helpers** — Files: `server/engine/examples/games.rs`,
      `server/engine/tests/random_recipes.rs`,
      `server/engine/tests/boundaries.rs`,
      `server/engine/tests/clue_visibility.rs`, `server/engine/tests/support/`.
      Change: Move the random generator `Random`, the `GameSetup` builders, and
      the `PlayerAction` helpers built from JSON (including `card()`) into
      `tests/support`, and include that module from the example. Why: The same
      helpers are copied in three or four files. Impact: medium.
- [x] **Stop recomputing engine values in `random_recipes`** — Files:
      `server/engine/tests/random_recipes.rs`, `server/engine/src/game.rs`.
      Change: Expose `hand_size`, or test through a public API, instead of
      computing the hand size again. Get the suit IDs from the catalog instead
      of reading `suits.json` again. Why: The test copies rules that can drift
      from the engine. Impact: low.

#### packages/game — variants and recipes

- [x] **Default the flags generically in `createVariant` and the suit setup** —
      Files: `packages/game/src/variantsInit.ts`,
      `packages/game/src/suitsInit.ts`. Change: Replace the 18 or so lines of
      `x = desc.x ?? false` (and 7 in `suitsInit.ts`) with one loop over a list
      of flag keys, or a spread over defaults. Why: This removes about 25 lines
      and one "Variant order" update point. Impact: medium.
- [x] **Reuse `DARK_SUIT_KEY_SUFFIX`** — Files:
      `packages/game/src/suitsInit.ts`, `packages/game/src/recipeDeck.ts`.
      Change: Build the ID of a dark suit with the exported constant, not a
      second copy of the string. Why: The value is duplicated. Impact: low.
- [x] **Fix the stale `Pip.hanabiAltBlue7` comment** — Files:
      `packages/game/src/enums/Pip.ts`. Change: Remove "// Currently unused".
      `variantsInit.ts` lists the pip in its pip order, and `client-core` draws
      it. Why: The comment is stale. Impact: low.

#### packages/game — rules

- [x] **Use `MIN_RANK` and `MAX_RANK` in the rank rules** — Files:
      `packages/game/src/rules/playStacks.ts`,
      `packages/game/src/rules/deck.ts`. Change: In `getNextPlayableRanksAfter`,
      replace the literals `[2, 4]`, `[1, 5, START]`, 1, and 5 with derived
      values. In `getUsualNumCopiesOfCard`, merge the separate cases 2, 3, and
      4, and replace the literal ranks 1 and 5. Why: These are magic numbers for
      values that protocol already exports. Impact: low.
- [x] **One helper for the clue-starved clue value** — Files:
      `packages/game/src/rules/clueTokens.ts`. Change: Move
      `clueStarved ? 0.5 : 1`, which two functions repeat, into one function.
      Why: The code is duplicated. Impact: low.
- [x] **Share the blind check of the clue matchers** — Files:
      `packages/game/src/rules/clues.ts`. Change: Make
      `isCardTouchedByClueColor` and `isCardTouchedByClueRank` leave out the
      blind check, and keep it only in `isCardTouchedByClue`, or move it into
      one helper. Why: The same check is written three times. Impact: low.
- [x] **Merge `canCardPossiblyBeFromCluesOnly` and `…FromEmpathy`** — Files:
      `packages/game/src/rules/card.ts`. Change: Make one function that takes
      the list of possibilities. Why: The two bodies are identical apart from
      the field that they read. Impact: low.
- [x] **Bundle the play-stack parameters** — Files:
      `packages/game/src/rules/card.ts`, `packages/game/src/rules/stats.ts`,
      `packages/game/src/reducers/knownTrashReducer.ts`,
      `packages/game/src/reducers/gameReducer.ts`. Change: Pass one object, such
      as
      `Pick<GameState, "deck" | "playStacks" | "playStackDirections" | "playStackStarts">`,
      with the variant and card counts, instead of six separate parameters
      through many functions. Why: Long, repeated parameter lists make mistakes
      easy and repeat code. Impact: medium.
- [x] **Remove the dead `suit` lookups and reuse `isLastCopy`** — Files:
      `packages/game/src/rules/card.ts`, `packages/game/src/rules/stats.ts`.
      Change: Delete the `suit === undefined` lookups in `isCardCritical` and
      `getDoubleDiscardCard`, whose values are never used. Make the last-copy
      check in `getDoubleDiscardCard` use `getDiscardHelpers().isLastCopy`. Why:
      There is dead and duplicated logic. Impact: low.
- [x] **Merge the Up and Down walks of the reversible rules** — Files:
      `packages/game/src/rules/variants/reversible.ts`. Change: Replace
      `walkUp`/`walkDown` and the copied Up/Down blocks of
      `reversibleGetRanksUsefulForMaxScore` with one function that takes the
      direction. Why: The logic is mirrored by copying. Impact: low.
- [x] **One Sudoku assignment solver** — Files:
      `packages/game/src/rules/variants/sudoku.ts`. Change: The recursive
      `bestAssignmentScore` and the iterative solver in
      `sudokuGetMaxScorePerStack` both solve the same problem: they assign
      stacks to unused starts. Keep one, such as a recursive search that also
      returns the lexicographically smallest assignment. Delete
      `FiveStackIndex`, `incrementFiveStackIndex`, `decrementFiveStackIndex`,
      `assertFiveStackIndex`, `eRange5`, `findNextAssignment`, and the 5-tuples,
      which assume five stacks. Why: This removes about 150 lines and a
      hard-coded count of five. Impact: medium.

#### packages/game — reducers and types

- [x] **Merge the identical turn cases** — Files:
      `packages/game/src/reducers/turnReducer.ts`. Change: Put `"play"`,
      `"discard"`, and `"misplay"` in one case, because their bodies are the
      same. Why: The code is duplicated. Impact: low.
- [x] **Share the hand removal of play and discard** — Files:
      `packages/game/src/reducers/gameReducer.ts`. Change: Move the code that
      removes the card from the hand, computes `slot` with `isDeckMove`, finds
      the card state, and computes `touched` into one helper. The `"play"` and
      `"discard"`/`"misplay"` cases both use it. In the `"clue"` case, build the
      shared fields (giver, target, segment, list, negativeList) once and spread
      them into each kind of clue. Why: About 40 lines are duplicated. Impact:
      medium.
- [x] **Remove the dead branch of `revealCard`** — Files:
      `packages/game/src/reducers/cardsReducer.ts`. Change: `revealCard` returns
      `true` whenever both values are defined, because its second `if` also
      returns `true`. Replace it with
      `suitIndex !== undefined && rank !== undefined`. Why: The code and its
      comment are misleading. Impact: low.
- [x] **One filter for the possibility lists** — Files:
      `packages/game/src/reducers/cardPossibilitiesReducer.ts`. Change: Apply
      the three identical
      `filter(([suitIndex, rank]) => isCardTouchedByClue(...) === positive)`
      calls through one local function. Why: The code is duplicated. Impact:
      low.
- [x] **Move the test-only helpers out of src** — Files:
      `packages/game/src/reducers/reducerHelpers.ts`,
      `packages/game/src/reducers/initialStates/initialGameStateTest.ts`,
      `packages/game/src/reducers/gameReducer.test.ts`. Change: Only
      `gameReducer.test.ts` uses `getEfficiencyFromGameState` and
      `getInitialGameStateTest`. Inline them there, or move them into the test
      file, and delete both modules. Why: The library has dead modules. Impact:
      low. Partly done: client-game tests use both helpers, so they moved to the
      `testing` entry.
- [x] **Drop the `MsgClue` alias module** — Files:
      `packages/game/src/types/MsgClue.ts`,
      `packages/game/src/types/HiddenClue.ts`,
      `packages/game/src/gameEvents.ts`. Change: `MsgClue` is a one-line alias
      of `WireClue`. Import the generated type directly and delete the file.
      Why: This is needless indirection. Impact: low.
- [x] **Remove the orphan comment** — Files:
      `packages/game/src/types/gameActions.ts`. Change: Delete "/** One time per
      player, in seat order. */", which no longer documents a field. Why: The
      comment is stale. Impact: low.

### New UI components (`packages/client-game/src/newUi/*.tsx`)

#### Reduced motion

- [x] **Bug: CardFace ignores "Reduced motion" outside the hands** — Files:
      `packages/client-game/src/newUi/Card.tsx`,
      `packages/client-game/src/newUi/Hands.tsx`,
      `packages/client-game/src/newUi/ClueToken.tsx`,
      `packages/client-game/src/newUi/CardBadges.tsx`. Change: Call
      `useReducedMotion()` inside `CardFace`, or inside `NoteBadge` and
      `ClueMarker`. Remove the `reducedMotion` prop (default `false`) from
      `CardFaceProps`, `NoteBadge`, and `ClueMarker`, and remove it from
      `getHandCardFaceProps` in Hands.tsx. Why: Only Hands.tsx passes the prop.
      The faces in DiscardPile, SharedCards (`PlayArea`, `Hole`), Deck,
      QueuedMove, PlayerLog, and the held card in GameScreen get the default, so
      their unread-note dot fade and highlight outline still play when "Reduced
      motion" is on. This breaks the AGENTS.md rule, and it also removes a prop
      that is passed through several layers. Impact: high.
- [x] **Read the setting with the hook, not store.getState()** — Files:
      `packages/client-game/src/newUi/LeaderDirection.tsx`,
      `packages/client-game/src/newUi/LeaderMenu.tsx`,
      `packages/client-game/src/newUi/Menu.tsx`,
      `packages/client-game/src/newUi/PossibleCards.tsx`. Change: Replace
      `store.getState().session.settings.reducedMotion` with
      `useReducedMotion()`: in the cleanup of `LeaderArrows`, in the crown pulse
      of LeaderMenu, in `useMenuFade`, and in `PossibleCardsGrid` (lines 999 and
      1039). `PossibleCardsBubble` already calls the hook at line 738, so it can
      pass the value down. Why: Every other component reads the setting with the
      hook and re-renders when it changes. These four read it without a
      subscription, so a change to the setting is not seen until something else
      re-renders. Impact: medium. Done with `isReducedMotion()` instead of the
      hook: these reads run in effects and cleanups, where a hook would restart
      the animations.
- [x] **PlayerClock uses the hook, not a prop** — Files:
      `packages/client-game/src/newUi/PlayerClock.tsx`,
      `packages/client-game/src/newUi/NameColumn.tsx`. Change: Have
      `LowTimeFlash` call `useReducedMotion()` (as `PauseButton` in the same
      file does). Remove the `reducedMotion` prop and the `reducedMotion` value
      that `NameColumnSizer` passes. Make `onPause` optional, or put it in the
      pause action, so that the `ignorePause` no-op callback can go. Why: The
      file has two ways to read one setting, and one of them is a prop that
      exists only to be threaded through. Impact: low.
- [x] **One helper for the opacity fade style** — Files:
      `packages/client-game/src/newUi/CardBadges.tsx`,
      `packages/client-game/src/newUi/ClueLog.tsx`,
      `packages/client-game/src/newUi/ClueMenu.tsx`,
      `packages/client-game/src/newUi/ClueToken.tsx`,
      `packages/client-game/src/newUi/Deck.tsx`,
      `packages/client-game/src/newUi/DiscardPile.tsx`,
      `packages/client-game/src/newUi/DropZones.tsx`,
      `packages/client-game/src/newUi/PlayAgain.tsx`,
      `packages/client-game/src/newUi/ReplayControls.tsx`,
      `packages/client-game/src/newUi/SharedCards.tsx`,
      `packages/client-game/src/newUi/StackStrip.tsx`. Change: Add one
      `getFadeStyle(shown, reducedMotion)` that returns
      `{ opacity: shown ? 1 : 0, transition: reducedMotion ? undefined : getOpacityTransition(shown) }`,
      next to `getOpacityTransition` in client-core `FadeLayer.tsx` (`FadeLayer`
      repeats it at lines 55–56). Use it at the 14 copies. Why: The same two
      lines are copied 14 times. Impact: medium.
- [x] **ReplayToggle's getFadeStyle duplicates getTabPanelStyle** — Files:
      `packages/client-game/src/newUi/ReplayToggle.tsx`,
      `packages/client-game/src/newUi/Tabs.tsx`. Change: Delete the local
      `getFadeStyle` in `ReplayToggle` and call
      `getTabPanelStyle(shown, reducedMotion)`. Better, move that function to
      motion.ts with a general name (for example `getVisibilityFadeStyle`). Why:
      The two functions have the same body (opacity plus
      `getVisibilityTransition`). Impact: low.
- [x] **PlayerLog and ReconnectingPanel reimplement useFade** — Files:
      `packages/client-game/src/newUi/PlayerLog.tsx`,
      `packages/client-game/src/newUi/ReconnectingPanel.tsx`. Change: In
      PlayerLog, use `useFade(backdropRef, { reducedMotion, fadesIn: true })`
      and keep only the panel's scale animation. In ReconnectingPanel, render
      the shown panel as a child component that mounts when `shown` becomes
      true. Give it `useFade`, and keep only the breathing animation in its own
      effect. Why: Both copy the fade-in and the `fadeOutCopy` cleanup of
      `useFade` line for line, including the read of the computed opacity.
      Impact: low.
- [x] **ChainIcon names its overshoot ease** — Files:
      `packages/client-game/src/newUi/ChainIcon.tsx`. Change: Replace the inline
      `tw:ease-[cubic-bezier(0.34,1.8,0.64,1)]` with `EASE_OUT_BACK` from
      motion.ts, or with a named constant beside it if the stronger overshoot is
      intended. Why: Every other overshoot uses the named constant. Impact: low.
- [x] **SendingMark names its ripple easing** — Files:
      `packages/client-game/src/newUi/SendingMark.tsx`. Change: Move
      `"cubic-bezier(0.22, 1, 0.36, 1)"` to a named constant (in motion.ts if it
      is shared). Why: Easings are named once in motion.ts. Impact: low.
- [x] **MenuCaret uses the shared transition helper** — Files:
      `packages/client-game/src/newUi/Menu.tsx`. Change: Build the caret's
      transition from the same open/close duration helper that the menu fade
      uses, instead of a hand-written string with both durations. Why: The open
      and close timings are repeated by hand. Impact: low.

#### Cards

- [x] **Card3d drops the perspective prop and shares the lean transform** —
      Files: `packages/client-game/src/newUi/Card3d.tsx`,
      `packages/client-game/src/newUi/Card.tsx`,
      `packages/client-game/src/newUi/Card3d.test.tsx`. Change: Card3d reads
      `CARD_PERSPECTIVE_PIXELS` itself, and the `perspective` prop goes (the
      only caller passes that constant, and the tests pass 1000). Move the lean
      transform string from `getLeanTransform` (Card.tsx) and the `lean` of
      `poseCard` (Card3d.tsx) into one function. Why: The prop is always the
      same value, and the transform is written twice. Impact: medium.
- [x] **Move Card3d's pure geometry to card3d.ts** — Files:
      `packages/client-game/src/newUi/Card3d.tsx`. Change: Move the roughly 330
      lines of pure pose and shading math, which use no React, into the existing
      `card3d.ts`. Why: The component file would then hold only the component,
      and the math can be tested without a DOM. Impact: low.
- [x] **One suit fill for DirectionArrow and InvertedSign** — Files:
      `packages/client-game/src/newUi/CardCorner.tsx`. Change: Make one small
      `SuitFill` helper or component for the gradient-or-solid fill that both
      `DirectionArrow` and `InvertedSign` build. Why: The same gradient and
      solid-fill code is copied. Impact: medium.
- [x] **Remove the unused "topLeft" badge corner** — Files:
      `packages/client-game/src/newUi/CardBadges.tsx`. Change: Delete the
      `"topLeft"` case of `getBadgeStyle`. No caller passes it. Why: Dead code.
      Impact: low.
- [x] **One helper for a fill in colorblind mode** — Files:
      `packages/client-game/src/newUi/Card.tsx`,
      `packages/client-game/src/newUi/CardCorner.tsx`,
      `packages/client-game/src/newUi/ClueMenu.tsx`,
      `packages/client-game/src/newUi/SharedCards.tsx`. Change: Add one
      `getFill(colorOrSuit, colorblindMode)` and use it for the copies of
      `colorblindMode ? x.fillColorblind : x.fill`: Card.tsx:453,
      CardCorner.tsx:339/444/516, ClueMenu.tsx:478, and SharedCards.tsx:152
      (`getEmptyStackStyle`). The sibling `.ts` modules cardFace.ts,
      clueMarkers.ts, and drawCards.ts have the same copy. Why: The choice is
      written 10 times. Impact: low.
- [x] **Split PossibleCards.tsx on its seam** — Files:
      `packages/client-game/src/newUi/PossibleCards.tsx`. Change: Keep
      `Possibilities` and its chips (the pips on a card's face) in
      PossibleCards.tsx. Move `PossibleCardsBubble`, `PossibleCardsGrid`,
      `RemovedCard`, `RemovedByIcon`, `ImpossibleCard`, and the DOM helpers
      (`getHandOf`, `isHandCardBubbleBelow`, `getOpenPossibleCards`,
      `getHandsRoom`) to `PossibleCardsBubble.tsx`. Why: At 1218 lines, the file
      holds two unrelated components, with a portal, positioning, and module
      state. Impact: low.
- [x] **The bubble uses getOpacityTransition** — Files:
      `packages/client-game/src/newUi/PossibleCards.tsx`. Change: Build the
      `opacity … , translate …` transition at lines 1107–1109 from one helper
      that takes the property list, instead of writing out both open and close
      durations. Why: It is a hand-written copy of the open/close timing.
      Impact: low.
- [x] **CardNote looks up the unread note once** — Files:
      `packages/client-game/src/newUi/CardNote.tsx`. Change: Compute
      `unreadNotes.has(order)` once per render. Why: It is computed twice.
      Impact: low.

#### Hands, clues, and logs

- [x] **ClueLog uses FadeLayer for its match layers** — Files:
      `packages/client-game/src/newUi/ClueLog.tsx`. Change: Replace the
      hand-written match-color layers (opacity plus `getOpacityTransition`) with
      `FadeLayer`. Why: They reimplement FadeLayer exactly. Impact: low.
- [x] **One row component for ClueList and ActionList** — Files:
      `packages/client-game/src/newUi/ClueLog.tsx`. Change: Extract the shared
      `li` > `button` row markup and classes of `ClueList` and `ActionList` into
      one `LogRow` component. Why: The two lists copy the row. Impact: medium.
- [x] **PlayerLog uses token colors and ClueLog's tint colors** — Files:
      `packages/client-game/src/newUi/PlayerLog.tsx`,
      `packages/client-game/src/newUi/ClueLog.tsx`. Change: Replace the raw
      `rgb(134_239_172)`, `rgb(252_165_165)`, `rgb(248_113_113/22%)`, and
      `rgb(220_38_38)` in `ACTION_VERB`, `NOTE_TAG`, and the misplay mark with
      token colors (`tw:text-critical`, `tw:bg-critical`, or `--game-screen-*`
      tokens). Share the green and red with ClueLog's `rgb(74_222_128/…)` and
      `rgb(248_113_113/…)` through named tokens. Why: AGENTS.md asks for token
      colors. The same reds and greens are written in two files. Impact: low.
- [x] **One component for empty hand slots** — Files:
      `packages/client-game/src/newUi/Hands.tsx`. Change: Make one `EmptySlot`
      component for the dashed placeholder that the queued slot and the dragged
      slot both draw. Why: The markup is copied. Impact: low.
- [x] **NotePopup helpers take values, not all HandsProps** — Files:
      `packages/client-game/src/newUi/NotePopup.tsx`,
      `packages/client-game/src/newUi/Hands.tsx`. Change: `useNotePopup`,
      `getFaceNote`, and `hasNotePopup` take the few values that they read
      (`popupCard`, `onClosePopup`, `notes`, `ourNotes`, `onEditNote`), not the
      whole `props: HandsProps`. Why: Each helper is coupled to the whole Hands
      prop bag. That makes them hard to reuse and to test. Impact: low.
- [x] **NotePopup's button reuses the menu item layout** — Files:
      `packages/client-game/src/newUi/NotePopup.tsx`,
      `packages/client-game/src/newUi/LeaderMenu.tsx`. Change: Build NotePopup's
      button from the shared layout part of `MENU_ICON_ITEM_CLASS` (split layout
      from color in surfaces.ts) instead of rewriting
      `tw:flex tw:items-center tw:gap-2.5 ${MENU_ITEM_CLASS}`. Write
      LeaderMenu's `ITEM_CLASS` as `tw:group ${MENU_ICON_ITEM_CLASS}`. Why: Both
      rewrite the class string that already exists. Impact: low.
- [x] **ClueMenu shares its button class** — Files:
      `packages/client-game/src/newUi/ClueMenu.tsx`. Change: Put the long class
      string that the flashlight button and the actions button share in one
      constant. Why: The string is copied. Impact: low.
- [x] **ClueRail and ClueToken tidy-ups** — Files:
      `packages/client-game/src/newUi/ClueRail.tsx`,
      `packages/client-game/src/newUi/ClueToken.tsx`. Change: In ClueRail,
      derive `CLUE_EDGE_CLASS` from `CLUE_EDGE_COLOR`, or use one of them, and
      remove the extra null checks inside `place()`. In ClueToken, name the
      ratios of `ClueBadge` (0.3, 0.15, 0.75) and `size * 0.66`. Why: One color
      is named twice, and the sizes are unnamed numbers. Impact: low.
- [x] **NameColumn uses HOVER_CLASS** — Files:
      `packages/client-game/src/newUi/NameColumn.tsx`. Change: Replace
      `tw:duration-150` in `NameChipHoverLayer` with `HOVER_CLASS` (120 ms).
      Merge the two near-identical spans of `NameChip`. Why: Hover timing is
      named once in surfaces.ts, and this one differs from the rest. Impact:
      low.

#### Deck, discard pile, and table

- [x] **Move ZoneState and ZoneLabel to DropZones.tsx** — Files:
      `packages/client-game/src/newUi/SharedCards.tsx`,
      `packages/client-game/src/newUi/DropZones.tsx`,
      `packages/client-game/src/newUi/DiscardPile.tsx`,
      `packages/client-game/src/newUi/GameScreen.tsx`. Change: Move `ZoneState`,
      `isRefusing`, `ZoneLabel`, and `ShownZoneLabel` from SharedCards.tsx to
      DropZones.tsx. Why: DropZones.tsx imports `ZoneState` from
      SharedCards.tsx, and SharedCards.tsx imports `DROP_ZONE_FADE_MILLISECONDS`
      from DropZones.tsx. That is an import cycle, and the drop-zone code lives
      in the play-area file. Impact: medium.
- [x] **Extract PlayStack from PlayArea** — Files:
      `packages/client-game/src/newUi/SharedCards.tsx`. Change: Move the about
      180-line body of `stacks.map(...)` in `PlayArea` into a `PlayStack`
      component. Also move the empty stack (`below`) into an `EmptyStack`
      component, and name its `cardWidth * 0.6` pip and the `-6` tab offset in
      `SlotTab`. Why: The map body is the largest JSX block in the file, and its
      numbers are unnamed. Impact: low.
- [x] **Deck's card-back class is one constant** — Files:
      `packages/client-game/src/newUi/Deck.tsx`. Change: Put
      `tw:shadow-[inset_0_0_0_3px_var(--card-ink),inset_0_0_0_4px_rgb(255_255_255/18%)] tw:ring-1 tw:ring-game-text/80`
      in one constant, and use it in `CardBack`, `topClass`, and `DeckResult`.
      Why: The string is copied three times. Impact: low.
- [ ] **One way to keep an element mounted until it fades out** — Files:
      `packages/client-game/src/newUi/Deck.tsx`,
      `packages/client-game/src/newUi/ClueMenu.tsx`,
      `packages/client-game/src/newUi/DropZones.tsx`. Change: Replace the
      separate patterns with one presence hook: Deck's glow (`setTimeout` of
      `CLOSE_DURATION`), Deck's `empathyFace` (`onTransitionEnd`),
      `ClueHandLayer`, and the boxes in DropZones. Why: Four components solve
      the same problem in three ways. Impact: low. Not done: the four cases keep
      different data and end on different signals, so one hook would save no
      code.
- [x] **DiscardPile fade class and magic numbers** — Files:
      `packages/client-game/src/newUi/DiscardPile.tsx`,
      `packages/client-game/src/newUi/DropZones.tsx`. Change: Put the class
      `${reducedMotion ? "" : "tw:transition-opacity tw:ease-out"}` plus
      `transitionDuration: DROP_ZONE_FADE_MILLISECONDS` in one helper, and use
      it at its three places in DiscardPile.tsx and in DropZones.tsx. Name
      `cardWidth * 1.5` and `* 1.125`. Why: The code is copied, and the numbers
      are unnamed. Impact: low.
- [x] **Move DiscardPile's geometry to a .ts module** — Files:
      `packages/client-game/src/newUi/DiscardPile.tsx`. Change: Move `getCuts`,
      `getVisibleRuns`, `getVisibleDiscardRects`, and `getDiscardColumns` (about
      250 lines of pure math) to a `.ts` module. Render the two near-identical
      `CardFace` calls once, with the props that differ. Why: The component file
      would hold only components, and the math can be tested without a DOM.
      Impact: low.
- [x] **TableTokens: fix a misplaced doc comment and share the strike box** —
      Files: `packages/client-game/src/newUi/TableTokens.tsx`. Change: Delete
      the comment "Whether the "Reduced motion" setting is on…" above the
      `strikes` prop (line 195). It describes a prop that no longer exists.
      Render the strike box's `span` and `button` from one element type with
      shared `className`, `data-strike-box`, and `style`. Why: The comment is
      wrong, and the box's attributes are copied. Impact: low.
- [x] **HighlightArrow and HeldCardGhost tidy-ups** — Files:
      `packages/client-game/src/newUi/HighlightArrow.tsx`,
      `packages/client-game/src/newUi/HeldCardGhost.tsx`. Change: Move the
      `useReducedMotion` import below the file's header comment in both files.
      Derive `ARROW_VIEW_BOX` from `ARROW_WIDTH` and `ARROW_HEIGHT`. Set
      `deckRef` during render as other components do, not in a `useEffect`. In
      HeldCardGhost, name the shadow numbers (2, 8, 0.35, 4, 22, 0.3, 0.03,
      0.55, 0.15, 6, 1.2), and replace the repeated `{x: 0, v: 0}` with a small
      factory. Why: Unnamed constants, a duplicated value, and an import above
      the header. Impact: low.
- [x] **One panel radius constant** — Files:
      `packages/client-game/src/newUi/Hands.tsx`,
      `packages/client-game/src/newUi/ClueMenu.tsx`,
      `packages/client-game/src/newUi/Menu.tsx`. Change: Replace
      `HAND_BOX_RADIUS = 8`, `DRAWER_RADIUS = 8`, and the `8` in
      `POINTER_SIDE_MARGIN = 8 + 20 / 2` with one constant in layoutSizes.ts
      that matches `rounded-game-panel`. Why: AGENTS.md says to name a value
      once. Impact: low.

#### Menus, bars, and panels

- [x] **EndGame and PlayAgain share their menu parts** — Files:
      `packages/client-game/src/newUi/EndGame.tsx`,
      `packages/client-game/src/newUi/PlayAgain.tsx`. Change: Move the shared
      `ITEM_CLASS`, `ITEM_DETAIL_CLASS`, the menu heading block (15px title plus
      12px muted line), and the 14px bold item title into shared constants or
      small components (in surfaces.ts or Menu.tsx). Why: Both files copy them.
      Impact: medium.
- [x] **A useMenu hook for the toggle boilerplate** — Files:
      `packages/client-game/src/newUi/EndGame.tsx`,
      `packages/client-game/src/newUi/PlayAgain.tsx`,
      `packages/client-game/src/newUi/ViewAsMenu.tsx`,
      `packages/client-game/src/newUi/LeaderMenu.tsx`. Change: Put the repeated
      `useState(open)`, `containerRef`, `useCloseOnOutsideClick`, toggle
      handler, and `MenuCaret` wiring into one `useMenu()` hook. Why: Four menus
      copy the same setup. Impact: low.
- [x] **ViewAsMenu shares its radio item** — Files:
      `packages/client-game/src/newUi/ViewAsMenu.tsx`. Change: Render the two
      radio items from one small component. Why: The items are copied. Impact:
      low.
- [ ] **Fade-in labels use FadeInLabel** — Files:
      `packages/client-game/src/newUi/ClueMenu.tsx`,
      `packages/client-game/src/newUi/PlayAgain.tsx`. Change: Replace the
      hand-written `tw:starting:opacity-0` plus `getOpacityTransition(true)`
      spans (the give button's label in ClueMenu, and the pending and `waited`
      spans in PlayAgain) with `FadeInLabel` from client-core. Why: That
      component does exactly this. Impact: low. Not done: these labels hold
      icons and fade on first mount, which `FadeInLabel` does not do.
- [x] **Move Checkbox to PlayAgain.tsx** — Files:
      `packages/client-game/src/newUi/ReplayControls.tsx`,
      `packages/client-game/src/newUi/PlayAgain.tsx`. Change: Move `Checkbox`
      from ReplayControls.tsx to its only user, PlayAgain.tsx, and stop
      exporting it. Why: ReplayControls never renders it. Impact: low.
- [x] **One component for the four step buttons** — Files:
      `packages/client-game/src/newUi/ReplayControls.tsx`. Change: Render First,
      Previous, Next, and Last from one `StepButtons` component that takes
      `atStart`, `atEnd`, the label and tooltip of the last button, and whether
      to show the last button. Use it in `TurnsControls` and `TimelineSteps`.
      Pass `replay.back` directly, not in an arrow function. Why: The four
      `IconButton`s are written twice with the same classes and hotkeys. Impact:
      medium.
- [x] **ReplayControls shares its button classes and toggles** — Files:
      `packages/client-game/src/newUi/ReplayControls.tsx`. Change: Build
      `ICON_BUTTON_CLASS`, `FOLLOW_BUTTON_SHAPE_CLASS`, and
      `HYPOTHETICAL_BUTTON_SHAPE_CLASS`/`HYPOTHETICAL_BUTTON_CLASS` from one
      base string (flex, `size-11`, centered, rounded, no border, translucent
      with hover, raised). Have `FollowToggle` render `IconToggle` (with the
      chain as its child) instead of copying the pressed layer and text-color
      logic. Type `leaderMarkTooltip`'s parameter as
      `Pick<TimelineLeader, "name" | "turn">`. Why: The three class strings
      repeat most of their classes. FollowToggle and IconToggle copy one toggle.
      Impact: low.
- [x] **PausePanel and ReconnectingPanel share their message card** — Files:
      `packages/client-game/src/newUi/PausePanel.tsx`,
      `packages/client-game/src/newUi/ReconnectingPanel.tsx`. Change: Extract
      one component for the shared card: icon
      (`tw:mb-2 tw:text-4xl tw:text-game-turn`), title
      (`tw:text-2xl tw:font-bold`), muted paragraph, and the `0_12px_32px`
      shadow with a ring. Why: The markup is copied. Impact: low.
- [x] **StatusStrip drops props it can derive** — Files:
      `packages/client-game/src/newUi/StatusStrip.tsx`,
      `packages/client-game/src/newUi/GameStatusStrip.tsx`,
      `packages/client-game/src/newUi/StatusStrip.test.tsx`. Change: Remove
      `efficiencyModified` and `futureEfficiency`. StatusStrip derives them from
      `efficiencyStats` (`.modified` and `formatEfficiency(.futureEfficiency)`).
      Why: These props carry the same value twice. Impact: low.
- [x] **GameProgress and StatusStrip share classes** — Files:
      `packages/client-game/src/newUi/GameProgress.tsx`,
      `packages/client-game/src/newUi/StatusStrip.tsx`. Change: Make one
      constant for
      `tw:flex tw:shrink-0 tw:items-end tw:gap-6 tw:phone:gap-5 tw:narrow-530:gap-4`,
      and one for the help paragraph
      `tw:m-0 tw:max-w-[19em] tw:phone:max-w-[15em]` (`PACE_HELP` and
      `getLowScorePhaseHelp`). Why: The class strings are copied. Impact: low.
- [x] **NoteEditor shares its button class and side margin** — Files:
      `packages/client-game/src/newUi/NoteEditor.tsx`,
      `packages/client-game/src/newUi/Menu.tsx`. Change: Put the class string
      that the "Add turn" and "Set to" buttons share in one constant. Reuse
      `MENU_SIDE_CLASS` instead of `NOTE_EDITOR_SIDE_CLASS`. Call `getTurnTab`
      once per render. Why: The strings are copied, and the same work runs
      twice. Impact: low.
- [x] **ChatPanel reads friends from the store** — Files:
      `packages/client-game/src/newUi/ChatPanel.tsx`,
      `packages/client-game/src/newUi/GameScreen.tsx`. Change: ChatPanel reads
      `friends` with `useAppSelector`, as `ChatButton` already does. Remove the
      prop and GameScreen's selector. Why: This removes prop drilling. Impact:
      low.

#### Game screen

- [x] **GameScreen removes repeated work** — Files:
      `packages/client-game/src/newUi/GameScreen.tsx`. Change: Compute
      `getClueLogEntries` and `!isDiscardAllowed(...)` once each. Add one helper
      for the order of a card move
      (`x?.type === "play" || x?.type === "discard" ? x.order : undefined`),
      used for premove, queuedMove, and sendingMove (twice). Add one helper for
      `x === null || x === undefined ? undefined : measure(x)` (slot elements).
      Put the two screen-layer fades' `SCREEN_LAYER_FADE_DURATION` transition
      strings in one constant. Why: Each is computed or written two to four
      times in a 1489-line component. Impact: medium.
- [ ] **Split GameScreen on its hook seams** — Files:
      `packages/client-game/src/newUi/GameScreen.tsx`. Change: Move the
      card-notes block, the `cardInput.run` command block, and the clue-hotkeys
      block into their own hooks (for example `useCardNotes`) beside the other
      `use*.ts` hooks. Why: These are self-contained state and handler groups.
      They make the main component hard to read. Impact: medium. Not done: these
      blocks run after an early return, so they cannot be hooks, and as
      functions they would need about 15 arguments.
- [x] **colorblindMode from a selector, not props** — Files:
      `packages/client-game/src/newUi/GameScreen.tsx`,
      `packages/client-game/src/newUi/Card.tsx`,
      `packages/client-game/src/newUi/DiscardPile.tsx`,
      `packages/client-game/src/newUi/SharedCards.tsx`,
      `packages/client-game/src/newUi/Deck.tsx`,
      `packages/client-game/src/newUi/StackStrip.tsx`,
      `packages/client-game/src/newUi/QueuedMove.tsx`,
      `packages/client-game/src/newUi/PlayerLog.tsx`,
      `packages/client-game/src/newUi/PossibleCards.tsx`. Change: Read
      `colorblindMode` from the store in the components that use it (with a
      `useColorblindMode()` hook, like `useReducedMotion`). Remove the prop that
      GameScreen threads through about 12 children. Why: A global setting is
      passed by hand through every layer. Impact: medium.

#### Tests

- [x] **Use StoreProvider everywhere** — Files:
      `packages/client-game/src/newUi/DiscardPile.test.tsx`,
      `packages/client-game/src/newUi/GameScreen.test.tsx`,
      `packages/client-game/src/newUi/NoteEditor.test.tsx`,
      `packages/client-game/src/newUi/PlayAgain.test.tsx`,
      `packages/client-game/src/newUi/useQueuedMove.test.tsx`. Change: Pass
      `wrapper: StoreProvider` to `render` instead of wrapping in
      `<Provider store={store}>` by hand. Why: The other tests use the shared
      wrapper. Impact: low.
- [x] **Hook tests use renderHook** — Files:
      `packages/client-game/src/newUi/useNoteCard.test.tsx`,
      `packages/client-game/src/newUi/useQueuedMove.test.tsx`. Change: Replace
      the `Probe` components and their module-level `let` results with
      `renderHook` from `@testing-library/react`, and use `rerender({ state })`.
      Why: The library does this with less code and no shared mutable variables.
      Impact: low.
- [x] **One sendPointer helper** — Files:
      `packages/client-game/src/newUi/useCardDrag.test.tsx`,
      `packages/client-game/src/newUi/useCardInput.test.tsx`. Change: Move the
      `MouseEvent` plus `pointerType` helper into one helper in `src/test/`,
      with an optional time. Why: Both files define `sendPointer` with almost
      the same body. Impact: low.
- [x] **Drop the extra module-level stubAnimate()** — Files:
      `packages/client-game/src/newUi/Menu.test.tsx`,
      `packages/client-game/src/newUi/Card.test.tsx`. Change: Declare
      `let animations: ReturnType<typeof stubAnimate>;` and assign it only in
      `beforeEach`. Why: The module-level call stubs `animate` once more for no
      reason. Impact: low.

### New UI modules and hooks (`packages/client-game/src/newUi/*.ts`)

#### Shared helpers and duplication with root modules

- [x] **Replace `sendAction` with `sendMove`** — Files:
      `packages/client-game/src/newUi/screenActions.ts`,
      `packages/client-game/src/newUi/GameScreen.tsx`. Change: Delete
      `sendAction`. Call `sendMove(action)` from `../sendMove.ts` at its 6 call
      sites (`moveCard` and 5 in GameScreen.tsx). Why: `sendMove` already sends
      the move to `hypothetical.sendHypotheticalAction` when
      `state.replay.hypothetical !== undefined`. So `sendAction` repeats that
      branch and adds nothing. Impact: medium.
- [x] **Use `getClueAction` for the clue preview, and move the clue helpers
      together** — Files: `packages/client-game/src/newUi/tableView.ts`,
      `packages/client-game/src/newUi/clueTouches.ts`. Change: Move
      `getCluePreviewDeck` and `getTouchedCards` from tableView.ts to
      clueTouches.ts. In `getCluePreviewDeck`, replace the hand-built `MsgClue`
      (`variant.clueColors.findIndex(...) as ColorIndex`) with
      `getClueAction(target, clue, variant).clue`. Why: The preview builds the
      wire clue a second time, and differently from `clueToMsgClue`. The move
      also removes the import from clueTouches.ts back to tableView.ts. Impact:
      medium.
- [x] **Pass the state to the note tooltips** — Files:
      `packages/client-game/src/newUi/noteSectionsHtml.ts`,
      `packages/client-game/src/newUi/screenView.ts`,
      `packages/client-game/src/newUi/GameScreen.tsx`. Change: Give
      `getNotesHtml(state, orders)` and `getNoteSectionsHtml(state, order)` a
      `State` parameter, and drop `currentState()` from noteSectionsHtml.ts.
      Why: It is the only function in screenView.ts that reads the store during
      render rather than the state that it renders. A pure function matches the
      rest of the module and can be tested without mocks. Impact: medium.
- [x] **Use one text-box check** — Files:
      `packages/client-game/src/newUi/escapeKey.ts`,
      `packages/client-game/src/newUi/useHotkeys.ts`. Change: Delete `isTextBox`
      in escapeKey.ts or `isTyping` in useHotkeys.ts. Export the other one and
      import it in both files. Why: The two functions have the same body
      (`HTMLElement` plus input, textarea, or `isContentEditable`). Impact: low.
- [ ] **Use `getCardName` from the game package** — Files:
      `packages/client-game/src/newUi/tableView.ts`. Change: In the private
      `getCardName`, build the name from
      `getCardName(suitIndex, rank, variant).toLowerCase()` from
      `@hanabi-live/game` (game/src/rules/card.ts). Keep only the article logic.
      Why: The local copy writes the suit display name and
      `rank === START_CARD_RANK ? "START" : rank` out again. Impact: low. Not
      done: the game's name would lowercase "START" in the double-discard text.
- [x] **Share the possessive helper with the log text** — Files:
      `packages/client-game/src/newUi/tableView.ts`,
      `packages/client-game/src/logText.ts`. Change: Export `getPossessive` from
      logText.ts, or move it to a shared module. Use it in both files in place
      of `target.endsWith("s") ? "'" : "'s"`. Why: Both files contain the same
      rule. Impact: low.

#### Motion modules (cardMotion, playMotion, scoreMotion, motion)

- [x] **Move the clue animation out of `cardMotion.ts`** — Files:
      `packages/client-game/src/newUi/cardMotion.ts`,
      `packages/client-game/src/newUi/useCardMotion.ts`. Change: Move
      `CLUE_TIMING`, `CLUE_ANIMATION_ID`, and `animateClue` (lines 1063–1221) to
      a new `clueMotion.ts`. Why: The clue rail and token drop share no code
      with card moves. cardMotion.ts is 1221 lines. Impact: medium.
- [x] **Separate the shared toss and effect primitives from the misplay
      animation** — Files: `packages/client-game/src/newUi/playMotion.ts`,
      `packages/client-game/src/newUi/cardMotion.ts`,
      `packages/client-game/src/newUi/scoreMotion.ts`. Change: playMotion.ts
      says it holds "the animation of a misplay". It also holds the primitives
      that cardMotion.ts and scoreMotion.ts import: `CARD_MOVE_ANIMATION_ID`,
      `PLAY_EFFECT_ANIMATION_ID`, the z-indexes, `PLAY_MOTION`, `TOSS_ARC`,
      `TossLook`, `DISCARD_LOOK`, `playEase`, `getTravelSeconds`,
      `raiseMovingCard`, `animateSampled`, and `getFadeBackColor`. Move the toss
      items next to `PLAY_LOOK` in cardMotion.ts (TOSS_ARC's comment already
      refers to `PLAY_LOOK`). Move `animateSampled`, `getFadeBackColor`, and the
      z-indexes to newUi/motion.ts. Why: Then `PLAY_LOOK` and `DISCARD_LOOK` sit
      together, and each module holds what its header says. Impact: medium.
- [x] **Sample paths with one constant and one formula** — Files:
      `packages/client-game/src/newUi/cardMotion.ts`,
      `packages/client-game/src/newUi/playMotion.ts`. Change: Delete
      `TOSS_ARC.pointsPerSecond`, which equals `SAMPLES_PER_SECOND` (both 60).
      Add a helper for
      `Math.max(2, Math.ceil((ms / SECOND_IN_MILLISECONDS) * perSecond))`, which
      is written in `addArc`, `addFlightShadow`, and `animateSampled`. Also
      share the arc height `4 * p * (1 - p)` between `addArc` and the shadow's
      `height`. Why: The same sampling rate and formula appear three times.
      Impact: low.
- [x] **Give `animateSampled` an options object** — Files:
      `packages/client-game/src/newUi/playMotion.ts`,
      `packages/client-game/src/newUi/scoreMotion.ts`. Change: Replace the
      positional `(element, duration, frame, delay, id, fill)` with
      `(element, duration, frame, { delay, id, fill })`. Why: Three calls in
      `glowCard` and `glowScore` pass `undefined` for `id` only to reach `fill`.
      Impact: low.
- [x] **Add one helper that ends animations by ID** — Files:
      `packages/client-game/src/newUi/cardMotion.ts`,
      `packages/client-game/src/newUi/playMotion.ts`,
      `packages/client-game/src/newUi/scoreMotion.ts`. Change: Add
      `getAnimationsById(id)` (from `document.getAnimations()`) and an
      `isCardMotion(animation)` check for
      `CARD_MOVE_ANIMATION_ID || PLAY_EFFECT_ANIMATION_ID`. Use them in
      `cardMoves`, `animateClue`, `stopPlayEffects`, `finishScoreSignals`,
      `getUnfinishedMoves`, and `addFlightShadow`. Why: The same filter by ID is
      written out 6 times. Impact: low.
- [x] **Add one overlay helper for effect layers** — Files:
      `packages/client-game/src/newUi/cardMotion.ts`,
      `packages/client-game/src/newUi/playMotion.ts`,
      `packages/client-game/src/newUi/scoreMotion.ts`,
      `packages/client-game/src/newUi/useBarMotion.ts`. Change: Add a helper
      that creates a `div` with
      `position: absolute; inset: 0; pointer-events: none` and extra styles,
      adds it to a parent, and returns it. Use it for the flight shadow, the
      scorch, `glowBox`, the glow and sheen of `glowCard`, and the mode-fade
      layer. Why: Six places repeat the same `Object.assign(el.style, …)` setup.
      Impact: low.
- [x] **Merge the two loops of `revealMovedCardMarkers`** — Files:
      `packages/client-game/src/newUi/cardMotion.ts`. Change: Write one helper
      that takes a selector, the opacity while moving, and the action on
      landing. Call it for `[data-moved-card-marker]` and for
      `[data-moving-card-face]`. Why: The two loops are the same except for the
      start opacity and the landing action (`showMarker` or clearing the
      opacity). Impact: low.
- [x] **Name the duration of a card move once** — Files:
      `packages/client-game/src/newUi/cardMotion.ts`,
      `packages/client-game/src/newUi/scoreMotion.ts`. Change: Add
      `CARD_MOVE_MILLISECONDS = CARD_ANIMATION_LENGTH_SECONDS * SECOND_IN_MILLISECONDS`.
      Use it in `animateCardMoves`, `animateDraw`, `animateReturnToDeck`, and
      `landingSeconds`. Also add a `popIn(element, small, delay)` helper for the
      scale and opacity pop that `animateClue` writes 3 times. Why: The same
      product and the same keyframes repeat. Impact: low.
- [x] **Key card positions by `CardOrder`, not by string** — Files:
      `packages/client-game/src/newUi/cardMotion.ts`,
      `packages/client-game/src/newUi/useCardMotion.ts`. Change: Make
      `CardPositions` and `MoveEffects.misplays` maps keyed by `CardOrder`, with
      a separate deck entry or key. Parse `data-card-order` once when measuring.
      Why: The callers convert with `.toString()` (`strike.order`, `dropOrder`
      twice) and compare strings to orders. Impact: low.
- [x] **Round curve points with one helper** — Files:
      `packages/client-game/src/newUi/motion.ts`. Change: Add one
      `round3(value)` and use it in `getCubicBezier` and
      `getSlideBackFadeEasing`. Do not change `SLIDE_BACK`. Why:
      `Math.round(x * 1000) / 1000` is written twice. Impact: low.
- [x] **Share the cancel-all cleanup** — Files:
      `packages/client-game/src/newUi/useBarMotion.ts`,
      `packages/client-game/src/newUi/motion.ts`. Change: Add
      `cancelAll(animations)`. Use it in the cleanups of `useReplayDrawer`,
      `useBarControlsFade`, and `useEntrance`. Why: The same loop over
      `animation.cancel()` is in three cleanups. Impact: low.
- [x] **Delete the orphan comment at the end of `useBarMotion.ts`** — Files:
      `packages/client-game/src/newUi/useBarMotion.ts`. Change: Delete line 381,
      `/** Trims a box's text to the top of its capital letters and the baseline. */`.
      It is followed by nothing. Why: It is dead text left over from a removed
      function. Impact: low.

#### Card art (card3d, brushGlyphs, cardFace)

- [x] **Share the gradient and the inset-outline drawing** — Files:
      `packages/client-game/src/newUi/card3d.ts`. Change: Add
      `getFill(context, colors, x0, y0, x1, y1)`, which returns a single color
      or a linear gradient with even stops. Use it for the face background, the
      border (`addFaceBorder`), and the label ink. Add
      `strokeInsetOutline(context, width)` for the `roundRect` that is inset by
      half a stroke, written in both `addFaceBorder` and `addFaceBevel`. Why:
      The gradient loop is written 3 times and the inset outline twice. Impact:
      low.
- [x] **Move the stroke data out of `brushGlyphs.ts`** — Files:
      `packages/client-game/src/newUi/brushGlyphs.ts`. Change: Move the
      `STROKES` table (lines 59–795) to `brushStrokes.ts`. Keep the geometry and
      `getBrushGlyph` in brushGlyphs.ts. Why: About 730 of the module's 1100
      lines are glyph data. The seam between data and geometry is clear. Impact:
      low.

#### Layout sizes (cardSizes, layoutSizes, useTableLayout, surfaces)

- [x] **Give the hand-card width an options object, and add a height-only
      variant** — Files: `packages/client-game/src/newUi/cardSizes.ts`,
      `packages/client-game/src/newUi/useTableLayout.ts`,
      `packages/client-game/src/newUi/cardSizes.test.ts`. Change: Make
      `getHandCardWidth` and `getWideLayoutRoom` take named options. Add
      `getHandCardWidthByHeight(handsHeight, numPlayers, cardsPerHand)` for the
      repeated `getHandCardWidth(Infinity, h, n, c, 0, 0, false)` (in
      `getWideLayoutRoom`, `getWideStacksHeight`, and the test). In
      useTableLayout.ts, compute `getCardsPerHand(options)` once instead of 6
      times. Why: The 7 positional numbers and booleans are hard to read at the
      call sites, and the same placeholder call is copied 3 times. Impact:
      medium.
- [x] **Hoist the hand-row constants, and fix the stale comment** — Files:
      `packages/client-game/src/newUi/cardSizes.ts`. Change: Make
      `rowOtherHeight` and `rowHeightPerWidth` module constants. Use them in
      `getHandRowHeight` and `getHandCardWidth`. Delete the comment that says
      that the imports are "not yet set when this module loads". Why: The same
      module computes `WIDE_DECK_CARD_WIDTH`, `CLUE_TOKEN_OVERHANG_PER_WIDTH`,
      and `STACKED_PLAY_AREA_OTHER_WIDTH` from the same imports when it loads,
      so the comment is wrong. The two sums are written twice. Impact: low.
- [x] **Build the status-bar button class from the bottom-bar classes** — Files:
      `packages/client-game/src/newUi/surfaces.ts`. Change:
      `STATUS_BAR_BUTTON_SHAPE_CLASS` repeats `BOTTOM_BAR_BUTTON_CLASS` without
      `tw:whitespace-nowrap` and `tw:text-game-text`, and adds the disabled
      classes. Define it as
      `${BOTTOM_BAR_BUTTON_CLASS} tw:disabled:cursor-default tw:disabled:opacity-50`.
      Then confirm with `bun run ui-screenshots --compare` that nowrap changes
      nothing. Use `BOTTOM_BAR_BUTTON_COLOR_CLASS` in `REPLAY_BAR_BUTTON_CLASS`
      in place of its inline copy. Why: Two long class strings are near copies,
      so a change to the bar's buttons must be made twice. Impact: low.

#### View functions (screenView, tableView, viewTypes, playerLog)

- [x] **Put the view types in `viewTypes.ts`** — Files:
      `packages/client-game/src/newUi/tableView.ts`,
      `packages/client-game/src/newUi/viewTypes.ts`,
      `packages/client-game/src/newUi/screenView.ts`. Change: Move `CardView`,
      `NoteMark`, `NoteBorder`, `SuitPipView`, `RankPipView`, `CardPipsView`,
      `PossibleCardsView`, `RuledOutBy`, and `TurnWarning` from tableView.ts,
      and `ShownMove` and `CluePreview` from screenView.ts, to viewTypes.ts.
      Why: viewTypes.ts says it holds the types of what the screen shows. It now
      imports half of them back from tableView.ts. Impact: low.
- [x] **Simplify the cache and the loop of `getSeats`** — Files:
      `packages/client-game/src/newUi/screenView.ts`. Change: Hoist
      `previewDeck ?? visibleState.deck` out of the loop over cards. Replace the
      20-line get-or-compute of `handCardsCache` with a small
      `getOrCompute(map, key, compute)` helper. Why: `getSeats` is 150 lines,
      and the cache bookkeeping hides the logic. Impact: low.
- [x] **Derive the deck empathy lists from one pass** — Files:
      `packages/client-game/src/newUi/screenView.ts`. Change: In
      `getDeckEmpathy`, build `possibleCards.suits` once. Derive
      `possibleSuitIndexes` from it, and call `getSuitDisplayOrder` once. Why:
      The same `possibilities.some(...)` scans run twice, and the display order
      is computed twice. Impact: low.
- [x] **Share the per-pip "ruled out" mapping** — Files:
      `packages/client-game/src/newUi/tableView.ts`. Change: In `getPipsView`,
      add a helper `ruledOutWhere(predicate)` for
      `getPipRuledOutBy(cardState.possibleCardsFromClues.filter(predicate).map(([s, r]) => ruledOut(s, r)))`.
      The suits branch and the ranks branch both use it. Why: The two branches
      copy the same 6 lines. Impact: low.
- [x] **Look up the state of a segment in one place** — Files:
      `packages/client-game/src/newUi/screenView.ts`,
      `packages/client-game/src/newUi/playerLog.ts`. Change: In
      `getMoveForTurn`, take the previous state from
      `getLogStates(state)[lastSegment]` (or a shared `getStateAtSegment`). Do
      not repeat the lookup of hypothetical states, then replay states. Why:
      Both functions merge the hypothetical's states into the replay's states by
      segment. Check that the results match before and after the turn where the
      hypothetical started. Impact: low.

#### Hooks (hooks.ts, use*.ts)

- [x] **Make `useNoteFontSize` call `useScreenScale`** — Files:
      `packages/client-game/src/newUi/hooks.ts`. Change: Replace the copied
      `useWindowSize` plus `getScreenScaleForWindow` lines with
      `useScreenScale()`. Why: The two hooks compute the same value. Impact:
      low.
- [x] **Clamp the pointer with `clamp`** — Files:
      `packages/client-game/src/newUi/useCardDrag.ts`. Change: In `zoneAt`, use
      `clamp` from complete-common in place of `Math.min(Math.max(...))`.
      Sibling modules (cardSizes.ts, playMotion.ts) already use `clamp`. Why: It
      matches the rest of the folder and reads more clearly. Impact: low.
- [x] **Find the row of a turn with one helper** — Files:
      `packages/client-game/src/newUi/useNoteRows.ts`,
      `packages/client-game/src/newUi/noteRows.ts`. Change: Add
      `getTurnRowIndex(rows, turn)` to noteRows.ts for
      `rows.findIndex((row) => row.turnText === String(turn))`, which
      `useNoteRows` writes twice. Why: The rule is in two places in the same
      hook. Impact: low.

#### Tests

- [x] **Name the test files after their modules** — Files:
      `packages/client-game/src/newUi/PlayerLog.test.ts`,
      `packages/client-game/src/newUi/cardPictures.test.ts`. Change: Rename
      PlayerLog.test.ts to `playerLog.test.ts`; it imports only
      `./playerLog.ts`, not `PlayerLog.tsx`. Rename cardPictures.test.ts to
      `card3d.test.ts`; it tests `getArtCanvas` from card3d.ts. Why: Each test
      file then matches the module that it tests. Impact: low.
- [x] **Use the mouse-button constants in the click tests** — Files:
      `packages/client-game/src/newUi/cardClicks.test.ts`. Change: Replace the
      local `LEFT = 0`, `MIDDLE = 1`, and `RIGHT = 2` with `LEFT_MOUSE_BUTTON`,
      `MIDDLE_MOUSE_BUTTON`, and `RIGHT_MOUSE_BUTTON` from `../constants.ts`.
      Why: AGENTS.md says to name each value once and refer to it everywhere.
      Impact: low.

### Classic game screen (`packages/client-game/src/oldUi`)

#### Card click and touch logic (classic copies of New UI decisions)

- [x] **Share the card click decisions with the New UI** — Files:
      `packages/client-game/src/oldUi/HanabiCardClick.ts`,
      `packages/client-game/src/oldUi/HanabiCardClickSpeedrun.ts`,
      `packages/client-game/src/oldUi/HanabiCardTouchActions.ts`,
      `packages/client-game/src/newUi/cardClicks.ts`. Change: move the pure
      functions of `newUi/cardClicks.ts` (`getCardClickCommand`,
      `getSpeedrunCommand`, `hasModifier`, `isOnlyCtrl`, `isOnlyAlt`) to the
      root of `client-game/src`. Make the classic click, speedrun, and tap
      handlers map the returned `CardCommand` to their Konva actions. First
      check two differences: classic speedrun reads the visible `card.state` and
      `hasLeftItsHand`, but the New UI reads `ongoingGame` and identities;
      classic also has checks for stack bases. Why: the two screens decide the
      same clicks with two copies of the rules, and a fix to one copy does not
      reach the other. Impact: high.
- [x] **One "no clue token" rejection** — Files:
      `packages/client-game/src/oldUi/HanabiCardClickSpeedrun.ts`,
      `packages/client-game/src/oldUi/LayoutChild.ts`. Change: call
      `rejectClueTokenAction` from `LayoutChild.dragEnd` instead of repeating
      the error sound and `cluesNumberLabelPulse.play()` inline. Why: there are
      two copies of one feedback. Impact: low.
- [x] **Call the mouse handlers directly** — Files:
      `packages/client-game/src/oldUi/HanabiCard.ts`,
      `packages/client-game/src/oldUi/HanabiCardMouse.ts`. Change: delete the
      class fields
      `registerMouseHandlers = HanabiCardMouse.registerMouseHandlers` and
      `setCursor`. Make them plain functions that take the card
      (`registerMouseHandlers(card)`) instead of `this:` functions. Why: the
      fields only forward calls, and the `this` binding makes the code and tests
      (`registerMouseHandlers.call(card)`) harder to read. Impact: low.
- [x] **Simplify the hand checks in HanabiCardMouse** — Files:
      `packages/client-game/src/oldUi/HanabiCardMouse.ts`. Change: in
      `checkForHypoEmpathy`, replace the index loop over the starting hand that
      compares `_id` with `card.layout.parent === hand`. Replace the nested
      loops that hide arrows in `dragStart` with `.some`. Why: the code is
      shorter and does not depend on Konva's private `_id`. Impact: low.

#### Card drawing (HanabiCard, HanabiCardInit, Deck)

- [x] **One rule for when note marks show** — Files:
      `packages/client-game/src/oldUi/HanabiCard.ts`,
      `packages/client-game/src/newUi/tableView.ts`. Change: `showCardElements`
      and `getBareName` repeat
      `note.X && !showsEmpathy && !isCardPlayed && !isCardDiscarded && !finished`
      six times. Put it in one private `showsNoteMarks()`, or share the New UI's
      `showsNoteMarks` and `NOTE_MARKS` from a root module. Why: six copies of
      one condition, and the New UI has its own copy too. Impact: medium.
- [x] **One helper to fill a shape with suit colors** — Files:
      `packages/client-game/src/oldUi/HanabiCard.ts`,
      `packages/client-game/src/oldUi/HanabiCardInit.ts`. Change:
      `HanabiCard.setDirectionArrow` and `HanabiCardInit.setInvertedSign` both
      build the fill (a linear gradient from `getEvenColorStops`,
      `fillPriority`) for a suit with many colors. Extract
      `fillWithSuitColors(shape, suit, top, bottom)`. Why: duplicated gradient
      code. Impact: medium.
- [x] **Factories for the corner and center icons** — Files:
      `packages/client-game/src/oldUi/HanabiCardInit.ts`. Change:
      `ddaIndicatorTop` and `trashMiniIndicatorTop` differ only in their image.
      `ddaIndicatorBottom`, `trashMiniIndicatorBottom`, and `criticalIndicator`
      are almost the same. `questionMark` and `exclamationMark` differ only in
      their image. Replace them with `cornerIcon(image, position)` and
      `largeIcon(image)`. Why: removes about five copies of Konva.Image configs.
      Impact: medium.
- [x] **Keep the pips in one `Pips` field** — Files:
      `packages/client-game/src/oldUi/HanabiCard.ts`,
      `packages/client-game/src/oldUi/HanabiCardInit.ts`,
      `packages/client-game/src/oldUi/Pips.ts`,
      `packages/client-game/src/oldUi/Deck.ts`. Change: HanabiCard keeps seven
      separate pip fields, but `Deck` already keeps `pips: Pips`. Give
      HanabiCard one `pips: Pips` field. Type `cachedPips` as `Omit<Pips, ...>`
      instead of copying the fields. Move the exported `updatePip` (which
      `Deck.ts` uses) from `HanabiCard.ts` to `Pips.ts`. Why: the same shape is
      written in three places. Impact: low.
- [x] **One play-stack lookup** — Files:
      `packages/client-game/src/oldUi/HanabiCard.ts`,
      `packages/client-game/src/oldUi/reactive/views/cardLayoutView.ts`,
      `packages/client-game/src/oldUi/misplayAnimation.ts`. Change:
      `animateToPlayStacks` and `animateToDiscardPile` repeat three
      `assertDefined` suit lookups. The other files repeat
      `globals.elements.playStacks.get(globals.variant.suits[i]!)!`. Add
      `getPlayStack(suitIndex)` (and `getCardSuit`). Why: the same lookup and
      assertions are copied many times. Impact: low.
- [x] **Small cleanups in HanabiCard** — Files:
      `packages/client-game/src/oldUi/HanabiCard.ts`,
      `packages/client-game/src/oldUi/convert.ts`. Change: remove the second
      hypothetical check in `isMorphed()` and the `?? undefined` in
      `getSuitToShow`. Use `.some` in `shouldShowNoteIndicator`. Only HanabiCard
      uses `convert.ts` (`suitIndexToSuit`, `suitToSuitIndex`), so inline its
      two functions and delete the file. Why: dead branches and a one-user
      module. Impact: low.

#### Store observers

- [x] **One "watch a store value" helper** — Files:
      `packages/client-game/src/oldUi/turn.ts`,
      `packages/client-game/src/oldUi/restart.ts`,
      `packages/client-game/src/oldUi/serverUpdates.ts`,
      `packages/client-core/src/reducedMotionCache.ts`. Change:
      `turn.observeSentMove`, `restart.observePending`, and
      `serverUpdates.observeConnections` and `observeVotes` each subscribe, keep
      the previous value, and call a function on change. Replace them with one
      `observeStoreValue(select, onChange)`. Why: four or five copies of the
      same subscribe-and-compare code. Impact: medium.
- [x] **Set the restart button's visibility in one place** — Files:
      `packages/client-game/src/oldUi/reactive/views/replayView.ts`,
      `packages/client-game/src/oldUi/reactive/views/hypotheticalView.ts`,
      `packages/client-game/src/oldUi/reactive/StateObserver.ts`. Change:
      `replayView.onRestartChanged` and
      `hypotheticalView.onActiveOrAmLeaderChanged` both set `restartButton`
      visibility with equivalent formulas. Keep one observer. Why: two writers
      of one value can disagree after a future edit. Impact: medium.
- [x] **Set the second timer's visibility in one place** — Files:
      `packages/client-game/src/oldUi/timer.ts`,
      `packages/client-game/src/oldUi/reactive/views/pauseView.ts`,
      `packages/client-game/src/oldUi/reactive/views/replayView.ts`. Change:
      `timer2` visibility is set in `timer.updateTimerDisplays`
      (`showsSecondTimer()`), `pauseView.onChanged`
      (`!paused && showsSecondTimer()`), and `replayView` (`hide()`). Add one
      `updateSecondTimerVisibility()` that includes the pause, and call it from
      all three. Why: `timer.draw()` ignores the pause, so the result depends on
      which writer ran last. Impact: medium.
- [x] **Clean up StateObserver** — Files:
      `packages/client-game/src/oldUi/reactive/StateObserver.ts`,
      `packages/client-game/src/oldUi/reactive/views/statsView.ts`,
      `packages/client-game/src/oldUi/reactive/views/turnView.ts`. Change: make
      `subAfterInit` call `sub` instead of copying its object-building. Change
      the `statsView.onMaxTurnsChanged` subscription from `sub` with a manual
      `visibleState` check to `subAfterInit`. Read `s.finished` in the replay
      button selector instead of `globals.state.finished`. Use `globals.variant`
      instead of `getVariantByRecipe(s.metadata.options.variantRecipe)` in
      `onMaxTurnsChanged` and `turnView.shouldEnableBottomDeckBlindPlay`. Why:
      duplicated code, and a selector that reads state outside its argument.
      Impact: low.
- [x] **Drop the wrapper selectors** — Files:
      `packages/client-game/src/oldUi/reactive/views/hypotheticalView.ts`,
      `packages/client-game/src/oldUi/reactive/views/turnView.ts`,
      `packages/client-game/src/oldUi/reactive/StateObserver.ts`. Change:
      `shouldShowHypoControls`, `shouldShowToggleDrawnCards`, and
      `shouldShowYourTurnIndicator` only forward `controlsHypothetical`,
      `canToggleDrawnCards`, and `isOurTurnInOngoingGame`. Call the root
      functions in StateObserver directly. Why: needless indirection. Impact:
      low.
- [x] **Merge the two animateFast resets** — Files:
      `packages/client-game/src/oldUi/reactive/views/initView.ts`,
      `packages/client-game/src/oldUi/reactive/views/animateFastView.ts`.
      Change: `onInitializationChanged` and `onObserversFinished` both reset
      `animateFast`. Keep one. Why: two places own one flag. Impact: low.

#### Card subscriptions (cardsView)

- [x] **One `withCard` helper in cardsView** — Files:
      `packages/client-game/src/oldUi/reactive/views/cardsView.ts`. Change:
      `updateBorder`, `updatePips`, `updateCardVisuals`, `checkNoteDisproved`,
      and `updateCardStatus` each call `getCardOrStackBase`, call one method,
      and then `batchDraw`. Replace them with `withCard(order, fn)`. Make `sub`
      reuse `subFullState`. In `onMorphedIdentitiesChanged`, check for
      `undefined` before the `!` assertions, not after them. Why: five
      near-copies, and assertions that come before their check. Impact: medium.
- [x] **One function to release card subscriptions** — Files:
      `packages/client-game/src/oldUi/UiGlobals.ts`,
      `packages/client-game/src/oldUi/HanabiUi.ts`. Change:
      `releaseSubscriptions` and `HanabiUi.rebuildGameUi` both loop over
      `cardSubscriptions` to unsubscribe. Extract `releaseCardSubscriptions()`.
      Why: duplicated cleanup. Impact: low.

#### Views that copy root or New UI logic

- [x] **Share the turn warning with the New UI** — Files:
      `packages/client-game/src/oldUi/reactive/views/currentPlayerAreaView.ts`,
      `packages/client-game/src/newUi/tableView.ts`. Change: the classic chain
      of warnings (cannot clue, cannot discard, locked, double discard) repeats
      `tableView.getTurnWarning`. Move the decision to the root and map its
      result to classic text. First check the difference in H-Group gating.
      Collapse the two branches that set the y of `text1` and `text2` the same
      way. Why: two copies of one game rule. Impact: medium.
- [x] **One rule for bottom-deck blind plays** — Files:
      `packages/client-game/src/oldUi/Deck.ts`,
      `packages/client-game/src/oldUi/reactive/views/turnView.ts`,
      `packages/client-game/src/newUi/viewerActions.ts`. Change:
      `Deck.canDragDeck`, `turnView.shouldEnableBottomDeckBlindPlay`, and the
      New UI's `deckPlayable` each decide the same rule. Use one root function.
      In `Deck.dragEnd`, compute the order (`getTotalCardsInDeck - 1`) once for
      the play and discard branches. Its comment says it was "copy-pasted from
      LayoutChild.dragEnd", so share that code. Why: three copies of one rule.
      Impact: medium.
- [x] **Use `formatPace` in statsView** — Files:
      `packages/client-game/src/oldUi/reactive/views/statsView.ts`,
      `packages/client-core/src/statFormat.ts`. Change:
      `onPaceOrPaceRiskChanged` formats the pace by hand. Call `formatPace`. In
      `onEfficiencyChanged`, measure the label width once, not once for `width`
      and again for `effLabelSize`. Why: duplicated formatting and duplicated
      work. Impact: low.
- [x] **Small cleanups in the views** — Files:
      `packages/client-game/src/oldUi/reactive/views/turnView.ts`,
      `packages/client-game/src/oldUi/reactive/views/gameInfoView.ts`,
      `packages/client-game/src/oldUi/reactive/views/replayView.ts`,
      `packages/client-game/src/oldUi/LayoutChild.ts`. Change: in
      `turnView.onLastClueTypeChanged`, replace the switch with
      `setColor(last !== "color")` and `setRank(last !== "rank")`. In
      gameInfoView, delete the unused `strikeSquare` lookup and read the store
      settings once in `onScoreOrMaxScoreChanged`. In
      `replayView.onSegmentChanged`, swap the names `onFirstSegment` and
      `onFinalSegment`: they say the opposite of what they hold. In
      `LayoutChild.continueDragAction`, merge the play and discard cases, which
      are almost the same. Why: dead code, wrong names, and duplication. Impact:
      low.

#### Animations and tweens

- [x] **One "skip decorative animation" check** — Files:
      `packages/client-game/src/oldUi/reactive/views/cardLayoutView.ts`,
      `packages/client-game/src/oldUi/misplayAnimation.ts`,
      `packages/client-game/src/oldUi/reactive/views/deckView.ts`,
      `packages/client-game/src/oldUi/ActionLog.ts`,
      `packages/client-game/src/oldUi/PlayStack.ts`. Change: the test
      `animateFast || reducedMotion || (replay without areReplayAnimationsOn)`
      is written out six times. Move it to one helper in `konvaHelpers.ts`. Why:
      the reduced-motion rule should come from one place. Impact: medium.
- [x] **One `stopTween` helper** — Files:
      `packages/client-game/src/oldUi/LayoutChild.ts`,
      `packages/client-game/src/oldUi/CardLayout.ts`,
      `packages/client-game/src/oldUi/PlayStack.ts`,
      `packages/client-game/src/oldUi/reactive/views/gameInfoView.ts`,
      `packages/client-game/src/oldUi/arrows.ts`,
      `packages/client-game/src/oldUi/reactive/views/currentPlayerAreaView.ts`,
      `packages/client-game/src/oldUi/reactive/views/replayView.ts`,
      `packages/client-game/src/oldUi/misplayAnimation.ts`,
      `packages/client-game/src/oldUi/ActionLog.ts`,
      `packages/client-game/src/oldUi/konvaHelpers.ts`. Change:
      `tween.destroy(); tween = undefined` is repeated ten or more times. Add
      `stopTween(node)` and `LayoutChild.stopTweens()`. In PlayStack, delete the
      `onFinish` that destroys a tween that `animate` already destroyed. Why:
      repeated code and a double destroy. Impact: medium.
- [x] **Build the attributes once in `animate`** — Files:
      `packages/client-game/src/oldUi/konvaHelpers.ts`. Change: `animate`
      repeats its block of per-property `if`s for the fast path and for the
      tween config. Build the attributes once, then `setAttrs` them or spread
      them into the tween. Why: two copies that must stay in step. Impact:
      medium.
- [x] **One path for the shared replay direction images** — Files:
      `packages/client-game/src/oldUi/reactive/views/replayView.ts`,
      `packages/client-game/src/oldUi/Elements.ts`,
      `packages/client-game/src/oldUi/drawUi.ts`. Change:
      `playSharedReplayTween` has identical branches for backward and forward,
      and `Elements` keeps a separate `*Tween` field for each. Pick the image,
      keep its tween in one field, and use one code path. In
      `drawExtraAnimations`, make the two images from one config. Why:
      duplicated branches. Impact: low.
- [x] **Share the misplay particle numbers with the New UI** — Files:
      `packages/client-game/src/oldUi/misplayAnimation.ts`,
      `packages/client-game/src/newUi/playMotion.ts`,
      `packages/client-game/src/misplayConfig.ts`. Change: the sparks, smoke,
      and rays (sizes 0.22 to 0.55, 0.12, 0.18, 0.5 to 0.88, 0.06 + 0.18, 0.55,
      0.42 to 0.65, 0.04, 0.35 and 1.4, gravity 0.28, radius 0.02 to 0.04, 0.7
      to 1.2) appear in both files. Move them to `misplayConfig.ts`. Why:
      AGENTS.md says to name a value once, and the two screens can drift apart.
      Impact: medium.
- [x] **Share the stack-complete spark math with the New UI** — Files:
      `packages/client-game/src/oldUi/stackCompleteAnimation.ts`,
      `packages/client-game/src/newUi/scoreMotion.ts`,
      `packages/client-game/src/effectConfig.ts`. Change: `addBurst` (spread
      -0.12 to 0.12, speed 0.75 to 1.05, lag 0.12, twinkle `t * 40`,
      `0.75 + 0.25`, `fall * 0.8`, 0.7) repeats the spark code in
      `scoreMotion.ts` near lines 852 to 879. Move the numbers to
      `effectConfig.ts` and the math to one pure function. Why: the same effect
      is written twice. Impact: medium.
- [x] **Name the firework numbers** — Files:
      `packages/client-game/src/oldUi/fireworks.ts`. Change: use
      `SECOND_IN_MILLISECONDS` instead of `frame.time / 1000`. Name the sheen
      numbers (0.8, 1.2, 0.85, `cardW / 4`) and the rocket streak opacity 0.85.
      Make `[globals.layers.card, globals.layers.UI]` the default layers of
      `timeline.play`, which five calls repeat. Why: magic numbers and repeated
      arguments. Impact: low.
- [x] **One pulse factory** — Files: `packages/client-game/src/oldUi/drawUi.ts`.
      Change: `cluesNumberLabelPulse` and `sharedReplayLeaderLabelPulse` are
      both a `Konva.Tween` with `CARD_ANIMATION_LENGTH_SECONDS`, `EaseInOut`,
      and an `onFinish` that calls `reverse()`. Add
      `newPulse(node, attrs, layer)`. Why: duplicated tween setup. Impact: low.

#### Buttons and controls

- [x] **One base for the buttons** — Files:
      `packages/client-game/src/oldUi/controls/Button.ts`,
      `packages/client-game/src/oldUi/ColorButton.ts`,
      `packages/client-game/src/oldUi/RankButton.ts`,
      `packages/client-game/src/oldUi/controls/Checkbox.ts`. Change: all four
      repeat the background Rect (`BUTTON_CORNER_RADIUS`, `BUTTON_OPACITY`), the
      mousedown, mouseout, and mouseup press highlight, `resetButton`,
      `pressed`, and `setPressed`. Make ColorButton and RankButton extend
      `Button` (or a shared base), and give Checkbox the same press-highlight
      helper. Why: four copies of the button behavior. Impact: high.
- [x] **Inherit the tooltip fields** — Files:
      `packages/client-game/src/oldUi/controls/StrikeSquare.ts`,
      `packages/client-game/src/oldUi/controls/StrikeX.ts`,
      `packages/client-game/src/oldUi/controls/Button.ts`,
      `packages/client-game/src/oldUi/controls/Checkbox.ts`,
      `packages/client-game/src/oldUi/controls/TimerDisplay.ts`. Change: make
      StrikeSquare extend `RectWithTooltip` and StrikeX extend
      `ImageWithTooltip`, instead of declaring `tooltipName` and
      `tooltipContent` again. Share the fields in the other three as well. Why:
      the fields are declared again in each class. Impact: low.
- [x] **Pass the slide positions to the constructor** — Files:
      `packages/client-game/src/oldUi/controls/SlidableGroup.ts`,
      `packages/client-game/src/oldUi/controls/EnterHypoButton.ts`,
      `packages/client-game/src/oldUi/drawUi.ts`,
      `packages/client-game/src/oldUi/drawReplayArea.ts`. Change: both classes
      declare no-op `setLeft`, `setCenter`, and `setRight` fields, which
      `drawUi` (lowerClueArea, clueAreaDisabled) and `drawReplayArea`
      (enterHypoButton) replace with `this:` closures. Pass the left, center,
      and right x positions to the constructor, and implement the methods once.
      Why: there are six closures, and the placeholder methods do nothing until
      something assigns them. Impact: low.
- [x] **One font-size search** — Files:
      `packages/client-game/src/oldUi/controls/FitText.ts`,
      `packages/client-game/src/oldUi/fitFontSize.ts`. Change: `FitText.resize`
      repeats the binary search of `fitFontSize`, with an inline
      `tolerance = 0.5` instead of `FONT_SIZE_TOLERANCE`. Use one search helper.
      Why: duplicated algorithm and constant. Impact: medium.
- [x] **Small cleanups in the controls** — Files:
      `packages/client-game/src/oldUi/MultiFitText.ts`,
      `packages/client-game/src/oldUi/controls/Arrow.ts`,
      `packages/client-game/src/oldUi/NameFrame.ts`. Change:
      `MultiFitText.reset` repeats `refreshText`, and its animateFast and replay
      condition in `setMultiText` does nothing because FullActionLog calls
      `refreshText` itself. Arrow's constructor sets `pointingTo` and `tween`
      again after their initializers. Build NameFrame's `leftLine` and
      `rightLine` from one config. Why: redundant code. Impact: low.

#### Action log

- [x] **Give FullActionLog the whole log at once** — Files:
      `packages/client-game/src/oldUi/FullActionLog.ts`,
      `packages/client-game/src/oldUi/MultiFitText.ts`,
      `packages/client-game/src/oldUi/reactive/views/logView.ts`,
      `packages/client-game/src/oldUi/drawUi.ts`. Change: `logView` rebuilds the
      log with `reset()` and then `addMessage` for each entry, which refreshes
      once per message while the log is open. Replace the buffer,
      `needsRefresh`, and MultiFitText history with `setLog(lines)`, which keeps
      the last `MAX_LINES` lines overall and for each player. Share the
      stageFade open and close click handler that `showPlayerActions` and
      `drawActionLog` both write. Why: less state, and much less redraw work.
      Impact: medium.

#### Layout code (drawUi, drawHands, drawReplayArea)

- [x] **One helper for arrow clicks on labels** — Files:
      `packages/client-game/src/oldUi/drawUi.ts`. Change:
      `on("click tap", (event) => { arrows.click(event, X); })` is written about
      14 times (score, max score, plays, clues, pace, efficiency, min
      efficiency, discard area). The turn label and the turn number repeat the
      same left-click and right-click handler. Add `onArrowClick(node, target)`
      and one `turnClick` handler. Why: repeated closures. Impact: medium.
- [x] **Name the hidden-score condition once** — Files:
      `packages/client-game/src/oldUi/drawUi.ts`. Change:
      `!globals.variant.throwItInAHole || (!globals.state.playing && !globals.state.shadowing)`
      is written three times, and its opposite twice (the plays labels and the
      "?" marks). Compute it once at the top of `drawScoreArea`. Why: five
      copies of one rule. Impact: low.
- [x] **Build the clue target buttons in one function** — Files:
      `packages/client-game/src/oldUi/drawUi.ts`. Change: the blocks that fill
      `clueTargetButtonGroup` and `clueTargetButtonGroup2` differ only in the
      button count and the player offset (`+ i + 1` or `+ i`). Use one
      `drawClueTargetButtons(count, offset)`. Use `.find` for the "first suit
      that matches this color" loop. Compute the color row width and rank row
      width with one `rowWidth(n)`. Why: duplicated blocks. Impact: medium.
- [x] **One dialog builder** — Files:
      `packages/client-game/src/oldUi/drawUi.ts`. Change: `drawPauseArea` and
      `drawRestartArea` repeat the centered group, the `surfaceArea` Rect, and
      the title Text. Add `drawDialog(size, title)`. In `drawDiscardArea`,
      spread one shared geometry into the three rectangles that copy
      `DISCARD_AREA` x, y, w, and h. Why: duplicated configs. Impact: low.
- [x] **Read the settings once in drawUi and narrow its module state** — Files:
      `packages/client-game/src/oldUi/drawUi.ts`. Change:
      `store.getState().session.settings.keldonMode` is read again in many draw
      functions, and `drawPlayStacks` calls `getTotalCardsInDeck` inside its
      loop. Read the settings once in `drawUi` and pass them on. The
      module-level `let` values (`winW`, `winH`, `actionLogValues`,
      `deckValues`, `scoreAreaValues`, `clueAreaValues`, and others) carry
      layout between the draw functions. Return the values or pass them in a
      layout object. Why: mutable module state ties the draw order together.
      Impact: medium. Partly done: the settings are read once. The other module
      `let` values stay.
- [x] **Build only the current Keldon layout in drawHands** — Files:
      `packages/client-game/src/oldUi/drawHands.ts`. Change: `drawHands` builds
      `handPos` for all four player counts, changes 20 entries by index for
      `oneExtraCard`, and then uses only `handPos[numPlayers]`. Build only the
      current layout, and treat a missing `rot` as 0 instead of writing `rot: 0`
      and `h: keldonHandH` on almost every entry. Replace `isHandReversed` with
      `j === 0 || !keldonMode`, and compute `j` with a modulo. Why: much less
      code in the largest layout function. Impact: medium.
- [x] **Build the replay buttons in a loop** — Files:
      `packages/client-game/src/oldUi/drawReplayArea.ts`. Change: the four
      replay buttons repeat their config, and only the image and the handler
      change. Make them in a loop over `[images, handler]`. Wrap the back and
      forward handlers in one guard against accidental double clicks. "Pause
      Shared Turns" and "Use Shared Turns" differ only in their text, and the
      two shuttles share most of their config. Why: duplicated blocks. Impact:
      low.
- [x] **One final-segment helper for the replay bar** — Files:
      `packages/client-game/src/oldUi/replay.ts`. Change:
      `segmentFromBarPosition`, `shuttleDragBound`, and `positionReplayShuttle`
      each read `globals.state.ongoingGame.turn.segment!` with a different guard
      (`<= 0`, `> 0`, `undefined || 0 → 1`). `positionReplayShuttle` also
      repeats `shuttleTrack`'s math with relative positions. Add one step helper
      and use `shuttleTrack` everywhere. Use `Math.sign` in `barScroll`, and
      make `smaller` a `const` in `adjustShuttles`. Why: three versions of one
      calculation. Impact: low.

#### Clues, timers, tooltips, and chat

- [x] **One function for the selected clue** — Files:
      `packages/client-game/src/oldUi/clues.ts`. Change: `checkLegal` and `give`
      both pick `clueTargetButtonGroup` or `clueTargetButtonGroup2` by
      `hypothetical`, then read the pressed player and clue buttons. Extract
      `getSelectedClue()`. Why: duplicated selection code. Impact: low.
- [x] **Add `CardLayout.getCards()`** — Files:
      `packages/client-game/src/oldUi/CardLayout.ts`,
      `packages/client-game/src/oldUi/clues.ts`,
      `packages/client-game/src/oldUi/cluePreview.ts`,
      `packages/client-game/src/oldUi/PlayStack.ts`. Change:
      `children.map((child) => (child as unknown as LayoutChild).card)` and
      `children[i] as unknown as LayoutChild` are repeated. Add typed
      `getCards()` and `getLayoutChildren()`. Inline the single-use
      `animateToLayout` closure. Why: removes repeated unsafe casts. Impact:
      low.
- [x] **One check for whether timers show** — Files:
      `packages/client-game/src/oldUi/timer.ts`,
      `packages/client-game/src/oldUi/drawUi.ts`. Change:
      `timeControl === undefined && !showTimerInUntimed` is in both `drawTimers`
      and `setCurrentPlayerTooltip`. `drawTick` repeats the "our turn" test of
      `showsSecondTimer`.
      `millisecondsToClockString(clock.getPlayerTime(activePlayerIndex)!)` is
      written twice. Share each one. Why: duplicated rules. Impact: low.
- [x] **Tidy konvaTooltips** — Files:
      `packages/client-game/src/oldUi/konvaTooltips.ts`,
      `packages/client-game/src/oldUi/controls/NodeWithTooltip.ts`. Change: the
      `assertDefined(element.tooltipName, ...)` message is written four times.
      Use one helper, or make `tooltipName` required. `setActiveHover` checks
      `globals.activeHover !== undefined` twice in a row. Why: repeated code.
      Impact: low. Partly done: the two checks in `setActiveHover` stay, because
      a mouseout can run between them.
- [x] **One reader for the chat window position** — Files:
      `packages/client-game/src/oldUi/chatWindow.ts`. Change: `onmove` and
      `resizemove` both parse `dataset["x"]` and `dataset["y"]` with
      `parseFloatSafe`. Extract `getDataPosition(element)`. Why: duplicated
      parsing. Impact: low.
- [x] **Delete empty sections in constants.ts** — Files:
      `packages/client-game/src/oldUi/constants.ts`. Change: delete the empty
      section headers ("Statistics", "Mouse buttons"). Why: they are dead
      comments. Impact: low.

#### Tests

- [x] **One fake-card builder in the HanabiCardMouse tests** — Files:
      `packages/client-game/src/oldUi/HanabiCardMouse.test.ts`. Change: four
      tests build the same fake card (`_id`, `state.location`, `layout.parent`,
      an `on` that stores handlers in a Map) and the same hand
      (`children: [{ card }]`, `setEmpathy`). Extend `makeCard` to return the
      card, the hand, and the handlers. Why: about 100 lines of copied setup.
      Impact: medium.
- [x] **Shorter setup in the speedrun tests** — Files:
      `packages/client-game/src/oldUi/HanabiCardClickSpeedrun.test.ts`. Change:
      the `[["color", 0], ["rank", 2]]` table is written four times, and
      `Object.assign(globals, { state: { ongoingGame, replay: { segment, hypothetical } } })`
      five times. The MouseEvent literal repeats `click()`. Use one
      `CLUE_BUTTONS` constant, a `setGame(ongoingGame, segment)` helper, and
      `click()`. Why: copied setup. Impact: low.

### Game client core (`packages/client-game/src`, reducers, types, tests)

#### Reducers

- [x] **Merge the duplicate note cases in `stateReducer`** — Files:
      `packages/client-game/src/reducers/stateReducer.ts`. Change: Fold
      `case "receiveNote"` into the
      `"setEnergyModifier" | "editNote" | "noteList" | "noteListPlayer"` case
      group. Both bodies call `notesReducer(snapshot(state.notes), action, …)`
      the same way. Why: The two blocks are identical. Impact: low.
- [x] **Rebuild the finished game with `loadGameActions`** — Files:
      `packages/client-game/src/reducers/stateReducer.ts`. Change: In
      `case "gameFinished"`, after `playing`/`shadowing` become false, call
      `loadGameActions(state, action.actions)`. Then delete the copy of
      `getInitialGameState` + `reduceGameActions` + the
      `ongoingGame`/`visibleState`/`replay.states`/`replay.actions` assignments.
      Why: This block is a copy of `loadGameActions`. The only extra step,
      `updateCardIdentities`, does no harm after `cardIdentities` arrived.
      Impact: medium.
- [x] **One builder for a new `SharedReplayState`** — Files:
      `packages/client-game/src/reducers/stateReducer.ts`,
      `packages/client-game/src/test/` (new helper), `hypotheticalExit.test.ts`,
      `replaySpectatorHypothetical.test.ts`, `reducers/replayReducer.test.ts`,
      `reducers/stateReducer.test.ts`. Change: Add one function that returns a
      `SharedReplayState` with `restartDeclined: []` and the three hypothetical
      fields undefined. Callers pass only segment, leader, amLeader,
      useSharedSegments, replayStartedAt, spoilerFree, and canPlayAgain. Use it
      in `init` and `gameFinished`. Why: The full 11-field literal is written in
      2 places in the reducer and in about 10 places in tests
      (`grep 'replayStartedAt: "'` finds 10). Each new field must be added to
      all of them. Impact: medium.
- [x] **Factor the repeated checks in `replayReducer`** — Files:
      `packages/client-game/src/reducers/replayReducer.ts`,
      `packages/client-game/src/reducers/stateReducer.ts`. Change: Add
      `assertSegment(action)`, which does the `Number.isSafeInteger` + `< 0`
      checks now copied in `replayEnter`, `replaySharedSegment`, and
      `replaySegment`. Also add `getShared(state, actionType)`, which asserts
      "…but we are not in a shared replay." This check is now written 5 times in
      `replayReducerFunction`, again in `getHypothetical`/`setHypothetical`, and
      in `stateReducer` `sharedReplayState`. Why: The same validation and error
      text appear about 10 times. Impact: medium.
- [x] **Share the "replace or add an author's note" logic** — Files:
      `packages/client-game/src/reducers/notesReducer.ts`. Change: Make one
      `upsertAuthorNote(notes, order, note)` and use it in `editNote` (the
      spectator branch) and in `receiveNote`. Also make one
      `setOurNotes(notes, variant, texts)` for the parse loops in
      `noteListPlayer` and in the spectator copy inside `noteList`. Why: Both
      pairs are copy-pasted find/replace/push loops. Impact: low.
- [x] **Tidy small redundancies in `notesReducer`** — Files:
      `packages/client-game/src/reducers/notesReducer.ts`. Change:
      `noteHasMeaning` calls `noteEqual(noteWithoutText(note), …)`, but
      `noteEqual` already strips the text, so remove the extra call. In
      `splitCommaLists`, iterate the `segments` array that is already computed
      instead of calling `keyword.split(",")` again. Why: The work is done
      twice. Impact: low.
- [x] **Make the 11 note flag checks one table** — Files:
      `packages/client-game/src/reducers/notesReducer.ts`,
      `packages/client-game/src/abbreviations.ts`. Change: In
      `abbreviations.ts`, export one `NOTE_FLAG_KEYWORDS` record that maps each
      `CardNote` flag (`chopMoved`, `finessed`, …) to its keyword list. Build
      `ALL_RESERVED_NOTES` from its values. In `parseNote`, map over the record
      instead of the 11 `checkNoteKeywordsForMatch` lines plus the 12 named
      imports. Why: A new note flag now needs edits in 4 places. A table removes
      about 30 lines. Impact: medium.
- [x] **Remove the copied "!" prefix handling in `noteIdentity`** — Files:
      `packages/client-game/src/reducers/noteIdentity.ts`. Change: Add one
      `splitNegation(segment)` that returns `{ isNegative, positive }`. Use it
      in `isIdentityKeyword`, `getCardIdentitiesFromKeyword`, and
      `spaceIdentityKeyword`. In `parseRank`, use `START_NOTE_LETTER` instead of
      `START_CARD_RANK_LABEL.toLowerCase()`, and drop the useless
      `?? undefined`. In `suitFirst`, use the existing
      `extractSuitText`/`extractRankText`. Why: There are three copies of the
      same split-and-trim, and a constant is spelled twice. Impact: low.
- [x] **Cache the compiled identity `RegExp` in one place** — Files:
      `packages/client-game/src/identityNotePattern.ts`,
      `packages/client-game/src/reducers/noteIdentity.ts`. Change: Have
      `getIdentityNotePattern` cache and return a `RegExp`, since its pattern is
      already all lowercase. Delete `identityPatterns`/`identityPattern()` in
      `noteIdentity.ts`, and the no-op `.toLowerCase()` on the pattern in
      `parseIdentity`. Also share the rank-string list that
      `createRankAlternation` and `createSquishPattern` both build. Why: There
      are two caches (string, then RegExp) for one value, and duplicated
      list-building code. Impact: low.
- [x] **Move `isChopMovedByTurn` and `noteEqual`/`noteHasMeaning` out of the
      reducer file** — Files:
      `packages/client-game/src/reducers/notesReducer.ts`,
      `packages/client-game/src/noteShortcuts.ts`,
      `packages/client-game/src/clueChopMove.ts`. Change: Put `parseNote` and
      its helpers (`getNoteKeywords`, `splitTrailingMarks`, `splitCommaLists`,
      `noteEqual`, `noteHasMeaning`, `isChopMovedByTurn`) in a `noteParse.ts`
      beside `noteSections.ts`. Keep only the reducer in `notesReducer.ts`. Why:
      Non-reducer modules import parsing from a reducer file, which has 360
      lines on two separate concerns. Impact: low.

#### Hypotheticals

- [x] **Replace the hand-written `HypotheticalActionIntent` with the generated
      `ClientAction`** — Files:
      `packages/client-game/src/hypotheticalPlanning.ts`,
      `packages/client-game/src/hypothetical.ts`,
      `packages/client-game/src/planClientHypotheticalAction.ts`,
      `packages/client-game/src/replayHypothetical.ts`. Change: Delete
      `HypotheticalActionIntent` and type the intent as `ClientAction`
      (`types/ClientAction.ts`). `sendHypotheticalAction` already passes a
      `ClientAction` into it. Why: The type copies the generated
      `playerActionSchema` union by hand (play/discard/clue), which AGENTS.md
      forbids. Impact: medium.
- [x] **Fold `planClientHypotheticalAction.ts` into `planHypotheticalAction`** —
      Files: `packages/client-game/src/planClientHypotheticalAction.ts`,
      `packages/client-game/src/hypotheticalPlanning.ts`,
      `packages/client-game/src/planClientHypotheticalAction.test.ts`,
      `packages/client-game/src/hypotheticalPlanning.test.ts`. Change: In
      `planHypotheticalAction`'s `cardAt`, when the bottom card has no view, use
      `getInitialCardState` as a fallback. Then delete the adapter module, which
      repeats the `isBottomDeckAction` condition, and move its tests next to the
      planner's tests. Those tests have their own copies of `makeContext` and
      `applyPlan`. Why: This removes a 43-line module whose only job is a
      condition that the planner checks again. It also merges two test files
      that duplicate their fixtures. Impact: medium.
- [x] **One helper for "own hypothetical → dispatch, leader → send control"** —
      Files: `packages/client-game/src/hypothetical.ts`. Change: Add
      `applyToHypothetical(ownAction, control)`. Use it in `endHypothetical`,
      `sendHypotheticalBack`, `toggleRevealed`, and
      `sendHypotheticalActionsToServer`, which each branch on
      `ownHypothetical !== undefined` / `shared?.amLeader`. Also merge the
      identical `hypotheticalStart` dispatches in `startHypothetical` and
      `startSharedHypothetical` (and in
      `replayHypothetical.startReplayHypothetical`) into one
      `dispatchHypotheticalStart(shared, actions = [])`. Why: The same
      control-flow shape is written 4 times, and the start action 3 times.
      Impact: medium.
- [x] **Name the blank card identity once** — Files:
      `packages/client-game/src/hypotheticalState.ts`,
      `packages/client-game/src/hypothetical.ts`,
      `packages/client-game/src/hypotheticalPlanning.ts`,
      `packages/client-game/src/reducers/noteIdentity.ts`,
      `packages/client-game/src/reducers/initialStates/initialState.ts`,
      `packages/client-game/src/oldUi/HanabiCard.ts`. Change: Move
      `BLANK_IDENTITY` from `oldUi/HanabiCard.ts` to a shared module, such as
      next to `CardIdentity` in `packages/game`. Replace the
      `{ suitIndex: undefined, rank: undefined }` literals with it (about 10 in
      non-test code). Why: The same value is written about 10 times, and a
      constant for it already exists in the classic screen. Impact: low.
- [x] **Small cleanups in `hypotheticalState`** — Files:
      `packages/client-game/src/hypotheticalState.ts`,
      `packages/client-game/src/controlsHypothetical.ts`. Change: Merge the
      `morph`/`unmorph` cases. Both do the same
      `order >= morphedIdentities.length` guard and then set or clear one entry.
      Type `drawnCardsInHypothetical` as `readonly CardOrder[]` so that
      `getDrawnCardsLockTurn` can drop `order as CardOrder`. Why: This removes a
      duplicate guard and a cast. Impact: low.
- [x] **Express `isSpectatingHypothetical` with `controlsHypothetical`** —
      Files: `packages/client-game/src/replay.ts`,
      `packages/client-game/src/controlsHypothetical.ts`. Change: Move
      `isSpectatingHypothetical` to `controlsHypothetical.ts` as
      `hypothetical !== undefined && shared !== undefined && !controlsHypothetical(state)`,
      with a `State` parameter like its neighbors. Why: These are two
      hand-written complements of one rule in two modules. Impact: low.
- [x] **Derive the client hypothetical control type once** — Files:
      `packages/client-game/src/hypothetical.ts`,
      `packages/client-game/src/wire.ts`. Change: Define `HypotheticalControl`
      (the Extract of `ClientRequestData["replayAction"]["action"]`) once in
      `wire.ts`. Derive `OutgoingHypotheticalEvent` from it, and import it in
      `hypothetical.ts`. Why: The same nested `Extract` is written in both
      files. Impact: low.

#### Replay navigation

- [x] **Remove needless wrappers in `replay.ts`** — Files:
      `packages/client-game/src/replay.ts`,
      `packages/client-game/src/newUi/ReplayControls.tsx`. Change: Delete
      `followSharedTurn`, which only calls `toggleSharedSegments`, and call
      `toggleSharedSegments` from `ReplayControls`. Merge
      `backFull`/`forwardFull` around one "go to position or segment" helper.
      Both branch on `getHypotheticalPosition()` the same way that `stepBy`
      does. Why: This is pure indirection and repeated branching. Impact: low.

#### Moves and turns

- [x] **One function that sends a move and clears it on refusal** — Files:
      `packages/client-game/src/sendMove.ts`,
      `packages/client-game/src/ourTurn.ts`. Change: Extract
      `sendPlayerAction(move, turnNum, queued, onRefused?)`. It dispatches
      `moveSent`, sends `"playerAction"`, and on `!reply.ok` dispatches
      `sentMoveCleared` if `sentMove?.turnNum === turnNum`. Use it in `sendMove`
      and in `sendQueuedMove`. Why: The two modules copy the same sent-move
      bookkeeping, which must stay in step. Impact: medium.
- [x] **Drop trivial wire wrappers** — Files:
      `packages/client-game/src/wire.ts`, `packages/client-game/src/ourTurn.ts`,
      `packages/client-game/src/sendMove.ts`,
      `packages/client-game/src/gameCommands.ts`. Change: Inline
      `toWireAction(tableId, action)` as `{ tableId, action }` (2 callers). Drop
      `toCardIdentity`: the generated `cardIdentitySchema` output
      (`{ rank, suitIndex }`) already fits `CardIdentity`, so pass `deck`
      directly. Check this with `tsc`. Why: These functions only copy fields.
      Impact: low.
- [x] **Reuse `dropQueuedMove` and inline single-use helpers in `gameCommands`**
      — Files: `packages/client-game/src/gameCommands.ts`. Change: In
      `gameFinished`, call `dropQueuedMove()` from `ourTurn.ts` instead of
      dispatching `premove: undefined` itself. Inline `setSpectators` and
      `setCardIdentities`, which each have one caller. Why: This removes
      repeated dispatch code. Impact: low.
- [x] **Build `GameMetadata` with one helper from `packages/game`** — Files:
      `packages/client-game/src/gameCommands.ts`,
      `packages/game/src/metadata.ts`. Change: Extract the `getEndGameLength` →
      `getCardsPerHand` → `getMinEfficiency` → `isHardVariant` sequence into one
      exported function in `metadata.ts`. Use it in `getDefaultMetadata` and in
      `initStateStore`. Why: The client copies the derivation in the game
      library, so a rule change must be made twice. Impact: medium.
- [x] **Use the generated sound type in `keyboard.ts`** — Files:
      `packages/client-game/src/keyboard.ts`,
      `packages/client-game/src/wire.ts`. Change: Export `WireSound` from
      `wire.ts` and type `sharedReplaySendSound(sound: WireSound)` with it. It
      is now the hand-written union `"buzz" | "clap" | "holy" | "nooo"`.
      Collapse the four `ALT_HOTKEY.clap/buzz/holy/nooo` cases into one lookup,
      since the keys of `ALT_HOTKEY` already match the sound names. Why: The
      hand-written type duplicates a protocol type, and there are four identical
      cases. Impact: low.

#### Notes

- [x] **Name the note separator and the turn pattern once** — Files:
      `packages/client-game/src/noteSections.ts`,
      `packages/client-game/src/noteNormalize.ts`,
      `packages/client-game/src/noteShortcuts.ts`,
      `packages/client-game/src/notes.ts`. Change: `" | "` is
      `SECTION_SEPARATOR` (`noteSections.ts`), `NOTE_SEPARATOR` (`notes.ts`),
      and a literal in `noteShortcuts.joinParts`. Keep one exported constant.
      The turn regex is in `noteSections.TURN_PATTERN`, `splitTypedTurn`,
      `noteNormalize.TURN_PATTERN`, and `prependTurnToNote`. Export one pattern
      from `noteSections.ts`, or use `removeSectionTurn`. Share the bracket
      regex `/\[[^[\]]*\]/gu`, which `noteShortcuts.stripProse`,
      `removeOtherBorderWords`, and `noteNormalize` all use. Why: AGENTS.md says
      to name a value once. There are now 3 separators and 4 turn regexes.
      Impact: medium.
- [x] **Simplify `notes.get`** — Files: `packages/client-game/src/notes.ts`.
      Change: Replace `get(order, our, process)` and its boolean flags with two
      functions. `getOurNote` returns `ourNotes[order]?.text ?? ""`.
      `getShownNoteHtml` builds the combined HTML. Inline `prepareContent`,
      which only calls `chatTextHtml`. Why: The boolean-flag function and the
      pass-through wrapper hide simple code. Impact: low.
- [x] **Use one rank name for the START card** — Files:
      `packages/client-game/src/noteCheckImpossibility.ts`,
      `packages/client-game/src/suitDescription.ts`,
      `packages/client-game/src/newUi/tableView.ts`,
      `packages/game/src/rules/card.ts`. Change: Export `getRankName(rank)` from
      `card.ts`, which `getCardName` uses now, and use it in place of the three
      `rank === START_CARD_RANK ? "START" : …` copies. In
      `noteCheckImpossibility.checkStackBaseNote`, drop the return value, which
      nothing reads, or use it. Why: The literal "START" is written 4 times.
      Impact: low.

#### Card presentation and drawing

- [x] **One helper for intersecting card possibilities** — Files:
      `packages/client-game/src/cardPresentation.ts`,
      `packages/client-game/src/hypotheticalPlanning.ts`,
      `packages/client-game/src/confirmMove.ts`,
      `packages/client-game/src/reducers/noteIdentity.ts`. Change: Add
      `intersectPossibilities(a, b)` (and `hasPossibility`). Use it in
      `possibleCardsFromNoteAndClues`, `getCardPipPresentation`,
      `getHypotheticalCard`, `confirmPlay`'s `notePossibilities`, and
      `getPossibilitiesFromKeywords`. Also merge
      `getSuitIndexFromNote`/`getRankFromNote` around one "the value that all
      possibilities share" helper. Why: The
      `filter(([s,r]) => other.some(([s2,r2]) => s===s2 && r===r2))` idiom is
      written 6 times (another copy is in `oldUi/HanabiCardMouse.ts`). Impact:
      medium.
- [x] **Remove repeated transform blocks in `drawSuitPips`** — Files:
      `packages/client-game/src/drawCards.ts`. Change: Add
      `drawPipAt(ctx, suit, variant, dx, dy, scaleMultiplier, flipped)`. It does
      the save / translate(`CARD_CENTER`) / translate / scale / rotate /
      `drawPip` / restore sequence that is now written about 10 times. Also add
      one `drawRankLabel(ctx, rank, label, textYPos, stylized)` for the three
      copies of the "`drawStylizedRank`+fill+stroke, else `drawText`" choice. In
      `drawCardBase`, compute `getSuitStyle(…Background…)` once instead of
      twice. Why: This removes about 100 lines of copied canvas code. Impact:
      medium.
- [x] **Mix the prism colors with CSS `color-mix()`** — Files:
      `packages/client-game/src/drawCards.ts`,
      `packages/client-game/src/newUi/cardFace.ts`. Change: In `getSuitStyle`,
      return
      `color-mix(in srgb, ${fill} 50%, ${suit.oneOfEach ? "black" : "white"})`
      as the canvas fill, as `newUi/cardFace.ts` already does. Then delete
      `hexToRgb`, `colorMixer`, `colorChannelMixer`, `WHITE_RGB`, and
      `BLACK_RGB`. The NaN checks in `hexToRgb` cannot fail after its regex
      matches. Check the result with `ui-screenshots` on a prism variant. Why:
      This removes about 70 lines that do in JavaScript what the other screen
      does with one CSS function. Impact: medium.
- [x] **One mapping from a clue to its animal sound** — Files:
      `packages/client-game/src/logText.ts`,
      `packages/client-game/src/getSoundType.ts`. Change: Share the
      Duck/Cow-and-Pig mapping (no visible type → quack, color → moo, rank →
      oink, duck → quack). `getClueActionName` and the `"clue"` case of
      `getSoundType` now encode it separately. Also merge the repeated "Sad"
      check (`maxScore` dropped && !`throwItInAHole`) in the `discard` and
      `play` cases. Why: The same variant rule is in two places, so they can
      drift apart. Impact: low.
- [x] **Small cleanups in `rankLabelColors`/`variantDrawing`/`effectConfig`** —
      Files: `packages/client-game/src/rankLabelColors.ts`,
      `packages/client-game/src/effectConfig.ts`,
      `packages/client-game/src/misplayConfig.ts`,
      `packages/client-game/src/constants.ts`. Change: In `getRankLabelFill`,
      use one `suitFill(suit)` for the twice-written
      `fillColors === undefined ? { fill } : { fillColors }`. In
      `misplayConfig.ts`, reuse `GOLD` (the `"#ffd166"` literal is written 3
      times) and `FLASH_SECONDS` (0.22 in both files) from `effectConfig.ts`.
      Why: Duplicate literals break the rule to name constants once. Impact:
      low.

#### Game end and log text

- [x] **Build a `GameEnd` once and share the end sentences** — Files:
      `packages/client-game/src/gameEnd.ts`,
      `packages/client-game/src/logText.ts`. Change: Add
      `toGameEnd(gameOver, metadata, voters, timing)` for the two identical
      object builds in `getShownGameEnd`/`getGameEnd`, and use
      `actions.findLast(...)` in place of the manual loop. Have
      `getGameOverText` reuse `getGameOverDescription` for the cases whose
      sentences are the same: terminatedByPlayer, terminatedByVote, idleTimeout,
      and allOrNothingSoftlock. Why: Four sentences are copied in two modules.
      Impact: low.
- [x] **Use `getPlayerName` everywhere in `logText`** — Files:
      `packages/client-game/src/logText.ts`. Change: `getGoesFirstText` does the
      `"[unknown]"` lookup again, and `getClueText` uses `?? "unknown"`, which
      gives different text. Use `getPlayerName` for both, and name `"[unknown]"`
      once. Merge the copied `location`/`hypoPrefix` lines of `getPlayText` and
      `getDiscardText`. Why: The lookup is repeated, and the fallback text is
      not the same everywhere. Impact: low.
- [x] **Merge the play/discard/misplay cases in `getGameActionsFromState`** —
      Files: `packages/client-game/src/createReplayJson.ts`. Change: Use one
      case for `play | misplay | discard` that pushes
      `{ type: action.type === "discard" ? "discard" : "play", order }`. Name
      the error "Cannot export a replay with concealed clue identities." once,
      since it is written twice. In `getShownGame`, read `currentState()` once
      instead of 8 times. Why: There are three identical case bodies and a
      duplicated message. Impact: low.

#### Store observers

- [x] **Compute each selector once per change in `observeStore`** — Files:
      `packages/client-game/src/observeStore.ts`. Change: In `handleChange`,
      compute `nextValue` and `previousValue` once for each subscription, in one
      loop, and reuse them for the `equal` check and the `onChange` call. Now
      `select` runs up to 4 times per subscription on every store change, and
      the selectors build new objects. Why: The work is repeated on a hot path,
      and the code is simpler with one loop. Impact: low.

#### Tests and fixtures

- [x] **Share the replay store setup of the replay and hypothetical tests** —
      Files: `packages/client-game/src/replayExitHypothetical.test.ts`,
      `packages/client-game/src/replaySpectatorHypothetical.test.ts`,
      `packages/client-game/src/hypotheticalExit.test.ts`,
      `packages/client-game/src/replayHeldKey.test.ts`,
      `packages/client-game/src/test/` (new module). Change: Move
      `startGame(state)` (3 identical copies) and a
      `finishedReplayState(metadata, { segments, segment, shared })` builder
      into `src/test/`. That builder replaces the copied `initialState` →
      `ongoingGame` with a set segment → `replay.states` block. Keep the
      `vi.mock` calls in each file. Why: Four files repeat about 40 lines of
      setup. Impact: medium.
- [x] **Delete the unused test game `no_variant.json`** — Files:
      `packages/client-game/test_data/no_variant.json`. Change: Delete the file.
      No test or module imports it (`git grep no_variant` finds nothing in
      `packages/`). Why: It is 626 lines of dead fixture data. Impact: low.
- [x] **Remove the unused helpers in `test/testActions.ts`** — Files:
      `packages/client-game/src/test/testActions.ts`,
      `packages/client-game/src/reducers/replayReducer.test.ts`. Change:
      `hypoStart`, `hypoEnd`, and `hypoBack` each have one caller. Inline them
      there, or use them in the other tests that write the same
      `hypotheticalStart` literal (`replayExitHypothetical.test.ts`,
      `replaySpectatorHypothetical.test.ts`, `hypotheticalExit.test.ts`). Why:
      The shared fixture is either not shared or has copies of itself. Impact:
      low.

### Lobby (`packages/client-lobby`)

#### Shared constants and links

- [x] **Name the docs and repository URLs once** — Files:
      `packages/client-lobby/src/help.ts`,
      `packages/client-lobby/src/resources/Resources.tsx`,
      `packages/client-lobby/src/nav/Nav.tsx`,
      `packages/client-lobby/src/settings/SettingsPage.tsx`,
      `packages/client-lobby/src/login/LoginBox.tsx`,
      `packages/client-lobby/src/login/Tutorial.tsx`. Change: Export one
      `GITHUB_URL`, and a `DOCS_URL` built from it, from
      `client-core/constants.ts`. Build every docs link from `DOCS_URL`:
      `features.md` in Nav, `features.md#h-group-conventions` in SettingsPage,
      `passwords.md` in LoginBox, and `rules.md` in Tutorial. Delete the local
      `DOCS_URL` in `help.ts` and the local `GITHUB_URL` in `Resources.tsx`.
      Why: The same repository URL is written six times in the lobby and once
      more in `client/src/errors.ts`. AGENTS.md says to name a value once.
      Impact: medium.
- [x] **Share the rules video URL and the H-Group site URL** — Files:
      `packages/client-lobby/src/login/Tutorial.tsx`,
      `packages/client-lobby/src/resources/Resources.tsx`,
      `packages/client-lobby/src/settings/SettingsPage.tsx`,
      `packages/client-core/src/constants.ts`. Change: Name
      `https://www.youtube.com/watch?v=VrFCekQb4nY` once, because Tutorial and
      Resources both use it. Name `https://hanabi.github.io` once, and build the
      `learning-path` link (SettingsPage), the `beginner` link (Tutorial), the
      home page link (Resources), and `H_GROUP_LEVEL_URL_PREFIX` from it. Why:
      The same external URLs are written more than once. Impact: low.
- [x] **Add the profile and password-reset paths to PATH** — Files:
      `packages/client-core/src/constants.ts`,
      `packages/client-lobby/src/users/UserMenu.tsx`,
      `packages/client-lobby/src/login/LoginBox.tsx`,
      `packages/client-lobby/src/publicPages/PasswordReset.tsx`. Change: Add
      `PROFILE: "/profile"` and `PASSWORD_RESET: "/password-reset"` to `PATH`.
      Use them for `profileUrl` in UserMenu, for the two
      `<a href="/password-reset">` links in LoginBox, and for the
      `fetch("/password-reset")` call in PasswordReset. Why: `PATH` already
      lists the site's paths, but these are string literals in four places.
      Impact: low.
- [x] **Use PATH in the URL regexes of url.ts** — Files:
      `packages/client-lobby/src/url.ts`. Change: Build the `/pre-game/`,
      `/game/`, `/(shared-)?replay/`, and `/(shared-)?replay-json/` regexes from
      `PATH.PRE_GAME`, `PATH.GAME`, `PATH.REPLAY`, and `PATH.SHARED_REPLAY`,
      instead of literal path text. Why: The address-bar paths are named in
      `PATH` but are copied here, so a rename would miss these. Impact: low.
- [x] **One dash constant for an empty value** — Files:
      `packages/client-lobby/src/publicPages/ProfileStatistics.tsx`,
      `packages/client-lobby/src/publicPages/BestScoresTable.tsx`,
      `packages/client-lobby/src/pregame/Pregame.tsx`. Change: Export one
      `NONE = "\u{2013}"`, for example from `PublicPageTable.tsx` or
      client-core. Delete `NONE` in ProfileStatistics and BestScoresTable, and
      `NO_SCORE` in Pregame. Why: Three files each define the same placeholder.
      Impact: low.
- [x] **Import SECONDS_PER_HOUR instead of redefining it** — Files:
      `packages/client-lobby/src/publicPages/ProfileStatistics.tsx`. Change:
      Import `SECONDS_PER_HOUR` from `client-core/clockString.ts`, as
      `optionDescriptions.ts` does. Delete the local copy. Why: The same derived
      constant is defined twice. Impact: low.
- [x] **Read the largest database ID from the protocol** — Files:
      `packages/client-lobby/src/createGameForm.ts`,
      `packages/client-lobby/src/users/fakeBot.ts`. Change: Replace
      `MAX_INTEGER_FIELD = 2_147_483_647` and `BOT_USER_ID = 2_147_483_647` with
      the maximum of the generated schemas, such as `userIdSchema.maxValue`, or
      with one shared named constant. Why: The protocol already states the limit
      (`.max(2_147_483_647)` on `tableIdSchema`, `gameIdSchema`, and
      `userIdSchema`), and the client copies the literal twice. Impact: low.

#### Shared components and hooks

- [x] **One ExternalLink component** — Files:
      `packages/client-lobby/src/login/Tutorial.tsx`,
      `packages/client-lobby/src/resources/Resources.tsx`,
      `packages/client-lobby/src/nav/Nav.tsx`,
      `packages/client-lobby/src/settings/SettingsPage.tsx`,
      `packages/client-lobby/src/login/LoginBox.tsx`. Change: Move
      `ExternalLink` from Tutorial into a shared module, and give it an optional
      `className`. Replace `DescriptionLink` in Resources with it, and use it
      for the other `<a rel="noopener noreferrer" target="_blank">` elements.
      There are 14 in the lobby. Why: Tutorial's `ExternalLink` and Resources'
      `DescriptionLink` differ only by a class. The same attributes are copied
      in many other places. Impact: medium.
- [x] **One helper for the color of a user's name** — Files:
      `packages/client-lobby/src/pregame/Pregame.tsx`,
      `packages/client-lobby/src/tables/TablesList.tsx`,
      `packages/client-lobby/src/users/UserMenu.tsx`. Change: Put one mapping
      from self/friend/other to `tw:text-name-me`/`tw:text-friend` in a shared
      module, for example a `useNameClassName(name)` hook moved out of Pregame
      plus `NAME_CLASSES` from UserMenu. Use it in the player cells of
      TablesList (the
      `if (player === username) … else if (friends.includes(player))` block) and
      in its spectator cell. Why: Three components each decide the name color
      with the same class strings. Impact: medium.
- [x] **One hook for an interactive tooltip menu in a portal** — Files:
      `packages/client-lobby/src/users/UserMenu.tsx`,
      `packages/client-lobby/src/createGame/DeckEditor.tsx`. Change: Extract
      `useState(() => document.createElement("div"))`,
      `new Tooltip(ref.current!, { content: menu, interactive: true, ... })`,
      and `tooltip.destroy()` in the cleanup into one hook, such as
      `useTooltipMenu(anchorRef)`, that returns the tooltip and the portal
      target. Why: UserLink and DeckCard repeat the same setup and teardown.
      Impact: medium.
- [x] **Share the form shell of Create Game and Watch Replay** — Files:
      `packages/client-lobby/src/createGame/CreateGame.tsx`,
      `packages/client-lobby/src/watchReplay/WatchReplay.tsx`. Change: Extract a
      component that renders the `<form>` with `onSubmit` calling
      `preventDefault`, the `PageTitle`, and the submit button with
      `button fit primary tw:mt-6 tw:text-[1em] ${getWaitingButtonClass(waiting)}`
      around `WaitingLabel`. Pass the title, the waiting state, the label, and
      the fields as children. Why: Both pages copy this shell and the button's
      class string. Impact: medium.
- [x] **One class for the 20em field column** — Files:
      `packages/client-lobby/src/createGame/CreateGame.tsx`,
      `packages/client-lobby/src/LobbyRows.tsx`,
      `packages/client-lobby/src/Segmented.tsx`. Change: Use
      `ROW_TEXT_FIELD_CLASS` from LobbyRows, or one exported width class, in
      place of `FIELD_WIDTH` (CreateGame line 89), which holds the same classes.
      Use it for the name `<span>` with `tw:flex-[0_0_20em]` and for the
      `tw:w-[20em]` segmented control. Why: The field width is written in five
      places, so a change to the column would have to edit each one. Impact:
      medium.
- [x] **One chat-line reducer factory for the lobby and pre-game chats** —
      Files: `packages/client-lobby/src/chat/lobbyChatSlice.ts`,
      `packages/client-lobby/src/pregame/pregameSlice.ts`,
      `packages/client-core/src/chatHistory.ts`. Change: Next to `withChatLine`
      in `chatHistory.ts`, export a function that builds the
      `{ reducer, prepare: (line: ChatLine, beforeKey?: number) => ... }` case.
      Use it in both slices. Why: The two slices copy the same `prepare` and the
      same `withChatLine(..., action.payload, action.meta)` call. Impact: low.
- [x] **One date format for "Unlocked on" and "Joined"** — Files:
      `packages/client-lobby/src/publicPages/Achievements.tsx`,
      `packages/client-lobby/src/publicPages/ProfileStatistics.tsx`. Change:
      Share one `formatLongDate(date)` that calls
      `toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })`.
      Why: The profile page and its achievements format dates in the same way,
      with copied options. Impact: low.

#### Lobby, tables, and URLs

- [x] **Merge the reattend-or-join branches of url.ts** — Files:
      `packages/client-lobby/src/url.ts`. Change: In `parseAndGoto`, the
      `/pre-game/<id>` and `/game/<id>` branches both start with
      `if (data.playingAtTables.includes(tableId)) { sendReattend(tableId, onReply); ... }`.
      Make that check one helper. Also pass `pathname.includes("shared-")`
      straight to `replayVisibility(...)` as a boolean in the two replay
      branches, instead of building `visibility = ... ? "shared" : "solo"` and
      then comparing it with `"shared"`. Why: This removes duplicated control
      flow and a string round trip. Impact: low.
- [x] **One check that a table can be entered from this screen** — Files:
      `packages/client-lobby/src/tables/tableActions.ts`. Change:
      `tableSpectate` and `tableJoin` both test
      `store.getState().session.screen !== Screen.Lobby && ... !== Screen.PreGame`.
      Move the test into one small function. Why: The guard is copied, so a
      third screen would have to be added in two places. Impact: low.
- [x] **Delete the unused className prop of NavButton** — Files:
      `packages/client-lobby/src/nav/Nav.tsx`. Change: Remove the `className`
      prop from `NavButton` and its use in the button's classes. No
      `<NavButton>` call passes it. Why: The prop is dead. Impact: low.
- [x] **Move the last lobby.css rule of the users list into the component** —
      Files: `public/css/app/lobby.css`,
      `packages/client-lobby/src/users/UsersList.tsx`. Change: Replace
      `#lobby-users-table-tbody a { text-decoration-skip-ink: none; }` with a
      Tailwind class, such as `tw:[text-decoration-skip-ink:none]` on the user
      links (in UserMenu) or `tw:[&_a]:[text-decoration-skip-ink:none]` on the
      `<tbody>`. Keep the ID only if `uiScreenshotsStates.ts` still needs it.
      Why: AGENTS.md says to delete stylesheet rules that only a React screen
      uses. Impact: low.

#### Create Game and variant builder

- [x] **Use the protocol's reply type in useTableVariant** — Files:
      `packages/client-lobby/src/createGame/VariantBuilder.tsx`. Change: Replace
      the hand-written `{ readonly name: string; readonly recipe: string }`
      return and state types with `z.infer<typeof variantListEntrySchema>`, or
      with `Reply<"tableVariant">` data from `client-core/Connection.ts`. Why:
      AGENTS.md forbids hand-written TypeScript types for wire payloads. This
      one copies the `tableVariant` reply (`variantListEntrySchema`). Impact:
      medium.
- [x] **One lookup of a special rank rule by code** — Files:
      `packages/client-lobby/src/createGame/variantBlockReasons.ts`,
      `packages/client-lobby/src/createGame/variantBuilder.ts`. Change: Export
      one `getSpecialRankRule(code)` that returns
      `getParts().specialRanks.find((rule) => rule.code === code)`. Use it at
      `variantBlockReasons.ts` lines 541, 606, and 633, and in `getSpecialRule`
      in `variantBuilder.ts`. Why: The same search is written four times.
      Impact: low.
- [x] **Share the toggle of a rank in a sorted rank list** — Files:
      `packages/client-lobby/src/createGame/variantBuilder.ts`. Change:
      `toggleAbundantRank` and `toggleCriticalRank` differ only in the field.
      Make them call one `toggleRank(list, rank)` helper. Also, `toggleInverted`
      and `toggleReversed` differ only in the flag, so make them share one
      `toggleSuitFlag(choice, id, flag)`. Why: These are copied function bodies.
      Impact: low.

#### Pre-game, settings, and public pages

- [x] **Use useReducedMotion in useSavedStatus** — Files:
      `packages/client-lobby/src/settings/SettingsPage.tsx`. Change: Replace
      `useAppSelector((state) => state.session.settings.reducedMotion)` in
      `useSavedStatus` with `useReducedMotion()`, which the same file already
      uses at line 242. Why: There are two ways to read one setting in one file.
      Impact: low.
- [x] **Use capitalizeFirstLetter from complete-common** — Files:
      `packages/client-lobby/src/publicPages/Pages.tsx`,
      `packages/client-lobby/src/createGame/variantDescriptions.ts`. Change:
      Replace `${x.charAt(0).toUpperCase()}${x.slice(1)}` (the Pages.tsx
      aria-label and `getSpecialRankDescription`) with
      `capitalizeFirstLetter(x)`. Why: The dependency already provides this.
      Impact: low.
- [x] **Render the achievement art wrapper once** — Files:
      `packages/client-lobby/src/publicPages/Achievements.tsx`. Change: In
      `AchievementArt`, the four branches each return
      `<div aria-hidden="true" className={artClassName} style={artStyle}>…</div>`.
      Choose the inner content in the branches, and wrap it once. Why: The
      wrapper is copied four times. Impact: low.
- [x] **Use Array.from's map callback in Pregame** — Files:
      `packages/client-lobby/src/pregame/Pregame.tsx`. Change: Replace
      `Array.from({ length: n }, (_, i) => i).map((i) => …)` at lines 213 and
      426 with `Array.from({ length: n }, (_, i) => …)`. Why: This removes a
      needless second pass. Impact: low.

#### Tests

- [x] **One helper for a fake connection and its reply** — Files:
      `packages/client-lobby/src/gameHistory/watchReplay.test.ts`,
      `packages/client-lobby/src/tables/tableActions.test.ts`,
      `packages/client-lobby/src/createGame/CreateGame.test.tsx`,
      `packages/client-lobby/src/nav/Nav.test.tsx`,
      `packages/client-lobby/src/settings/SettingsPage.test.tsx`,
      `packages/client-lobby/src/watchReplay/WatchReplay.test.tsx`,
      `packages/client-lobby/src/pregame/Pregame.test.tsx`,
      `packages/client-lobby/src/users/UsersList.test.tsx`. Change: Add a test
      helper in `src/test/` that sets
      `globals.conn = { send } as unknown as Connection`. Give it an `answer()`
      that calls the last `send` call's reply callback with `{ ok: true }`.
      watchReplay.test.ts and tableActions.test.ts each define that `answer()`
      with the same body. Why: Eight test files copy the same connection setup,
      and two copy the reply helper. Impact: low.
- [x] **One fake Tooltip class for the tests** — Files:
      `packages/client-lobby/src/users/UsersList.test.tsx`,
      `packages/client-lobby/src/watchReplay/WatchReplay.test.tsx`,
      `packages/client-lobby/src/createGame/CreateGame.test.tsx`. Change: Move
      the
      `vi.mock("@hanabi-live/client-core/Tooltip.ts", () => ({ Tooltip: class { … } }))`
      fakes into one module in `src/test/` that records content and open state.
      Import it in each test. Why: Three tests each write a fake Tooltip with
      `open`/`close`/`destroy`/`openOnHover`/`setContent`. Impact: low.

### Client core, app entry, and CSS (`packages/client-core`, `packages/client`, `public`)

#### client-core: store, globals, connection

- [x] **Keep one accessor for the image loader** — Files:
      `packages/client-core/src/Globals.ts`,
      `packages/client/src/lobbyCommands.ts`. Change: Remove the `imageLoader`
      getter, which only calls `preloadImages()`, and call `preloadImages()` in
      HanabiCardInit, drawUi, and uiInit (lobbyCommands.ts:286 already does).
      Why: Two names for one action. Impact: low.
- [x] **Make the logging of Connection consistent** — Files:
      `packages/client-core/src/Connection.ts`,
      `packages/client/src/websocketInit.ts`. Change: `send` logs every message,
      but replies and events are logged only when `debug` is set. The app always
      passes `true` (`new Connection(url, true)`), and only Connection.test.ts
      passes `false`. Log every direction behind the same flag, or remove the
      flag and keep one fixed behavior. Why: The flag does not control what its
      name says. Impact: low.
- [x] **Drop exports that no module imports** — Files:
      `packages/client-core/src/cardArt/suitGradient.ts`,
      `packages/client-core/src/chat.ts`,
      `packages/client-core/src/chatCommands.ts`,
      `packages/client-core/src/tablesSlice.ts`. Change: Remove `export` from
      `ColorStop`, `ChatBoxTarget`, and `TableAction`. Test
      `parsePmHistoryCommandArgs` through the "/pmhistory" command, or keep it
      private. Why: Dead public surface. Impact: low.

#### client-core: chat

- [x] **Share the "not at a table" check of chat commands** — Files:
      `packages/client-core/src/chatCommands.ts`. Change: "/tag", "/untag", and
      "/setleader" repeat the block that writes "You are not currently at a
      table, so you cannot use the /x command". Extract
      `getTableOrComplain(command)`. Make "/friends" and "/blocked" one handler
      with a parameter for the list. Why: Copied blocks, and their texts can
      drift apart. Impact: medium. Partly done: "/friends" and "/blocked" stay
      apart, because one handler added lines.
- [x] **Replace fillEmojis with substituteEmoji** — Files:
      `packages/client-core/src/chatCompletion.ts`,
      `packages/client-core/src/chatInput.ts`,
      `packages/client-game/src/notes.ts`. Change: `fillEmojis` runs a
      `replaceAll` loop over every emoji, and duplicates `substituteEmoji` (one
      regex and a map). The two treat names that touch differently. Use
      `substituteEmoji(text) ?? text` in chatInput.fillShortcuts and
      notes.ts:47, and delete `fillEmojis`. Why: Two implementations of one
      substitution, with different results. Impact: medium.
- [x] **Remove dead checks from chatCompletion.init** — Files:
      `packages/client-core/src/chatCompletion.ts`. Change: Delete the
      duplicate-emoji check, which can never fire because object keys are
      unique. Make `emojiList` and `emoteList` module constants. Replace
      `fixCustomEmotePriority`, which swaps fixed indexes (an `indexOf` of -1
      writes index -1), with a priority list in the sort comparator. Why: Dead
      code and a fragile swap. Impact: medium.
- [x] **Build the server's private chat message once** — Files:
      `packages/client-core/src/chat.ts`,
      `packages/client-core/src/chatKind.ts`,
      `packages/client-core/src/chatHistory.ts`. Change: `addSettingsSuggestion`
      and `sendSelfPmFromServer` build the same private server ChatData literal;
      extract one helper. Use the `ChatData` that chat.ts exports in place of
      the `type Chat = ServerEventData["chat"]` aliases in chatKind.ts and
      chatHistory.ts. Why: Duplicated literal and repeated alias. Impact: low.
- [x] **Let splitText slice the links** — Files:
      `packages/client-core/src/chatText.ts`. Change: `linkSegments`
      reimplements the slicing loop of `splitText`. Make `splitText` take
      ranges, and use it for links. Why: Two copies of the same loop. Impact:
      low.
- [x] **Share the emote image path** — Files:
      `packages/client-core/src/EmojiPicker.tsx`,
      `packages/client-core/src/chatText.ts`,
      `packages/client-core/src/modals.ts`. Change: EmojiPicker writes
      `/public/img/emotes/${path}.png`, which duplicates `EMOTE_DIRECTORY` and
      `emoteSrc` in chatText.ts. Export `emoteSrc` and use it. Inline
      `openEmojiPicker`, a one-line wrapper of `modals.showEmojiModal`. Why: The
      path is named once. Impact: low.
- [x] **Move the legacy chat colors of ChatBox to Tailwind** — Files:
      `packages/client-core/src/ChatBox.tsx`, `public/css/app/common.css`.
      Change: Replace the classes `red` and `green` with `tw:text-error` and
      `tw:text-green-text`, and drop `cp` and `suggestion`, which have no CSS
      rule. Then delete `.red` and `.green` from common.css, since ChatBox is
      their only user. Why: AGENTS.md: React components use `tw:` token classes,
      and rules that only a React screen uses are deleted. Impact: medium.
- [x] **Parse the saved chat history with zod** — Files:
      `packages/client-core/src/chatInput.ts`. Change: Replace the null, `""`,
      and `"[]"` early returns, the `isArray` check, and the `as string[]` cast
      in `init` with one `z.array(z.string()).safeParse(JSON.parse(...))`. Why:
      Less code, and no unchecked cast. Impact: low.
- [x] **Copy to the clipboard one way** — Files:
      `packages/client-core/src/utils.ts`,
      `packages/client-core/src/ChatBox.tsx`,
      `packages/client-game/src/createReplayJson.ts`. Change:
      `copyStringToClipboard` is a one-line wrapper with 2 users, while ChatBox
      and createReplayJson call `navigator.clipboard` directly. Use the wrapper
      everywhere, or inline it and delete it. Why: Two styles for one call.
      Impact: low.

#### client-core: tooltips, fades, small components

- [x] **Name the tooltip's window once** — Files:
      `packages/client-core/src/Tooltip.ts`. Change:
      `this.anchor.ownerDocument.defaultView ?? globalThis` appears 5 times. Add
      a private getter. Why: Repeated expression. Impact: low.
- [x] **Share the open and close transition of FadeLayer** — Files:
      `packages/client-core/src/FadeLayer.tsx`. Change: `getOpacityTransition`,
      `getColorTransition`, and `getButtonTextColorStyle` each build
      `shown ? OPEN ms ease-out : CLOSE ms ease-in`. Make one helper that takes
      the property name. Why: Three copies of the timing rule. Impact: low.
- [x] **Share the fade options of elementVisibility** — Files:
      `packages/client-core/src/elementVisibility.ts`. Change: `playFadeIn` and
      `fadeOut` build the same `animate` options; use one helper. Why:
      Duplication. Impact: low.
- [ ] **Use showBriefly for the copy result** — Files:
      `packages/client-core/src/CopyVariantNameButton.tsx`,
      `packages/client-core/src/tooltips.ts`. Change: CopyVariantNameButton runs
      its own timed result tooltip; use `showBriefly` from tooltips.ts. Why: Two
      ways to show a short tooltip. Impact: low. Not done: `showBriefly` adds a
      second tooltip next to the button's hover tooltip.
- [x] **Tidy LengthCounter** — Files:
      `packages/client-core/src/LengthCounter.tsx`. Change: Compute
      `besideButton ? INPUT_PADDING_BESIDE_BUTTON : INPUT_PADDING` once. Replace
      `tw:text-(--error)` with the mapped `tw:text-error`. Why: Repeated
      expression, and a raw variable where a mapped token exists. Impact: low.
- [x] **Write the spectators icon once** — Files:
      `packages/client-core/src/SpectatorsIcon.tsx`. Change: The SVG markup is
      written twice, as JSX and as an HTML string. Make the string with
      `renderToStaticMarkup` from the component, or the component from the
      string. Why: Two copies that can drift. Impact: low.

#### client-core: utilities, sounds, card art

- [x] **Use the browser's URL parts** — Files:
      `packages/client-core/src/utils.ts`,
      `packages/client/src/websocketInit.ts`. Change: `getUrlFromPath` rebuilds
      `location.origin`, and websocketInit rebuilds `location.host` by hand. Use
      the `location` properties directly. Why: Less code. Impact: low.
- [x] **Merge getHtmlElement and getHtmlInputElement** — Files:
      `packages/client-core/src/utils.ts`. Change: Make one generic
      `getHtmlElement<T extends HTMLElement>`. Why: Duplicated function. Impact:
      low.
- [x] **Use PROJECT_NAME in notifications** — Files:
      `packages/client-core/src/notifications.ts`. Change: Replace the literal
      "Hanab Live:" with `PROJECT_NAME`. Why: AGENTS.md: name a value once.
      Impact: low.
- [x] **Build sound URLs in one place** — Files:
      `packages/client-core/src/sounds.ts`,
      `packages/client-lobby/src/settings/SettingsPage.tsx`. Change:
      `${SOUNDS_PATH}/${x}.mp3` is built in sounds.ts (×2) and
      SettingsPage.tsx:223. Add `getSoundUrl(name)`. Delete the
      `typeof volume === "number"` fallback, which is dead because the schema
      defaults the volume with `prefault(50)`. Why: Path named once, and dead
      code removed. Impact: low.
- [x] **Share the range header of hypo compression** — Files:
      `packages/client-core/src/hypoCompress.ts`. Change: `decompressDeck` and
      `decompressActions` parse the same 2-digit min/max header; extract
      `parseRangeHeader`. The seed regex `/^[\d\-A-Za-z]*$/u` is written twice;
      name it `SEED_PATTERN`. Why: Duplicated parsing and pattern. Impact:
      medium.
- [x] **Guard modals once** — Files: `packages/client-core/src/modals.ts`.
      Change: The `errorOccurred` guard repeats in 4 functions. Move it into
      `showModal`, and give `showModal` an options object in place of its
      positional booleans. Why: Repetition and unclear call sites. Impact: low.
- [x] **Make path-only pips from a factory** — Files:
      `packages/client-core/src/cardArt/drawPipFunctions.ts`. Change: 9 entries
      of `DRAW_PIP_FUNCTIONS` are only `ctx.beginPath(); tracePath(ctx, X)`.
      Replace them with `pathPip(X)`. Why: Repetitive code. Impact: low.
- [x] **Give drawPip an options object** — Files:
      `packages/client-core/src/cardArt/drawPip.ts`. Change: Replace the 4
      optional positional parameters (shadow, customFill, lineWidth, highlight)
      with an options object. Callers now pass `undefined, undefined`. Why:
      Clear call sites. Impact: low.

#### client app

- [x] **Share the account part of welcome** — Files:
      `packages/client/src/websocketInit.ts`,
      `packages/client/src/lobbyCommands.ts`. Change: `restoreGame` repeats the
      account part of `welcome`: `globals.muted`, `settingsChanged`,
      `setDarkMode`, `friendsChanged`, and `blockedChanged`. Extract
      `applyWelcomeAccount(data)`. `onWelcomeAfterReconnect` dispatches
      `usersListed` and `tablesListed`, and then `welcome()` dispatches them
      again; remove the first dispatch. Why: Duplicated state setup, and the
      same lists are applied twice. Impact: medium.
- [x] **Merge the repeated reconnect steps** — Files:
      `packages/client/src/websocketInit.ts`. Change:
      `finishReconnecting(conn); initCommands(conn);` repeats about 6 times;
      merge them into one helper. `openConnection` calls `initCommands` in both
      branches; call it once. Remove the undefined guards in the `clear*Timer`
      helpers (`clearTimeout(undefined)` is safe), and use the helper for the 3
      copies that clear `reconnectTimer`. Why: Less code in a fragile path.
      Impact: low.
- [x] **Use leaveStalePregame in tableRemoved** — Files:
      `packages/client/src/lobbyCommands.ts`. Change: The pre-game leave block
      of the "tableRemoved" handler duplicates `leaveStalePregame`; call it. The
      "friends" handler copies `[...data.friends]` for no reason. Why:
      Duplication. Impact: low.
- [x] **Send chatRead from one helper** — Files:
      `packages/client/src/commands.ts`. Change:
      `send("chatRead", { tableId: getJoinedTableId() })` appears 3 times;
      extract `markTableChatRead()`. Why: Repetition. Impact: low.
- [x] **Move the shared reconnect pieces to client-core** — Files:
      `packages/client/src/ReconnectingBanner.tsx`,
      `packages/client/src/MessageModal.tsx`,
      `packages/client-game/src/newUi/ReconnectingPanel.tsx`. Change: The app
      imports `SHOW_DELAY_MILLISECONDS`, `useOnline`, and `BREATHE_MILLISECONDS`
      from a New UI component. Banner and Panel repeat the same show-delay
      `useEffect`. ErrorModal and Panel repeat the same breathing `icon.animate`
      keyframes. Move `useOnline`, a `useShownAfterDelay()` hook, and a
      `breathe(icon)` helper to client-core, and use them in all three. Why:
      Three copies of the same effects, and the app depends on a game screen
      file for shared code. Impact: medium.
- [x] **Share the Enter-to-submit input and action row of modals** — Files:
      `packages/client/src/MessageModal.tsx`,
      `packages/client/src/PromptModal.tsx`,
      `packages/client-core/src/ModalParts.tsx`. Change: PasswordModal,
      NumberPrompt, and MorphPrompt each repeat `onFocus={select}` and an
      `onKeyDown` that calls `preventDefault` and submits on Enter. Add a
      `ModalInput` with `onSubmit` to ModalParts.tsx. Add a `ModalActions`
      wrapper for the repeated `<ul className={MODAL_ACTIONS_CLASS_NAME}><li>`
      rows (about 8 times). Why: Repeated markup and handlers. Impact: low.
- [x] **Remove stale test mocks** — Files:
      `packages/client/src/lobbyCommands.test.ts`,
      `packages/client/src/websocketInit.test.ts`. Change: lobbyCommands.test.ts
      mocks `./lobby/playerSettings.ts`, which does not exist. Both tests set
      `globals.currentScreen`, which `Globals` no longer has. Delete these
      mocks. Why: Dead test setup. Impact: low.
- [x] **Merge the copied setup of the commands tests** — Files:
      `packages/client/src/commands.test.ts`,
      `packages/client/src/chatListRead.test.ts`. Change: Both build the same
      `state` object and the same mocks of joinedTable.ts, Globals.ts, store.ts,
      chat.ts, modals.ts, notice.ts, gameSession.ts, and client-game chat.ts.
      Put the chatListRead tests in commands.test.ts, or share one setup module.
      Why: About 50 copied lines. Impact: low.

#### public/css

- [x] **Move `ul.actions` to Tailwind** — Files: `public/css/defaults.css`,
      `packages/client-core/src/ModalParts.tsx`. Change: Only the React modals
      use the `ul.actions` rules, through
      `MODAL_ACTIONS_CLASS_NAME = "actions tw:justify-center"` (MessageModal,
      PromptModal). `ul.actions.fit` and its `li` variants match nothing. Put
      the layout in `MODAL_ACTIONS_CLASS_NAME` as `tw:` classes, and delete
      every `ul.actions` rule. Why: AGENTS.md: delete stylesheet rules that only
      React screens use. Impact: medium.
- [x] **Delete the unused narrow-1440 variant** — Files:
      `packages/client-core/src/tailwind.css`. Change: Remove
      `@custom-variant narrow-1440` (line 128); no class uses it. Why: Dead
      code. Impact: low.

### Tooling, tests harness, scripts, and config

#### Test harness (`packages/testing`)

- [x] **Move socket, pool, and error-output cleanup into `withServerRoot`** —
      Files: `packages/testing/src/mainProcessSupport.ts`,
      `packages/testing/src/mainProcess.test.ts`,
      `packages/testing/src/mainProcessDurability.test.ts`,
      `packages/testing/src/mainProcessWorkload.test.ts`. Change: Give
      `ServerRoot` a `sql` pool and a `connect(cookie)` that records each
      socket. `withServerRoot` then closes the pool and terminates the sockets
      in its cleanup list, and adds `start().output()` to a thrown error. Delete
      the local `sockets` arrays and sets, the `connect` wrappers, and the
      `finally { for (const socket of sockets) socket.terminate(); await sql.end({ timeout: 3 }) }`
      blocks in the 4 tests that repeat them. Why: Each test copies the same
      try/finally setup and teardown. Impact: high.
- [x] **Infer the schema in `SocketClient.receive` from the event name** —
      Files: `packages/testing/src/mainProcessSupport.ts`,
      `packages/testing/src/uiScreenshotsCast.ts`,
      `packages/testing/src/mainProcess*.test.ts`. Change: Type `receive` as
      `<Name extends ServerEvent>(name, accept?) => Promise<ServerEventData[Name]>`,
      and parse with `SERVER_EVENT_SCHEMAS[name]` inside it. Remove the
      `SERVER_EVENT_SCHEMAS.x` argument from the 58 call sites. Every call site
      already passes the schema of the same name, and `serverFrameViolation`
      already checks each frame. Why: The second argument repeats the first at
      every call. Impact: medium.
- [x] **Split the server-root harness from the bun:test helpers** — Files:
      `packages/testing/src/mainProcessSupport.ts`,
      `packages/testing/src/criticalCss.ts`,
      `packages/testing/src/browserSupport.ts`,
      `packages/testing/src/uiScreenshots.ts`, `turbo.json`. Change: Move
      `ROOT`, `bounded`, `stopChild`, `startProcess`, and `withServerRoot` (with
      `prepareRoot`, `buildRust`, and `installSchema`) into their own module.
      Leave the socket client and `databaseDescribe` in `mainProcessSupport.ts`.
      Replace the `expect(child.exitCode).toBe(0)` in `installSchema` with a
      plain check. Why: The tools `criticalCss.ts` and `uiScreenshots.ts` import
      `bun:test` through this module. Also, `test-critical-css` lists
      `mainProcessSupport.ts` and its imports as inputs, so a change to the
      socket client reruns it. Impact: medium.
- [x] **Delete the tests of the test harness** — Files:
      `packages/testing/src/database.test.ts`,
      `packages/testing/src/mainProcessSupport.test.ts`. Change: Delete both
      files. They test `evaluationDatabase` cleanup, the timeouts of the helper
      pool, and the readiness parsing of `startProcess`. Why: AGENTS.md says not
      to add tests for tooling or build helpers, and these test only test
      infrastructure. `database.test.ts` also defines its own copy of
      `databaseDescribe`. Impact: medium.
- [x] **Share the repeated game-protocol steps** — Files:
      `packages/testing/src/mainProcessSupport.ts`,
      `packages/testing/src/uiScreenshotsCast.ts`,
      `packages/testing/src/mainProcess.test.ts`,
      `packages/testing/src/mainProcessDurability.test.ts`. Change: Export
      `closeTable` (all peers send `tableUnattend`, then wait for
      `tableRemoved`) from `uiScreenshotsCast.ts` into the support module, and
      use it in `mainProcess.test.ts`. Add `allConnected(peer)`, which waits for
      `connections` where every value is true. It is in `mainProcess.test.ts`
      and twice inline in `mainProcessDurability.test.ts`. Add
      `joinTable(peer, tableId)` for the `tableJoin` + `tableJoined` pair, which
      is in about 6 places. Why: The same request/wait sequences are copied
      between tests and the screenshot cast. Impact: medium.
- [x] **Remove the libpq key=value parser from `evaluationDatabase`** — Files:
      `packages/testing/src/database.ts`. Change: Accept only a `postgres://`
      URL. Delete the `selector.split(/\s+/u)` branch, and the second local-host
      check, which repeats the `refine` in `evaluationConnectionSchema`. Why:
      `runTests.ts`, `ci.yml`, and `claude.yml` all pass URLs, so the branch
      adds flexibility that nothing uses. Impact: low.
- [x] **Move the checkpoint schema into its only test** — Files:
      `packages/testing/src/mainProcessSupport.ts`,
      `packages/testing/src/mainProcess.test.ts`. Change: Move
      `rustProgressTableSchema`, its sub-schemas, and `CheckpointProgress` into
      `mainProcess.test.ts`, the only file that uses them. Why: Shared support
      code should hold only what is shared. Impact: low.
- [x] **Name the output limit of `startProcess`** — Files:
      `packages/testing/src/mainProcessSupport.ts`. Change: Name the `32_768`
      output-tail limit once (it appears twice). Also rename `buildRust`, which
      only copies the binary, to `copyServerBinary`. Why: AGENTS.md says to name
      constants once, and the name `buildRust` is wrong. Impact: low.

#### Screenshot harness (`uiScreenshots*`)

- [x] **Move Bob's game out of `createCast`** — Files:
      `packages/testing/src/uiScreenshotsCast.ts`. Change: Move the
      `startBobsGame` closure (about 680 lines) into its own module as
      `createBobsGame(...)`. Make the parts that only read events pure
      functions: `readTurn`, `countClues`, and a new `readBoard(events)` that
      returns the removed cards, the stack tops, and the discard counts. Today
      `handAt`, `discardTurns`, and `emptyDeck` each rebuild these maps. Why:
      `createCast` is about 880 lines of nested closures, and the board logic is
      written three times. Impact: high.
- [x] **Filter out inverted-suit cards in one place** — Files:
      `packages/testing/src/uiScreenshotsCast.ts`. Change: Have `handAt` mark
      `inverted`, or add `movableCards(index)`. Delete the 4 copies of
      `variant.suits[x.suitIndex]?.inverted !== true` (in `play`, `strikeOut`,
      `discardTurns`, and `emptyDeck`). Why: The same rule is copied, and its
      comment is copied with it. Impact: low.
- [x] **Add a helper for the "settings saved" barrier and for account sessions**
      — Files: `packages/testing/src/uiScreenshotsCast.ts`. Change: Add
      `flush(peer)` for `await peer.request("chatPmHistory", { limit: 1 })`,
      which appears 3 times, each with the same comment. Also add one helper for
      "connect Alice and Bob, play games, close both", which `seed`,
      `createCast`, and `saveGames` each repeat. Why: The same blocks are
      copied. Impact: low.
- [x] **Make `path: "/"` and `loggedIn: true` defaults of `State`** — Files:
      `packages/testing/src/uiScreenshotsStates.ts`,
      `packages/testing/src/uiScreenshots.ts`. Change: Make `path` optional with
      the default `"/"`, and make `loggedIn` default to true (or replace it with
      `loggedOut?: true`). About 80 states repeat `path: "/"` and
      `loggedIn: true`. Why: This removes about 160 lines of boilerplate from an
      1844-line file. Impact: medium.
- [x] **Merge screenshot states that show the same screen** — Files:
      `packages/testing/src/uiScreenshotsStates.ts`. Change: AGENTS.md wants one
      state per screen or main element. These pairs show the same screen:
  - Delete `new-ui-play`. `new-ui-misplay` makes the same play first.
  - Give `replay` the deck hover of `replay-tooltip`, and delete
    `replay-tooltip`.
  - Give `new-ui-empty-deck` the `hover: scrollTableToBottom` of
    `new-ui-stack-strip`, and delete `new-ui-stack-strip`. Both run the slow
    `emptyDeck()` in a 5-player game.
  - Delete `create-game`. `create-game-errors` shows the same form.
  - Delete `new-ui-classic`. `classic-game-chat` shows the same switch to the
    classic screen, plus the chat.

  Why: Each kept state adds setup time to every run and duplicates the
  screenshots. Impact: medium.

- [x] **Reuse page helpers in the states** — Files:
      `packages/testing/src/uiScreenshotsStates.ts`,
      `packages/testing/src/uiScreenshotsPage.ts`. Change:
  - In `new-ui-idle-warning`, use `openGameWithRoutedSocket`. Today it copies
    the route, the reload, `useStylesheet`, `waitForURL`, and the wait for the
    hand.
  - In `pregame-chat` and `pregame-find-variant`, use
    `clickPanelButton(page, "game-chat")` in place of the copied
    `#lobby-toggle-show-game-chat` dispatch.
  - In `password-modal`, use the existing `clickRow` (export it) in place of the
    second retry loop (`MAX_CLICK_ATTEMPTS`).
  - Name the playable-card locator
    `'#game-new-ui button[aria-label*="to the play stacks or the discard pile"]'`
    once. Four states repeat it.

  Why: The same logic is copied, with different retry counts. Impact: medium.

- [x] **Name the bundle href and the shared locators once** — Files:
      `packages/testing/src/uiScreenshots.ts`,
      `packages/testing/src/uiScreenshotsPage.ts`,
      `packages/testing/src/uiScreenshotsStates.ts`,
      `packages/testing/src/browserSupport.ts`. Change: Export
      `BUNDLE_HREF = /public/css/${BUNDLE_FILENAME}` from `browserSupport.ts`,
      in place of the 3 inline copies. Add `nextPlayersClueButton(page)`, which
      `pointAtNextPlayersClueButton` and `chooseClueForNextPlayer` both build.
      Name `"#game-new-ui [data-hand]"` once. Why: Constants and locators are
      written several times. Impact: low.
- [x] **Tidy small things in `uiScreenshots.ts`** — Files:
      `packages/testing/src/uiScreenshots.ts`. Change: In `linkPublicFiles`, use
      one path list instead of `[from, to]` pairs, which are always equal.
      Replace the two copies of
      `ReturnType<Awaited<ReturnType<typeof evaluationDatabase>>["connect"]>`
      with `postgres.Sql`. Pass `options`, `compareBundle`, and `results` to
      `capture` and `captureState` as one run object, instead of 7 positional
      parameters. Why: These remove noise. Impact: low.
- [x] **Replace the fixed sleeps in the page helpers** — Files:
      `packages/testing/src/uiScreenshotsPage.ts`. Change: `settle` waits a
      fixed `CANVAS_SETTLE_MILLISECONDS` (400 ms) after `isGameScreenResized`,
      and `clickRow` waits a fixed `ROW_CLICK_DELAY_MILLISECONDS` (700 ms)
      before each click. Wait for a condition instead, such as a Konva draw
      flag, or a data attribute that the lobby clears when a row accepts clicks.
      Why: AGENTS.md says "Wait for what the page does, not for a fixed time.",
      and these sleeps run at every size of every classic-screen state. Impact:
      low. Partly done: `settle` waits for Konva. The row-click delay stays,
      because the lobby's own rule is a time.
- [x] **Remove the support for old `buildCss.mts` refs** — Files:
      `packages/testing/src/browserSupport.ts`. Change: In `buildRefBundle`,
      stop looking up `packages/scripts/src/buildCss.mts`, which was deleted on
      2026-12-02 (3d2fcc8a7). Why: It is compatibility code for old refs, and
      the project prefers no backwards compatibility. Impact: low.

#### Turborepo and lint entry point

- [x] **Add `server/**` to the inputs of `test-critical-css`** — Files:
      `turbo.json`. Change: Add `server/**` (except `server/**/target/**`) to
      the inputs of `//#test-critical-css`. Today it lists only
      `server/templates/**`. Why: The test builds and runs the server, and the
      login page that it measures comes from minijinja with data from
      `server/src`. A Rust change to that page gets a stale cached pass. Impact:
      medium.
- [x] **Move the repeated `env` lists to `globalEnv` and
      `globalPassThroughEnv`** — Files: `turbo.json`. Change: Put `CI`,
      `ImageOS`, `ImageVersion`, `RUNNER_ARCH`, and `RUNNER_OS` in `globalEnv`.
      Put `CARGO_HOME`, `CARGO_INCREMENTAL`, `CARGO_PROFILE_DEV_DEBUG`, and
      `RUSTUP_HOME` in `globalPassThroughEnv`. Remove them from the 12 tasks
      that repeat them. Why: About 60 lines are copied, and a new task can miss
      one. Impact: medium. Partly done: only `globalPassThroughEnv`. Hashing the
      runner variables would empty the CI cache at each runner update.
- [x] **Exclude every screenshot file from `test-bun` with one glob** — Files:
      `turbo.json`. Change: Replace the 4 entries
      `!packages/testing/src/uiScreenshots.ts`, `…Cast.ts`, `…Page.ts`, and
      `…States.ts` in `//#test-bun` with the one glob
      `!packages/testing/src/uiScreenshots*.ts`. Why: Today
      `uiScreenshotsChecks.ts` and `uiScreenshotsOptions.ts` are missing from
      the list, so a change to them reruns the Bun suite, and no test imports
      them. Impact: low.
- [x] **Use `run_repository_check` for Rust in `lint.sh`** — Files: `lint.sh`.
      Change: Delete `lint_rust`, and call
      `run_parallel rust run_repository_check lint-rust`. The root script
      `lint-rust` already runs `scripts/lint/check-rust.sh`. Why: The function
      copies `run_repository_check`. Impact: low.
- [ ] **Remove stale names from the `complete-cli check --ignore` list** —
      Files: `scripts/lint/check-templates.sh`. Change: Remove `build.ts` and
      `lint.ts`. No such files exist. Why: Dead configuration. Impact: low.

#### Shared config across packages Not done: `complete-cli` fails without these template names.

- [x] **Read the Vite aliases from `tsconfig.monorepo.json`** — Files:
      `packages/client/vite.config.ts`, `tsconfig.monorepo.json`. Change:
      Replace the hand-written `resolve.alias` map with Vite 8's
      `resolve.tsconfigPaths: true`, so that the `paths` in
      `tsconfig.monorepo.json` are the only list. Check the
      `@hanabi-live/game/testing` ordering after the change. Why: The two lists
      of package aliases must stay the same. Impact: medium.
- [x] **Take the Node lib list from `complete-tsconfig`** — Files:
      `packages/scripts/tsconfig.json`. Change: Extend
      `complete-tsconfig/tsconfig.node.json` (before
      `../../tsconfig.monorepo.json`, which keeps `module`, `target`, and
      `types`). Delete the hand-copied `lib` list, which equals that of
      `@tsconfig/node-lts`. Why: It is a copy of the upstream config. Impact:
      low.
- [x] **Keep one list of the CSS stylesheets and the client source directories**
      — Files: `scripts/lint/check-css.sh`,
      `packages/scripts/src/checkUnusedCss.ts`,
      `packages/scripts/src/buildCss.ts`,
      `packages/testing/src/browserSupport.ts`. Change: Today the stylesheet
      list (`defaults.css`, `app/*.css`, `overrides.css`) is in both
      `check-css.sh` and `checkUnusedCss.ts`. The client and server source
      directories are in `ICON_SOURCE_DIRECTORIES`, in `CONTENT`, and in
      `buildRefBundle`. Move the shell greps of `check-css.sh` into
      `checkUnusedCss.ts`, and export the shared lists from one module. Why: A
      moved directory must be changed in 3 or 4 places. Impact: medium.
- [x] **Define `REPO_ROOT` once in `packages/scripts`** — Files:
      `packages/scripts/src/*.ts`. Change: Export `REPO_ROOT` from one module,
      such as `fontAwesome.ts`, which already defines it. Delete the 8 local
      copies, which mix `import.meta.dir` and `import.meta.dirname`, and the
      indirect `PACKAGE_ROOT` in `update.ts` and `lintPackageJson.ts`. Also
      inline `dependencyCatalog.ts` into `lintPackageJson.ts`, its only user.
      Why: The same path is computed 8 ways. Impact: low.

#### Scripts (`packages/scripts`, `scripts/`)

- [ ] **Write `version.js` in one place** — Files:
      `packages/scripts/src/dev.ts`, `scripts/dev/set-version.sh`. Change: In
      `writeVersion`, run `scripts/dev/set-version.sh` instead of writing the
      `// @ts-nocheck\n\nexport const VERSION = ...` text again. Why: The file
      format is defined twice, and only the shell copy writes the file
      atomically. Impact: low. Not done: `dev.ts` writes the revision that the
      running server was built from, which can differ from `HEAD`.
- [x] **Read the database defaults once in `dev.ts`** — Files:
      `packages/scripts/src/dev.ts`. Change: Read `DB_USER` and `DB_NAME` once
      in `ensureEnv`. Today `psqlCommand` and `explainReset` each call
      `setting(env, ...)` with the same defaults. Also, the error message "Is
      something else using port 5432?" should use `DB_PORT`, which `compose.yml`
      honors. Why: Repeated defaults, and the message can be wrong. Impact: low.
- [x] **Validate payloads in `checkDeployment.ts` with `serverFrameViolation`**
      — Files: `packages/scripts/src/checkDeployment.ts`,
      `packages/testing/src/serverFrames.ts`. Change: Move `checkDeployment.ts`
      into `packages/testing`, or move `serverFrames.ts` to a place both can
      import. Then replace the hand-written schema lookup with
      `serverFrameViolation`. Also replace the one-item `REQUIRED` array and its
      set logic with a plain wait for `welcome`. Why: The same frame check is
      written twice. Impact: low.
- [x] **Export the libpq variables in `env.sh`, and drop the copied psql
      connection flags** — Files: `scripts/lib/env.sh`,
      `scripts/lib/database.sh`, `scripts/dev/import-db.sh`,
      `scripts/dev/sanitize-local-db.sh`, `scripts/admin/database-shell.sh`,
      `scripts/admin/database-backup.sh`. Change: Export `PGHOST`, `PGPORT`,
      `PGUSER`, `PGPASSWORD`, and `PGDATABASE` from `env.sh`. Then `sql`,
      `psql`, and `pg_dump` need no
      `PGPASSWORD=... --host --port --username --dbname`, which is repeated in 5
      places. `sanitize-local-db.sh` can call `sql --single-transaction`. Why:
      The same connection line is copied in 5 scripts. Impact: medium.
      `install/deploy.py` keeps its own psql flags.
- [x] **Share the user lookup of `unban.sh` and `change-password.sh`** — Files:
      `scripts/admin/unban.sh`, `scripts/admin/change-password.sh`,
      `scripts/lib/database.sh`. Change: Move the identical "username exists"
      check and the "Their last IP address is" lookup into a `require_user`
      function in `database.sh`. Why: The two scripts copy the same 8 lines.
      Impact: low.
- [x] **Share the generator scaffold of the two `generate-*.sh` scripts** —
      Files: `scripts/dev/generate-protocol.sh`,
      `scripts/dev/generate-test-variants.sh`, `scripts/dev/format-rust.sh`.
      Change: Move the `[--check]` usage check, the temporary file, the pipe
      through Prettier, and the diff-or-copy step into one function in
      `scripts/lib`. Why: The `--check` handling is copied 3 times. Impact: low.
- [x] **Merge the admin request helpers, and stop `common.sh` overwriting
      `DIR`** — Files: `scripts/localhost/common.sh`, `scripts/localhost/*.sh`,
      `scripts/admin/system-upgrade.sh`. Change: Replace `admin_command` and
      `admin_command_post` with `admin_request <path> [curl args]`, which
      `delete-user.sh` and `rename-user.sh` already call directly. Use a local
      name such as `LOCALHOST_DIR` in `common.sh`, as `env.sh` does with
      `LIB_DIR`. Today `system-upgrade.sh` finds `gracefulStop.sh` only because
      the overwritten `DIR` still resolves. Why: There are two thin wrappers,
      and the overwrite is a hidden hazard. Impact: low.

#### Deployment and CI

- [x] **Remove the `GITHUB_TOKEN_PERSONAL_CLASSIC` fallback** — Files:
      `deploy.sh`, `install/release.py`. Change: Read only `GH_TOKEN` or
      `GITHUB_TOKEN`, which AGENTS.md documents. Why: A third token name is
      configuration that nothing needs. Impact: low.
- [x] **Name the production host and directory once in `deploy.sh`** — Files:
      `deploy.sh`. Change: Add `HOST=root@hanab.live` and
      `INSTALL_DIR=/home/hanabi/hanabi-live`, and use them in the 6 SSH calls,
      the usage text, and the error messages. Why: AGENTS.md says to name a
      value once. Impact: low.
- [x] **Remove the paths that do not exist from the TypeDoc inputs** — Files:
      `scripts/ci/typedoc_deployment.py`,
      `.github/actions/setup-bun/action.yml`. Change: Remove `.npmrc`,
      `patches`, `:(top,glob)typedoc*`, `:(top,glob).typedoc*`, `tsdoc.json`,
      and `.config` from `INPUTS`, and `.npmrc` from the cache key of
      `setup-bun`. None of these exist. Why: These are dead template leftovers.
      Impact: low.
- [x] **Compute each repeated `hashFiles` key once in `ci.yml`** — Files:
      `.github/workflows/ci.yml`. Change: The cspell and Prettier caches each
      write their long `hashFiles(...)` list twice (in `key` and in
      `restore-keys`). Compute each hash once in a step output, and use it in
      both places. Why: The two copies can drift apart, and then the restore
      never matches. Impact: low.

#### Editor and misc config

- [x] **Delete the empty VS Code launch file** — Files: `.vscode/launch.json`.
      Change: Delete it. It has `"configurations": []`. Why: Dead file. Impact:
      low.
- [x] **Remove dead CSpell ignores** — Files: `cspell.config.jsonc`. Change: In
      the customization block, remove the second `"*.min.js"` (the template part
      already lists it) and `"go.sum"` (the repository has no Go code). Why:
      Dead entries. Impact: low.
