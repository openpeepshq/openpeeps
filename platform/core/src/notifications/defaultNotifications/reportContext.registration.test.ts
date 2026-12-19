import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@openpeepshq/core/notifications', () => ({
  maybeCreateNotification: vi.fn(async () => undefined),
}));
vi.mock('@openpeepshq/core/profiles', () => ({
  listProfilesWithCapabilities: vi.fn(async () => [
    { id: 'mod-1' },
    { id: 'mod-2' },
  ]),
}));
vi.mock('@openpeepshq/core/reports', () => ({
  findReport: vi.fn(async (id: string) => ({ id })),
}));

import reportReopened from './reportReopened';
import reportClosed from './reportClosed';
import { reportUpdatedHandler } from './reportContext';
import { REPORT_RECIPIENT_CAPABILITIES } from './reportCreated';
import { maybeCreateNotification } from '@openpeepshq/core/notifications';

const handler = reportUpdatedHandler as (
  report: unknown,
  previousResolution: unknown,
  actor: unknown,
) => Promise<unknown>;

const notify = vi.mocked(maybeCreateNotification);

describe('reportUpdated registration (#146)', () => {
  beforeEach(() => {
    notify.mockClear();
  });

  it('both reportUpdated types are wired for the shared handler', () => {
    // Each handler module declares `event: 'reportUpdated'` and binds the
    // shared `reportUpdatedHandler` (the transition gating inside it picks
    // which of the two types fires per emission). Losing either binding —
    // e.g. a rename of the event string on one module — would silently stop
    // one half of the resolve/reopen notices. The durable-delivery mechanics
    // of that registration are pinned in
    // `src/notifications/handlers.registration.test.ts`.
    expect(reportReopened.event).toBe('reportUpdated');
    expect(reportClosed.event).toBe('reportUpdated');
    expect(reportReopened.eventHandler).toBe(reportUpdatedHandler);
    expect(reportClosed.eventHandler).toBe(reportUpdatedHandler);
    expect(REPORT_RECIPIENT_CAPABILITIES).toContain('core-reports-read');
  });

  it('notifies moderators on every matching emission, not just the first', async () => {
    // Resolve (open → resolved): reportClosed.
    await handler({ id: 'report-1', resolution: 'ban' }, undefined, {
      id: 'mod-actor',
    });
    // Reopen (resolved → open): reportReopened. A registration that
    // unsubscribed after the first event would never see this one.
    await handler({ id: 'report-1', resolution: undefined }, 'ban', {
      id: 'mod-actor',
    });

    // Both registrations share one `reportUpdatedHandler`, so one emission
    // notifies every moderator once per reportUpdated type — the known
    // trade-off of the plan's alternative 2 ("two handlers, three types").
    // What this test pins is the persistent-delivery contract: the same two
    // moderator ids receive the notice on the second emission too.
    expect(notify.mock.calls.map((c) => (c[0] as { id: string }).id)).toEqual([
      'mod-1',
      'mod-2',
      'mod-1',
      'mod-2',
    ]);
    // The handler's internal transition gating picked the type per emission:
    // reportClosed for the resolve, then reportReopened for the reopen.
    expect(
      notify.mock.calls.map((c) => (c[1] as { type: string }).type),
    ).toEqual([
      'reportClosed',
      'reportClosed',
      'reportReopened',
      'reportReopened',
    ]);
  });

  it('fires nothing when the transition is a no-op', async () => {
    await handler({ id: 'report-1', resolution: undefined }, undefined, {
      id: 'mod-actor',
    });
    expect(notify).not.toHaveBeenCalled();
  });
});
