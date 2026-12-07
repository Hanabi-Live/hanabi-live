-- Check the constraints that migration 270 added. Validation scans "games" (1.95 million rows on
-- 2026-12-06) and "game_participants", but does not block reads or writes.

ALTER TABLE games
    VALIDATE CONSTRAINT games_num_players_check,
    VALIDATE CONSTRAINT games_score_check,
    VALIDATE CONSTRAINT games_num_turns_check,
    VALIDATE CONSTRAINT games_ending_seat_range_check;

ALTER TABLE game_participants VALIDATE CONSTRAINT game_participants_seat_check;
