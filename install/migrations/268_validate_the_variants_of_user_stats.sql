-- Check the foreign key that migration 267 added. Validation scans "user_stats" (464,000 rows on
-- 2026-12-06) but does not block reads or writes.

ALTER TABLE user_stats VALIDATE CONSTRAINT user_stats_variant_id_fkey;
