//! How a live table is stored: a head, which is the table's JSON without its game's start and with
//! its growing lists left empty, and parts, which hold the rest. The game's start (its players and
//! its setup) does not change once the game begins, so it has a part of its own; the lists have one
//! part per entry. A save writes the head and only the parts that changed: the new chat messages
//! and game steps, and the notes and game start that differ.

use crate::{
    game::Steps,
    model::{NoteOwner, TableChat, TableSnapshot},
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
type PartDigest = [u8; 32];

fn digest(value: &str) -> PartDigest {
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

/// What a save changes among a table's parts.
#[derive(Default)]
pub struct PartChanges {
    /// New or changed parts, by key.
    pub written: Vec<(String, String)>,
    pub removed: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::tests::{pregame, terminal};
    use hanabi_protocol::TableId;
    use serde_json::json;
    use time::OffsetDateTime;

    #[test]
    fn checkpoints_round_trip_as_a_head_and_parts() -> Result<()> {
        let mut table = pregame(TableId::new(1).unwrap());
        terminal(&mut table)?;
        table.convert_to_replay()?;
        let owner = NoteOwner {
            name: "Spectator".into(),
            notes: vec![String::new(); 55],
        };
        table
            .game_mut()
            .unwrap()
            .spectator_notes
            .insert(UserId::new(3).unwrap(), owner.clone());
        table.game_mut().unwrap().notes[1][2] = "note".into();
        table.chat.push(TableChat {
            id: Some(7),
            user: Some(UserId::new(1).unwrap()),
            message: hanabi_protocol::ChatMessage::public(
                "hello",
                hanabi_protocol::ChatAuthor::User {
                    username: "Alice".into(),
                },
                hanabi_protocol::Timestamp::from(OffsetDateTime::now_utc()),
            )
            .into(),
        });
        let expected = serde_json::to_value(&table)?;
        let (encoded, _) = encode(&mut table, &SavedParts::default())?;
        ensure!(
            serde_json::to_value(&table)? == expected,
            "Encoding did not put the table's lists back"
        );
        let parts = encoded.changes.written.clone();
        for key in [
            "chat/0",
            "step/0",
            "notes/1",
            "spectatorNotes/3",
            "game/start",
        ] {
            ensure!(
                parts.iter().any(|(part, _)| part == key),
                "Missing part {key}"
            );
        }
        ensure!(!encoded.head.contains("hello"), "The head kept the chat");
        let head: Value = serde_json::from_str(&encoded.head)?;
        ensure!(
            head["phase"]["snapshot"].get("players").is_none()
                && head["phase"]["snapshot"]["game"].get("setup").is_none(),
            "The head kept the game's start"
        );
        let decoded = decode(&encoded.head, &parts)?;
        ensure!(serde_json::to_value(&decoded)? == expected);
        // The head cannot hold a list, and parts cannot have gaps.
        let inline = serde_json::to_string(&table)?;
        ensure!(decode(&inline, &[]).is_err());
        let gap = parts
            .iter()
            .filter(|(key, _)| key != "step/0")
            .cloned()
            .collect::<Vec<_>>();
        ensure!(decode(&encoded.head, &gap).is_err());
        let mut invalid = parts.clone();
        invalid.push(("spectatorNotes/not-a-user".into(), json!(owner).to_string()));
        ensure!(decode(&encoded.head, &invalid).is_err());
        Ok(())
    }
    #[test]
    fn heads_with_the_deployed_custom_seed_decode_and_new_heads_omit_it() -> Result<()> {
        let mut table = pregame(TableId::new(1).unwrap());
        let (encoded, _) = encode(&mut table, &SavedParts::default())?;
        let mut head: Value = serde_json::from_str(&encoded.head)?;
        ensure!(
            head["extra"].get("customSeed").is_none(),
            "An encoded head wrote customSeed"
        );
        for seed in [json!(null), json!("p2v0s1")] {
            head["extra"]["customSeed"] = seed;
            decode(&head.to_string(), &encoded.changes.written)?;
        }
        Ok(())
    }
    #[test]
    fn saves_write_only_new_entries_and_rewrite_lists_that_do_not_continue() -> Result<()> {
        let mut table = pregame(TableId::new(1).unwrap());
        terminal(&mut table)?;
        table.convert_to_replay()?;
        let message = |id: i32| TableChat {
            id: Some(id),
            user: Some(UserId::new(1).unwrap()),
            message: hanabi_protocol::ChatMessage::public(
                format!("message {id}"),
                hanabi_protocol::ChatAuthor::User {
                    username: "Alice".into(),
                },
                hanabi_protocol::Timestamp::from(OffsetDateTime::now_utc()),
            )
            .into(),
        };
        let keys = |encoded: &Encoded| {
            encoded
                .changes
                .written
                .iter()
                .map(|(key, _)| key.clone())
                .collect::<Vec<_>>()
        };
        table.chat = vec![message(1), message(2)];
        let (_, saved) = encode(&mut table, &SavedParts::default())?;
        table.chat.push(message(3));
        let (grown, saved) = encode(&mut table, &saved)?;
        ensure!(
            keys(&grown) == ["chat/2"] && grown.changes.removed.is_empty(),
            "A new message rewrote other parts: {:?}",
            keys(&grown)
        );
        let (unchanged, _) = encode(&mut table, &saved)?;
        ensure!(
            unchanged.changes.written.is_empty(),
            "An unchanged table rewrote parts"
        );
        table.chat.remove(0);
        let (rewritten, _) = encode(&mut table, &saved)?;
        ensure!(
            keys(&rewritten) == ["chat/0", "chat/1"] && rewritten.changes.removed == ["chat/2"],
            "A chat that does not continue the saved one was not rewritten: {:?}",
            keys(&rewritten)
        );
        Ok(())
    }
}
