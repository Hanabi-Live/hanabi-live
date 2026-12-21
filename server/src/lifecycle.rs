use crate::{
    actors::{HubCommand, TableCommand, request},
    integrations::{Downtime, IntegrationSlot},
    operations::Operation,
    store::Store,
    web::App,
};
use anyhow::{Result, ensure};
use sqlx::PgPool;
use std::{
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicU8, Ordering},
    },
};
use tokio::sync::{OwnedRwLockReadGuard, RwLock, mpsc, oneshot};
use tokio_util::{sync::CancellationToken, task::TaskTracker};

/// Where the server is in its life. Each state admits less work than the one before it, except
/// `Starting`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Phase {
    /// The server restores its tables and starts its listeners. It admits no work yet.
    Starting,
    /// The server admits all work.
    Running,
    /// An administrator asked the server to stop. Players can still play, but no other lifecycle
    /// operation is admitted.
    StopRequested,
    /// The server admits no new work and waits for admitted work to finish.
    Draining,
}

/// What the server says when it has started, at the time given in words.
pub fn started_message(at: &str) -> String {
    format!(
        "The server has successfully started at: {at} ({})",
        crate::restart::version()
    )
}

/// Why work was not admitted.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// The server lost ownership of the live tables or is shutting down.
    Unavailable,
    /// The server is starting, stopping, or draining.
    NotAccepting,
}

impl From<Refusal> for crate::errors::Fault {
    fn from(refusal: Refusal) -> Self {
        let (code, description) = match refusal {
            Refusal::Unavailable => (
                hanabi_protocol::NoticeCode::LiveStateUnavailable,
                "Live-state recovery or ownership is unavailable. Wait for recovery, and do not repeat game actions.",
            ),
            Refusal::NotAccepting => (
                hanabi_protocol::NoticeCode::ServerDraining,
                "The server is not accepting new work while it starts or drains for maintenance.",
            ),
        };
        Self::new(
            code,
            description,
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
        )
    }
}

/// Why a stop was not requested.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StopRefusal {
    NotReady,
    Draining,
}

impl std::fmt::Display for StopRefusal {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::NotReady => "The server is not ready for lifecycle operations.",
            Self::Draining => "The server is already draining.",
        })
    }
}

impl std::error::Error for StopRefusal {}

/// The server's lifecycle state, which every listener shares. Admitted work holds a read lock on
/// the admission gate, so a drain can wait for all of it.
pub struct Lifecycle {
    phase: AtomicU8,
    admission: Arc<RwLock<()>>,
    /// Cancelled by `shut_down` when the server stops its listeners and background work.
    shutdown: CancellationToken,
    /// Cancelled when the server loses ownership of the live tables or shuts down. Each
    /// connection's token is a child of it.
    connections: CancellationToken,
    /// Cancelled when a drain begins, to end optional reads early.
    pub read_shutdown: CancellationToken,
    /// Cancelled when the server loses ownership of the live tables.
    pub ownership_lost: CancellationToken,
}

impl Lifecycle {
    pub fn new(ownership_lost: CancellationToken) -> Arc<Self> {
        Arc::new(Self {
            phase: AtomicU8::new(Phase::Starting as u8),
            admission: Arc::new(RwLock::new(())),
            shutdown: CancellationToken::new(),
            read_shutdown: CancellationToken::new(),
            connections: ownership_lost.child_token(),
            ownership_lost,
        })
    }
    /// Cancelled when the server stops its listeners and background work.
    pub fn shutdown(&self) -> &CancellationToken {
        &self.shutdown
    }
    /// Stops the listeners, the background work, and every connection.
    pub fn shut_down(&self) {
        self.shutdown.cancel();
        self.connections.cancel();
    }
    /// A token for a new connection, which is cancelled when the server loses ownership of the
    /// live tables or shuts down.
    pub fn connection_token(&self) -> CancellationToken {
        self.connections.child_token()
    }
    pub fn phase(&self) -> Phase {
        match self.phase.load(Ordering::Acquire) {
            0 => Phase::Starting,
            1 => Phase::Running,
            2 => Phase::StopRequested,
            _ => Phase::Draining,
        }
    }
    fn transition(&self, from: Phase, to: Phase) -> bool {
        self.phase
            .compare_exchange(from as u8, to as u8, Ordering::AcqRel, Ordering::Acquire)
            .is_ok()
    }
    /// Starts admitting work once startup has finished.
    pub fn activate(&self) {
        self.transition(Phase::Starting, Phase::Running);
    }
    /// Whether the server still owns the live tables and is not shutting down.
    pub fn healthy(&self) -> bool {
        !self.shutdown.is_cancelled() && self.storage_healthy()
    }
    /// Whether the server still owns the live tables.
    pub fn storage_healthy(&self) -> bool {
        !self.ownership_lost.is_cancelled()
    }
    /// Whether players' work is admitted.
    pub fn accepting(&self) -> bool {
        matches!(self.phase(), Phase::Running | Phase::StopRequested)
    }
    pub fn draining(&self) -> bool {
        matches!(self.phase(), Phase::StopRequested | Phase::Draining)
    }
    fn check(&self, accepting: bool) -> Result<(), Refusal> {
        if !self.healthy() {
            Err(Refusal::Unavailable)
        } else if !accepting {
            Err(Refusal::NotAccepting)
        } else {
            Ok(())
        }
    }
    /// Whether a player's work would be admitted now.
    pub fn check_admission(&self) -> Result<(), Refusal> {
        self.check(self.accepting())
    }
    /// Admits a player's work. A drain waits until the returned guard is dropped.
    pub async fn admit(&self) -> Result<OwnedRwLockReadGuard<()>, Refusal> {
        let guard = self.admission.clone().read_owned().await;
        self.check_admission()?;
        Ok(guard)
    }
    /// Admits an administrator's operation, which only a running server accepts.
    pub async fn admit_operation(&self) -> Result<OwnedRwLockReadGuard<()>, Refusal> {
        let guard = self.admission.clone().read_owned().await;
        self.check(self.phase() == Phase::Running)?;
        Ok(guard)
    }
    /// Marks a stop as requested. Fails if the server is not running.
    pub fn request_stop(&self) -> Result<(), StopRefusal> {
        if self.transition(Phase::Running, Phase::StopRequested) {
            Ok(())
        } else if self.draining() {
            Err(StopRefusal::Draining)
        } else {
            Err(StopRefusal::NotReady)
        }
    }
    /// Withdraws a stop request that could not be sent.
    pub fn withdraw_stop(&self) {
        self.transition(Phase::StopRequested, Phase::Running);
    }
    /// Stops admitting work and ends optional reads.
    pub fn stop_admitting(&self) {
        self.phase.store(Phase::Draining as u8, Ordering::Release);
        self.read_shutdown.cancel();
    }
    /// Stops admitting work and waits for admitted work to finish.
    pub async fn drain(&self) {
        self.stop_admitting();
        drop(self.admission.write().await);
    }
}

#[derive(Debug)]
pub enum StopReason {
    Shutdown,
    /// The optional message is an administrator's plain-text reason for the downtime.
    Restart(Option<String>),
    /// The message is an administrator's plain-text reason for the downtime. A stop always needs
    /// one, because players cannot play until someone starts the server again.
    GracefulStop(String),
    OwnershipLost,
    Failure(String),
}
/// The first sentences of the notice that connected users see when the server stops for
/// maintenance.
pub(crate) const MAINTENANCE_NOTICE: &str =
    "The server is going down for maintenance. Your game progress has been saved.";
impl StopReason {
    fn reconnect(&self) -> bool {
        matches!(self, Self::Restart(_) | Self::GracefulStop(_))
    }
    fn message(&self) -> Option<&str> {
        match self {
            Self::Restart(message) => message.as_deref(),
            Self::GracefulStop(message) => Some(message),
            _ => None,
        }
    }
    /// The text shown to connected users when an administrator explained the downtime.
    fn user_notice(&self) -> Option<String> {
        let reason = self.message()?;
        Some(if matches!(self, Self::Restart(_)) {
            format!("The server is restarting and will be back shortly.\nReason: {reason}")
        } else {
            format!("{MAINTENANCE_NOTICE}\nReason: {reason}")
        })
    }
}
/// What the operations endpoint reports about a running server. Tests without a database leave
/// it out.
pub struct Runtime {
    pub store: Store,
    pub integrations: IntegrationSlot,
    pub info: Arc<crate::server_info::ServerInfo>,
}

pub struct Control {
    pub lifecycle: Arc<Lifecycle>,
    pub hub: mpsc::Sender<HubCommand>,
    pub root: PathBuf,
    pub version: String,
    runtime: Runtime,
    stops: mpsc::Sender<StopReason>,
}
impl Control {
    pub fn new(
        lifecycle: Arc<Lifecycle>,
        hub: mpsc::Sender<HubCommand>,
        runtime: Runtime,
        root: PathBuf,
        version: String,
        stops: mpsc::Sender<StopReason>,
    ) -> Arc<Self> {
        Arc::new(Self {
            lifecycle,
            hub,
            root,
            version,
            runtime,
            stops,
        })
    }
    /// How long the server has run.
    pub fn uptime(&self) -> std::time::Duration {
        self.runtime.info.uptime()
    }
    pub fn store(&self) -> &Store {
        &self.runtime.store
    }
    /// The primary database pool.
    pub fn pool(&self) -> &PgPool {
        &self.runtime.store.primary
    }
    /// The Discord bridge's status.
    pub fn discord_status(&self) -> &'static str {
        self.runtime
            .integrations
            .get()
            .map_or("disabled", |integrations| integrations.discord_status())
    }
    pub async fn operation(&self, command: Operation) -> Result<()> {
        request(&self.hub, |reply| HubCommand::Operations { command, reply }).await?
    }
    /// Fails if the hub has stopped or the server lost ownership of the live tables.
    pub async fn inspect(&self) -> Result<()> {
        request(&self.hub, HubCommand::Inspect).await?
    }
    pub async fn request_stop(&self, reason: StopReason) -> Result<()> {
        self.lifecycle.request_stop()?;
        // The request can be dropped while it waits, such as when its client disconnects. The stop
        // is then withdrawn, so that the server does not stay in this phase.
        let mut withdraw = WithdrawStop(Some(&self.lifecycle));
        if matches!(reason, StopReason::Restart(_)) {
            crate::restart::prepare(&self.root).await?;
        }
        self.stops.try_send(reason)?;
        withdraw.0 = None;
        Ok(())
    }
}

/// Withdraws a stop request when dropped, unless the request was sent.
struct WithdrawStop<'a>(Option<&'a Lifecycle>);

impl Drop for WithdrawStop<'_> {
    fn drop(&mut self) {
        if let Some(lifecycle) = self.0 {
            lifecycle.withdraw_stop();
        }
    }
}

/// Below this many minutes, a duration in words gives its exact seconds, such as "1 minute and 18
/// seconds". A longer one rounds to the minute.
const EXACT_DURATION_MINUTES: u64 = 5;

/// Formats a duration in words, such as "1 minute and 18 seconds" or "2 hours and 5 minutes". It
/// rounds to the minute from `EXACT_DURATION_MINUTES`.
pub fn duration(seconds: u64) -> String {
    const MINUTE: u64 = hanabi_protocol::SECONDS_PER_MINUTE.unsigned_abs();
    const HOUR: u64 = hanabi_protocol::SECONDS_PER_HOUR.unsigned_abs();
    const HOURS_PER_DAY: u64 = hanabi_protocol::HOURS_PER_DAY.unsigned_abs();
    let unit = |n: u64, one, many| format!("{n} {}", crate::plural(n, one, many));
    let seconds_unit = |n| unit(n, "second", "seconds");
    let minutes_unit = |n| unit(n, "minute", "minutes");
    if seconds < MINUTE {
        return seconds_unit(seconds);
    }
    if seconds < EXACT_DURATION_MINUTES * MINUTE {
        let minutes = minutes_unit(seconds / MINUTE);
        return match seconds % MINUTE {
            0 => minutes,
            rest => format!("{minutes} and {}", seconds_unit(rest)),
        };
    }
    let seconds = (seconds + MINUTE / 2) / MINUTE * MINUTE;
    if seconds < HOUR {
        return minutes_unit(seconds / MINUTE);
    }
    let total = seconds / HOUR;
    let days = total / HOURS_PER_DAY;
    let hours = total % HOURS_PER_DAY;
    let minutes = seconds % HOUR / MINUTE;
    if days == 0 {
        format!(
            "{} and {}",
            unit(hours, "hour", "hours"),
            minutes_unit(minutes)
        )
    } else {
        format!(
            "{}, {}, and {}",
            unit(days, "day", "days"),
            unit(hours, "hour", "hours"),
            minutes_unit(minutes)
        )
    }
}

pub async fn drain_game_runtime(
    app: &App,
    tables: &TaskTracker,
    reason: &StopReason,
) -> Result<()> {
    let mut failures = Vec::new();
    let (reply, received) = oneshot::channel();
    match app.hub.send(HubCommand::Quiesce(reply)).await {
        Ok(()) => match received.await {
            Ok(handles) => {
                let mut acknowledgements = Vec::with_capacity(handles.len());
                let notifications = handles.into_iter().map(|table| async move {
                    let (reply, drained) = oneshot::channel();
                    if table.sender.send(TableCommand::Drain(reply)).await.is_ok() {
                        Ok(Some(drained))
                    } else if table.retired.load(Ordering::Acquire) {
                        // The table retired after the hub listed it, such as an empty replay whose
                        // time ran out. It removed itself, so it has nothing to save.
                        Ok(None)
                    } else {
                        Err("Table stopped before its drain was acknowledged")
                    }
                });
                // A full mailbox must not delay freeze notifications to other tables.
                for drained in futures_util::future::join_all(notifications).await {
                    match drained {
                        Ok(drained) => acknowledgements.extend(drained),
                        Err(failure) => failures.push(failure.to_owned()),
                    }
                }
                for drained in acknowledgements {
                    match drained.await {
                        Ok(Ok(())) => {}
                        Ok(Err(e)) => failures.push(format!("{e:#}")),
                        Err(e) => failures.push(e.to_string()),
                    }
                }
            }
            Err(error) => failures.push(error.to_string()),
        },
        Err(error) => failures.push(error.to_string()),
    }
    if let Err(error) = app.store.check_state() {
        failures.push(format!("State ownership was lost during drain: {error:#}"));
    }
    if failures.is_empty() {
        let downtime = match reason {
            StopReason::Restart(message) => Some(Downtime::Restart(message.as_deref())),
            StopReason::GracefulStop(message) => Some(Downtime::Stop(message)),
            _ => None,
        };
        if let Some(downtime) = downtime {
            app.announce_shutdown(downtime).await;
        }
        let closed = request(&app.hub, |reply| HubCommand::Drained {
            reconnect: reason.reconnect(),
            message: reason.user_notice(),
            reply,
        })
        .await;
        match closed {
            Ok(Ok(())) => {}
            Ok(Err(error)) => failures.push(format!("Maintenance close failed: {error:#}")),
            Err(error) => failures.push(format!("{error:#}")),
        }
    }
    if let Err(error) = request(&app.hub, HubCommand::Stop).await {
        failures.push(format!("{error:#}"));
    }
    tables.close();
    tables.wait().await;
    ensure!(
        failures.is_empty(),
        "Durable game drain failed: {}",
        failures.join("; ")
    );
    Ok(())
}

#[cfg(test)]
#[path = "lifecycle_tests.rs"]
mod tests;
