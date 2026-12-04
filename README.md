<!-- markdownlint-disable MD041 -->

<p align="center">
  <img src="https://github.com/Hanabi-Live/hanabi-live/raw/main/public/img/logos/2.png" height=200 alt="Logo" title="Logo">
</p>

## Description

- This is the source code for [Hanab Live](http://hanab.live/), a website that
  allows people to play a cooperative card game online. It is similar to the
  card game [Hanabi](https://boardgamegeek.com/boardgame/98778/hanabi).
- This project has no affiliation with the card game Hanabi,
  [Antoine Bauza](https://en.wikipedia.org/wiki/Antoine_Bauza) (the creator of
  Hanabi), or any of the real-life publishers of the game (of which there are
  many).
- The client is programmed in [TypeScript](https://www.typescriptlang.org/). It
  is located in the [`packages`](packages) directory, in `client` and the
  `client-*` packages.
  - A lot of the code was originally taken from
    [Keldon Jones'](https://web.archive.org/web/20260813173811/http://keldon.net/)
    implementation of the game. (His site no longer exists.)
- The server is programmed in [Rust](https://www.rust-lang.org/). It is located
  in the [`server`](server) subdirectory.
  - It uses a [PostgreSQL](https://www.postgresql.org/) database to store
    information about users, live games, and completed games.
- The core game logic is located in the [`packages/game`](packages/game)
  directory for TypeScript consumers and [`server/engine`](server/engine) for
  the native server.

## Discord

Find teammates to play games with at
[the Discord server](https://discord.gg/FADvkJp). We also discuss code changes
there.

## List of Variants

Hanab Live is different from normal Hanabi in that it implements
[many special variants](https://github.com/Hanabi-Live/hanabi-live/tree/main/docs/variants.md),
in which the rules are changed to make the game more difficult.

## List of Features

See the
[features documentation](https://github.com/Hanabi-Live/hanabi-live/tree/main/docs/features.md).

## Installation

See the
[installation documentation](https://github.com/Hanabi-Live/hanabi-live/tree/main/docs/install.md).

## Credits

- [Antoine Bauza](https://en.wikipedia.org/wiki/Antoine_Bauza) created Hanabi,
  which was the inspiration for this website. If you enjoy playing online, then
  you should purchase a physical copy of the game, since he will presumably
  receive a portion of the proceeds.
- [Keldon Jones](https://web.archive.org/web/20260813173811/http://keldon.net/)
  was the original creator of the slick client-side user interface.
- [Hyphen-ated](https://github.com/Hyphen-ated/) coded many useful add-on
  features for Keldon's site that are integrated into Hanab Live.
