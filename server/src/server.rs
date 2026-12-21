use crate::{
    actors::Hub,
    config::Config,
    errors::Report,
    integrations::IntegrationSlot,
    lifecycle::{Control, Lifecycle, Runtime, StopReason, drain_game_runtime},
    migrations, operations,
    public_http::PublicConfig,
    restart,
    server_info::ServerInfo,
    store::Store,
    tls,
    web::{App, router},
};
use anyhow::{Context, Result, bail, ensure};
use http_body_util::BodyExt;
use std::{
    net::{SocketAddr, TcpListener},
    path::Path,
    sync::Arc,
    time::Duration,
};
use time::OffsetDateTime;
use tokio::{sync::mpsc, task::JoinSet};
use tokio_util::task::TaskTracker;

/// Runs the `hanabi-live` command with the process arguments.
pub fn main() -> Result<()> {
    let arguments: Vec<_> = std::env::args().skip(1).collect();
    if arguments == ["--version"] {
        println!("{}", restart::version());
        return Ok(());
    }
    if arguments
        .first()
        .is_some_and(|argument| argument == "migrate")
    {
        let apply = match &arguments[1..] {
            [action] if action == "status" => false,
            [action] if action == "apply" => true,
            _ => bail!("Usage: hanabi-live migrate status|apply"),
        };
        let config = Config::load(Path::new(".env"))?;
        return tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()?
            .block_on(migrations::run(&config, apply));
    }
    ensure!(
        arguments.is_empty() || arguments == ["--check-startup"],
        "Only --check-startup, --version, and migrate status|apply are supported"
    );
    // Logs go to standard error as text. journald, which records them, adds the time.
    tracing_subscriber::fmt()
        .with_writer(std::io::stderr)
        .with_ansi(false)
        .without_time()
        .init();
    // Load once before Tokio starts; dotenv values never mutate process-wide environment.
    let config = Config::load(Path::new(".env"))?;
    // Before the live tables are read, both to run and to check them, since they check their idle
    // timers against it.
    crate::model::set_idle_timeout(config.is_dev());
    let version = restart::validate_assets(&config)?;
    let root = config.root.clone();
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()?;
    let replace = if arguments.is_empty() {
        runtime.block_on(run(config, version))?
    } else {
        runtime.block_on(async {
            tls::configuration(&config).await?;
            Store::check_live_tables(&config).await
        })?;
        None
    };
    drop(runtime);
    if let Some(replacement) = replace {
        restart::replace(&root, &replacement)?;
    }
    Ok(())
}

fn bind(host: &str, port: u16) -> Result<TcpListener> {
    let listener = TcpListener::bind((host, port))
        .with_context(|| format!("Cannot bind listener at {host}:{port}"))?;
    listener.set_nonblocking(true)?;
    Ok(listener)
}

/// How long a client may take to send an HTTP/1 request's headers.
const HEADER_READ_TIMEOUT: Duration = Duration::from_secs(30);
/// The most bytes an HTTP/1 connection buffers.
const MAX_HTTP1_BUFFER_BYTES: usize = 64 * crate::KIB;
/// How often an idle HTTP/2 connection is pinged.
const HTTP2_KEEP_ALIVE_INTERVAL: Duration = Duration::from_secs(30);
/// How long an HTTP/2 ping may go unanswered before the connection closes.
const HTTP2_KEEP_ALIVE_TIMEOUT: Duration = Duration::from_secs(10);
/// How long an HTTP request may take before the server answers 408.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
/// How long a client may take to complete a TLS handshake.
const TLS_HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(10);
/// How long shutdown waits to cancel in-flight lobby reads, which is optional.
const LOBBY_READ_CANCEL_TIMEOUT: Duration = Duration::from_millis(250);
/// How long shutdown waits for every game to save before it reports a non-durable stop.
const GAME_DRAIN_DEADLINE: Duration = Duration::from_secs(120);
/// How long after startup the server waits to write the achievements when their rules changed
/// (see `achievements::sync`). The writing takes the CPUs for several seconds. Right after a
/// restart, every open page reconnects and loads the lobby, whose reads wait at most
/// `store::LOBBY_READ_TIMEOUT` for a connection, so the writing waits until they finish.
const ACHIEVEMENT_SYNC_DELAY: Duration = Duration::from_mins(1);
/// How long shutdown waits for the responses in progress to end.
const LISTENER_SHUTDOWN_GRACE: Duration = Duration::from_secs(30);

/// Adds the HTTP settings, and a handle in `handles` that shuts the server down.
fn http_server<A>(
    server: axum_server::Server<SocketAddr, A>,
    handles: &mut Vec<axum_server::Handle<SocketAddr>>,
) -> axum_server::Server<SocketAddr, A> {
    let handle = axum_server::Handle::new();
    handles.push(handle.clone());
    let mut server = server.handle(handle);
    server
        .http_builder()
        .http1()
        .timer(hyper_util::rt::TokioTimer::new())
        .header_read_timeout(HEADER_READ_TIMEOUT)
        .max_buf_size(MAX_HTTP1_BUFFER_BYTES);
    server
        .http_builder()
        .http2()
        .timer(hyper_util::rt::TokioTimer::new())
        .keep_alive_interval(Some(HTTP2_KEEP_ALIVE_INTERVAL))
        .keep_alive_timeout(HTTP2_KEEP_ALIVE_TIMEOUT);
    server
}

/// Adds the request timeout. Each request also holds a token of `requests` until its response
/// ends, so that shutdown waits for responses but not for idle connections.
fn http_service(
    router: axum::Router,
    requests: &TaskTracker,
) -> axum::extract::connect_info::IntoMakeServiceWithConnectInfo<axum::Router, SocketAddr> {
    let requests = requests.clone();
    router
        .layer(tower_http::timeout::TimeoutLayer::with_status_code(
            axum::http::StatusCode::REQUEST_TIMEOUT,
            REQUEST_TIMEOUT,
        ))
        .layer(axum::middleware::from_fn(
            move |request: axum::extract::Request, next: axum::middleware::Next| {
                let token = requests.token();
                async move {
                    next.run(request).await.map(|body| {
                        axum::body::Body::new(body.map_frame(move |frame| {
                            let _response_in_progress = &token;
                            frame
                        }))
                    })
                }
            },
        ))
        .into_make_service_with_connect_info::<SocketAddr>()
}

/// Runs the server. When it stops to restart, returns how to replace this process.
async fn run(config: Config, version: String) -> Result<Option<restart::Replacement>> {
    let mut terminate = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
    let mut interrupt = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::interrupt())?;
    let tls_config = tls::configuration(&config).await?;
    if config.use_tls() {
        tokio::fs::create_dir_all(config.root.join(tls::ACME_CHALLENGE_DIRECTORY)).await?;
    }
    let public = bind(config.listen_host(), config.port())?;
    let address = public.local_addr()?;
    let operations_listener = bind(crate::config::LOOPBACK_IPV4, config.localhost_port)?;
    let operations_address = operations_listener.local_addr()?;
    let redirect = if config.use_tls() {
        Some(bind(config.listen_host(), crate::config::HTTP_PORT)?)
    } else {
        None
    };
    let store = Store::connect(&config).await?;
    let tables = TaskTracker::new();
    let info = Arc::new(ServerInfo::new(
        config.use_tls(),
        &config.domain,
        restart::quiet_restart(),
    ));
    let integrations = IntegrationSlot::default();
    let (hub, unreadable) = match Hub::recover(
        store.clone(),
        tables.clone(),
        info.clone(),
        integrations.clone(),
    )
    .await
    {
        Ok(started) => started,
        Err(error) => {
            store.close().await;
            return Err(error).context("Failed to recover durable game state");
        }
    };
    let lifecycle = Lifecycle::new(store.ownership_lost());
    let app = App::new(
        store,
        hub,
        PublicConfig {
            root: config.root.clone(),
            session_secret: config.secret().into(),
            domain: config.domain.clone().into(),
            use_tls: config.use_tls(),
            client_version: version.into(),
            is_dev: config.is_dev(),
        },
        lifecycle.clone(),
        info,
        integrations,
    );
    let (stops, mut stop_requests) = mpsc::channel(1);
    let control = Control::new(
        lifecycle.clone(),
        app.hub.clone(),
        Runtime {
            store: app.store.clone(),
            integrations: app.integrations.clone(),
            info: app.info.clone(),
        },
        config.root.clone(),
        restart::version().into(),
        stops,
    );
    let mut handles = Vec::new();
    let requests = TaskTracker::new();
    let mut services = JoinSet::new();
    let startup: Result<()> = async {
        let routes = router(app.clone());
        let routes = if config.use_tls() {
            tls::canonical_host_router(routes, &config.domain, address.port())
        } else {
            routes
        };
        let service = http_service(routes, &requests);
        if let Some(tls) = tls_config {
            let server = axum_server::from_tcp_rustls(public, tls)?.map(|acceptor| {
                acceptor
                    .handshake_timeout(TLS_HANDSHAKE_TIMEOUT)
                    .acceptor(axum_server::accept::NoDelayAcceptor::new())
            });
            let server = http_server(server, &mut handles);
            services.spawn(async move { ("HTTPS", server.serve(service).await) });
        } else {
            let server = axum_server::from_tcp(public)?
                .acceptor(axum_server::accept::NoDelayAcceptor::new());
            let server = http_server(server, &mut handles);
            services.spawn(async move { ("HTTP", server.serve(service).await) });
        }
        let server = http_server(axum_server::from_tcp(operations_listener)?, &mut handles);
        let service = http_service(operations::router(control.clone()), &requests);
        services.spawn(async move { ("operations", server.serve(service).await) });
        if let Some(redirect) = redirect {
            let server = http_server(axum_server::from_tcp(redirect)?, &mut handles);
            let service = http_service(
                tls::redirect_router(&config.root, &config.domain, address.port()),
                &requests,
            );
            services.spawn(async move { ("HTTP redirect", server.serve(service).await) });
        }
        app.store.check_state()?;
        lifecycle.activate();
        let sync_app = app.clone();
        app.background.spawn(async move {
            tokio::select! {
                () = sync_app.lifecycle.shutdown().cancelled() => {},
                result = async {
                    tokio::time::sleep(ACHIEVEMENT_SYNC_DELAY).await;
                    crate::achievements::sync(&sync_app.store.primary).await
                } => {
                    if let Err(error) = result {
                        let report = Report::from_error("Writing the achievements", &error);
                        report.log();
                        sync_app.alert(&report);
                    }
                }
            }
        });
        let integration_app = app.clone();
        let integrations = config.integrations.clone();
        app.background.spawn(async move {
            tokio::select! {
                () = integration_app.lifecycle.shutdown().cancelled() => {},
                result = integration_app.start_integrations(&integrations) => {
                    match result {
                        // Recovery happened before the alerts could start.
                        Ok(()) => {
                            for report in &unreadable {
                                integration_app.alert(report);
                            }
                        }
                        Err(error) => {
                            Report::from_error("Starting the integrations", &error).log();
                        }
                    }
                }
            }
        });
        tracing::info!(
            "Server listening at {}://{address}",
            crate::config::scheme(config.use_tls())
        );
        tracing::info!("Localhost operations listening at http://{operations_address}");
        tracing::info!(
            "{}",
            crate::lifecycle::started_message(&crate::clock::rfc3339(OffsetDateTime::now_utc()))
        );
        Ok(())
    }
    .await;
    let reason = if let Err(error) = startup {
        StopReason::Failure(format!("Runtime startup failed: {error:#}"))
    } else {
        tokio::select! {
            biased;
            ()=lifecycle.ownership_lost.cancelled()=>StopReason::OwnershipLost,
            _=interrupt.recv()=>StopReason::Shutdown,
            _=terminate.recv()=>StopReason::Shutdown,
            request=stop_requests.recv()=>request.unwrap_or_else(||StopReason::Failure("Lifecycle control channel closed".into())),
            service=services.join_next()=>StopReason::Failure(format!("HTTP listener exited unexpectedly: {service:?}"))
        }
    };
    // Players are turned away from now on, so a restart's downtime starts here.
    let replace = match &reason {
        StopReason::Restart(None) => Some(restart::Replacement::Quiet(OffsetDateTime::now_utc())),
        StopReason::Restart(Some(_)) => Some(restart::Replacement::Announced),
        _ => None,
    };
    let failures = shut_down(
        &app, &lifecycle, &tables, &reason, &handles, &requests, services,
    )
    .await;
    ensure!(
        failures.is_empty(),
        "Server shutdown failed: {}",
        failures.join("; ")
    );
    tracing::info!("The server successfully shut down.");
    Ok(replace)
}

/// Waits for the requests in progress to end, saves every game, and stops the hub and the tables.
/// Then nothing waits for the lifecycle's shutdown any more. Returns why the drain failed.
pub(crate) async fn drain_games(
    app: &App,
    tables: &TaskTracker,
    reason: &StopReason,
) -> Result<(), String> {
    app.lifecycle.drain().await;
    let result =
        match tokio::time::timeout(GAME_DRAIN_DEADLINE, drain_game_runtime(app, tables, reason))
            .await
        {
            Ok(Ok(())) => Ok(()),
            Ok(Err(error)) => Err(format!("{error:#}")),
            Err(_) => Err(
                "Game runtime drain exceeded its deadline; shutdown cannot be reported as durable"
                    .into(),
            ),
        };
    app.lifecycle.shut_down();
    result
}

/// Waits for the connections and the background tasks to end.
pub(crate) async fn end_tasks(app: &App) {
    app.connections.close();
    app.background.close();
    app.connections.wait().await;
    app.background.wait().await;
}

/// Stops the server for `reason`. Returns the steps that failed.
async fn shut_down(
    app: &App,
    lifecycle: &Lifecycle,
    tables: &TaskTracker,
    reason: &StopReason,
    handles: &[axum_server::Handle<SocketAddr>],
    requests: &TaskTracker,
    mut services: JoinSet<(&'static str, std::io::Result<()>)>,
) -> Vec<String> {
    let mut failures = Vec::new();
    match reason {
        StopReason::OwnershipLost => {
            failures.push("Live-table ownership or durability was lost".into());
            lifecycle.shut_down();
        }
        StopReason::Failure(message) => failures.push(message.clone()),
        _ => {}
    }
    lifecycle.stop_admitting();
    match tokio::time::timeout(LOBBY_READ_CANCEL_TIMEOUT, app.store.cancel_lobby_reads()).await {
        Ok(Ok(())) => {}
        result => tracing::warn!("Optional read cancellation did not complete: {result:?}"),
    }
    if let Err(failure) = drain_games(app, tables, reason).await {
        failures.push(failure);
    }
    for handle in handles {
        handle.graceful_shutdown(Some(LISTENER_SHUTDOWN_GRACE));
    }
    // A client that has gone away can keep an idle HTTP/2 connection open until the grace ends,
    // because the connection waits for the client to acknowledge that it closes. So once every
    // response has ended, the remaining connections close at once.
    requests.close();
    if tokio::time::timeout(LISTENER_SHUTDOWN_GRACE, requests.wait())
        .await
        .is_ok()
    {
        for handle in handles {
            handle.shutdown();
        }
    }
    while let Some(service) = services.join_next().await {
        match service {
            Ok((_, Ok(()))) => {}
            Ok((name, Err(error))) => {
                failures.push(format!("{name} listener shutdown failed: {error}"));
            }
            Err(error) => failures.push(format!("HTTP listener task failed: {error}")),
        }
    }
    end_tasks(app).await;
    if let Err(error) = app.store.check_state() {
        failures.push(format!("Final state ownership check failed: {error:#}"));
    }
    app.store.close().await;
    failures
}
