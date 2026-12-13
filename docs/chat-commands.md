# Hanab Live Chat Commands

If you need general help with the website, then read the
[features page](features.md). If you need the list of chat commands, read on.
Chat commands work only on the website, not from Discord.

## General Commands

| Command                                         | Description                                                                                                                        |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `/help`                                         | Get the link for the [Hanab Live Manual & List of Features](https://github.com/Hanabi-Live/hanabi-live/blob/main/docs/features.md) |
| `/bga`                                          | Get the link for the [Board Game Arena transition guide](https://github.com/hanabi/hanabi.github.io/blob/main/misc/BGA.md)         |
| `/discord`                                      | Get the link for the [Discord server](https://discord.gg/FADvkJp)                                                                  |
| `/doc`                                          | Get the link for the [H-Group reference document](https://hanabi.github.io/reference)                                              |
| `/new`                                          | Get the link for the [H-Group beginner's guide](https://hanabi.github.io/beginner)                                                 |
| `/path`                                         | Get the link for the [H-Group level summary](https://hanabi.github.io/learning-path#level-summary)                                 |
| `/random [max]` or `/random [min] [max]`        | Get a random integer (the minimum is 1 if you do not give one)                                                                     |
| `/replay [game ID] [turn]`                      | Generate a link to a replay so that you can share it with others                                                                   |
| `/rules`                                        | Get the link for the [Community Guidelines](https://github.com/Hanabi-Live/hanabi-live/blob/main/docs/community-guidelines.md)     |
| `/sin`                                          | Show a reminder to not make the same mistake twice                                                                                 |
| `/commands`                                     | Show a list of the available commands and the link to this page                                                                    |
| `/pm [username] [msg]` or `/w [username] [msg]` | Send a private message                                                                                                             |
| `/pmhistory [username] [amount]`                | Show recent private messages with a player (default 5, maximum 100)                                                                |
| `/pmhistory [amount]`                           | Show recent private messages with anyone (default 5, maximum 100)                                                                  |
| `/r [msg]`                                      | Reply to a private message                                                                                                         |
| `/shrug`                                        | Replace the chat box text with `¯\_(ツ)_/¯`, ready to send                                                                         |
| `/friend [username]`                            | Add someone to your friends list                                                                                                   |
| `/friends`                                      | Show a list of all your friends                                                                                                    |
| `/unfriend [username]`                          | Remove someone from your friends list                                                                                              |
| `/link [username]`                              | Add someone to your linked accounts                                                                                                |
| `/links`                                        | Show a list of all your linked accounts                                                                                            |
| `/unlink [username]`                            | Remove someone from your linked accounts                                                                                           |
| `/block [username]`                             | Stop someone from joining or spectating your tables or messaging you                                                               |
| `/blocked`                                      | Show a list of everyone you have blocked                                                                                           |
| `/unblock [username]`                           | Remove someone from your blocked list                                                                                              |
| `/tagsearch [tag]`                              | Search through all games for a specific tag                                                                                        |
| `/token`                                        | Get a token (valid for one day) that tells another site who you are                                                                |
| `/uptime`                                       | Get how long the server has been online                                                                                            |

## Pre-game Commands (table-owner-only)

| Command                              | Description                                                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `/impostor`                          | Randomly tells one of the players they are an impostor and the others they are crewmates                                       |
| `/kick [username]`                   | Remove a player from the table                                                                                                 |
| `/split [username1] [username2] ...` | Move specified players to a new lobby with the same settings. The first player in the list becomes the owner of the new lobby. |
| `/splitauto`, `/autosplit`, or `/sa` | Automatically split players into two lobbies based on total game count                                                         |

## Pre-game Commands

| Command                                    | Description                                                                                                                                                                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/setvariant [variant]` or `/sv [variant]` | Change the variant of the current game to the variant with this name, such as "Black & Rainbow (6 Suits)", or to the first variant whose name starts with it. A player who is not the table owner proposes the variant to the owner. |

## Pre-game, Game, and Replay Commands

| Command                                     | Description                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/setleader [username]` or `/sl [username]` | Change the owner/leader of the game                                                                                                                                                                                                                                                                                                                                                           |
| `/findvariant` or `/fv`                     | Show the curated variants in which no one here has the max score. If there is none, show the variants that everyone here needs for an achievement. If there is none, show the 5 variants that are played the most on the site and in which no one here has the max score. Pick one, or a random one: the table owner sets it before the game starts, and anyone else suggests it in the chat. |

## Game or Replay Commands

| Command        | Description                                                       |
| -------------- | ----------------------------------------------------------------- |
| `/tag [tag]`   | Tag this game with a word or phrase so that you can find it later |
| `/untag [tag]` | Delete a tag that you added to the game                           |
| `/seed`        | Show the seed of this game (after it ends)                        |
| `/id`          | Show the database ID of this game (after it ends)                 |

## Replay Commands

| Command | Description                                                                             |
| ------- | --------------------------------------------------------------------------------------- |
| `/copy` | Copy the current game (and hypothetical, if any) to your clipboard as a URL for sharing |
| `/tags` | Show all of the tags for this game                                                      |
