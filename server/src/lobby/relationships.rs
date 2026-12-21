use super::{Effect, Publication, notice};
use crate::accounts::normalize_string;
use crate::errors::CommandResult;
use crate::transport::{Identity, Outgoing};
use anyhow::Result;
use hanabi_protocol::{UserId, Username};
use sqlx::PgPool;

/// A list of other users that a user keeps.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Relation {
    Friend,
    Link,
    Block,
}

/// The users on `id`'s list, by name.
async fn names(pool: &PgPool, relation: Relation, id: UserId) -> Result<Vec<Username>> {
    let id = id.get();
    let names = match relation {
        Relation::Friend => {
            sqlx::query_scalar!(
                "SELECT u.username FROM user_friends f JOIN users u ON u.id=f.friend_id
                 WHERE f.user_id=$1 ORDER BY LOWER(u.username) COLLATE \"C\"",
                id
            )
            .fetch_all(pool)
            .await?
        }
        Relation::Link => {
            sqlx::query_scalar!(
                "SELECT u.username FROM user_linkages l JOIN users u ON u.id=l.linked_id
                 WHERE l.user_id=$1 ORDER BY LOWER(u.username) COLLATE \"C\"",
                id
            )
            .fetch_all(pool)
            .await?
        }
        Relation::Block => {
            sqlx::query_scalar!(
                "SELECT u.username FROM user_blocks b JOIN users u ON u.id=b.blocked_id
                 WHERE b.user_id=$1 ORDER BY LOWER(u.username) COLLATE \"C\"",
                id
            )
            .fetch_all(pool)
            .await?
        }
    };
    Ok(names.into_iter().map(Username::from).collect())
}

pub async fn friends(pool: &PgPool, id: UserId) -> Result<Vec<Username>> {
    names(pool, Relation::Friend, id).await
}

/// The users whom `id` has blocked.
pub async fn blocked(pool: &PgPool, id: UserId) -> Result<Vec<Username>> {
    names(pool, Relation::Block, id).await
}

/// Adds `target` to `id`'s list, or removes it. Returns whether the list changed. The primary key
/// of the list keeps concurrent changes apart.
pub async fn change(
    pool: &PgPool,
    relation: Relation,
    id: UserId,
    target: UserId,
    add: bool,
) -> Result<bool> {
    let (id, target) = (id.get(), target.get());
    let result =
        match (relation, add) {
            (Relation::Friend, true) => sqlx::query!(
                "INSERT INTO user_friends(user_id,friend_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
                id,
                target
            )
            .execute(pool)
            .await?,
            (Relation::Friend, false) => {
                sqlx::query!(
                    "DELETE FROM user_friends WHERE user_id=$1 AND friend_id=$2",
                    id,
                    target
                )
                .execute(pool)
                .await?
            }
            (Relation::Link, true) => sqlx::query!(
                "INSERT INTO user_linkages(user_id,linked_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
                id,
                target
            )
            .execute(pool)
            .await?,
            (Relation::Link, false) => {
                sqlx::query!(
                    "DELETE FROM user_linkages WHERE user_id=$1 AND linked_id=$2",
                    id,
                    target
                )
                .execute(pool)
                .await?
            }
            (Relation::Block, true) => sqlx::query!(
                "INSERT INTO user_blocks(user_id,blocked_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
                id,
                target
            )
            .execute(pool)
            .await?,
            (Relation::Block, false) => {
                sqlx::query!(
                    "DELETE FROM user_blocks WHERE user_id=$1 AND blocked_id=$2",
                    id,
                    target
                )
                .execute(pool)
                .await?
            }
        };
    Ok(result.rows_affected() != 0)
}

/// Whether `user` and any of `others` have blocked each other, in either direction.
pub async fn blocked_between(pool: &PgPool, user: UserId, others: &[UserId]) -> Result<bool> {
    if others.is_empty() {
        return Ok(false);
    }
    let others = others.iter().map(|other| other.get()).collect::<Vec<_>>();
    Ok(sqlx::query_scalar!(
        "SELECT EXISTS(SELECT 1 FROM user_blocks
         WHERE (user_id=$1 AND blocked_id=ANY($2)) OR (blocked_id=$1 AND user_id=ANY($2))) AS \"value!\"",
        user.get(),
        &others
    )
    .fetch_one(pool)
    .await?)
}

/// Everyone who has blocked, or was blocked by, `id`.
pub async fn block_relations(pool: &PgPool, id: UserId) -> Result<Vec<UserId>> {
    sqlx::query_scalar!(
        "SELECT blocked_id AS \"id!\" FROM user_blocks WHERE user_id=$1
         UNION SELECT user_id FROM user_blocks WHERE blocked_id=$1",
        id.get()
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(|id| Ok(UserId::try_from(id)?))
    .collect()
}

/// A change to who the caller has as a friend, a linked account, or a blocked user. Each is also a
/// chat command, which the messages name.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Change {
    Friend,
    Unfriend,
    Link,
    Unlink,
    Block,
    Unblock,
}

impl Change {
    /// The chat command that makes the change.
    const fn verb(self) -> &'static str {
        match self {
            Self::Friend => "friend",
            Self::Unfriend => "unfriend",
            Self::Link => "link",
            Self::Unlink => "unlink",
            Self::Block => "block",
            Self::Unblock => "unblock",
        }
    }

    /// The list that the change is to, and whether it adds to it.
    const fn parts(self) -> (Relation, bool) {
        match self {
            Self::Friend => (Relation::Friend, true),
            Self::Unfriend => (Relation::Friend, false),
            Self::Link => (Relation::Link, true),
            Self::Unlink => (Relation::Link, false),
            Self::Block => (Relation::Block, true),
            Self::Unblock => (Relation::Block, false),
        }
    }
}

/// Tells the caller which accounts they have linked.
pub async fn linked_list(pool: &PgPool, caller: &Identity) -> CommandResult<Vec<Effect>> {
    let names = names(pool, Relation::Link, caller.user).await?;
    let message = if names.is_empty() {
        "Currently, you do not have any linked accounts.".into()
    } else {
        let names: Vec<String> = names.iter().map(ToString::to_string).collect();
        format!("Currently linked accounts: {}", names.join(", "))
    };
    Ok(vec![notice(&caller.name, &message)])
}

pub async fn relationship(
    pool: &PgPool,
    caller: &Identity,
    change: Change,
    name: &str,
) -> CommandResult<Vec<Effect>> {
    let verb = change.verb();
    let normalized = normalize_string(name);
    ensure_or_reject!(
        !name.is_empty(),
        "The format of the /{verb} command is: /{verb} [username]"
    );
    ensure_or_reject!(
        normalized != caller.normalized_name,
        "You cannot {verb} yourself."
    );
    let target = crate::accounts::user_id(pool, name).await?;
    let Some(target) = target.map(UserId::try_from).transpose()? else {
        reject!("{}", crate::accounts::unknown_user(name));
    };
    let (relation, add) = change.parts();
    if !self::change(pool, relation, caller.user, target, add).await? {
        match (relation, add) {
            (Relation::Friend, true) => reject!("\"{name}\" is already your friend."),
            (Relation::Friend, false) => {
                reject!("\"{name}\" is not your friend, so you cannot unfriend them.")
            }
            (Relation::Link, true) => reject!("\"{name}\" is already linked to your account."),
            (Relation::Link, false) => {
                reject!("\"{name}\" is not linked to your account, so you cannot unlink them.")
            }
            (Relation::Block, true) => reject!("\"{name}\" is already blocked."),
            (Relation::Block, false) => {
                reject!("\"{name}\" is not blocked, so you cannot unblock them.")
            }
        }
    }
    if relation == Relation::Block {
        return block(pool, caller, target, name, add).await;
    }
    let friend = relation == Relation::Friend;
    let message = format!(
        "Successfully {} \"{name}\" {} your {}.",
        if add { "added" } else { "removed" },
        if add { "to" } else { "from" },
        if friend {
            "friends list"
        } else {
            "linked users"
        }
    );
    let mut effects = vec![notice(&caller.name, &message)];
    if friend {
        effects.push(Effect::to_self(Outgoing::new(
            hanabi_protocol::event::FRIENDS,
            hanabi_protocol::Friends {
                friends: friends(pool, caller.user).await?,
            },
        )));
    }
    Ok(effects)
}

/// The effects of a block or an unblock.
async fn block(
    pool: &PgPool,
    caller: &Identity,
    target: UserId,
    name: &str,
    add: bool,
) -> CommandResult<Vec<Effect>> {
    let message = if add {
        format!(
            "Successfully blocked \"{name}\". You can no longer join or spectate each other's tables or send each other private messages."
        )
    } else {
        format!("Successfully unblocked \"{name}\".")
    };
    Ok(vec![
        notice(&caller.name, &message),
        Effect::to_self(Outgoing::new(
            hanabi_protocol::event::BLOCKED,
            hanabi_protocol::Blocked {
                blocked: blocked(pool, caller.user).await?,
            },
        )),
        Publication::BlocksChanged {
            user_id: caller.user,
            target_id: target,
            // The other user may have blocked this one too.
            blocked: blocked_between(pool, caller.user, &[target]).await?,
        }
        .into(),
    ])
}
