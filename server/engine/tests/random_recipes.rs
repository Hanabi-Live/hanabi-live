//! Plays games on random recipes, most of which no catalog variant has, and checks that the engine
//! keeps its rules on each turn.

use hanabi_engine::*;
use hanabi_protocol::{
    EndCondition, MAX_CLUES, MAX_RANK, MAX_SUITS, MIN_PLAYERS, MIN_RANK, RecipeFlag,
};

#[path = "support/helpers.rs"]
mod helpers;

use helpers::{Random, action};

/// The recipes that the test tries. Many of them are invalid; the test plays the others.
const RECIPES: usize = 3000;
/// The ID of the first variant that the test adds, above the catalog's IDs.
const FIRST_RANDOM_ID: u32 = 10_000;
/// More turns than any game can last, since each turn plays, discards, or gives a clue.
const MAX_TURNS: i32 = 1000;

/// The parts that recipes use: the suit IDs, and the codes of the special ranks.
struct Parts {
    suits: Vec<String>,
    special_ranks: Vec<String>,
}

fn parts() -> Parts {
    let suits: Vec<serde_json::Value> =
        serde_json::from_str(include_str!("../../../packages/game/src/json/suits.json"))
            .expect("suits.json is JSON");
    let suits: Vec<String> = suits
        .iter()
        .flat_map(|suit| {
            let id = suit["id"].as_str().expect("each suit has an ID");
            // A suit with a dark version also gives the ID of that version, such as `ra.dark`.
            let dark = suit.get("dark").map(|_| format!("{id}.dark"));
            std::iter::once(id.to_owned()).chain(dark)
        })
        .collect();
    Parts {
        suits,
        special_ranks: special_rank_codes(),
    }
}

fn random_recipe(random: &mut Random, parts: &Parts) -> String {
    let mut ids = parts.suits.clone();
    let mut tokens = Vec::new();
    let mut suits = Vec::new();
    for _ in 0..=random.below(MAX_SUITS) {
        // Dark suits have IDs of their own, such as `ra.dark`.
        let mut suit = ids.remove(random.below(ids.len()));
        if random.chance(15) {
            suit += ".rev";
        }
        suits.push(suit);
    }
    tokens.push(suits.join("-"));
    let ranks: Vec<i32> = (MIN_RANK..=MAX_RANK).collect();
    let rank = |random: &mut Random| *random.pick(&ranks).expect("a rank");
    // Most recipes with a special rank have one, and some have two.
    let mut special_ranks = Vec::new();
    if random.chance(30) {
        special_ranks.push(rank(random));
        if random.chance(30) {
            special_ranks.push(rank(random));
        }
    }
    special_ranks.sort_unstable();
    special_ranks.dedup();
    for special_rank in special_ranks {
        tokens.push(format!(
            "{special_rank}{}",
            random.pick(&parts.special_ranks).expect("a special rank")
        ));
    }
    if random.chance(15) {
        tokens.push(format!("{}crit", rank(random)));
    }
    if random.chance(10) {
        tokens.push(format!("{}abundant", rank(random)));
    }
    if random.chance(10) {
        tokens.push(format!("{MIN_RANK}scarce"));
    }
    for flag in RecipeFlag::ALL {
        if random.chance(12) {
            tokens.push(flag.name().to_owned());
        }
    }
    tokens.join("_")
}

/// Checks the rules that hold after every turn.
fn check(state: &EngineState, variant: &Variant, max_score_before: i32, recipe: &str) {
    // A game that ends any way but the normal one scores zero.
    let played = match state.end {
        Some(end) if end.condition != EndCondition::Normal => 0,
        _ => state.deck.iter().filter(|card| card.played).count(),
    };
    assert_eq!(
        usize::try_from(state.score).expect("scores are not negative"),
        played,
        "{recipe}"
    );
    assert!(state.score <= state.max_score, "{recipe}");
    assert!(state.max_score <= max_score_before, "{recipe}");
    assert!(
        (0..=MAX_CLUES * clue_cost_for(variant)).contains(&state.clue_tokens),
        "{recipe}"
    );
    let in_hands: usize = state.players.iter().map(|player| player.hand.len()).sum();
    let gone = state
        .deck
        .iter()
        .filter(|card| card.played || card.discarded)
        .count();
    assert_eq!(
        in_hands + gone + state.deck.len() - state.deck_index,
        state.deck.len(),
        "{recipe}"
    );
    if state.score == variant.max_score {
        assert!(state.end.is_some(), "{recipe}: a perfect game did not end");
    }
}

/// Plays a game with random moves. A player who holds a playable card plays it most of the time,
/// and a card that would misplay seldom, so that many games reach a high score.
fn play(random: &mut Random, variant: &'static Variant, num_players: usize, seed: &str) {
    let recipe = &variant.recipe;
    let options = Options {
        num_players,
        variant_id: variant.id,
        ..Options::default()
    };
    let setup = helpers::setup(options, seed);
    let hand_size = normal_hand_size(num_players) + usize::from(variant.one_extra_card)
        - usize::from(variant.one_less_card);
    let needed = num_players * hand_size;
    let Ok(mut state) = create_game(setup) else {
        assert!(deck_size(variant) <= needed, "{recipe}: no game");
        return;
    };
    assert!(
        deck_size(variant) > needed,
        "{recipe}: a game without enough cards"
    );
    let mut max_score = variant.max_score;
    while state.end.is_none() {
        assert!(state.turn < MAX_TURNS, "{recipe}: the game did not end");
        let actor = state.active_player_index;
        let hand = state.players[actor].hand.clone();
        let mut actions: Vec<PlayerAction> = Vec::new();
        for &order in &hand {
            actions.push(action(RecordedActionType::Play, int(order), 0));
            actions.push(action(RecordedActionType::Discard, int(order), 0));
        }
        for target in (0..num_players).filter(|&target| target != actor) {
            for color in 0..variant.clue_colors.len() {
                actions.push(action(
                    RecordedActionType::ColorClue,
                    int(target),
                    int(color),
                ));
            }
            for &rank in &variant.clue_ranks {
                actions.push(action(RecordedActionType::RankClue, int(target), rank));
            }
        }
        let scoring = hand.iter().find_map(|&order| {
            let mut next = state.clone();
            let play = action(RecordedActionType::Play, int(order), 0);
            (apply_action(&mut next, actor, &play, None).is_ok() && next.score > state.score)
                .then_some(next)
        });
        state = match scoring {
            Some(next) if random.chance(90) => next,
            _ => {
                // A misplay is seldom taken, unless every legal action is one.
                let mut misplay = None;
                loop {
                    if actions.is_empty() {
                        break misplay.unwrap_or_else(|| panic!("{recipe}: no legal action"));
                    }
                    let action = actions.remove(random.below(actions.len()));
                    let mut next = state.clone();
                    if apply_action(&mut next, actor, &action, None).is_ok() {
                        if next.strikes == state.strikes || random.chance(10) {
                            break next;
                        }
                        misplay = Some(next);
                    }
                }
            }
        };
        check(&state, variant, max_score, recipe);
        max_score = state.max_score;
    }
    for player_index in 0..num_players {
        let recipient = Recipient::Player { player_index };
        events_for_recipient(&state, recipient, None).expect("each player sees the game");
    }
}

#[test]
fn games_on_random_recipes_keep_the_rules() {
    let parts = parts();
    let mut random = Random(0x9e37_79b9_7f4a_7c15);
    let mut played = 0;
    for _ in 0..RECIPES {
        // Every variant's recipe has its suits in the canonical order.
        let Ok(recipe) = canonical_recipe(&random_recipe(&mut random, &parts)) else {
            continue;
        };
        // A recipe that a variant already has, in any order of its suits, plays as that variant.
        let variant = if let Some(existing) = find_variant_by_recipe(&recipe).unwrap() {
            existing
        } else {
            let id = FIRST_RANDOM_ID + u32::try_from(played).unwrap();
            let Ok(variant) = variant_from_recipe(&recipe, id, &recipe) else {
                continue;
            };
            add_variant(variant).unwrap()
        };
        assert!(variant.max_score <= int(variant.suits.len()) * MAX_RANK);
        let num_players =
            MIN_PLAYERS + random.below(hanabi_protocol::MAX_PLAYERS - MIN_PLAYERS + 1);
        play(
            &mut random,
            variant,
            num_players,
            &format!("p{num_players}v0s{played}"),
        );
        played += 1;
    }
    assert!(played > RECIPES / 10, "only {played} recipes were valid");
}
