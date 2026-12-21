use crate::accounts::Restriction;
use crate::store::PoolReport;
use crate::{
    errors::HttpError,
    lifecycle::{Control, Refusal, StopRefusal},
    metrics,
    query::Query,
};
use axum::{
    Json, Router,
    body::to_bytes,
    extract::{ConnectInfo, Request, State},
    http::{StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use hanabi_protocol::UserId;
use serde::Serialize;
use std::{collections::BTreeMap, net::SocketAddr, sync::Arc};

/// An operation that the hub carries out for an administrator, or for an account that signs out.
#[derive(Clone, Copy, Debug)]
pub enum Operation {
    Ban {
        user_id: UserId,
        ip: std::net::IpAddr,
    },
    Mute {
        user_id: UserId,
    },
    /// Closes the account's connections after its sessions end.
    SignOut {
        user_id: UserId,
    },
    /// Closes the account's connections after its name changes. A connection keeps the name that
    /// it started with, so the account connects again with the new one.
    Rename {
        user_id: UserId,
    },
}

/// A command of the localhost operations interface.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Command {
    Restrict(Restriction),
    RenameUser,
    DeleteUser,
    GracefulRestart,
    GracefulStop,
    Metrics,
    Version,
}

impl Command {
    const ALL: [Self; 8] = [
        Self::Restrict(Restriction::Ban),
        Self::Restrict(Restriction::Mute),
        Self::RenameUser,
        Self::DeleteUser,
        Self::GracefulRestart,
        Self::GracefulStop,
        Self::Metrics,
        Self::Version,
    ];

    const fn path(self) -> &'static str {
        match self {
            Self::Restrict(Restriction::Ban) => "/ban",
            Self::Restrict(Restriction::Mute) => "/mute",
            Self::RenameUser => "/renameUser",
            Self::DeleteUser => "/deleteUser",
            Self::GracefulRestart => "/gracefulRestart",
            Self::GracefulStop => "/gracefulStop",
            Self::Metrics => "/metrics",
            Self::Version => "/version",
        }
    }

    fn from_path(path: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|command| command.path() == path)
    }

    /// Whether the command changes state.
    const fn changes_state(self) -> bool {
        !matches!(self, Self::Metrics | Self::Version)
    }

    /// Whether the command waits for the lifecycle to admit it. A graceful restart checks the
    /// lifecycle itself.
    const fn admitted(self) -> bool {
        matches!(
            self,
            Self::Restrict(_) | Self::RenameUser | Self::DeleteUser | Self::GracefulStop
        )
    }

    /// The query parameters that the command takes, and the fields of its form body, if it takes
    /// one.
    const fn accepted(self) -> (&'static [&'static str], Option<&'static [&'static str]>) {
        match self {
            Self::Restrict(_) | Self::DeleteUser => (&[], Some(&["username"])),
            Self::RenameUser => (&[], Some(&["username", "newUsername"])),
            Self::GracefulRestart | Self::GracefulStop => (&["message"], None),
            Self::Metrics | Self::Version => (&[], None),
        }
    }
}

pub fn router(control: Arc<Control>) -> Router {
    let mut router = Router::new();
    for command in Command::ALL {
        // Commands that change state take only POST, so that a page cannot send them with a link
        // or an image.
        let method = if command.changes_state() {
            post(handle)
        } else {
            get(handle)
        };
        router = router.route(command.path(), method);
    }
    router
        .fallback(|| async { (StatusCode::NOT_FOUND, "Not found.\n") })
        .method_not_allowed_fallback(|| async {
            (
                StatusCode::METHOD_NOT_ALLOWED,
                "This URL does not accept that method.\n",
            )
        })
        .layer(middleware::from_fn_with_state(control.clone(), guard))
        .layer(middleware::from_fn(crate::errors::http_context))
        .with_state(control)
}

/// Whether a `Host` header names this machine, with or without a port.
fn loopback_host(host: &[u8]) -> bool {
    let Ok(authority) = axum::http::uri::Authority::try_from(host) else {
        return false;
    };
    matches!(authority.host(), "localhost" | "127.0.0.1" | "[::1]")
}

async fn guard(State(control): State<Arc<Control>>, request: Request, next: Next) -> Response {
    let peer = request.extensions().get::<ConnectInfo<SocketAddr>>();
    // A page on another domain can resolve that domain to this machine (DNS rebinding). Its
    // requests then name that domain as the host.
    let foreign_host = request
        .headers()
        .get(header::HOST)
        .is_some_and(|host| !loopback_host(host.as_bytes()));
    let browser = foreign_host
        || request.headers().contains_key(header::ORIGIN)
        || request
            .headers()
            .get("sec-fetch-site")
            .is_some_and(|s| s.as_bytes().eq_ignore_ascii_case(b"cross-site"));
    let response = if browser || !peer.is_some_and(|p| p.0.ip().is_loopback()) {
        (StatusCode::FORBIDDEN,"Browser or non-loopback requests are not allowed on the localhost operations interface.\n").into_response()
    } else {
        let admission = if Command::from_path(request.uri().path()).is_some_and(Command::admitted) {
            Some(control.lifecycle.admit_operation().await)
        } else {
            None
        };
        if let Some(Err(Refusal::Unavailable)) = admission {
            crate::errors::Report::known(
                crate::errors::http_operation("Localhost operation"),
                hanabi_protocol::NoticeCode::LiveStateUnavailable,
                "Live-state recovery is unhealthy or ownership was lost. No new operation was admitted; inspect recovery before retrying.",
                StatusCode::SERVICE_UNAVAILABLE,
            ).response(true)
        } else if let Some(Err(Refusal::NotAccepting)) = admission {
            crate::errors::Report::known(
                crate::errors::http_operation("Localhost operation"),
                hanabi_protocol::NoticeCode::ServerDraining,
                "The server is draining for maintenance. Wait for the restart to complete.",
                StatusCode::SERVICE_UNAVAILABLE,
            )
            .response(true)
        } else {
            let mut metric = metrics::COMMAND_METRICS.start(request.uri().path());
            let response = next.run(request).await;
            if response.status().is_success() {
                metric.success();
            }
            drop(admission);
            response
        }
    };
    let mut response = response;
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    response
}
type Result<T> = std::result::Result<T, HttpError>;
fn bad(message: &str) -> HttpError {
    HttpError::bad(format!("{message}\n"))
}
const MAX_DOWNTIME_MESSAGE_CHARS: usize = 500;
/// An optional reason for the downtime, shown to connected users and in Discord.
fn downtime_message(query: &Query) -> Result<Option<String>> {
    let Some(message) = query
        .get("message")
        .map(str::trim)
        .filter(|m| !m.is_empty())
    else {
        return Ok(None);
    };
    if message.chars().count() > MAX_DOWNTIME_MESSAGE_CHARS {
        return Err(bad(&format!(
            "The message cannot be longer than {MAX_DOWNTIME_MESSAGE_CHARS} characters."
        )));
    }
    if message.chars().any(char::is_control) {
        return Err(bad("The message cannot contain control characters."));
    }
    Ok(Some(message.to_owned()))
}
async fn handle(State(control): State<Arc<Control>>, request: Request) -> Result<Response> {
    let Some(command) = Command::from_path(request.uri().path()) else {
        return Err(HttpError::not_found("Not found.\n"));
    };
    // Each command takes exactly these query parameters, and a form body only if it lists fields.
    let (accepted_query, accepted_body) = command.accepted();
    let query =
        Query::parse(request.uri().query(), accepted_query).map_err(|message| bad(&message))?;
    let body = to_bytes(request.into_body(), crate::query::MAX_FORM_BODY_BYTES)
        .await
        .map_err(|_| {
            HttpError::Refused(
                StatusCode::PAYLOAD_TOO_LARGE,
                "Request body too large.\n".into(),
            )
        })?;
    let body = match accepted_body {
        Some(accepted) => {
            let form =
                std::str::from_utf8(&body).map_err(|_| bad("The form body is not UTF-8."))?;
            Query::parse(Some(form), accepted).map_err(|message| bad(&message))?
        }
        None if body.is_empty() => Query::default(),
        None => return Err(bad("This command takes no body.")),
    };
    match command {
        Command::Restrict(restriction) => return restrict(&control, restriction, &body).await,
        Command::RenameUser => {
            let name = |field| {
                body.get(field)
                    .filter(|value| !value.is_empty())
                    .ok_or_else(|| bad(&format!("You must specify \"{field}\".")))
            };
            match crate::accounts::rename(control.pool(), name("username")?, name("newUsername")?)
                .await?
            {
                Ok(id) => {
                    control
                        .operation(Operation::Rename {
                            user_id: UserId::try_from(id)?,
                        })
                        .await?;
                }
                Err(message) => return Ok(format!("{message}\n").into_response()),
            }
        }
        Command::DeleteUser => return delete_user(&control, &body).await,
        Command::GracefulRestart => {
            control
                .request_stop(crate::lifecycle::StopReason::Restart(downtime_message(
                    &query,
                )?))
                .await
                .map_err(|error| match error.downcast_ref::<StopRefusal>() {
                    Some(StopRefusal::NotReady) => HttpError::Refused(
                        StatusCode::SERVICE_UNAVAILABLE,
                        format!("{}\n", StopRefusal::NotReady),
                    ),
                    Some(StopRefusal::Draining) => bad(&StopRefusal::Draining.to_string()),
                    None => error.into(),
                })?;
        }
        Command::GracefulStop => {
            let message = downtime_message(&query)?
                .ok_or_else(|| bad("You must specify a \"message\" that explains the downtime."))?;
            control
                .request_stop(crate::lifecycle::StopReason::GracefulStop(message))
                .await?;
        }
        Command::Metrics => return metrics_report(&control).await,
        Command::Version => return Ok(format!("{}\n", control.version).into_response()),
    }
    Ok("success\n".into_response())
}
/// The account that the form's "username" names.
struct Target {
    id: i32,
    username: String,
    last_ip: String,
}

/// The account that the form's "username" names, or the reply that no account has that name.
async fn target(control: &Control, body: &Query) -> Result<std::result::Result<Target, Response>> {
    let name = body
        .get("username")
        .filter(|v| !v.is_empty())
        .ok_or_else(|| bad("You must specify a username."))?;
    let account = sqlx::query_as!(
        Target,
        "SELECT id,username,host(last_ip) AS \"last_ip!\" FROM users WHERE normalized_username=$1",
        crate::accounts::normalize_string(name)
    )
    .fetch_optional(control.pool())
    .await
    .map_err(anyhow::Error::from)?;
    Ok(account.ok_or_else(|| unknown_user(name)))
}

fn unknown_user(name: &str) -> Response {
    format!("{}\n", crate::accounts::unknown_user(name)).into_response()
}

/// Deletes a user and every game that they played, and closes their connections.
async fn delete_user(control: &Control, body: &Query) -> Result<Response> {
    let account = match target(control, body).await? {
        Ok(account) => account,
        Err(response) => return Ok(response),
    };
    let Some(games) = crate::database::delete_user(control.pool(), account.id).await? else {
        return Ok(unknown_user(&account.username));
    };
    control
        .operation(Operation::SignOut {
            user_id: UserId::try_from(account.id)?,
        })
        .await?;
    Ok(format!(
        "Deleted the user \"{}\" and their games: {games}\n",
        account.username
    )
    .into_response())
}

async fn restrict(control: &Control, restriction: Restriction, body: &Query) -> Result<Response> {
    let account = match target(control, body).await? {
        Ok(account) => account,
        Err(response) => return Ok(response),
    };
    let id = account.id;
    let username = account.username;
    let ip: std::net::IpAddr = account.last_ip.parse().map_err(anyhow::Error::from)?;
    let result = sqlx::query!(
        "INSERT INTO ip_restrictions(ip,restriction,user_id)
         VALUES($1::text::inet,(SELECT id FROM ip_restriction_types WHERE name=$2),$3)
         ON CONFLICT(ip,restriction) DO NOTHING",
        ip.to_string(),
        restriction.name(),
        id
    )
    .execute(control.pool())
    .await;
    let inserted = result.map_err(anyhow::Error::from)?.rows_affected() > 0;
    if !inserted {
        return Ok(format!(
            "User \"{username}\" has an IP of \"{ip}\", but it is already {}.\n",
            match restriction {
                Restriction::Ban => "banned",
                Restriction::Mute => "muted",
            }
        )
        .into_response());
    }
    control
        .operation(match restriction {
            Restriction::Ban => Operation::Ban {
                user_id: UserId::try_from(id)?,
                ip,
            },
            Restriction::Mute => Operation::Mute {
                user_id: UserId::try_from(id)?,
            },
        })
        .await?;
    Ok("success\n".into_response())
}
/// What `/metrics` reports.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MetricsReport {
    uptime_seconds: f64,
    draining: bool,
    discord: &'static str,
    /// The server process's memory, which is `null` on a system that does not report it.
    runtime: Option<metrics::Memory>,
    commands: BTreeMap<String, metrics::Metric>,
    recovery: metrics::Recovery,
    database: DatabaseReport,
    lobby_database: Option<PoolReport>,
}
#[derive(Serialize)]
#[serde(untagged)]
enum DatabaseReport {
    Pool(PoolReport),
    Error { error: &'static str },
}
async fn metrics_report(control: &Control) -> Result<Response> {
    control.inspect().await?;
    let mut report = MetricsReport {
        uptime_seconds: control.uptime().as_secs_f64(),
        draining: control.lifecycle.draining(),
        discord: control.discord_status(),
        runtime: metrics::memory().await?,
        commands: metrics::COMMAND_METRICS.snapshot(),
        recovery: metrics::recovery(control.lifecycle.storage_healthy()),
        database: DatabaseReport::Error {
            error: "Database pool activity is unavailable.",
        },
        lobby_database: None,
    };
    let database = control.store().database_reports().await;
    let status = match database {
        Ok((primary, reads)) => {
            report.database = DatabaseReport::Pool(primary);
            report.lobby_database = Some(reads);
            if control.lifecycle.storage_healthy() {
                StatusCode::OK
            } else {
                StatusCode::SERVICE_UNAVAILABLE
            }
        }
        Err(error) => {
            tracing::warn!("Database metrics unavailable: {error}");
            StatusCode::SERVICE_UNAVAILABLE
        }
    };
    Ok((status, Json(report)).into_response())
}
