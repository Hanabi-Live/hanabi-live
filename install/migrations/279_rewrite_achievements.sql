-- On 2026-12-10, the accounts with user IDs 54407 and 55534 stopped being bots, because people play
-- on them. Their 3,293 games without another bot now count toward statistics and achievements. The
-- statistics were counted again then. This has the server write every player's achievements again
-- when it starts, which took 12 to 18 seconds on 2026-12-09.
DELETE FROM achievement_rules;
