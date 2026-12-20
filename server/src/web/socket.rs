//! The WebSocket connection: its sign-in, its first lobby messages, and the tasks that read and
//! write its frames.

use super::{App, MAX_LOGGED_CLIENT_TEXT, dispatch::answer, user};
use crate::errors::HttpError;
use crate::{
    accounts,
    actors::{HubCommand, request},
    lobby,
    transport::{Frame, Identity, Inbound, InboundBudget, Outbound, Session, frame},
};
use anyhow::{Context, Result};
use axum::{
    extract::{
        ConnectInfo, State,
        ws::{Message, WebSocket, WebSocketUpgrade},
    },
    http::{HeaderMap, StatusCode, Uri},
    response::Response,
};
use futures_util::{
    SinkExt, StreamExt,
    stream::{SplitSink, SplitStream},
};
use hanabi_protocol::{ClientKind, UserId, WebSocketQuery};
use std::{
    future::Future,
    net::SocketAddr,
    sync::{Arc, atomic::Ordering},
    task::Poll,
    time::{Duration, Instant},
};
use time::OffsetDateTime;
use tokio::sync::mpsc;
use tracing::Instrument;

/// How long loading a connecting user's lobby statistics may take.
const LOBBY_LOAD_DEADLINE: Duration = Duration::from_secs(10);
/// How long after creating an account a user is still welcomed as a first-time user.
const FIRST_TIME_USER_WINDOW: time::Duration = time::Duration::seconds(10);
/// The lobby chat messages sent to a user who connects.
const LOBBY_HISTORY_MESSAGES: i64 = 50;
/// The most characters of a connection's User-Agent header that `users.last_user_agent` keeps. A
/// browser sends far fewer, so only a client that sends junk loses any.
pub(super) const MAX_USER_AGENT_CHARS: usize = 512;
/// The operation of the failures that refuse a new live connection.
const OPENING_CONNECTION: &str = "Opening a live connection";
/// How long sending an error to a rejected or failed connection may take.
const ERROR_SEND_TIMEOUT: Duration = Duration::from_secs(5);
/// How long writing one frame to a connection may take before it is dropped.
const WRITE_TIMEOUT: Duration = Duration::from_secs(5);
/// How long sending the last frames to a closing connection may take.
const CLOSE_SEND_TIMEOUT: Duration = Duration::from_secs(1);
/// The received messages a connection queues before reading pauses.
const INBOUND_QUEUE: usize = 64;
/// How often the server pings a connection. The pings keep idle connections open through
/// routers that drop quiet ones, and let `RECEIVE_TIMEOUT` find connections that have died.
const PING_INTERVAL: Duration = Duration::from_secs(30);
/// How long a connection may send nothing, not even a reply to a ping, before it is closed.
const RECEIVE_TIMEOUT: Duration = Duration::from_secs(60);
/// Why a connection closed when the server could not write to it.
const WRITE_FAILED: &str = "a write to it failed or timed out";
/// The commands per second that a connection runs on average, so that one connection cannot flood
/// the server and the other users. Faster commands wait. A connection that keeps sending faster
/// fills its `INBOUND_QUEUE` and is closed.
const COMMANDS_PER_SECOND: u32 = 30;
/// The commands that a connection can run at once after a pause, such as when the leader of a
/// shared replay holds an arrow key.
const COMMAND_BURST: u32 = 60;

/// Spaces out a connection's commands to `COMMANDS_PER_SECOND`, after a burst of `COMMAND_BURST`.
struct CommandPace {
    /// When the connection's commands so far would have finished at the average rate.
    finished: Instant,
}

impl CommandPace {
    const INTERVAL: Duration = Duration::from_secs(1)
        .checked_div(COMMANDS_PER_SECOND)
        .unwrap();
    const BURST: Duration = Self::INTERVAL.saturating_mul(COMMAND_BURST - 1);

    fn new(now: Instant) -> Self {
        Self { finished: now }
    }

    /// Counts a command received at `now`, and returns how long it must wait to run.
    fn delay(&mut self, now: Instant) -> Duration {
        let finished = self.finished.max(now);
        self.finished = finished + Self::INTERVAL;
        finished.saturating_duration_since(now + Self::BURST)
    }
}

/// The account that a live connection signs in to, as `websocket` reads it before the upgrade.
pub(super) struct Account {
    pub(super) id: UserId,
    pub(super) name: String,
    pub(super) normalized_name: String,
    pub(super) created: OffsetDateTime,
    pub(super) bot: bool,
    /// Sessions signed with another version have ended.
    pub(super) session_version: i32,
}

impl Account {
    /// Reads the account with `id`, if it still exists.
    pub(super) async fn read(pool: &sqlx::PgPool, id: UserId) -> sqlx::Result<Option<Self>> {
        Ok(sqlx::query!(
            "SELECT username,normalized_username,datetime_created,is_bot,session_version
             FROM users WHERE id=$1",
            id.get()
        )
        .fetch_optional(pool)
        .await?
        .map(|row| Self {
            id,
            name: row.username,
            normalized_name: row.normalized_username,
            created: row.datetime_created,
            bot: row.is_bot,
            session_version: row.session_version,
        }))
    }
}

pub(super) struct Bootstrap {
    pub(super) name: String,
    pub(super) normalized_name: String,
    pub(super) bot: bool,
    pub(super) blocks: Vec<UserId>,
    pub(super) welcome: hanabi_protocol::Welcome,
    pub(super) initial: Vec<Frame>,
}

/// The User-Agent header of a request, cut to `MAX_USER_AGENT_CHARS`, if it has one that is text.
fn user_agent(headers: &HeaderMap) -> Option<String> {
    let value = headers.get(axum::http::header::USER_AGENT)?.to_str().ok()?;
    Some(value.chars().take(MAX_USER_AGENT_CHARS).collect())
}

pub(super) async fn bootstrap(
    app: &App,
    account: Account,
    ip: &str,
    user_agent: Option<&str>,
) -> Result<Bootstrap> {
    let pool = &app.store.primary;
    let Account {
        id,
        name,
        normalized_name,
        created,
        bot,
        session_version: _,
    } = account;
    let (settings, friends, blocked, blocks, muted) = tokio::try_join!(
        lobby::get_settings(pool, id),
        lobby::friends(pool, id),
        lobby::blocked(pool, id),
        lobby::block_relations(pool, id),
        accounts::is_muted(pool, ip)
    )?;
    let welcome = hanabi_protocol::Welcome {
        user: hanabi_protocol::UserRef {
            user_id: id,
            username: name.clone().into(),
        },
        muted,
        // A developer makes new accounts all the time, so a development server skips the tutorial.
        first_time_user: !app.public.is_dev
            && OffsetDateTime::now_utc() - created < FIRST_TIME_USER_WINDOW,
        settings,
        friends,
        blocked,
        playing_at_tables: vec![],
        spectating_at_tables: vec![],
        users: vec![],
        tables: vec![],
    };
    sqlx::query!(
        "UPDATE users SET datetime_last_login=NOW(),last_ip=$2::text::inet,last_user_agent=$3 WHERE id=$1",
        id.get(),
        ip,
        user_agent
    )
    .execute(pool)
    .await?;
    Ok(Bootstrap {
        name,
        normalized_name,
        bot,
        blocks,
        welcome,
        initial: vec![frame(
            hanabi_protocol::event::LOBBY_STATUS,
            hanabi_protocol::LobbyStatus::Loading {},
        )],
    })
}

/// The lobby's past chat and the user's recent variants, which read the archive, so that the
/// welcome does not wait for them.
async fn lobby_initial(app: &App, user: UserId) -> Result<Vec<Frame>> {
    let pool = &app.store.lobby_reads;
    let recipes = lobby::recent_variants(pool, user).await?;
    // The server's own lines end the list of past messages, so that the client draws them with the
    // list, and not as messages that just arrived.
    let mut chat = lobby::lobby_history(pool, LOBBY_HISTORY_MESSAGES).await?;
    let now = hanabi_protocol::Timestamp::from(OffsetDateTime::now_utc());
    chat.push(hanabi_protocol::ChatMessage::server(
        format!(
            "Find teammates and discuss strategy in the Discord chat: {}",
            hanabi_protocol::DISCORD_INVITE_URL
        ),
        now.clone(),
    ));
    let motd = app.public.root.join("motd.txt");
    match tokio::fs::read_to_string(motd).await {
        Ok(text) if !text.trim().is_empty() => chat.push(hanabi_protocol::ChatMessage::server(
            format!("[Server Notice] {}", text.trim()),
            now,
        )),
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error.into()),
    }
    Ok(vec![
        frame(
            hanabi_protocol::event::CHAT_LIST,
            hanabi_protocol::ChatList::lobby(chat),
        ),
        frame(
            hanabi_protocol::event::RECENT_VARIANTS,
            hanabi_protocol::RecentVariants { recipes },
        ),
    ])
}

pub(super) fn load_lobby(app: Arc<App>, session: Arc<Session>) {
    let slot = app.lobby_slots.clone().try_acquire_owned();
    let tracker = app.background.clone();
    tracker.spawn(async move {
        let result = async {
            let _slot = slot.map_err(|_| crate::errors::Fault::new(
                hanabi_protocol::NoticeCode::LobbyQueueFull, "The lobby read queue is full. Reload the page in a moment.",
                StatusCode::SERVICE_UNAVAILABLE))?;
            tokio::time::timeout(
                LOBBY_LOAD_DEADLINE,
                lobby_initial(&app, session.identity.user),
            )
            .await
            .map_err(|_| crate::errors::Fault::new(
                hanabi_protocol::NoticeCode::LobbyLoadTimeout,
                format!(
                    "Loading lobby statistics exceeded the {}-second deadline. Reload the page to try again.",
                    LOBBY_LOAD_DEADLINE.as_secs()
                ),
                StatusCode::GATEWAY_TIMEOUT))?
        };
        let result = tokio::select! {
            () = session.cancel.cancelled() => return,
            () = app.lifecycle.read_shutdown.cancelled() => return,
            result = result => result,
        };
        let Ok(_admission) = app.lifecycle.admit().await else {
            return;
        };
        if !session.active() {
            return;
        }
        match result {
            Ok(messages) => {
                for message in messages {
                    session.emit(&message);
                }
                session.emit(&frame(
                    hanabi_protocol::event::LOBBY_STATUS,
                    hanabi_protocol::LobbyStatus::Ready {},
                ));
            }
            Err(error) => {
                let report = crate::errors::Report::from_error(
                    "Loading lobby statistics",
                    &error.context(crate::errors::LobbyRead),
                );
                report.log();
                session.emit(&frame(
                    hanabi_protocol::event::LOBBY_STATUS,
                    hanabi_protocol::LobbyStatus::Error(report.notice()),
                ));
            }
        }
    });
}

/// A live connection that passed the checks of `admit`.
struct Admission {
    upgrade: WebSocketUpgrade,
    client: ClientKind,
    version: String,
    id: UserId,
    account: Account,
    generation: u64,
    slots: (
        tokio::sync::OwnedSemaphorePermit,
        super::network_sockets::NetworkSlot,
    ),
}

/// Checks whether a live connection may open. On a refusal, returns the response that says why.
async fn admit(
    app: &Arc<App>,
    address: SocketAddr,
    uri: &Uri,
    headers: &HeaderMap,
    upgrade: WebSocketUpgrade,
) -> Result<Admission, Response> {
    if !app.lifecycle.healthy() || !app.lifecycle.accepting() {
        let description = if app.lifecycle.healthy() {
            "The server is not accepting connections while it starts or drains for maintenance."
        } else {
            "Live-state recovery or ownership is unavailable. Wait for recovery before reconnecting."
        };
        return Err(crate::errors::Report::known(
            OPENING_CONNECTION,
            hanabi_protocol::NoticeCode::ServerUnavailable,
            description,
            StatusCode::SERVICE_UNAVAILABLE,
        )
        .response(true));
    }
    let query = accounts::account_query(uri.query(), &WebSocketQuery::PARAMETERS)
        .and_then(|query| {
            let mut json = query.to_json();
            if let Some(account) = accounts::requested_account(&query) {
                json["account"] = account.into();
            }
            hanabi_protocol::decode::<WebSocketQuery>(&json).map_err(|_| {
                let clients = ClientKind::ALL
                    .iter()
                    .map(|client| format!("\"{}\"", client.name()))
                    .collect::<Vec<_>>()
                    .join(", ");
                format!("The client must be one of: {clients}")
            })
        })
        .map_err(|message| HttpError::refused(StatusCode::BAD_REQUEST, message).json())?;
    let client = query.client;
    let bot = client == ClientKind::Bot;
    let ip = address.ip();
    let requested = query.account.map(UserId::get);
    let session = accounts::session(headers, &app.public.session_secret, requested);
    let Some((id, session_version)) =
        session.and_then(|session| Some((UserId::new(session.id)?, session.version)))
    else {
        tracing::warn!("Rejected websocket from {ip} without a valid session.");
        return Err(refuse_session(
            app,
            client,
            upgrade,
            "A valid session is required.",
        ));
    };
    match accounts::is_banned(&app.store.primary, &address.ip().to_string()).await {
        Ok(false) => {}
        Ok(true) => {
            tracing::warn!("Rejected websocket for account {id} from banned IP: {ip}");
            return Err(accounts::banned());
        }
        Err(error) => {
            return Err(crate::errors::Report::from_error(
                "Checking live-connection access",
                &error,
            )
            .response(true));
        }
    }
    let account = match Account::read(&app.store.primary, id).await {
        Ok(Some(account)) if account.bot && client != ClientKind::Bot => {
            tracing::warn!(
                "Rejected a websocket without the bot client for bot account {id} from IP: {ip}"
            );
            return Err(refuse_session(app, client, upgrade, accounts::BOT_ACCOUNT));
        }
        // Only a bot's own connection gets the privileges of a bot, such as a seat at several
        // tables. The first one also flags the account below.
        Ok(Some(account)) => Account { bot, ..account },
        Ok(None) => {
            tracing::warn!("Rejected websocket for deleted account {id} from IP: {ip}");
            return Err(refuse_session(
                app,
                client,
                upgrade,
                "The account for this session no longer exists. Please sign in again.",
            ));
        }
        Err(error) => {
            return Err(crate::errors::Report::from_error(
                "Checking the live-connection account",
                &error.into(),
            )
            .response(true));
        }
    };
    if account.session_version != session_version {
        tracing::warn!("Rejected websocket for account {id} with an ended session from IP: {ip}");
        return Err(refuse_session(
            app,
            client,
            upgrade,
            "This session has ended, such as after a password change. Please sign in again.",
        ));
    }
    let Some(network_slot) = app.network_sockets.acquire(ip) else {
        tracing::warn!("Rejected websocket for account {id} from {ip} over the network limit.");
        return Err(crate::errors::Report::known(
            OPENING_CONNECTION,
            hanabi_protocol::NoticeCode::ConnectionLimit,
            format!(
                "Your network has reached its limit of {} live connections. Close another tab or \
                 client and retry.",
                super::network_sockets::MAX_SOCKETS_PER_NETWORK
            ),
            StatusCode::TOO_MANY_REQUESTS,
        )
        .response(true));
    };
    let Ok(slot) = app.sockets.clone().try_acquire_owned() else {
        return Err(crate::errors::Report::known(
            OPENING_CONNECTION,
            hanabi_protocol::NoticeCode::ConnectionLimit,
            "The server has reached its live-connection limit. Please retry shortly.",
            StatusCode::SERVICE_UNAVAILABLE,
        )
        .response(true));
    };
    let Ok(generation) = app
        .generation
        .try_update(Ordering::Relaxed, Ordering::Relaxed, |id| id.checked_add(1))
    else {
        return Err(crate::errors::Report::known(
            OPENING_CONNECTION,
            hanabi_protocol::NoticeCode::SessionGenerationExhausted,
            "The server's session identifier space is exhausted. An administrator must restart the \
             server.",
            StatusCode::SERVICE_UNAVAILABLE,
        )
        .response(true));
    };
    if bot {
        tracing::info!("Accepted bot websocket for account {id} from IP: {ip}");
        if let Err(error) = accounts::mark_bot(&app.store.primary, id.get()).await {
            return Err(
                crate::errors::Report::from_error("Recording a bot connection", &error)
                    .response(true),
            );
        }
    }
    Ok(Admission {
        upgrade,
        client,
        version: query.version.unwrap_or_default(),
        id,
        account,
        generation,
        slots: (slot, network_slot),
    })
}

pub(super) async fn websocket(
    State(app): State<Arc<App>>,
    ConnectInfo(address): ConnectInfo<SocketAddr>,
    uri: Uri,
    headers: HeaderMap,
    upgrade: WebSocketUpgrade,
) -> Response {
    let Admission {
        upgrade,
        client,
        version,
        id,
        account,
        generation,
        slots,
    } = match admit(&app, address, &uri, &headers, upgrade).await {
        Ok(admission) => admission,
        Err(response) => return response,
    };
    let ip = address.ip();
    let user_agent = user_agent(&headers);
    // Only the website sends a version.
    let version_check = if client == ClientKind::Web {
        accounts::validate_client_version(&version, &app.public.client_version)
    } else {
        Ok(())
    };
    let span = tracing::info_span!("session", user = %id, generation);
    upgrade
        .max_message_size(crate::transport::MAX_MESSAGE_BYTES)
        .max_frame_size(crate::transport::MAX_MESSAGE_BYTES)
        .on_upgrade(move |mut socket| async move {
            let tracker = app.connections.clone();
            tracker
                .track_future(
                    async move {
                    let _slots = slots;
                    let result = match version_check {
                        Ok(()) => {
                            connection(
                                socket,
                                app.clone(),
                                account,
                                generation,
                                address.ip().to_string(),
                                user_agent,
                            )
                            .await
                        }
                        Err(message) => {
                            // After a deployment, browsers run the older client until they
                            // reload. They reload on this error, so it is not a problem.
                            tracing::info!(
                                "Rejected websocket for account {id} from {ip} with version: {:?}",
                                version
                                    .chars()
                                    .take(MAX_LOGGED_CLIENT_TEXT)
                                    .collect::<String>()
                            );
                            // Browsers cannot read HTTP errors from a failed WebSocket upgrade.
                            // Clients reload on this error's code, and show its message when a
                            // reload did not help.
                            let notice = hanabi_protocol::Notice::outdated_client(
                                message,
                                &*app.public.client_version,
                            );
                            tokio::time::timeout(ERROR_SEND_TIMEOUT, async {
                                socket
                                    .send(Message::Text(frame(
                                        hanabi_protocol::event::ERROR,
                                        notice,
                                    )))
                                    .await?;
                                socket.close().await
                            })
                            .await
                            .context("Timed out reporting an incompatible client version")
                            .and_then(|result| {
                                result.context("Reporting an incompatible client version")
                            })
                        }
                    };
                    if let Err(error) = result {
                        let report = crate::errors::Report::from_error("WebSocket session", &error);
                        report.log();
                        app.alert(&report);
                    }
                    }
                    .instrument(span),
                )
                .await;
        })
}

/// Refuses a connection without a valid session. Browsers cannot read why an upgrade failed, so the
/// website's connection opens, gets a `signInRequired` error, and closes. Then the website can open
/// its connection without checking its session first. Other clients get the HTTP error.
fn refuse_session(
    app: &Arc<App>,
    client: ClientKind,
    upgrade: WebSocketUpgrade,
    message: &'static str,
) -> Response {
    if client != ClientKind::Web {
        return HttpError::refused(StatusCode::UNAUTHORIZED, message).json();
    }
    let tracker = app.connections.clone();
    upgrade.on_upgrade(move |mut socket| {
        tracker.track_future(async move {
            let notice = hanabi_protocol::Notice {
                code: Some(hanabi_protocol::NoticeCode::SignInRequired),
                ..hanabi_protocol::Notice::new(message)
            };
            let result = tokio::time::timeout(ERROR_SEND_TIMEOUT, async {
                socket
                    .send(Message::Text(frame(hanabi_protocol::event::ERROR, notice)))
                    .await?;
                socket.close().await
            })
            .await;
            if !matches!(result, Ok(Ok(()))) {
                tracing::debug!("A connection without a session closed before it was refused.");
            }
        })
    })
}

/// Whether an account's sessions still have `session_version`, and `ip` is not banned.
async fn still_allowed(
    pool: &sqlx::PgPool,
    id: UserId,
    session_version: i32,
    ip: &str,
) -> Result<bool> {
    let current = Account::read(pool, id)
        .await?
        .is_some_and(|account| account.session_version == session_version);
    Ok(current && !accounts::is_banned(pool, ip).await?)
}

/// Why a connection closed, as its reader or its writer first saw it.
type CloseReason = Arc<std::sync::OnceLock<String>>;

/// Sends the session's frames and the pings, until the session ends or a write fails. Then it ends
/// the session and closes the connection.
async fn write_frames(
    mut sink: SplitSink<WebSocket, Message>,
    mut outgoing: mpsc::Receiver<Outbound>,
    session: Arc<Session>,
    close_reason: CloseReason,
) {
    let mut ping =
        tokio::time::interval_at(tokio::time::Instant::now() + PING_INTERVAL, PING_INTERVAL);
    ping.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        tokio::select! {
            ()=session.cancel.cancelled()=>break,
            _=ping.tick()=>{
                let sent=tokio::time::timeout(WRITE_TIMEOUT,sink.send(Message::Ping(axum::body::Bytes::new()))).await;
                if !matches!(sent,Ok(Ok(()))) {let _=close_reason.set(WRITE_FAILED.into());break;}
            }
            next=outgoing.recv()=>{
                let Some(Outbound {message,permit,completion,global_permit})=next else {break;};
                let send=sink.send(message);
                tokio::pin!(send);
                // Recheck live-table ownership on every poll, including the first poll
                // after a stalled executor resumes.
                let guarded=futures_util::future::poll_fn(|cx| {
                    if session.active() {send.as_mut().poll(cx).map(Some)} else {Poll::Ready(None)}
                });
                let result=tokio::select! {
                    ()=session.cancel.cancelled()=>None,
                    result=tokio::time::timeout(WRITE_TIMEOUT,guarded)=>result.ok().flatten(),
                };
                drop(permit);
                drop(global_permit);
                if !matches!(result,Some(Ok(()))) {
                    if result.is_some() {let _=close_reason.set(WRITE_FAILED.into());}
                    break;
                }
                if let Some(completion)=completion {
                    let _=close_reason.set("the server closed it for maintenance".into());
                    let _=completion.send(());
                    break;
                }
            }
        }
    }
    session.cancel.cancel();
    if session.was_superseded() {
        let _ = close_reason.set("a newer connection of the account replaced it".into());
        let report = crate::errors::Report::known(
            "Keeping the live connection",
            hanabi_protocol::NoticeCode::SessionReplaced,
            "This account connected in another browser tab or window. Reconnect here only if you want to move the connection back.",
            StatusCode::CONFLICT,
        );
        report.log();
        let message = frame(hanabi_protocol::event::ERROR, report.notice());
        let _ = tokio::time::timeout(CLOSE_SEND_TIMEOUT, sink.send(Message::Text(message))).await;
    }
    let _ = tokio::time::timeout(CLOSE_SEND_TIMEOUT, sink.send(Message::Close(None))).await;
}

/// Queues the commands that the client sends, until the session or the connection ends. Then it
/// ends the session.
async fn read_commands(
    mut stream: SplitStream<WebSocket>,
    commands: mpsc::Sender<Inbound>,
    budget: InboundBudget,
    session: Arc<Session>,
    close_reason: CloseReason,
) {
    loop {
        tokio::select! {
            ()=session.cancel.cancelled()=>break,
            next=tokio::time::timeout(RECEIVE_TIMEOUT,stream.next())=>match next {
                Err(_)=>{
                    let _=close_reason.set(format!("it sent nothing for {} seconds",RECEIVE_TIMEOUT.as_secs()));
                    break;
                }
                Ok(next)=>match next {
                Some(Ok(Message::Text(text)))=>{
                    let Some(message)=budget.admit(&session,&text) else {
                        let _=close_reason.set("its input was over a limit".into());
                        break;
                    };
                    if commands.try_send(message).is_err() {
                        tracing::warn!("Closing connection with a saturated input command queue.");
                        let _=close_reason.set("its command queue was full".into());
                        session.cancel.cancel();
                        break;
                    }
                }
                Some(Ok(Message::Ping(_)|Message::Pong(_)))=>{},
                Some(Ok(Message::Binary(_)))=>{
                    let _=close_reason.set("it sent a binary message".into());
                    break;
                }
                Some(Ok(Message::Close(_)))|None=>{
                    let _=close_reason.set("the client closed it".into());
                    break;
                }
                Some(Err(_))=>{
                    let _=close_reason.set("reading from it failed".into());
                    break;
                }
                },
            }
        }
    }
    session.cancel.cancel();
}

async fn connection(
    mut socket: WebSocket,
    app: Arc<App>,
    account: Account,
    generation: u64,
    ip: String,
    user_agent: Option<String>,
) -> Result<()> {
    let id = account.id;
    let session_version = account.session_version;
    let admission = app
        .lifecycle
        .admit()
        .await
        .map_err(|refusal| anyhow::anyhow!("Server unavailable: {refusal:?}"))?;
    let data = match bootstrap(&app, account, &ip, user_agent.as_deref()).await {
        Ok(data) => data,
        Err(error) => {
            let _ = tokio::time::timeout(
                ERROR_SEND_TIMEOUT,
                socket.send(Message::Text(frame(
                    hanabi_protocol::event::ERROR,
                    hanabi_protocol::Notice::new("Account initialization failed."),
                ))),
            )
            .await;
            return Err(error);
        }
    };
    let (session, outgoing) = Session::with_token(
        Identity {
            user: id,
            name: data.name,
            normalized_name: data.normalized_name,
            ip,
            bot: data.bot,
        },
        generation,
        app.lifecycle.connection_token(),
        app.outgoing_bytes.clone(),
    );
    let (sink, stream) = socket.split();
    let close_reason = CloseReason::default();
    let writer = tokio::spawn(
        write_frames(sink, outgoing, session.clone(), close_reason.clone()).in_current_span(),
    );
    let (incoming, mut commands) = mpsc::channel::<Inbound>(INBOUND_QUEUE);
    let reader = tokio::spawn(
        read_commands(
            stream,
            incoming,
            InboundBudget::new(app.incoming_bytes.clone()),
            session.clone(),
            close_reason.clone(),
        )
        .in_current_span(),
    );
    // When the hub registered the connection, which is when it counts as connected.
    let mut connected_at = None;
    let result = async {
        let registered = request(&app.hub, |reply| HubCommand::Register {
            session: session.clone(),
            blocks: data.blocks.into_iter().collect(),
            welcome: data.welcome,
            initial: data.initial,
            reply,
        })
        .await?;
        match registered {
            Ok(()) => {}
            // The connection closed or a newer one took its place while it started, or the server
            // is draining. Nothing failed.
            Err(crate::errors::CommandError::Rejected { message, .. }) => {
                tracing::info!("Ending a connection that the hub did not register: {message}");
                return Ok(());
            }
            Err(error) => return Err(error.into()),
        }
        // A sign-out or a ban closes only the connections that the hub has registered. One of
        // them could have come while this connection started, so it checks again now.
        if !still_allowed(&app.store.primary, id, session_version, &session.ip).await? {
            tracing::warn!(
                "Ending a connection for account {id}: its session ended or its IP was banned \
                 while it started."
            );
            return Ok(());
        }
        tracing::info!("Connected account {id} from IP: {}", session.ip);
        connected_at = Some(Instant::now());
        let user = app.users.task(&app, session.user);
        user.send(user::UserCommand::Current(session.generation))
            .await?;
        drop(admission);
        load_lobby(app.clone(), session.clone());
        let mut pace = CommandPace::new(Instant::now());
        loop {
            let command = tokio::select! {
                ()=session.cancel.cancelled()=>break,
                command=commands.recv()=>command,
            };
            let Some(command) = command else {
                break;
            };
            let delay = pace.delay(Instant::now());
            if !delay.is_zero() {
                tokio::select! {
                    ()=session.cancel.cancelled()=>break,
                    ()=tokio::time::sleep(delay)=>{},
                }
            }
            // Once admitted, finish persistence rather than dropping a transaction
            // future on socket cancellation. Publication still checks generation.
            answer(&app, &user, &session, &command.text).await;
        }
        Ok::<(), anyhow::Error>(())
    }
    .await;
    drop(commands);
    session.cancel.cancel();
    let _ = app.hub.send(HubCommand::Logout(session)).await;
    reader.await?;
    writer.await?;
    if let Some(connected_at) = connected_at {
        let reason = close_reason
            .get()
            .map_or("the server ended it", String::as_str);
        tracing::info!(
            "Closed the connection of account {id} after {} seconds: {reason}.",
            connected_at.elapsed().as_secs()
        );
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn commands_after_a_burst_wait_for_the_average_rate() {
        let start = Instant::now();
        let mut pace = CommandPace::new(start);
        for _ in 0..COMMAND_BURST {
            assert_eq!(pace.delay(start), Duration::ZERO);
        }
        assert_eq!(pace.delay(start), CommandPace::INTERVAL);
        assert_eq!(pace.delay(start), CommandPace::INTERVAL * 2);
        // After a pause, the connection has its whole burst again.
        let later = start + CommandPace::INTERVAL * (2 * COMMAND_BURST);
        for _ in 0..COMMAND_BURST {
            assert_eq!(pace.delay(later), Duration::ZERO);
        }
        // Commands at the average rate never wait.
        let mut pace = CommandPace::new(start);
        for index in 0..10 * COMMAND_BURST {
            assert_eq!(
                pace.delay(start + CommandPace::INTERVAL * index),
                Duration::ZERO
            );
        }
    }
}
