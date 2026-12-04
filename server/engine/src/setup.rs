use crate::{
    DeckCard, Variant, num_copies_of_card,
    random::{GoRandom, seed_hash},
};

pub fn create_deck(variant: &Variant) -> Vec<DeckCard> {
    let mut deck = Vec::new();
    for (suit_index, suit) in variant.suits.iter().enumerate() {
        for &rank in &variant.ranks {
            for _ in 0..num_copies_of_card(variant, suit, rank) {
                deck.push(DeckCard { suit_index, rank });
            }
        }
    }
    deck
}

/// The cards of a deck, sorted, when they are not the cards of its variant, such as in an imported
/// game. The order does not show the order of the deck.
pub fn custom_deck_cards(
    variant: &Variant,
    deck: impl IntoIterator<Item = DeckCard>,
) -> Option<Vec<DeckCard>> {
    let mut cards: Vec<DeckCard> = deck.into_iter().collect();
    cards.sort_unstable();
    let mut variant_cards = create_deck(variant);
    variant_cards.sort_unstable();
    (cards != variant_cards).then_some(cards)
}

pub fn create_shuffled_deck(variant: &Variant, seed: &str) -> Vec<DeckCard> {
    let mut rng = GoRandom::new(seed_hash(seed));
    let mut deck = create_deck(variant);
    rng.shuffle(&mut deck);
    deck
}

/// Shuffles the deck, then the seats, with the same stream.
/// `create_game` accepts ordered seats and a prepared deck and never shuffles them again.
pub fn prepare_deck_and_players<T>(
    variant: &Variant,
    seed: &str,
    players: &mut [T],
) -> Vec<DeckCard> {
    let mut deck = create_deck(variant);
    prepare_game_order(&mut deck, players, seed, true, true);
    deck
}

/// Apply conditional, forward deck/seat shuffles with one per-game stream.
/// A custom prepared deck should pass `shuffle_deck = false`.
pub fn prepare_game_order<T>(
    deck: &mut [DeckCard],
    players: &mut [T],
    seed: &str,
    shuffle_deck: bool,
    shuffle_players: bool,
) {
    let mut rng = GoRandom::new(seed_hash(seed));
    if shuffle_deck {
        rng.shuffle(deck);
    }
    if shuffle_players {
        rng.shuffle(players);
    }
}
