import { sql } from 'drizzle-orm';
import type { UnseenPostCounts } from '@openpeepshq/common/types';
import type { PgDb } from '../db/pg/client';
import { parentOfWalkNode } from './replyClosure';

type ExecuteResult = { rows: Record<string, unknown>[] };

/** Shared predicates for group unseen count and mark-all-read.
 * Includes replies to group posts, not just top-level posts — replies carry
 * the same groupId and should contribute to the group unread badge.
 */
const unseenGroupPostMatch = (profileId: string) => sql`
  p.visibility <> 'direct'
  AND p.creator_id <> ${profileId}
  AND NOT EXISTS (
    SELECT 1
    FROM post_seen ps
    WHERE ps.from_id = ${profileId}
      AND ps.to_id = p.id::text
  )
`;

/** Group unseen counts via anti-join (no post hydration). */
export const countUnseenGroupPosts = async (
  db: PgDb,
  profileId: string,
  groupIds: string[],
): Promise<Record<string, number>> => {
  const counts: Record<string, number> = Object.fromEntries(
    groupIds.map((groupId) => [groupId, 0]),
  );
  if (groupIds.length === 0) return counts;

  const result = (await db.execute(sql`
    SELECT pg.to_id AS group_id, count(*)::int AS cnt
    FROM post_groups pg
    INNER JOIN posts p
      ON p.id::text = pg.from_id
      AND p.deleted_at IS NULL
    WHERE pg.to_id IN (${sql.join(
      groupIds.map((id) => sql`${id}`),
      sql`, `,
    )})
      AND ${unseenGroupPostMatch(profileId)}
    GROUP BY pg.to_id
  `)) as unknown as ExecuteResult;

  for (const row of result.rows) {
    const groupId = row.group_id as string;
    if (groupId in counts) {
      counts[groupId] = Number(row.cnt) || 0;
    }
  }
  return counts;
};

/** Same posts as {@link countUnseenGroupPosts} for one group (mark-all-read). */
export const listUnseenGroupPostIds = async (
  db: PgDb,
  profileId: string,
  groupId: string,
): Promise<string[]> => {
  const result = (await db.execute(sql`
    SELECT p.id::text AS post_id
    FROM post_groups pg
    INNER JOIN posts p
      ON p.id::text = pg.from_id
      AND p.deleted_at IS NULL
    WHERE pg.to_id = ${groupId}
      AND ${unseenGroupPostMatch(profileId)}
  `)) as unknown as ExecuteResult;

  return result.rows.map((row) => row.post_id as string).filter((id) => !!id);
};

/**
 * Direct-message unread counts keyed by conversation root.
 * Walks reply_to to roots without hydrating posts. Only unseen posts are
 * walked: the cost follows the unread count, not the whole DM history.
 */
export const countUnseenDirectPosts = async (
  db: PgDb,
  profileId: string,
): Promise<Record<string, number>> => {
  const result = (await db.execute(sql`
    WITH RECURSIVE unseen AS (
      SELECT p.id::text AS post_id
      FROM audience a
      INNER JOIN posts p
        ON p.id::text = a.from_id
        AND p.deleted_at IS NULL
      WHERE a.to_id = ${profileId}
        AND p.visibility = 'direct'
        AND p.creator_id <> ${profileId}
        AND NOT EXISTS (
          SELECT 1
          FROM post_seen ps
          WHERE ps.from_id = ${profileId}
            AND ps.to_id = a.from_id
        )
    ),
    walk AS (
      SELECT post_id, post_id AS node_id, 0 AS depth
      FROM unseen
      UNION ALL
      SELECT walk.post_id, parent.to_id, walk.depth + 1
      FROM walk
      -- LATERAL + OFFSET 0 keeps the parent lookup an index probe per node — see replyClosure.ts.
      ${parentOfWalkNode}
    ),
    roots AS (
      SELECT DISTINCT ON (post_id) post_id, node_id AS root_id
      FROM walk
      ORDER BY post_id, depth DESC
    )
    SELECT root_id, count(*)::int AS cnt
    FROM roots
    GROUP BY root_id
  `)) as unknown as ExecuteResult;

  return Object.fromEntries(
    result.rows.map((row) => [row.root_id as string, Number(row.cnt) || 0]),
  );
};

/**
 * Merge 1:1 direct counts into the pair's oldest root key so a conversation
 * with several roots keeps one badge. "1:1" means exactly two participants
 * (creator ∪ audience) — the same definition as `isOneToOneDm` — so a
 * multi-recipient DM with two audience edges (sender out of the audience)
 * can never be mistaken for the pair. The canonical root is the oldest
 * thread root that still has a leaf visible to the profile — the same
 * leaves→roots walk as the inbox list, so the badge lands on the listed
 * entry; non-1:1 roots keep their own key.
 */
export const mergeOneToOneDirectCounts = async (
  db: PgDb,
  profileId: string,
  counts: Record<string, number>,
): Promise<Record<string, number>> => {
  const countedRootIds = Object.keys(counts);
  if (countedRootIds.length === 0) return counts;

  // "1:1" = exactly two participants (creator ∪ audience), the same test as
  // `isOneToOneDm`. The pair key is the sorted "x,y" participant set:
  // least/greatest over every edge yields the same two members whether the
  // creator edge is present (post-#2374 shape), absent (pre-#2374 shape), or
  // duplicated. The condition is one shared fragment so `counted` and
  // `pair_roots` cannot drift apart if the definition evolves.
  const oneToOneHaving = sql`
      HAVING count(DISTINCT a.to_id)
           + (CASE WHEN bool_or(a.to_id = p.creator_id) THEN 0 ELSE 1 END) = 2
  `;
  const result = (await db.execute(sql`
    WITH RECURSIVE counted AS (
      SELECT p.id::text AS root_id,
             min(least(p.creator_id, a.to_id)) || ',' || max(greatest(p.creator_id, a.to_id)) AS pair
      FROM posts p
      INNER JOIN audience a ON a.from_id = p.id::text
      WHERE p.id::text IN (${sql.join(
        countedRootIds.map((id) => sql`${id}`),
        sql`, `,
      )})
      GROUP BY p.id
      ${oneToOneHaving}
    ),
    -- Same leaf→root walk as the inbox list (listConversationRootLeafPairs):
    -- a root qualifies for the canonical only if some newest branch post of
    -- its thread is visible to the profile.
    leaves AS (
      SELECT p.id::text AS leaf_id
      FROM audience a
      INNER JOIN posts p ON p.id::text = a.from_id
      WHERE a.to_id = ${profileId}
        AND p.visibility = 'direct'
        AND p.deleted_at IS NULL
        AND (
          SELECT count(*)::int
          FROM reply_to rt
          INNER JOIN posts rp
            ON rp.id::text = rt.from_id
            AND rp.deleted_at IS NULL
          WHERE rt.to_id = p.id::text
        ) = 0
    ),
    walk AS (
      SELECT leaf_id, leaf_id AS node_id, 0 AS depth
      FROM leaves
      UNION ALL
      SELECT walk.leaf_id, parent.to_id, walk.depth + 1
      FROM walk
      -- LATERAL + OFFSET 0 keeps the parent lookup an index probe per node — see replyClosure.ts.
      ${parentOfWalkNode}
      -- Unreachable for a well-formed reply tree; caps pathological data only.
      WHERE walk.depth < 9999
    ),
    visible_roots AS (
      SELECT DISTINCT ON (leaf_id) node_id AS root_id
      FROM walk
      ORDER BY leaf_id, depth DESC
    ),
    pair_roots AS (
      SELECT p.id::text AS root_id,
             min(least(p.creator_id, a.to_id)) || ',' || max(greatest(p.creator_id, a.to_id)) AS pair
      FROM posts p
      INNER JOIN audience a ON a.from_id = p.id::text
      INNER JOIN visible_roots vr ON vr.root_id = p.id::text
      WHERE p.visibility = 'direct'
        AND p.deleted_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM reply_to rt
          WHERE rt.from_id = p.id::text
        )
      GROUP BY p.id
      ${oneToOneHaving}
    ),
    canonical AS (
      SELECT pair, min(root_id)::text AS canonical_root_id
      FROM pair_roots
      GROUP BY pair
    )
    SELECT c.root_id, canonical.canonical_root_id
    FROM counted c
    INNER JOIN canonical ON canonical.pair = c.pair
  `)) as unknown as ExecuteResult;

  const canonicalByRoot = new Map(
    result.rows.map(
      (row) =>
        [row.root_id as string, row.canonical_root_id as string] as const,
    ),
  );

  const merged: Record<string, number> = {};
  for (const [rootId, count] of Object.entries(counts)) {
    const key = canonicalByRoot.get(rootId) ?? rootId;
    merged[key] = (merged[key] ?? 0) + count;
  }
  return merged;
};

export const queryUnseenPostCounts = async (
  db: PgDb,
  profileId: string,
  groupIds: string[],
): Promise<UnseenPostCounts> => {
  const [groups, direct] = await Promise.all([
    countUnseenGroupPosts(db, profileId, groupIds),
    countUnseenDirectPosts(db, profileId),
  ]);
  return {
    groups,
    direct: await mergeOneToOneDirectCounts(db, profileId, direct),
  };
};
