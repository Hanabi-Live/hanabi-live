//! Optional integrations are injected, bounded and disabled without configuration.
pub mod alerts;
mod discord;
#[cfg(test)]
mod discord_tests;
pub mod github;

pub use discord::Configuration as DiscordConfiguration;

/// Queues `item` for a background task. When the queue is full or closed, the item is dropped,
/// and the warning names its diagnostic ID, which finds its details in the local logs.
fn enqueue<T>(
    queue: Option<&mpsc::Sender<T>>,
    item: T,
    name: &str,
    diagnostic_id: impl FnOnce(&T) -> &str,
) {
    if let Some(queue) = queue
        && let Err(error) = queue.try_send(item)
    {
        let item = match error {
            mpsc::error::TrySendError::Full(item) | mpsc::error::TrySendError::Closed(item) => item,
        };
        tracing::warn!(
            "{name} queue unavailable; diagnostic {} remains in local logs.",
            diagnostic_id(&item)
        );
    }
}

/// Why the server goes down, as its announcement says.
#[derive(Clone, Copy, Debug)]
pub enum Downtime<'a> {
    /// A restart, with an administrator's reason, if they gave one. Only a restart with a reason is
    /// announced in the lobby.
    Restart(Option<&'a str>),
    /// A graceful stop, with an administrator's reason.
    Stop(&'a str),
}

use crate::{
    actors::HubCommand, config::IntegrationConfigs, lifecycle::Lifecycle, server_info::ServerInfo,
};
use anyhow::Result;
use sqlx::PgPool;
use std::{sync::Arc, time::Duration};
use tokio::sync::mpsc;
use tokio_util::task::TaskTracker;

/// How long a restart or stop waits for its Discord announcement.
const ANNOUNCEMENT_TIMEOUT: Duration = Duration::from_secs(5);

/// The integrations once they start, which happens after the server starts listening.
pub type IntegrationSlot = Arc<std::sync::OnceLock<Arc<Integrations>>>;

/// The parts of the running server that the integrations use.
#[derive(Clone)]
pub struct Server {
    pub hub: mpsc::Sender<HubCommand>,
    /// The primary database pool.
    pub pool: PgPool,
    pub lifecycle: Arc<Lifecycle>,
    pub info: Arc<ServerInfo>,
    /// Runs the integrations' tasks until the server shuts down.
    pub background: TaskTracker,
    pub development: bool,
    /// The client version, which alerts name as the release.
    pub release: String,
}

pub struct Integrations {
    discord: Option<Arc<discord::Bridge>>,
    discord_failed: bool,
    alerts: Arc<alerts::Alerts>,
    issues: github::Issues,
}

impl Integrations {
    pub async fn start(server: Server, config: &IntegrationConfigs) -> Result<Arc<Self>> {
        let discord = match &config.discord {
            Ok(Some(discord)) => match discord::Bridge::start(
                server.clone(),
                discord::Configuration::clone(discord),
                None,
            )
            .await
            {
                Ok(bridge) => Some(bridge),
                Err(error) => {
                    crate::errors::Report::from_error("Initializing Discord", &error).log();
                    None
                }
            },
            Ok(None) => None,
            Err(error) => {
                crate::errors::Report::from_error("Configuring Discord", error).log();
                None
            }
        };
        let discord_failed = discord.is_none() && !matches!(config.discord, Ok(None));
        let alerts = alerts::Alerts::start(
            discord.clone(),
            server.development,
            server.release.clone(),
            &server.background,
            server.lifecycle.shutdown().clone(),
        );
        if let Some(bridge) = &discord {
            bridge.listen(alerts.clone());
        }
        let issues = github::Issues::start(
            &config.github,
            server.development,
            server.release.clone(),
            &server.background,
            server.lifecycle.shutdown().clone(),
        );
        Ok(Arc::new(Self {
            discord,
            discord_failed,
            alerts,
            issues,
        }))
    }

    pub fn report(&self, report: &crate::errors::Report) {
        self.alerts.report(report);
    }

    pub fn client_error(&self, error: github::ClientError) {
        self.issues.client_error(error);
    }

    /// The Discord bridge's status.
    pub fn discord_status(&self) -> &'static str {
        self.discord.as_ref().map_or(
            if self.discord_failed {
                "degraded"
            } else {
                "disabled"
            },
            |bridge| bridge.status(),
        )
    }

    pub async fn mirror(&self, chat_id: i32) {
        if let Some(bridge) = &self.discord
            && let Err(error) = bridge.mirror(chat_id).await
        {
            bridge.degrade();
            self.alerts.report_error("Sending Discord message", &error);
        }
    }

    pub async fn announce_shutdown(&self, uptime: Duration, downtime: Downtime<'_>) {
        if let Some(bridge) = &self.discord {
            let announcement = bridge.announce_shutdown(uptime, downtime);
            // An optional notification must not prevent a safely checkpointed stop.
            match tokio::time::timeout(ANNOUNCEMENT_TIMEOUT, announcement).await {
                Ok(Ok(())) => {}
                result => {
                    bridge.degrade();
                    let error = match result {
                        Err(_) => crate::errors::Fault::new(hanabi_protocol::NoticeCode::DiscordAnnouncementTimeout,
                            format!("Discord lifecycle announcement exceeded {} seconds; continuing the drained shutdown.", ANNOUNCEMENT_TIMEOUT.as_secs()),
                            axum::http::StatusCode::GATEWAY_TIMEOUT).into(),
                        Ok(Err(error)) => error,
                        Ok(Ok(())) => unreachable!(),
                    };
                    self.alerts.report_error(
                        match downtime {
                            Downtime::Restart(_) => "Announcing restart to Discord",
                            Downtime::Stop(_) => "Announcing graceful stop to Discord",
                        },
                        &error,
                    );
                }
            }
        }
    }
}
