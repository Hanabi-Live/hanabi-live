//! The achievements that players unlock by winning games. The server works out each one from the
//! saved games, so a new achievement also counts the games from before it existed. The
//! `user_achievements` table keeps the unlocked ones, so that a profile can show how many players
//! have each one. The server writes a game's players' unlocks after it saves or deletes the game,
//! and writes everyone's again when it starts with changed rules, so that the change reaches the
//! table.
use crate::{
    model::Snapshot,
    store::{LockSpace, advisory_lock},
};
use anyhow::Result;
use hanabi_engine::EndCondition;
use hanabi_protocol::{
    Achievement, AchievementId, Count, DEFAULT_VARIANT_RECIPE, MIN_ACHIEVEMENT_PLAYERS, TextPart,
};
use sqlx::{PgConnection, PgPool};
use std::collections::HashMap;
use time::OffsetDateTime;

/// The wins that unlock most achievements.
const WINS: i64 = 10;

/// How long the startup sync may run. It reads every counting win of every player.
const SYNC_STATEMENT_TIMEOUT: std::time::Duration = std::time::Duration::from_mins(2);

/// The recipe of a variant that an achievement counts the wins in, such as "r-y-g-b-pi" for
/// "Pink".
type Recipe = &'static str;

/// The variant with this recipe: its ID and its max score. A variant that the server has not
/// created has no games.
fn find(recipe: &str) -> Result<Option<(i32, i16)>> {
    hanabi_engine::find_variant_by_recipe(recipe)?
        .map(|variant| {
            Ok((
                i32::try_from(variant.id)?,
                i16::try_from(variant.max_score)?,
            ))
        })
        .transpose()
}

/// The name of the variant with this recipe.
fn variant_name(recipe: &str) -> String {
    match hanabi_engine::find_variant_by_recipe(recipe) {
        Ok(Some(variant)) => variant.name.clone(),
        _ => hanabi_engine::recipe_name(recipe).unwrap_or_else(|_| recipe.to_owned()),
    }
}

/// A part of a description that clients show as normal text.
fn plain(text: impl Into<String>) -> TextPart {
    TextPart {
        text: text.into(),
        highlighted: false,
        done: false,
    }
}

/// A part of a description that clients show in bold, such as the name of a variant.
fn highlighted(text: impl Into<String>) -> TextPart {
    TextPart {
        text: text.into(),
        highlighted: true,
        done: false,
    }
}

/// A highlighted part that clients strike through, such as a suit that the player already won
/// with.
fn done(text: impl Into<String>) -> TextPart {
    TextPart {
        done: true,
        ..highlighted(text)
    }
}

/// The parts of a text, with each run of parts of the same kind joined into one part.
fn joined(parts: impl IntoIterator<Item = TextPart>) -> Vec<TextPart> {
    let mut text: Vec<TextPart> = Vec::new();
    for part in parts {
        match text.last_mut() {
            Some(last) if last.highlighted == part.highlighted && last.done == part.done => {
                last.text.push_str(&part.text);
            }
            _ => text.push(part),
        }
    }
    text
}

/// The games whose wins count toward an achievement.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Games {
    Variant(Recipe),
    /// The games of every curated variant with this many players.
    Players(u8),
}

impl Games {
    fn description(self) -> Vec<TextPart> {
        match self {
            Self::Variant(recipe) => vec![plain("games of "), highlighted(variant_name(recipe))],
            Self::Players(players) => vec![
                plain("games of curated variants with "),
                highlighted(format!("{players} players")),
            ],
        }
    }
}

/// What an achievement asks for.
pub(crate) enum Rule {
    /// A number of wins.
    Wins { games: Games, goal: i64 },
    /// A number of wins in a row in a variant, with the same number of players. Each player count
    /// has its own streak. Any other result in the games that could count, with that player count,
    /// breaks the streak. Games that cannot count, such as games with 2 players, do not.
    Streak { variant_recipe: Recipe, length: i64 },
    /// One win in the variant of each suit with a number of suits, such as each dark suit with 6
    /// suits.
    OneWinEach {
        /// What the suits are, such as "dark suit".
        kind: &'static str,
        /// The number of suits of each variant.
        suit_count: u8,
        /// Each suit's name and the recipe of its variant.
        suits: &'static [(&'static str, Recipe)],
    },
}

impl Rule {
    /// The games whose wins the rule counts. `OneWinEach` needs a win in each of them. A streak
    /// has its own query, so it has none.
    fn games(&self) -> Vec<Games> {
        match self {
            Self::Wins { games, .. } => vec![*games],
            Self::Streak { .. } => Vec::new(),
            Self::OneWinEach { suits, .. } => suits
                .iter()
                .map(|&(_, recipe)| Games::Variant(recipe))
                .collect(),
        }
    }

    /// The wins in each of the rule's games that the rule needs.
    const fn wins_per_variant(&self) -> i64 {
        match self {
            Self::Wins { goal, .. } | Self::Streak { length: goal, .. } => *goal,
            Self::OneWinEach { .. } => 1,
        }
    }

    /// What the rule asks for, in words, with each of the games in `won` marked as done.
    fn description(&self, won: impl Fn(Games) -> bool) -> Vec<TextPart> {
        match self {
            Self::Wins { games, goal } => joined(
                std::iter::once(plain(format!("Get the max score in {goal} ")))
                    .chain(games.description())
                    .chain([plain(".")]),
            ),
            Self::Streak {
                variant_recipe,
                length,
            } => vec![
                plain(format!("Get the max score in {length} games of ")),
                highlighted(variant_name(variant_recipe)),
                plain(" in a row, with the same number of players."),
            ],
            Self::OneWinEach {
                kind,
                suit_count,
                suits,
            } => joined(
                std::iter::once(plain(format!(
                    "Get the max score in a {suit_count}-suit game with each {kind}: "
                )))
                .chain(suits.iter().enumerate().flat_map(
                    |(index, &(suit, recipe))| {
                        let separator = (index > 0).then(|| highlighted(", "));
                        let name = if won(Games::Variant(recipe)) {
                            done(suit)
                        } else {
                            highlighted(suit)
                        };
                        separator.into_iter().chain([name])
                    },
                )),
            ),
        }
    }
}

pub(crate) struct Definition {
    pub id: AchievementId,
    pub name: &'static str,
    pub rule: Rule,
}

impl Definition {
    /// What the achievement asks for, in words.
    pub(crate) fn description(&self) -> Vec<TextPart> {
        self.rule.description(|_| false)
    }
}

/// An achievement that a player unlocked with the game that they just finished.
pub(crate) struct Unlocked {
    pub user: i32,
    pub achievement: &'static Definition,
}

/// An achievement for `WINS` wins in one variant.
const fn wins(id: AchievementId, name: &'static str, recipe: Recipe) -> Definition {
    Definition {
        id,
        name,
        rule: Rule::Wins {
            games: Games::Variant(recipe),
            goal: WINS,
        },
    }
}

/// An achievement for `WINS` wins with a number of players.
const fn players(id: AchievementId, name: &'static str, players: u8) -> Definition {
    Definition {
        id,
        name,
        rule: Rule::Wins {
            games: Games::Players(players),
            goal: WINS,
        },
    }
}

/// Every achievement, in the order that a profile shows them.
pub(crate) const ACHIEVEMENTS: &[Definition] = &[
    Definition {
        id: AchievementId::NoVariant10Wins,
        name: "I've Got the Hang of This",
        rule: Rule::Wins {
            games: Games::Variant(DEFAULT_VARIANT_RECIPE),
            goal: WINS,
        },
    },
    players(AchievementId::ThreePlayers10Wins, "Power Trio", 3),
    players(AchievementId::FourPlayers10Wins, "Four-Part Harmony", 4),
    players(AchievementId::FivePlayers10Wins, "High Five", 5),
    Definition {
        id: AchievementId::NoVariant5Streak,
        name: "On a Roll",
        rule: Rule::Streak {
            variant_recipe: DEFAULT_VARIANT_RECIPE,
            length: 5,
        },
    },
    Definition {
        id: AchievementId::NoVariant100Wins,
        name: "Core Mastery",
        rule: Rule::Wins {
            games: Games::Variant(DEFAULT_VARIANT_RECIPE),
            goal: 100,
        },
    },
    wins(AchievementId::Black10Wins, "Pitch Black", "r-y-g-b-p-bk"),
    wins(
        AchievementId::Rainbow10Wins,
        "Rainbow Wrangler",
        "r-y-g-b-ra",
    ),
    wins(AchievementId::Pink10Wins, "Tickled Pink", "r-y-g-b-pi"),
    wins(AchievementId::White10Wins, "Whiteout", "r-y-g-b-wh"),
    wins(AchievementId::Brown10Wins, "Brown Belt", "r-y-g-b-br"),
    wins(AchievementId::Omni10Wins, "Omnipotent", "r-y-g-b-om"),
    wins(AchievementId::Null10Wins, "Null and Void", "r-y-g-b-nu"),
    wins(
        AchievementId::MuddyRainbow10Wins,
        "Stuck in the Mud",
        "r-y-g-b-brra",
    ),
    wins(
        AchievementId::LightPink10Wins,
        "Light Touch",
        "r-y-g-b-whpi",
    ),
    wins(AchievementId::Prism10Wins, "Prismatic", "r-y-g-b-pr"),
    wins(AchievementId::Orange10Wins, "Citrus Twist", "r-y-g-b-or"),
    Definition {
        id: AchievementId::DarkSuitsWins,
        name: "Lights Out",
        rule: Rule::OneWinEach {
            kind: "special dark suit",
            suit_count: 6,
            suits: &[
                ("Dark Rainbow", "r-y-g-b-p-ra.dark"),
                ("Dark Pink", "r-y-g-b-p-pi.dark"),
                ("Gray", "r-y-g-b-p-wh.dark"),
                ("Dark Brown", "r-y-g-b-p-br.dark"),
                ("Dark Omni", "r-y-g-b-p-om.dark"),
                ("Dark Null", "r-y-g-b-p-nu.dark"),
                ("Cocoa Rainbow", "r-y-g-b-p-brra.dark"),
                ("Gray Pink", "r-y-g-b-p-whpi.dark"),
                ("Dark Prism", "r-y-g-b-p-pr.dark"),
                ("Dark Orange", "r-y-g-b-p-or.dark"),
            ],
        },
    },
    wins(
        AchievementId::RainbowOnes10Wins,
        "First Light",
        "r-y-g-b-p_1ra",
    ),
    wins(
        AchievementId::RainbowFives10Wins,
        "Rainbow's End",
        "r-y-g-b-p_5ra",
    ),
    wins(
        AchievementId::PinkOnes10Wins,
        "In the Pink",
        "r-y-g-b-p_1pi",
    ),
    wins(AchievementId::PinkFives10Wins, "Pink Slip", "r-y-g-b-p_5pi"),
    wins(
        AchievementId::WhiteOnes10Wins,
        "Blank Slate",
        "r-y-g-b-p_1wh",
    ),
    wins(
        AchievementId::WhiteFives10Wins,
        "White Knuckles",
        "r-y-g-b-p_5wh",
    ),
    wins(
        AchievementId::BrownOnes10Wins,
        "Brown Sugar",
        "r-y-g-b-p_1br",
    ),
    wins(AchievementId::BrownFives10Wins, "Brownout", "r-y-g-b-p_5br"),
    wins(AchievementId::OmniOnes10Wins, "Omnivore", "r-y-g-b-p_1om"),
    wins(
        AchievementId::OmniFives10Wins,
        "Omniscient",
        "r-y-g-b-p_5om",
    ),
    wins(
        AchievementId::NullOnes10Wins,
        "Null Hypothesis",
        "r-y-g-b-p_1nu",
    ),
    wins(AchievementId::NullFives10Wins, "Null Set", "r-y-g-b-p_5nu"),
    wins(
        AchievementId::MuddyRainbowOnes10Wins,
        "Mud Season",
        "r-y-g-b-p_1brra",
    ),
    wins(
        AchievementId::MuddyRainbowFives10Wins,
        "Mudslide",
        "r-y-g-b-p_5brra",
    ),
    wins(
        AchievementId::LightPinkOnes10Wins,
        "Rose-Tinted",
        "r-y-g-b-p_1whpi",
    ),
    wins(
        AchievementId::LightPinkFives10Wins,
        "Pretty in Pink",
        "r-y-g-b-p_5whpi",
    ),
    wins(
        AchievementId::DeceptiveOnes10Wins,
        "Smoke and Mirrors",
        "r-y-g-b-p_1de",
    ),
    wins(
        AchievementId::DeceptiveFives10Wins,
        "Sleight of Hand",
        "r-y-g-b-p_5de",
    ),
    wins(
        AchievementId::OrangeOnes10Wins,
        "Squeeze Play",
        "r-y-g-b-p_1or",
    ),
    wins(
        AchievementId::OrangeFives10Wins,
        "Fresh Squeezed",
        "r-y-g-b-p_5or",
    ),
    wins(
        AchievementId::Ambiguous10Wins,
        "Mixed Signals",
        "tomato-mahogany-emerald-olive-berry-navy",
    ),
    wins(
        AchievementId::VeryAmbiguous10Wins,
        "Seeing Double",
        "tomato-mahogany-carrot-berry-navy-sky",
    ),
    wins(
        AchievementId::ExtremelyAmbiguous10Wins,
        "Lost in the Fog",
        "berry-navy-sky-iceea-aquaea-oceanea",
    ),
    wins(
        AchievementId::DualColor5Suits10Wins,
        "Two-Tone",
        "peach-cardinal-lime-cyan-indigo",
    ),
    wins(
        AchievementId::DualColor6Suits10Wins,
        "Double Vision",
        "peach-gold-magenta-lime-jade-cyan",
    ),
    wins(
        AchievementId::AmbiguousDualColorMix10Wins,
        "Mix and Match",
        "peach-tangerine-magenta-violet-lime-jungle",
    ),
    wins(AchievementId::ReversedSuit10Wins, "Rewind", "r-y-g-b-p.rev"),
    wins(
        AchievementId::CriticalTwos10Wins,
        "Pair Bond",
        "r-y-g-b-p-t_2crit",
    ),
    wins(
        AchievementId::CriticalThrees10Wins,
        "Triple Threat",
        "r-y-g-b-p-t_3crit",
    ),
    wins(
        AchievementId::CriticalFours10Wins,
        "Four-Leaf Clover",
        "r-y-g-b-p-t_4crit",
    ),
    wins(
        AchievementId::ScarceOnes10Wins,
        "Rare Find",
        "r-y-g-b-p-t_1scarce",
    ),
    wins(
        AchievementId::CowAndPig10Wins,
        "Barnyard Banter",
        "r-y-g-b-p_cowpig",
    ),
    wins(AchievementId::Duck10Wins, "Sitting Duck", "r-y-g-b-p_duck"),
    wins(
        AchievementId::ColorBlind10Wins,
        "Shades of Gray",
        "r-y-g-b-p_cb",
    ),
    wins(
        AchievementId::NumberBlind10Wins,
        "Lost Count",
        "r-y-g-b-p_nb",
    ),
    wins(
        AchievementId::TotallyBlind10Wins,
        "Blindfolded",
        "r-y-g-b-p_cb_nb",
    ),
    wins(
        AchievementId::OddsAndEvens10Wins,
        "Against the Odds",
        "r-y-g-b-p_oe",
    ),
    wins(
        AchievementId::UpOrDown10Wins,
        "Ups and Downs",
        "r-y-g-b-p-t_updown",
    ),
    wins(
        AchievementId::ThrowItInAHole10Wins,
        "Hole in One",
        "r-y-g-b-p-t_hole",
    ),
    wins(AchievementId::Sudoku10Wins, "Gridlock", "r-y-g-b-p_sudoku"),
];

/// The streak lengths that the achievements ask for in each variant.
fn streaks() -> HashMap<Recipe, Vec<i64>> {
    let mut streaks: HashMap<Recipe, Vec<i64>> = HashMap::new();
    for achievement in ACHIEVEMENTS {
        if let Rule::Streak {
            variant_recipe,
            length,
        } = achievement.rule
        {
            streaks.entry(variant_recipe).or_default().push(length);
        }
    }
    streaks
}

/// The games that the achievements count, as the queries take them. Each `Games` is a row,
/// numbered from 1. The queries match a game to a row by its variant and max score, and by its
/// player count when the row has one (0 matches any count). A threshold asks for the time of a
/// row's nth win: the first one for every row, so that the query returns the row's count of wins,
/// and the one that reaches each goal.
struct QueryRows {
    games: Vec<Games>,
    variant_ids: Vec<i32>,
    max_scores: Vec<i16>,
    player_counts: Vec<i16>,
    rows: Vec<i64>,
    threshold_rows: Vec<i64>,
    thresholds: Vec<i64>,
}

impl QueryRows {
    fn new() -> Result<Self> {
        let mut rows = Self {
            games: Vec::new(),
            variant_ids: Vec::new(),
            max_scores: Vec::new(),
            player_counts: Vec::new(),
            rows: Vec::new(),
            threshold_rows: Vec::new(),
            thresholds: Vec::new(),
        };
        let mut wins: HashMap<i64, Vec<i64>> = HashMap::new();
        for achievement in ACHIEVEMENTS {
            for games in achievement.rule.games() {
                let row = match rows.row(games) {
                    Some(row) => row,
                    None => rows.add(games)?,
                };
                let needed = wins.entry(row).or_insert_with(|| vec![1]);
                needed.push(achievement.rule.wins_per_variant());
            }
        }
        for (row, mut needed) in wins {
            needed.sort_unstable();
            needed.dedup();
            for n in needed {
                rows.threshold_rows.push(row);
                rows.thresholds.push(n);
            }
        }
        Ok(rows)
    }

    /// Adds a row for `games`, and returns its number.
    fn add(&mut self, games: Games) -> Result<i64> {
        self.games.push(games);
        let row = i64::try_from(self.games.len())?;
        let (variants, players): (Vec<(i32, i16)>, i16) = match games {
            Games::Variant(recipe) => (find(recipe)?.into_iter().collect(), 0),
            Games::Players(players) => (
                crate::public_http::curated_variants()?
                    .iter()
                    .map(|v| Ok((i32::try_from(v.id)?, i16::try_from(v.max_score)?)))
                    .collect::<Result<_>>()?,
                i16::from(players),
            ),
        };
        for (variant_id, max_score) in variants {
            self.variant_ids.push(variant_id);
            self.max_scores.push(max_score);
            self.player_counts.push(players);
            self.rows.push(row);
        }
        Ok(row)
    }

    /// The row of `games`, numbered from 1.
    fn row(&self, games: Games) -> Option<i64> {
        let index = self.games.iter().position(|row| *row == games)?;
        i64::try_from(index + 1).ok()
    }
}

/// A player's wins in a variant: how many, and when each threshold was reached.
#[derive(Default)]
struct VariantWins {
    count: i64,
    times: HashMap<i64, OffsetDateTime>,
}

/// A player's best streak in a variant, and when they reached a length.
struct Streak {
    best: i64,
    reached: Option<OffsetDateTime>,
}

/// A player's results: their wins in each row, and their streaks by variant and length.
#[derive(Default)]
struct Record {
    wins: HashMap<i64, VariantWins>,
    streaks: HashMap<(Recipe, i64), Streak>,
}

/// Each player's record.
type Records = HashMap<i32, Record>;

/// A win is a game that reached the max score with at least `MIN_ACHIEVEMENT_PLAYERS` players, and
/// without a bot. Timed games count. The achievements name their variants, so a rule that makes
/// another variant, such as "One Extra Card", keeps a game from counting toward them.
pub(crate) fn counts(s: &Snapshot) -> bool {
    if s.has_bot() {
        return false;
    }
    let o = &s.game.options;
    let Ok(variant) = o.variant() else {
        return false;
    };
    s.game
        .end
        .is_some_and(|end| end.condition == EndCondition::Normal)
        && s.game.score == variant.max_score
        && o.num_players >= usize::from(MIN_ACHIEVEMENT_PLAYERS)
}

/// Each player's wins from the rows of a query: the player, the row, the row's count of wins, a
/// threshold, and when the player reached it.
fn collect(
    records: &mut Records,
    found: impl Iterator<Item = (i32, i64, i64, i64, OffsetDateTime)>,
) {
    for (user, row, count, n, time) in found {
        let variant = records
            .entry(user)
            .or_default()
            .wins
            .entry(row)
            .or_default();
        variant.count = count;
        variant.times.insert(n, time);
    }
}

/// The wins of every player. The query starts from the games that the achievements count, which is
/// faster than starting from each player's games.
async fn all_wins(
    connection: &mut PgConnection,
    rows: &QueryRows,
    records: &mut Records,
) -> Result<()> {
    let normal_end = crate::archive::end_condition_to_db(EndCondition::Normal);
    let found = sqlx::query!(
        "SELECT x.user_id AS \"user_id!\",x.row AS \"row!\",x.wins AS \"wins!\",x.n AS \"n!\",
           x.datetime_finished AS \"datetime_finished!\"
         FROM (
           SELECT p.user_id,v.row,g.datetime_finished,
             row_number() OVER (PARTITION BY p.user_id,v.row ORDER BY g.datetime_finished,g.id)
               AS n,
             count(*) OVER (PARTITION BY p.user_id,v.row) AS wins
           FROM unnest($1::integer[],$2::smallint[],$3::smallint[],$4::bigint[])
             AS v(variant_id,max_score,num_players,row)
           JOIN games g ON g.variant_id=v.variant_id AND g.score=v.max_score
             AND (v.num_players=0 OR v.num_players=g.num_players)
           JOIN game_participants p ON p.game_id=g.id
           WHERE g.end_condition=$5 AND g.num_players>=$6
           AND NOT g.has_bot
         ) x JOIN unnest($7::bigint[],$8::bigint[]) AS t(row,n) ON t.row=x.row AND t.n=x.n",
        &rows.variant_ids,
        &rows.max_scores,
        &rows.player_counts,
        &rows.rows,
        normal_end,
        i16::from(MIN_ACHIEVEMENT_PLAYERS),
        &rows.threshold_rows,
        &rows.thresholds,
    )
    .fetch_all(connection)
    .await?;
    collect(
        records,
        found
            .into_iter()
            .map(|row| (row.user_id, row.row, row.wins, row.n, row.datetime_finished)),
    );
    Ok(())
}

/// Adds a player's streak to their record.
fn add_streak(
    records: &mut Records,
    variant_recipe: Recipe,
    (user, length, best, reached): (i32, i64, i64, Option<OffsetDateTime>),
) {
    records
        .entry(user)
        .or_default()
        .streaks
        .insert((variant_recipe, length), Streak { best, reached });
}

/// The streaks in `variant_recipe` of every player, for each length in `lengths`. A game that could
/// count extends the streak of its variant and number of players when it is a win, and breaks it
/// otherwise. The query numbers each game, and each game among the wins or among the others; the
/// difference of the two numbers is the same for each game of a run. A player's best streak is the
/// longest at any player count, and they reach a length when the first of their streaks does.
/// `records_of` counts the same streaks from one player's games. The query starts from the
/// variant's games.
async fn all_streaks(
    connection: &mut PgConnection,
    variant_recipe: Recipe,
    lengths: &[i64],
    records: &mut Records,
) -> Result<()> {
    let Some((variant_id, max_score)) = find(variant_recipe)? else {
        return Ok(());
    };
    let normal_end = crate::archive::end_condition_to_db(EndCondition::Normal);
    let found = sqlx::query!(
        "WITH counted AS (
           SELECT p.user_id,g.num_players,g.id,g.datetime_finished,
             g.end_condition=$3 AND g.score=$2 AS win
           FROM games g JOIN game_participants p ON p.game_id=g.id
           WHERE g.variant_id=$1 AND g.num_players>=$4
           AND NOT g.has_bot
         ), islands AS (
           SELECT user_id,num_players,id,datetime_finished,win,
             row_number() OVER (PARTITION BY user_id,num_players ORDER BY datetime_finished,id)
             -row_number() OVER (PARTITION BY user_id,num_players,win
               ORDER BY datetime_finished,id) AS island
           FROM counted
         ), runs AS (
           SELECT user_id,datetime_finished,
             row_number() OVER (PARTITION BY user_id,num_players,island
               ORDER BY datetime_finished,id) AS length
           FROM islands WHERE win
         )
         SELECT r.user_id AS \"user_id!\",t.length AS \"length!\",max(r.length) AS \"best!\",
           min(r.datetime_finished) FILTER (WHERE r.length=t.length) AS reached
         FROM runs r CROSS JOIN unnest($5::bigint[]) AS t(length) GROUP BY r.user_id,t.length",
        variant_id,
        max_score,
        normal_end,
        i16::from(MIN_ACHIEVEMENT_PLAYERS),
        lengths,
    )
    .fetch_all(connection)
    .await?;
    for row in found {
        add_streak(
            records,
            variant_recipe,
            (row.user_id, row.length, row.best, row.reached),
        );
    }
    Ok(())
}

/// A game that a player was in, with what the achievements and the profile read from it.
pub(crate) struct PlayedGame {
    pub user_id: i32,
    pub variant_id: i32,
    pub num_players: i16,
    pub score: i16,
    pub ended_normally: bool,
    /// Whether a bot played in the game, which keeps it from counting.
    pub has_bot: bool,
    pub started: OffsetDateTime,
    pub finished: OffsetDateTime,
}

impl PlayedGame {
    /// Whether the game counts toward the achievements when it is a win. A game that could count
    /// and is not a win breaks a streak.
    fn could_count(&self) -> bool {
        !self.has_bot && self.num_players >= i16::from(MIN_ACHIEVEMENT_PLAYERS)
    }

    fn is_win(&self, max_score: i16) -> bool {
        self.ended_normally && self.score == max_score
    }
}

/// The games of the players in `users`, by player, in the order that they finished. A profile and
/// a refresh read each player's games once, and work out the rest from them, since each query
/// over a player's games takes about as long as reading them.
pub(crate) async fn played_games(
    connection: &mut PgConnection,
    users: &[i32],
) -> Result<Vec<PlayedGame>> {
    let normal_end = crate::archive::end_condition_to_db(EndCondition::Normal);
    Ok(sqlx::query_as!(
        PlayedGame,
        "SELECT p.user_id,g.variant_id,g.num_players,g.score,
           g.end_condition=$2 AS \"ended_normally!\",
           g.has_bot,
           g.datetime_started AS started,g.datetime_finished AS finished
         FROM game_participants p JOIN games g ON g.id=p.game_id
         WHERE p.user_id=ANY($1) ORDER BY p.user_id,g.datetime_finished,g.id",
        users,
        normal_end,
    )
    .fetch_all(connection)
    .await?)
}

/// The games of the players in `users` that `records_of` needs to give the same records as
/// `played_games`, in the same order: every game that could count in a streak variant, and every
/// other win that could count. A refresh reads them after each game, because a player can have
/// many more games than these.
async fn counted_games(
    connection: &mut PgConnection,
    rows: &QueryRows,
    users: &[i32],
) -> Result<Vec<PlayedGame>> {
    let normal_end = crate::archive::end_condition_to_db(EndCondition::Normal);
    let streak_variant_ids = streaks()
        .into_keys()
        .filter_map(|variant_recipe| find(variant_recipe).transpose())
        .map(|found| Ok(found?.0))
        .collect::<Result<Vec<_>>>()?;
    Ok(sqlx::query_as!(
        PlayedGame,
        "SELECT p.user_id,g.variant_id,g.num_players,g.score,
           g.end_condition=$2 AS \"ended_normally!\",FALSE AS \"has_bot!\",
           g.datetime_started AS started,g.datetime_finished AS finished
         FROM game_participants p JOIN games g ON g.id=p.game_id
         WHERE p.user_id=ANY($1) AND g.num_players>=$3
         AND NOT g.has_bot
         AND (g.variant_id=ANY($4) OR (g.end_condition=$2 AND (g.variant_id,g.score) IN
           (SELECT v.id,v.max_score FROM unnest($5::integer[],$6::smallint[]) AS v(id,max_score))))
         ORDER BY p.user_id,g.datetime_finished,g.id",
        users,
        normal_end,
        i16::from(MIN_ACHIEVEMENT_PLAYERS),
        &streak_variant_ids,
        &rows.variant_ids,
        &rows.max_scores,
    )
    .fetch_all(connection)
    .await?)
}

/// The max score of each curated variant, by ID. Only these variants have streaks.
fn max_scores() -> Result<HashMap<i32, i16>> {
    crate::public_http::curated_variants()?
        .into_iter()
        .map(|v| Ok((i32::try_from(v.id)?, i16::try_from(v.max_score)?)))
        .collect()
}

/// A win that extends a streak: its variant and number of players, the streak's length with it,
/// and when it finished.
struct StreakStep {
    variant_id: i32,
    num_players: i16,
    length: i64,
    finished: OffsetDateTime,
}

/// Each win of one player that could count, with the streak that it extends. `games` are the
/// player's games in the order that they finished. Each variant and number of players has its own
/// streak. A game that could count and is not a win breaks its streak. Only the variants in
/// `max_scores` have streaks, so the games in other variants are left out.
fn streak_steps(games: &[PlayedGame], max_scores: &HashMap<i32, i16>) -> Vec<StreakStep> {
    let mut streaks: HashMap<(i32, i16), i64> = HashMap::new();
    let mut steps = Vec::new();
    for game in games.iter().filter(|game| game.could_count()) {
        let Some(&max_score) = max_scores.get(&game.variant_id) else {
            continue;
        };
        let length = streaks
            .entry((game.variant_id, game.num_players))
            .or_default();
        if game.is_win(max_score) {
            *length += 1;
            steps.push(StreakStep {
                variant_id: game.variant_id,
                num_players: game.num_players,
                length: *length,
                finished: game.finished,
            });
        } else {
            *length = 0;
        }
    }
    steps
}

/// The records of the players whose games are in `games`, as `all_wins` and `all_streaks` find
/// them for every player. `games` are in the order that `played_games` returns them.
fn records_of(rows: &QueryRows, games: &[PlayedGame]) -> Result<Records> {
    // The rows that each variant's wins count toward, with the row's max score and player count.
    let mut rows_of: HashMap<i32, Vec<(i16, i16, i64)>> = HashMap::new();
    for (((&variant_id, &max_score), &players), &row) in rows
        .variant_ids
        .iter()
        .zip(&rows.max_scores)
        .zip(&rows.player_counts)
        .zip(&rows.rows)
    {
        rows_of
            .entry(variant_id)
            .or_default()
            .push((max_score, players, row));
    }
    let mut thresholds: HashMap<i64, Vec<i64>> = HashMap::new();
    for (&row, &n) in rows.threshold_rows.iter().zip(&rows.thresholds) {
        thresholds.entry(row).or_default().push(n);
    }
    let streak_variants = streaks()
        .into_iter()
        .filter_map(|(variant_recipe, lengths)| {
            find(variant_recipe)
                .map(|found| found.map(|(id, _)| (variant_recipe, id, lengths)))
                .transpose()
        })
        .collect::<Result<Vec<_>>>()?;
    let max_scores = max_scores()?;
    let mut records = Records::new();
    for player in games.chunk_by(|a, b| a.user_id == b.user_id) {
        let Some(first) = player.first() else {
            continue;
        };
        let mut record = Record::default();
        for game in player
            .iter()
            .filter(|game| game.could_count() && game.ended_normally)
        {
            for &(max_score, players, row) in rows_of.get(&game.variant_id).into_iter().flatten() {
                if game.score != max_score || (players != 0 && players != game.num_players) {
                    continue;
                }
                let wins = record.wins.entry(row).or_default();
                wins.count += 1;
                if thresholds
                    .get(&row)
                    .is_some_and(|needed| needed.contains(&wins.count))
                {
                    wins.times.insert(wins.count, game.finished);
                }
            }
        }
        let steps = streak_steps(player, &max_scores);
        for (variant_recipe, variant_id, lengths) in &streak_variants {
            let in_variant: Vec<_> = steps
                .iter()
                .filter(|step| step.variant_id == *variant_id)
                .collect();
            let Some(best) = in_variant.iter().map(|step| step.length).max() else {
                continue;
            };
            for &length in lengths {
                let reached = in_variant
                    .iter()
                    .find(|step| step.length == length)
                    .map(|step| step.finished);
                record
                    .streaks
                    .insert((*variant_recipe, length), Streak { best, reached });
            }
        }
        if !record.wins.is_empty() || !record.streaks.is_empty() {
            records.insert(first.user_id, record);
        }
    }
    Ok(records)
}

/// A player's longest streak in any curated variant, as the streak achievements count one: each
/// variant and number of players has its own streak. Of two streaks that are as long, it is the one
/// that ended first.
pub(crate) struct BestStreak {
    pub length: i64,
    pub variant_id: i32,
    pub num_players: i16,
}

/// The longest streak in one player's games, or `None` when they have no win that counts. `games`
/// are in the order that they finished. A streak reaches its final length at its last win, so the
/// first step that reaches the longest length ends the streak that ended first.
pub(crate) fn best_streak(games: &[PlayedGame]) -> Result<Option<BestStreak>> {
    let steps = streak_steps(games, &max_scores()?);
    let Some(longest) = steps.iter().map(|step| step.length).max() else {
        return Ok(None);
    };
    Ok(steps
        .iter()
        .find(|step| step.length == longest)
        .map(|step| BestStreak {
            length: step.length,
            variant_id: step.variant_id,
            num_players: step.num_players,
        }))
}

/// The records of every player.
async fn all_records(connection: &mut PgConnection, rows: &QueryRows) -> Result<Records> {
    let mut records = Records::new();
    all_wins(connection, rows, &mut records).await?;
    for (variant_recipe, lengths) in streaks() {
        all_streaks(connection, variant_recipe, &lengths, &mut records).await?;
    }
    Ok(records)
}

/// A player's progress toward an achievement.
struct Standing {
    progress: i64,
    goal: i64,
    unlocked: Option<OffsetDateTime>,
}

/// When the player first won one of `games`.
fn first_win(rows: &QueryRows, record: Option<&Record>, games: Games) -> Option<OffsetDateTime> {
    rows.row(games)
        .and_then(|row| record?.wins.get(&row))?
        .times
        .get(&1)
        .copied()
}

fn progress(achievement: &Definition, rows: &QueryRows, record: Option<&Record>) -> Standing {
    let of = |games: Games| {
        rows.row(games)
            .and_then(|row| record.and_then(|record| record.wins.get(&row)))
    };
    match achievement.rule {
        Rule::Streak {
            variant_recipe,
            length,
        } => {
            let streak = record.and_then(|record| record.streaks.get(&(variant_recipe, length)));
            Standing {
                progress: streak.map_or(0, |streak| streak.best.min(length)),
                goal: length,
                unlocked: streak.and_then(|streak| streak.reached),
            }
        }
        Rule::Wins { games, goal } => {
            let wins = of(games);
            Standing {
                progress: wins.map_or(0, |wins| wins.count.min(goal)),
                goal,
                unlocked: wins.and_then(|wins| wins.times.get(&goal).copied()),
            }
        }
        Rule::OneWinEach { .. } => {
            let games = achievement.rule.games();
            let firsts: Vec<_> = games
                .iter()
                .filter_map(|&games| first_win(rows, record, games))
                .collect();
            let goal = i64::try_from(games.len()).unwrap_or(i64::MAX);
            let progress = i64::try_from(firsts.len()).unwrap_or(i64::MAX);
            Standing {
                progress,
                goal,
                unlocked: (progress == goal)
                    .then(|| firsts.iter().max().copied())
                    .flatten(),
            }
        }
    }
}

/// The percentage of the players with an achievement who have each one, from 0 to 100, by
/// achievement ID.
async fn rarities(connection: &mut PgConnection) -> Result<HashMap<String, f64>> {
    let counts = sqlx::query!(
        "SELECT achievement,count(*) AS \"players!\",
           (SELECT count(DISTINCT user_id) FROM user_achievements) AS \"total!\"
         FROM user_achievements GROUP BY achievement"
    )
    .fetch_all(connection)
    .await?;
    #[expect(
        clippy::cast_precision_loss,
        reason = "player counts are far below 2^53"
    )]
    Ok(counts
        .into_iter()
        .map(|row| {
            let percentage = if row.total == 0 {
                0.0
            } else {
                row.players as f64 * 100.0 / row.total as f64
            };
            (row.achievement, percentage)
        })
        .collect())
}

/// A player's progress toward each achievement, from their games as `played_games` returns them,
/// and how many players have each one.
pub(crate) async fn achievements(
    connection: &mut PgConnection,
    user: i32,
    games: &[PlayedGame],
) -> Result<Vec<Achievement>> {
    let rows = QueryRows::new()?;
    let records = records_of(&rows, games)?;
    let rarities = rarities(connection).await?;
    ACHIEVEMENTS
        .iter()
        .map(|achievement| {
            let Standing {
                progress,
                goal,
                unlocked,
            } = progress(achievement, &rows, records.get(&user));
            // Until the player unlocks it, mark the games that they already won, so that they see
            // which ones are left.
            let description = if unlocked.is_some() {
                achievement.description()
            } else {
                achievement
                    .rule
                    .description(|games| first_win(&rows, records.get(&user), games).is_some())
            };
            Ok(Achievement {
                id: achievement.id,
                name: achievement.name.into(),
                description,
                progress: Count::try_from(progress)?,
                goal: Count::try_from(goal)?,
                date_unlocked: unlocked.map(Into::into),
                unlocked_percentage: rarities
                    .get(achievement.id.name())
                    .copied()
                    .unwrap_or_default(),
            })
        })
        .collect()
}

/// Replaces the unlocked achievements of the players in `users`, or of every player when `users` is
/// `None`. Returns each unlocked achievement.
async fn write(
    connection: &mut PgConnection,
    rows: &QueryRows,
    users: Option<&[i32]>,
    records: &Records,
) -> Result<Vec<Unlocked>> {
    let (mut ids, mut achievements, mut times) = (Vec::new(), Vec::new(), Vec::new());
    let mut unlocked = Vec::new();
    for (&user, record) in records {
        for achievement in ACHIEVEMENTS {
            if let Some(time) = progress(achievement, rows, Some(record)).unlocked {
                ids.push(user);
                achievements.push(achievement.id.name());
                times.push(time);
                unlocked.push(Unlocked { user, achievement });
            }
        }
    }
    match users {
        Some(users) => {
            sqlx::query!("DELETE FROM user_achievements WHERE user_id=ANY($1)", users)
                .execute(&mut *connection)
                .await?;
        }
        None => {
            sqlx::query!("DELETE FROM user_achievements")
                .execute(&mut *connection)
                .await?;
        }
    }
    sqlx::query!(
        "INSERT INTO user_achievements(user_id,achievement,datetime_unlocked)
         SELECT u.user_id,u.achievement,u.datetime_unlocked
         FROM unnest($1::integer[],$2::text[],$3::timestamptz[])
           AS u(user_id,achievement,datetime_unlocked)",
        &ids,
        &achievements as &[&str],
        &times,
    )
    .execute(connection)
    .await?;
    Ok(unlocked)
}

/// Writes the unlocked achievements of the players in `users`, after they finished a game, and
/// returns the ones that the game unlocked.
pub(crate) async fn refresh(pool: &PgPool, users: &[i32]) -> Result<Vec<Unlocked>> {
    let mut transaction = pool.begin().await?;
    // After a restart, a refresh can wait for the startup sync, which holds the lock for as long as
    // it runs. So the wait gets the time that the sync can take.
    sqlx::query_scalar!(
        "SELECT set_config('statement_timeout',$1,true)",
        SYNC_STATEMENT_TIMEOUT.as_millis().to_string()
    )
    .fetch_one(&mut *transaction)
    .await?;
    // The lock keeps a refresh and the startup sync from writing a player's unlocks from older
    // wins after the other one wrote newer ones.
    advisory_lock(&mut transaction, LockSpace::Achievements, 0).await?;
    let unlocked = rewrite(&mut transaction, users).await?;
    transaction.commit().await?;
    Ok(unlocked)
}

/// Writes the unlocked achievements of the players in `users` from their games, and returns the
/// ones that they did not have before. The caller holds the lock on the achievements.
pub(crate) async fn rewrite(connection: &mut PgConnection, users: &[i32]) -> Result<Vec<Unlocked>> {
    let rows = QueryRows::new()?;
    let before: std::collections::HashSet<(i32, String)> = sqlx::query!(
        "SELECT user_id,achievement FROM user_achievements WHERE user_id=ANY($1)",
        users
    )
    .fetch_all(&mut *connection)
    .await?
    .into_iter()
    .map(|row| (row.user_id, row.achievement))
    .collect();
    let games = counted_games(connection, &rows, users).await?;
    let records = records_of(&rows, &games)?;
    let unlocked = write(connection, &rows, Some(users), &records).await?;
    Ok(unlocked
        .into_iter()
        .filter(|u| !before.contains(&(u.user, u.achievement.id.name().to_owned())))
        .collect())
}

/// The variants in which a win would bring players in `users` closer to an achievement that they
/// do not have, by ID, with how many of the players it would. The achievements for wins with a
/// number of players are left out, because every curated variant counts toward them.
pub(crate) async fn needed_variants(pool: &PgPool, users: &[i32]) -> Result<HashMap<u32, usize>> {
    let rows = QueryRows::new()?;
    let mut connection = pool.acquire().await?;
    let games = counted_games(&mut connection, &rows, users).await?;
    let records = records_of(&rows, &games)?;
    let mut needed = HashMap::new();
    for &user in users {
        let record = records.get(&user);
        let mut recipes = std::collections::HashSet::new();
        for achievement in ACHIEVEMENTS {
            if progress(achievement, &rows, record).unlocked.is_some() {
                continue;
            }
            match achievement.rule {
                Rule::Wins {
                    games: Games::Variant(recipe),
                    ..
                }
                | Rule::Streak {
                    variant_recipe: recipe,
                    ..
                } => {
                    recipes.insert(recipe);
                }
                Rule::Wins {
                    games: Games::Players(_),
                    ..
                } => {}
                Rule::OneWinEach { suits, .. } => {
                    // Only the suits that the player has no win with yet.
                    for &(_, recipe) in suits {
                        let won = rows
                            .row(Games::Variant(recipe))
                            .and_then(|row| record?.wins.get(&row))
                            .is_some_and(|wins| wins.count > 0);
                        if !won {
                            recipes.insert(recipe);
                        }
                    }
                }
            }
        }
        for recipe in recipes {
            if let Some((id, _)) = find(recipe)? {
                *needed.entry(u32::try_from(id)?).or_insert(0) += 1;
            }
        }
    }
    Ok(needed)
}

/// The rules that the unlocked achievements follow: this file, which defines the achievements and
/// how they count, and the variants that they count the wins in.
fn rules_fingerprint(rows: &QueryRows) -> Result<String> {
    use sha2::{Digest, Sha256};
    let mut streak_variants = streaks()
        .into_keys()
        .map(find)
        .collect::<Result<Vec<_>>>()?;
    streak_variants.sort_unstable();
    let rules = format!(
        "{}{:?}{:?}{streak_variants:?}{MIN_ACHIEVEMENT_PLAYERS}",
        include_str!("achievements.rs"),
        rows.variant_ids,
        rows.max_scores,
    );
    Ok(hex::encode(Sha256::digest(rules)))
}

/// Writes the unlocked achievements of every player again when the rules changed since the last
/// time, so that the table follows the current rules.
pub(crate) async fn sync(pool: &PgPool) -> Result<()> {
    let started = std::time::Instant::now();
    let rows = QueryRows::new()?;
    let fingerprint = rules_fingerprint(&rows)?;
    let mut transaction = pool.begin().await?;
    sqlx::query_scalar!(
        "SELECT set_config('statement_timeout',$1,true)",
        SYNC_STATEMENT_TIMEOUT.as_millis().to_string()
    )
    .fetch_one(&mut *transaction)
    .await?;
    advisory_lock(&mut transaction, LockSpace::Achievements, 0).await?;
    let current = sqlx::query_scalar!(
        "SELECT EXISTS(SELECT 1 FROM achievement_rules WHERE fingerprint=$1) AS \"current!\"",
        fingerprint
    )
    .fetch_one(&mut *transaction)
    .await?;
    if current {
        return Ok(());
    }
    let records = all_records(&mut transaction, &rows).await?;
    write(&mut transaction, &rows, None, &records).await?;
    sqlx::query!("DELETE FROM achievement_rules")
        .execute(&mut *transaction)
        .await?;
    sqlx::query!(
        "INSERT INTO achievement_rules(fingerprint) VALUES($1)",
        fingerprint
    )
    .execute(&mut *transaction)
    .await?;
    transaction.commit().await?;
    tracing::info!(
        "Wrote the achievements of {} {} in {:?}.",
        records.len(),
        if records.len() == 1 {
            "player"
        } else {
            "players"
        },
        started.elapsed()
    );
    Ok(())
}

#[cfg(test)]
/// Checks that each player's games give the same progress as the queries over every player,
/// which the startup sync uses.
pub(crate) async fn assert_both_ways_agree(connection: &mut PgConnection) {
    let rows = QueryRows::new().unwrap();
    let users: Vec<i32> = sqlx::query_scalar!("SELECT id FROM users ORDER BY id")
        .fetch_all(&mut *connection)
        .await
        .unwrap();
    let all = all_records(connection, &rows).await.unwrap();
    let games = played_games(connection, &users).await.unwrap();
    let each = records_of(&rows, &games).unwrap();
    // A refresh reads only the games that can change the records.
    let counted = counted_games(connection, &rows, &users).await.unwrap();
    let refreshed = records_of(&rows, &counted).unwrap();
    let standings = |records: &Records| {
        users
            .iter()
            .flat_map(|user| {
                ACHIEVEMENTS.iter().map(|achievement| {
                    let standing = progress(achievement, &rows, records.get(user));
                    (*user, achievement.id, standing.progress, standing.unlocked)
                })
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(standings(&all), standings(&each));
    assert_eq!(standings(&all), standings(&refreshed));
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every curated variant has an achievement that counts its wins, such as one for 10 wins in
    /// it, or "Lights Out" for a dark suit.
    #[test]
    fn each_curated_variant_has_an_achievement() {
        let missing: Vec<&str> = crate::public_http::curated_variant_groups()
            .iter()
            .flat_map(|group| &group.recipes)
            .map(String::as_str)
            .filter(|recipe| {
                !ACHIEVEMENTS
                    .iter()
                    .any(|achievement| achievement.rule.games().contains(&Games::Variant(recipe)))
            })
            .collect();
        assert!(
            missing.is_empty(),
            "Curated variants without an achievement: {missing:?}"
        );
    }

    #[test]
    fn the_variant_of_a_description_is_highlighted() {
        let no_variant = ACHIEVEMENTS
            .iter()
            .find(|achievement| matches!(achievement.id, AchievementId::NoVariant10Wins))
            .unwrap();
        assert_eq!(
            no_variant.description(),
            [
                plain("Get the max score in 10 games of "),
                highlighted("No Variant"),
                plain("."),
            ]
        );
    }

    #[test]
    fn the_won_suits_of_a_description_are_done() {
        let lights_out = ACHIEVEMENTS
            .iter()
            .find(|achievement| matches!(achievement.id, AchievementId::DarkSuitsWins))
            .unwrap();
        let won = [
            Games::Variant("r-y-g-b-p-pi.dark"),
            Games::Variant("r-y-g-b-p-wh.dark"),
            Games::Variant("r-y-g-b-p-or.dark"),
        ];
        assert_eq!(
            lights_out.rule.description(|games| won.contains(&games)),
            [
                plain("Get the max score in a 6-suit game with each special dark suit: "),
                highlighted("Dark Rainbow, "),
                done("Dark Pink"),
                highlighted(", "),
                done("Gray"),
                highlighted(
                    ", Dark Brown, Dark Omni, Dark Null, Cocoa Rainbow, Gray Pink, Dark Prism, "
                ),
                done("Dark Orange"),
            ]
        );
    }

    /// A player's progress toward each achievement, as their profile shows it.
    async fn achievements_of(connection: &mut PgConnection, user: i32) -> Result<Vec<Achievement>> {
        let games = played_games(connection, &[user]).await?;
        achievements(connection, user, &games).await
    }

    /// Saves `games` wins in No Variant with 3 players, from game `first`, on consecutive days,
    /// with `users` as the players.
    async fn win(pool: &PgPool, first: i32, games: i32, users: &[i32]) {
        #[expect(
            clippy::disallowed_methods,
            reason = "test SQL that sets up database state directly"
        )]
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "INSERT INTO games(id,name,num_players,variant_id,time_base,time_per_turn,
              seed,
              score,num_turns,end_condition,datetime_started,datetime_finished)
            SELECT id,'test',3,0,NULL,NULL,'s'||id,25,10,1,
              '2026-01-01T00:00:00Z'::timestamptz+make_interval(days=>id),
              '2026-01-01T01:00:00Z'::timestamptz+make_interval(days=>id)
            FROM generate_series({first},{last}) id;
            INSERT INTO game_participants(game_id,user_id,seat)
            SELECT g.id,u.id,u.seat-1 FROM generate_series({first},{last}) g(id)
            CROSS JOIN unnest(ARRAY[{users}]::integer[]) WITH ORDINALITY u(id,seat);",
            last = first + games - 1,
            users = users
                .iter()
                .map(ToString::to_string)
                .collect::<Vec<_>>()
                .join(","),
        )))
        .execute(pool)
        .await
        .unwrap();
    }

    /// Each unlocked achievement, as the table stores it, without the streak, which every player of
    /// `win` unlocks.
    async fn unlocked(pool: &PgPool) -> Vec<(i32, String)> {
        sqlx::query!(
            "SELECT user_id,achievement FROM user_achievements WHERE achievement<>$1
             ORDER BY user_id,achievement",
            AchievementId::NoVariant5Streak.name()
        )
        .fetch_all(pool)
        .await
        .unwrap()
        .into_iter()
        .map(|row| (row.user_id, row.achievement))
        .collect()
    }

    #[tokio::test]
    async fn the_table_follows_the_wins_and_gives_the_rarity() {
        let Some(db) = crate::accounts::test_support::TestDb::create().await else {
            return;
        };
        let pool = &db.pool;
        // Carol has an unlock that no win supports, as after a rule changes.
        #[expect(
            clippy::disallowed_methods,
            reason = "test SQL that sets up database state directly"
        )]
        sqlx::raw_sql(
            "INSERT INTO users(id,username,normalized_username,lookalike_key,password_hash,last_ip) VALUES
              (1,'Alice','alice','alice','test','127.0.0.1'),(2,'Bob','bob','bob','test','127.0.0.1'),
              (3,'Carol','carol','carol','test','127.0.0.1'),(4,'Dave','dave','dave','test','127.0.0.1'),
              (5,'Erin','erin','erin','test','127.0.0.1'),(6,'Frank','frank','frank','test','127.0.0.1'),
              (7,'Gina','gina','gina','test','127.0.0.1');
            INSERT INTO user_achievements(user_id,achievement,datetime_unlocked)
              VALUES(3,'prism10Wins','2026-01-01T00:00:00Z');",
        )
        .execute(pool)
        .await
        .unwrap();
        // Alice wins 10 games. The others play 5 of them each.
        win(pool, 1, 5, &[1, 2, 4]).await;
        win(pool, 6, 5, &[1, 5, 6]).await;
        sync(pool).await.unwrap();
        // Alice's wins have 3 players, so she also has the achievement for 3 players.
        let first = AchievementId::NoVariant10Wins.name().to_owned();
        let three = AchievementId::ThreePlayers10Wins.name().to_owned();
        assert_eq!(
            unlocked(pool).await,
            [(1, first.clone()), (1, three.clone())]
        );
        let mut connection = pool.acquire().await.unwrap();
        let of = |achievements: &[Achievement], id: AchievementId| {
            achievements
                .iter()
                .find(|achievement| achievement.id == id)
                .unwrap()
                .clone()
        };
        let alice = achievements_of(&mut connection, 1).await.unwrap();
        let alice_first = of(&alice, AchievementId::NoVariant10Wins);
        assert_eq!(
            alice_first.date_unlocked.as_ref().unwrap().as_str(),
            "2026-01-11T01:00:00.000Z"
        );
        // Alice, Bob, Dave, Erin, and Frank each have the streak, and only Alice has 10 wins.
        assert!((alice_first.unlocked_percentage - 100.0 / 5.0).abs() < 1e-9);
        assert!(
            of(&alice, AchievementId::NoVariant100Wins)
                .unlocked_percentage
                .abs()
                < f64::EPSILON
        );
        // Bob wins 5 more games with Alice. After the games, both of them have the achievement,
        // and Alice has 15 wins.
        win(pool, 11, 5, &[2, 1, 7]).await;
        let new: Vec<_> = refresh(pool, &[2, 1, 7])
            .await
            .unwrap()
            .into_iter()
            .map(|u| (u.user, u.achievement.id))
            .collect();
        // Only Bob's and Gina's unlocks are new. Alice had hers before the games.
        assert!(new.contains(&(2, AchievementId::NoVariant10Wins)));
        assert!(new.contains(&(7, AchievementId::NoVariant5Streak)));
        assert!(new.iter().all(|(user, _)| *user != 1));
        assert_eq!(
            unlocked(pool).await,
            [
                (1, first.clone()),
                (1, three.clone()),
                (2, first),
                (2, three)
            ]
        );
        let bob = achievements_of(&mut connection, 2).await.unwrap();
        let bob_first = of(&bob, AchievementId::NoVariant10Wins);
        assert_eq!(bob_first.progress.get(), WINS);
        assert_eq!(
            of(&bob, AchievementId::NoVariant100Wins).progress.get(),
            WINS
        );
        // Gina now has the streak too, and Bob has 10 wins.
        assert!((bob_first.unlocked_percentage - 100.0 * 2.0 / 6.0).abs() < 1e-9);
        assert_both_ways_agree(&mut connection).await;
        drop(connection);
        db.close().await;
    }

    #[tokio::test]
    async fn a_streak_needs_wins_in_a_row() {
        let Some(db) = crate::accounts::test_support::TestDb::create().await else {
            return;
        };
        let pool = &db.pool;
        // Alice wins games 1 and 2, loses game 3, and then wins games 4, 5, and 8 to 10, all with 3
        // players. Game 6 has 4 players, so its loss breaks only the streak with 4 players. Game 7
        // has "One Extra Card", which makes it another variant, so its loss does not count. The
        // fifth win in a row is game 10.
        #[expect(
            clippy::disallowed_methods,
            reason = "test SQL that sets up database state directly"
        )]
        sqlx::raw_sql(
            "INSERT INTO users(id,username,normalized_username,lookalike_key,password_hash,last_ip)
              VALUES(1,'Alice','alice','alice','test','127.0.0.1');
            INSERT INTO variants(id,recipe) VALUES(9000,'r-y-g-b-p_extracard');
            INSERT INTO games(id,name,num_players,variant_id,time_base,time_per_turn,seed,
              score,num_turns,end_condition,datetime_started,datetime_finished)
            SELECT id,'test',CASE WHEN id=6 THEN 4 ELSE 3 END,CASE WHEN id=7 THEN 9000 ELSE 0 END,
              NULL,NULL,'s'||id,CASE WHEN id IN (3,6,7) THEN 20 ELSE 25 END,
              10,1,'2026-01-01T00:00:00Z'::timestamptz+make_interval(days=>id),
              '2026-01-01T01:00:00Z'::timestamptz+make_interval(days=>id)
            FROM generate_series(1,10) id;
            INSERT INTO game_participants(game_id,user_id,seat)
            SELECT id,1,0 FROM generate_series(1,10) id;",
        )
        .execute(pool)
        .await
        .unwrap();
        let streak = |achievements: &[Achievement]| {
            achievements
                .iter()
                .find(|achievement| achievement.id == AchievementId::NoVariant5Streak)
                .unwrap()
                .clone()
        };
        let mut connection = pool.acquire().await.unwrap();
        let achievement = streak(&achievements_of(&mut connection, 1).await.unwrap());
        assert_eq!(achievement.progress.get(), 5);
        assert_eq!(
            achievement.date_unlocked.unwrap().as_str(),
            "2026-01-11T01:00:00.000Z"
        );
        // A win with a bot in game 4 does not count, so the streak after the loss in game 3 has
        // only 4 wins.
        sqlx::query!("UPDATE games SET has_bot=TRUE WHERE id=4")
            .execute(pool)
            .await
            .unwrap();
        let achievement = streak(&achievements_of(&mut connection, 1).await.unwrap());
        assert_eq!(achievement.progress.get(), 4);
        assert!(achievement.date_unlocked.is_none());
        sqlx::query!("UPDATE games SET has_bot=FALSE WHERE id=4")
            .execute(pool)
            .await
            .unwrap();
        // A loss in game 8 would have left a best streak of 2.
        sqlx::query!("UPDATE games SET score=20 WHERE id=8")
            .execute(pool)
            .await
            .unwrap();
        let achievement = streak(&achievements_of(&mut connection, 1).await.unwrap());
        assert_eq!(achievement.progress.get(), 2);
        assert!(achievement.date_unlocked.is_none());
        // A win with 5 players in game 5 would not add to the streak with 3 players either.
        #[expect(
            clippy::disallowed_methods,
            reason = "test SQL that sets up database state directly"
        )]
        sqlx::raw_sql(
            "UPDATE games SET score=25 WHERE id=8;
            UPDATE games SET num_players=5 WHERE id=5;",
        )
        .execute(pool)
        .await
        .unwrap();
        let achievement = streak(&achievements_of(&mut connection, 1).await.unwrap());
        assert_eq!(achievement.progress.get(), 4);
        assert!(achievement.date_unlocked.is_none());
        // A refresh leaves out a game with 2 players, and a loss in a variant without a streak, but
        // it keeps a win in that variant.
        let rows = QueryRows::new().unwrap();
        let (variant, max_score) = rows
            .variant_ids
            .iter()
            .zip(&rows.max_scores)
            .find(|(variant, _)| **variant != 0)
            .unwrap();
        #[expect(
            clippy::disallowed_methods,
            reason = "test SQL that sets up database state directly"
        )]
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "INSERT INTO games(id,name,num_players,variant_id,time_base,time_per_turn,
              seed,
              score,num_turns,end_condition,datetime_started,datetime_finished)
            VALUES(11,'test',2,0,NULL,NULL,'s11',
              20,10,1,'2026-01-12T00:00:00Z','2026-01-12T01:00:00Z'),
            (12,'test',3,{variant},NULL,NULL,'s12',{max_score},10,1,'2026-01-13T00:00:00Z','2026-01-13T01:00:00Z'),
            (13,'test',3,{variant},NULL,NULL,'s13',0,10,2,'2026-01-14T00:00:00Z','2026-01-14T01:00:00Z');
            INSERT INTO game_participants(game_id,user_id,seat)
            SELECT id,1,0 FROM generate_series(11,13) id;"
        )))
        .execute(pool)
        .await
        .unwrap();
        let counted = counted_games(&mut connection, &rows, &[1]).await.unwrap();
        assert_eq!(
            counted
                .iter()
                .filter(|game| game.variant_id == *variant)
                .count(),
            1
        );
        assert!(counted.iter().all(|game| game.num_players >= 3));
        assert_both_ways_agree(&mut connection).await;
        drop(connection);
        db.close().await;
    }

    #[test]
    fn only_a_curated_variant_has_streaks() {
        crate::accounts::test_support::test_variants::test_variants();
        let game = |recipe: &str, day: i64| {
            let variant = crate::accounts::test_support::test_variants::variant(recipe);
            let finished = OffsetDateTime::UNIX_EPOCH + time::Duration::days(day);
            PlayedGame {
                user_id: 1,
                variant_id: i32::try_from(variant.id).unwrap(),
                num_players: 3,
                score: i16::try_from(variant.max_score).unwrap(),
                ended_normally: true,
                has_bot: false,
                started: finished,
                finished,
            }
        };
        // "r-y-g-b" is a test variant, not a curated one, so its three wins are not a streak.
        let games = [
            game("r-y-g-b", 1),
            game("r-y-g-b", 2),
            game("r-y-g-b", 3),
            game("r-y-g-b-p", 4),
        ];
        let streak = best_streak(&games).unwrap().unwrap();
        assert_eq!(streak.length, 1);
        assert_eq!(
            streak.variant_id,
            i32::try_from(hanabi_protocol::DEFAULT_VARIANT_ID.get()).unwrap()
        );
    }

    #[tokio::test]
    async fn the_startup_sync_runs_only_after_the_rules_change() {
        let Some(db) = crate::accounts::test_support::TestDb::create().await else {
            return;
        };
        let pool = &db.pool;
        let alice = db.user("Alice").await;
        let set_fingerprint = |fingerprint: &'static str| async move {
            sqlx::query!("UPDATE achievement_rules SET fingerprint=$1", fingerprint)
                .execute(pool)
                .await
                .unwrap();
        };
        sync(pool).await.unwrap();
        // An unlock that no win supports, as after a rule changes.
        sqlx::query!(
            "INSERT INTO user_achievements(user_id,achievement,datetime_unlocked)
             VALUES($1,'prism10Wins','2026-01-01T00:00:00Z')",
            alice
        )
        .execute(pool)
        .await
        .unwrap();
        let prism = vec![(alice, "prism10Wins".to_owned())];
        // The rules did not change, so the sync does not read the games again.
        sync(pool).await.unwrap();
        assert_eq!(unlocked(pool).await, prism);
        set_fingerprint("older rules").await;
        sync(pool).await.unwrap();
        assert_eq!(unlocked(pool).await, []);
        db.close().await;
    }

    #[tokio::test]
    async fn a_deleted_game_leaves_the_achievements_of_its_players() {
        let Some(db) = crate::accounts::test_support::TestDb::create().await else {
            return;
        };
        let pool = &db.pool;
        let (alice, bob, carol) = (
            db.user("Alice").await,
            db.user("Bob").await,
            db.user("Carol").await,
        );
        win(pool, 1, 10, &[alice, bob, carol]).await;
        refresh(pool, &[alice, bob, carol]).await.unwrap();
        let ten = AchievementId::NoVariant10Wins.name().to_owned();
        let three = AchievementId::ThreePlayers10Wins.name().to_owned();
        let all = |user: i32| [(user, ten.clone()), (user, three.clone())];
        assert_eq!(
            unlocked(pool).await,
            [all(alice), all(bob), all(carol)].concat()
        );
        let mut transaction = pool.begin().await.unwrap();
        crate::database::delete_games(&mut transaction, &[1])
            .await
            .unwrap();
        transaction.commit().await.unwrap();
        assert_eq!(unlocked(pool).await, []);
        db.close().await;
    }
}
