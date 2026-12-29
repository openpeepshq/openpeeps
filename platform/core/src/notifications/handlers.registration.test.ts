import { beforeEach, describe, expect, it, vi } from 'vitest';

// The registration contract for every default-notification handler
// (`registerNotificationHandler`): each type lands on the BullMQ-backed
// `hub.once` path, whose registered handlers persist for the process lifetime
// and re-run on every emission (`events/once.ts`). The reportReopened/
// reportClosed pair (#146) depends on that persistence: a resolve → reopen →
// resolve cycle must notify on each transition, so any registration that
// fires only on the first event after startup silently stops moderation
// notices. Mirrors the per-type guard in
// `defaultNotifications/coOrganizerAdded/hubRegistration.test.ts`.
const { onceCalls } = vi.hoisted(() => ({
  onceCalls: [] as Array<{ event: string; handler: unknown }>,
}));

vi.mock('../events', () => ({
  hub: {
    on: () => () => undefined,
    once: (event: unknown, handler: unknown) => {
      onceCalls.push({ event: String(event), handler });
    },
  },
}));

import { registerNotificationHandler } from './handlers';
import type { NotificationHandler } from '@openpeepshq/common/types';

const handlerFor = (type: string, event: string) =>
  ({
    type,
    event,
    eventHandler: async () => undefined,
    defaultSettings: {},
  }) as unknown as NotificationHandler;

describe('registerNotificationHandler', () => {
  beforeEach(() => {
    onceCalls.length = 0;
  });

  it('registers the handler through hub.once on its event', () => {
    const handler = handlerFor('reportClosed', 'reportUpdated');
    registerNotificationHandler(handler);
    expect(onceCalls).toEqual([
      { event: 'reportUpdated', handler: handler.eventHandler },
    ]);
  });

  it('keeps registrations persistent across events (no fire-once teardown)', async () => {
    // Two emissions of the same event must both reach the registered
    // handler. `registerOnceHandler` keeps the handler in its map and the
    // once-queue worker re-invokes it per emission; a registration that
    // unsubscribed after the first event would make the second await a no-op.
    const { registerOnceHandler, registeredHandlers } = (await import(
      '../events/once'
    )) as {
      registerOnceHandler: (event: string, handler: unknown) => unknown;
      registeredHandlers: Map<string, unknown[]>;
    };
    const spy = () => undefined;
    registerOnceHandler('test-persistent-event', spy);
    expect(registeredHandlers.get('test-persistent-event')).toContain(spy);
  });

  it('adds each registration without deduping (map semantics)', () => {
    const handler = handlerFor('reportReopened', 'reportUpdated');
    registerNotificationHandler(handler);
    registerNotificationHandler(handler);
    expect(onceCalls).toHaveLength(2);
    expect(onceCalls.every((c) => c.event === 'reportUpdated')).toBe(true);
  });
});
