import { Firehose } from '@atproto/sync';
import type { Event } from '@atproto/sync';
import { IdResolver } from '@atproto/identity';
import { and, eq, isNull } from 'drizzle-orm';
import { queueAndWorker } from '../jobs';
import { logger } from '../log';
import { config } from '../config';
import { pgDb } from '../db/pg/client';
import { profiles } from '../db/pg/schema/documents';
import { atprotoIngestEnabled, pdsHostAllowed } from './peers';
import { ingestCommitOps } from './ingest';
import {
  isHandleDnsPublishingEnabled,
  publishHandleTxt,
  type HandleTxtTarget,
} from './handleDns';

const log = logger('app:atproto:jobs');

export type AtprotoIngestJob = {
  pdsEndpoint: string;
  did?: string;
  handle?: string;
  rev?: string;
  ops?: {
    action: 'create' | 'update' | 'delete';
    path: string;
    cid?: string;
    record?: unknown;
  }[];
};

const [atprotoIngestQueue, atprotoIngestWorker] = queueAndWorker<
  AtprotoIngestJob,
  string[]
>(
  'atproto-ingest',
  async (job) => {
    if (!(await atprotoIngestEnabled())) return [];
    const { pdsEndpoint, did, handle, ops } = job.data;
    if (!(await pdsHostAllowed(pdsEndpoint))) {
      log.info(`Dropped ingest from disallowed PDS ${pdsEndpoint}`);
      return [];
    }
    if (!did || !ops?.length) return [];
    return ingestCommitOps({ did, pdsEndpoint, handle, ops });
  },
  // Per-commit rate cap so a busy peer cannot flood the queue; the consumer
  // still re-checks the config gates on every job.
  undefined,
  { limiter: { max: 100, duration: 1000 } },
);

export const enqueueAtprotoIngest = async (job: AtprotoIngestJob) => {
  // Key the job per op, not per commit: the firehose emits one Event per op
  // of a commit, and BullMQ treats a repeated jobId as a duplicate (the
  // existing job wins, the new one is silently dropped), so a
  // `${did}:${rev}` key would drop every op of a multi-op commit except the
  // first — a post+like commit would ingest only the post.
  //
  // Residual limit: the id carries only the FIRST op path of the job
  // (`ops[0]`), so two ops sharing a path within one job — or the same
  // collection/rkey delivered as one single-op Event twice — dedupe to one
  // ingest. The firehose emits one Event per distinct op path, so real
  // commits (each path unique per commit) are unaffected; a replayed Event
  // deduping to its first delivery is the intended at-least-once behavior.
  //
  // Colons are encoded away (job ids must not contain ':' — job
  // validateOptions throws, and a DID contains ':'): the DID's segments are
  // dot-joined and the op path's '/' is replaced with '~'. The encoding is
  // one-way — jobs are opaque keys, never parsed back — it only needs to be
  // stable for dedup and distinct per op.
  await atprotoIngestQueue().add('ingest', job, {
    jobId: _atprotoIngestJobId(job),
    removeOnComplete: 100,
    removeOnFail: 200,
  });
};

const asHttps = (host: string) =>
  host.includes('://') ? host : `https://${host}`;

export const startAllowlistedIngest = async () => {
  if (!(await atprotoIngestEnabled())) {
    return async () => undefined;
  }
  const cfg = await config();
  const resolver = new IdResolver({
    timeout: 8_000,
    plcUrl: cfg.atproto.plcDirectory,
  });
  const hose: Firehose[] = [];
  for (const host of cfg.atproto.allowedPdsHosts) {
    // Wildcard entries (e.g. `*.pds.example`) are match-only for the ingest
    // guard: no concrete firehose endpoint is derivable from a pattern, so
    // they start no firehose here — ingest for matching hosts still happens
    // through the shared ingest queue from other paths.
    if (host.includes('*')) continue;
    const service = asHttps(host);
    if (!(await pdsHostAllowed(service))) continue;
    const firehose = new Firehose({
      service,
      idResolver: resolver,
      // The allowlist alone does not establish commit authenticity; the
      // ingest path re-verifies each commit's DID doc and host match in
      // canIngestFrom before any projection is applied.
      unauthenticatedCommits: true,
      handleEvent: async (evt: Event) => {
        if (
          evt.event !== 'create' &&
          evt.event !== 'update' &&
          evt.event !== 'delete'
        ) {
          return;
        }
        await enqueueAtprotoIngest({
          pdsEndpoint: service,
          did: evt.did,
          handle:
            'handle' in evt && typeof evt.handle === 'string'
              ? evt.handle
              : undefined,
          ops: [
            {
              action: evt.event,
              path: `${evt.collection}/${evt.rkey}`,
              cid: 'cid' in evt ? evt.cid.toString() : undefined,
              record: 'record' in evt ? evt.record : undefined,
            },
          ],
          rev: evt.rev.toString(),
        });
      },
      onError: (error: unknown) => {
        log.error(`Ingest firehose ${service}`, error);
      },
    });
    firehose.start();
    hose.push(firehose);
    log.info(`AT ingest subscribed to ${service}`);
  }
  return async () => {
    await Promise.all(hose.map((item) => item.destroy()));
  };
};

/** @deprecated use startAllowlistedIngest */
export const pollAllowlistedPdsHosts = startAllowlistedIngest;

const [atprotoHandleDnsQueue, atprotoHandleDnsWorker] = queueAndWorker<
  HandleTxtTarget,
  { name: string; content: string; provider: string } | null
>('atproto-handle-dns', async (job) => publishHandleTxt(job.data));

export const enqueueHandleTxt = async (target: HandleTxtTarget) => {
  if (!(await isHandleDnsPublishingEnabled())) return;
  await atprotoHandleDnsQueue().add('publish', target, {
    jobId: `txt-${target.atHandle}`,
    removeOnComplete: 100,
    removeOnFail: 200,
  });
};

export const enqueueLocalHandleTxtSync = async () => {
  if (!(await isHandleDnsPublishingEnabled())) return 0;
  const db = pgDb();
  const rows = await db
    .select({
      atHandle: profiles.atHandle,
      did: profiles.did,
    })
    .from(profiles)
    .where(and(eq(profiles.type, 'local'), isNull(profiles.deletedAt)));
  let queued = 0;
  for (const row of rows) {
    if (!row.atHandle || !row.did) continue;
    await enqueueHandleTxt({ atHandle: row.atHandle, did: row.did });
    queued += 1;
  }
  return queued;
};

export {
  atprotoHandleDnsQueue,
  atprotoHandleDnsWorker,
  atprotoIngestQueue,
  atprotoIngestWorker,
};

// Exposed for tests: the bullmq jobId contract (no ':') is enforced by
// job.validateOptions, which only runs against a real Redis connection —
// tests pin it on the produced opts without needing a live server.
export const _atprotoIngestJobId = (job: AtprotoIngestJob) => {
  // `rev` is optional on the wire (the firehose always provides it, but the
  // job type does not force it); an empty rev keeps the id a valid,
  // still-op-distinct BullMQ key instead of producing 'undefined'.
  const opPath = job.ops?.[0]?.path ?? 'commit';
  return `${job.did?.split(':').join('.') ?? ''}:${job.rev ?? 'nov'}:${opPath.split('/').join('~')}`;
};
