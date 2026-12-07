use crate::lobby::RuntimeCommand;
#[cfg(test)]
use std::sync::Arc;
use std::time::{Duration, Instant};
use time::OffsetDateTime;

/// Facts about the running server that chat commands report, shared by the lobby and tables.
pub struct ServerInfo {
    base_url: String,
    came_online: OffsetDateTime,
    started: Instant,
    quiet_restart: Option<OffsetDateTime>,
}

impl ServerInfo {
    pub fn new(use_tls: bool, domain: &str, quiet_restart: Option<OffsetDateTime>) -> Self {
        Self {
            base_url: format!("{}://{domain}", if use_tls { "https" } else { "http" }),
            came_online: OffsetDateTime::now_utc(),
            started: Instant::now(),
            quiet_restart,
        }
    }

    /// When the previous process restarted into this one without a reason.
    pub const fn quiet_restart(&self) -> Option<OffsetDateTime> {
        self.quiet_restart
    }

    pub fn public_url(&self, path: &str) -> String {
        format!("{}{path}", self.base_url)
    }

    pub fn uptime(&self) -> Duration {
        self.started.elapsed()
    }

    /// The replies to the chat commands that report on the running server.
    pub fn runtime_response(&self, command: RuntimeCommand, args: &[String]) -> Vec<String> {
        match command {
            RuntimeCommand::Uptime => vec![
                format!(
                    "The server came online at: {}",
                    crate::clock::in_words(self.came_online)
                ),
                format!(
                    "Uptime: {}",
                    crate::lifecycle::duration(self.started.elapsed().as_secs())
                ),
            ],
            RuntimeCommand::Replay => {
                if args.is_empty() {
                    vec![
                        "The format of the /replay command is: /replay [game ID] [turn number]"
                            .into(),
                    ]
                } else {
                    let mut numbers = vec![];
                    for argument in args.iter().take(2) {
                        match argument.parse::<i64>() {
                            Ok(number) => numbers.push(number),
                            Err(_) => {
                                return vec![not_an_integer("replay", argument, "a number")];
                            }
                        }
                    }
                    // The first game and the first turn are 1.
                    if numbers.iter().any(|&number| number < 1) {
                        return vec![
                            "The game ID and the turn number of the /replay command start at 1."
                                .into(),
                        ];
                    }
                    vec![self.public_url(&format!(
                        "/replay/{}{}",
                        numbers[0],
                        numbers.get(1).map_or_default(|turn| format!("#{turn}"))
                    ))]
                }
            }
        }
    }
}

/// Says why a chat command cannot read an argument as an integer. `kind` is what the command asks
/// for, such as "a number".
pub(crate) fn not_an_integer(command: &str, argument: &str, kind: &str) -> String {
    let digits = argument.strip_prefix(['+', '-']).unwrap_or(argument);
    if !digits.is_empty() && digits.bytes().all(|byte| byte.is_ascii_digit()) {
        let size = if argument.starts_with('-') {
            "small"
        } else {
            "large"
        };
        format!("\"{argument}\" is too {size}.")
    } else if argument.parse::<f64>().is_ok_and(f64::is_finite) {
        // A number with a fraction. Rust also reads words such as "nan" and "inf" as numbers.
        format!("The /{command} command only accepts integers.")
    } else {
        format!("\"{argument}\" is not {kind}.")
    }
}

#[cfg(test)]
pub(crate) fn test_info() -> Arc<ServerInfo> {
    Arc::new(ServerInfo::new(false, "localhost", None))
}
