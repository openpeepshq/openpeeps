import { and, eq, inArray, isNull, isNotNull, sql } from 'drizzle-orm';
import { subHours } from 'date-fns';
import { pgDb } from '../db/pg/client';
import { queueAndWorker } from '../jobs';
import { posts, profiles } from '../db/pg/schema/documents';
import { logger } from '../log';
import {
  listFederatedCommunityDomains,
  pruneFederatedFeedBefore,
  reconcileFederatedFeedWithPosts,
  upsertFederatedFeedEntries,
} from './feedCache';

const log = logger('app:federation:feed-compile');

/** Rows kept in the cache for offline resilience (plan: at least 30 days). */
const CACHE_RETENTION_HOURS = 24 * 30;

/**
 * The only visibilities the cache may hold. `private` / `direct` are never
 * compiled in — compile-time, not just read-time, so the cache itself can
 * never leak non-public remote content even if a read path mis-filters.
 * `unlisted` is included (the plan's signed visibility set); Phase 2 layers
 * profile-specific rules at read time.
 */
const COMPILE_VISIBILITIES = ['public', 'unlisted'];

const FEDERATED_FEED_QUEUE = 'federation-feed-compile';
const COMPILE_CRON = '*/10 * * * *';

/**
 * Compile the federated feed cache (Phase 1 of #2448 / #231).
 *
 * Remote notes arrive through the ActivityPub inbound Create dispatcher, which
 * stores each one as a `posts` row authored by a `type='federated'` profile.
 * This pass snapshots every such live, non-private note into
 * `federated_feed_cache` — upserting by local post id, so the same note
 * reaching the instance through several paths (direct follow, relay, shared
 * inbox) never produces a duplicate. Only `public` and `unlisted` notes are
 * compiled in; `private` / `direct` are excluded at compile time so the cache
 * itself can never hold non-public remote content. The pass also reconciles
 * the cache against `posts` (dropping tombstoned notes) and prunes old rows,
 * keeping the cache bounded (~30 days) for offline resilience.
 *
 * Phase 2 adds the read endpoint and the profile-specific `unlisted` /
 * `followers-only` filtering on top of the compiled cache; this job only
 * fills it.
 */
export const compileFederatedFeed = async (): Promise<{
  communities: number;
  compiled: number;
}> => {
  const db = pgDb();

  // Federated community discovery: which remote instances we draw from.
  const communities = await listFederatedCommunityDomains();

  const rows = await db
    .select({
      postId: posts.id,
      body: posts.body,
      visibility: posts.visibility,
      authorId: posts.creatorId,
      authorHandle: profiles.handle,
      communityDomain: profiles.activityPubDomain,
      displayName: sql<string>`${profiles.body}->>'displayName'`,
      createdAt: posts.createdAt,
    })
    .from(posts)
    .innerJoin(profiles, eq(posts.creatorId, profiles.id))
    .where(
      and(
        eq(posts.type, 'note'),
        isNull(posts.deletedAt),
        isNotNull(posts.publishedAt),
        inArray(posts.visibility, COMPILE_VISIBILITIES),
        eq(profiles.type, 'federated'),
        isNull(profiles.deletedAt),
      ),
    )
    .orderBy(posts.createdAt);

  const entries = rows
    .filter((row) => row.postId && row.authorId)
    .map((row) => {
      const body = (row.body ?? {}) as Record<string, unknown>;
      return {
        postId: row.postId!,
        authorId: row.authorId!,
        authorHandle: row.authorHandle ?? null,
        communityDomain: row.communityDomain ?? null,
        displayName: row.displayName ?? null,
        postData: {
          content: body.content ?? '',
          inReplyToUri: body.inReplyToUri ?? null,
        },
        visibility: row.visibility,
        createdAt: row.createdAt,
      };
    });

  await upsertFederatedFeedEntries(entries, db);
  const compiled = entries.length;

  await reconcileFederatedFeedWithPosts(db);
  // Keep the cache bounded so offline reads stay fast; ~30 days per the plan.
  await pruneFederatedFeedBefore(
    subHours(new Date(), CACHE_RETENTION_HOURS).toISOString(),
    db,
  );

  log.info(
    `Federated feed compiled: ${compiled} note(s) from ${communities} community(ies)`,
  );
  return { communities: communities.length, compiled };
};

const [federatedFeedCompileQueue, federatedFeedCompileWorker] = queueAndWorker<
  { type: 'compile' },
  { communities: number; compiled: number }
>(
  FEDERATED_FEED_QUEUE,
  async () => {
    return compileFederatedFeed();
  },
  {
    defaultJobOptions: {
      removeOnComplete: { count: 20 },
      removeOnFail: { age: 86400 * 14, count: 50 },
    },
  },
);

/**
 * Register the 10-minute compile schedule. Idempotent under
 * `upsertJobScheduler`, so it is safe to call on every worker boot.
 */
export const ensureFederatedFeedSchedule = async (): Promise<void> => {
  const queue = federatedFeedCompileQueue();
  await queue.upsertJobScheduler(
    'federation-feed-compile',
    { pattern: COMPILE_CRON },
    { name: 'compile', data: { type: 'compile' } },
  );
  log.info(`Federated feed compile schedule registered: "${COMPILE_CRON}"`);
};

export { federatedFeedCompileQueue, federatedFeedCompileWorker };
