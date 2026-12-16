//! Errors that the website did not catch. The server logs them and opens a GitHub issue for them.

use super::App;
use crate::{accounts::truncate_to_max_chars, transport::Session};
use hanabi_protocol::{
    ClientErrorRequest, MAX_CLIENT_ERROR_MESSAGE_LENGTH, MAX_CLIENT_ERROR_STACK_LENGTH,
    SCRIPTS_PATH,
};
use serde_json::json;
use std::{
    sync::{Mutex, PoisonError},
    time::{Duration, Instant},
};

/// The most client errors that one user can report per `REPORT_WINDOW`. The server drops the rest.
pub(super) const REPORT_LIMIT: usize = 10;
const REPORT_WINDOW: Duration = Duration::from_hours(1);

/// Parts of the messages of errors that something outside the website causes, so that they open no
/// issue:
/// - React fails to remove or insert a node when a browser extension or a translator changed its
///   nodes.
/// - Firefox throws "dead object" when the website uses an object from a browser extension that was
///   reloaded.
const EXTERNAL_MESSAGES: [&str; 5] = [
    // Chrome
    "Failed to execute 'removeChild' on 'Node'",
    "Failed to execute 'insertBefore' on 'Node'",
    // Firefox
    "Node.removeChild: The node to be removed is not a child of this node",
    "Node.insertBefore: Child to insert before is not a child of this node",
    "can't access dead object",
];

/// Counts each user's client error reports.
pub(super) struct ClientErrorLimit(pub(super) Mutex<crate::accounts::Counter<i32>>);

impl Default for ClientErrorLimit {
    fn default() -> Self {
        Self(Mutex::new(crate::accounts::Counter::new(
            REPORT_LIMIT,
            REPORT_WINDOW,
        )))
    }
}

/// Logs a client error and alerts about it. It drops a report over the user's limit, and one that
/// does not come from the client that this server serves, such as an error in a browser extension
/// or a position that the user made up. It opens no issue for an error that something outside the
/// website caused (see `EXTERNAL_MESSAGES`). The player sees nothing either way.
pub(super) fn record(app: &App, session: &Session, request: &ClientErrorRequest) {
    if app
        .client_error_limit
        .0
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .charge(session.user.get(), Instant::now())
        .is_err()
    {
        return;
    }
    let message = truncate_to_max_chars(&request.message, MAX_CLIENT_ERROR_MESSAGE_LENGTH);
    let stack = truncate_to_max_chars(&request.stack, MAX_CLIENT_ERROR_STACK_LENGTH);
    let positions = script_positions(stack, crate::restart::version());
    let Some(location) = positions.first().cloned() else {
        return;
    };
    let diagnostic_id = crate::errors::diagnostic_id();
    tracing::error!(
        "Client failure: {}",
        json!({
            "timestamp": crate::clock::rfc3339(time::OffsetDateTime::now_utc()),
            "revision": crate::restart::version(),
            "userId": session.user,
            "location": location,
            "message": message,
            "stack": stack,
            "translated": request.translated,
            "diagnosticId": diagnostic_id
        })
    );
    if is_external(message) {
        return;
    }
    if let Some(integrations) = app.integrations.get() {
        integrations.client_error(crate::integrations::github::ClientError {
            user: session.user,
            positions,
            translated: request.translated,
            diagnostic_id,
        });
    }
}

/// Whether something outside the website caused the error with `message`.
fn is_external(message: &str) -> bool {
    EXTERNAL_MESSAGES
        .iter()
        .any(|external| message.contains(external))
}

/// Whether `file` is a script of the client of `version`: its main module, such as
/// "main.abc.min.js" (see "server/templates/main.html"), or a file that it loads, such as
/// "main.abc.classic-x1.min.js".
fn is_client_script(file: &str, version: &str) -> bool {
    file.strip_prefix(&format!("main.{version}."))
        .is_some_and(|rest| rest.ends_with("min.js"))
}

/// The positions in a stack trace that are in the scripts of the client of `version`, such as
/// "main.abc.min.js:880:251", from the innermost frame.
fn script_positions(stack: &str, version: &str) -> Vec<String> {
    let pattern = regex!(&format!(
        r"{}([A-Za-z0-9._-]+\.js):(\d+):(\d+)",
        regex::escape(SCRIPTS_PATH)
    ));
    pattern
        .captures_iter(stack)
        .filter(|captures| is_client_script(&captures[1], version))
        .take(crate::integrations::github::MAX_STACK_POSITIONS)
        .map(|captures| format!("{}:{}:{}", &captures[1], &captures[2], &captures[3]))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn script_positions_come_only_from_the_website_scripts() {
        let stack = "TypeError: x is undefined\n    \
            at chrome-extension://abc/inject.js:1:2\n    \
            at M9 (https://hanab.live/public/js/bundles/main.abc.min.js:880:251)\n    \
            at https://hanab.live/public/js/bundles/main.abc.classic-x1.min.js:5:6\n    \
            at https://hanab.live/public/js/bundles/main.abc.min.js:1:2\n    \
            at https://hanab.live/public/js/bundles/main.old.min.js:3:4\n    \
            at https://hanab.live/public/js/bundles/public-pages.min.js:7:8";
        // A position in another script, such as an older client, is left out.
        assert_eq!(
            script_positions(stack, "abc"),
            [
                "main.abc.min.js:880:251",
                "main.abc.classic-x1.min.js:5:6",
                "main.abc.min.js:1:2"
            ]
        );
        assert_eq!(
            script_positions(
                "Error\n    at https://example.com/main.abc.min.js:1:2",
                "abc"
            ),
            Vec::<String>::new()
        );
        // Only safe characters reach the issue.
        assert_eq!(
            script_positions(
                "at /public/js/bundles/main.abc.`@everyone`.min.js:1:2",
                "abc"
            ),
            Vec::<String>::new()
        );
    }

    #[test]
    fn errors_from_outside_the_website_are_external() {
        assert!(is_external(
            "Uncaught NotFoundError: Failed to execute 'removeChild' on 'Node': The node to be \
             removed is not a child of this node."
        ));
        assert!(is_external(
            "Uncaught NotFoundError: Node.removeChild: The node to be removed is not a child of \
             this node"
        ));
        assert!(is_external(
            "Uncaught NotFoundError: Node.insertBefore: Child to insert before is not a child of \
             this node"
        ));
        assert!(is_external("Uncaught TypeError: can't access dead object"));
        assert!(!is_external(
            "Uncaught TypeError: Cannot read properties of undefined (reading 'children')"
        ));
    }
}
