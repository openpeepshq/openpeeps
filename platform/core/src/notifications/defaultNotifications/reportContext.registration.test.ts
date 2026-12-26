import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../jobs', () => {
  // The once-queue transport (queueAndWorker) is BullMQ/Redis; the
  // registration path under test only touches the in-memory handler map in
  // `events/once.ts`, so the queue stays inert and the test dispatches the
  // worker's fan-out itself (`dispatchOnceQueueJob` below).
  const inertQueue = () => ({ add: vi.fn(async () => undefined) });
  return { queueAndWorker: () => [inertQueue(), { run: () => undefined }] };
});
vi.mock('../../redis/connection', () => ({
  getConnection: vi.fn(async () => ({})),
}));
vi.mock('@openpeepshq/core/notifications', () => ({
  maybeCreateNotification: vi.fn(async () => undefined),
}));
vi.mock('@openpeepshq/core/profiles', () => ({
  listProfilesWithCapabilities: vi.fn(async () => [
    { id: 'mod-1' },
    { id: 'mod-2' },
  ]),
}));

import { registerDefaultNotifications } from './index';
import reportCreated from './reportCreated';
import reportReopened from './reportReopened';
import reportClosed from './reportClosed';
import { registeredHandlers } from '../../events/once';
import { maybeCreateNotification } from '@openpeepshq/core/notifications';

const EVENT_KEY = 'allpeep:core:reportUpdated';
const notify = vi.mocked(maybeCreateNotification);

const dispatchOnceQueueJob = async (args: unknown[]) => {
  // The fan-out the once-queue worker performs per job (`events/once.ts`:
  // `Promise.all(handlers.map((handler) => handler(...args)))`).
  for (const handler of registeredHandlers.get(EVENT_KEY) ?? []) {
    await (handler as (...a: unknown[]) => unknown)(...args);
  }
};

// What the worker actually receives: BullMQ serializes `job.data` as JSON, so
// an `undefined` arg slot arrives as `null` (#146 round-4 review, round-5
// suggestion 2). Dispatching through this round-trip pins the emitter →
// worker arg contract; the in-memory dispatch above cannot see the defect.
const dispatchWithTransport = async (args: unknown[]) =>
  dispatchOnceQueueJob(JSON.parse(JSON.stringify(args)) as unknown[]);

describe('reportUpdated registration → once-queue dispatch (#146)', () => {
  beforeEach(() => {
    notify.mockClear();
    registeredHandlers.delete(EVENT_KEY);
  });

  afterEach(() => {
    registeredHandlers.delete(EVENT_KEY);
  });

  it('registers both transition-scoped handlers through the real path', async () => {
    await registerDefaultNotifications();

    // Both modules listen on `reportUpdated` (two notification types so
    // users can toggle them separately). `registerOnceHandler` appends
    // without deduping, so each module must bind its own transition-scoped
    // handler — one shared handler on both modules runs twice per emission
    // and notifies every moderator twice (round-3 review finding 2). The
    // handler tests invoke `eventHandler` directly and cannot see this.
    const handlers = registeredHandlers.get(EVENT_KEY) ?? [];
    expect(handlers).toHaveLength(2);
    expect(handlers).toContain(reportReopened.eventHandler);
    expect(handlers).toContain(reportClosed.eventHandler);
    expect(reportReopened.eventHandler).not.toBe(reportClosed.eventHandler);
    expect(handlers).not.toContain(reportCreated.eventHandler);
  });

  it('one resolve emission notifies every moderator exactly once', async () => {
    await registerDefaultNotifications();
    await dispatchOnceQueueJob([
      { id: 'report-1', resolution: 'ban' },
      undefined,
      { id: 'mod-actor' },
    ]);

    expect(notify).toHaveBeenCalledTimes(2);
    expect(notify.mock.calls.map((c) => (c[0] as { id: string }).id)).toEqual([
      'mod-1',
      'mod-2',
    ]);
    expect(
      notify.mock.calls.map((c) => (c[1] as { type: string }).type),
    ).toEqual(['reportClosed', 'reportClosed']);
  });

  it('delivers over the JSON transport: exactly one reportClosed on open→resolved', async () => {
    await registerDefaultNotifications();
    await dispatchWithTransport([
      { id: 'report-1', resolution: 'ban' },
      undefined,
      { id: 'mod-actor' },
    ]);

    expect(notify).toHaveBeenCalledTimes(2);
    expect(
      notify.mock.calls.map((c) => (c[1] as { type: string }).type),
    ).toEqual(['reportClosed', 'reportClosed']);
  });

  it('JSON transport: no-op reopen (open→open) notifies nobody', async () => {
    await registerDefaultNotifications();
    await dispatchWithTransport([
      { id: 'report-1', resolution: undefined },
      undefined,
      { id: 'mod-actor' },
    ]);

    expect(notify).not.toHaveBeenCalled();
  });

  it('JSON transport: resolved→resolved rewrite notifies nobody', async () => {
    await registerDefaultNotifications();
    await dispatchWithTransport([
      { id: 'report-1', resolution: 'ban' },
      'ban',
      { id: 'mod-actor' },
    ]);

    expect(notify).not.toHaveBeenCalled();
  });

  it('JSON transport: resolved→open fires exactly one reportReopened per moderator', async () => {
    await registerDefaultNotifications();
    await dispatchWithTransport([
      { id: 'report-1', resolution: undefined },
      'ban',
      { id: 'mod-actor' },
    ]);

    expect(notify).toHaveBeenCalledTimes(2);
    expect(
      notify.mock.calls.map((c) => (c[1] as { type: string }).type),
    ).toEqual(['reportReopened', 'reportReopened']);
  });

  it('later emissions still deliver, one notice per transition per moderator', async () => {
    await registerDefaultNotifications();
    await dispatchOnceQueueJob([
      { id: 'report-1', resolution: 'ban' },
      undefined,
      { id: 'mod-actor' },
    ]);
    await dispatchOnceQueueJob([
      { id: 'report-1', resolution: undefined },
      'ban',
      { id: 'mod-actor' },
    ]);

    // A registration that unsubscribed after the first emission would never
    // see the reopen; a shared handler double-registered on both modules
    // would emit four reportReopened rows on the second emission instead of
    // two.
    expect(notify).toHaveBeenCalledTimes(4);
    expect(
      notify.mock.calls.map((c) => (c[1] as { type: string }).type),
    ).toEqual([
      'reportClosed',
      'reportClosed',
      'reportReopened',
      'reportReopened',
    ]);
  });
});
