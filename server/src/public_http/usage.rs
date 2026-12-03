//! Counts of the requests to the public API, which the server logs once a day. They show which
//! endpoints outside tools use, before one is changed or removed.

use axum::{extract::MatchedPath, extract::State, response::Response};
use std::{
    collections::BTreeMap,
    fmt::Write as _,
    sync::Mutex,
    time::{Duration, Instant},
};

/// How often the server logs the counts.
const REPORT_INTERVAL: Duration = Duration::from_hours(24);

/// The requests to each route since the last report.
#[derive(Default)]
pub(super) struct ApiUsage(Mutex<Counts>);

#[derive(Default)]
struct Counts {
    since: Option<Instant>,
    /// For each route: the requests from the site's own pages, then the other requests.
    routes: BTreeMap<String, (u64, u64)>,
}

impl ApiUsage {
    /// Counts a request. The first request after the interval logs the counts before it and starts
    /// a new count.
    fn record(&self, route: &str, from_site: bool, now: Instant) {
        let mut counts = self
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let since = *counts.since.get_or_insert(now);
        let elapsed = now.duration_since(since);
        if elapsed >= REPORT_INTERVAL {
            let mut list = String::new();
            for (route, (site, other)) in &counts.routes {
                let separator = if list.is_empty() { "" } else { ", " };
                let _ = write!(list, "{separator}{route} {site} + {other}");
            }
            tracing::info!(
                "API requests in the last {} hours (from the site's pages + from elsewhere): {list}",
                elapsed.as_secs() / 3600
            );
            counts.routes.clear();
            counts.since = Some(now);
        }
        let entry = counts.routes.entry(route.to_owned()).or_default();
        if from_site {
            entry.0 += 1;
        } else {
            entry.1 += 1;
        }
    }
}

/// Counts each request to a route that this layer wraps. A browser marks the requests that the
/// site's own pages make with `Sec-Fetch-Site: same-origin`.
pub(super) async fn count(
    State(state): State<super::PublicState>,
    request: axum::extract::Request,
    next: axum::middleware::Next,
) -> Response {
    if let Some(route) = request.extensions().get::<MatchedPath>() {
        let from_site = request
            .headers()
            .get("sec-fetch-site")
            .is_some_and(|value| value == "same-origin");
        state
            .api_usage
            .record(route.as_str(), from_site, Instant::now());
    }
    next.run(request).await
}
