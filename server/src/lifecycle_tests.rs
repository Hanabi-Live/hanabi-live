use super::*;
use std::time::Duration;

#[tokio::test]
async fn drains_notify_all_tables_before_waiting_for_acknowledgements() -> Result<()> {
    for (successful, reason) in [
        (true, StopReason::Restart(Some("Upgrading <db>".into()))),
        (false, StopReason::Restart(None)),
        (true, StopReason::GracefulStop("Upgrading <db>".into())),
        (false, StopReason::GracefulStop("Upgrading".into())),
    ] {
        let restart = matches!(reason, StopReason::Restart(_));
        let Some(db) = crate::accounts::test_support::TestDb::create().await else {
            return Ok(());
        };
        let state = crate::state::LiveState::for_test(&db.pool).await?;
        let store = Store::fixture(db.pool.clone(), state);
        let tasks = TaskTracker::new();
        let (table_sender, mut table_commands) = mpsc::channel(4);
        let (second_sender, mut second_commands) = mpsc::channel(4);
        let (second_frozen, first_checkpoint_can_finish) = oneshot::channel();
        let (closed_sender, closed_receiver) = mpsc::channel(4);
        drop(closed_receiver);
        tasks.spawn(async move {
            if let Some(TableCommand::Drain(reply)) = table_commands.recv().await {
                // A slow checkpoint must not postpone another table's freeze notification.
                first_checkpoint_can_finish.await.unwrap();
                let _ = reply.send(if successful {
                    Ok(())
                } else {
                    Err(anyhow::anyhow!("First durable checkpoint failure"))
                });
            }
        });
        tasks.spawn(async move {
            if let Some(TableCommand::Drain(reply)) = second_commands.recv().await {
                let _ = second_frozen.send(());
                let _ = reply.send(if successful {
                    Ok(())
                } else {
                    Err(anyhow::anyhow!("Second durable checkpoint failure"))
                });
            }
        });
        let (hub, mut commands) = mpsc::channel(4);
        let notices = Arc::new(std::sync::atomic::AtomicU64::new(0));
        let seen = notices.clone();
        tasks.spawn(async move {
            while let Some(command) = commands.recv().await {
                match command {
                    HubCommand::Quiesce(reply) => {
                        let handle = |sender: &mpsc::Sender<TableCommand>, retired: bool| {
                            crate::actors::TableHandle {
                                sender: sender.clone(),
                                cleanup: Arc::new(tokio::sync::Notify::new()),
                                retired: Arc::new(retired.into()),
                            }
                        };
                        // A table that retired closed its mailbox, and has nothing to save.
                        let mut handles = vec![
                            handle(&table_sender, false),
                            handle(&second_sender, false),
                            handle(&closed_sender, true),
                        ];
                        // A table that stopped in another way did not save its state.
                        if !successful {
                            handles.push(handle(&closed_sender, false));
                        }
                        let _ = reply.send(handles);
                    }
                    HubCommand::Drained {
                        reconnect,
                        message,
                        reply,
                    } => {
                        // Users see the administrator's reason as plain text.
                        assert!(reconnect);
                        let expected = if restart {
                            "The server is restarting and will be back shortly.\nReason: Upgrading <db>"
                        } else {
                            "The server is going down for maintenance. Your game progress has been saved.\nReason: Upgrading <db>"
                        };
                        assert_eq!(message.as_deref(), successful.then_some(expected));
                        seen.fetch_add(1, Ordering::Relaxed);
                        let _ = reply.send(Ok(()));
                    }
                    HubCommand::Stop(reply) => {
                        let _ = reply.send(());
                        break;
                    }
                    _ => {}
                }
            }
        });
        let app = App::new(
            store.clone(),
            hub,
            crate::public_http::PublicConfig {
                root: PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.."),
                session_secret: "test".repeat(32).into(),
                domain: "localhost".into(),
                use_tls: false,
                client_version: "1".into(),
                is_dev: true,
            },
            Lifecycle::new(store.ownership_lost()),
            crate::server_info::test_info(),
            IntegrationSlot::default(),
        );
        let result = tokio::time::timeout(
            Duration::from_secs(3),
            drain_game_runtime(&app, &tasks, &reason),
        )
        .await?;
        assert_eq!(result.is_ok(), successful);
        if !successful {
            let error = format!("{:#}", result.unwrap_err());
            assert!(
                error.contains("First durable checkpoint failure"),
                "{error}"
            );
            assert!(
                error.contains("Second durable checkpoint failure"),
                "{error}"
            );
            assert!(
                error.contains("Table stopped before its drain was acknowledged"),
                "{error}"
            );
        }
        assert_eq!(notices.load(Ordering::Relaxed), u64::from(successful));
        assert!(tasks.is_empty());
        app.lifecycle.shut_down();
        store.close().await;
        db.close().await;
    }
    Ok(())
}

#[tokio::test]
async fn orderly_drain_waits_for_admitted_operations() {
    let Some(db) = crate::accounts::test_support::TestDb::create().await else {
        return;
    };
    let h = crate::operations_tests::Harness::new(db.pool.clone()).await;
    let admitted = h.control.lifecycle.admit_operation().await.unwrap();
    let control = h.control.clone();
    let mut drain = tokio::spawn(async move { control.lifecycle.drain().await });
    assert!(
        tokio::time::timeout(Duration::from_millis(20), &mut drain)
            .await
            .is_err()
    );
    assert!(!h.control.lifecycle.accepting());
    drop(admitted);
    tokio::time::timeout(Duration::from_secs(2), drain)
        .await
        .unwrap()
        .unwrap();
    h.close().await;
}

#[tokio::test]
async fn graceful_stop_does_not_wait_for_or_terminate_games() {
    let Some(db) = crate::accounts::test_support::TestDb::create().await else {
        return;
    };
    let mut h = crate::operations_tests::Harness::new(db.pool.clone()).await;
    h.control
        .request_stop(StopReason::GracefulStop("Upgrading".into()))
        .await
        .unwrap();
    assert!(matches!(
        h.stops.recv().await,
        Some(StopReason::GracefulStop(message)) if message == "Upgrading"
    ));
    assert!(h.control.lifecycle.draining());
    assert!(h.operations.lock().unwrap().is_empty());
    assert!(
        h.control
            .request_stop(StopReason::GracefulStop("Upgrading".into()))
            .await
            .is_err()
    );
    h.close().await;
}

#[test]
fn lost_ownership_or_shutdown_stops_connections() {
    for stop_by_shutdown in [false, true] {
        let lost = CancellationToken::new();
        let lifecycle = Lifecycle::new(lost.clone());
        let (session, mut receiver) = crate::transport::Session::with_token(
            crate::transport::Identity {
                user: hanabi_protocol::UserId::new(1).unwrap(),
                name: "Alice".into(),
                normalized_name: "alice".into(),
                ip: std::net::Ipv4Addr::LOCALHOST.into(),
                bot: false,
            },
            1,
            lifecycle.connection_token(),
            Arc::new(tokio::sync::Semaphore::new(
                crate::transport::GLOBAL_OUTPUT_BYTES,
            )),
        );
        session.emit(&"before {}".into());
        drop(receiver.try_recv().unwrap());
        if stop_by_shutdown {
            lifecycle.shut_down();
        } else {
            lost.cancel();
        }
        session.emit(&"after {}".into());
        assert!(!session.active());
        assert!(receiver.try_recv().is_err());
    }
}

#[test]
fn duration_carries_whole_hours_and_days() {
    assert_eq!(duration(59), "59 seconds");
    // Below five minutes, the seconds are exact.
    assert_eq!(duration(78), "1 minute and 18 seconds");
    assert_eq!(duration(121), "2 minutes and 1 second");
    assert_eq!(duration(180), "3 minutes");
    assert_eq!(duration(299), "4 minutes and 59 seconds");
    assert_eq!(duration(329), "5 minutes");
    assert_eq!(duration(331), "6 minutes");
    assert_eq!(duration(3_599), "1 hour and 0 minutes");
    assert_eq!(duration(24 * 3_600), "1 day, 0 hours, and 0 minutes");
    assert_eq!(
        duration(48 * 3_600 + 5 * 60),
        "2 days, 0 hours, and 5 minutes"
    );
}
