import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@openpeepshq/core/notifications', () => ({
  maybeCreateNotification: vi.fn(async () => undefined),
}));
vi.mock('@openpeepshq/core/profiles', () => ({
  listProfilesWithCapabilities: vi.fn(async () => [
    { id: 'mod-1' },
    { id: 'mod-2' },
    { id: 'reporter-1' },
  ]),
}));
vi.mock('@openpeepshq/core/reports', () => ({
  findReport: vi.fn(async (id: string) => ({
    id,
    resolution: undefined,
    reportedProfile: { handle: 'spammer' },
    reporterProfile: { handle: 'reporter-one' },
    comment: 'spam account',
  })),
}));
vi.mock('../../../i18n', () => ({
  initI18nEmailContext: vi.fn(async () => ({
    i18n: {},
    t: (key: string, opts?: Record<string, string>) =>
      Object.entries(opts ?? {}).reduce(
        (text, [name, value]) => `${text} ${name}=${value}`,
        key,
      ),
  })),
}));
vi.mock('../../pushInvalidation', () => ({
  PUSH_INVALIDATE: { notifications: ['notifications'] },
}));

import reportCreated, { REPORT_RECIPIENT_CAPABILITIES } from './index';
import { maybeCreateNotification } from '@openpeepshq/core/notifications';
import { listProfilesWithCapabilities } from '@openpeepshq/core/profiles';
import { findReport } from '@openpeepshq/core/reports';

const report = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 'report-1',
    reporterProfile: { id: 'reporter-1' },
    ...overrides,
  }) as never;

describe('reportCreated handler', () => {
  beforeEach(() => {
    vi.mocked(maybeCreateNotification).mockReset().mockResolvedValue(undefined);
    vi.mocked(listProfilesWithCapabilities).mockReset();
    vi.mocked(listProfilesWithCapabilities).mockResolvedValue([
      { id: 'mod-1' },
      { id: 'mod-2' },
      { id: 'reporter-1' },
    ] as never);
    vi.mocked(findReport)
      .mockReset()
      .mockImplementation(
        async (id: string) =>
          ({
            id,
            resolution: undefined,
            reportedProfile: { handle: 'spammer' },
            reporterProfile: { handle: 'reporter-one' },
            comment: 'spam account',
          }) as never,
      );
  });

  it('declares the reportCreated notification type on the reportCreated event', () => {
    expect(reportCreated.type).toBe('reportCreated');
    expect(reportCreated.event).toBe('reportCreated');
  });

  it('is default-on for in-app, push, and email', () => {
    expect(reportCreated.defaultSettings).toEqual({
      create: true,
      push: true,
      email: true,
    });
  });

  it('gates recipients on the core-reports-read capability', () => {
    expect(REPORT_RECIPIENT_CAPABILITIES).toEqual(['core-reports-read']);
    expect(reportCreated.requiredCapabilities).toEqual(['core-reports-read']);
  });

  it('notifies every capability holder except the reporter', async () => {
    await reportCreated.eventHandler(report());

    expect(maybeCreateNotification).toHaveBeenCalledTimes(2);
    const notified = vi
      .mocked(maybeCreateNotification)
      .mock.calls.map((call) => (call[0] as { id: string }).id);
    expect(notified).toEqual(['mod-1', 'mod-2']);
  });

  it('stores only the report id in the notification data', async () => {
    await reportCreated.eventHandler(report());

    const [, payload] = vi.mocked(maybeCreateNotification).mock
      .calls[0] as unknown as [{ id: string }, Record<string, unknown>];
    expect(payload.type).toBe('reportCreated');
    expect(payload.fromProfileId).toBe('reporter-1');
    expect(payload.data).toEqual({ reportId: 'report-1' });
  });

  it('does not notify anyone when the reporter is the only capability holder', async () => {
    vi.mocked(listProfilesWithCapabilities).mockResolvedValue([
      { id: 'reporter-1' },
    ] as never);

    await reportCreated.eventHandler(report());

    expect(maybeCreateNotification).not.toHaveBeenCalled();
  });

  it('still notifies moderators when the report has no reporter profile', async () => {
    await reportCreated.eventHandler(
      report({ reporterProfile: undefined }) as never,
    );

    // No reporter id is passed to `moderatorsToNotify`, so nobody is excluded
    // — including the (deleted) reporter's profile if it still holds the
    // capability through a role.
    const notified = vi
      .mocked(maybeCreateNotification)
      .mock.calls.map((call) => (call[0] as { id: string }).id);
    expect(notified).toEqual(['mod-1', 'mod-2', 'reporter-1']);
    const [, payload] = vi.mocked(maybeCreateNotification).mock
      .calls[0] as unknown as [{ id: string }, Record<string, unknown>];
    expect(payload.fromProfileId).toBeUndefined();
  });

  describe('pushRenderer', () => {
    const notification = (data: Record<string, unknown>) =>
      ({
        id: 'n-1',
        type: 'reportCreated',
        senderProfile: { handle: 'reporter-one' },
        data,
      }) as never;

    it('uses the new-moderation-request subject and links to the report', async () => {
      const push = await reportCreated.pushRenderer(
        notification({ reportId: 'report-1', reportedHandle: 'spammer' }),
      );
      expect(push.title).toContain('emails.reportCreated.subject');
      expect(push.title).toContain('reportedHandle=spammer');
      expect(push.options.actions?.[0]?.action).toBe(
        'goto:/admin/moderation/reports/@spammer',
      );
      expect(push.options.actions?.[0]?.title).toBe('emails.reportCreated.cta');
    });

    it('tolerates a missing handle', async () => {
      const push = await reportCreated.pushRenderer(
        notification({ reportId: 'report-1' }),
      );
      expect(push.options.actions?.[0]?.action).toBe(
        'goto:/admin/moderation/reports/@',
      );
    });
  });
});
