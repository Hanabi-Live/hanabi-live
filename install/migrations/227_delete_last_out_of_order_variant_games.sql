-- See migration 225. This deletes the rest, including the games played since 2026-12-02.
DELETE FROM games
WHERE variant_id IN (20, 2016, 2017, 2018, 2019, 2070, 2071, 2127, 2128, 2129);
