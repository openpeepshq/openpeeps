-- 0032_case_insensitive_handles
--
-- Handles used to be compared by exact spelling, so a group could take
-- "Maya" while a member or another group already had "maya".
--
-- Rename the live groups that clash with a live member of this community or
-- with an older live group: "Maya" becomes "Maya-2", or the next free number,
-- cut to the 16 characters a handle may have. Member handles never change,
-- and profiles from other servers do not force a rename. Every rename is
-- raised as a warning, which Postgres writes to its server log.
--
-- References #2541
DO $$
DECLARE
  clash record;
  candidate text;
  counter integer;
BEGIN
  FOR clash IN
    SELECT g.id, g.handle
    FROM groups g
    WHERE g.deleted_at IS NULL
      AND (
        EXISTS (
          SELECT 1 FROM profiles p
          WHERE lower(p.handle) = lower(g.handle)
            AND p.type <> 'federated'
            AND p.deleted_at IS NULL
        )
        OR EXISTS (
          SELECT 1 FROM groups older
          WHERE lower(older.handle) = lower(g.handle)
            AND older.deleted_at IS NULL
            AND (older.created_at, older.id) < (g.created_at, g.id)
        )
      )
    ORDER BY g.created_at, g.id
  LOOP
    counter := 2;
    LOOP
      candidate :=
        left(clash.handle, 15 - length(counter::text)) || '-' || counter;
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM groups WHERE lower(handle) = lower(candidate)
      ) AND NOT EXISTS (
        SELECT 1 FROM profiles WHERE lower(handle) = lower(candidate)
      );
      counter := counter + 1;
    END LOOP;

    UPDATE groups
    SET handle = candidate, updated_at = now()
    WHERE id = clash.id;
    RAISE WARNING 'Renamed group % from "%" to "%": handle already in use',
      clash.id, clash.handle, candidate;
  END LOOP;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX "groups_handle_lower_unique" ON "groups" USING btree (lower("handle")) WHERE "groups"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "profiles_handle_lower_idx" ON "profiles" USING btree (lower("handle"));
