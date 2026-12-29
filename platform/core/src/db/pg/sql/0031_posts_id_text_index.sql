-- For operators: the index build holds a lock on `posts` for its duration
-- (the boot-time migrator runs each migration in a transaction, so
-- CONCURRENTLY is not possible). At ~300k posts this is a few seconds;
-- expect a brief write pause to `posts` during upgrade.
CREATE INDEX "posts_id_text_idx" ON "posts" USING btree ((id::text));--> statement-breakpoint
-- Expression statistics only exist after an ANALYZE; without them the planner
-- keeps choosing the old scans until autovacuum gets to the table.
ANALYZE "posts";
