use crate::{
    Clue, ClueType, CompletionTiming, EndCondition, EngineCard, EngineEvent, EnginePlayer,
    EngineState, GameSetup, Interpretation, Options, PlayerAction, RecordedAction, StackDirection,
    Termination, create_shuffled_deck, index, int,
    rules::{
        calculate_max_score, clue_cost, clue_cost_for, draw_card, has_remaining_play, matches_hand,
        remove_card, touched_by, try_play, variant_for,
    },
    types::{GameEnd, Move, reject, seat, target_card},
};
use anyhow::{Result, ensure};
use hanabi_protocol::{
    Clue as WireClue, ClueRank, ClueTurn, ColorIndex, GameOverTurn, MAX_CLUES, MAX_PLAYERS,
    MAX_RANK, MAX_STRIKES, MIN_PLAYERS, MIN_RANK,
};

pub(crate) use hanabi_protocol::MAX_SAFE_INTEGER;
/// The longest seed, and the longest player, variant, or table name, that the engine accepts, in
/// bytes. It bounds memory. It is not the protocol's `MAX_SEED_LENGTH`, which limits the seed that
/// a player can request.
const MAX_SETUP_TEXT_BYTES: usize = 4096;

pub(crate) fn validate_options(options: &Options) -> Result<()> {
    ensure!(
        hanabi_protocol::is_player_count(options.num_players),
        "Games require {MIN_PLAYERS} to {MAX_PLAYERS} players."
    );
    ensure!(
        options.time_control.is_none_or(|time| {
            (-MAX_SAFE_INTEGER..=MAX_SAFE_INTEGER).contains(&time.base_seconds.get())
                && (-MAX_SAFE_INTEGER..=MAX_SAFE_INTEGER).contains(&time.per_turn_seconds.get())
        }),
        "Invalid game timing."
    );
    ensure!(
        options
            .table_name
            .as_ref()
            .is_none_or(|n| !n.is_empty() && n.len() <= MAX_SETUP_TEXT_BYTES),
        "Invalid table name."
    );
    ensure!(
        options
            .max_players
            .is_none_or(|n| (options.num_players..=MAX_PLAYERS).contains(&n)),
        "Invalid player capacity."
    );
    ensure_deck_deals(options)
}

/// Rejects options whose deck the deal would empty. Such a deck starts the final round at once, so
/// the game ends before anyone can reach the maximum score.
pub fn ensure_deck_deals(options: &Options) -> Result<()> {
    let variant = options.variant()?;
    let cards = crate::deck_size(variant);
    if cards <= options.num_players * hand_size(options.num_players, variant) {
        return reject(format!(
            "This variant has {cards} cards, too few for {} players.",
            options.num_players
        ));
    }
    Ok(())
}

pub fn create_game(setup: GameSetup) -> Result<EngineState> {
    validate_options(&setup.options)?;
    ensure!(
        setup.player_names.len() == setup.options.num_players,
        "The game options do not match the ordered players."
    );
    ensure!(
        setup.seed.as_ref().map_or(0, String::len) <= MAX_SETUP_TEXT_BYTES
            && setup
                .player_names
                .iter()
                .all(|n| n.len() <= MAX_SETUP_TEXT_BYTES),
        "Game text is too long."
    );
    let variant = setup.options.variant()?;
    let identities = match (setup.deck, &setup.seed) {
        (Some(deck), _) => deck,
        (None, Some(seed)) => create_shuffled_deck(variant, seed),
        (None, None) => anyhow::bail!("A game needs a seed or a deck."),
    };
    ensure!(
        !identities.is_empty()
            && identities.len() <= hanabi_protocol::MAX_DECK_SIZE
            && identities
                .iter()
                .all(|c| c.suit_index < variant.suits.len() && variant.ranks.contains(&c.rank)),
        "The prepared deck contains invalid card identities."
    );
    let players = setup
        .player_names
        .into_iter()
        .enumerate()
        .map(|(index, name)| EnginePlayer {
            name,
            index,
            hand: vec![],
        })
        .collect();
    let mut state = EngineState {
        active_player_index: 0,
        options: setup.options,
        seed: setup.seed,
        interpretation: setup.interpretation,
        players,
        deck: identities
            .into_iter()
            .enumerate()
            .map(|(order, card)| EngineCard {
                suit_index: card.suit_index,
                rank: card.rank,
                order,
                touched: false,
                discarded: false,
                played: false,
                failed: false,
                cannot_be_played: false,
            })
            .collect(),
        deck_index: 0,
        stacks: vec![None; variant.suits.len()],
        stack_starts: vec![None; variant.suits.len()],
        play_stack_directions: variant
            .suits
            .iter()
            .map(|suit| {
                if variant.has_reversed_suits() && !variant.up_or_down {
                    if suit.reversed {
                        StackDirection::Down
                    } else {
                        StackDirection::Up
                    }
                } else {
                    StackDirection::Undecided
                }
            })
            .collect(),
        turn: 0,
        clue_tokens: MAX_CLUES * clue_cost_for(variant),
        score: 0,
        max_score: variant.max_score,
        strikes: 0,
        last_clue_type_given: None,
        end: None,
        end_turn: None,
        events: vec![],
        actions: vec![],
    };
    // A deck with other cards than its variant, such as an imported one, can lack a card that the
    // variant's maximum score needs.
    state.max_score = state.max_score.min(calculate_max_score(&state));
    let hand_size = hand_size(state.options.num_players, variant_for(&state));
    for player in 0..state.players.len() {
        for _ in 0..hand_size {
            draw_card(&mut state, player);
        }
    }
    Ok(state)
}

pub(crate) fn hand_size(num_players: usize, variant: &crate::Variant) -> usize {
    normal_hand_size(num_players) + usize::from(variant.one_extra_card)
        - usize::from(variant.one_less_card)
}

/// Each player's hand size without the rules that change it.
pub const fn normal_hand_size(num_players: usize) -> usize {
    match num_players {
        2 | 3 => 5,
        _ => 4,
    }
}

fn check_ongoing(state: &EngineState) -> Result<()> {
    if state.end.is_some() {
        return reject("The game is already ending.");
    }
    Ok(())
}

pub fn validate_action(state: &EngineState, actor: usize, action: &PlayerAction) -> Result<()> {
    check_ongoing(state)?;
    if actor >= state.players.len() {
        return reject("You are not playing in this game.");
    }
    if actor != state.active_player_index {
        return reject("It is not your turn, so you cannot perform an action.");
    }
    let variant = variant_for(state);
    match Move::of(*action) {
        Move::Card { order, play } => {
            let deck_move = variant_for(state).deck_plays
                && state.deck_index + 1 == state.deck.len()
                && order == state.deck_index;
            let in_hand = state.players[actor].hand.contains(&order);
            if play {
                if !deck_move && !in_hand {
                    return reject("You cannot play a card that is not in your hand.");
                }
            } else {
                if deck_move {
                    if !variant.has_inverted {
                        return reject(
                            "You cannot discard the last card of the deck unless some cards are inverted, such as Orange.",
                        );
                    }
                    return Ok(());
                }
                if !in_hand {
                    return reject("You cannot discard a card that is not in your hand.");
                }
                if state.clue_tokens >= MAX_CLUES * clue_cost(state) && !variant.has_inverted {
                    return reject(format!(
                        "You cannot discard while the team has {MAX_CLUES} clues."
                    ));
                }
            }
        }
        Move::Clue { target, clue } => {
            if target >= state.players.len() {
                return reject("That is an invalid clue target.");
            }
            if target == actor {
                return reject("You cannot give a clue to yourself.");
            }
            if state.clue_tokens < clue_cost(state) {
                return reject("You need at least 1 clue token available in order to give a clue.");
            }
            if clue.clue_type == ClueType::Color
                && index(clue.value).is_none_or(|value| value >= variant.clue_colors.len())
            {
                return reject(format!(
                    "You cannot give a color clue with a value of \"{}\".",
                    clue.value
                ));
            }
            if clue.clue_type == ClueType::Rank && !variant.clue_ranks.contains(&clue.value) {
                return reject(format!(
                    "You cannot give a rank clue with a value of \"{}\".",
                    clue.value
                ));
            }
            if variant.alternating_clues && Some(clue.clue_type) == state.last_clue_type_given {
                return reject(
                    "You cannot give two clues of the same type in a row in this variant.",
                );
            }
            if !variant.empty_clues && !matches_hand(state, target, clue) {
                let blind = match clue.clue_type {
                    ClueType::Color => variant.color_clues_touch_nothing,
                    ClueType::Rank => variant.rank_clues_touch_nothing,
                };
                return reject(if blind {
                    "You cannot give a clue that matches 0 cards in the hand."
                } else {
                    "You cannot give a clue that touches 0 cards in the hand."
                });
            }
        }
    }
    Ok(())
}

fn discard(state: &mut EngineState, player: usize, order: usize) {
    let card = &mut state.deck[order];
    if !card.failed {
        state
            .actions
            .push(RecordedAction::Discard(target_card(order)));
    }
    card.discarded = true;
    state.events.push(EngineEvent::Discard {
        player_index: player,
        order,
        suit_index: Some(card.suit_index),
        rank: Some(card.rank),
        failed: card.failed,
    });
    state.max_score = state.max_score.min(calculate_max_score(state));
}
fn play(state: &mut EngineState, player: usize, order: usize) {
    state.actions.push(RecordedAction::Play(target_card(order)));
    if !try_play(state, order) {
        state.deck[order].failed = true;
        state.strikes += 1;
        discard(state, player, order);
        return;
    }
    let v = variant_for(state);
    let card = &mut state.deck[order];
    card.played = true;
    state.score += 1;
    state.stacks[card.suit_index] = Some(card.rank);
    state.events.push(EngineEvent::Play {
        player_index: player,
        order,
        suit_index: Some(card.suit_index),
        rank: Some(card.rank),
    });
    let finished = if v.has_reversed_suits() {
        (card.rank == MIN_RANK || card.rank == MAX_RANK)
            && state.play_stack_directions[card.suit_index] == StackDirection::Finished
    } else if v.sudoku {
        state.play_stack_directions[card.suit_index] == StackDirection::Finished
    } else {
        card.rank == MAX_RANK
    };
    if finished && !v.throw_it_in_a_hole {
        state.clue_tokens = (state.clue_tokens + 1).min(MAX_CLUES * clue_cost(state));
    }
    state.max_score = state.max_score.min(calculate_max_score(state));
}
fn give_clue(
    state: &mut EngineState,
    actor: usize,
    action: PlayerAction,
    target: usize,
    clue: Clue,
) {
    let touched = touched_by(state, target, clue);
    state.actions.push(RecordedAction::from(action));
    state.clue_tokens -= clue_cost(state);
    state.last_clue_type_given = Some(clue.clue_type);
    for &order in &touched {
        state.deck[order].touched = true;
    }
    state.events.push(EngineEvent::Clue {
        clue: Some(clue),
        clue_type: None,
        giver: actor,
        target,
        list: touched.clone(),
        turn: state.turn,
    });
}

/// Whether the active player can do anything. It asks `validate_action`, so that it agrees with
/// the actions that the engine accepts.
fn has_legal_action(state: &EngineState) -> bool {
    let actor = state.active_player_index;
    let variant = variant_for(state);
    let top_of_deck = (state.deck_index < state.deck.len()).then_some(state.deck_index);
    let card_actions = state.players[actor]
        .hand
        .iter()
        .copied()
        .chain(top_of_deck)
        .map(target_card)
        .flat_map(|card| [PlayerAction::Play(card), PlayerAction::Discard(card)]);
    let colors = (0..variant.clue_colors.len())
        .filter_map(|color| ColorIndex::new(int(color)))
        .map(|color| WireClue::Color { color });
    let ranks = variant
        .clue_ranks
        .iter()
        .filter_map(|&rank| ClueRank::new(rank))
        .map(|rank| WireClue::Rank { rank });
    let clue_actions = colors.chain(ranks).flat_map(|clue| {
        (0..state.players.len()).map(move |target| {
            PlayerAction::Clue(ClueTurn {
                receiver_index: seat(target),
                clue,
            })
        })
    });
    card_actions
        .chain(clue_actions)
        .any(|action| validate_action(state, actor, &action).is_ok())
}

fn check_end(state: &mut EngineState) -> bool {
    use EndCondition::{
        AllOrNothingFail, AllOrNothingSoftlock, IdleTimeout, Normal, Strikeout, TerminatedByPlayer,
        TerminatedByVote, Timeout,
    };
    if state.end.is_some_and(|end| {
        matches!(
            end.condition,
            Timeout | TerminatedByPlayer | TerminatedByVote | IdleTimeout
        )
    }) {
        return true;
    }
    let v = variant_for(state);
    let (condition, player) = if state.strikes == MAX_STRIKES {
        (Strikeout, None)
    } else if v.all_or_nothing && state.max_score < v.max_score {
        (AllOrNothingFail, None)
    } else if state.score == state.max_score {
        (Normal, None)
    } else if v.all_or_nothing
        && state.players[state.active_player_index].hand.is_empty()
        && !has_legal_action(state)
    {
        (AllOrNothingSoftlock, Some(state.active_player_index))
    } else if Some(state.turn) == state.end_turn || !has_remaining_play(state) {
        (Normal, None)
    } else {
        return false;
    };
    state.end = Some(GameEnd { condition, player });
    true
}
fn finish_action(
    state: &mut EngineState,
    actor: usize,
    timing: Option<CompletionTiming>,
    votes: Option<Vec<usize>>,
) {
    // A player who has taken their last turn can no longer play the cards in their hand.
    if state
        .end_turn
        .is_some_and(|end_turn| end_turn != state.turn + int(state.players.len()) + 1)
    {
        for &order in &state.players[actor].hand {
            state.deck[order].cannot_be_played = true;
        }
    }
    state.turn += 1;
    state.active_player_index = (state.active_player_index + 1) % state.players.len();
    let game_over = check_end(state);
    if game_over && let Some(end) = state.end {
        state.events.push(EngineEvent::GameOver {
            end_condition: end.condition,
            player_index: end.player,
            votes,
        });
    }
    state.events.push(EngineEvent::Turn {
        num: state.turn,
        current_player_index: state.end.is_none().then_some(state.active_player_index),
    });
    if let Some(end) = state.end {
        if end.condition != EndCondition::Normal {
            state.score = 0;
        }
        if state.interpretation == Interpretation::Live
            && let Some(timing) = timing
        {
            state.events.push(EngineEvent::PlayerTimes {
                player_times: timing.player_times,
                duration: timing.duration,
            });
        }
    }
}
fn validate_timing(state: &EngineState, timing: Option<&CompletionTiming>) -> Result<()> {
    if let Some(timing) = timing {
        ensure!(
            timing.player_times.len() == state.players.len()
                && (0..=MAX_SAFE_INTEGER).contains(&timing.duration)
                && timing
                    .player_times
                    .iter()
                    .all(|t| (-MAX_SAFE_INTEGER..=MAX_SAFE_INTEGER).contains(t)),
            "Invalid completion timing."
        );
    }
    Ok(())
}

/// Applies a player's action to a game. Its events are appended to `state.events`. A rejected
/// action leaves the state as it was: every check runs before the first change.
pub fn apply_action(
    state: &mut EngineState,
    actor: usize,
    action: &PlayerAction,
    timing: Option<CompletionTiming>,
) -> Result<()> {
    validate_action(state, actor, action)?;
    validate_timing(state, timing.as_ref())?;
    match Move::of(*action) {
        Move::Clue { target, clue } => give_clue(state, actor, *action, target, clue),
        Move::Card {
            order,
            play: chose_play,
        } => {
            let deck_move = variant_for(state).deck_plays
                && state.deck_index + 1 == state.deck.len()
                && order == state.deck_index;
            let card = &state.deck[order];
            let inverted = state.interpretation == Interpretation::Live
                && variant_for(state).is_inverted(card.suit_index, card.rank);
            let is_play = chose_play != inverted;
            if !is_play && state.clue_tokens < MAX_CLUES * clue_cost(state) {
                state.clue_tokens += 1;
            }
            if deck_move {
                draw_card(state, actor);
            }
            remove_card(state, actor, order);
            if is_play {
                play(state, actor, order);
            } else {
                discard(state, actor, order);
            }
            if !deck_move {
                draw_card(state, actor);
            }
        }
    }
    finish_action(state, actor, timing, None);
    Ok(())
}

/// Whether a game ends with `condition` only by a termination, which a game records as its last
/// action. The other end conditions follow from the rules, so only the rules end a game with them.
pub const fn ends_by_termination(condition: EndCondition) -> bool {
    match condition {
        EndCondition::IdleTimeout
        | EndCondition::TerminatedByPlayer
        | EndCondition::TerminatedByVote
        | EndCondition::Timeout => true,
        EndCondition::Normal
        | EndCondition::Strikeout
        | EndCondition::AllOrNothingFail
        | EndCondition::AllOrNothingSoftlock => false,
    }
}

/// Ends a game. This is a trusted server operation, not a player action. Its events are appended
/// to `state.events`. A rejected termination leaves the state as it was.
pub fn terminate_game(
    state: &mut EngineState,
    termination: Termination,
    mut timing: Option<CompletionTiming>,
) -> Result<()> {
    let previous = &*state;
    check_ongoing(previous)?;
    validate_timing(previous, timing.as_ref())?;
    if termination.actor_index >= previous.players.len() {
        return reject("You are not playing in this game.");
    }
    if !ends_by_termination(termination.condition) {
        return reject("That is not a valid value for the end game action.");
    }
    if termination
        .player_index
        .is_some_and(|player| player >= previous.players.len())
        || (termination.condition == EndCondition::Timeout && termination.player_index.is_none())
    {
        return reject("That is not a valid player for a timeout.");
    }
    if let Some(votes) = &termination.votes {
        ensure!(
            votes.len() <= previous.players.len()
                && votes
                    .iter()
                    .enumerate()
                    .all(|(i, v)| *v < previous.players.len() && !votes[..i].contains(v)),
            "Invalid termination votes."
        );
    }
    let timed_out = termination
        .player_index
        .filter(|_| termination.condition == EndCondition::Timeout);
    state.end = Some(GameEnd {
        condition: termination.condition,
        player: termination.player_index,
    });
    let action = RecordedAction::GameOver(GameOverTurn {
        end_condition: termination.condition,
        player_index: termination
            .player_index
            .filter(|_| {
                !matches!(
                    termination.condition,
                    EndCondition::TerminatedByVote | EndCondition::IdleTimeout
                )
            })
            .map(seat),
    });
    state.actions.push(action);
    if let (Some(player), Some(t)) = (timed_out, &mut timing) {
        t.player_times[player] = 0;
    }
    finish_action(state, termination.actor_index, timing, termination.votes);
    Ok(())
}
