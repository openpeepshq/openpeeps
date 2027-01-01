import { describe, expect, it, vi } from 'vitest';

// Pins the worker boot sequence: every atproto worker must be started on
// boot, or ingest/DNS/projection silently stall until the next deploy.
// All queue/worker factories are mocked — the boot order is what's under
// test, not the BullMQ wiring.
const workerFns = [
  'atprotoIngestWorker',
  'atprotoHandleDnsWorker',
  'atprotoProjectWorker',
  'backfillLocalAtprotoIdentities',
  'enqueueLocalHandleTxtSync',
  'startAllowlistedIngest',
];
const atproto: Record<string, unknown> = {};
for (const name of workerFns) {
  atproto[name] =
    name === 'startAllowlistedIngest'
      ? vi.fn(async () => async () => undefined)
      : vi.fn(async () => undefined);
}
for (const name of ['atprotoIngestQueue', 'atprotoHandleDnsQueue']) {
  atproto[name] = vi.fn(() => ({}));
}
Object.assign(atproto, {
  ensureAtprotoIngestSchedule: vi.fn(async () => undefined),
});

vi.mock('@openpeepshq/core/atproto', () => atproto);

const makeFn = () => vi.fn(async () => undefined);
const coreMocks = {
  email: { sendEmailWorker: makeFn(), sendEmailQueue: makeFn() },
  events: {
    hub: { on: vi.fn(), ready: vi.fn(async () => undefined) },
    onceWorker: makeFn(),
    onceQueue: makeFn(),
  },
  jobs: { queues: {} },
  profiles: {
    registerAutoFollowHandler: vi.fn(),
  },
  media: {
    ensureMediaGarbageCollectionSchedule: makeFn(),
    ensureStreamingCleanupSchedule: makeFn(),
    mediaDeletionQueue: makeFn(),
    mediaDeletionWorker: makeFn(),
    mediaGarbageCollectionQueue: makeFn(),
    mediaGarbageCollectionWorker: makeFn(),
    mediaProcessingQueue: makeFn(),
    mediaProcessingWorker: makeFn(),
    mediaStreamingCleanupQueue: makeFn(),
    mediaStreamingCleanupWorker: makeFn(),
    mediaStreamingQueue: makeFn(),
    mediaStreamingWorker: makeFn(),
    reconcileJamRecordingStreams: makeFn(),
    registerStreamingPrewarmHandlers: vi.fn(),
  },
  analytics: {
    analyticsCompileQueue: makeFn(),
    analyticsCompileWorker: makeFn(),
    ensureAnalyticsSchedules: makeFn(),
  },
  jams: { jamRecordingStopQueue: makeFn(), jamRecordingStopWorker: makeFn() },
  server: { serverRootUrl: vi.fn(async () => 'http://x') },
  notifications: {
    initializeNotifications: makeFn(),
    registerDefaultNotifications: vi.fn(),
    notificationQueue: makeFn(),
    notificationWorker: makeFn(),
  },
  posts: {
    eventOccurrenceQueue: makeFn(),
    eventOccurrenceWorker: makeFn(),
    ensureEventOccurrenceSchedule: makeFn(),
    pollEndQueue: makeFn(),
    pollEndWorker: makeFn(),
    registerRsvpConfirmationEmail: vi.fn(),
    waitlistOfferQueue: makeFn(),
    waitlistOfferWorker: makeFn(),
  },
  accounts: {
    ensureAccountExportCleanupSchedule: makeFn(),
    accountExportQueue: makeFn(),
    accountExportWorker: makeFn(),
  },
  federation: {
    ensureFederatedFeedSchedule: makeFn(),
    federatedFeedCompileQueue: makeFn(),
    federatedFeedCompileWorker: makeFn(),
  },
  log: {
    ensureLogRetentionSchedule: makeFn(),
    logRetentionQueue: makeFn(),
    logRetentionWorker: makeFn(),
    logger: () => ({
      error: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      debug: vi.fn(),
    }),
  },
  config: {
    refreshConfig: vi.fn(),
    defaultConfig: { server: { host: 'localhost' } },
  },
  sentry: { initSentry: vi.fn() },
};

vi.mock('@openpeepshq/core/email', () => coreMocks.email);
vi.mock('@openpeepshq/core/events', () => coreMocks.events);
vi.mock('@openpeepshq/core/jobs', () => coreMocks.jobs);
vi.mock('@openpeepshq/core/profiles', () => coreMocks.profiles);
vi.mock('@openpeepshq/core/media', () => coreMocks.media);
vi.mock('@openpeepshq/core/analytics', () => coreMocks.analytics);
vi.mock('@openpeepshq/core/jams', () => coreMocks.jams);
vi.mock('@openpeepshq/core/server', () => coreMocks.server);
vi.mock('@openpeepshq/core/notifications', () => coreMocks.notifications);
vi.mock('@openpeepshq/core/posts', () => coreMocks.posts);
vi.mock('@openpeepshq/core/accounts', () => coreMocks.accounts);
vi.mock('@openpeepshq/core/federation', () => coreMocks.federation);
vi.mock('@openpeepshq/core/log', () => coreMocks.log);
vi.mock('@openpeepshq/core/config', () => coreMocks.config);
vi.mock('@openpeepshq/core/sentry', () => coreMocks.sentry);

describe('worker boot sequence', () => {
  it('start() starts all three atproto workers', async () => {
    vi.useFakeTimers();
    try {
      const { start } = await import('./index');
      const running = start();
      await vi.advanceTimersByTimeAsync(60_000);
      await running;
      expect(atproto.atprotoIngestWorker).toHaveBeenCalled();
      expect(atproto.atprotoHandleDnsWorker).toHaveBeenCalled();
      expect(atproto.atprotoProjectWorker).toHaveBeenCalled();
      // Order contract (round-31 review item 8): the projection worker must
      // start after the ingest and DNS workers — projection consumes rows
      // the other two create.
      expect(atproto.atprotoIngestWorker).toHaveBeenCalledBefore(
        atproto.atprotoProjectWorker,
      );
      expect(atproto.atprotoHandleDnsWorker).toHaveBeenCalledBefore(
        atproto.atprotoProjectWorker,
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
