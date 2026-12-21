//! Finished games in the database: archiving one, and reading one back as a replay.

use crate::{
    errors::CommandError,
    game::{Game, Options},
    model::{Player, Snapshot, Tag},
    stats::zero_stats,
};
use anyhow::{Context, Result, anyhow, bail, ensure};
use hanabi_engine::{
    EndCondition, GameSetup, Interpretation, RecordedAction, RecordedActionType,
    recorded_action_type,
};
use hanabi_protocol::{
    CardOrder, Clue, ClueRank, ClueTurn, ColorIndex, GameId, GameOverTurn, PlayerIndex, TableId,
    TargetCard, UserId,
};
use serde::Deserialize;
use sqlx::{PgPool, types::Json};
use sqlx::{Postgres, Transaction};
use time::OffsetDateTime;
#[cfg(test)]
#[path = "archive_tests.rs"]
mod tests;

/// The number that the database stores for a game that ended normally.
pub(crate) const NORMAL_END: i16 = 1;

/// The number that the database stores for each end condition, in `games.end_condition`. Changing
/// a number requires a migration.
const END_CONDITIONS: [(EndCondition, i16); 8] = [
    (EndCondition::Normal, NORMAL_END),
    (EndCondition::Strikeout, 2),
    (EndCondition::Timeout, 3),
    (EndCondition::IdleTimeout, 4),
    (EndCondition::TerminatedByPlayer, 5),
    (EndCondition::TerminatedByVote, 6),
    (EndCondition::AllOrNothingFail, 7),
    (EndCondition::AllOrNothingSoftlock, 8),
];

/// The number that the database stores for an end condition.
pub(crate) fn end_condition_to_db(condition: EndCondition) -> i16 {
    END_CONDITIONS
        .iter()
        .find(|(known, _)| *known == condition)
        .map(|&(_, value)| value)
        .expect("Every end condition has a number")
}

/// The end condition that the database stores as this number.
pub(crate) fn end_condition_from_db(value: i16) -> Result<EndCondition> {
    END_CONDITIONS
        .iter()
        .find(|&&(_, known)| known == value)
        .map(|&(condition, _)| condition)
        .ok_or_else(|| anyhow!("Invalid stored end condition: {value}"))
}

#[derive(Debug, Deserialize)]
pub(crate) struct ArchivePlayer {
    pub user_id: i32,
    pub name: String,
    pub seat: i16,
    /// Whether the account is a bot. A bot account is flagged at its first connection, and from
    /// then on it connects only as a bot.
    pub bot: bool,
}

/// The bytes that `game_actions.actions` stores for each action: its type, its target, and its
/// value. A play or a discard has the value 0. A game over is not stored there, but in
/// `games.end_condition` and `games.ending_seat`.
const ACTION_BYTES: usize = 3;

/// Reads the actions that `game_actions.actions` stores.
fn read_actions(bytes: &[u8]) -> Result<Vec<RecordedAction>> {
    let (actions, rest) = bytes.as_chunks::<ACTION_BYTES>();
    ensure!(
        rest.is_empty(),
        "Invalid stored actions length: {}",
        bytes.len()
    );
    actions
        .iter()
        .map(|action| {
            let &[kind, target, value] = action;
            let invalid = || anyhow!("Invalid stored action: {action:?}");
            let target = i32::from(target);
            let value = i32::from(value);
            let card = || {
                Ok::<_, anyhow::Error>(TargetCard {
                    order: CardOrder::new(target).ok_or_else(invalid)?,
                })
            };
            let seat = || PlayerIndex::new(target).ok_or_else(invalid);
            Ok(
                match RecordedActionType::try_from(i32::from(kind)).map_err(|_| invalid())? {
                    RecordedActionType::Play => RecordedAction::Play(card()?),
                    RecordedActionType::Discard => RecordedAction::Discard(card()?),
                    RecordedActionType::ColorClue => RecordedAction::Clue(ClueTurn {
                        receiver_index: seat()?,
                        clue: Clue::Color {
                            color: ColorIndex::new(value).ok_or_else(invalid)?,
                        },
                    }),
                    RecordedActionType::RankClue => RecordedAction::Clue(ClueTurn {
                        receiver_index: seat()?,
                        clue: Clue::Rank {
                            rank: ClueRank::new(value).ok_or_else(invalid)?,
                        },
                    }),
                    RecordedActionType::GameOver | RecordedActionType::GameOverByVote => {
                        return Err(invalid());
                    }
                },
            )
        })
        .collect()
}

/// The bytes that `game_actions.actions` stores for these actions.
fn stored_actions(actions: &[RecordedAction]) -> Result<Vec<u8>> {
    let mut bytes = Vec::with_capacity(actions.len() * ACTION_BYTES);
    for action in actions {
        let (target, value) = match *action {
            RecordedAction::Play(card) | RecordedAction::Discard(card) => {
                (i32::from(card.order), 0)
            }
            RecordedAction::Clue(ClueTurn {
                receiver_index: target,
                clue,
            }) => (
                i32::from(target),
                match clue {
                    Clue::Color { color } => i32::from(color),
                    Clue::Rank { rank } => i32::from(rank),
                },
            ),
            RecordedAction::GameOver(_) => {
                bail!("A game over is stored in games, not as an action")
            }
        };
        bytes.extend([
            u8::try_from(i32::from(recorded_action_type(action)))?,
            u8::try_from(target)?,
            u8::try_from(value)?,
        ]);
    }
    Ok(bytes)
}

#[derive(Debug, Deserialize)]
pub(crate) struct ArchiveNote {
    pub seat: i16,
    pub order: i16,
    pub note: String,
}

#[derive(Debug, Deserialize, sqlx::FromRow)]
pub struct GameRecord {
    pub id: i32,
    pub name: String,
    pub num_players: i16,
    pub variant_id: i32,
    /// NULL when the game is untimed.
    pub time_base: Option<i32>,
    /// NULL when the game is untimed.
    pub time_per_turn: Option<i32>,
    pub seed: String,
    pub score: i16,
    pub num_turns: i16,
    pub end_condition: i16,
    #[serde(with = "time::serde::rfc3339")]
    pub datetime_started: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339")]
    pub datetime_finished: OffsetDateTime,
}

impl GameRecord {
    /// The game's clock, or `None` when the game is untimed.
    pub fn time_control(&self) -> Result<Option<hanabi_protocol::TimeControl>> {
        self.time_base
            .zip(self.time_per_turn)
            .map(|(base, per_turn)| {
                Ok(hanabi_protocol::TimeControl {
                    base_seconds: hanabi_protocol::BaseSeconds::try_from(base)?,
                    per_turn_seconds: hanabi_protocol::PerTurnSeconds::try_from(per_turn)?,
                })
            })
            .transpose()
    }

    /// The game's options.
    pub fn options(&self) -> Result<Options> {
        let variant = hanabi_engine::get_variant_by_id(u32::try_from(self.variant_id)?)?;
        Ok(Options {
            num_players: usize::try_from(self.num_players)?,
            variant_id: variant.id,
            time_control: self.time_control()?,
        })
    }

    /// The number of turns, which is at most `MAX_GAME_ACTIONS`.
    pub fn turn_count(&self) -> Result<hanabi_protocol::Turn> {
        hanabi_protocol::Turn::new(self.num_turns).context("Invalid stored turn count")
    }

    /// The game as a row of a game list, with its players in seat order.
    pub fn summary(
        self,
        player_names: Vec<String>,
        tags: Vec<String>,
        num_games_on_seed: i32,
    ) -> Result<hanabi_protocol::GameSummary> {
        let options = self.options()?;
        let variant = options.variant()?;
        Ok(hanabi_protocol::GameSummary {
            game_id: GameId::try_from(self.id)?,
            variant_name: variant.name.clone(),
            max_score: hanabi_protocol::Score::try_from(variant.max_score)?,
            options: crate::model::wire_options(&options),
            score: hanabi_protocol::Score::try_from(self.score)?,
            num_turns: self.turn_count()?,
            end_condition: end_condition_from_db(self.end_condition)?,
            started_at: hanabi_protocol::Timestamp::from(self.datetime_started),
            finished_at: hanabi_protocol::Timestamp::from(self.datetime_finished),
            num_games_on_seed: hanabi_protocol::Count::try_from(num_games_on_seed)?,
            seed: self.seed.into(),
            player_names: player_names.into_iter().map(Into::into).collect(),
            tags,
        })
    }
}

pub(crate) struct Archive {
    pub game: GameRecord,
    pub players: Vec<ArchivePlayer>,
    pub actions: Vec<RecordedAction>,
    pub notes: Vec<ArchiveNote>,
    pub tags: Vec<Tag>,
}

pub(crate) async fn load(pool: &PgPool, id: GameId) -> Result<Option<Archive>> {
    // One statement preserves a consistent snapshot without per-player note queries.
    let Some(row) = sqlx::query!(
        "SELECT to_jsonb(g) AS \"game!: Json<GameRecord>\",g.ending_seat,
        COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'user_id',p.user_id,'name',u.username,'seat',p.seat,'bot',u.is_bot)
          ORDER BY p.seat) FROM game_participants p JOIN users u ON u.id=p.user_id
          WHERE p.game_id=g.id),'[]'::jsonb) AS \"archive_players!: Json<Vec<ArchivePlayer>>\",
        (SELECT a.actions FROM game_actions a WHERE a.game_id=g.id) AS \"archive_actions?\",
        COALESCE((SELECT jsonb_agg(jsonb_build_object('seat',n.seat,'order',e.key::smallint,'note',e.value)
          ORDER BY n.seat,e.key::smallint) FROM game_participant_notes n,jsonb_each_text(n.notes) e
          WHERE n.game_id=g.id),'[]'::jsonb) AS \"archive_notes!: Json<Vec<ArchiveNote>>\",
        COALESCE((SELECT jsonb_agg(jsonb_build_object('user',t.user_id,'tag',t.tag)
          ORDER BY t.user_id,t.tag) FROM game_tags t
          WHERE t.game_id=g.id),'[]'::jsonb) AS \"archive_tags!: Json<Vec<Tag>>\"
        FROM games g WHERE g.id=$1",
        id.get()
    )
    .fetch_optional(pool)
    .await?
    else {
        return Ok(None);
    };
    // A game without actions has no row.
    let mut actions = read_actions(row.archive_actions.as_deref().unwrap_or_default())?;
    let end_condition = end_condition_from_db(row.game.0.end_condition)?;
    if hanabi_engine::ends_by_termination(end_condition) {
        actions.push(RecordedAction::GameOver(GameOverTurn {
            end_condition,
            player_index: row
                .ending_seat
                .map(|seat| PlayerIndex::new(i32::from(seat)).context("Invalid stored ending seat"))
                .transpose()?,
        }));
    }
    Ok(Some(Archive {
        players: row.archive_players.0,
        actions,
        notes: row.archive_notes.0,
        tags: row.archive_tags.0,
        game: row.game.0,
    }))
}

/// Rebuilds a finished game from the database as a replay at table `table_id`, owned by `owner`.
pub(crate) async fn replay(
    pool: &PgPool,
    id: GameId,
    table_id: TableId,
    owner: UserId,
) -> Result<Snapshot> {
    // A player can ask for any ID, so a missing game is their mistake, not a fault of the server.
    let archive = load(pool, id).await?.ok_or_else(|| {
        CommandError::rejected(format!("Game #{id} does not exist in the database."))
    })?;
    let row = archive.game;
    let options = row.options()?;
    let variant = options.variant()?;
    let deck = hanabi_engine::create_shuffled_deck(variant, &row.seed);
    ensure!(
        deck.len() <= hanabi_engine::create_deck(variant).len()
            && deck.iter().all(|c| c.suit_index < variant.suits.len()),
        "Malformed stored deck"
    );
    let rows = archive.players;
    ensure!(rows.len() == options.num_players, "Invalid replay roster");
    let mut players = vec![];
    let mut notes =
        vec![vec![String::new(); crate::game::note_slots(deck.len(), variant)]; rows.len()];
    for (seat, r) in rows.iter().enumerate() {
        ensure!(
            i16::try_from(seat).ok() == Some(r.seat),
            "Invalid replay seat"
        );
        players.push(Player {
            id: Some(UserId::try_from(r.user_id)?),
            name: r.name.clone(),
            bot: r.bot,
            stats: zero_stats(),
        });
    }
    for note in archive.notes {
        let cell = notes
            .get_mut(usize::try_from(note.seat)?)
            .and_then(|notes| {
                usize::try_from(note.order)
                    .ok()
                    .and_then(|order| notes.get_mut(order))
            })
            .context("Invalid stored note")?;
        *cell = note.note;
    }
    let game = Game::replay(
        GameSetup {
            options,
            player_names: players.iter().map(|p| p.name.clone()).collect(),
            seed: Some(row.seed.clone()),
            deck: Some(deck),
            interpretation: Interpretation::Recorded,
        },
        &archive.actions,
    )?;
    ensure!(
        game.score == i32::from(row.score)
            && game.end.map(|end| end_condition_to_db(end.condition)) == Some(row.end_condition),
        "Historical replay result mismatch"
    );
    Ok(Snapshot {
        started: row.datetime_started,
        finished: Some(row.datetime_finished),
        notes,
        tags: archive.tags,
        ..Snapshot::new(
            table_id,
            Some(GameId::try_from(row.id)?),
            owner,
            row.name.clone(),
            players,
            game,
        )
    })
}

/// A finished game's tags, or `None` if the game does not exist.
pub(crate) async fn tags(
    executor: impl sqlx::PgExecutor<'_>,
    id: GameId,
) -> Result<Option<Vec<Tag>>> {
    let rows=sqlx::query!("SELECT t.user_id AS \"user_id?\",t.tag AS \"tag?\" FROM games g LEFT JOIN game_tags t ON t.game_id=g.id WHERE g.id=$1 ORDER BY t.user_id,t.tag", id.get()).fetch_all(executor).await?;
    if rows.is_empty() {
        return Ok(None);
    }
    let mut tags = vec![];
    for row in rows {
        if let Some(tag) = row.tag.clone() {
            tags.push(Tag {
                user: UserId::try_from(row.user_id.context("Missing tag author")?)?,
                tag,
            });
        }
    }
    Ok(Some(tags))
}

/// Adds a finished game to the database.
pub(crate) async fn insert(
    transaction: &mut Transaction<'static, Postgres>,
    s: &Snapshot,
) -> Result<()> {
    let id = s.game_id.context("Cannot archive a JSON game")?;
    let end = s.game.end.context("Cannot archive an ongoing game")?;
    let finished = s.finished.context("Missing completion time")?;
    let seed = s
        .seed
        .as_deref()
        .context("Cannot archive a game without a seed")?;
    let o = &s.game.options;
    let variant = o.variant()?;
    // A game that a termination ended records it as its last action, which `games` stores instead.
    let (actions, ending_seat) = match s.game.actions.split_last() {
        Some((RecordedAction::GameOver(over), actions)) => (actions, over.player_index),
        _ => (s.game.actions.as_slice(), None),
    };
    ensure!(
        (actions.len() < s.game.actions.len()) == hanabi_engine::ends_by_termination(end.condition),
        "A game has a game over action only when a termination ended it"
    );
    let ending_seat = ending_seat
        .map(|seat| i16::try_from(i32::from(seat)))
        .transpose()?;
    let tx = transaction;
    sqlx::query!("INSERT INTO games(id,name,num_players,variant_id,time_base,time_per_turn,seed,score,num_turns,end_condition,ending_seat,datetime_started,datetime_finished,has_bot,table_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)", id.get(), &s.name, i16::try_from(o.num_players)?, i32::try_from(variant.id)?, o.time_control.map(|t| i32::try_from(t.base_seconds.get())).transpose()?, o.time_control.map(|t| i32::try_from(t.per_turn_seconds.get())).transpose()?, seed, i16::try_from(s.game.score)?, i16::try_from(s.game.turn)?, end_condition_to_db(end.condition), ending_seat, s.started, finished, s.has_bot(), i32::try_from(s.table_id.get())?).execute(&mut **tx).await?;
    let mut users = vec![];
    let mut seats = vec![];
    for (seat, p) in s.players.iter().enumerate() {
        users.push(p.user()?.get());
        seats.push(i16::try_from(seat)?);
    }
    sqlx::query!(
        "INSERT INTO game_participants(game_id,user_id,seat)
         SELECT $1,p.user_id,p.seat
         FROM UNNEST($2::integer[],$3::smallint[]) AS p(user_id,seat)",
        id.get(),
        &users,
        &seats
    )
    .execute(&mut **tx)
    .await?;
    // A seat's notes are an object from card order to note. A seat without notes has no row.
    let (mut note_seats, mut notes) = (vec![], vec![]);
    for seat in 0..s.players.len() {
        let seat_notes = s.notes.get(seat).context("Missing participant notes")?;
        let object = seat_notes
            .iter()
            .enumerate()
            .filter(|(_, note)| !note.is_empty())
            .map(|(order, note)| (order.to_string(), serde_json::Value::from(note.as_str())))
            .collect::<serde_json::Map<_, _>>();
        if !object.is_empty() {
            note_seats.push(i16::try_from(seat)?);
            notes.push(serde_json::Value::Object(object));
        }
    }
    sqlx::query!(
        "INSERT INTO game_participant_notes(game_id,seat,notes)
         SELECT $1,n.seat,n.notes FROM UNNEST($2::smallint[],$3::jsonb[]) AS n(seat,notes)",
        id.get(),
        &note_seats,
        &notes
    )
    .execute(&mut **tx)
    .await?;
    if !actions.is_empty() {
        sqlx::query!(
            "INSERT INTO game_actions(game_id,actions) VALUES($1,$2)",
            id.get(),
            stored_actions(actions)?
        )
        .execute(&mut **tx)
        .await?;
    }
    let tag_users = s.tags.iter().map(|tag| tag.user.get()).collect::<Vec<_>>();
    let tags = s
        .tags
        .iter()
        .map(|tag| tag.tag.as_str())
        .collect::<Vec<_>>();
    sqlx::query!(
        "INSERT INTO game_tags(game_id,user_id,tag) SELECT $1,t.user_id,t.tag FROM UNNEST($2::integer[],$3::text[]) AS t(user_id,tag) ON CONFLICT DO NOTHING",
        id.get(),
        &tag_users,
        &tags as &[&str]
    )
    .execute(&mut **tx)
    .await?;
    count_game(
        tx,
        variant,
        i16::try_from(o.num_players)?,
        users,
        end.condition == EndCondition::Normal && !s.has_bot(),
    )
    .await?;
    Ok(())
}

/// Adds a game to its players' game counts. A game that ended normally without a bot also counts
/// in `users.num_normal_games` and in their counts on its variant and player count, so that pregame
/// statistics compare counts of the same games. It runs in the transaction that saves the game, so
/// each game is counted once. `stats::refresh` updates the best scores later, and
/// `database::delete_games` takes a game out of the counts.
pub(crate) async fn count_game(
    tx: &mut Transaction<'static, Postgres>,
    variant: &hanabi_engine::Variant,
    num_players: i16,
    mut users: Vec<i32>,
    normal: bool,
) -> Result<()> {
    if !normal {
        return Ok(());
    }
    let v = i32::try_from(variant.id)?;
    // Two games that save at once lock their players in the same order, as `stats::refresh` and
    // `database::delete_games` do: players by ID.
    users.sort_unstable();
    sqlx::query!(
        "UPDATE users SET num_normal_games=num_normal_games+1
         FROM (SELECT id FROM users WHERE id=ANY($1) ORDER BY id FOR UPDATE) AS locked
         WHERE users.id=locked.id",
        &users
    )
    .execute(&mut **tx)
    .await?;
    sqlx::query!(
        "INSERT INTO user_stats(user_id,variant_id,num_players,num_games)
         SELECT u.user_id,$2,$3,1 FROM UNNEST($1::integer[]) AS u(user_id) ORDER BY u.user_id
         ON CONFLICT(user_id,variant_id,num_players) DO UPDATE SET num_games=user_stats.num_games+1",
        &users,
        v,
        num_players
    )
    .execute(&mut **tx)
    .await?;
    Ok(())
}
