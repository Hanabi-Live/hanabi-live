-- Check the constraints that migration 218 added. This does not block reads or writes.
ALTER TABLE user_stats VALIDATE CONSTRAINT user_stats_best_score2_game_check;
ALTER TABLE user_stats VALIDATE CONSTRAINT user_stats_best_score3_game_check;
ALTER TABLE user_stats VALIDATE CONSTRAINT user_stats_best_score4_game_check;
ALTER TABLE user_stats VALIDATE CONSTRAINT user_stats_best_score5_game_check;
