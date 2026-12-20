//! Runs a connection's commands: it routes each one, runs lobby commands, and tells the player
//! about failures.

use super::{App, client_errors, protocol, user};
use crate::{
    accounts,
    actors::{HubCommand, request},
    errors::{CommandError, CommandResult},
    lifecycle::Refusal,
    lobby::{self, Effect, Publication},
    routing::Route,
    transport::{Session, frame},
};
use axum::http::StatusCode;
use hanabi_protocol::{ClientRequest, ReplyData};
use std::sync::Arc;
use tokio::sync::mpsc;

/// The refusal of a command from a session that another one replaced, or that disconnected.
pub(super) const SESSION_REPLACED: &str =
    "This session was replaced or disconnected. Reconnect before sending commands.";

/// What a player is told about a command that failed, and the report of a failure.
pub(super) struct CommandFailure {
    pub(super) notice: hanabi_protocol::Notice,
    /// Whether the client shows nothing, as for a command for a table that has ended.
    pub(super) silent: bool,
    /// Absent for a rejection, which is the server working as intended. Each report is posted to
    /// the error alerts.
    pub(super) report: Option<crate::errors::Report>,
}

/// What to tell a player about a failed command, which `command` names if it is registered.
pub(super) fn command_failure(error: CommandError, command: Option<&str>) -> CommandFailure {
    let name = command.unwrap_or("unknown command");
    let operation = match name {
        "settings" => "Saving preferences".to_owned(),
        _ => format!("Command {name}"),
    };
    let report = match error {
        CommandError::Rejected { message, silent } => {
            return CommandFailure {
                notice: hanabi_protocol::Notice {
                    code: silent.then_some(hanabi_protocol::NoticeCode::CommandIgnored),
                    ..hanabi_protocol::Notice::new(message)
                },
                silent,
                report: None,
            };
        }
        CommandError::Unavailable(fault) => {
            crate::errors::Report::known(operation, fault.code, fault.description, fault.status)
        }
        CommandError::Internal(error) => {
            let report = crate::errors::Report::from_error(operation.clone(), &error);
            if report.code != hanabi_protocol::NoticeCode::InternalOperationFailed {
                report
            } else if error.root_cause().is::<crate::errors::Described>() {
                // The server wrote this description, so the player sees all of it.
                crate::errors::Report::known(
                    operation,
                    hanabi_protocol::NoticeCode::CommandFailed,
                    format!("{error:#}"),
                    StatusCode::INTERNAL_SERVER_ERROR,
                )
            } else {
                // The cause could hold anything, so only the log shows it. The alert has only the
                // operation, the code, and the diagnostic ID.
                tracing::error!(
                    diagnostic_id = %report.diagnostic_id,
                    "{operation} failed: {error:#}"
                );
                report
            }
        }
    };
    CommandFailure {
        notice: report.notice(),
        silent: false,
        report: Some(report),
    }
}

/// The failure of a request that could not be read.
pub(super) fn invalid_request(command: Option<&str>, error: &anyhow::Error) -> CommandError {
    let detail = if let Some(json) = error.downcast_ref::<serde_json::Error>() {
        format!(
            "Invalid JSON at line {}, column {}",
            json.line(),
            json.column()
        )
    } else {
        error.to_string()
    };
    let command = command.unwrap_or("unrecognized command");
    rejection!("Cannot process {command}: {detail}")
}

/// Does the work of a lobby command's effects that needs the server's runtime or integrations, and
/// has the hub publish the rest.
async fn publish(
    app: &App,
    session: Arc<Session>,
    effects: Vec<Effect>,
) -> CommandResult<Option<ReplyData>> {
    let mut publications = vec![];
    let mut mirrors = vec![];
    let mut reply = None;
    for effect in effects {
        match effect {
            Effect::Publish(publication) => publications.push(publication),
            Effect::Reply(data) => reply = Some(data),
            Effect::DiscordMirror { chat_id } => mirrors.push(chat_id),
            Effect::RuntimeChat { command, args } => {
                for message in app.info.runtime_response(command, &args) {
                    if command == lobby::RuntimeCommand::Uptime {
                        publications.push(lobby::notice_publication(&session.name, &message));
                        continue;
                    }
                    let saved = lobby::server_chat(&app.store.primary, &message).await?;
                    publications.push(Publication::Broadcast(saved.broadcast));
                    mirrors.push(saved.chat_id);
                }
            }
        }
    }
    request(&app.hub, |reply| HubCommand::LobbyEffects {
        session,
        effects: publications,
        reply,
    })
    .await??;
    if let Some(integrations) = app.integrations.get() {
        for id in mirrors {
            integrations.mirror(id).await;
        }
    }
    Ok(reply)
}

/// How a lobby command ended: with its reply's data, if it has any, or with a table's chat
/// message, which continues to its table.
pub(super) enum LobbyOutcome {
    Done(Option<ReplyData>),
    TableChat(ClientRequest),
}

/// Runs a lobby command for its user's task and publishes its effects.
pub(super) async fn lobby_command(
    app: &App,
    session: Arc<Session>,
    message: ClientRequest,
) -> CommandResult<LobbyOutcome> {
    let lobby_chat = matches!(&message, ClientRequest::Chat(r) if r.table_id.is_none());
    if lobby_chat || matches!(message, ClientRequest::ChatPm(_)) {
        app.lobby_chat_limit.charge(session.user)?;
    }
    // Only private messages need the list of online users.
    let online = if matches!(message, ClientRequest::ChatPm(_)) {
        request(&app.hub, |reply| HubCommand::Directory {
            session: session.clone(),
            reply,
        })
        .await??
    } else {
        Vec::new()
    };
    let caller = session.identity.clone();
    let chat = matches!(message, ClientRequest::Chat(_)).then(|| message.clone());
    let effects = lobby::dispatch(
        &app.store.primary,
        &app.public.session_secret,
        &caller,
        &online,
        message,
    )
    .await?;
    let Some(effects) = effects else {
        // A table's chat continues to its table.
        return Ok(chat.map_or(LobbyOutcome::Done(None), LobbyOutcome::TableChat));
    };
    Ok(LobbyOutcome::Done(publish(app, session, effects).await?))
}

/// Runs a request's command. Returns the data of its reply, if it has any.
pub(super) async fn dispatch(
    app: &Arc<App>,
    user: &mpsc::Sender<user::UserCommand>,
    session: Arc<Session>,
    message: ClientRequest,
) -> CommandResult<Option<ReplyData>> {
    let route = crate::routing::route(&message);
    // A client error is reported even while the server drains, and the player never sees a reply.
    if let ClientRequest::ClientError(request) = &message {
        client_errors::record(app, &session, request);
        return Ok(None);
    }
    // Temporary: measures how often zen mode is used, to decide whether to remove it.
    if let ClientRequest::ZenOn(_) = &message {
        tracing::info!("Turned zen mode on for user: {}", session.user);
        return Ok(None);
    }
    let _admission = match app.lifecycle.admit().await {
        Ok(admission) => admission,
        Err(Refusal::Unavailable) => {
            return Err(crate::errors::Fault::new(hanabi_protocol::NoticeCode::LiveStateUnavailable,
                "Live-state recovery or ownership is unavailable. Do not repeat game actions; wait for recovery.",
                StatusCode::SERVICE_UNAVAILABLE).into());
        }
        Err(Refusal::NotAccepting) => {
            return Err(crate::errors::Fault::new(
                hanabi_protocol::NoticeCode::ServerDraining,
                "The server is not accepting new commands during startup or maintenance.",
                StatusCode::SERVICE_UNAVAILABLE,
            )
            .into());
        }
    };
    ensure_or_reject!(session.active(), "{}", SESSION_REPLACED);
    let mut measurement = crate::metrics::COMMAND_METRICS.start(message.name());
    // A new tag is announced in the table's chat, which a muted user cannot write to.
    if matches!(message, ClientRequest::TagAdd(_)) {
        ensure_or_reject!(
            !accounts::is_muted(&app.store.primary, &session.ip).await?,
            "{}",
            crate::actors::MUTED
        );
    }
    let message = if route.lobby().is_some() {
        let outcome = request(user, |reply| user::UserCommand::Lobby {
            session: session.clone(),
            message: Box::new(message),
            reply,
        })
        .await??;
        match outcome {
            LobbyOutcome::Done(data) => {
                measurement.success();
                return Ok(data);
            }
            // Table chat continues to its table.
            LobbyOutcome::TableChat(message) => message,
        }
    } else {
        message
    };
    let data = request(&app.hub, |reply| HubCommand::Client {
        session,
        message,
        reply,
    })
    .await??;
    measurement.success();
    Ok(data)
}

/// Runs a request and answers it. A request that succeeded is answered through the hub, after the
/// messages that its work published.
pub(super) async fn answer(
    app: &Arc<App>,
    user: &mpsc::Sender<user::UserCommand>,
    session: &Arc<Session>,
    input: &str,
) {
    let request = protocol::parse(input);
    let (id, command) = (request.id, request.command);
    let message = match request.message {
        Ok(message) => message,
        Err(error) => {
            respond(
                app,
                session,
                id,
                command,
                Err(invalid_request(command, &error)),
            )
            .await;
            return;
        }
    };
    if let Route::VariantSearch(search) = crate::routing::route(&message) {
        // The search can take seconds, so the connection answers its next commands meanwhile.
        let cancel = session.start_variant_search();
        let recipe = search.recipe.clone();
        let (task_app, session) = (app.clone(), session.clone());
        app.connections.spawn(async move {
            let mut measurement = crate::metrics::COMMAND_METRICS.start(message.name());
            let outcome = crate::variants::table_variant(&recipe, &cancel)
                .await
                .map(|variant| Some(hanabi_protocol::reply::TABLE_VARIANT.data(variant)));
            if outcome.is_ok() {
                measurement.success();
            }
            respond(&task_app, &session, id, command, outcome).await;
        });
        return;
    }
    let table = match crate::routing::route(&message) {
        Route::Table(table, _) => Some(table),
        _ => None,
    };
    let outcome = dispatch(app, user, session.clone(), message).await;
    // A refusal of a table command, such as a return to a table, explains what a player reports.
    // Silent refusals, such as a move out of turn, are not worth a line.
    if let (
        Some(table),
        Err(CommandError::Rejected {
            message,
            silent: false,
        }),
    ) = (table, &outcome)
    {
        let _span = tracing::info_span!("table", id = %table).entered();
        tracing::info!(
            "Refused {} for account {}: {message}",
            command.unwrap_or("unknown command"),
            session.user
        );
    }
    respond(app, session, id, command, outcome).await;
}

/// Answers the request with this ID and command with its outcome.
async fn respond(
    app: &App,
    session: &Arc<Session>,
    id: Option<hanabi_protocol::RequestId>,
    command: Option<&'static str>,
    outcome: CommandResult<Option<ReplyData>>,
) {
    match outcome {
        Ok(data) => {
            let Some(id) = id else {
                return;
            };
            let data = data.filter(|data| {
                let matches = Some(data.request) == command;
                if !matches {
                    tracing::error!(
                        "The reply to {:?} carried the data of {}",
                        command,
                        data.request
                    );
                }
                matches
            });
            // A replaced or closed session has no one to answer.
            let _ = request_reply(app, session, crate::transport::reply_frame(id, data)).await;
        }
        Err(error) => {
            let failure = command_failure(error, command);
            if let Some(report) = &failure.report {
                report.log();
                app.alert(report);
            }
            if let Some(id) = id {
                session.emit(&crate::transport::error_frame(id, failure.notice));
            } else if !failure.silent {
                session.emit(&frame(hanabi_protocol::event::WARNING, failure.notice));
            }
        }
    }
}

async fn request_reply(
    app: &App,
    session: &Arc<Session>,
    frame: crate::transport::Frame,
) -> CommandResult {
    request(&app.hub, |reply| HubCommand::Reply {
        session: session.clone(),
        frame,
        reply,
    })
    .await?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn command_failures_show_rejections_as_they_are_and_report_everything_else() {
        let command = Some("tableJoin");
        let rejected = command_failure(rejection!("This table is full."), command);
        assert_eq!(rejected.notice.message, "This table is full.");
        assert!(rejected.report.is_none());
        let silent = CommandError::Rejected {
            message: "Not your turn.".into(),
            silent: true,
        };
        let silent = command_failure(silent, command);
        assert!(silent.silent);
        assert_eq!(
            silent.notice.code,
            Some(hanabi_protocol::NoticeCode::CommandIgnored)
        );

        let unexpected = command_failure(
            anyhow::Error::new(crate::errors::Described(
                "Duplicate table installation".into(),
            ))
            .context("Installing the table")
            .into(),
            command,
        );
        let report = unexpected.report.expect("reported failure");
        assert_eq!(report.code, hanabi_protocol::NoticeCode::CommandFailed);
        assert_eq!(
            unexpected.notice.message,
            format!(
                "Command tableJoin failed: Installing the table: Duplicate table installation \
                 [Reference: {}]",
                report.diagnostic_id
            )
        );

        // A cause that the server did not write stays out of the notice.
        let parse = "x".parse::<i32>().expect_err("not a number");
        let raw = command_failure(
            anyhow::Error::from(parse.clone())
                .context("Reading the seat")
                .into(),
            command,
        );
        let report = raw.report.expect("reported failure");
        assert_eq!(
            report.code,
            hanabi_protocol::NoticeCode::InternalOperationFailed
        );
        assert!(
            !raw.notice.message.contains(&parse.to_string())
                && !raw.notice.message.contains("seat")
        );

        let storage = command_failure(sqlx::Error::PoolClosed.into(), command);
        assert!(storage.report.is_some());
        assert!(!storage.notice.message.contains("PoolClosed"));

        // Storage reports a fault as the error's context, which the conversion keeps.
        let fault =
            anyhow::Error::from(sqlx::Error::PoolClosed).context(crate::errors::Fault::new(
                hanabi_protocol::NoticeCode::PersistenceUncertain,
                "The write may have been saved.",
                StatusCode::SERVICE_UNAVAILABLE,
            ));
        let CommandError::Unavailable(fault) = CommandError::from(fault) else {
            panic!("A fault was not unavailable");
        };
        assert_eq!(
            fault.code,
            hanabi_protocol::NoticeCode::PersistenceUncertain
        );
        let unavailable = command_failure(CommandError::Unavailable(fault), command);
        assert!(unavailable.report.is_some());
        assert!(
            unavailable
                .notice
                .message
                .contains("The write may have been saved.")
        );
    }
}
