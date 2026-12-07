-- Make "user_stats.variant_id" a foreign key, like "games.variant_id". Deleting an unused variant
-- then deletes its statistics. NOT VALID makes adding the key fast; migration 268 checks the rows
-- that exist. On 2026-12-06, every row in production named a variant in "variants".

ALTER TABLE user_stats
    ADD CONSTRAINT user_stats_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES variants (id)
    ON DELETE CASCADE NOT VALID;
