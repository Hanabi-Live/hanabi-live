use hanabi_engine::*;
use serde_json::json;

#[path = "support/test_variants.rs"]
#[expect(dead_code, reason = "Each test uses only some of the helpers.")]
mod test_variants;

fn setup(options: Options) -> GameSetup {
    GameSetup {
        player_names: (0..options.num_players)
            .map(|i| format!("Player{i}"))
            .collect(),
        options,
        seed: Some("p2v0s1".into()),
        deck: None,
        interpretation: Interpretation::Live,
    }
}
fn standard() -> EngineState {
    create_game(setup(Options::default())).expect("the default options are valid")
}
/// A game after an action or termination applied to a copy of it, and the events that it added.
#[derive(Debug)]
struct Applied {
    state: EngineState,
    events: Vec<EngineEvent>,
}
fn applied(
    state: &EngineState,
    actor: usize,
    action: PlayerAction,
    timing: Option<CompletionTiming>,
) -> Result<Applied> {
    let mut next = state.clone();
    apply_action(&mut next, actor, &action, timing)?;
    Ok(Applied {
        events: next.events[state.events.len()..].to_vec(),
        state: next,
    })
}
fn terminated(
    state: &EngineState,
    termination: Termination,
    timing: Option<CompletionTiming>,
) -> Result<Applied> {
    let mut next = state.clone();
    terminate_game(&mut next, termination, timing)?;
    Ok(Applied {
        events: next.events[state.events.len()..].to_vec(),
        state: next,
    })
}

/// The action that a client sends, or `None` if the protocol does not allow its numbers.
fn parsed(action_type: RecordedActionType, target: i32, value: i32) -> Option<PlayerAction> {
    let body = match action_type {
        RecordedActionType::Play => json!({"type": "play", "order": target}),
        RecordedActionType::Discard => json!({"type": "discard", "order": target}),
        RecordedActionType::ColorClue => {
            json!({"type": "clue", "receiverIndex": target, "clue": {"type": "color", "color": value}})
        }
        RecordedActionType::RankClue => {
            json!({"type": "clue", "receiverIndex": target, "clue": {"type": "rank", "rank": value}})
        }
        RecordedActionType::GameOver | RecordedActionType::GameOverByVote => return None,
    };
    serde_json::from_value(body).ok()
}
fn action(action_type: RecordedActionType, target: i32, value: i32) -> PlayerAction {
    parsed(action_type, target, value).expect("a valid action")
}
#[test]
fn rejected_actions_are_atomic_and_client_terminations_are_not_actions() {
    // Rejections are checked against one state in place, which they must leave as it was.
    let mut state = standard();
    let before = state.clone();
    // Numbered action types and the end of the game cannot come from a client.
    for kind in [json!(-1), json!(i32::MAX), json!(4), json!("gameOver")] {
        assert!(
            serde_json::from_value::<PlayerAction>(
                json!({"type": kind, "endCondition": 4, "order": 0})
            )
            .is_err()
        );
    }
    // The protocol rejects some numbers, and the rules reject the rest.
    for target in [-1, 5, 50, i32::MAX] {
        assert!(
            parsed(RecordedActionType::Play, target, 0)
                .is_none_or(|a| applied(&state, 0, a, None).is_err())
        );
    }
    for (kind, target, value) in [
        (RecordedActionType::ColorClue, -1, 0),
        (RecordedActionType::RankClue, 0, 1),
        (RecordedActionType::ColorClue, 1, -1),
        (RecordedActionType::ColorClue, 1, 5),
        (RecordedActionType::RankClue, 1, 0),
        (RecordedActionType::RankClue, 1, 7),
    ] {
        assert!(
            parsed(kind, target, value).is_none_or(|a| validate_action(&state, 0, &a).is_err())
        );
    }
    assert!(apply_action(&mut state, 1, &action(RecordedActionType::Play, 5, 0), None).is_err());
    assert!(
        apply_action(
            &mut state,
            usize::MAX,
            &action(RecordedActionType::Play, 0, 0),
            None
        )
        .is_err()
    );
    assert!(
        terminate_game(
            &mut state,
            Termination {
                actor_index: 0,
                condition: EndCondition::Normal,
                player_index: None,
                votes: None,
            },
            None,
        )
        .is_err()
    );
    let result = applied(&state, 0, action(RecordedActionType::RankClue, 1, 1), None).unwrap();
    assert_eq!(state, before);
    assert_eq!(
        result.state.actions,
        vec![RecordedAction::from(action(
            RecordedActionType::RankClue,
            1,
            1
        ))]
    );
    for malformed in [
        json!({"type":0.5,"target":0,"value":0}),
        json!({"type":0,"target":1.5,"value":0}),
        json!({"type":0,"target":0,"value":1e30}),
    ] {
        assert!(serde_json::from_value::<PlayerAction>(malformed).is_err());
    }
}

#[test]
fn termination_uses_explicit_timing() {
    let state = standard();
    let timing = Some(CompletionTiming {
        player_times: vec![1234, -1234],
        duration: 5678,
    });
    let timeout = terminated(
        &state,
        Termination {
            actor_index: 1,
            condition: EndCondition::Timeout,
            player_index: Some(0),
            votes: None,
        },
        timing.clone(),
    )
    .unwrap();
    assert!(timeout.events.iter().any(|e| matches!(
        e,
        EngineEvent::GameOver { timing: Some(t), .. }
            if *t == CompletionTiming { player_times: vec![0, -1234], duration: 5678 }
    )));
    terminated(
        &state,
        Termination {
            actor_index: 1,
            condition: EndCondition::TerminatedByVote,
            player_index: None,
            votes: Some(vec![0, 1]),
        },
        timing,
    )
    .unwrap();
    assert!(
        terminated(
            &state,
            Termination {
                actor_index: 0,
                condition: EndCondition::Timeout,
                player_index: None,
                votes: None
            },
            None
        )
        .is_err()
    );
    assert!(
        terminated(
            &state,
            Termination {
                actor_index: 0,
                condition: EndCondition::Normal,
                player_index: None,
                votes: None
            },
            None
        )
        .is_err()
    );
    assert!(
        applied(
            &state,
            0,
            action(RecordedActionType::RankClue, 1, 1),
            Some(CompletionTiming {
                player_times: vec![0],
                duration: 0
            })
        )
        .is_err()
    );
}

#[test]
fn privacy_is_historical_and_invalid_shadow_seats_are_omniscient() {
    let state = standard();
    let visible =
        events_for_recipient(&state, Recipient::Player { player_index: 0 }, None).unwrap();
    let mut draws = 0;
    for e in &visible {
        if let EngineEvent::Draw {
            player_index,
            rank,
            suit_index,
            ..
        } = e
        {
            draws += 1;
            assert_eq!(*player_index == 0, (*rank, *suit_index) == (None, None));
        }
    }
    assert_eq!(draws, 10);
    assert_eq!(
        visible,
        events_for_recipient(
            &state,
            Recipient::Spectator {
                shadowing_player_index: Some(0)
            },
            None
        )
        .unwrap()
    );
    for shadow in [-1, 2, i32::MAX] {
        assert_eq!(
            state.events,
            events_for_recipient(
                &state,
                Recipient::Spectator {
                    shadowing_player_index: Some(shadow)
                },
                None
            )
            .unwrap()
        );
        assert!(
            events_for_recipient(
                &state,
                Recipient::Player {
                    player_index: shadow
                },
                None
            )
            .is_err()
        );
    }
}

#[test]
fn custom_shortened_decks_are_preserved_without_reshuffling() {
    let deck = vec![
        DeckCard {
            suit_index: 0,
            rank: 2,
        },
        DeckCard {
            suit_index: 1,
            rank: 1,
        },
    ];
    let mut input = setup(Options::default());
    input.seed = None;
    input.deck = Some(deck.clone());
    input.interpretation = Interpretation::Recorded;
    let state = create_game(input).unwrap();
    assert_eq!(
        state
            .deck
            .iter()
            .map(|c| DeckCard {
                suit_index: c.suit_index,
                rank: c.rank
            })
            .collect::<Vec<_>>(),
        deck
    );
    let next = applied(
        &state,
        0,
        action(RecordedActionType::Play, 0, 0),
        Some(CompletionTiming {
            player_times: vec![0, 0],
            duration: 123,
        }),
    )
    .unwrap();
    assert_eq!(next.state.strikes, 1);
    assert!(
        !next
            .events
            .iter()
            .any(|e| matches!(e, EngineEvent::GameOver { .. }))
    );
    for deck in [
        vec![],
        vec![DeckCard {
            suit_index: 5,
            rank: 1,
        }],
        vec![DeckCard {
            suit_index: 0,
            rank: 6,
        }],
    ] {
        let mut input = setup(Options::default());
        input.deck = Some(deck);
        assert!(create_game(input).is_err());
    }
    // Only "Up or Down" variants have START cards.
    for (recipe, valid) in [
        (hanabi_protocol::DEFAULT_VARIANT_RECIPE, false),
        ("r-y-g-b-p_sudoku", false),
        ("r-y-g-b-p_updown", true),
    ] {
        let mut input = setup(Options {
            variant_id: test_variants::id(recipe),
            ..Options::default()
        });
        input.deck = Some(vec![DeckCard {
            suit_index: 0,
            rank: hanabi_protocol::START_CARD_RANK,
        }]);
        assert_eq!(create_game(input).is_ok(), valid, "{recipe}");
    }
    // A rank that the variant does not have could start a Sudoku stack that is longer than the
    // variant's stacks.
    let mut input = setup(Options {
        variant_id: test_variants::id("r-y-g-b_sudoku"),
        ..Options::default()
    });
    input.deck = Some(vec![DeckCard {
        suit_index: 0,
        rank: 5,
    }]);
    assert!(create_game(input).is_err());
}

fn potential(state: &EngineState) -> f64 {
    2.0 * f64::from(int(state
        .deck
        .iter()
        .filter(|c| !c.played && !c.discarded)
        .count()))
        + f64::from(state.clue_tokens) / f64::from(clue_cost(state))
}
fn first_accepted(
    state: &EngineState,
    candidates: Vec<PlayerAction>,
    perfect: bool,
) -> EngineState {
    let mut losing = None;
    for a in candidates {
        if let Ok(next) = applied(
            state,
            state.active_player_index,
            a,
            Some(CompletionTiming {
                player_times: vec![0; state.players.len()],
                duration: 0,
            }),
        ) {
            if perfect
                && (next.state.strikes != state.strikes
                    || next.state.max_score
                        != state
                            .options
                            .variant()
                            .expect("the game's variant exists")
                            .max_score)
            {
                losing.get_or_insert(next.state);
            } else {
                return next.state;
            }
        }
    }
    losing.expect("finite-resource legal action")
}

#[test]
fn all_or_nothing_eventually_exhausts_resources_without_final_round() {
    let mut input = setup(Options {
        variant_id: test_variants::id("r-y-g-b-p-t_emptyclues_allornothing_extracard"),
        ..Options::default()
    });
    let mut deck = create_shuffled_deck(test_variants::variant("r-y-g-b-p-t"), "p2v0s1");
    deck.sort_by_key(|c| (c.rank, c.suit_index));
    input.deck = Some(deck);
    let mut state = create_game(input).unwrap();
    for _ in 0..129 {
        if state.end.is_some() {
            break;
        }
        let p = &state.players[state.active_player_index];
        let mut candidates = vec![action(RecordedActionType::ColorClue, 1 - int(p.index), 0)];
        for t in [RecordedActionType::Discard, RecordedActionType::Play] {
            candidates.extend(p.hand.iter().map(|o| action(t, int(*o), 0)));
        }
        let before = potential(&state);
        state = first_accepted(&state, candidates, true);
        assert!(potential(&state) <= before - 1.0);
    }
    assert_eq!(
        state.end.map(|end| end.condition),
        Some(EndCondition::AllOrNothingFail)
    );
    assert_eq!(state.deck_index, state.deck.len());
    assert_eq!(state.end_turn, None);
    assert_eq!(state.score, 0);
    assert!(state.actions.len() > 60 && state.actions.len() <= 2 * state.deck.len() + 9);
}

/// An All or Nothing game of "Null (3 Suits)" with an empty deck. Alice has no cards. Bob holds a
/// spare red 1 and the Null 5, which no clue touches. Every other card that the team needs is
/// played. It is Bob's turn.
fn null_endgame(empty_clues: bool) -> EngineState {
    const VARIANT_RECIPE: &str = "r-y-nu";
    let recipe = if empty_clues {
        format!("{VARIANT_RECIPE}_emptyclues_allornothing")
    } else {
        format!("{VARIANT_RECIPE}_allornothing")
    };
    let mut input = setup(Options {
        variant_id: test_variants::id(&recipe),
        ..Options::default()
    });
    let variant = test_variants::variant(&recipe);
    input.deck = Some(create_deck(variant));
    let mut state = create_game(input).expect("the options are valid");
    let null = state.stacks.len() - 1;
    let order_of = |suit_index, rank| {
        state
            .deck
            .iter()
            .position(|c| c.suit_index == suit_index && c.rank == rank)
            .expect("the deck has every card of the variant")
    };
    let hand = vec![order_of(0, 1), order_of(null, 5)];
    state.players[0].hand = vec![];
    state.players[1].hand = hand;
    state.deck_index = state.deck.len();
    state.stacks = vec![Some(5), Some(5), Some(4)];
    state.score = state.max_score - 1;
    state.clue_tokens -= 1;
    state.active_player_index = 1;
    state
}

#[test]
fn all_or_nothing_ends_when_a_player_without_cards_has_no_legal_clue() {
    let discard_spare = |state: &EngineState| {
        let spare = int(state.players[1].hand[0]);
        applied(
            state,
            1,
            action(RecordedActionType::Discard, spare, 0),
            None,
        )
        .unwrap()
    };
    // Alice cannot play, discard, or give a clue that touches a card.
    let stuck = discard_spare(&null_endgame(false));
    assert_eq!(stuck.state.clue_tokens, 8);
    assert_eq!(
        stuck.state.end,
        Some(GameEnd {
            condition: EndCondition::AllOrNothingSoftlock,
            player: Some(0),
        })
    );
    assert!(stuck.events.iter().any(|e| matches!(
        e,
        EngineEvent::GameOver {
            end_condition: EndCondition::AllOrNothingSoftlock,
            player_index: Some(0),
            ..
        }
    )));
    // With empty clues, Alice can give a clue that touches no card.
    let free = discard_spare(&null_endgame(true));
    assert_eq!(free.state.end, None);
    assert!(
        applied(
            &free.state,
            0,
            action(RecordedActionType::RankClue, 1, 1),
            None
        )
        .is_ok()
    );
    // The last play wins the game, although the next player has no cards and no legal clue.
    let state = null_endgame(false);
    let last = int(state.players[1].hand[1]);
    let won = applied(&state, 1, action(RecordedActionType::Play, last, 0), None).unwrap();
    assert_eq!(
        won.state.end.map(|end| end.condition),
        Some(EndCondition::Normal)
    );
    assert_eq!(won.state.score, won.state.max_score);
}

#[test]
fn sudoku_max_score_counts_only_cards_reachable_from_distinct_starts() {
    for (recipe, discarded, expected) in [
        ("r-y-g-b-p_sudoku", vec![5], 10),
        ("r-y-g-b-p_sudoku", vec![3], 10),
        ("r-y-g-b-p_sudoku", vec![2, 5], 4),
        ("r-y-g-b_sudoku", vec![4], 6),
        ("r-y-g-b_sudoku", vec![3], 6),
        ("r-y-g-b_sudoku", vec![1, 4], 3),
    ] {
        let mut state = create_game(setup(Options {
            variant_id: test_variants::id(recipe),
            ..Options::default()
        }))
        .unwrap();
        for card in &mut state.deck {
            card.discarded = discarded.contains(&card.rank);
        }
        assert_eq!(
            calculate_max_score(&state),
            expected,
            "{recipe}, discarded ranks {discarded:?}"
        );
    }
}

#[test]
fn sudoku_started_stack_cannot_count_available_ranks_before_its_start() {
    let mut state = create_game(setup(Options {
        variant_id: test_variants::id("r-y-g-b-p_sudoku"),
        ..Options::default()
    }))
    .unwrap();
    state.stack_starts[0] = Some(3);
    for card in &mut state.deck {
        if card.suit_index == 0 && card.rank == 5 {
            card.discarded = true;
        }
    }
    assert_eq!(calculate_max_score(&state), 22);
}

#[test]
fn synesthesia_touches_white_but_not_null_by_rank() {
    for (suit, touched) in [("wh", true), ("nu", false)] {
        let variant = test_variants::variant(&format!("r-y-g-b-{suit}_syn"));
        let green = variant
            .clue_colors
            .iter()
            .position(|c| c == "Green")
            .map(int)
            .unwrap();
        assert_eq!(
            is_card_touched(variant, ClueType::Color, green, 4, 3),
            touched
        );
        assert!(!is_card_touched(variant, ClueType::Color, green, 4, 2));
    }
}

#[test]
fn a_game_over_cannot_claim_an_all_or_nothing_failure() {
    // Only the rules end an All or Nothing game as a failure.
    let fail = Termination {
        actor_index: 0,
        condition: EndCondition::AllOrNothingFail,
        player_index: Some(0),
        votes: None,
    };
    let state = create_game(setup(Options {
        variant_id: test_variants::id("r-y-g-b-p_allornothing"),
        ..Options::default()
    }))
    .unwrap();
    assert!(terminated(&state, fail, None).is_err());
}

#[test]
fn a_game_needs_cards_left_after_the_deal() {
    for (id, recipe, works) in [(31_000, "r", false), (31_001, "r-b", true)] {
        let variant = add_variant(variant_from_recipe(recipe, id, recipe).unwrap()).unwrap();
        let options = Options {
            variant_id: variant.id,
            ..Options::default()
        };
        // Two players hold 10 cards, which is the whole deck of one suit.
        assert_eq!(create_game(setup(options)).is_ok(), works, "{recipe}");
    }
}

#[test]
fn a_failed_play_looks_like_a_play_to_the_players_of_throw_it_in_a_hole() {
    let options = Options {
        variant_id: test_variants::id("r-y-g-b-p-t_hole"),
        ..Options::default()
    };
    let mut state = create_game(setup(options)).unwrap();
    // Each player plays the cards that they were dealt, oldest first, until a play fails.
    let mut plays = 0;
    while state.strikes == 0 {
        let actor = state.active_player_index;
        let order = i32::try_from(actor * 5 + plays / 2).unwrap();
        state = applied(
            &state,
            actor,
            action(RecordedActionType::Play, order, 0),
            None,
        )
        .unwrap()
        .state;
        plays += 1;
    }
    let failed = |events: &[EngineEvent]| {
        events
            .iter()
            .filter(|e| matches!(e, EngineEvent::Discard { failed: true, .. }))
            .count()
    };
    assert_eq!(failed(&state.events), 1);
    for player_index in 0..2 {
        let visible =
            events_for_recipient(&state, Recipient::Player { player_index }, None).unwrap();
        assert_eq!(failed(&visible), 0);
        let hidden_plays = visible
            .iter()
            .filter(|e| {
                matches!(
                    e,
                    EngineEvent::Play {
                        suit_index: None,
                        rank: None,
                        ..
                    }
                )
            })
            .count();
        assert_eq!(hidden_plays, plays);
    }
}

#[test]
fn two_deceptive_ranks_each_take_a_remaining_rank_clue_by_suit() {
    let variant = test_variants::variant("r-y-g-b-p_1de_5de");
    assert_eq!(variant.clue_ranks, [2, 3, 4]);
    for suit_index in 0..variant.suits.len() {
        let deceptive_clue = variant.clue_ranks[suit_index % variant.clue_ranks.len()];
        for rank in [1, 5] {
            for &clue in &variant.clue_ranks {
                assert_eq!(
                    is_card_touched(variant, ClueType::Rank, clue, suit_index, rank),
                    clue == deceptive_clue,
                    "suit {suit_index}, rank {rank}, clue {clue}"
                );
            }
        }
        for &clue in &variant.clue_ranks {
            assert_eq!(
                is_card_touched(variant, ClueType::Rank, clue, suit_index, 3),
                clue == 3
            );
        }
    }
}

#[test]
fn suit_rules_take_precedence_over_each_special_rank() {
    // Ones are touched like Rainbow, and fives like Brown.
    let variant = test_variants::variant("r-g-b-pi-wh_1ra_5br");
    assert_eq!(variant.clue_ranks, [1, 2, 3, 4]);
    let suit = |name: &str| {
        variant
            .suits
            .iter()
            .position(|suit| suit.name == name)
            .unwrap()
    };
    let colors = 0..int(variant.clue_colors.len());
    let red = int(variant.clue_colors.iter().position(|c| c == "Red").unwrap());
    let touched_by_colors = |suit_index: usize, rank: i32| -> Vec<bool> {
        colors
            .clone()
            .map(|color| is_card_touched(variant, ClueType::Color, color, suit_index, rank))
            .collect()
    };
    let touched_by_ranks = |suit_index: usize, rank: i32| -> Vec<bool> {
        variant
            .clue_ranks
            .iter()
            .map(|&clue| is_card_touched(variant, ClueType::Rank, clue, suit_index, rank))
            .collect()
    };
    let all_colors = vec![true; variant.clue_colors.len()];
    let no_colors = vec![false; variant.clue_colors.len()];
    // Each color touches a one, unless its suit has no color clues.
    assert_eq!(touched_by_colors(suit("Red"), 1), all_colors);
    assert_eq!(touched_by_colors(suit("White"), 1), no_colors);
    // No rank touches a five, unless its suit is touched by every rank.
    assert_eq!(touched_by_ranks(suit("Red"), 5), [false; 4]);
    assert_eq!(touched_by_ranks(suit("Pink"), 5), [true; 4]);
    // The other rule of the ranks still applies.
    assert_eq!(
        touched_by_ranks(suit("Red"), 1),
        [true, false, false, false]
    );
    assert!(is_card_touched(
        variant,
        ClueType::Color,
        red,
        suit("Red"),
        5
    ));
    assert!(!is_card_touched(
        variant,
        ClueType::Color,
        red,
        suit("Pink"),
        5
    ));
}

/// In "Orange-Ones", a discard request plays a 1, and a play request discards it. A discard is
/// allowed at the maximum clues. The other ranks play as usual.
#[test]
fn orange_ones_swap_play_and_discard_only_for_ones() -> Result<()> {
    const RECIPE: &str = "r-y-g-b-p_1or";
    let mut input = setup(Options {
        variant_id: test_variants::id(RECIPE),
        ..Options::default()
    });
    // Each player holds 1s and 2s.
    let mut deck = create_shuffled_deck(test_variants::variant(RECIPE), "p2v0s1");
    deck.sort_by_key(|card| (card.rank > 2, card.suit_index, card.rank));
    input.deck = Some(deck);
    let state = create_game(input)?;
    let card_of_rank = |state: &EngineState, player: usize, rank: i32| -> usize {
        state.players[player]
            .hand
            .iter()
            .copied()
            .find(|&order| state.deck[order].rank == rank)
            .expect("the player holds a card of the rank")
    };

    let one = card_of_rank(&state, 0, 1);
    let state = applied(
        &state,
        0,
        action(RecordedActionType::Discard, int(one), 0),
        None,
    )?
    .state;
    assert!(state.deck[one].played);
    assert_eq!(state.score, 1);

    let two = card_of_rank(&state, 1, 2);
    let state = applied(
        &state,
        1,
        action(RecordedActionType::Play, int(two), 0),
        None,
    )?
    .state;
    assert!(state.deck[two].failed);
    assert_eq!(state.strikes, 1);

    let one = card_of_rank(&state, 0, 1);
    let state = applied(
        &state,
        0,
        action(RecordedActionType::Play, int(one), 0),
        None,
    )?
    .state;
    assert!(state.deck[one].discarded && !state.deck[one].failed);
    assert_eq!(state.strikes, 1);
    Ok(())
}

#[test]
fn a_deck_with_other_cards_than_its_variant() {
    let mut input = setup(Options::default());
    let variant = input.options.variant().unwrap();
    let mut deck = create_deck(variant);
    let red_5 = deck
        .iter()
        .position(|c| c.suit_index == 0 && c.rank == hanabi_protocol::MAX_RANK)
        .unwrap();
    deck[red_5].rank = hanabi_protocol::MIN_RANK;
    // The client counts the copies of each card from the cards of such a deck.
    let mut sorted = deck.clone();
    sorted.sort_unstable();
    let shuffled = create_shuffled_deck(variant, "p2v0s1");
    assert_eq!(custom_deck_cards(variant, shuffled), None);
    assert_eq!(custom_deck_cards(variant, deck.clone()), Some(sorted));
    input.deck = Some(deck);
    let state = create_game(input).unwrap();
    assert_eq!(state.max_score, variant.max_score - 1);
}

#[test]
fn every_clue_color_of_a_variant_has_a_color_index() {
    // Dual-color suits bring colors that no normal suit of the deck has.
    for (id, recipe, colors) in [
        (31_010, "y-g-b-p-t-maroon-pi-br", 9),
        (31_011, "t-maroon-lime-indigo-pi-br-or", 10),
    ] {
        let variant = variant_from_recipe(recipe, id, recipe).unwrap();
        assert_eq!(variant.clue_colors.len(), colors, "{recipe}");
        for color in 0..variant.clue_colors.len() {
            assert!(
                hanabi_protocol::ColorIndex::new(color).is_some(),
                "{recipe} has no index for clue color {color}"
            );
        }
    }
}

/// A game of a 5-suit variant in which Bob holds a red 1 and a red 2. It is Alice's turn.
fn bob_holds_red_one_and_two(recipe: &str) -> EngineState {
    let mut input = setup(Options {
        variant_id: test_variants::id(recipe),
        ..Options::default()
    });
    input.deck = Some(create_deck(test_variants::variant(recipe)));
    let mut state = create_game(input).expect("the options are valid");
    let order_of = |rank| {
        state
            .deck
            .iter()
            .position(|c| c.suit_index == 0 && c.rank == rank)
            .expect("the deck has every card of the variant")
    };
    state.players[1].hand = vec![order_of(1), order_of(2)];
    state
}

#[test]
fn a_blind_clue_must_match_a_card_unless_the_variant_has_empty_clues() {
    let red = 0;
    let yellow = 1;
    let gives = |recipe: &str, clue_type, value| {
        applied(
            &bob_holds_red_one_and_two(recipe),
            0,
            action(clue_type, 1, value),
            None,
        )
        .is_ok()
    };
    // Empty Clues comes before the blind flags in a recipe.
    for (recipe, with_empty_clues) in [
        ("r-y-g-b-p_cb", "r-y-g-b-p_emptyclues_cb"),
        ("r-y-g-b-p_cb_nb", "r-y-g-b-p_emptyclues_cb_nb"),
    ] {
        assert!(gives(recipe, RecordedActionType::ColorClue, red));
        assert!(!gives(recipe, RecordedActionType::ColorClue, yellow));
        assert!(gives(
            with_empty_clues,
            RecordedActionType::ColorClue,
            yellow
        ));
    }
    for (recipe, with_empty_clues) in [
        ("r-y-g-b-p_nb", "r-y-g-b-p_emptyclues_nb"),
        ("r-y-g-b-p_cb_nb", "r-y-g-b-p_emptyclues_cb_nb"),
    ] {
        assert!(gives(recipe, RecordedActionType::RankClue, 2));
        assert!(!gives(recipe, RecordedActionType::RankClue, 5));
        assert!(gives(with_empty_clues, RecordedActionType::RankClue, 5));
    }
}
