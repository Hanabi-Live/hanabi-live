//! How a live table is stored: a head, which is the table's JSON without its game's start and with
//! its growing lists left empty, and parts, which hold the rest. The game's start (its players and
//! its setup) does not change once the game begins, so it has a part of its own; the lists have one
//! part per entry. A save writes the head and only the parts that changed: the new chat messages
//! and game steps, and the notes and game start that differ.

use crate::{
    game::Steps,
    model::{FORMAT, NoteOwner, TableChat, TableSnapshot},
    state::MAX_CHECKPOINT_BYTES,
};
use anyhow::{Context, Result, bail, ensure};
use hanabi_protocol::UserId;
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};

/// The prefix of the parts that hold the table's chat, by position, such as `chat/3`.
const CHAT: &str = "chat";
/// The prefix of the parts that hold the game's steps, by position.
const STEP: &str = "step";
/// The prefix of the parts that hold each seat's notes, by seat.
const NOTES: &str = "notes";
/// The prefix of the parts that hold each spectator's notes, by user ID.
const SPECTATOR_NOTES: &str = "spectatorNotes";
/// The key of the part that holds a game's start: its players and its setup.
const GAME_START: &str = "game/start";
/// Where the head of a table with a game holds the game's start: the game's players, and the setup
/// that the game began from. The start part holds them by their last key.
const START_PATHS: [&[&str]; 2] = [
    &["phase", "snapshot", "players"],
    &["phase", "snapshot", "game", "setup"],
];

/// What a save writes: the table's head, and the changes to its parts.
pub struct Encoded {
    pub head: String,
    pub changes: PartChanges,
}

/// A digest of a part's value, to tell which parts changed since the last save.
pub type PartDigest = [u8; 32];

pub fn digest(value: &str) -> PartDigest {
    Sha256::digest(value.as_bytes()).into()
}

fn key(prefix: &str, entry: impl std::fmt::Display) -> String {
    format!("{prefix}/{entry}")
}

/// What the database holds of a table's parts, which tells a save what to write. Chat and steps
/// only grow, so a save writes the entries after the saved ones. Notes and the game's start are
/// replaced as a whole, so a save compares each with what it saved.
#[derive(Clone, Debug, Default)]
pub struct SavedParts {
    chat: Tail,
    steps: Tail,
    /// The digests of the saved parts that a save replaces as a whole, by key.
    replaced: HashMap<String, PartDigest>,
    /// The bytes of those parts' keys and values.
    replaced_bytes: usize,
}

/// Whether a part is replaced as a whole when it changes, rather than one entry of a list.
fn replaced(key: &str, prefix: &str) -> bool {
    key == GAME_START || prefix == NOTES || prefix == SPECTATOR_NOTES
}

/// The saved entries of a list that only grows.
#[derive(Clone, Debug, Default)]
struct Tail {
    count: usize,
    /// The digest of the last saved entry, to tell that the list still continues it.
    last: Option<PartDigest>,
    /// The bytes of the saved entries' keys and values.
    bytes: usize,
}

impl SavedParts {
    /// What the database holds, from the parts that it loaded.
    pub fn of(parts: &[(String, String)]) -> Self {
        let mut saved = Self::default();
        let mut lists: HashMap<&str, BTreeMap<usize, &str>> = HashMap::new();
        for (key, value) in parts {
            let Some((prefix, entry)) = key.split_once('/') else {
                continue;
            };
            if replaced(key, prefix) {
                saved.replaced.insert(key.clone(), digest(value));
                saved.replaced_bytes += key.len() + value.len();
            } else if let Ok(index) = entry.parse() {
                lists.entry(prefix).or_default().insert(index, value);
            }
        }
        for (prefix, tail) in [(CHAT, &mut saved.chat), (STEP, &mut saved.steps)] {
            let entries = lists.remove(prefix).unwrap_or_default();
            *tail = Tail {
                count: entries.len(),
                last: entries.values().next_back().map(|value| digest(value)),
                bytes: entries
                    .iter()
                    .map(|(index, value)| key(prefix, index).len() + value.len())
                    .sum(),
            };
        }
        saved
    }
}

/// Adds to `changes` the entries of a list that only grows, of length `len`, that the database
/// does not hold. A list that does not continue the saved one is rewritten. Returns what the
/// database holds after the save.
fn grow(
    prefix: &str,
    len: usize,
    saved: &Tail,
    part: impl Fn(usize) -> Result<String>,
    changes: &mut PartChanges,
) -> Result<Tail> {
    let continues = len >= saved.count
        && match saved.count.checked_sub(1) {
            None => true,
            Some(last) => Some(digest(&part(last)?)) == saved.last,
        };
    let mut tail = if continues {
        saved.clone()
    } else {
        changes
            .removed
            .extend((len..saved.count).map(|index| key(prefix, index)));
        Tail::default()
    };
    for index in tail.count..len {
        let (key, value) = (key(prefix, index), part(index)?);
        tail.bytes += key.len() + value.len();
        tail.last = Some(digest(&value));
        changes.written.push((key, value));
    }
    tail.count = len;
    Ok(tail)
}

/// Validates a table, and encodes what saving it over `saved` writes. Returns what the database
/// holds after the save. The table's lists are taken out while its head is encoded, then put back.
pub fn encode(table: &mut TableSnapshot, saved: &SavedParts) -> Result<(Encoded, SavedParts)> {
    table.validate()?;
    let chat = std::mem::take(&mut table.chat);
    let game = table.game_mut().map(|snapshot| {
        (
            snapshot.game.take_steps(),
            std::mem::take(&mut snapshot.notes),
            std::mem::take(&mut snapshot.spectator_notes),
        )
    });
    let encoded = encode_parts(table, &chat, game.as_ref(), saved);
    table.chat = chat;
    if let (Some(snapshot), Some((steps, notes, spectator_notes))) = (table.game_mut(), game) {
        snapshot.game.put_steps(steps);
        snapshot.notes = notes;
        snapshot.spectator_notes = spectator_notes;
    }
    encoded
}

/// A game's lists that `encode` takes out of it: its steps, each seat's notes, and each
/// spectator's notes.
type GameLists = (Steps, Vec<Vec<String>>, BTreeMap<UserId, NoteOwner>);

/// Removes a game's start from a table's head, and returns it as the start part's value. A table
/// without a game has none.
fn take_start(head: &mut Value) -> Result<Option<String>> {
    if head.pointer("/phase/snapshot").is_none() {
        return Ok(None);
    }
    let mut start = Map::new();
    for path in START_PATHS {
        let (name, parent) = path.split_last().context("Empty game start path")?;
        let removed = head
            .pointer_mut(&format!("/{}", parent.join("/")))
            .and_then(Value::as_object_mut)
            .and_then(|object| object.remove(*name))
            .with_context(|| format!("The checkpoint head has no game {name}"))?;
        start.insert((*name).to_owned(), removed);
    }
    Ok(Some(serde_json::to_string(&start)?))
}

/// Puts a game's start back into a table's head.
fn put_start(head: &mut Value, start: &str) -> Result<()> {
    let mut start: Map<String, Value> = serde_json::from_str(start)?;
    for path in START_PATHS {
        let (name, parent) = path.split_last().context("Empty game start path")?;
        let object = head
            .pointer_mut(&format!("/{}", parent.join("/")))
            .and_then(Value::as_object_mut)
            .context("A checkpoint has a game start but no game")?;
        ensure!(
            !object.contains_key(*name),
            "The checkpoint head holds the game {name}"
        );
        let value = start
            .remove(*name)
            .with_context(|| format!("The game start has no {name}"))?;
        object.insert((*name).to_owned(), value);
    }
    ensure!(start.is_empty(), "The game start has unknown fields");
    Ok(())
}

/// Encodes a table whose lists `encode` took out of it.
fn encode_parts(
    head: &TableSnapshot,
    chat: &[TableChat],
    game: Option<&GameLists>,
    saved: &SavedParts,
) -> Result<(Encoded, SavedParts)> {
    let mut head = serde_json::to_value(head)?;
    let start = take_start(&mut head)?;
    let head = serde_json::to_string(&head)?;
    let mut changes = PartChanges::default();
    let chat = grow(
        CHAT,
        chat.len(),
        &saved.chat,
        |index| Ok(serde_json::to_string(&chat[index])?),
        &mut changes,
    )?;
    let no_steps = Steps::default();
    let (steps, notes, spectator_notes) = match game {
        Some((steps, notes, spectator_notes)) => (steps, notes.as_slice(), Some(spectator_notes)),
        None => (&no_steps, &[][..], None),
    };
    let steps = grow(
        STEP,
        steps.len(),
        &saved.steps,
        |index| steps.part(index),
        &mut changes,
    )?;
    let mut replaced_parts = Vec::new();
    replaced_parts.extend(start.map(|start| (GAME_START.to_owned(), start)));
    for (seat, notes) in notes.iter().enumerate() {
        replaced_parts.push((key(NOTES, seat), serde_json::to_string(notes)?));
    }
    for (user, owner) in spectator_notes.into_iter().flatten() {
        replaced_parts.push((
            key(SPECTATOR_NOTES, user.get()),
            serde_json::to_string(owner)?,
        ));
    }
    let mut after = SavedParts {
        chat,
        steps,
        ..SavedParts::default()
    };
    for (key, value) in replaced_parts {
        let part = digest(&value);
        after.replaced_bytes += key.len() + value.len();
        if saved.replaced.get(&key) != Some(&part) {
            changes.written.push((key.clone(), value));
        }
        after.replaced.insert(key, part);
    }
    changes.removed.extend(
        saved
            .replaced
            .keys()
            .filter(|key| !after.replaced.contains_key(*key))
            .cloned(),
    );
    let size = head.len() + after.chat.bytes + after.steps.bytes + after.replaced_bytes;
    ensure!(
        size <= MAX_CHECKPOINT_BYTES,
        "Checkpoint exceeds the durable state limit"
    );
    Ok((Encoded { head, changes }, after))
}

/// The entries of a list that parts hold by position, in order.
fn positional<'a>(prefix: &str, entries: Vec<(&str, &'a str)>) -> Result<Vec<&'a str>> {
    let mut indexed = entries
        .into_iter()
        .map(|(index, part)| Ok((index.parse::<usize>()?, part)))
        .collect::<Result<Vec<_>>>()?;
    indexed.sort_unstable_by_key(|(index, _)| *index);
    ensure!(
        indexed
            .iter()
            .enumerate()
            .all(|(position, (index, _))| position == *index),
        "Checkpoint parts {prefix} have a gap"
    );
    Ok(indexed.into_iter().map(|(_, part)| part).collect())
}

/// Rebuilds a table from its head and parts.
pub fn decode(head: &str, parts: &[(String, String)]) -> Result<TableSnapshot> {
    ensure!(head.len() <= MAX_CHECKPOINT_BYTES, "Oversized checkpoint");
    let mut head: Value = serde_json::from_str(head)?;
    if let Some((_, start)) = parts.iter().find(|(key, _)| key == GAME_START) {
        put_start(&mut head, start)?;
    } else {
        ensure!(
            head.pointer("/phase/snapshot").is_none(),
            "A checkpoint with a game has no game start"
        );
    }
    let upgraded;
    let parts = if head["format"] == FORMAT {
        parts
    } else {
        let mut owned = parts.to_vec();
        upgrade(&mut head, &mut owned)?;
        upgraded = owned;
        &upgraded
    };
    let mut table: TableSnapshot = serde_json::from_value(head)?;
    let mut grouped: HashMap<&str, Vec<(&str, &str)>> = HashMap::new();
    for (key, part) in parts.iter().filter(|(key, _)| key != GAME_START) {
        let (prefix, entry) = key
            .split_once('/')
            .with_context(|| format!("Invalid checkpoint part {key}"))?;
        grouped
            .entry(prefix)
            .or_default()
            .push((entry, part.as_str()));
    }
    let mut take = |prefix| grouped.remove(prefix).unwrap_or_default();
    ensure!(table.chat.is_empty(), "The checkpoint head holds chat");
    table.chat = positional(CHAT, take(CHAT))?
        .into_iter()
        .map(serde_json::from_str::<TableChat>)
        .collect::<Result<_, _>>()?;
    let (steps, notes, spectator_notes) = (take(STEP), take(NOTES), take(SPECTATOR_NOTES));
    if let Some(snapshot) = table.game_mut() {
        ensure!(
            snapshot.notes.is_empty() && snapshot.spectator_notes.is_empty(),
            "The checkpoint head holds notes"
        );
        snapshot.game.restore_steps(&positional(STEP, steps)?)?;
        snapshot.notes = positional(NOTES, notes)?
            .into_iter()
            .map(serde_json::from_str)
            .collect::<Result<_, _>>()?;
        snapshot.spectator_notes = spectator_notes
            .into_iter()
            .map(|(user, part)| {
                Ok((
                    UserId::try_from(user.parse::<i32>()?)?,
                    serde_json::from_str::<NoteOwner>(part)?,
                ))
            })
            .collect::<Result<_>>()?;
    } else if !(steps.is_empty() && notes.is_empty() && spectator_notes.is_empty()) {
        bail!("A pregame checkpoint has game parts");
    }
    ensure!(
        grouped.is_empty(),
        "Unknown checkpoint parts: {:?}",
        grouped.keys().collect::<Vec<_>>()
    );
    table.validate()?;
    Ok(table)
}

/// Rewrites a table's head and parts in one format into the next one.
type Upgrade = fn(&mut Value, &mut [(String, String)]) -> Result<()>;

/// The formats that older servers wrote, each with the format after it and the upgrade between
/// them. A graceful restart keeps the live tables that the deployed server saved, so remove a step
/// only once no deployed server writes its format. Format 21 is the oldest that a server reads.
const UPGRADES: &[(&str, &str, Upgrade)] = &[
    ("hanabi-live-21", "hanabi-live-22", no_replay_deal),
    ("hanabi-live-22", "hanabi-live-23", format_23),
    ("hanabi-live-23", "hanabi-live-24", without_speedrun),
];

/// Format 21 let a table replay the deal of a finished game, with the game in `extra.replay` and
/// its seed, actions, characters, and player count in the other `extra.custom*` fields. Format 22
/// has no such deal. A replay of a saved or imported game keeps its `customSeed`.
#[expect(
    clippy::unnecessary_wraps,
    reason = "every upgrade step has the `Upgrade` signature"
)]
fn no_replay_deal(head: &mut Value, _: &mut [(String, String)]) -> Result<()> {
    if let Some(Value::Object(extra)) = head.get_mut("extra") {
        if extra.remove("replay").is_some() {
            extra.insert("customSeed".into(), Value::Null);
        }
        for key in ["customActions", "customCharacters", "customNumPlayers"] {
            extra.remove(key);
        }
    }
    Ok(())
}

/// Format 23 has no Detrimental Characters and room for at most 5 players.
fn format_23(head: &mut Value, parts: &mut [(String, String)]) -> Result<()> {
    without_characters(head, parts)?;
    at_most_max_players(head);
    Ok(())
}

/// Format 22 let a table have room for 6 players. Such a table now has room for `MAX_PLAYERS`. A
/// table that has more players than that still cannot be read.
fn at_most_max_players(head: &mut Value) {
    if let Some(max_players) = head.get_mut("max_players")
        && max_players
            .as_u64()
            .is_some_and(|count| count > hanabi_protocol::MAX_PLAYERS as u64)
    {
        *max_players = hanabi_protocol::MAX_PLAYERS.into();
    }
}

/// Format 22 kept the Detrimental Characters option and each game's characters. The server no
/// longer has their rules, so a table that uses them cannot be read.
fn without_characters(head: &mut Value, _: &mut [(String, String)]) -> Result<()> {
    fn remove(value: &mut Value) -> Result<()> {
        match value {
            Value::Object(fields) => {
                ensure!(
                    fields
                        .remove("detrimentalCharacters")
                        .is_none_or(|on| on == false),
                    "Detrimental Characters were removed"
                );
                fields.values_mut().try_for_each(remove)
            }
            Value::Array(items) => items.iter_mut().try_for_each(remove),
            _ => Ok(()),
        }
    }
    remove(head)?;
    if let Some(Value::Object(setup)) = head.pointer_mut("/phase/snapshot/game/setup") {
        ensure!(
            setup
                .remove("characters")
                .is_none_or(|characters| characters.is_null()),
            "Detrimental Characters were removed"
        );
    }
    Ok(())
}

/// Format 23 kept the Speedrun option. The server no longer has its rules, so a speedrun table
/// cannot be read.
fn without_speedrun(head: &mut Value, _: &mut [(String, String)]) -> Result<()> {
    match head {
        Value::Object(fields) => {
            ensure!(
                fields.remove("speedrun").is_none_or(|on| on == false),
                "Speedruns were removed"
            );
            fields
                .values_mut()
                .try_for_each(|value| without_speedrun(value, &mut []))
        }
        Value::Array(items) => items
            .iter_mut()
            .try_for_each(|value| without_speedrun(value, &mut [])),
        _ => Ok(()),
    }
}

/// Rewrites a table that an older server saved, one format at a time, into the current format.
/// `head` holds the game's start.
fn upgrade(head: &mut Value, parts: &mut [(String, String)]) -> Result<()> {
    while head["format"] != FORMAT {
        let (_, next, step) = UPGRADES
            .iter()
            .find(|(format, ..)| head["format"] == *format)
            .with_context(|| format!("Unknown checkpoint format {}", head["format"]))?;
        step(head, parts)?;
        head["format"] = (*next).into();
        if let Some(snapshot) = head.pointer_mut("/phase/snapshot") {
            snapshot["format"] = (*next).into();
        }
    }
    Ok(())
}

/// Whether a head is in an older format, which `decode` upgrades. Every part of an upgraded table
/// must be saved again, since a part that the upgrade changed can come before one that it did not.
pub fn is_outdated(head: &str) -> bool {
    serde_json::from_str::<Value>(head).map_or(true, |head| head["format"] != FORMAT)
}

/// What a save changes among a table's parts.
#[derive(Default)]
pub struct PartChanges {
    /// New or changed parts, by key.
    pub written: Vec<(String, String)>,
    pub removed: Vec<String>,
}
