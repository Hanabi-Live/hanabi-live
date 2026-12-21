//! The helpers that the engine's tests and examples share to set up and play games.

use hanabi_engine::{GameSetup, Interpretation, Options, PlayerAction, RecordedActionType};
use serde_json::json;

/// A small, seeded random number generator, so that every run plays the same games.
pub struct Random(pub u64);

impl Random {
    pub fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }

    /// A number from 0 to `n - 1`.
    pub fn below(&mut self, n: usize) -> usize {
        let n = u64::try_from(n).expect("a count fits in 64 bits");
        usize::try_from(self.next() % n).expect("a value below a count fits in a count")
    }

    /// Whether an event with a chance of `percent` in 100 happens.
    pub fn chance(&mut self, percent: u64) -> bool {
        self.next() % 100 < percent
    }

    /// An item of `items`, or `None` when there is none.
    pub fn pick<'a, T>(&mut self, items: &'a [T]) -> Option<&'a T> {
        (!items.is_empty()).then(|| &items[self.below(items.len())])
    }
}

/// The setup of a game whose players are "Player0", "Player1", and so on, with a deck that `seed`
/// shuffles.
pub fn setup(options: Options, seed: &str) -> GameSetup {
    GameSetup {
        player_names: (0..options.num_players)
            .map(|i| format!("Player{i}"))
            .collect(),
        options,
        seed: Some(seed.to_owned()),
        deck: None,
        interpretation: Interpretation::Live,
    }
}

/// The action that a client sends, or `None` if the protocol does not allow its numbers. A card
/// action takes the card's order as `target`, and a clue takes its receiver.
pub fn parsed(action_type: RecordedActionType, target: i32, value: i32) -> Option<PlayerAction> {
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

/// A valid action that a client sends (see `parsed`).
pub fn action(action_type: RecordedActionType, target: i32, value: i32) -> PlayerAction {
    parsed(action_type, target, value).expect("a valid action")
}
