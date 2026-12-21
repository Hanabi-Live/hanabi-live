use crate::catalog::ClueVisibility;
use crate::{EngineEvent, EngineState, EventClue, rules::variant_for};
use anyhow::{Result, bail};
use hanabi_protocol::RecipeFlag;

/// Who receives a game's events. A spectator who shadows a seat sees what its player sees.
#[derive(Clone, Copy, Debug)]
pub enum Recipient {
    Player {
        player_index: usize,
    },
    Spectator {
        shadowing_player_index: Option<usize>,
    },
}

/// Project either the complete history or a transition's event slice. Historical
/// draws stay hidden even after the corresponding card leaves its holder's hand.
pub fn events_for_recipient(
    state: &EngineState,
    recipient: Recipient,
    events: Option<&[EngineEvent]>,
) -> Result<Vec<EngineEvent>> {
    let index = match recipient {
        Recipient::Player { player_index } => {
            if player_index >= state.players.len() {
                bail!("Invalid game recipient.");
            }
            Some(player_index)
        }
        Recipient::Spectator {
            shadowing_player_index,
        } => shadowing_player_index.filter(|i| *i < state.players.len()),
    };
    let events = events.unwrap_or(&state.events);
    let Some(index) = index else {
        return Ok(events.to_vec());
    };
    let variant = variant_for(state);
    Ok(events
        .iter()
        .cloned()
        .map(|mut event| {
            // In "Throw It in a Hole", a player must not learn whether a play failed. So a failed
            // play looks like any other play: the event has the same type and no identity.
            if let EngineEvent::Discard {
                player_index,
                order,
                failed: true,
                ..
            } = event
                && variant.has(RecipeFlag::ThrowItInAHole)
            {
                event = EngineEvent::Play {
                    player_index,
                    order,
                    suit_index: None,
                    rank: None,
                };
            }
            match &mut event {
                EngineEvent::Clue { clue, .. } => {
                    if let EventClue::Full(full) = *clue {
                        match variant.clue_visibility() {
                            ClueVisibility::Full => {}
                            ClueVisibility::TypeOnly => {
                                *clue = EventClue::TypeOnly(full.clue_type());
                            }
                            ClueVisibility::Hidden => *clue = EventClue::Hidden,
                        }
                    }
                }
                EngineEvent::Draw {
                    player_index,
                    suit_index,
                    rank,
                    ..
                } => {
                    if *player_index == index {
                        *suit_index = None;
                        *rank = None;
                    }
                }
                EngineEvent::Play {
                    suit_index, rank, ..
                } if variant.has(RecipeFlag::ThrowItInAHole) => {
                    *suit_index = None;
                    *rank = None;
                }
                // Each event is listed, so that a new one needs a decision about what it hides.
                EngineEvent::Play { .. }
                | EngineEvent::Discard { .. }
                | EngineEvent::Turn { .. }
                | EngineEvent::GameOver { .. } => {}
            }
            event
        })
        .collect())
}
