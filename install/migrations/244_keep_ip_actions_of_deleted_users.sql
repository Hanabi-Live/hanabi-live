-- Keep the bans and mutes of an IP when its account is deleted. Before, deleting the account also
-- deleted them, so the IP could come back with a new account.
--
-- On 2026-12-06, production had 15 banned IPs and 40 muted IPs.

ALTER TABLE banned_ips
    DROP CONSTRAINT banned_ips_user_id_fkey,
    ADD CONSTRAINT banned_ips_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL;

ALTER TABLE muted_ips
    DROP CONSTRAINT muted_ips_user_id_fkey,
    ADD CONSTRAINT muted_ips_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL;
