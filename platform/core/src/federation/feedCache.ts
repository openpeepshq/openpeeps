import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  isNotNull,
  lt,
  sql,
} from 'drizzle-orm';
import type { InferSelectModel } from 'drizzle-orm';
import { pgDb, type PgDb } from '../db/pg/client';
import { posts, profiles } from '../db/pg/schema/documents';
import { federatedFeedCache } from '../db/pg/schema/federation';

export type FederatedFeedCacheEntry = InferSelectModel<
  typeof federatedFeedCache
>;

export type FederatedFeedCursor = {
  createdAt: string;
  postId: string;
};

export type FederatedFeedPage = {
  entries: FederatedFeedCacheEntry[];
  nextCursor: FederatedFeedCursor | null;
};

/**
 * Federated community discovery (Phase 1 of #2448).
 *
 * The remote instances this instance knows about, derived from the federated
 * profiles it has ever interacted with — followed accounts, relay
 * subscriptions, and known instances all surface as `type='federated'`
 * profiles carrying an `activity_pub_domain`. The compiler uses this to know
 * *which* communities to draw notes from; the notes themselves are the
 * federated-authored rows already ingested into `posts`.
 */
export const listFederatedCommunityDomains = async (): Promise<string[]> => {
  const db = pgDb();
  const rows = await db
    .selectDistinct({ domain: profiles.activityPubDomain })
    .from(profiles)
    .where(
      and(
        eq(profiles.type, 'federated'),
        isNull(profiles.deletedAt),
        isNotNull(profiles.activityPubDomain),
      ),
    );
  return rows
    .map((row) => row.domain)
    .filter((domain): domain is string => Boolean(domain));
};

/**
 * Read one chronological page of the pre-compiled federated feed.
 *
 * Newest first (`created_at` DESC, `post_id` as the stable tiebreaker). The
 * visibility filter is applied here; Phase 2 layers on the profile-specific
 * rules for `unlisted` / `followers-only`. `private` / `direct` never reach
 * the cache.
 */
export const readFederatedFeedPage = async (
  opts: {
    cursor?: FederatedFeedCursor | null;
    limit?: number;
    visibilities?: string[];
  } = {},
): Promise<FederatedFeedPage> => {
  const db = pgDb();
  const limit = Math.min(Math.max(opts.limit ?? 30, 1), 100);
  const visibilities = opts.visibilities ?? ['public', 'unlisted'];

  const cursorCondition = opts.cursor?.createdAt
    ? sql`(
        "federated_feed_cache"."created_at", "federated_feed_cache"."post_id"
      ) < (${opts.cursor.createdAt}, ${opts.cursor.postId})`
    : undefined;

  const rows = await db
    .select()
    .from(federatedFeedCache)
    .where(
      and(
        inArray(federatedFeedCache.visibility, visibilities),
        cursorCondition,
      ),
    )
    .orderBy(desc(federatedFeedCache.createdAt), asc(federatedFeedCache.postId))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const entries = hasMore ? rows.slice(0, limit) : rows;
  const last = entries[entries.length - 1];
  return {
    entries,
    nextCursor:
      hasMore && last
        ? { createdAt: last.createdAt, postId: last.postId }
        : null,
  };
};

/**
 * Upsert one federated note into the cache. Keyed on the local `posts` id, so
 * re-compiling the same note updates the existing row instead of creating a
 * duplicate (deduplication by post id).
 */
export const upsertFederatedFeedEntry = async (
  entry: {
    postId: string;
    authorId: string;
    authorHandle?: string | null;
    communityDomain?: string | null;
    displayName?: string | null;
    postData: Record<string, unknown>;
    visibility: string;
    createdAt: string;
  },
  db?: PgDb,
): Promise<void> => {
  const database = db ?? pgDb();
  const value = {
    authorId: entry.authorId,
    authorHandle: entry.authorHandle ?? null,
    communityDomain: entry.communityDomain ?? null,
    displayName: entry.displayName ?? null,
    postData: entry.postData,
    visibility: entry.visibility,
    createdAt: entry.createdAt,
  };
  await database
    .insert(federatedFeedCache)
    .values({ postId: entry.postId, ...value })
    .onConflictDoUpdate({
      target: federatedFeedCache.postId,
      set: value,
    });
};

/**
 * Upsert many federated notes in a single multi-row `INSERT … ON CONFLICT DO
 * UPDATE`. One statement instead of one per post keeps the 10-minute compile
 * pass fast and avoids per-row lock churn as the cache grows; dedup is the same
 * as {@link upsertFederatedFeedEntry} (keyed on `postId`).
 */
export const upsertFederatedFeedEntries = async (
  entries: {
    postId: string;
    authorId: string;
    authorHandle?: string | null;
    communityDomain?: string | null;
    displayName?: string | null;
    postData: Record<string, unknown>;
    visibility: string;
    createdAt: string;
  }[],
  db?: PgDb,
): Promise<void> => {
  if (entries.length === 0) return;
  const database = db ?? pgDb();
  await database
    .insert(federatedFeedCache)
    .values(
      entries.map((entry) => ({
        postId: entry.postId,
        authorId: entry.authorId,
        authorHandle: entry.authorHandle ?? null,
        communityDomain: entry.communityDomain ?? null,
        displayName: entry.displayName ?? null,
        postData: entry.postData,
        visibility: entry.visibility,
        createdAt: entry.createdAt,
      })),
    )
    .onConflictDoUpdate({
      target: federatedFeedCache.postId,
      set: {
        authorId: sql`excluded."author_id"`,
        authorHandle: sql`excluded."author_handle"`,
        communityDomain: sql`excluded."community_domain"`,
        displayName: sql`excluded."display_name"`,
        postData: sql`excluded."post_data"`,
        visibility: sql`excluded."visibility"`,
        createdAt: sql`excluded."created_at"`,
      },
    });
};

/** Remove cache entries created before `before` (UTC ISO). */
export const pruneFederatedFeedBefore = async (
  before: string,
  db?: PgDb,
): Promise<void> => {
  const database = db ?? pgDb();
  await database
    .delete(federatedFeedCache)
    .where(lt(federatedFeedCache.createdAt, before));
};

/** Drop cache rows whose underlying `posts` row was deleted or is gone. */
export const reconcileFederatedFeedWithPosts = async (
  db?: PgDb,
): Promise<void> => {
  const database = db ?? pgDb();
  await database.delete(federatedFeedCache).where(
    sql`NOT EXISTS (
        SELECT 1 FROM ${posts}
        WHERE ${posts.id}::text = ${federatedFeedCache.postId}
          AND ${posts.deletedAt} IS NULL
      )`,
  );
};

/**
 * True when the cache is empty (no compiled posts yet).
 *
 * Deliberate Phase-2 API surface (see #2448 review round 1, suggestion 7): no
 * Phase-1 consumer yet, but the read endpoint will use it to distinguish "no
 * federated content compiled yet" from an empty page, so it ships with the
 * cache helpers rather than being added back in Phase 2.
 */
export const hasFederatedFeedEntries = async (db?: PgDb): Promise<boolean> => {
  const database = db ?? pgDb();
  const rows = await database
    .select({ one: sql`1` })
    .from(federatedFeedCache)
    .limit(1);
  return rows.length > 0;
};
