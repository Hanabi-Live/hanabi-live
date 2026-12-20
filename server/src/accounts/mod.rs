//! PostgreSQL-backed login and identity routes.
mod crypto;
mod lockout;
mod normalization;
mod rate_limit;
#[cfg(test)]
pub(crate) mod test_support;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod upgrade_tests;

pub use crypto::{
    HashFailure, HashOverload, hash_password, regenerate_token, token_lookup_hash, verify_password,
};
#[cfg(test)]
pub use normalization::normalize_username;
pub use normalization::{
    MAX_CONSECUTIVE_MARKS, MAX_USERNAME_LENGTH, USERNAME_SPECIAL_CHARACTERS, clean_text,
    max_consecutive_marks, normalize_chat, normalize_discord_chat, normalize_string,
    truncate_to_max_chars, validate_username,
};
pub use rate_limit::TooMuchPasswordWork;
pub(crate) use rate_limit::{Counter, network_key};

use crate::errors::HttpError;
use crate::{
    actors::HubCommand, cookie, operations::Operation, public_http::API_PREFIX, query::Query,
};
use anyhow::Result;
use axum::{
    Form, Json, Router,
    extract::{ConnectInfo, DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode, Uri, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use hanabi_protocol::{
    ClientKind, IdentityRequest, IdentityTokenResponse, LoginRequest, Notice, PasswordHashRequest,
    PasswordHashResponse,
};
use sqlx::PgPool;
use std::{net::SocketAddr, sync::Arc};
use time::OffsetDateTime;
use tokio::sync::mpsc;

#[derive(Clone)]
pub struct AccountConfig {
    pub secret: String,
    pub domain: String,
    pub use_tls: bool,
    pub version: String,
    pub is_dev: bool,
}

struct Accounts {
    pool: PgPool,
    config: AccountConfig,
    limits: rate_limit::LoginLimits,
    hub: mpsc::Sender<HubCommand>,
}

pub fn router(pool: PgPool, config: AccountConfig, hub: mpsc::Sender<HubCommand>) -> Router {
    TEST_ACCOUNTS
        .iter()
        .fold(Router::new(), |router, &account| {
            router.route(
                &format!("/{account}"),
                get(move |state, address, headers| test_login(state, address, headers, account)),
            )
        })
        .route("/login", post(login))
        .route("/logout", post(logout))
        .route(
            &format!("{API_PREFIX}/identity/token"),
            get(identity_token).post(identity_token),
        )
        .route(&format!("{API_PREFIX}/identity"), post(identity))
        .route("/password-reset", post(password_hash))
        .layer(DefaultBodyLimit::max(crate::query::MAX_FORM_BODY_BYTES))
        .with_state(Arc::new(Accounts {
            pool,
            config,
            limits: rate_limit::LoginLimits::default(),
            hub,
        }))
}

/// Reads the signed-in account. A tab may choose any account this browser is signed in to with
/// `?account=<user ID>`; otherwise the most recent sign-in is used.
///
/// The session may have ended since it was signed. Callers must compare its version with the
/// account's, such as with `session_username`.
pub fn session(
    headers: &HeaderMap,
    secret: &str,
    requested: Option<i32>,
) -> Option<cookie::Session> {
    let account_name = requested.map(cookie::account_name);
    let now = OffsetDateTime::now_utc().unix_timestamp();
    let mut sessions = headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .filter_map(|pair| {
            let (name, value) = pair.trim().split_once('=')?;
            if name != cookie::NAME && Some(name) != account_name.as_deref() {
                return None;
            }
            let session = cookie::decode(value, secret, now).ok()?;
            requested
                .is_none_or(|requested| requested == session.id)
                .then_some(session)
        });
    if requested.is_some() {
        // Both cookies can name the requested account, and only the newer sign-in may be current.
        sessions.max_by_key(|session| session.version)
    } else {
        sessions.next()
    }
}

/// The username of the session's account, if the account exists and the session has not ended.
pub async fn session_username(pool: &PgPool, session: cookie::Session) -> Result<Option<String>> {
    Ok(sqlx::query_scalar!(
        "SELECT username FROM users WHERE id=$1 AND session_version=$2",
        session.id,
        session.version
    )
    .fetch_optional(pool)
    .await?)
}

fn parse_account(value: &str) -> Option<i32> {
    value.parse().ok().filter(|id| *id > 0)
}

/// The account that a query from `account_query` names, if any.
pub(crate) fn requested_account(query: &Query) -> Option<i32> {
    query.get("account").and_then(parse_account)
}

/// Parses the query string of a route that may name an account with `?account=`. It rejects any
/// parameter that the route does not take, and an account that is not a user ID.
pub(crate) fn account_query(raw: Option<&str>, accepted: &[&str]) -> Result<Query, String> {
    let query = Query::parse(raw, accepted)?;
    if query
        .get("account")
        .is_some_and(|value| parse_account(value).is_none())
    {
        return Err("The account must be a positive user ID.".into());
    }
    Ok(query)
}

fn with_cookies(mut response: Response, cookies: impl IntoIterator<Item = String>) -> Response {
    for cookie in cookies {
        if let Ok(value) = header::HeaderValue::try_from(cookie) {
            response.headers_mut().append(header::SET_COOKIE, value);
        }
    }
    response
}

/// A restriction that an administrator puts on an account's IP address.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Restriction {
    Ban,
    Mute,
}

impl Restriction {
    /// Its name in the `ip_restriction_types` table.
    pub const fn name(self) -> &'static str {
        match self {
            Self::Ban => "ban",
            Self::Mute => "mute",
        }
    }
}

async fn is_restricted(pool: &PgPool, ip: &str, restriction: Restriction) -> Result<bool> {
    Ok(sqlx::query_scalar!(
        "SELECT EXISTS (SELECT 1 FROM ip_restrictions r JOIN ip_restriction_types t ON t.id=r.restriction
         WHERE r.ip=$1::text::inet AND t.name=$2)
         AS \"value!\"",
        ip,
        restriction.name()
    )
    .fetch_one(pool)
    .await?)
}

/// The ID of the user with this name, if there is one.
pub async fn user_id(executor: impl sqlx::PgExecutor<'_>, name: &str) -> Result<Option<i32>> {
    Ok(sqlx::query_scalar!(
        "SELECT id FROM users WHERE normalized_username=$1",
        normalize_string(name)
    )
    .fetch_optional(executor)
    .await?)
}

/// The message for a name that no user has.
pub fn unknown_user(name: &str) -> String {
    format!("User \"{name}\" does not exist.")
}

pub async fn is_banned(pool: &PgPool, ip: &str) -> Result<bool> {
    is_restricted(pool, ip, Restriction::Ban).await
}

pub async fn is_muted(pool: &PgPool, ip: &str) -> Result<bool> {
    is_restricted(pool, ip, Restriction::Mute).await
}

fn cookie_header(config: &AccountConfig, name: &str, value: &str, clear: bool) -> String {
    let mut result = format!(
        "{name}={value}; Path=/; Max-Age={}",
        if clear { 0 } else { cookie::MAX_AGE }
    );
    if !config.is_dev {
        if !config.domain.is_empty() {
            result.push_str("; Domain=");
            result.push_str(&config.domain);
        }
        result.push_str("; HttpOnly; SameSite=Strict");
        if config.use_tls {
            result.push_str("; Secure");
        }
    }
    result
}

fn too_many_attempts(wait: std::time::Duration) -> Response {
    let mut response = HttpError::refused(
        StatusCode::TOO_MANY_REQUESTS,
        format!(
            "Too many login attempts. Please try again in {}.",
            rate_limit::minutes_to_wait(wait)
        ),
    )
    .json();
    response.headers_mut().insert(
        header::RETRY_AFTER,
        axum::http::HeaderValue::from(wait.as_secs().max(1)),
    );
    response
}

fn unauthorized(message: impl Into<String>) -> Response {
    HttpError::refused(StatusCode::UNAUTHORIZED, message).json()
}

/// Flags an account that authenticated as a bot, so bot privileges can later depend on the flag.
pub async fn mark_bot(pool: &PgPool, id: i32) -> Result<()> {
    sqlx::query!(
        "UPDATE users SET is_bot=TRUE WHERE id=$1 AND NOT is_bot",
        id
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Only a bot can sign in to a bot's account, so that a person cannot play on it, such as with a
/// session that the bot's login left in the browser. A person's games on it would count toward its
/// statistics, but a bot's games do not.
pub const BOT_ACCOUNT: &str = "This is a bot account. Only a bot can sign in to it.";

/// Rejects a client from a different release. Current clients reload the page instead of showing
/// this explanation, so players only see it when the reload served the same client again, such as
/// from a stale cache.
pub fn validate_client_version(version: &str, current: &str) -> Result<(), String> {
    if !version.is_empty() && version == current {
        return Ok(());
    }
    Err(format!(
        concat!(
            "You are running an outdated version of the client code.\n",
            "You are on: {}\n",
            "The latest: {}\n",
            "Please perform a refresh to get the latest version.",
        ),
        if version.is_empty() {
            "unknown"
        } else {
            version
        },
        current
    ))
}

#[cfg(test)]
fn failure_diagnostic(error: &anyhow::Error) -> String {
    crate::errors::Report::from_error("Account operation", error).description
}

fn account_failure(operation: &'static str, error: &anyhow::Error) -> Response {
    let report = crate::errors::Report::from_error(format!("Account {operation}"), error);
    let mut response = report.response(true);
    if let Some(TooMuchPasswordWork(wait)) = error.downcast_ref() {
        response.headers_mut().insert(
            header::RETRY_AFTER,
            axum::http::HeaderValue::from(wait.as_secs().max(1)),
        );
    }
    if error.downcast_ref::<HashOverload>().is_some() {
        response.headers_mut().insert(
            header::RETRY_AFTER,
            axum::http::HeaderValue::from_static("1"),
        );
    }
    response
}

async fn login(
    State(state): State<Arc<Accounts>>,
    ConnectInfo(address): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    input: Result<Form<LoginRequest>, axum::extract::rejection::FormRejection>,
) -> Response {
    let input = match input {
        Ok(Form(input)) => input,
        Err(rejection) => {
            return unreadable_body(
                rejection.status(),
                "The login form must contain only a username, password, newPassword, version, createAccount, and client.",
            );
        }
    };
    match login_inner(&state, &address.ip().to_string(), &headers, input).await {
        Ok(response) => response,
        Err(error) => account_failure("login", &error),
    }
}

/// Reads the cookie that says that this browser signed in to the account before, with the password
/// that the account has now (its password version).
fn known_device(
    headers: &HeaderMap,
    secret: &str,
    id: i32,
    password_version: i32,
) -> Option<cookie::Device> {
    let name = cookie::device_name(id);
    let now = OffsetDateTime::now_utc().unix_timestamp();
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .filter(|(cookie_name, _)| *cookie_name == name)
        .filter_map(|(_, value)| cookie::decode_device(value, secret, now, password_version).ok())
        .find(|device| device.id == id)
}

/// The account whose name is the same as a new name after normalization, or looks like it.
async fn similar_username(
    executor: impl sqlx::PgExecutor<'_>,
    keys: &[String],
    key: &str,
    except: Option<i32>,
) -> Result<Option<String>> {
    Ok(sqlx::query_scalar!(
        "SELECT username FROM users
         WHERE (normalized_username=ANY($1) OR lookalike_key=$2) AND id IS DISTINCT FROM $3
         LIMIT 1",
        keys,
        // Names that have no key do not look alike.
        (!key.is_empty()).then_some(key),
        except
    )
    .fetch_optional(executor)
    .await?)
}

fn too_similar(similar: &str) -> String {
    format!(
        "That username is too similar to the existing user of \"{similar}\". If you are sure that this is your username, then please check to make sure that you spelled your username correctly. If you are logging on for the first time, then please choose a different username."
    )
}

/// The account that a login names.
struct ExistingAccount {
    id: i32,
    username: String,
    password_hash: Option<String>,
    session_version: i32,
    password_version: i32,
    is_bot: bool,
}

/// The account that a login signed in to or created.
struct SignedIn {
    id: i32,
    /// With the case that the account was created with.
    username: String,
    session_version: i32,
    /// Signs the device cookie.
    password_version: i32,
    /// The browser, if it signed in to the account before with the account's current password.
    device: Option<cookie::Device>,
}

/// Signs in to an existing account, and changes its password if the login asks for it. Returns the
/// response to send if it refuses the login.
async fn sign_in(
    state: &Accounts,
    ip: &str,
    headers: &HeaderMap,
    input: LoginRequest,
    attempt: rate_limit::LoginAttempt<'_>,
    user: ExistingAccount,
) -> Result<Result<SignedIn, Response>> {
    let id = user.id;
    let mut session_version = user.session_version;
    let mut password_version = user.password_version;
    let Some(original) = user.password_hash else {
        let error = Notice {
            code: Some(hanabi_protocol::NoticeCode::PasswordResetRequired),
            ..Notice::new("This account requires a password reset.")
        };
        return Ok(Err((StatusCode::UNAUTHORIZED, Json(error)).into_response()));
    };
    // An account with too many failed logins checks no more passwords for a while, not even
    // the correct one. A browser that signed in to the account before has its own limit, so
    // that the guesses of others cannot lock the owner out (see `lockout`).
    let mut device = known_device(headers, &state.config.secret, id, password_version);
    // An address with no password checks left is refused here, before the login counts
    // against the account or the device. Otherwise, such an address could make an account
    // wait without one password check.
    rate_limit::charge_password_work(ip)?;
    let wait = match device {
        Some(device) => state.limits.charge_device(device).err(),
        None => lockout::count_attempt(&state.pool, id).await?,
    };
    if let Some(wait) = wait {
        tracing::warn!("Refused a login for account {id} from IP: {ip}");
        return Ok(Err(too_many_attempts(wait)));
    }
    if !crypto::verify_hash(input.password.clone(), original.clone()).await? {
        attempt.keep();
        tracing::warn!("Failed login for account {id} from IP: {ip}");
        return Ok(Err(unauthorized("That is not the correct password.")));
    }
    if let Some(device) = device {
        state.limits.refund_device(device);
    }
    lockout::clear(&state.pool, id).await?;
    if user.is_bot && input.client != ClientKind::Bot {
        tracing::warn!("Refused a login without the bot client for bot account {id} from IP: {ip}");
        return Ok(Err(unauthorized(BOT_ACCOUNT)));
    }
    let automatic_upgrade =
        input.new_password.is_none() && crypto::password_needs_upgrade(&original)?;
    if input.new_password.is_some() || automatic_upgrade {
        let password = input.new_password.unwrap_or(input.password);
        let hash = hash_password(ip, password).await?;
        // Do not let a concurrent login overwrite a newer password change. A password change
        // ends the account's other sessions, and this one gets a cookie with the new version.
        let changed =
            update_password_if_unchanged(&state.pool, id, &hash, &original, !automatic_upgrade)
                .await?;
        match changed {
            Some(changed) => {
                session_version = changed.session_version;
                password_version = changed.password_version;
                // A password change raises the password version, so the device cookies of the
                // old password are no longer valid. An automatic upgrade keeps them.
                if !automatic_upgrade {
                    device = None;
                    close_sessions(state, id).await?;
                }
            }
            None if !automatic_upgrade => {
                return Ok(Err(unauthorized("That is not the correct password.")));
            }
            None => tracing::info!(
                "Skipped password hash upgrade after a concurrent credential change."
            ),
        }
    }
    if input.client == ClientKind::Bot {
        mark_bot(&state.pool, id).await?;
    }
    Ok(Ok(SignedIn {
        id,
        username: user.username,
        session_version,
        password_version,
        device,
    }))
}

/// Creates the account that a login names, if the login asks for it. Returns the response to send
/// if it refuses the login.
async fn create_account(
    state: &Accounts,
    ip: &str,
    username: &str,
    input: LoginRequest,
    attempt: rate_limit::LoginAttempt<'_>,
) -> Result<Result<SignedIn, Response>> {
    let normalized = normalize_string(username);
    if normalized.is_empty() {
        return Ok(Err(unauthorized(
            "That username cannot be transliterated to ASCII. Please try using a simpler username or try using fewer special characters.",
        )));
    }
    // A new name must also not look like an existing one, such as "AIice" (with a capital i)
    // next to "Alice", or "Modern" next to "Modem".
    let key = normalization::lookalike_key(username);
    let keys = [normalized.clone(), key.clone()];
    let similar = similar_username(&state.pool, &keys, &key, None).await?;
    if let Some(similar) = similar {
        return Ok(Err(unauthorized(too_similar(&similar))));
    }
    if !input.create_account {
        let error = Notice {
            code: Some(hanabi_protocol::NoticeCode::NoAccount),
            ..Notice::new(format!("There is no account named \"{username}\"."))
        };
        return Ok(Err((StatusCode::UNAUTHORIZED, Json(error)).into_response()));
    }
    if input.new_password.is_some() {
        return Ok(Err(unauthorized(
            "You requested an account creation. You cannot ask for a password change at the same time.",
        )));
    }
    let hash = hash_password(ip, input.password).await?;
    // Creating an account costs as much as a guess, so it counts against the address.
    attempt.keep();
    // Another account with a similar name can have been created since the check above. The
    // lock makes the creations wait for each other, so that the second one sees the first.
    let mut transaction = state.pool.begin().await?;
    crate::store::advisory_lock(&mut transaction, crate::store::LockSpace::NewAccount, 0).await?;
    if let Some(similar) = similar_username(&mut *transaction, &keys, &key, None).await? {
        return Ok(Err(unauthorized(too_similar(&similar))));
    }
    let account = sqlx::query!(
        "INSERT INTO users
         (username, normalized_username, lookalike_key, password_hash, last_ip, is_bot)
         VALUES ($1,$2,$3,$4,$5::text::inet,$6) RETURNING id, session_version, password_version",
        username,
        normalized,
        key,
        hash,
        ip,
        input.client == ClientKind::Bot
    )
    .fetch_one(&mut *transaction)
    .await?;
    transaction.commit().await?;
    Ok(Ok(SignedIn {
        id: account.id,
        username: username.to_owned(),
        session_version: account.session_version,
        password_version: account.password_version,
        device: None,
    }))
}

async fn login_inner(
    state: &Accounts,
    ip: &str,
    headers: &HeaderMap,
    input: LoginRequest,
) -> Result<Response> {
    if is_banned(&state.pool, ip).await? {
        return Ok(banned());
    }
    for (name, missing) in [
        ("username", input.username.is_empty()),
        ("password", input.password.is_empty()),
        // Only the website sends a version.
        (
            "version",
            input.client == ClientKind::Web && input.version.is_none(),
        ),
    ] {
        if missing {
            return Ok(unauthorized(format!(
                "You must provide the \"{name}\" parameter to log in."
            )));
        }
    }
    let username = match validate_username(&input.username) {
        Ok(username) => username.to_owned(),
        Err(message) => return Ok(unauthorized(message)),
    };
    if let Err(message) = validate_client_version(
        input.version.as_deref().unwrap_or_default(),
        &state.config.version,
    ) && input.client == ClientKind::Web
    {
        let error = Notice::outdated_client(message, &state.config.version);
        return Ok((StatusCode::UNAUTHORIZED, Json(error)).into_response());
    }
    let client = input.client;
    let attempt = match state.limits.begin(ip) {
        Ok(attempt) => attempt,
        Err(wait) => return Ok(too_many_attempts(wait)),
    };
    // A login ignores the case of the name, because phones often capitalize its first letter. Two
    // accounts cannot differ only in case, since their normalized names are unique. The search
    // by the normalized name uses its index.
    let existing = sqlx::query_as!(
        ExistingAccount,
        "SELECT id, username, password_hash AS \"password_hash?\", session_version,
                password_version, is_bot
         FROM users
         WHERE username=$1 OR (normalized_username=$2 AND LOWER(username)=LOWER($1))
         ORDER BY username=$1 DESC
         LIMIT 1",
        username,
        normalize_string(&username)
    )
    .fetch_optional(&state.pool)
    .await?;
    let signed_in = match existing {
        Some(user) => sign_in(state, ip, headers, input, attempt, user).await?,
        None => create_account(state, ip, &username, input, attempt).await?,
    };
    let SignedIn {
        id,
        username,
        session_version,
        password_version,
        device,
    } = match signed_in {
        Ok(signed_in) => signed_in,
        Err(refusal) => return Ok(refusal),
    };
    let client = match client {
        ClientKind::Web => "",
        ClientKind::Bot => " as a bot",
        ClientKind::App => " from an app",
    };
    tracing::info!("Successful login for account {id}{client} from IP: {ip}");
    let now = OffsetDateTime::now_utc().unix_timestamp();
    let signed = cookie::encode(
        cookie::Session {
            id,
            version: session_version,
        },
        &state.config.secret,
        now,
    )?;
    // From now on, this browser is one that signed in to the account before.
    let device = cookie::encode_device(
        device.unwrap_or_else(|| cookie::Device {
            id,
            nonce: rand::random(),
        }),
        &state.config.secret,
        now,
        password_version,
    )?;
    Ok(with_cookies(
        Json(hanabi_protocol::UserRef {
            user_id: hanabi_protocol::UserId::try_from(id)?,
            username: username.into(),
        })
        .into_response(),
        [
            cookie_header(&state.config, cookie::NAME, &signed, false),
            cookie_header(&state.config, &cookie::account_name(id), &signed, false),
            cookie_header(&state.config, &cookie::device_name(id), &device, false),
        ],
    ))
}

/// Renames the account named `username`, for an administrator. The new name follows the rules of a
/// new account's name. Returns the ID of the account, or why the account cannot be renamed.
pub(crate) async fn rename(
    pool: &PgPool,
    username: &str,
    new_username: &str,
) -> Result<std::result::Result<i32, String>> {
    let new_username = match validate_username(new_username) {
        Ok(name) => name,
        Err(message) => return Ok(Err(message)),
    };
    let normalized = normalize_string(new_username);
    if normalized.is_empty() {
        return Ok(Err(
            "That username cannot be transliterated to ASCII.".into()
        ));
    }
    let key = normalization::lookalike_key(new_username);
    let keys = [normalized.clone(), key.clone()];
    // The lock makes a rename and the creation of an account wait for each other, so that the
    // second one sees the first.
    let mut transaction = pool.begin().await?;
    crate::store::advisory_lock(&mut transaction, crate::store::LockSpace::NewAccount, 0).await?;
    let Some(id) = user_id(&mut *transaction, username).await? else {
        return Ok(Err(unknown_user(username)));
    };
    if let Some(similar) = similar_username(&mut *transaction, &keys, &key, Some(id)).await? {
        return Ok(Err(format!(
            "The username of \"{new_username}\" is too similar to the existing user of \"{similar}\"."
        )));
    }
    sqlx::query!(
        "UPDATE users SET username=$2, normalized_username=$3, lookalike_key=$4 WHERE id=$1",
        id,
        new_username,
        normalized,
        key
    )
    .execute(&mut *transaction)
    .await?;
    transaction.commit().await?;
    Ok(Ok(id))
}

/// The versions of an account's sessions and password.
#[derive(Debug, PartialEq, Eq)]
struct Versions {
    session_version: i32,
    password_version: i32,
}

/// Returns the account's versions after the change, or `None` if the password changed
/// concurrently. Ending the sessions increases both versions, which signs out every other session
/// and ends the account's device cookies.
async fn update_password_if_unchanged(
    pool: &PgPool,
    id: i32,
    hash: &str,
    original: &str,
    end_sessions: bool,
) -> Result<Option<Versions>> {
    Ok(sqlx::query_as!(
        Versions,
        "UPDATE users
         SET password_hash=$2, session_version=session_version + CASE WHEN $4 THEN 1 ELSE 0 END,
           password_version=password_version + CASE WHEN $4 THEN 1 ELSE 0 END
         WHERE id=$1 AND password_hash=$3
         RETURNING session_version, password_version",
        id,
        hash,
        original,
        end_sessions
    )
    .fetch_optional(pool)
    .await?)
}

/// The shared test accounts, whose passwords are their usernames. Visiting `/<name>` (such as
/// `/test2`) signs in to one.
pub const TEST_ACCOUNTS: [&str; 9] = [
    "test", "test2", "test3", "test4", "test5", "test6", "test7", "test8", "test9",
];

/// Signs in to a test account (creating it if needed), then goes to the lobby.
async fn test_login(
    State(state): State<Arc<Accounts>>,
    ConnectInfo(address): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    account: &'static str,
) -> Response {
    let input = LoginRequest {
        username: account.into(),
        password: account.into(),
        version: Some(state.config.version.clone()),
        create_account: true,
        ..LoginRequest::default()
    };
    let response = match login_inner(&state, &address.ip().to_string(), &headers, input).await {
        Ok(response) => response,
        Err(error) => return account_failure("login", &error),
    };
    if !response.status().is_success() {
        return response;
    }
    with_cookies(
        (
            StatusCode::SEE_OTHER,
            [(header::CACHE_CONTROL, "no-store"), (header::LOCATION, "/")],
        )
            .into_response(),
        response
            .headers()
            .get_all(header::SET_COOKIE)
            .iter()
            .filter_map(|value| value.to_str().ok().map(str::to_owned)),
    )
}

/// Signs out of the requested account, or the most recent sign-in, without affecting other
/// accounts. It ends every session of that account, so that a copy of the cookie stops working too.
/// It takes only POST, so that the origin check stops other sites from signing a player out.
async fn logout(State(state): State<Arc<Accounts>>, uri: Uri, headers: HeaderMap) -> Response {
    let query = match account_query(uri.query(), &["account", "dev"]) {
        Ok(query) => query,
        Err(message) => {
            return HttpError::refused(StatusCode::BAD_REQUEST, message).json();
        }
    };
    let dev = match query.flag("dev") {
        Ok(dev) => dev,
        Err(message) => {
            return HttpError::refused(StatusCode::BAD_REQUEST, message).json();
        }
    };
    let latest = session(&headers, &state.config.secret, None).map(|session| session.id);
    let requested = requested_account(&query);
    if let Some(signed_in) = requested
        .or(latest)
        .and_then(|id| session(&headers, &state.config.secret, Some(id)))
        && let Err(error) = end_sessions(&state, signed_in).await
    {
        return account_failure("logout", &error);
    }
    let mut cookies = Vec::new();
    if let Some(id) = requested.or(latest) {
        cookies.push(cookie_header(
            &state.config,
            &cookie::account_name(id),
            "",
            true,
        ));
    }
    if requested.is_none() || requested == latest {
        cookies.push(cookie_header(&state.config, cookie::NAME, "", true));
    }
    with_cookies(
        (
            StatusCode::SEE_OTHER,
            [
                (header::CACHE_CONTROL, "no-store"),
                (header::LOCATION, if dev { "/?dev" } else { "/" }),
            ],
        )
            .into_response(),
        cookies,
    )
}

/// Ends every session of the cookie's account, unless they have already ended, and closes the
/// account's connections.
async fn end_sessions(state: &Accounts, session: cookie::Session) -> Result<()> {
    let ended = sqlx::query!(
        "UPDATE users SET session_version=session_version + 1 WHERE id=$1 AND session_version=$2",
        session.id,
        session.version
    )
    .execute(&state.pool)
    .await?
    .rows_affected()
        > 0;
    if ended {
        close_sessions(state, session.id).await?;
    }
    Ok(())
}

/// Closes the connections of an account whose sessions have ended, and deletes its identity token.
async fn close_sessions(state: &Accounts, id: i32) -> Result<()> {
    sqlx::query!("DELETE FROM user_identity_tokens WHERE user_id=$1", id)
        .execute(&state.pool)
        .await?;
    let user_id = hanabi_protocol::UserId::try_from(id)?;
    crate::actors::request(&state.hub, |reply| HubCommand::Operations {
        command: Operation::SignOut { user_id },
        reply,
    })
    .await??;
    Ok(())
}

pub(crate) const BANNED: &str = "Your IP address has been banned. Please contact an administrator if you think this is a mistake.";

/// The error for a request body that could not be read: too large, or not in the expected form.
fn unreadable_body(status: StatusCode, malformed: &str) -> Response {
    if status == StatusCode::PAYLOAD_TOO_LARGE {
        HttpError::refused(status, "The request body is too large.").json()
    } else {
        HttpError::refused(StatusCode::BAD_REQUEST, malformed).json()
    }
}

pub(crate) fn banned() -> Response {
    HttpError::refused(StatusCode::FORBIDDEN, BANNED).json()
}

async fn identity_token(
    State(state): State<Arc<Accounts>>,
    ConnectInfo(address): ConnectInfo<SocketAddr>,
    uri: Uri,
    headers: HeaderMap,
    body: Result<axum::body::Bytes, axum::extract::rejection::BytesRejection>,
) -> Response {
    let query = match account_query(uri.query(), &["account"]) {
        Ok(query) => query,
        Err(message) => return HttpError::refused(StatusCode::BAD_REQUEST, message).json(),
    };
    match body {
        Ok(body) if body.is_empty() => {}
        Ok(_) => {
            return HttpError::refused(StatusCode::BAD_REQUEST, "This request takes no body.")
                .json();
        }
        Err(rejection) => {
            return unreadable_body(rejection.status(), "This request takes no body.");
        }
    }
    let result: Result<Response> = async {
        if is_banned(&state.pool, &address.ip().to_string()).await? {
            return Ok(banned());
        }
        let Some(session) = session(&headers, &state.config.secret, requested_account(&query))
        else {
            return Ok(
                HttpError::refused(StatusCode::UNAUTHORIZED, "You must be logged in.").json(),
            );
        };
        let id = session.id;
        let Some(username) = session_username(&state.pool, session).await? else {
            return Ok(
                HttpError::refused(StatusCode::UNAUTHORIZED, "You must be logged in.").json(),
            );
        };
        let ip = address.ip();
        let secret = &state.config.secret;
        let Some(result) =
            crypto::regenerate_session_token(&state.pool, secret, id, session.version).await?
        else {
            // The session ended after it was read.
            return Ok(
                HttpError::refused(StatusCode::UNAUTHORIZED, "You must be logged in.").json(),
            );
        };
        tracing::info!("Issued identity token for account {id} from IP: {ip}");
        Ok(Json(IdentityTokenResponse {
            user: hanabi_protocol::UserRef {
                user_id: hanabi_protocol::UserId::try_from(id)?,
                username: username.into(),
            },
            token: result.token,
            expires_at: hanabi_protocol::Timestamp::from(result.expires_at),
        })
        .into_response())
    }
    .await;
    result.unwrap_or_else(|error| account_failure("identity-token", &error))
}

async fn identity(
    State(state): State<Arc<Accounts>>,
    ConnectInfo(address): ConnectInfo<SocketAddr>,
    body: Result<Json<serde_json::Value>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let result: Result<Response> = async {
        if is_banned(&state.pool, &address.ip().to_string()).await? {
            return Ok(banned());
        }
        let token = match body {
            Ok(Json(value)) => hanabi_protocol::decode::<IdentityRequest>(&value)
                .ok()
                .map(|request| request.token),
            Err(rejection) => {
                return Ok(unreadable_body(
                    rejection.status(),
                    "The request must be a JSON object with only a non-empty token.",
                ));
            }
        };
        let Some(token) = token else {
            return Ok(HttpError::refused(
                StatusCode::BAD_REQUEST,
                "The request must be a JSON object with only a non-empty token.",
            )
            .json());
        };
        let lookup = token_lookup_hash(&state.config.secret, &token)?;
        let row = sqlx::query!(
            "SELECT u.id, u.username, t.datetime_expires FROM user_identity_tokens t
             JOIN users u ON u.id=t.user_id WHERE t.token_lookup_hash=$1",
            lookup
        )
        .fetch_optional(&state.pool)
        .await?;
        if let Some(row) = row
            && row.datetime_expires > OffsetDateTime::now_utc()
        {
            let ip = address.ip();
            tracing::info!("Verified identity token from IP: {ip}");
            return Ok(Json(hanabi_protocol::UserRef {
                user_id: hanabi_protocol::UserId::try_from(row.id)?,
                username: row.username.into(),
            })
            .into_response());
        }
        Ok(HttpError::refused(StatusCode::NOT_FOUND, "Identity token not found.").json())
    }
    .await;
    result.unwrap_or_else(|error| account_failure("identity-lookup", &error))
}

/// Hashes a new password, which a user gives to an administrator to reset their account.
async fn password_hash(
    ConnectInfo(address): ConnectInfo<SocketAddr>,
    body: Result<Json<serde_json::Value>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let request = match body {
        Ok(Json(value)) => hanabi_protocol::decode::<PasswordHashRequest>(&value).ok(),
        Err(rejection) => {
            return unreadable_body(rejection.status(), "You must specify a password.");
        }
    };
    let Some(request) = request else {
        return HttpError::refused(StatusCode::BAD_REQUEST, "You must specify a password.").json();
    };
    match hash_password(&address.ip().to_string(), request.password).await {
        Ok(hash) => Json(PasswordHashResponse { hash }).into_response(),
        Err(error) => account_failure("password-hash", &error),
    }
}
