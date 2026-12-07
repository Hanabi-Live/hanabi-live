use super::*;
use crate::accounts::test_support::TestDb;
use anyhow::{Context, ensure};
use std::time::Duration;

#[tokio::test]
async fn archive_reads_use_one_fresh_snapshot_across_concurrent_edits_postgres() -> Result<()> {
    let Some(db) = TestDb::create().await else {
        return Ok(());
    };
    let alice = db.user("Alice").await;
    let bob = db.user("Bob").await;
    let result = async {
        sqlx::query!("INSERT INTO games(id,name,num_players,variant_id,time_base,time_per_turn,
             seed,score,num_turns,end_condition,ending_seat,datetime_started,datetime_finished)
             VALUES(1,'Archive snapshot',2,0,NULL,NULL,'p2v0s1',0,1,5,0,NOW(),NOW())").execute(&db.pool).await?;
        sqlx::query!("INSERT INTO game_participants(game_id,user_id,seat)
             VALUES(1,$1,0),(1,$2,1)", alice, bob).execute(&db.pool).await?;
        sqlx::query!("INSERT INTO game_participant_notes(game_id,seat,notes)
             VALUES(1,0,'{\"0\":\"before-note\"}')").execute(&db.pool).await?;
        sqlx::query!("INSERT INTO game_tags(game_id,user_id,tag) VALUES(1,$1,'before-tag')", alice).execute(&db.pool).await?;

        let initial = load(&db.pool, GameId::new(1).unwrap()).await?.context("Missing initial archive")?;
        ensure!(initial.players.len() == 2 && initial.players[0].user_id == alice
            && initial.players[1].user_id == bob, "Participant order changed");
        ensure!(initial.actions.len() == 1 && initial.notes[0].note == "before-note"
            && initial.tags[0].tag == "before-tag", "Archive components missing");
        ensure!(load(&db.pool, GameId::new(999).unwrap()).await?.is_none(), "Missing game looked present");
#[expect(clippy::disallowed_methods, reason = "test SQL that sets up database state or failures directly")]

        sqlx::raw_sql(
            "ALTER TABLE games RENAME TO archive_games;
             CREATE FUNCTION archive_read_gate(identifier integer) RETURNS boolean
             LANGUAGE plpgsql VOLATILE AS $$ BEGIN
               PERFORM pg_advisory_xact_lock(17893,identifier); RETURN true;
             END $$;
             CREATE VIEW games AS SELECT g.* FROM archive_games g WHERE archive_read_gate(g.id)",
        ).execute(&db.pool).await?;
        let mut guard = db.pool.begin().await?;
        sqlx::query!("SELECT pg_advisory_xact_lock(17893,1)").execute(&mut *guard).await?;
        let pool = db.pool.clone();
        let reader = tokio::spawn(async move { load(&pool, GameId::new(1).unwrap()).await });
        tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                let blocked: bool = sqlx::query_scalar!("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory'
                     AND classid=17893::oid AND objid=1::oid AND NOT granted
                     AND database=(SELECT oid FROM pg_database WHERE datname=current_database())) AS \"v!\"").fetch_one(&db.pool).await?;
                if blocked { break; }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            Ok::<(),anyhow::Error>(())
        }).await??;
        let mut editing = db.pool.begin().await?;
        sqlx::query!("UPDATE game_participant_notes SET notes='{\"0\":\"after-note\"}'")
            .execute(&mut *editing).await?;
        sqlx::query!("UPDATE game_tags SET tag='after-tag'").execute(&mut *editing).await?;
        editing.commit().await?;
        guard.rollback().await?;
        let snapshot = reader.await??.context("Blocked archive disappeared")?;
        ensure!(snapshot.notes[0].note == "before-note" && snapshot.tags[0].tag == "before-tag",
            "A replay combined components from different database snapshots");
        let fresh = load(&db.pool, GameId::new(1).unwrap()).await?.context("Updated archive disappeared")?;
        ensure!(fresh.notes[0].note == "after-note" && fresh.tags[0].tag == "after-tag",
            "Replay reads cached mutable metadata");
        Ok(())
    }.await;
    db.close().await;
    result
}

#[tokio::test]
async fn replay_of_an_unknown_game_is_rejected_postgres() -> Result<()> {
    let Some(db) = TestDb::create().await else {
        return Ok(());
    };
    let result = replay(
        &db.pool,
        GameId::new(999).unwrap(),
        TableId::new(1).unwrap(),
        UserId::new(1).unwrap(),
    )
    .await;
    db.close().await;
    let error = result
        .err()
        .context("A replay of an unknown game was created")?;
    ensure!(
        matches!(
            error.downcast_ref::<CommandError>(),
            Some(CommandError::Rejected { .. })
        ),
        "Not a rejection: {error:#}"
    );
    Ok(())
}

#[tokio::test]
async fn code_tables_match_the_stored_numbers_postgres() -> Result<()> {
    let Some(db) = TestDb::create().await else {
        return Ok(());
    };
    let result = async {
        let conditions = sqlx::query!("SELECT id,name FROM end_conditions ORDER BY id")
            .fetch_all(&db.pool)
            .await?;
        let all = [
            EndCondition::Normal,
            EndCondition::Strikeout,
            EndCondition::Timeout,
            EndCondition::TerminatedByPlayer,
            EndCondition::IdleTimeout,
            EndCondition::AllOrNothingFail,
            EndCondition::AllOrNothingSoftlock,
            EndCondition::TerminatedByVote,
        ];
        ensure!(
            conditions.len() == all.len(),
            "Wrong number of end conditions"
        );
        for row in conditions {
            let condition = end_condition_from_db(i32::from(row.id))?;
            ensure!(end_condition_to_db(condition) == row.id);
            ensure!(
                serde_json::to_value(condition)? == row.name,
                "End condition {} is named {}",
                row.id,
                row.name
            );
        }
        let types = sqlx::query_scalar!("SELECT id FROM action_types ORDER BY id")
            .fetch_all(&db.pool)
            .await?;
        // A game over is not stored as an action.
        let known = (-1..=10)
            .filter(|id| RecordedActionType::try_from(*id).is_ok_and(|kind| !kind.is_game_over()))
            .map(i16::try_from)
            .collect::<Result<Vec<_>, _>>()?;
        ensure!(types == known, "Action types {types:?} are not {known:?}");
        Ok(())
    }
    .await;
    db.close().await;
    result
}

/// Whether the database accepts a game with these numbers. Errors other than a failed check fail
/// the test.
async fn accepts_game(
    pool: &PgPool,
    num_players: i16,
    end_condition: i16,
    ending_seat: Option<i16>,
) -> Result<bool> {
    let mut transaction = pool.begin().await?;
    let inserted = sqlx::query!(
        "INSERT INTO games(name,num_players,variant_id,seed,score,num_turns,
         end_condition,ending_seat,datetime_started,datetime_finished)
         VALUES('Check',$1,0,'p2v0s1',0,0,$2,$3,NOW(),NOW())",
        num_players,
        end_condition,
        ending_seat
    )
    .execute(&mut *transaction)
    .await;
    transaction.rollback().await?;
    match inserted {
        Ok(_) => Ok(true),
        Err(sqlx::Error::Database(error)) if error.is_check_violation() => Ok(false),
        Err(error) => Err(error.into()),
    }
}

#[tokio::test]
async fn game_checks_follow_the_rules_postgres() -> Result<()> {
    let Some(db) = TestDb::create().await else {
        return Ok(());
    };
    let result = async {
        let normal = end_condition_to_db(EndCondition::Normal);
        let min = i16::try_from(hanabi_protocol::MIN_PLAYERS)?;
        let max = i16::try_from(hanabi_protocol::MAX_PLAYERS)?;
        for players in min - 1..=max + 1 {
            ensure!(
                accepts_game(&db.pool, players, normal, None).await?
                    == (min..=max).contains(&players),
                "The check of {players} players does not follow the player limits"
            );
        }
        // Only a game that a player ended has the seat of that player.
        let conditions = sqlx::query_scalar!("SELECT id FROM end_conditions")
            .fetch_all(&db.pool)
            .await?;
        for id in conditions {
            let condition = end_condition_from_db(i32::from(id))?;
            ensure!(
                accepts_game(&db.pool, max, id, Some(0)).await?
                    == hanabi_engine::ends_by_termination(condition),
                "The check of the ending seat does not follow {condition:?}"
            );
        }
        let alice = db.user("Alice").await;
        sqlx::query!(
            "INSERT INTO games(id,name,num_players,variant_id,seed,score,num_turns,
             end_condition,datetime_started,datetime_finished)
             VALUES(1,'Seats',$1,0,'p2v0s1',0,0,$2,NOW(),NOW())",
            max,
            normal
        )
        .execute(&db.pool)
        .await?;
        for seat in [-1, 0, max - 1, max] {
            let inserted = sqlx::query!(
                "INSERT INTO game_participants(game_id,user_id,seat) VALUES(1,$1,$2)",
                alice,
                seat
            )
            .execute(&db.pool)
            .await;
            sqlx::query!("DELETE FROM game_participants")
                .execute(&db.pool)
                .await?;
            ensure!(
                inserted.is_ok() == (0..max).contains(&seat),
                "The check of seat {seat} does not follow the player limits"
            );
        }
        Ok(())
    }
    .await;
    db.close().await;
    result
}

#[tokio::test]
async fn replay_of_a_game_with_a_bot_keeps_the_bot_postgres() -> Result<()> {
    let Some(db) = TestDb::create().await else {
        return Ok(());
    };
    let alice = db.user("Alice").await;
    let robot = db.user("Robot").await;
    let result = async {
        sqlx::query!("UPDATE users SET is_bot=TRUE WHERE id=$1", robot)
            .execute(&db.pool)
            .await?;
        sqlx::query!(
            "INSERT INTO games(id,name,num_players,variant_id,time_base,time_per_turn,
             seed,score,num_turns,end_condition,ending_seat,datetime_started,datetime_finished,
             has_bot)
             VALUES(1,'Bot game',2,0,NULL,NULL,'p2v0s1',0,1,5,0,NOW(),NOW(),TRUE)"
        )
        .execute(&db.pool)
        .await?;
        sqlx::query!(
            "INSERT INTO game_participants(game_id,user_id,seat) VALUES(1,$1,0),(1,$2,1)",
            alice,
            robot
        )
        .execute(&db.pool)
        .await?;
        let snapshot = replay(
            &db.pool,
            GameId::new(1).unwrap(),
            TableId::new(1).unwrap(),
            UserId::try_from(alice)?,
        )
        .await?;
        ensure!(
            !snapshot.players[0].bot && snapshot.players[1].bot,
            "The replay lost which player is a bot"
        );
        // A restart of the replay refreshes the best scores, which a game with a bot never sets.
        crate::stats::refresh(&db.pool, &snapshot).await?;
        let best_scores =
            sqlx::query_scalar!("SELECT count(*) AS \"count!\" FROM user_best_scores")
                .fetch_one(&db.pool)
                .await?;
        ensure!(best_scores == 0, "A game with a bot set a best score");
        Ok(())
    }
    .await;
    db.close().await;
    result
}
