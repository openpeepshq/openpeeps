-- 0028_heal_one_to_one_dm_audience
--
-- Heal one-sided audience edges in 1:1 direct conversations.
--
-- Before the composer author-in-audience fix, DM posts were created without
-- their creator (and replies could inherit one-sided audiences), leaving
-- posts reachable by only one participant. Inbox previews, notifications,
-- and the marker-free leave detection (a reply whose audience lacks its
-- author reads as "left the conversation") are all driven by the audience
-- edge, so these "blind spots" hid posts from one side and made ordinary
-- replies read as "left the conversation" for the other.
--
-- This adds the missing participant to every post in a thread whose root is
-- a direct post with exactly two participants (creator + one audience
-- member). Skipped, deliberately:
-- - self-DMs (1 participant) and group DMs (3+ participants)
-- - deleted posts
-- - leave notes (contentless replies that leave their author out of the
--   audience — the marker-free leave shape)
-- - posts in threads where a participant posted a leave note in that thread
--   (a full exit removes the leaver from the conversation; re-adding the
--   edge would resurrect it)
--
-- Idempotent: the NOT EXISTS guards make a re-run a no-op; they are required
-- because the audience table is not unique.
--
-- References #2374

WITH RECURSIVE
one2one AS (
  SELECT p.id::text AS root_id,
         (SELECT min(x.pid) FROM (SELECT p.creator_id AS pid UNION ALL SELECT a.to_id FROM audience a WHERE a.from_id = p.id::text) x) AS a_id,
         (SELECT max(x.pid) FROM (SELECT p.creator_id AS pid UNION ALL SELECT a.to_id FROM audience a WHERE a.from_id = p.id::text) x) AS b_id
  FROM posts p
  WHERE p.visibility = 'direct'
    AND p.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM reply_to rt WHERE rt.from_id = p.id::text)
    AND (SELECT count(DISTINCT x.pid) FROM (SELECT p.creator_id AS pid UNION ALL SELECT a.to_id FROM audience a WHERE a.from_id = p.id::text) x) = 2
),
thread AS (
  SELECT root_id, a_id, b_id, root_id AS node_id, 0 AS depth FROM one2one
  UNION ALL
  SELECT t.root_id, t.a_id, t.b_id, rt.from_id::text, t.depth + 1
  FROM thread t
  JOIN reply_to rt ON rt.to_id = t.node_id
  WHERE t.depth < 64
),
leavers AS (
  SELECT DISTINCT t.root_id, p.creator_id
  FROM thread t
  JOIN posts p ON p.id::text = t.node_id
  WHERE p.deleted_at IS NULL
    AND p.visibility = 'direct'
    AND p.in_reply_to_uri IS NOT NULL
    AND (p.body ->> 'content' IS NULL OR p.body ->> 'content' = '')
    AND NOT EXISTS (
      SELECT 1 FROM audience a
      WHERE a.from_id = t.node_id AND a.to_id = p.creator_id
    )
)
INSERT INTO audience (id, from_id, to_id)
SELECT gen_random_uuid(), t.node_id, v.pid
FROM thread t
JOIN posts p ON p.id::text = t.node_id
CROSS JOIN LATERAL (VALUES (t.a_id), (t.b_id)) AS v(pid)
WHERE p.visibility = 'direct'
  AND p.deleted_at IS NULL
  AND NOT (
    p.in_reply_to_uri IS NOT NULL
    AND (p.body ->> 'content' IS NULL OR p.body ->> 'content' = '')
    AND NOT EXISTS (
      SELECT 1 FROM audience a
      WHERE a.from_id = t.node_id AND a.to_id = p.creator_id
    )
  )
  AND NOT EXISTS (
    SELECT 1 FROM leavers l
    WHERE l.root_id = t.root_id AND l.creator_id = v.pid
  )
  AND NOT EXISTS (
    SELECT 1 FROM audience a
    WHERE a.from_id = t.node_id AND a.to_id = v.pid
  );
