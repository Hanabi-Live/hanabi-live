-- requires-stop
-- downtime-minutes: 0
-- Drop "seeds", which counted the games of each seed. The server wrote it but did not read it: the
-- pages count the games of a seed from "games".
--
-- Stop the server before this migration (with /gracefulStop): the old server writes the table.

DROP TABLE seeds;
