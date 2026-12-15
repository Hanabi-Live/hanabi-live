use crate::errors::CommandResult;
use crate::errors::OrReject;
use crate::{
    game::{Card, Game},
    model::{Player, Snapshot},
    stats::zero_stats,
};
use hanabi_engine::RecordedAction;
use hanabi_engine::{EndCondition, GameSetup, Interpretation};
use hanabi_protocol::TableId;
use hanabi_protocol::UserId;
use hanabi_protocol::{Clue, ClueTurn, ReplayGame};

/// The longest seed that a replay import can name, in bytes. A table's seed is prefixed with the
/// player count and variant ID, so this leaves room above `MAX_SEED_LENGTH`.
const MAX_IMPORTED_SEED_LENGTH: usize = 64;

pub struct Imported {
    pub game: Game,
    pub notes: Vec<Vec<String>>,
    pub warnings: Vec<String>,
    /// The seed that the import named, if any.
    pub custom_seed: Option<String>,
}

pub fn parse(input: &ReplayGame) -> CommandResult<Imported> {
    let seed = input
        .seed
        .as_ref()
        .map_or("", hanabi_protocol::Seed::as_str);
    ensure_or_reject!(
        seed.len() <= MAX_IMPORTED_SEED_LENGTH && crate::model::is_valid_seed(seed),
        "Invalid seed."
    );
    // The caller creates the variant of a recipe that no variant has yet.
    let variant = hanabi_engine::find_variant_by_recipe(&input.options.variant_recipe)
        .map_err(|error| crate::errors::CommandError::rejected(format!("{error:#}")))?
        .or_reject("The replay's variant does not exist.")?;
    let mut options = crate::model::engine_options(&input.options)?;
    let mut players = input.player_names.clone();
    if players.is_empty() {
        let pattern = regex!(crate::game::SEED_PATTERN);
        let count: usize = pattern
            .captures(seed)
            .or_reject("Provide players when the seed has no player count.")?[2]
            .parse()
            .or_reject("Invalid seed.")?;
        ensure_or_reject!(
            hanabi_protocol::is_player_count(count),
            "The seed's player count must be between {} and {}.",
            hanabi_protocol::MIN_PLAYERS,
            hanabi_protocol::MAX_PLAYERS
        );
        let names: [&str; hanabi_protocol::MAX_PLAYERS] =
            ["Alice", "Bob", "Cathy", "Donald", "Emily"];
        players = names[..count].iter().map(|n| (*n).into()).collect();
    }
    ensure_or_reject!(
        hanabi_protocol::is_player_count(players.len())
            && players.iter().all(|n| !n.is_empty()
                && n.len() <= crate::accounts::MAX_USERNAME_LENGTH
                && crate::accounts::clean_text(n) == **n
                && !n.contains(|c| crate::accounts::USERNAME_SPECIAL_CHARACTERS.contains(c))),
        "Invalid players."
    );
    // A saved game has each player once.
    ensure_or_reject!(
        players
            .iter()
            .enumerate()
            .all(|(i, name)| !players[..i].contains(name)),
        "Two players have the same name."
    );
    options.num_players = players.len();
    options.variant_id = variant.id;
    let mut deck: Vec<Card> = input
        .deck
        .iter()
        .map(|card| Card {
            suit_index: card.suit_index.index(),
            rank: card.rank.into(),
        })
        .collect();
    let seeded = if seed.is_empty() {
        None
    } else {
        Some(hanabi_engine::create_shuffled_deck(variant, seed))
    };
    if deck.is_empty()
        && let Some(seeded) = &seeded
    {
        deck.clone_from(seeded);
    }
    // Card orders after the deck stand for the play stacks, so a deck has as many cards as its
    // variant. `create_game` checks that each card belongs to the variant.
    let variant_deck_size = hanabi_engine::create_deck(variant).len();
    ensure_or_reject!(
        deck.len() == variant_deck_size,
        "The deck must have {variant_deck_size} cards, as the variant has."
    );
    ensure_or_reject!(
        seeded.as_ref().is_none_or(|d| *d == deck),
        "The deck does not match the seed."
    );
    // The moves of a hypothetical are not part of the game. The client shows them as a
    // hypothetical.
    let played = match input.hypothetical_start {
        Some(start) => {
            ensure_or_reject!(
                start.index() <= input.actions.len(),
                "The hypothetical must start at or before the last action."
            );
            start.index()
        }
        None => input.actions.len(),
    };
    let actions: Vec<RecordedAction> = input.actions[..played].to_vec();
    for (i, a) in actions.iter().enumerate() {
        ensure_or_reject!(
            match a {
                RecordedAction::Play(card) | RecordedAction::Discard(card) =>
                    card.order.index() < deck.len(),
                RecordedAction::Clue(ClueTurn {
                    receiver_index: target,
                    clue,
                }) =>
                    target.index() < players.len()
                        && match clue {
                            Clue::Color { color } => color.index() < variant.clue_colors.len(),
                            Clue::Rank { .. } => true,
                        },
                // A game that ends by a vote or for being idle does not name a player.
                RecordedAction::GameOver(end) =>
                    if matches!(
                        end.end_condition,
                        EndCondition::TerminatedByVote | EndCondition::IdleTimeout
                    ) {
                        end.player_index.is_none()
                    } else {
                        end.player_index.is_some_and(|p| p.index() < players.len())
                    },
            },
            "Invalid action at index: {i}"
        );
    }
    let size = deck.len() + variant.suits.len();
    let raw_notes = &input.notes;
    ensure_or_reject!(
        raw_notes.is_empty() || raw_notes.len() == players.len(),
        "Invalid note rows."
    );
    let mut notes = vec![vec![String::new(); size]; players.len()];
    for (i, row) in raw_notes.iter().enumerate() {
        ensure_or_reject!(row.len() <= size, "Too many notes.");
        for (j, text) in row.iter().enumerate() {
            ensure_or_reject!(
                text.chars().count() <= hanabi_protocol::MAX_IMPORTED_NOTE_LENGTH,
                "Note too long."
            );
            notes[i][j] = crate::accounts::clean_text(text);
        }
    }
    let (game, invalid) = Game::replay_valid(
        GameSetup {
            options,
            player_names: players,
            seed: (!seed.is_empty()).then(|| seed.into()),
            deck: Some(deck),
            interpretation: Interpretation::Recorded,
        },
        &actions,
    )?;
    let warnings = invalid
        .map(|(index, e)| {
            format!(
                "The action at index {index} was not valid. Skipping all subsequent actions. {e}"
            )
        })
        .into_iter()
        .collect();
    Ok(Imported {
        game,
        notes,
        warnings,
        custom_seed: (!seed.is_empty()).then(|| seed.into()),
    })
}
pub fn snapshot(imported: Imported, table_id: TableId, owner: UserId) -> Snapshot {
    let players = imported
        .game
        .players
        .iter()
        .map(|p| Player {
            // The players of an imported game need not be users.
            id: None,
            name: p.name.clone(),
            bot: false,
            stats: zero_stats(),
        })
        .collect();
    Snapshot {
        notes: imported.notes,
        ..Snapshot::new(
            table_id,
            None,
            owner,
            "JSON Replay".into(),
            players,
            imported.game,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn import(input: &Value) -> anyhow::Result<Imported> {
        Ok(parse(&hanabi_protocol::decode(input)?)?)
    }

    #[test]
    fn imports_accept_only_the_replay_format() {
        let imported = import(&json!({
            "seed": "p2v0s1",
            "actions": [{"type": "gameOver", "endCondition": "terminatedByVote"}],
            "notes": [["", "a"], []]
        }))
        .unwrap();
        assert_eq!(imported.game.players.len(), 2);
        assert_eq!(imported.notes[0][1], "a");
        for input in [
            json!({"seed":"p2v0s1","options":{"timeControl":{"baseSeconds":1.5,"perTurnSeconds":1}}}),
            json!({"seed":"p2v0s1","source":"another tool"}),
            // An export does not name its game, so neither does an import.
            json!({"seed":"p2v0s1","gameId":7}),
            json!({"seed":"p2v0s1","actions":[{"type":"gameOver","endCondition":"terminatedByVote","turn":1}]}),
            json!({"seed":"p2v0s1","options":{"tableName":"x"}}),
            json!({"seed":"p2v0s1","playerNames":null}),
            json!({"seed":"p2v0s1","options":{"speedrun":true}}),
            json!({"seed":"p2v0s1","notes":[[null,"a"],[]]}),
        ] {
            assert!(import(&input).is_err(), "{input}");
        }
    }

    // docs/features.md links to the example game as the format of an import.
    #[test]
    fn imports_accept_the_example_game() {
        let text = include_str!("../../../misc/example-game-with-comments.jsonc")
            .lines()
            .filter(|line| !line.trim_start().starts_with("//"))
            .collect::<Vec<_>>()
            .join("\n");
        let game: Value = serde_json::from_str(&text).unwrap();
        // The server creates the variant of an imported game before it reads the game.
        crate::accounts::test_support::test_variants::variant(
            game["options"]["variantRecipe"].as_str().unwrap(),
        );
        let imported = import(&game).unwrap();
        assert!(imported.warnings.is_empty(), "{:?}", imported.warnings);
    }

    #[test]
    fn imports_leave_out_the_moves_of_a_hypothetical() {
        // Each player plays their first card.
        let play = |order: usize| json!({"type": "play", "order": order});
        let actions = json!([play(0), play(5), play(1)]);
        let played = |start: usize| {
            import(&json!({"seed": "p2v0s1", "actions": actions, "hypotheticalStart": start}))
                .map(|imported| imported.game.state().turn)
        };
        let all = import(&json!({"seed": "p2v0s1", "actions": actions}))
            .unwrap()
            .game
            .state()
            .turn;
        assert_eq!(all, 3);
        assert_eq!(played(3).unwrap(), all);
        assert_eq!(played(1).unwrap(), 1);
        assert_eq!(played(0).unwrap(), 0);
        assert_eq!(
            played(4).err().unwrap().to_string(),
            "The hypothetical must start at or before the last action."
        );
    }

    #[test]
    fn imports_accept_a_game_that_ended_for_being_idle() {
        let game_over = |end: Value| import(&json!({"seed": "p2v0s1", "actions": [end]}));
        let imported =
            game_over(json!({"type": "gameOver", "endCondition": "idleTimeout"})).unwrap();
        assert!(imported.warnings.is_empty(), "{:?}", imported.warnings);
        let named = json!({"type": "gameOver", "endCondition": "idleTimeout", "playerIndex": 0});
        assert!(game_over(named).is_err());
    }

    #[test]
    fn imported_color_clues_name_one_of_the_variant_clue_colors() {
        let clue = |color: usize| {
            let action = json!({"type": "clue", "receiverIndex": 1, "clue": {"type": "color", "color": color}});
            import(&json!({"seed": "p2v0s1", "actions": [action]}))
        };
        let variant = hanabi_engine::get_variant(hanabi_protocol::DEFAULT_VARIANT_NAME).unwrap();
        let colors = variant.clue_colors.len();
        assert!(clue(colors - 1).is_ok());
        assert_eq!(
            clue(colors).err().unwrap().to_string(),
            "Invalid action at index: 0"
        );
    }

    #[test]
    fn imports_accept_the_longest_seed_a_table_makes() {
        // A variant ID is an INTEGER in the database.
        let suffix = "a".repeat(hanabi_protocol::MAX_SEED_LENGTH);
        let seed = format!("p{}v{}s{suffix}", hanabi_protocol::MAX_PLAYERS, i32::MAX);
        let imported = import(&json!({
            "seed": seed,
            "options": {"variantRecipe": hanabi_protocol::DEFAULT_VARIANT_RECIPE},
        }))
        .unwrap();
        assert_eq!(imported.custom_seed.as_deref(), Some(seed.as_str()));
    }

    #[test]
    fn malformed_import_elements_return_errors_instead_of_panicking() {
        for (field, value) in [
            ("deck", json!([5])),
            ("actions", json!([5])),
            ("notes", json!([[42], []])),
            ("seed", json!(42)),
            ("options", json!({"variantRecipe": 6})),
        ] {
            let mut input = json!({"seed":"p2v0s1"});
            input[field] = value;
            assert!(
                std::panic::catch_unwind(|| import(&input))
                    .expect("untrusted JSON must not panic")
                    .is_err(),
                "{field}"
            );
        }
    }

    #[test]
    fn a_seed_and_a_deck_must_agree() {
        let seed = "p2v0s1";
        let variant = hanabi_engine::get_variant(hanabi_protocol::DEFAULT_VARIANT_NAME).unwrap();
        let seeded = hanabi_engine::create_shuffled_deck(variant, seed);
        let mut other = seeded.clone();
        let different = (1..other.len()).find(|&i| other[i] != other[0]).unwrap();
        other.swap(0, different);
        // An empty seed stands for a game without one.
        let input = |seed: &str, deck: Option<&[Card]>| {
            let mut input = json!({"playerNames":["Alice","Bob"]});
            if !seed.is_empty() {
                input["seed"] = json!(seed);
            }
            if let Some(deck) = deck {
                input["deck"] = json!(deck);
            }
            input
        };
        let error = |input: Value| import(&input).err().unwrap().to_string();
        let identities = |input: Value| {
            import(&input)
                .unwrap()
                .game
                .deck
                .iter()
                .map(|c| (c.suit_index, c.rank))
                .collect::<Vec<_>>()
        };
        let expected = |deck: &[Card]| {
            deck.iter()
                .map(|c| (c.suit_index, c.rank))
                .collect::<Vec<_>>()
        };

        for deck in [None, Some(&[][..]), Some(&seeded[..])] {
            assert_eq!(identities(input(seed, deck)), expected(&seeded));
        }
        assert_eq!(identities(input("", Some(&other))), expected(&other));
        assert_eq!(
            error(input(seed, Some(&other))),
            "The deck does not match the seed."
        );
        // A deck has as many cards as the variant, but it can have other copies of them.
        let wrong_size = "The deck must have 50 cards, as the variant has.";
        for deck in [&seeded[..10], &seeded[..]] {
            let mut deck = deck.to_vec();
            if deck.len() == seeded.len() {
                deck.push(deck[0]);
            }
            assert_eq!(error(input("", Some(&deck))), wrong_size);
        }
        assert_eq!(error(input(seed, Some(&seeded[..10]))), wrong_size);
        let mut extra_copy = other.clone();
        let duplicated = extra_copy[0];
        let replaced = extra_copy.iter().position(|c| *c != duplicated).unwrap();
        extra_copy[replaced] = duplicated;
        assert_eq!(
            identities(input("", Some(&extra_copy))),
            expected(&extra_copy)
        );
        let mut start_card = other.clone();
        start_card[0].rank = hanabi_protocol::START_CARD_RANK;
        assert!(import(&input("", Some(&start_card))).is_err());
    }
}
