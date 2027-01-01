import { index, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

/**
 * Pre-compiled federated feed (Phase 1 of #2448 / #231).
 *
 * One row per federated `note` the compiler has seen, keyed by the local
 * `posts` id. Remote notes are ingested into the local `posts` table exactly
 * once (the inbound Create dispatcher dedupes by Create activity URI), so a
 * `posts` id is the natural dedup key: re-compilation upserts, never
 * duplicates, even when the same remote note was delivered through several
 * paths (direct follow, relay, shared inbox).
 *
 * The row is a snapshot for read-time profile filtering (Phase 2), so it keeps
 * enough to render the post without re-joining: the note content plus
 * attribution. `visibility` is stored so the read path can separate `public`
 * from `unlisted`; `private`/`direct` posts are never compiled in.
 * `community_domain` is the author's remote instance — the Phase-1 grouping
 * that stands in for the plan's `community_id`.
 */
export const federatedFeedCache = pgTable(
  'federated_feed_cache',
  {
    /**
     * Local `posts` id of the federated note. Primary key — deduplication by
     * post id: the same note re-ingested via multiple paths re-compiles to the
     * same row.
     */
    postId: text('post_id').primaryKey(),
    authorId: text('author_id').notNull(),
    authorHandle: text('author_handle'),
    /** Host of the author's remote instance (`profiles.activity_pub_domain`). */
    communityDomain: text('community_domain'),
    /** Display name captured at compile time, so the feed does not re-join profiles. */
    displayName: text('display_name'),
    /** The note's ActivityStreams content, snapshotted at compile time. */
    postData: jsonb('post_data').notNull().default({}),
    visibility: text('visibility').notNull(),
    /**
     * The note's creation timestamp, the feed's chronological sort key.
     * Captured from `posts.created_at` at compile time — Phase 1 ingests the
     * note content but not the remote object's `published` attribute, so this
     * is the ingest time, not the remote publish time.
     */
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index('federated_feed_cache_created_at_idx').on(t.createdAt),
    index('federated_feed_cache_visibility_idx').on(t.visibility),
    index('federated_feed_cache_community_idx').on(t.communityDomain),
    index('federated_feed_cache_author_idx').on(t.authorId),
  ],
);
