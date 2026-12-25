import { beforeEach, describe, expect, it, vi } from 'vitest';

// Per-op firehose job keying (round 11 finding). The firehose emits one Event
// per op of a commit, so every enqueue carries exactly one op. BullMQ treats
// a repeated jobId as a duplicate — the existing job wins, the new one is
// silently dropped — so a jobId of `${did}:${rev}` would drop every op of a
// multi-op commit except the first (a post+like commit would ingest only the
// post). The key must therefore include the op path, and the id must not
// contain ':' — BullMQ's job.validateOptions throws `Custom Id cannot
// contain :` for ids with colons (the 3-segment repeatable-job format
// excepted), and a DID contains ':' — so the raw `${did}:${rev}:${path}`
// key threw on every enqueue: the DID's ':' segments are dot-joined and the
// op path's '/' becomes '~' (see _atprotoIngestJobId and the
// `real bullmq job ids` describe below).

let addJob: (
  name: string,
  data: unknown,
  opts: Record<string, unknown>,
) => Promise<void>;
const firehoseInstances: Array<Record<string, unknown>> = [];

vi.mock('../jobs', () => ({
  queueAndWorker: () => [
    () => ({ add: addJob }),
    () => ({ on: () => {}, close: async () => undefined }),
  ],
}));
vi.mock('./peers', () => ({
  atprotoIngestEnabled: async () => true,
  pdsHostAllowed: async () => true,
}));
vi.mock('./ingest', () => ({ ingestCommitOps: async () => [] }));
vi.mock('./handleDns', () => ({
  isHandleDnsPublishingEnabled: async () => false,
  publishHandleTxt: async () => null,
}));
vi.mock('../config', () => ({
  config: async () => ({
    atproto: {
      plcDirectory: 'https://plc.directory',
      allowedPdsHosts: ['pds.example'],
    },
  }),
}));
vi.mock('../db/pg/client', () => ({ pgDb: () => ({}) }));
vi.mock('@atproto/sync', () => ({
  Firehose: class Firehose {
    constructor(opts: { handleEvent: (evt: unknown) => Promise<void> }) {
      firehoseInstances.push(opts);
    }
    start = (): void => undefined;
    destroy = async (): Promise<void> => undefined;
  },
}));
vi.mock('@atproto/identity', () => ({ IdResolver: class IdResolver {} }));

const { enqueueAtprotoIngest, startAllowlistedIngest, _atprotoIngestJobId } =
  await import('./jobs');

const enqueueOpts: Array<Record<string, unknown>> = [];
beforeEach(() => {
  enqueueOpts.length = 0;
  firehoseInstances.length = 0;
  addJob = async (name, _data, opts) => {
    enqueueOpts.push({ name, ...opts });
  };
});

describe('enqueueAtprotoIngest (per-op job key)', () => {
  it('keys two ops of the same commit distinctly', async () => {
    const commit = {
      pdsEndpoint: 'https://pds.example',
      did: 'did:web:p.example',
      rev: 'r1',
    };
    await enqueueAtprotoIngest({
      ...commit,
      ops: [{ action: 'create', path: 'app.bsky.feed.post/3abc', cid: 'c1' }],
    });
    await enqueueAtprotoIngest({
      ...commit,
      ops: [{ action: 'create', path: 'app.bsky.feed.like/3def', cid: 'c2' }],
    });
    expect(enqueueOpts.map((o) => o.jobId)).toEqual([
      'did.web.p.example:r1:app.bsky.feed.post~3abc',
      'did.web.p.example:r1:app.bsky.feed.like~3def',
    ]);
  });

  it('still dedups the same op enqueued twice (at-least-once firehose)', async () => {
    const commit = {
      pdsEndpoint: 'https://pds.example',
      did: 'did:web:p.example',
      rev: 'r1',
      ops: [{ action: 'create', path: 'app.bsky.feed.post/3abc', cid: 'c1' }],
    };
    await enqueueAtprotoIngest(commit);
    await enqueueAtprotoIngest(commit);
    // Identical jobId for both enqueues: BullMQ drops the second, so a
    // redelivered op re-processes idempotently instead of double-projecting.
    expect(enqueueOpts[0].jobId).toBe(enqueueOpts[1].jobId);
  });

  it('falls back to a stable key when the op list is empty', async () => {
    await enqueueAtprotoIngest({
      pdsEndpoint: 'https://pds.example',
      did: 'did:web:p.example',
      rev: 'r2',
    });
    expect(enqueueOpts[0].jobId).toBe('did.web.p.example:r2:commit');
  });
});

describe('firehose handleEvent (Event -> single-op job)', () => {
  it('maps an event to an op path of `${collection}/${rkey}`', async () => {
    await startAllowlistedIngest();
    expect(firehoseInstances.length).toBe(1);
    const handleEvent = firehoseInstances[0].handleEvent as (
      evt: unknown,
    ) => Promise<void>;
    await handleEvent({
      event: 'create',
      did: 'did:web:p.example',
      collection: 'app.bsky.feed.post',
      rkey: '3abc',
      cid: { toString: () => 'bafy-cid' } as never,
      record: { $type: 'app.bsky.feed.post', text: 'hi' },
      rev: { toString: () => 'r9' } as never,
    });
    expect(enqueueOpts.length).toBe(1);
    expect(enqueueOpts[0].jobId).toBe(
      'did.web.p.example:r9:app.bsky.feed.post~3abc',
    );
  });

  it('ignores non-op events (com.atproto.repo.commit etc.)', async () => {
    await startAllowlistedIngest();
    const handleEvent = firehoseInstances[0].handleEvent as (
      evt: unknown,
    ) => Promise<void>;
    await handleEvent({
      event: 'info',
      did: 'did:web:p.example',
      rev: { toString: () => 'r9' } as never,
    });
    expect(enqueueOpts.length).toBe(0);
  });
});

// BullMQ rejects custom job ids containing ':' (job.validateOptions throws
// `Custom Id cannot contain :`), so the ids the enqueues hand to bullmq must
// survive it. Job.create's validateOptions runs before any I/O, so it is
// invoked here directly — no Redis needed. (`Job.create` against a queue
// whose connection points nowhere throws for reasons unrelated to id
// validity.)
describe('real bullmq job ids', () => {
  // A did:plc DID is the realistic remote shape for firehose ingest; the
  // did:web shape is what local writes carry.
  const ingestWithOp = {
    pdsEndpoint: 'https://pds.example',
    did: 'did:plc:abc123',
    rev: 'r1',
    ops: [{ action: 'create', path: 'app.bsky.feed.post/3abc', cid: 'c1' }],
  } as const;
  const ingestNoOp = {
    pdsEndpoint: 'https://pds.example',
    did: 'did:plc:abc123',
    rev: 'r2',
  } as const;

  const validateJobId = async (jobId: string) => {
    const { Job, Queue: RealQueue } = await import('bullmq');
    // Only the constructor runs; the queue never connects and is closed
    // without any command reaching Redis.
    const queue = new RealQueue('validation-only', {
      connection: { host: '127.0.0.1', port: 6390 },
    });
    try {
      new Job(queue, 'job', { probe: true }, { jobId }).validateOptions({
        data: JSON.stringify({ probe: true }),
      });
    } finally {
      await queue.close();
    }
  };

  it.each([
    ['ingest with an op', _atprotoIngestJobId(ingestWithOp)],
    ['ingest without ops', _atprotoIngestJobId(ingestNoOp)],
    [
      'project job for a did:web DID',
      'did.web.localhost.atproto.users.alice:r3:app.bsky.feed.post~3abc',
    ],
  ])('%s produces a valid id', async (_label, jobId) => {
    // Colons are allowed only in the 3-segment repeatable-job shape, which
    // the did/rev/path key exactly fills; more segments would throw.
    expect(jobId.split(':').length).toBeLessThanOrEqual(3);
    await expect(validateJobId(jobId)).resolves.toBeUndefined();
  });

  it('keys stay stable and op-distinct', () => {
    expect(_atprotoIngestJobId(ingestWithOp)).toBe(
      'did.plc.abc123:r1:app.bsky.feed.post~3abc',
    );
    expect(_atprotoIngestJobId(ingestNoOp)).toBe('did.plc.abc123:r2:commit');
    // A re-delivered op dedups to the same id.
    expect(_atprotoIngestJobId(ingestWithOp)).toBe(
      _atprotoIngestJobId(ingestWithOp),
    );
    // A missing rev no longer leaks 'undefined' into the job id.
    expect(
      _atprotoIngestJobId({ pdsEndpoint: 'pds', did: ingestNoOp.did }),
    ).toBe('did.plc.abc123:nov:commit');
  });

  it('the pre-fix raw key is rejected by real validation', async () => {
    await expect(
      validateJobId('did:plc:abc123:r1:app.bsky.feed.post/3abc'),
    ).rejects.toThrow('Custom Id cannot contain :');
  });
});
