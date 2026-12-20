use super::{
    AGGREGATE_STATEMENT_TIMEOUT, HttpError, PAGE_PARAMETERS, Page, Params, PublicState, Query,
    Result, integer, large_page, pagination, scan,
};
use crate::archive::GameRecord;
use crate::errors::StatementLimit;
use anyhow::Context as _;
use hanabi_protocol::GameListColumn as Column;
use hanabi_protocol::PublicGameList;
use sqlx::{Postgres, QueryBuilder};

const GAME_COLUMNS: &str = "g.id,g.name,g.num_players,g.variant_id,
    g.time_base,g.time_per_turn,g.seed,g.score,g.num_turns,g.end_condition,g.datetime_started,g.datetime_finished";

const SORTABLE_COLUMNS: &[Column] = &[Column::GameId, Column::NumPlayers, Column::Score];

const fn column_field(column: Column) -> &'static str {
    match column {
        Column::GameId => "id",
        Column::NumPlayers => "num_players",
        Column::Score => "score",
    }
}

/// The columns that a game list filters by. The games on a seed share its player count and variant.
const fn filterable_columns(list: PublicGameList) -> &'static [Column] {
    match list {
        PublicGameList::Seed => &[Column::GameId, Column::Score],
        PublicGameList::History | PublicGameList::Tags | PublicGameList::Tag => Column::ALL,
    }
}

/// The query parameters that a game list takes: paging, `sort` with a column's name, `order` with
/// `asc` or `desc`, `filter[name]` with a column's value, `filter[variant]` with part of a
/// variant's name, `filter[recipe]` with a variant's recipe, `filter[player]` with parts of
/// players' names (see `PLAYER_FILTER`), and `start` and `end` with the lowest and highest game ID.
/// The games on a seed share its variant.
pub(super) fn list_parameters(list: PublicGameList) -> Vec<String> {
    let text_filters: &[&str] = match list {
        PublicGameList::Seed => &[PLAYER_FILTER],
        PublicGameList::History | PublicGameList::Tags | PublicGameList::Tag => {
            &[VARIANT_FILTER, RECIPE_FILTER, PLAYER_FILTER]
        }
    };
    PAGE_PARAMETERS
        .into_iter()
        .chain(["sort", "order", "start", "end"])
        .chain(text_filters.iter().copied())
        .map(str::to_owned)
        .chain(
            filterable_columns(list)
                .iter()
                .map(|&c| format!("filter[{}]", c.name())),
        )
        .collect()
}

#[derive(sqlx::FromRow)]
struct HistoryRow {
    #[sqlx(flatten)]
    game: GameRecord,
    names: Vec<String>,
    seed_count: i32,
    tags: Vec<String>,
}

#[derive(Clone, Default)]
pub(super) struct Selection {
    pub users: Vec<i32>,
    pub seed: Option<String>,
    pub start: Option<i64>,
    pub end: Option<i64>,
    pub tag: Option<String>,
    pub tag_user: Option<i32>,
    /// Each column's required value.
    pub filters: Vec<(&'static str, i64)>,
    /// The variants that match `filter[variant]` and `filter[recipe]`. PostgreSQL can estimate
    /// how many games a known variant has, but not one that a subquery finds: it then guesses a
    /// few hundred games, and checks every game of a popular variant for the player, which
    /// took more than 2 seconds for No Variant.
    pub variant_ids: Option<Vec<i32>>,
    /// The patterns of `filter[player]`. Each game has a player whose name matches each one.
    pub player_patterns: Vec<String>,
}

/// The query parameter that finds games by part of their variant's name, ignoring case.
const VARIANT_FILTER: &str = "filter[variant]";

/// The query parameter that finds the games of the variant with a recipe, or with the same suits in
/// another order.
const RECIPE_FILTER: &str = "filter[recipe]";

/// The query parameter that finds games by parts of their players' names, ignoring case. Commas
/// separate the names, and a game must have a player for each one. A player's history leaves out
/// its own players, who are in every game.
const PLAYER_FILTER: &str = "filter[player]";

/// The text of a text filter, which is at most `MAX_GAME_SEARCH_LENGTH` characters. It is None
/// when the request does not have the filter, or when its text is blank.
fn text_filter<'a>(q: &'a Query, name: &str) -> Result<Option<&'a str>> {
    let Some(text) = q.get(name) else {
        return Ok(None);
    };
    if text.chars().count() > hanabi_protocol::MAX_GAME_SEARCH_LENGTH {
        return Err(HttpError::bad(format!(
            "The {name} filter can have at most {} characters.",
            hanabi_protocol::MAX_GAME_SEARCH_LENGTH
        )));
    }
    let text = text.trim();
    Ok((!text.is_empty()).then_some(text))
}

/// A pattern for `ILIKE` that finds the names that contain the text, with the text's wildcard
/// characters escaped.
fn contains_pattern(text: &str) -> String {
    let mut pattern = String::from("%");
    for c in text.chars() {
        if matches!(c, '\\' | '%' | '_') {
            pattern.push('\\');
        }
        pattern.push(c);
    }
    pattern.push('%');
    pattern
}

pub(super) async fn players(
    state: &PublicState,
    params: &Params,
    multiple: bool,
) -> Result<Vec<(i32, String)>> {
    let mut users = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for i in 1..=if multiple {
        hanabi_protocol::MAX_PLAYERS
    } else {
        1
    } {
        let Some(name) = params.get(&format!("player{i}")).filter(|n| !n.is_empty()) else {
            if i == 1 {
                return Err(HttpError::bad("You must specify a player."));
            }
            break;
        };
        let normalized = crate::accounts::normalize_string(name);
        if !seen.insert(normalized.clone()) {
            return Err(HttpError::bad("You cannot specify the same player twice."));
        }
        let user = sqlx::query!(
            "SELECT id, username FROM users WHERE normalized_username = $1",
            normalized
        )
        .fetch_optional(&state.pool)
        .await?
        .map(|row| (row.id, row.username));
        users.push(user.ok_or_else(|| {
            HttpError::not_found(if multiple {
                format!("No player is named \"{name}\".")
            } else {
                "That player does not exist in the database.".into()
            })
        })?);
    }
    Ok(users)
}

/// The games that a list shows: a player's history, the games on a seed, a player's tagged games,
/// or the games with a tag.
pub(super) async fn selection(
    state: &PublicState,
    p: &Params,
    list: PublicGameList,
) -> Result<Selection> {
    let mut s = Selection::default();
    match list {
        PublicGameList::History => {
            s.users = players(state, p, true)
                .await?
                .into_iter()
                .map(|u| u.0)
                .collect();
        }
        PublicGameList::Seed => {
            s.seed = p.get("seed").filter(|v| !v.is_empty()).cloned();
            if s.seed.is_none() {
                return Err(HttpError::bad("You must specify a seed."));
            }
        }
        PublicGameList::Tags => s.tag_user = Some(players(state, p, false).await?[0].0),
        PublicGameList::Tag => {
            let tag = p
                .get("tag")
                .filter(|v| !v.is_empty())
                .ok_or_else(|| HttpError::bad("You must specify a tag."))?;
            s.tag = Some(crate::model::normalize_tag(tag).map_err(HttpError::bad)?);
        }
    }
    Ok(s)
}

/// Pushes `AND g.<column> <op> <value>`, binding the column's own type: a cast column, such as
/// `g.id::bigint`, cannot use its index. A value outside the column's range matches every row or
/// none, so it is decided here instead of being sent to PostgreSQL, which would reject it.
fn push_compare(qb: &mut QueryBuilder<Postgres>, column: &str, op: &str, value: i64) {
    let in_range = if column == "id" {
        i32::try_from(value).map(|value| {
            qb.push(" AND g.").push(column).push(op).push_bind(value);
        })
    } else {
        i16::try_from(value).map(|value| {
            qb.push(" AND g.").push(column).push(op).push_bind(value);
        })
    }
    .is_ok();
    let matches_all = (op == ">=" && value < 0) || (op == "<=" && value > 0);
    if !in_range && !matches_all {
        qb.push(" AND FALSE");
    }
}

// Optional filters and sort orders are assembled per request so PostgreSQL can plan each
// combination against the large games table; a static `$n IS NULL OR ...` query would
// share one generic plan. Values are always bound, and tests cover each filter and order.
// "selected" is not materialized, so that counting and paging plan separately: a materialized
// result would copy every matching game before the page could use an index.
// The queries that use it are not prepared (`persistent(false)`). A prepared statement switches to
// a generic plan after five runs on one connection. That plan does not know which players are
// selected, and it can join the two players with the most games first: about 0.5 s instead of 5 ms
// for 4 players who share 1 game, 2 of whom are bots with 95,000 games each.
#[expect(
    clippy::disallowed_methods,
    reason = "the filters and sort order are composed at run time"
)]
fn selected(s: Selection) -> QueryBuilder<Postgres> {
    let mut qb = QueryBuilder::new("WITH selected AS NOT MATERIALIZED (SELECT ");
    qb.push(GAME_COLUMNS).push(" FROM games g WHERE TRUE");
    for &id in &s.users {
        qb.push(
            " AND EXISTS (SELECT 1 FROM game_participants gp WHERE gp.game_id=g.id AND gp.user_id=",
        )
        .push_bind(id)
        .push(")");
    }
    if let Some(seed) = s.seed {
        if let Some(variant) = crate::game::seed_variant(&seed) {
            qb.push(" AND g.variant_id=").push_bind(variant);
        }
        qb.push(" AND g.seed=").push_bind(seed);
    }
    if let Some(id) = s.start {
        push_compare(&mut qb, "id", ">=", id);
    }
    if let Some(id) = s.end {
        push_compare(&mut qb, "id", "<=", id);
    }
    if let Some(tag) = s.tag {
        qb.push(" AND EXISTS(SELECT 1 FROM game_tags gt WHERE gt.game_id=g.id AND gt.tag=")
            .push_bind(tag)
            .push(")");
    }
    if let Some(user) = s.tag_user {
        qb.push(" AND EXISTS(SELECT 1 FROM game_tags gt WHERE gt.game_id=g.id AND gt.user_id=")
            .push_bind(user)
            .push(")");
    }
    for (column, value) in s.filters {
        push_compare(&mut qb, column, "=", value);
    }
    if let Some(ids) = s.variant_ids {
        qb.push(" AND g.variant_id=ANY(").push_bind(ids).push(")");
    }
    for pattern in s.player_patterns {
        qb.push(" AND EXISTS(SELECT 1 FROM game_participants o JOIN users u ON u.id=o.user_id WHERE o.game_id=g.id AND u.username ILIKE ")
            .push_bind(pattern);
        if !s.users.is_empty() {
            qb.push(" AND o.user_id<>ALL(")
                .push_bind(s.users.clone())
                .push(")");
        }
        qb.push(")");
    }
    qb
}

pub(super) async fn list(
    state: &PublicState,
    mut s: Selection,
    q: &Query,
    list: PublicGameList,
) -> Result<hanabi_protocol::GamePage> {
    // The games on a seed share its variant.
    let one_variant = match list {
        PublicGameList::Seed => true,
        PublicGameList::History | PublicGameList::Tags | PublicGameList::Tag => false,
    };
    let page = pagination(q)?;
    let column = match q.get("sort") {
        None if one_variant => Column::Score,
        None => Column::GameId,
        Some(name) => Column::from_name(name)
            .filter(|column| SORTABLE_COLUMNS.contains(column))
            .ok_or_else(|| {
                HttpError::bad(format!(
                    "Sort by one of: {}",
                    SORTABLE_COLUMNS
                        .iter()
                        .map(|c| c.name())
                        .collect::<Vec<_>>()
                        .join(", ")
                ))
            })?,
    };
    let direction = match q.get("order") {
        None | Some("desc") => "DESC",
        Some("asc") => "ASC",
        Some(_) => return Err(HttpError::bad("The order must be asc or desc.")),
    };
    let mut filters = Vec::new();
    for column in filterable_columns(list) {
        if let Some(value) = q.get(&format!("filter[{}]", column.name())) {
            let value = integer(value).ok_or_else(|| {
                HttpError::bad(format!("Invalid numeric filter for: {}", column.name()))
            })?;
            filters.push((column_field(*column), value));
        }
    }
    s.filters = filters;
    if !one_variant {
        let pattern = text_filter(q, VARIANT_FILTER)?.map(contains_pattern);
        let recipe = text_filter(q, RECIPE_FILTER)?
            .map(|recipe| {
                hanabi_engine::canonical_recipe(recipe)
                    .map_err(|error| HttpError::bad(format!("{error:#}")))
            })
            .transpose()?;
        if pattern.is_some() || recipe.is_some() {
            s.variant_ids = Some(
                sqlx::query_scalar!(
                    "SELECT id FROM variants WHERE ($1::text IS NULL OR name ILIKE $1) AND ($2::text IS NULL OR recipe = $2)",
                    pattern,
                    recipe
                )
                .fetch_all(&state.pool)
                .await?,
            );
        }
    }
    if let Some(text) = text_filter(q, PLAYER_FILTER)? {
        s.player_patterns = text
            .split(',')
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .map(contains_pattern)
            .collect();
    }
    s.start = game_id_bound(q, "start")?;
    s.end = game_id_bound(q, "end")?;
    let total = count(state, s.clone()).await?;
    let order = format!("g.{} {direction},g.id DESC", column_field(column));
    Ok(hanabi_protocol::GamePage {
        games: history(state, s, &order, page).await?,
        total,
    })
}

/// The query parameters of the list of every game. It has no `offset`, because PostgreSQL reads
/// every game that it skips, which takes seconds near the end of the list. It has no filters or
/// sort, because without a player to find the games by, some of them would read every game.
pub(super) const ALL_GAMES_PARAMETERS: [&str; 2] = ["start", "limit"];

/// The games from the `start` game ID, in the order of their IDs.
pub(super) async fn all_games(
    state: &PublicState,
    q: &Query,
) -> Result<hanabi_protocol::AllGamesPage> {
    let selection = Selection {
        start: game_id_bound(q, "start")?,
        ..Selection::default()
    };
    Ok(hanabi_protocol::AllGamesPage {
        games: history(state, selection, "g.id", pagination(q)?).await?,
    })
}

/// The lowest or highest game ID that a request asks for, from its `start` or `end` parameter.
fn game_id_bound(q: &Query, name: &str) -> Result<Option<i64>> {
    q.get(name)
        .map(|value| {
            integer(value)
                .ok_or_else(|| HttpError::bad(format!("The {name} game ID must be an integer.")))
        })
        .transpose()
}

/// How many games the selection has.
pub(super) async fn count(state: &PublicState, s: Selection) -> Result<hanabi_protocol::Count> {
    let mut qb = selected(s);
    qb.push(") SELECT count(*) FROM selected");
    let total: i64 = qb
        .build_query_scalar()
        .persistent(false)
        .fetch_one(&state.pool)
        .await?;
    Ok(hanabi_protocol::Count::try_from(total)?)
}

/// A page of the selected games, in `order`, which is SQL that sorts `g`.
async fn history(
    state: &PublicState,
    s: Selection,
    order: &str,
    page: Page,
) -> Result<Vec<hanabi_protocol::GameSummary>> {
    let tag_user = s.tag_user;
    let mut qb = selected(s);
    qb.push("), page AS MATERIALIZED (SELECT * FROM selected g ORDER BY ")
        .push(order)
        .push(" LIMIT ")
        .push_bind(page.limit)
        .push(" OFFSET ")
        .push_bind(page.offset);
    // Count the games of each seed once, not once for each row: the page of a seed has every game
    // of that seed, so a count for each row reads the seed's games once for each of them. That
    // took 4 seconds for a seed with 1,600 games. The first row of each seed counts, and a window
    // gives the count to the seed's other rows. A join of the page to a table of counts does not
    // work: PostgreSQL can guess that the page is small and compare each row with each count. For
    // 7,688 games of a "rainbow" filter, that took 11 seconds.
    qb.push("), counted AS (SELECT g.*,CASE WHEN row_number() OVER (PARTITION BY g.seed,g.variant_id)=1 THEN (SELECT count(*)::int FROM games o WHERE o.seed=g.seed AND o.variant_id=g.variant_id) END AS first_count FROM page g) SELECT ").push(GAME_COLUMNS);
    // Keep PostgreSQL's existing timestamp text, including fractional-second precision.
    qb.push(", ARRAY(SELECT u.username FROM game_participants gp JOIN users u ON u.id=gp.user_id WHERE gp.game_id=g.id ORDER BY gp.seat) AS names, max(g.first_count) OVER (PARTITION BY g.seed,g.variant_id) AS seed_count, COALESCE((SELECT array_agg(DISTINCT tag ORDER BY tag) FROM game_tags WHERE game_id=g.id");
    if let Some(user) = tag_user {
        qb.push(" AND user_id=").push_bind(user);
    }
    qb.push("),'{}') AS tags FROM counted g ORDER BY ")
        .push(order);
    // A page of the HTTP API can be much larger than a page of the website. Its games are scattered
    // across the database table, so reading their players from disk can take longer than the
    // pool's limit.
    let rows = if page.limit > hanabi_protocol::MAX_PAGE_LIMIT {
        let _reading = large_page(state).await?;
        let mut transaction = scan(state).await?;
        let rows = qb
            .build_query_as::<HistoryRow>()
            .persistent(false)
            .fetch_all(&mut *transaction)
            .await
            .context(StatementLimit(AGGREGATE_STATEMENT_TIMEOUT))?;
        transaction.commit().await?;
        rows
    } else {
        qb.build_query_as::<HistoryRow>()
            .persistent(false)
            .fetch_all(&state.pool)
            .await?
    };
    Ok(rows
        .into_iter()
        .map(|row| {
            // A game of another variant than its seed's is not on the seed's page, so it counts
            // only itself.
            let seed_count = if crate::game::seed_variant(&row.game.seed)
                .is_some_and(|variant| variant != row.game.variant_id)
            {
                1
            } else {
                row.seed_count
            };
            row.game.summary(row.names, row.tags, seed_count)
        })
        .collect::<anyhow::Result<Vec<_>>>()?)
}
