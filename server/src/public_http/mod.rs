//! Native, read-only public HTTP surface. The engine is injected so historical exports use
//! the same rules as live games rather than a second implementation.
mod catalog;
mod data;
mod pages;
mod replay;
pub(crate) mod security;
#[cfg(test)]
mod tests;
mod usage;

use axum::{
    Json, Router,
    extract::{ConnectInfo, Path, RawQuery, State},
    http::StatusCode,
    response::{IntoResponse, Redirect, Response},
    routing::get,
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::PgPool;
use std::{collections::HashMap, net::SocketAddr, path::PathBuf, sync::Arc};
use tower_http::compression::CompressionLayer;

pub(crate) use hanabi_protocol::API_PREFIX;

/// The Hanabi Engine's analysis page. The engine's repository publishes it, so that it changes
/// with the engine. "/engine" sends a browser there with its query; the browser keeps the
/// fragment, which can hold the game to analyze.
const ENGINE_PAGE_URL: &str = "https://zamiell.github.io/hanabi-engine/";

/// How long browsers keep a release's versioned assets, which never change under the same URL.
const VERSIONED_ASSET_MAX_AGE_SECONDS: i64 = 365 * hanabi_protocol::SECONDS_PER_DAY;

#[derive(Clone)]
pub struct PublicConfig {
    pub root: PathBuf,
    pub session_secret: Arc<str>,
    pub domain: Arc<str>,
    pub use_tls: bool,
    pub client_version: Arc<str>,
    pub is_dev: bool,
}

#[derive(Clone)]
struct PublicState {
    pool: PgPool,
    config: PublicConfig,
    templates: Arc<minijinja::Environment<'static>>,
    seed_averages: Arc<std::sync::Mutex<pages::SeedAverages>>,
    api_usage: Arc<usage::ApiUsage>,
    /// Bounds the pages of more than `MAX_PAGE_LIMIT` games that read at once (see
    /// `LARGE_PAGES_AT_ONCE`).
    large_pages: Arc<tokio::sync::Semaphore>,
    /// The hash of each file under "public" that a request has named with a hash (see
    /// `ASSET_HASH_LENGTH`). The files of a release do not change while it runs. It holds only
    /// files that exist, so requests for other paths cannot make it grow.
    asset_hashes: Arc<std::sync::Mutex<HashMap<String, String>>>,
}

use crate::errors::HttpError;
type Result<T> = std::result::Result<T, HttpError>;

type Params = HashMap<String, String>;

/// The paths of a history of up to `MAX_PLAYERS` players: `root`, then `root/{player1}`, up to
/// `root/{player1}/.../{playerN}`.
fn history_paths(root: &str) -> Vec<String> {
    let mut path = root.to_owned();
    let mut paths = vec![path.clone()];
    for i in 1..=hanabi_protocol::MAX_PLAYERS {
        path = format!("{path}/{{player{i}}}");
        paths.push(path.clone());
    }
    paths
}

/// A path parameter that the request must give, or the error that says so.
fn required<'a>(params: &'a Params, name: &str, missing: &'static str) -> Result<&'a str> {
    params
        .get(name)
        .map(String::as_str)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| HttpError::bad(missing))
}

fn required_seed(params: &Params) -> Result<&str> {
    required(params, "seed", "You must specify a seed.")
}

/// The tag that the path names, normalized.
fn required_tag(params: &Params) -> Result<String> {
    crate::model::normalize_tag(required(params, "tag", "You must specify a tag.")?)
        .map_err(HttpError::bad)
}
use crate::query::Query;

/// Parses a request's query string, rejecting any parameter that the URL does not take.
fn strict_query(raw: Option<&str>, accepted: &[&str]) -> Result<Query> {
    let query = Query::parse(raw, accepted).map_err(HttpError::bad)?;
    refuse_nul(query.values())?;
    Ok(query)
}

/// Rejects a request whose path or query has a NUL character, which PostgreSQL text cannot hold.
fn refuse_nul<'a>(values: impl IntoIterator<Item = &'a str>) -> Result<()> {
    if values.into_iter().any(|value| value.contains('\0')) {
        return Err(HttpError::bad("The URL cannot have a NUL character."));
    }
    Ok(())
}

pub(super) use hanabi_protocol::DEFAULT_PAGE_LIMIT;

/// The most games that a page of the HTTP API can have. It is larger than `MAX_PAGE_LIMIT`, which
/// limits the pages that people read, so that a script can fetch a long history in a few requests.
const MAX_API_PAGE_LIMIT: i64 = 10_000;

/// How long a statistics scan or a page of more than `MAX_PAGE_LIMIT` games may run, longer than
/// the lobby pool's usual limit.
const AGGREGATE_STATEMENT_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(20);

/// The most pages of more than `MAX_PAGE_LIMIT` games that read at once. A script can ask for many
/// of them together, and each one can hold a connection of the lobby pool for seconds. The other
/// connections stay free for the public pages and the lobby's statistics.
const LARGE_PAGES_AT_ONCE: usize = 1;

/// Waits until a page of more than `MAX_PAGE_LIMIT` games can read. The page reads while it holds
/// the permit.
async fn large_page(state: &PublicState) -> Result<tokio::sync::SemaphorePermit<'_>> {
    let Ok(permit) =
        tokio::time::timeout(AGGREGATE_STATEMENT_TIMEOUT, state.large_pages.acquire()).await
    else {
        return Err(HttpError::refused(
            StatusCode::SERVICE_UNAVAILABLE,
            "The server is busy reading other large pages. Please try again later, or ask for fewer games.",
        ));
    };
    Ok(permit?)
}

/// A transaction whose statements may run for up to `AGGREGATE_STATEMENT_TIMEOUT`.
async fn scan(state: &PublicState) -> Result<sqlx::Transaction<'static, sqlx::Postgres>> {
    Ok(
        crate::store::begin_with_statement_timeout(&state.pool, AGGREGATE_STATEMENT_TIMEOUT)
            .await?,
    )
}

/// The query parameters that page a list.
const PAGE_PARAMETERS: [&str; 2] = ["offset", "limit"];

/// A page of a list: at most `limit` rows, after the first `offset`.
#[derive(Clone, Copy)]
struct Page {
    limit: i64,
    offset: i64,
}

/// The page that a request asks for. Without `limit`, a page has `DEFAULT_PAGE_LIMIT` rows, and
/// without `offset`, it is the first page.
fn pagination(q: &Query) -> Result<Page> {
    let limit = match q.get("limit") {
        None => DEFAULT_PAGE_LIMIT,
        Some(limit) => integer(limit)
            .filter(|n| (1..=MAX_API_PAGE_LIMIT).contains(n))
            .ok_or_else(|| {
                HttpError::bad(format!(
                    "The limit must be between 1 and {MAX_API_PAGE_LIMIT}."
                ))
            })?,
    };
    let offset = match q.get("offset") {
        None => 0,
        Some(offset) => integer(offset)
            .filter(|n| (0..=hanabi_protocol::MAX_SAFE_INTEGER).contains(n))
            .ok_or_else(|| {
                HttpError::bad(format!(
                    "The offset must be an integer from 0 to {}.",
                    hanabi_protocol::MAX_SAFE_INTEGER
                ))
            })?,
    };
    Ok(Page { limit, offset })
}
fn integer(s: &str) -> Option<i64> {
    let digits = s.strip_prefix(['+', '-']).unwrap_or(s);
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    s.parse().ok()
}
fn encoded(s: &str) -> String {
    percent_encoding::utf8_percent_encode(s, percent_encoding::NON_ALPHANUMERIC).to_string()
}

pub fn router(pool: PgPool, config: &PublicConfig) -> Router {
    let state = PublicState {
        pool,
        config: config.clone(),
        templates: Arc::new(pages::templates()),
        seed_averages: Arc::default(),
        api_usage: Arc::default(),
        large_pages: Arc::new(tokio::sync::Semaphore::new(LARGE_PAGES_AT_ONCE)),
        asset_hashes: Arc::default(),
    };
    let mut router = Router::new();
    for path in [
        "/",
        "/lobby",
        "/pre-game",
        "/pre-game/{tableId}",
        "/game",
        "/game/{tableId}",
        "/game/{tableId}/shadow/{seat}",
        "/replay",
        "/replay/{databaseId}",
        "/replay/{databaseId}/{turnId}",
        "/shared-replay",
        "/shared-replay/{databaseId}",
        "/shared-replay/{databaseId}/{turnId}",
        "/replay-json/{string}",
        "/shared-replay-json/{string}",
        "/create-table",
    ] {
        router = router.route(path, get(pages::main_page));
    }
    for root in ["profile", "tags", "best-scores"] {
        router = router
            .route(&format!("/{root}"), get(pages::page))
            .route(&format!("/{root}/{{player1}}"), get(pages::page));
    }
    for (root, param) in [("seed", "seed"), ("tag", "tag")] {
        router = router
            .route(&format!("/{root}"), get(pages::page))
            .route(&format!("/{root}/{{{param}}}"), get(pages::page));
    }
    for path in history_paths("/history") {
        router = router.route(&path, get(pages::page));
    }
    router = router.route("/password-reset", get(pages::page));
    router = router.route("/engine", get(engine_page));
    // The pages are HTML, which compresses to about a third of its size. The page holds what the
    // browser draws first, so a slow connection shows it sooner.
    router = router.layer(CompressionLayer::new());
    // Outside tools read games from the export routes, so their requests are counted with the API.
    let export = Router::new()
        .route("/export", get(export_handler))
        .route("/export/{databaseId}", get(export_handler))
        .route_layer(axum::middleware::from_fn_with_state(
            state.clone(),
            usage::count,
        ))
        // The engine's analysis page reads games from another site (see `ENGINE_PAGE_URL`). A game
        // is public, and the export sends nothing that depends on who asks.
        .layer(axum::middleware::map_response(
            |mut response: Response| async {
                response.headers_mut().insert(
                    axum::http::header::ACCESS_CONTROL_ALLOW_ORIGIN,
                    axum::http::HeaderValue::from_static("*"),
                );
                response
            },
        ))
        .layer(CompressionLayer::new());
    let mut api = Router::new();
    for path in history_paths(&format!("{API_PREFIX}/history")) {
        api = api.route(&path, get(api_handler));
    }
    for (root, param) in [("seed", "seed"), ("tags", "player1"), ("tag", "tag")] {
        api = api
            .route(&format!("{API_PREFIX}/{root}"), get(api_handler))
            .route(
                &format!("{API_PREFIX}/{root}/{{{param}}}"),
                get(api_handler),
            );
    }
    api = api
        .route(
            &format!("{API_PREFIX}/seed/{{seed}}/stats"),
            get(api_handler),
        )
        .route(
            &format!("{API_PREFIX}/profile/{{player1}}"),
            get(api_handler),
        )
        .route(
            &format!("{API_PREFIX}/best-scores/{{player1}}"),
            get(api_handler),
        );
    api = api
        .route(&format!("{API_PREFIX}/variants"), get(api_handler))
        .route(&format!("{API_PREFIX}/games"), get(api_handler))
        .route_layer(axum::middleware::from_fn_with_state(
            state.clone(),
            usage::count,
        ))
        .route_layer(axum::middleware::from_fn_with_state(
            state.clone(),
            ban_check,
        ))
        // JSON compresses well. The list of every variant becomes less than a tenth of its size.
        .layer(CompressionLayer::new());
    let mut public = tower_http::services::ServeDir::new(config.root.join("public"));
    // The client build writes compressed copies of the bundles. A development server rebuilds some
    // bundles without them, so it does not send them.
    if !config.is_dev {
        public = public.precompressed_br().precompressed_gzip();
    }
    router
        .merge(export)
        .merge(api)
        .nest_service(
            "/public",
            Router::new()
                .fallback_service(public)
                .layer(axum::middleware::from_fn_with_state(
                    state.clone(),
                    cache_public_assets,
                )),
        )
        .route_service(
            "/favicon.ico",
            tower_http::services::ServeFile::new(config.root.join("public/img/favicon.ico")),
        )
        .with_state(state)
        .layer(axum::middleware::from_fn(crate::errors::lobby_reads))
        .layer(axum::middleware::from_fn(crate::errors::http_context))
}

/// Lets browsers cache the current release's assets for good. Their URLs carry the client version,
/// either in the file name or as the query string, or the hash of the file as the query string (see
/// `ASSET_HASH_LENGTH`). Every other file (such as images and sounds) can change under the same
/// URL, so browsers must check that their copy is current before using it. Development builds reuse
/// the version of the checked-out commit and change files while they run, so their assets always
/// revalidate.
async fn cache_public_assets(
    State(state): State<PublicState>,
    request: axum::extract::Request,
    next: axum::middleware::Next,
) -> Response {
    let version = &*state.config.client_version;
    let uri = request.uri();
    let versioned = !state.config.is_dev
        && (uri.path().contains(&format!(".{version}."))
            || uri.query() == Some(version)
            || match uri.query() {
                Some(hash) if hash.len() == hanabi_protocol::ASSET_HASH_LENGTH => {
                    asset_hash(&state, uri.path()).await.as_deref() == Some(hash)
                }
                _ => false,
            });
    let mut response = next.run(request).await;
    let cache_control = if versioned && response.status() == StatusCode::OK {
        axum::http::HeaderValue::from_str(&format!(
            "public, max-age={VERSIONED_ASSET_MAX_AGE_SECONDS}, immutable"
        ))
        .expect("a valid header value")
    } else {
        axum::http::HeaderValue::from_static("no-cache")
    };
    response
        .headers_mut()
        .insert(axum::http::header::CACHE_CONTROL, cache_control);
    response
}

/// The first `ASSET_HASH_LENGTH` hexadecimal digits of the SHA-256 hash of a file under "public",
/// such as "/img/felt.webp", or `None` when the path names no file.
async fn asset_hash(state: &PublicState, path: &str) -> Option<String> {
    if let Some(hash) = state
        .asset_hashes
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .get(path)
    {
        return Some(hash.clone());
    }
    // The static file service rejects other paths, so they need no hash.
    let relative = path.strip_prefix('/')?;
    if relative
        .split('/')
        .any(|segment| matches!(segment, "" | "." | "..") || segment.contains('\\'))
    {
        return None;
    }
    let contents = tokio::fs::read(state.config.root.join("public").join(relative))
        .await
        .ok()?;
    let mut hash = hex::encode(Sha256::digest(contents));
    hash.truncate(hanabi_protocol::ASSET_HASH_LENGTH);
    state
        .asset_hashes
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .insert(path.to_owned(), hash.clone());
    Some(hash)
}

async fn ban_check(
    State(state): State<PublicState>,
    request: axum::extract::Request,
    next: axum::middleware::Next,
) -> Result<Response> {
    // Forwarded headers are deliberately not trusted. The listener supplies the peer address.
    if let Some(peer) = request.extensions().get::<ConnectInfo<SocketAddr>>()
        && crate::accounts::is_banned(&state.pool, peer.0.ip()).await?
    {
        return Ok(crate::accounts::banned());
    }
    Ok(next.run(request).await)
}

/// Sends the browser to the engine's analysis page, with the same query.
async fn engine_page(RawQuery(raw): RawQuery) -> Redirect {
    match raw {
        Some(query) => Redirect::to(&format!("{ENGINE_PAGE_URL}?{query}")),
        None => Redirect::to(ENGINE_PAGE_URL),
    }
}

/// The export of a saved game. It is JSON, and so are its errors.
async fn export_handler(
    State(state): State<PublicState>,
    Path(params): Path<Params>,
    RawQuery(raw): RawQuery,
) -> Response {
    export_response(&state, &params, raw)
        .await
        .unwrap_or_else(HttpError::json)
}

async fn export_response(
    state: &PublicState,
    params: &Params,
    raw: Option<String>,
) -> Result<Response> {
    refuse_nul(params.values().map(String::as_str))?;
    // The export refuses a query parameter.
    strict_query(raw.as_deref(), &[])?;
    Ok(Json(replay::export(state, params).await?).into_response())
}

async fn api_handler(
    State(state): State<PublicState>,
    axum::extract::OriginalUri(uri): axum::extract::OriginalUri,
    Path(params): Path<Params>,
    RawQuery(raw): RawQuery,
) -> Response {
    api_response(&state, &uri, &params, raw)
        .await
        .unwrap_or_else(HttpError::json)
}

async fn api_response(
    state: &PublicState,
    uri: &axum::http::Uri,
    params: &Params,
    raw: Option<String>,
) -> Result<Response> {
    refuse_nul(params.values().map(String::as_str))?;
    let mut segments = uri
        .path()
        .strip_prefix(API_PREFIX)
        .unwrap_or("")
        .trim_start_matches('/')
        .split('/');
    let mode = segments.next().unwrap_or("");
    // The only route under a seed's path is its statistics: "/seed/{seed}/stats".
    let seed_statistics =
        mode == "seed" && segments.next().is_some() && segments.next() == Some("stats");
    let list = hanabi_protocol::PublicGameList::from_name(mode);
    let list_parameters: Vec<String> = match list {
        Some(list) if !seed_statistics => data::list_parameters(list),
        _ if mode == "best-scores" => vec![pages::SCOPE.to_owned()],
        _ if mode == "games" => data::ALL_GAMES_PARAMETERS.map(str::to_owned).to_vec(),
        _ => Vec::new(),
    };
    let list_parameters: Vec<&str> = list_parameters.iter().map(String::as_str).collect();
    let q = strict_query(raw.as_deref(), &list_parameters)?;
    if seed_statistics {
        let seed = required_seed(params)?;
        let statistics = pages::seed_statistics(state, seed)
            .await?
            .ok_or_else(|| HttpError::not_found("That seed has no games."))?;
        return Ok(Json(statistics).into_response());
    }
    if let Some(list) = list {
        let selection = data::selection(state, params, list).await?;
        return Ok(Json(data::list(state, selection, &q, list).await?).into_response());
    }
    Ok(match mode {
        "variants" => Json(catalog::list()?).into_response(),
        "games" => Json(data::all_games(state, &q).await?).into_response(),
        "profile" => {
            let users = data::players(state, params, false).await?;
            Json(pages::profile(state, users[0].0, &users[0].1).await?).into_response()
        }
        "best-scores" => {
            let users = data::players(state, params, false).await?;
            let scope = pages::Scope::parse(&q)?;
            Json(pages::best_scores(state, users[0].0, scope).await?).into_response()
        }
        _ => return Err(HttpError::not_found("Not found.")),
    })
}
